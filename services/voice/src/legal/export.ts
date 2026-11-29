import type { Recap, RecapPart } from '../recap/compose.ts';
import type { ScriptLines } from '../script.ts';
import { phoneKey, type PostgresStore } from '../store/postgres.ts';
import { decrypt } from '../store/crypto.ts';
import { feedbackFor } from '../feedback/feedback.ts';

/**
 * Everything we hold about one person, as a letter they can read.
 *
 * privacy.md promises that the fastest way to get a copy is the link in every
 * text. A privacy policy that promises this and resolves to "email us and
 * we'll get to it" is the thing every other company does, and the sentence was
 * false in ours until this existed.
 *
 * A readable summary precedes the retained records. Credentials are excluded.
 */
export async function composeExport(
  store: PostgresStore,
  phone: string,
  script: ScriptLines,
  options: { includeBeliefs?: boolean; includeUnblock?: boolean } = {},
): Promise<Recap | undefined> {
  // Older weekly bearer links must not expose the new private programme.
  // Only fresh, scoped Beliefs access can request the complete download.
  const includeBeliefs = options.includeBeliefs === true;
  // The complete owner download covers every module; a base link covers none of them.
  const includeUnblock = options.includeUnblock ?? includeBeliefs;
  const line = (key: string): string => script.get(key) ?? '';
  const subject = line('email.export.subject');
  const lead = line('email.export.lead');
  if (!subject || !lead) return undefined;

  const caller = await store.load(phone);
  const rows = await store.raw<{ scheduled_for: Date; status: string; duration_ms: number | null }[]>`
    select scheduled_for, status, duration_ms
    from call_attempts where phone_hash = ${phoneKey(phone)}
      and (${includeBeliefs} or id not in (select id from belief_sessions where phone_hash = ${phoneKey(phone)}))
      and (${includeUnblock} or id not in (select id from unblock_sessions where phone_hash = ${phoneKey(phone)}))
    order by scheduled_for desc
  `;
  const meta = await store.raw<
    { created_at: Date; billing_status: string; trial_ends_at: Date | null; timezone: string | null; slot_weekday: number | null; slot_minute: number | null }[]
  >`
    select created_at, billing_status, trial_ends_at, timezone, slot_weekday, slot_minute
    from callers where phone_hash = ${phoneKey(phone)}
  `;
  const row = meta[0];

  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const slot =
    row?.slot_weekday !== null && row?.slot_weekday !== undefined && row.slot_minute !== null
      ? `${days[row.slot_weekday]} ${clock(row.slot_minute)} ${row.timezone ?? ''}`.trim()
      : '';

  const field = (key: string, value: string | undefined): string | undefined =>
    value ? `${line(key)}: ${value}` : undefined;

  const facts = [
    field('export.name', caller.name),
    field('export.phone', phone),
    field('export.email', caller.email),
    field('export.slot', slot),
    field('export.calls', String(Math.max(0, caller.callNumber - 1))),
    field('export.commitment', caller.lastCommitment ? `${caller.lastCommitment}${caller.lastCommitmentDay ? `, ${caller.lastCommitmentDay}` : ''}` : undefined),
    field('export.completed_commitment', caller.lastCompletedCommitment),
    field('export.since', row?.created_at.toISOString().slice(0, 10)),
    field('export.billing', row ? billing(row.billing_status, row.trial_ends_at) : undefined),
  ].filter((f): f is string => Boolean(f));

  const history = rows.length
    ? `${line('export.history')}:\n` +
      rows
        .map(
          (r) =>
            `  ${r.scheduled_for.toISOString().slice(0, 16).replace('T', ' ')}  ${r.status}` +
            `${r.duration_ms ? `, ${Math.round(r.duration_ms / 60_000)} min` : ''}`,
        )
        .join('\n')
    : '';

  // What they told us about the calls, in their words, under the questions
  // they were asked. SCRIPT.md §20: held like a transcript, handed back like one.
  const said = await feedbackFor(store.raw, phoneKey(phone));
  const answered = said
    ? (
        [
          ['feedback.pickup', said.pickup],
          ['feedback.nearly', said.nearly],
          ['feedback.else', said.else],
        ] as const
      ).filter(([, a]) => a)
    : [];
  const feedback = answered.length
    ? `${line('export.feedback')}:\n` + answered.map(([q, a]) => `  ${line(q)}\n  ${a}`).join('\n\n')
    : '';

  const parts: RecapPart[] = [{ role: 'lead', text: lead }, { role: 'body', text: facts.join('\n') }];
  if (feedback) parts.push({ role: 'body', text: feedback });
  if (history) parts.push({ role: 'quiet', text: history });
  // The readable summary is followed by all retained application data, including
  // the personal context and short-lived transcript buffer omitted by the old export.
  // Authentication secrets are never copied into an email.
  const hash = phoneKey(phone);
  const [profile] = await store.raw`select * from callers where phone_hash = ${hash}`;
  if (!profile) return undefined;
  const attempts = await store.raw`select * from call_attempts where phone_hash = ${hash}
    and (${includeBeliefs} or id not in (select id from belief_sessions where phone_hash = ${hash}))
    and (${includeUnblock} or id not in (select id from unblock_sessions where phone_hash = ${hash})) order by scheduled_for`;
  const feedbackRows = await store.raw`select * from feedback where phone_hash = ${hash}`;
  const productFeedbackRows = await store.raw`select id,payload_enc,state,created_at,expires_at,improved from product_feedback where phone_hash=${hash}`;
  const qualityReviews = await store.raw`select attempt_id, state, report, recap_enc, started_at, finished_at, expires_at from jev_quality_reviews where phone_hash=${hash} order by started_at`;
  const deliveries = await store.raw`select event, received_at, verdict, body_enc from webhook_deliveries where conversation_id in (
    select provider_call_id from call_attempts where phone_hash = ${hash} and provider_call_id is not null
      and (${includeBeliefs} or id not in (select id from belief_sessions where phone_hash = ${hash}))
      and (${includeUnblock} or id not in (select id from unblock_sessions where phone_hash = ${hash}))) order by received_at`;
  const credentials = await store.raw`select purpose, created_at, expires_at from links where phone_hash = ${hash}`;
  const pendingSignup = await store.raw`select phone_enc, email_enc, name, timezone, slot_weekday, slot_minute, attempts, expires_at, created_at from signups where phone_hash = ${hash}`;
  const recovery = await store.raw`select attempts, consumed, expires_at, window_at, sent_at, sends from access_codes where phone_hash = ${hash}`;
  const journey = await store.raw`select event, at from journey_events where phone_hash = ${hash} order by at`;
  const reminders = await store.raw`select * from weekly_reminders where phone_hash=${hash}`;
  const encouragementPreferences = await store.raw`select * from encouragement_preferences where phone_hash=${hash}`;
  const encouragementDeliveries = await store.raw`select * from encouragement_deliveries where phone_hash=${hash} order by created_at`;
  const reminderDrafts = await store.raw`select * from weekly_reminder_drafts where phone_hash=${hash}`;
  const tipAssignments = await store.raw`select * from weekly_tip_assignments where phone_hash=${hash}`;
  const tipOffers = await store.raw`select * from weekly_tip_offers where phone_hash=${hash}`;
  const toolRequests = await store.raw`select id,attempt_id,response_enc,at from weekly_tool_requests where phone_hash=${hash}`;
  const messageRows = await store.raw`select * from message_outbox where phone_hash = ${hash} and (${includeUnblock} or kind<>'unblock-legal') order by created_at`;
  const calendarInvitations = await store.raw`select * from calendar_invitations where phone_hash = ${hash} order by scheduled_at`;
  const messageAttempts = await store.raw`select a.* from message_attempts a join message_outbox m on m.id = a.message_id where m.phone_hash = ${hash} and (${includeUnblock} or m.kind<>'unblock-legal') order by a.started_at`;
  const beliefEnrollments = includeBeliefs ? await store.raw`select * from belief_enrollments where phone_hash = ${hash}` : [];
  const beliefRefunds = includeBeliefs ? await store.raw`select r.* from belief_refund_requests r join belief_enrollments e on e.id=r.programme_id where e.phone_hash=${hash}` : [];
  const beliefSessions = includeBeliefs ? await store.raw`select * from belief_sessions where phone_hash = ${hash} order by created_at` : [];
  const unblockEnrollments = includeUnblock ? await store.raw`select * from unblock_enrollments where phone_hash = ${hash}` : [];
  const unblockRefunds=includeUnblock?await store.raw`select r.* from unblock_refund_requests r join unblock_enrollments e on e.id=r.enrollment_id where e.phone_hash=${hash}`:[];
  const unblockSessions = includeUnblock ? await store.raw`select * from unblock_sessions where phone_hash = ${hash} order by created_at` : [];
  const unblockIncidents = includeUnblock ? await store.raw`select i.* from unblock_incidents i join call_attempts a on a.id=i.attempt_id where a.phone_hash=${hash} order by i.created_at` : [];
  const [privateUnblock] = includeUnblock ? [] : await store.raw`select phone_hash from unblock_enrollments where phone_hash = ${hash}`;
  if (privateUnblock) parts.push({role:'body',text:'Your private Unblock programme is available through fresh phone verification at /unblock/access. Its account download includes your complete 8&80 record.'});
  const [privateProgramme] = includeBeliefs ? [] : await store.raw`select phone_hash from belief_enrollments where phone_hash = ${hash}`;
  if (privateProgramme) parts.push({role:'body',text:'Your private Beliefs programme is available through fresh phone verification at /beliefs/access. Its account download includes your complete 8&80 record.'});
  const messages = messageRows.map(({ payload_enc, recipient_enc, ...meta }) => ({ ...meta,
    recipient: ['safety','operator'].includes(String(meta['kind'])) ? '[operator contact omitted]' : recipient_enc ? decrypt(recipient_enc) : null,
    // Codes and bearer links are credentials; copies of previous exports would
    // recursively duplicate these records rather than add a new data category.
    payload: ['safety','operator'].includes(String(meta['kind'])) ? '[internal operator notification omitted]' : ['access', 'signup', 'export'].includes(meta['kind']) ? '[credential or duplicate export payload omitted]'
      : payload_enc ? JSON.parse(decrypt(payload_enc).replace(/(https?:\/\/[^\s"<>]+\/(?:r|f)\/)[a-z0-9-]+/gi, '$1[credential omitted]')) : null,
  }));
  const redact = (value: unknown): unknown => {
    // Providers can serialize tool arguments as JSON inside a JSON string.
    if(typeof value==='string' && (value.trim().startsWith('{') || value.trim().startsWith('['))){try{return JSON.stringify(redact(JSON.parse(value)));}catch{return value;}}
    if (Array.isArray(value)) return value.map(redact);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key,entry]) => [key, /^(session_token|csrf|authorization|api_key)$/i.test(key) ? '[credential omitted]' : redact(entry)]));
    return value;
  };
  const safeDelivery = (row: Record<string,unknown>): Record<string,unknown> => {
    const {body_enc,...metadata}=row;
    if (typeof body_enc !== 'string') return {...metadata,body:null};
    const body=decrypt(body_enc);
    try { return {...metadata,body:redact(JSON.parse(body))}; }
    catch { return {...metadata,body}; }
  };
  const unseal = (row: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(row).map(([key, value]) => [key.endsWith('_enc') ? key.slice(0, -4) : key, key.endsWith('_enc') && typeof value === 'string' ? decrypt(value) : value]));
  parts.push({ role: 'body', text: JSON.stringify({ profile: unseal(profile), callAttempts: attempts, qualityReviews: qualityReviews.map(unseal), beliefs: beliefEnrollments.map(unseal), beliefSessions: beliefSessions.map(unseal), beliefRefundRequests:beliefRefunds, unblock: unblockEnrollments.map(unseal), unblockSessions: unblockSessions.map(unseal), unblockIncidents,unblockRefunds, feedback: feedbackRows.map(unseal), retainedCallDeliveries: deliveries.map(safeDelivery), accessExpiry: credentials, pendingSignup: pendingSignup.map(unseal), recovery, journey, messages, messageAttempts,
    calendarInvitations:calendarInvitations.map(unseal),
    productFeedback:productFeedbackRows.map(unseal), encouragementPreferences:encouragementPreferences.map(unseal), encouragementDeliveries:encouragementDeliveries.map(unseal),
    reminders:reminders.map(unseal), reminderDrafts:reminderDrafts.map(unseal), tipAssignments, tipOffers:tipOffers.map(unseal), weeklyToolRequests:toolRequests.map(unseal) }, null, 2) });
  const quiet = line('email.export.quiet');
  if (quiet) parts.push({ role: 'quiet', text: quiet });
  const signoff = script.get('email.signoff');
  if (signoff) parts.push({ role: 'signoff', text: signoff });

  return { subject, body: parts.map((p) => p.text).join('\n\n'), parts };
}

/** Their billing state in a sentence rather than a column value. */
function billing(status: string, trialEndsAt: Date | null): string {
  if (status === 'trialing' && trialEndsAt) return `free month, until ${trialEndsAt.toISOString().slice(0, 10)}`;
  if (status === 'comped') return 'no charge';
  if (status === 'active') return 'subscribed';
  if (status === 'past_due') return 'subscribed, last payment did not clear';
  if (status === 'ended') return 'not subscribed';
  return status;
}
