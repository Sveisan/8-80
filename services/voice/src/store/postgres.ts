import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { drizzle, PostgresJsDatabase, PostgresJsSession } from 'drizzle-orm/postgres-js';
import { PgDialect } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import { log } from '../log.ts';
import { decrypt, encrypt, hasKey } from './crypto.ts';
import { callers } from './schema.ts';
import type { CallerRecord, CallOutcome, Store } from './types.ts';

/** The lookup key for a number. Deterministic on purpose; see schema.ts. */
export function phoneKey(phone: string): string {
  return createHash('sha256').update(phone).digest('hex');
}

/**
 * A caller's memory in Postgres.
 *
 * The one behaviour worth reading closely is `record`. `FileStore` loads, adds
 * one, and writes back, which is fine for a single caller on a laptop and
 * wrong the moment two calls overlap: both read call number 4, both write 5,
 * and a week disappears. Here the increment happens in the database, in the
 * same statement as the insert, so concurrency cannot lose one.
 *
 * That forces a small awkwardness. A call that reached no commitment must not
 * overwrite the previous one — they are still on the hook for what they said
 * last week — and expressing "keep the old value if the new one is null" in an
 * upsert means `coalesce(excluded.x, callers.x)`. It reads worse than the file
 * version and it is the reason the file version is not the one that ships.
 */
export class PostgresStore implements Store {
  private readonly db: PostgresJsDatabase;
  private readonly sqlClient: postgres.Sql;
  private readonly url: string;
  private readonly options: postgres.Options<Record<string, never>>;
  private rawClient: postgres.Sql | undefined;

  constructor(url: string, options: postgres.Options<Record<string, never>> = {}, tx?: postgres.TransactionSql) {
    this.url = url;
    this.options = options;
    this.sqlClient = (tx as unknown as postgres.Sql | undefined) ?? postgres(url, { max: 4, ...options });
    if (tx) this.rawClient = tx as unknown as postgres.Sql;
    // drizzle(client) configures pool-level parsers; a postgres transaction has
    // no pool options. Bind the exported session directly to the borrowed
    // transaction, preserving the raw client's Date parsing and atomic writes.
    const dialect = new PgDialect();
    this.db = tx
      ? new PostgresJsDatabase(dialect, new PostgresJsSession(this.sqlClient, dialect, undefined), undefined)
      : drizzle(this.sqlClient);
  }

  /** Shares the current transaction; never close this borrowed store. */
  in(tx: postgres.TransactionSql): PostgresStore { return new PostgresStore(this.url, this.options, tx); }

  async load(phone: string): Promise<CallerRecord> {
    const rows = await this.db
      .select()
      .from(callers)
      .where(sql`${callers.phoneHash} = ${phoneKey(phone)}`)
      .limit(1);
    const row = rows[0];
    // No record is not an error: it is the first call.
    if (!row) return { phone, callNumber: 1, consecutiveUndone: 0 };

    return {
      phone,
      name: row.name ?? undefined,
      email: row.emailEnc ? decrypt(row.emailEnc) : undefined,
      language: row.language ?? undefined,
      voice: row.voice ?? undefined,
      callNumber: row.callNumber,
      onboarding: row.onboarding as CallerRecord['onboarding'],
      onboardingCompletedAt: row.onboardingCompletedAt?.toISOString(),
      rehearseFirstCall: row.rehearseFirstCall,
      lastCommitment: row.lastCommitmentEnc ? decrypt(row.lastCommitmentEnc) : undefined,
      lastCommitmentDay: row.lastCommitmentDay ?? undefined,
      lastCompletedCommitment: row.lastCompletedCommitmentEnc ? decrypt(row.lastCompletedCommitmentEnc) : undefined,
      consecutiveUndone: row.consecutiveUndone,
      weeksDone: row.weeksDone,
      weeksPartly: row.weeksPartly,
      weeksUndone: row.weeksUndone,
      patienceOffsetMs: row.patienceOffsetMs ?? undefined,
      eight: row.eightEnc ? decrypt(row.eightEnc) : undefined,
      eighty: row.eightyEnc ? decrypt(row.eightyEnc) : undefined,
      belief: row.beliefEnc ? decrypt(row.beliefEnc) : undefined,
      goals: row.goalsEnc ? decrypt(row.goalsEnc) : undefined,
    };
  }

  async record(phone: string, outcome: CallOutcome): Promise<void> {
    // Refusing to write is the failure mode we want: it costs us a feature,
    // where writing in the clear would cost them a confidence.
    if ((outcome.commitment || outcome.eight || outcome.eighty || outcome.belief || outcome.goals) && !hasKey()) {
      log('store.not_written', {
        reason: 'DATA_ENCRYPTION_KEY is unset, and what they said is not going to disk in the clear',
      });
      return;
    }

    const key = phoneKey(phone);
    const commitment = outcome.commitment ? encrypt(outcome.commitment) : null;
    const eight = outcome.eight ? encrypt(outcome.eight) : null;
    const eighty = outcome.eighty ? encrypt(outcome.eighty) : null;
    const belief = outcome.belief ? encrypt(outcome.belief) : null;
    const goals = outcome.goals ? encrypt(outcome.goals) : null;
    const at = new Date(outcome.at);
    const completedPrevious = sql`${!!(outcome.lastWeek === 'done')} and ${callers.callNumber} > 1 and ${callers.lastCommitmentEnc} is not null`;

    await this.db
      .insert(callers)
      .values({
        phoneHash: key,
        phoneEnc: encrypt(phone),
        callNumber: 2,
        onboarding: outcome.onboardingComplete ? 'complete' : 'in_progress',
        onboardingCompletedAt: outcome.onboardingComplete ? at : null,
        lastCommitmentEnc: commitment,
        lastCommitmentDay: outcome.day ?? null,
        eightEnc: eight,
        eightyEnc: eighty,
        beliefEnc: belief,
        goalsEnc: goals,
        lastCallAt: at,
      })
      .onConflictDoUpdate({
        target: callers.phoneHash,
        set: {
          callNumber: sql`${callers.callNumber} + 1`,
          onboarding: sql`case when ${callers.onboarding} in ('complete', 'legacy') then ${callers.onboarding}
            when ${!!outcome.onboardingComplete} then 'complete' else 'in_progress' end`,
          onboardingCompletedAt: sql`coalesce(${callers.onboardingCompletedAt}, ${outcome.onboardingComplete ? at.toISOString() : null})`,
          // Retire the action the caller finished, and keep that memory separate
          // from any new action they agreed to in this conversation.
          lastCompletedCommitmentEnc: sql`case when ${completedPrevious} then ${callers.lastCommitmentEnc} else ${callers.lastCompletedCommitmentEnc} end`,
          lastCommitmentEnc: sql`case when ${!!outcome.noAction} then null when ${commitment}::text is not null then ${commitment} when ${completedPrevious} then null else ${callers.lastCommitmentEnc} end`,
          lastCommitmentDay: sql`case when ${!!outcome.noAction} then null when ${!!outcome.commitment} then ${outcome.day ?? null} when ${completedPrevious} then null else ${callers.lastCommitmentDay} end`,
          // Each kept until a later call reads a new one back.
          eightEnc: sql`coalesce(${eight}, ${callers.eightEnc})`,
          eightyEnc: sql`coalesce(${eighty}, ${callers.eightyEnc})`,
          beliefEnc: sql`coalesce(${belief}, ${callers.beliefEnc})`,
          goalsEnc: sql`coalesce(${goals}, ${callers.goalsEnc})`,
          // A week not established leaves every count where it was.
          //
          // And a first call cannot establish one, whatever the transcript
          // reader concluded — there was no previous week to have a verdict
          // about. That guard is here, in SQL, rather than only in the reader:
          // this is the one place that knows which call number this is, the
          // check happens inside the same statement that increments, and the
          // counter it protects is the one that decides whether somebody gets
          // asked about a third week running. A misread line cost exactly that
          // once already.
          ...(outcome.lastWeek === 'done'
            ? { weeksDone: sql`${callers.weeksDone} + case when ${callers.callNumber} > 1 then 1 else 0 end`, consecutiveUndone: 0 }
            : {}),
          ...(outcome.lastWeek === 'partly'
            ? { weeksPartly: sql`${callers.weeksPartly} + case when ${callers.callNumber} > 1 then 1 else 0 end`, consecutiveUndone: 0 }
            : {}),
          ...(outcome.lastWeek === 'undone'
            ? {
                weeksUndone: sql`${callers.weeksUndone} + case when ${callers.callNumber} > 1 then 1 else 0 end`,
                consecutiveUndone: sql`case when ${callers.callNumber} > 1 then ${callers.consecutiveUndone} + 1 else 0 end`,
              }
            : {}),
          // A deliberate week without an action breaks the running pattern,
          // while the established result of the previous action still counts.
          ...(outcome.noAction ? { consecutiveUndone: 0 } : {}),
          lastCallAt: at,
          updatedAt: sql`now()`,
        },
      });

    log('store.recorded', { commitment: outcome.commitment ? 'set' : 'none', lastWeek: outcome.lastWeek ?? 'unknown' });
  }

  /**
   * Whether this works: across everybody, how many weeks came back done,
   * partly done, or not. Totals only.
   */
  async followThrough(): Promise<{ callers: number; done: number; partly: number; undone: number }> {
    const [row] = await this.db
      .select({
        callers: sql<number>`count(*) filter (where ${callers.weeksDone} + ${callers.weeksPartly} + ${callers.weeksUndone} > 0)`,
        done: sql<number>`coalesce(sum(${callers.weeksDone}), 0)`,
        partly: sql<number>`coalesce(sum(${callers.weeksPartly}), 0)`,
        undone: sql<number>`coalesce(sum(${callers.weeksUndone}), 0)`,
      })
      .from(callers);
    return {
      callers: Number(row?.callers ?? 0),
      done: Number(row?.done ?? 0),
      partly: Number(row?.partly ?? 0),
      undone: Number(row?.undone ?? 0),
    };
  }

  /** Only the caller's own fields — never anything the call produced. */
  async upsertProfile(
    phone: string,
    profile: Pick<CallerRecord, 'name' | 'language' | 'voice' | 'email'>,
  ): Promise<void> {
    if (!hasKey()) throw new Error('DATA_ENCRYPTION_KEY is required to store a phone number');
    const { email, ...rest } = profile;
    const fields = { ...rest, ...(email === undefined ? {} : { emailEnc: encrypt(email) }) };
    await this.db
      .insert(callers)
      .values({ phoneHash: phoneKey(phone), phoneEnc: encrypt(phone), ...fields })
      .onConflictDoUpdate({
        target: callers.phoneHash,
        set: { ...fields, updatedAt: sql`now()` },
      });
  }

  /** The number we can actually ring, for a caller the scheduler found by key. */
  /**
   * Start somebody's free month.
   *
   * Separate from `upsertProfile` because a profile can be written a hundred
   * times and a trial exactly once: re-running it on an existing caller would
   * hand a second free month to anybody who signed up twice. The `where`
   * clause is the whole guard, and it lives in the statement rather than in a
   * read-then-write that two requests could interleave.
   */
  async startTrial(phone: string, endsAt: Date): Promise<boolean> {
    const rows = await this.raw<{ phone_hash: string }[]>`
      update callers set billing_status = 'trialing', trial_ends_at = ${endsAt}, updated_at = now()
      where phone_hash = ${phoneKey(phone)} and trial_ends_at is null and ls_subscription_id is null
      returning phone_hash
    `;
    return rows.length > 0;
  }

  /**
   * Rehearse the first call: serve the onboarding experience once more, without
   * touching a single thing the returning call remembers.
   *
   * Deliberately not "reset this caller". Setting `call_number` back to 1 would
   * get the onboarding agent too, and would also throw away the commitment, the
   * eight, the eighty and the week counts — so the next pass at the returning
   * call would have nothing to be a returning call about. Two different tests,
   * and only one of them should cost you the other.
   */
  async setRehearseFirstCall(phone: string, on: boolean): Promise<boolean> {
    const rows = await this.raw<{ phone_hash: string }[]>`
      update callers set rehearse_first_call = ${on}, updated_at = now()
      where phone_hash = ${phoneKey(phone)}
      returning phone_hash
    `;
    return rows.length > 0;
  }

  /**
   * Replace or clear what next week's call opens on, by hand. For a commitment
   * the extractor got wrong, or one that was never really one — a call that
   * opens by quoting nonsense back at somebody has failed in its first line.
   * Clearing it makes the next call ask what they ended up working on.
   */
  async setCommitment(phone: string, commitment: string | undefined): Promise<boolean> {
    if (commitment && !hasKey()) throw new Error('DATA_ENCRYPTION_KEY is required to store a commitment');
    const sealed = commitment ? encrypt(commitment) : null;
    const rows = await this.raw<{ phone_hash: string }[]>`
      update callers set last_commitment_enc = ${sealed}, last_commitment_day = null, updated_at = now()
      where phone_hash = ${phoneKey(phone)}
      returning phone_hash
    `;
    return rows.length > 0;
  }

  /**
   * Spend the rehearsal. Called once the call is actually placed, not when it is
   * claimed: a carrier that refuses the call must leave the flag standing, or a
   * failed attempt silently turns the rehearsal into an ordinary weekly call.
   */
  async clearRehearseFirstCall(phoneHash: string): Promise<void> {
    await this.raw`
      update callers set rehearse_first_call = false, updated_at = now()
      where phone_hash = ${phoneHash} and rehearse_first_call = true
    `;
  }

  /**
   * Trials that have run out, turned into a state that stops the calls.
   *
   * One transition and one email, ever, per caller: `billing_status` moves
   * from 'trialing' to 'ended' in the same statement that selects them, so two
   * sweeps running at once cannot both claim the same person and send two
   * emails about their trial.
   */
  async expireTrials(now = new Date()): Promise<{ phoneHash: string }[]> {
    const rows = await this.raw<{ phone_hash: string }[]>`
      update callers set billing_status = 'ended', updated_at = now()
      where billing_status = 'trialing' and trial_ends_at is not null and trial_ends_at <= ${now}
      returning phone_hash
    `;
    return rows.map((r) => ({ phoneHash: r.phone_hash }));
  }

  /**
   * Erase somebody, completely.
   *
   * Every table that knows their hash, in one transaction, including the
   * webhook deliveries whose encrypted bodies are their transcripts. Not a
   * flag, not a tombstone, not a row with the columns blanked: privacy.md says
   * "it cannot be undone and it is not a deactivation", and a soft delete
   * would make that sentence a lie in a document that exists to be true.
   *
   * The attempt history goes too. It is keyed on the hash, so keeping it would
   * leave a record of when a named person was rung, which is exactly the thing
   * they asked to be rid of.
   */
  async forget(phone: string, transaction?: postgres.TransactionSql): Promise<boolean> {
    const hash = phoneKey(phone);
    const erase = async (tx: postgres.TransactionSql): Promise<boolean> => {
      const [billing] = await tx`select phone_hash, ls_subscription_id from callers where phone_hash = ${hash} for update`;
      if (billing?.['ls_subscription_id'] && !transaction) throw new Error('Cancel billing through the account deletion service before erasing this record');
      await tx`delete from journey_events where phone_hash = ${hash}`;
      await tx`delete from encouragement_deliveries where phone_hash = ${hash}`;
      await tx`delete from encouragement_preferences where phone_hash = ${hash}`;
      await tx`delete from weekly_pilot_followups where phone_hash = ${hash}`;
      await tx`delete from weekly_reminders where phone_hash = ${hash}`;
      await tx`delete from weekly_reminder_drafts where phone_hash = ${hash}`;
      await tx`delete from weekly_tool_requests where phone_hash = ${hash}`;
      await tx`delete from weekly_tip_offers where phone_hash = ${hash}`;
      await tx`delete from weekly_tip_assignments where phone_hash = ${hash}`;
      await tx`delete from links where phone_hash = ${hash}`;
      await tx`delete from feedback where phone_hash = ${hash}`;
      await tx`delete from signups where phone_hash = ${hash}`;
      await tx`delete from access_codes where phone_hash = ${hash}`;
      await tx`delete from message_attempts where message_id in (select id from message_outbox where phone_hash = ${hash})`;
      await tx`delete from message_outbox where phone_hash = ${hash}`;
      await tx`insert into google_calendar_deletes (event_id,calendar_id)
        select google_event_id,google_calendar_id from calendar_invitations
        where phone_hash=${hash} and provider='google' on conflict do nothing`;
      await tx`delete from calendar_invitations where phone_hash = ${hash}`;
      await tx`delete from webhook_deliveries where conversation_id in (
        select provider_call_id from call_attempts where phone_hash = ${hash} and provider_call_id is not null
      )`;
      await tx`delete from call_attempts where phone_hash = ${hash}`;
      const gone = await tx<{ phone_hash: string }[]>`delete from callers where phone_hash = ${hash} returning phone_hash`;
      return gone.length > 0;
    };
    return transaction ? erase(transaction) : await this.raw.begin(erase);
  }

  /**
   * Add to this year's goals, from the page, in their words.
   *
   * Added to, never replaced: the list is what they said on the first call,
   * and a form that overwrote it would lose that for the sake of one line
   * typed on a train. The page never shows the list back — it opens for
   * whoever holds the link — so appending is also the only edit it can offer
   * honestly: you cannot edit what you are not shown.
   *
   * Read and written under a row lock, because the column is encrypted and
   * the database cannot append to ciphertext; two taps must not each read the
   * old list and the second write drop the first line.
   *
   * 'full' when the result would pass `cap`. The list goes into the call's
   * prompt whole, so it is bounded here rather than trimmed where nobody sees.
   */
  async addToGoals(phone: string, line: string, cap = 2000): Promise<'added' | 'full' | 'unknown'> {
    const hash = phoneKey(phone);
    return await this.raw.begin(async (tx) => {
      const rows = await tx<{ goals_enc: string | null }[]>`
        select goals_enc from callers where phone_hash = ${hash} for update
      `;
      const row = rows[0];
      if (!row) return 'unknown' as const;
      const before = row.goals_enc ? decrypt(row.goals_enc) : '';
      const after = before ? `${before}\n${line}` : line;
      if (after.length > cap) return 'full' as const;
      await tx`update callers set goals_enc = ${encrypt(after)}, updated_at = now() where phone_hash = ${hash}`;
      return 'added' as const;
    });
  }

  async phoneFor(phoneHash: string): Promise<string | undefined> {
    const rows = await this.db
      .select({ enc: callers.phoneEnc })
      .from(callers)
      .where(sql`${callers.phoneHash} = ${phoneHash}`)
      .limit(1);
    return rows[0] ? decrypt(rows[0].enc) : undefined;
  }

  /**
   * A client for hand-written SQL — deliberately not the one drizzle wraps.
   *
   * Drizzle installs its own serialisers on the postgres.js instance it is
   * given, and a Date passed to a raw tagged query on that instance is then
   * written as a string and throws inside the driver. Nothing says so; the
   * error is ERR_INVALID_ARG_TYPE from Buffer.byteLength, several frames deep.
   *
   * It stayed hidden for a while because the tests build their scheduler from
   * their own client, so every test passed while the deployed process could not
   * set a slot at all. A second small pool is a cheap price for the two never
   * touching each other again.
   */
  get raw(): postgres.Sql {
    this.rawClient ??= postgres(this.url, { max: 4, ...this.options });
    return this.rawClient;
  }

  async close(): Promise<void> {
    await Promise.all([this.sqlClient.end({ timeout: 5 }), this.rawClient?.end({ timeout: 5 })]);
  }
}
