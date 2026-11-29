import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { StoredSkipUndo } from '../schedule/scheduler.ts';

/** Private product reports. GitHub receives an opaque ticket, never the payload. */
export const productFeedback = pgTable('product_feedback', {
  id:text('id').primaryKey(),sessionHash:text('session_hash').notNull(),clientBucket:text('client_bucket').notNull(),
  requestId:text('request_id').notNull(),phoneHash:text('phone_hash').references(()=>callers.phoneHash,{onDelete:'cascade'}),
  payloadEnc:text('payload_enc').notNull(),state:text('state').notNull().default('queued'),
  issueNumber:integer('issue_number'),issueAttemptedAt:timestamp('issue_attempted_at',{withTimezone:true}),
  issueSending:boolean('issue_sending').notNull().default(false),prNumber:integer('pr_number'),improved:boolean('improved'),
  createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
  expiresAt:timestamp('expires_at',{withTimezone:true}).notNull(),
},t=>[uniqueIndex('product_feedback_request_idx').on(t.sessionHash,t.requestId),index('product_feedback_expiry_idx').on(t.expiresAt),index('product_feedback_owner_idx').on(t.phoneHash)]);

/**
 * One row per caller. Deliberately small — see `CallerRecord`.
 *
 * Two rules shape every column here.
 *
 * A caller is identified by their phone number, and a table keyed on plaintext
 * numbers is a phone book: one over-broad query and it is a list of everyone
 * who uses this. So the number is stored twice — `phoneHash` is a SHA-256 of
 * the E.164 number and is what we look up by, and `phoneEnc` is the number
 * itself, encrypted, because at some point we have to actually dial it. The
 * hash is deterministic, which is the whole point and also its limit: it is a
 * lookup key, not a secret, and anyone holding a number can confirm whether it
 * is in here. That is acceptable for a key and would not be for the contents.
 *
 * And what the caller said is encrypted before it reaches this table rather
 * than by the disk underneath it, because the realistic failure is a
 * compromised application or a query that returns too much, and neither is
 * stopped by an encrypted volume.
 */
export const callers = pgTable(
  'callers',
  {
    phoneHash: text('phone_hash').primaryKey(),
    /** E.164, encrypted. The only way back to a number we can ring. */
    phoneEnc: text('phone_enc').notNull(),
    name: text('name'),
    /** Where the recap goes. Encrypted — an address is as identifying as a number. */
    emailEnc: text('email_enc'),
    language: text('language'),
    /** 'female' | 'male' | a provider voice name. Their choice, not a default. */
    voice: text('voice'),
    nudgesEnabled: boolean('nudges_enabled').notNull().default(false),
    calendarInvitesEnabled: boolean('calendar_invites_enabled').notNull().default(false),
    calendarSyncedAt: timestamp('calendar_synced_at', { withTimezone: true }),
    nextNudgeAt: timestamp('next_nudge_at', { withTimezone: true }),
    nudgeSequence: integer('nudge_sequence').notNull().default(0),
    tipsEnabled: boolean('tips_enabled').notNull().default(true),
    tipProgress: text('tip_progress').notNull().default('{}'),
    /** This is call number N. 1 means they have never been called. */
    callNumber: integer('call_number').notNull().default(1),
    onboarding: text('onboarding').notNull().default('pending'),
    onboardingCompletedAt: timestamp('onboarding_completed_at', { withTimezone: true }),
    /**
     * Serve the next call the first-call experience, whatever the call number
     * says, then clear itself.
     *
     * A testing affordance that has to live in the product, because the thing
     * it makes testable cannot be reached any other way: whoever built the
     * onboarding call has already been called, so their own number always gets
     * the returning prompt. The alternative was deleting yourself and signing
     * up again for every pass, which costs a verification text, erases the
     * history the returning call is supposed to remember, and is enough friction
     * that the onboarding stops being rehearsed at all.
     *
     * One shot on purpose. A flag that stays set is a caller permanently stuck
     * being introduced to a mentor they have known for a year.
     */
    rehearseFirstCall: boolean('rehearse_first_call').notNull().default(false),
    /** What they said they would do, in their own words. Encrypted. */
    lastCommitmentEnc: text('last_commitment_enc'),
    /** The day they named. A weekday name on its own tells nobody anything. */
    lastCommitmentDay: text('last_commitment_day'),
    /** Most recent completed action, retained as encrypted history. */
    lastCompletedCommitmentEnc: text('last_completed_commitment_enc'),
    consecutiveUndone: integer('consecutive_undone').notNull().default(0),
    /** Weeks the commitment came back done, partly done, or not. Counts only. */
    weeksDone: integer('weeks_done').notNull().default(0),
    weeksPartly: integer('weeks_partly').notNull().default(0),
    weeksUndone: integer('weeks_undone').notNull().default(0),
    patienceOffsetMs: integer('patience_offset_ms'),
    /** Their own eight and eighty, in their words. Encrypted. */
    eightEnc: text('eight_enc'),
    eightyEnc: text('eighty_enc'),
    /** An assumption they named and chose to test, in their words. Encrypted. */
    beliefEnc: text('belief_enc'),
    /** Their goals for this year, in their words. Encrypted. */
    goalsEnc: text('goals_enc'),
    /** An authenticated correction outranks a call already in flight. */
    memoryCorrectedAt: timestamp('memory_corrected_at', { withTimezone: true }),
    lastCallAt: timestamp('last_call_at', { withTimezone: true }),

    /*
     * The weekly slot, in the caller's own terms rather than in UTC. See
     * schedule/time.ts: a slot held as a UTC instant and advanced by seven days
     * arrives an hour early one week in spring and an hour late one week in
     * autumn, and a call whose whole proposition is that it turns up when it
     * said it would cannot do that.
     */
    timezone: text('timezone'),
    /** 0 = Sunday. */
    slotWeekday: integer('slot_weekday'),
    /** Minutes past local midnight. */
    slotMinute: integer('slot_minute'),
    /** When the slot next comes round, derived from the three fields above. */
    nextCallAt: timestamp('next_call_at', { withTimezone: true }),
    /** A callback continues this weekly conversation instead of creating a new one. */
    nextCallCycle: text('next_call_cycle'),
    /** The last reversible web skip, cleared when the schedule changes. */
    webSkipUndo: jsonb('web_skip_undo').$type<StoredSkipUndo>(),
    /** Their choice to stop, which is not the same as having no slot. */
    paused: boolean('paused').notNull().default(false),
    /** STOP/delete applies to every product; pausing a weekly slot does not. */
    allCallsStopped: boolean('all_calls_stopped').notNull().default(false),
    /**
     * A flagged call holds every later one until a person has reviewed it.
     * Not `paused`: that is the caller's own decision to stop, and a review
     * being cleared must never be what restarts somebody who said STOP.
     */
    heldForReview: boolean('held_for_review').notNull().default(false),
    /** When somebody sent them the safety check-in text. Replies after it go to a person, not the parser. */
    safetyCheckinAt: timestamp('safety_checkin_at', { withTimezone: true }),
    smsOptOut: boolean('sms_opt_out').notNull().default(false),

    /*
     * Billing. Four columns, and the product works without any of them set —
     * a caller enrolled from the command line has no trial and no
     * subscription and is rung anyway, which is how the first callers were
     * added and how anybody comped will be added later.
     */
    /** When the free month runs out. Null means it never does. */
    trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
    weeklyOffer: text('weekly_offer').$type<'pilot' | 'friend'>(),
    weeklyFreeCallsUsed: integer('weekly_free_calls_used').notNull().default(0),
    weeklyPilotCheckout: text('weekly_pilot_checkout'),
    /** 'trialing' | 'active' | 'past_due' | 'cancelled' | 'comped'. */
    billingStatus: text('billing_status').notNull().default('comped'),
    /**
     * Lemon Squeezy's ids, in the clear, because they are opaque integers that
     * identify a row in somebody else's database rather than a person in ours
     * — and because a webhook arriving with one has to be able to find this
     * row by it, which an encrypted column cannot do.
     */
    lsSubscriptionId: text('ls_subscription_id'),
    lsCustomerId: text('ls_customer_id'),
    billingProvider: text('billing_provider'),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    paidUntil: timestamp('paid_until', { withTimezone: true }),
    feedbackOptOut: boolean('feedback_opt_out').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('callers_phone_hash_key').on(t.phoneHash),
    index('callers_last_call_at_idx').on(t.lastCallAt),
    index('callers_due_idx').on(t.nextCallAt),
    index('callers_nudge_due').on(t.nextNudgeAt).where(sql`${t.nudgesEnabled} = true`),
    uniqueIndex('callers_ls_subscription_key').on(t.lsSubscriptionId),
    index('callers_trial_idx').on(t.trialEndsAt),
  ],
);

/** Current and recently finished calendar identities; addresses remain encrypted. */
export const calendarInvitations = pgTable('calendar_invitations', {
  id: text('id').primaryKey(),
  phoneHash: text('phone_hash').notNull(),
  sourceKey: text('source_key').notNull(),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
  timezone: text('timezone').notNull(),
  recipientEnc: text('recipient_enc'),
  sequence: integer('sequence').notNull().default(0),
  state: text('state').notNull().default('active'),
  provider: text('provider').notNull().default('ics'),
  googleCalendarId: text('google_calendar_id'),
  googleEventId: text('google_event_id'),
  googleEtag: text('google_etag'),
  googleValid: boolean('google_valid').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index('calendar_invitations_caller').on(t.phoneHash),
  uniqueIndex('calendar_invitations_active_source').on(t.phoneHash, t.sourceKey).where(sql`${t.state} = 'active'`),
  uniqueIndex('calendar_invitations_google_event').on(t.googleCalendarId, t.googleEventId),
]);

/** One cursor per organizer calendar; no access to customers' other calendars. */
export const googleCalendarSync = pgTable('google_calendar_sync', {
  calendarId: text('calendar_id').primaryKey(),
  syncTokenEnc: text('sync_token_enc'),
  leaseId: text('lease_id'),
  leaseUntil: timestamp('lease_until', { withTimezone: true }),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
  failed: boolean('failed').notNull().default(true),
});

/** Durable cleanup after erasure; contains no customer address or phone hash. */
export const googleCalendarDeletes = pgTable('google_calendar_deletes', {
  eventId: text('event_id').primaryKey(),
  calendarId: text('calendar_id').notNull(),
  notify: boolean('notify').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Somebody who has filled in the form and not yet proved they own the number.
 *
 * A separate table, and this is the whole security argument for the sign-up
 * page: a public form that writes to `callers` is a public form that places
 * weekly phone calls to any number typed into it. That is not a sign-up, it is
 * a harassment tool with a scheduler. Nothing reaches `callers` until a code
 * sent to the number comes back.
 *
 * The number and address are encrypted here exactly as they are there — a row
 * that has not been verified is still somebody's phone number, and the table
 * that holds the unverified ones is the one nobody thinks to protect.
 *
 * Rows are short-lived and pruned. An abandoned sign-up is a person who
 * changed their mind, and keeping their number for a week because they typed
 * it once is the behaviour this product exists to be the opposite of.
 */

export const weeklyInviteRedemptions = pgTable('weekly_invite_redemptions', {
  invitation: text('invitation').primaryKey(),
  used: integer('used').notNull(),
});

export const weeklyPilotFollowups = pgTable('weekly_pilot_followups', {
  phoneHash: text('phone_hash').primaryKey(),
  id: text('id').notNull().unique(),
  consentedAt: timestamp('consented_at', { withTimezone: true }).notNull(),
  consentVersion: text('consent_version').notNull(),
  emailEnc: text('email_enc'),
  nextSlotAt: timestamp('next_slot_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  feedback: text('feedback'),
});

export const signups = pgTable(
  'signups',
  {
    id: text('id').primaryKey(),
    product: text('product').notNull().default('weekly'),
    weeklyInviteEnc: text('weekly_invite_enc'),
    weeklyPilotFollowup: boolean('weekly_pilot_followup').notNull().default(false),
    voice: text('voice'),
    nudges: boolean('nudges').notNull().default(false),
    calendarInvites: boolean('calendar_invites').notNull().default(false),
    /** Deterministic, so a second attempt from the same number replaces the first. */
    phoneHash: text('phone_hash').notNull(),
    phoneEnc: text('phone_enc').notNull(),
    emailEnc: text('email_enc'),
    name: text('name'),
    timezone: text('timezone').notNull(),
    slotWeekday: integer('slot_weekday').notNull(),
    slotMinute: integer('slot_minute').notNull(),
    /**
     * SHA-256 of the six digits. Never the digits: this table is readable by
     * anything that can read the others, and a plaintext code turns one
     * over-broad query into the ability to verify any pending number.
     */
    codeHash: text('code_hash').notNull(),
    /** Five wrong guesses and the code is dead. A six-digit code is 1e6 wide. */
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('signups_phone_key').on(t.phoneHash, t.product), index('signups_expiry_idx').on(t.expiresAt)],
);

export type SignupRow = typeof signups.$inferSelect;

/**
 * One row per call the scheduler decided to make.
 *
 * This table exists to make the decision idempotent. The unique key is the
 * caller and the moment the slot was due, so a scheduler that restarts, or two
 * of them running at once, cannot ring the same person twice for the same
 * Tuesday: the second insert conflicts and does nothing. The claim is taken in
 * the same transaction that moves the caller's slot forward, so the two can
 * never disagree about whether this week happened.
 *
 * `status` therefore distinguishes three different failures that look alike
 * from outside: we never placed the call, we placed it and it did not connect,
 * or it connected and nobody could hear anything — which is the one the vendor
 * reports as success.
 */
export const callAttempts = pgTable(
  'call_attempts',
  {
    id: text('id').primaryKey(),
    phoneHash: text('phone_hash').notNull(),
    /** The slot instant this attempt is for — not when it was placed. */
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }).notNull(),
    cycleKey: text('cycle_key'),
    claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().defaultNow(),
    /** claimed → placed → (completed | silent | failed). */
    status: text('status').notNull().default('claimed'),
    /** Whatever the voice platform calls this conversation, for their logs. */
    providerCallId: text('provider_call_id'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    durationMs: integer('duration_ms'),
    /** Why it failed, in our words. Never anything the caller said. */
    note: text('note'),
    /**
     * When the one missed-call text went out. Its purpose is to be null exactly
     * once: SCRIPT.md §13 allows a single text per missed call, and a retry, a
     * redeploy or a second worker must not turn that into two.
     */
    smsSentAt: timestamp('sms_sent_at', { withTimezone: true }),
    /**
     * 1 or 2 when the safety pipeline flags this call (call/safety.ts), null
     * otherwise. DECISIONS.md: a flagged call is never auto-actioned —
     * everything that acts after a call reads it and holds back.
     */
    safetyTier: integer('safety_tier'),
    /** When a person reviewed the flagged call. Null means it is still waiting. */
    safetyReviewedAt: timestamp('safety_reviewed_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('call_attempts_slot_key').on(t.phoneHash, t.scheduledFor),
    index('call_attempts_status_idx').on(t.status, t.claimedAt),
  ],
);

/**
 * The one request for feedback each caller ever gets, and their answers.
 *
 * One row per caller, keyed on the hash, so "once, ever" is a primary key and
 * not a flag somebody can forget to check. The row is written before the text
 * is sent: a retry, a redeploy or a second worker finds it and sends nothing.
 *
 * `state` is 'sent', 'failed' (the text did not leave), or 'skipped' (the call
 * it would have followed was flagged — permanent, never deferred).
 *
 * The answers are what somebody said about this product and sometimes about
 * themselves, so they are held like a transcript: encrypted in the
 * application before they reach Postgres, never logged, in the export and gone
 * with "delete everything". Kept until then, by the owner's decision on
 * 2026-09-30 — feedback that deletes itself in a fortnight is feedback nobody
 * got to read.
 */
export const feedback = pgTable('feedback', {
  phoneHash: text('phone_hash').primaryKey(),
  state: text('state').notNull(),
  /** The call it followed. */
  attemptId: text('attempt_id'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  /** First time the link was opened. Counted, never the content. */
  openedAt: timestamp('opened_at', { withTimezone: true }),
  /** First time the form was sent; `updatedAt` for every edit after. */
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
  pickupEnc: text('pickup_enc'),
  nearlyEnc: text('nearly_enc'),
  elseEnc: text('else_enc'),
});

/** Encrypted durable send intents. Acceptance and delivery are different states. */
export const messageOutbox = pgTable('message_outbox', {
  id: text('id').primaryKey(), eventKey: text('event_key').notNull().unique(),
  phoneHash: text('phone_hash').notNull(), channel: text('channel').notNull(), kind: text('kind').notNull(),
  reference: text('reference'), recipientEnc: text('recipient_enc'), payloadEnc: text('payload_enc'),
  status: text('status').notNull().default('pending'), reason: text('reason'),
  attempts: integer('attempts').notNull().default(0), providerId: text('provider_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  availableAt: timestamp('available_at', { withTimezone: true }).notNull().defaultNow(),
  firstAttemptAt: timestamp('first_attempt_at', { withTimezone: true }),
  startedAt: timestamp('started_at', { withTimezone: true }), acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }), checkedAt: timestamp('checked_at', { withTimezone: true }),
}, t => [index('message_outbox_due_idx').on(t.status, t.availableAt), index('message_outbox_caller_idx').on(t.phoneHash, t.createdAt)]);

export const messageAttempts = pgTable('message_attempts', {
  id: text('id').primaryKey(), messageId: text('message_id').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }), result: text('result'),
}, t => [index('message_attempts_message_idx').on(t.messageId)]);

/** One explicitly requested SMS, independent of the optional nudge subscription. */
export const encouragementPreferences = pgTable('encouragement_preferences', {
  phoneHash:text('phone_hash').primaryKey(),
  enabled:boolean('enabled').notNull().default(false), paused:boolean('paused').notNull().default(false),
  frequency:text('frequency').notNull().default('weekly'), tone:text('tone').notNull().default('gentle'), content:text('content').notNull().default('["encouragement"]'),
  swearing:boolean('swearing').notNull().default(false), quietStart:integer('quiet_start').notNull().default(1260),quietEnd:integer('quiet_end').notNull().default(540),
  timezone:text('timezone').notNull(),focusEnc:text('focus_enc'), revision:integer('revision').notNull().default(0),
  nextAt:timestamp('next_at',{withTimezone:true}),consentedAt:timestamp('consented_at',{withTimezone:true}),updatedAt:timestamp('updated_at',{withTimezone:true}).notNull(),
},t=>[index('encouragement_due').on(t.nextAt).where(sql`${t.enabled} and not ${t.paused}`)]);
export const encouragementDeliveries = pgTable('encouragement_deliveries', {
  id:text('id').primaryKey(),phoneHash:text('phone_hash').notNull(),
  revision:integer('revision').notNull(),localDay:text('local_day').notNull(),variant:text('variant').notNull(),topic:text('topic').notNull(),tone:text('tone').notNull(),arm:text('arm').notNull(),
  pilot:boolean('pilot').notNull().default(true),adaptive:boolean('adaptive').notNull().default(false),
  bodyEnc:text('body_enc').notNull(),feedback:text('feedback'),feedbackAt:timestamp('feedback_at',{withTimezone:true}),createdAt:timestamp('created_at',{withTimezone:true}).notNull(),
},t=>[uniqueIndex('encouragement_one_per_day').on(t.phoneHash,t.localDay),index('encouragement_retention').on(t.createdAt)]);
export const weeklyReminders = pgTable('weekly_reminders', {
  phoneHash: text('phone_hash').primaryKey(), revision: integer('revision').notNull(),
  bodyEnc: text('body_enc'), dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
  timezone: text('timezone').notNull(), state: text('state').notNull(),
  attemptId: text('attempt_id').notNull(), updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
}, t => [index('weekly_reminders_due').on(t.dueAt).where(sql`${t.state} = 'scheduled'`)]);
export const weeklyReminderDrafts = pgTable('weekly_reminder_drafts', {
  id: text('id').primaryKey(), phoneHash: text('phone_hash').notNull(), attemptId: text('attempt_id').notNull(),
  revision: integer('revision').notNull(), bodyEnc: text('body_enc').notNull(),
  replacesPending: boolean('replaces_pending').notNull(),
  dueAt: timestamp('due_at', { withTimezone: true }).notNull(), timezone: text('timezone').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, t => [index('weekly_reminder_drafts_expiry').on(t.expiresAt), index('weekly_reminder_drafts_caller').on(t.phoneHash)]);
export const weeklyToolRequests = pgTable('weekly_tool_requests', {
  id: text('id').primaryKey(), phoneHash: text('phone_hash').notNull(), attemptId: text('attempt_id').notNull(),
  inputHash: text('input_hash').notNull(), responseEnc: text('response_enc').notNull(),
  at: timestamp('at', { withTimezone: true }).notNull(),
}, t => [index('weekly_tool_requests_expiry').on(t.at), index('weekly_tool_requests_caller').on(t.phoneHash)]);
export const weeklyTipAssignments = pgTable('weekly_tip_assignments', {
  phoneHash: text('phone_hash').primaryKey(), experiment: text('experiment').notNull(), arm: text('arm').notNull(),
  randomized: boolean('randomized').notNull(), assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull(),
  sampleRank: integer('sample_rank').notNull(),
  optedOutAt: timestamp('opted_out_at', { withTimezone: true }),
}, t => [index('weekly_tip_assignments_cohort').on(t.experiment, t.randomized, t.arm, t.assignedAt)]);
export const weeklyTipOffers = pgTable('weekly_tip_offers', {
  attemptId: text('attempt_id').primaryKey(), phoneHash: text('phone_hash').notNull(),
  tipId: text('tip_id').notNull(), topic: text('topic').notNull(), wordingEnc: text('wording_enc').notNull(),
  offeredAt: timestamp('offered_at', { withTimezone: true }).notNull(),
  reportedAt: timestamp('reported_at', { withTimezone: true }), exposedAt: timestamp('exposed_at', { withTimezone: true }),
  response: text('response'),
}, t => [index('weekly_tip_offers_caller').on(t.phoneHash, t.offeredAt)]);
/** Frozen aggregate result of the prespecified experiment; no customer content. */
export const weeklyTipExperiments = pgTable('weekly_tip_experiments', {
  id: text('id').primaryKey(), evaluatedAt: timestamp('evaluated_at', { withTimezone: true }).notNull(),
  winner: text('winner'), results: text('results').notNull(),
});
export const weeklyTipCounters = pgTable('weekly_tip_counters', {
  id: text('id').primaryKey(), count: integer('count').notNull(),
});

export type CallerRow = typeof callers.$inferSelect;
export type CallAttemptRow = typeof callAttempts.$inferSelect;

/**
 * Short codes for the reschedule page.
 *
 * A signed stateless token carries its own claims and needs no table — and is
 * eighty characters of base64 in a text message, which looks like exactly the
 * kind of link nobody should tap. A row is shorter and better: ten characters,
 * and because it exists somewhere it can also be revoked, which a signed token
 * cannot be without rotating the secret for everyone.
 *
 * The code is random, not derived. A code derived from the caller would let
 * anybody holding one work out the others.
 */
export const links = pgTable(
  'links',
  {
    /** Ten characters of unambiguous base32 — no 0/O, no 1/l. */
    code: text('code').primaryKey(),
    phoneHash: text('phone_hash').notNull(),
    /** Exactly one thing this code may do. */
    purpose: text('purpose').notNull().default('reschedule'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  },
  (t) => [index('links_expiry_idx').on(t.expiresAt)],
);

export type LinkRow = typeof links.$inferSelect;

/**
 * Every webhook delivery we accepted the signature of, kept briefly.
 *
 * This exists because of one evening: three real conversations arrived,
 * verified, and were discarded on a line of code, and finding out why cost five
 * phone calls at midnight — book a call, answer it, say something, hang up,
 * wait, read a log. A stored delivery turns that loop into `npm run deliveries
 * -- --replay <id>`, which runs the same code against the same bytes in a
 * second.
 *
 * It is written BEFORE the payload is parsed, which is the entire point: the
 * deliveries worth having are the ones we could not read.
 *
 * The body is a transcript, so two things are true of this table that are not
 * true of the others. It is encrypted like everything a caller said. And it is
 * pruned on a timer — `CallerRecord` says this is an accountability call and
 * not a file on someone, and a debugging buffer that is never emptied becomes
 * the file it promised not to be. The default is fourteen days, long enough to
 * debug last week's call and not long enough to be a record.
 */
export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    /** Their `Speechify-Delivery-Id`, so a retry overwrites rather than piles up. */
    id: text('id').primaryKey(),
    /** From the header, before anything is parsed. Null when they sent none. */
    event: text('event'),
    /** Best effort, for looking one up by the call it belongs to. */
    conversationId: text('conversation_id'),
    /** The raw body, verbatim and encrypted. Verbatim matters: a re-serialised
     * payload is a different payload, and the bug may be in the difference. */
    bodyEnc: text('body_enc').notNull(),
    /** What we made of it: 'settled', 'unreadable: …', 'ignored', and so on. */
    verdict: text('verdict'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('webhook_deliveries_received_idx').on(t.receivedAt),
    index('webhook_deliveries_conversation_idx').on(t.conversationId),
  ],
);

export type WebhookDeliveryRow = typeof webhookDeliveries.$inferSelect;

/**
 * When each background job last ran. One row per job, overwritten.
 *
 * Because "the scheduler is running and nothing was due" and "the scheduler
 * stopped three hours ago" produced identical evidence: the tick logs only when
 * it claims a call, so a quiet minute and a dead timer look the same in the
 * journal. That ambiguity cost an evening of guessing, twice.
 *
 * A row rather than a log line, so the question "is it alive" has an answer
 * that can be read at any time rather than inferred from an absence.
 */
export const heartbeats = pgTable('heartbeats', {
  /** 'tick', and whatever else grows its own schedule. */
  job: text('job').primaryKey(),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  /** What it did, for the run that did something. Never anything a caller said. */
  note: text('note'),
});

export type HeartbeatRow = typeof heartbeats.$inferSelect;

/** Short-lived phone recovery proof, separate from pending enrolment. */
export const accessCodes = pgTable('access_codes', {
  phoneHash: text('phone_hash').primaryKey(),
  id: text('id').notNull().unique(),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  consumed: boolean('consumed').notNull().default(false),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  windowAt: timestamp('window_at', { withTimezone: true }).notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }).notNull(),
  sends: integer('sends').notNull(),
}, (t) => [index('access_codes_sent_idx').on(t.sentAt)]);

/** Daily request counts with no visitor identifiers, cookies, IPs or form values. */
export const journeyCounts = pgTable('journey_counts', {
  day: text('day').notNull(),
  event: text('event').notNull(),
  count: integer('count').notNull().default(0),
}, t => [uniqueIndex('journey_counts_day_event_idx').on(t.day, t.event)]);

/** Named milestones only; no free text, recording or remembered content. */
export const journeyEvents = pgTable('journey_events', {
  id: text('id').primaryKey(),
  phoneHash: text('phone_hash').notNull(),
  event: text('event').notNull(),
  cycleKey: text('cycle_key'),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
}, t => [index('journey_events_phone_at_idx').on(t.phoneHash, t.at), index('journey_events_at_idx').on(t.at)]);


/** Global instrumentation date, without customer identifiers or content. */
export const journeyTracking = pgTable('journey_tracking', {
  event: text('event').primaryKey(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Independent paid product; private practice content is encrypted as one versioned aggregate. */
export const beliefEnrollments = pgTable('belief_enrollments', {
  id: text('id').primaryKey().default(sql`gen_random_uuid()::text`),
  phoneHash: text('phone_hash').notNull().references(() => callers.phoneHash, { onDelete: 'cascade' }),
  isCurrent: boolean('is_current').notNull().default(true),
  checkoutReference: text('checkout_reference').notNull().unique(),
  practiceEnc: text('practice_enc').notNull(), revision: integer('revision').notNull().default(0),
  consentVersion: text('consent_version').notNull(), consentAt: timestamp('consent_at', { withTimezone: true }).notNull(),
  timezone: text('timezone').notNull().default('Europe/Oslo'), dailyMinute: integer('daily_minute'),
  weeklyWeekday: integer('weekly_weekday'), weeklyMinute: integer('weekly_minute'),
  onboardingAt: timestamp('onboarding_at', { withTimezone: true }), nextDailyAt: timestamp('next_daily_at', { withTimezone: true }),
  nextWeeklyAt: timestamp('next_weekly_at', { withTimezone: true }), reviewOrigin: timestamp('review_origin', { withTimezone: true }),
  dailyResumeAt: timestamp('daily_resume_at', { withTimezone: true }), weeklyResumeAt: timestamp('weekly_resume_at', { withTimezone: true }),
  standing: text('standing').notNull().default('awaiting_payment'),
  provider: text('provider'), purchaseId: text('purchase_id').unique(), paymentId: text('payment_id').unique(), customerId: text('customer_id'),
  productId:text('product_id'),
  paidAt: timestamp('paid_at', { withTimezone: true }), amountMinor: integer('amount_minor'), currency: text('currency'),
  policyCheckedAt: timestamp('policy_checked_at', { withTimezone: true }),
  firstConnectedAt: timestamp('first_connected_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }), historyDeleteAt: timestamp('history_delete_at', { withTimezone: true }),
  historyDeletedAt: timestamp('history_deleted_at', { withTimezone: true }), retentionNoticeAt: timestamp('retention_notice_at', { withTimezone: true }), retentionDeliveredAt: timestamp('retention_delivered_at', { withTimezone: true }),
  checkinAt: timestamp('checkin_at', { withTimezone: true }), checkinUsedAt: timestamp('checkin_used_at', { withTimezone: true }),
  checkinAttemptId: text('checkin_attempt_id'), correctionCount: integer('correction_count').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t=>[uniqueIndex('belief_enrollments_current_idx').on(t.phoneHash).where(sql`${t.isCurrent} = true`),index('belief_enrollments_owner_idx').on(t.phoneHash),index('belief_enrollments_retention_idx').on(t.historyDeleteAt)]);

/** Uses the shared call-attempt/safety review infrastructure without advancing the base call cycle. */
export const beliefSessions = pgTable('belief_sessions', {
  id: text('id').primaryKey().references(() => callAttempts.id, { onDelete: 'cascade' }),
  phoneHash: text('phone_hash').notNull().references(() => callers.phoneHash, { onDelete: 'cascade' }),
  programmeId: text('programme_id').notNull().references(() => beliefEnrollments.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(), week: integer('week'), snapshotEnc: text('snapshot_enc').notNull(),
  complete: boolean('complete').notNull().default(false), coverageEnc: text('coverage_enc'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
},t=>[index('belief_sessions_programme_idx').on(t.programmeId)]);

export const beliefRefundRequests = pgTable('belief_refund_requests', {
  id:text('id').primaryKey().default(sql`gen_random_uuid()::text`),
  programmeId:text('programme_id').notNull().references(()=>beliefEnrollments.id,{onDelete:'cascade'}),
  reason:text('reason').notNull(), guaranteed:boolean('guaranteed').notNull(),
  status:text('status').notNull().default('requested'),
  requestedAt:timestamp('requested_at',{withTimezone:true}).notNull().defaultNow(),
  resolvedAt:timestamp('resolved_at',{withTimezone:true}),
},t=>[uniqueIndex('belief_refund_programme_idx').on(t.programmeId)]);

/** Independent finite programme ("Unblock"); personal content lives only in the encrypted programme aggregate. */
export const unblockEnrollments = pgTable('unblock_enrollments', {
  id: text('id').primaryKey().default(sql`gen_random_uuid()::text`),
  phoneHash: text('phone_hash').notNull().references(() => callers.phoneHash, { onDelete: 'cascade' }),
  isCurrent: boolean('is_current').notNull().default(true),
  checkoutReference: text('checkout_reference').notNull().unique(),
  programmeEnc: text('programme_enc').notNull(), revision: integer('revision').notNull().default(0),
  consentVersion: text('consent_version').notNull(), consentAt: timestamp('consent_at', { withTimezone: true }).notNull(),
  timezone: text('timezone').notNull().default('Europe/Oslo'),
  weeklyWeekday: integer('weekly_weekday'), weeklyMinute: integer('weekly_minute'),
  lightWeekdays: integer('light_weekdays').array().notNull().default(sql`'{}'::integer[]`), lightMinute: integer('light_minute'),
  openingAt: timestamp('opening_at', { withTimezone: true }), nextWeeklyAt: timestamp('next_weekly_at', { withTimezone: true }),
  nextLightAt: timestamp('next_light_at', { withTimezone: true }),
  standing: text('standing').notNull().default('awaiting_payment'),
  provider: text('provider'), purchaseId: text('purchase_id').unique(), paymentId: text('payment_id').unique(), customerId: text('customer_id'),
  productId: text('product_id'),
  paidAt: timestamp('paid_at', { withTimezone: true }), amountMinor: integer('amount_minor'), currency: text('currency'),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  // Monthly subscription (migration 0031): provider ids and standing come only from authoritative provider reads.
  subscriptionId: text('subscription_id').unique(), cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false), paidUntil: timestamp('paid_until', { withTimezone: true }),
  // Chapter clock: the billing month anchored at first activation. chapter/year/chapter_started_at mirror the encrypted programme for operators.
  callsPerMonth: integer('calls_per_month').notNull().default(4), pendingCallsPerMonth: integer('pending_calls_per_month'),
  chapter: integer('chapter').notNull().default(1), year: integer('year').notNull().default(1),
  chapterStartedAt: timestamp('chapter_started_at', { withTimezone: true }), anchorAt: timestamp('anchor_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  norwayScopeVersion: text('norway_scope_version'), norwayScopeAt: timestamp('norway_scope_at', { withTimezone: true }),
  termsVersion:text('terms_version'),termsAcceptedAt:timestamp('terms_accepted_at',{withTimezone:true}),earlyStartAt:timestamp('early_start_at',{withTimezone:true}),contractSubscriptionId:text('contract_subscription_id'),contractAt:timestamp('contract_at',{withTimezone:true}),
  contractEmailEnc:text('contract_email_enc'),contractDocumentEnc:text('contract_document_enc'),contractNoticeId:text('contract_notice_id'),informationDeliveredAt:timestamp('information_delivered_at',{withTimezone:true}),withdrawRequestedAt:timestamp('withdraw_requested_at',{withTimezone:true}),
}, t=>[uniqueIndex('unblock_enrollments_current_idx').on(t.phoneHash).where(sql`${t.isCurrent} = true`), index('unblock_enrollments_owner_idx').on(t.phoneHash)]);

/** Shares the call-attempt/safety review infrastructure without advancing the base call cycle. */
export const unblockAvailability = pgTable('unblock_availability', {
  id: text('id').primaryKey(),
  checkedInAt: timestamp('checked_in_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Operational metadata only. Account deletion removes the private links, not an unresolved incident. */
export const unblockIncidents = pgTable('unblock_incidents', {
  id: text('id').primaryKey(),
  attemptId: text('attempt_id').unique().references(() => callAttempts.id, { onDelete: 'set null' }),
  alertId: text('alert_id').references(() => messageOutbox.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  ackDueAt: timestamp('ack_due_at', { withTimezone: true }).notNull(),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  blockedAt: timestamp('blocked_at', { withTimezone: true }),
  failure: text('failure'),
  escalatedAt: timestamp('escalated_at', { withTimezone: true }),
  disclosedAt: timestamp('disclosed_at', { withTimezone: true }),
  disclosureBasis: text('disclosure_basis'),
  handoffAt: timestamp('handoff_at', { withTimezone: true }),
  handoffBasis: text('handoff_basis'),
  resolution: text('resolution'),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
}, t => [index('unblock_incidents_open_idx').on(t.ackDueAt).where(sql`${t.resolvedAt} is null`),
  check('unblock_incidents_disclosure_check', sql`(${t.disclosedAt} is null and ${t.disclosureBasis} is null) or (${t.disclosedAt} is not null and ${t.disclosureBasis} is not null and ${t.disclosureBasis} in ('consent','reviewed_emergency_basis'))`),
  check('unblock_incidents_handoff_check', sql`(${t.handoffAt} is null and ${t.handoffBasis} is null) or (${t.handoffAt} is not null and ${t.handoffBasis} is not null and ${t.handoffBasis} in ('caller_confirmed','human_confirmed'))`),
  check('unblock_incidents_resolution_check', sql`${t.resolution} is null or (${t.resolvedAt} is not null and (${t.resolution}='no_handoff_needed' or (${t.resolution}='handoff_confirmed' and ${t.handoffAt} is not null)))`),
]);

export const unblockSessions = pgTable('unblock_sessions', {
  id: text('id').primaryKey().references(() => callAttempts.id, { onDelete: 'cascade' }),
  phoneHash: text('phone_hash').notNull().references(() => callers.phoneHash, { onDelete: 'cascade' }),
  programmeId: text('programme_id').notNull().references(() => unblockEnrollments.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(), week: integer('week'), snapshotEnc: text('snapshot_enc').notNull(),
  complete: boolean('complete').notNull().default(false), coverageEnc: text('coverage_enc'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t=>[index('unblock_sessions_programme_idx').on(t.programmeId)]);

/** Advisory numbers only; no transcript or recap copies. Deleted with account/call. */
export const jevQualityReviews = pgTable('jev_quality_reviews', {
  attemptId: text('attempt_id').primaryKey().references(() => callAttempts.id, { onDelete: 'cascade' }),
  phoneHash: text('phone_hash').notNull().references(() => callers.phoneHash, { onDelete: 'cascade' }),
  state: text('state').notNull().default('queued'), report: text('report'), recapEnc: text('recap_enc'),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, t => [index('jev_quality_expiry').on(t.expiresAt), index('jev_quality_caller').on(t.phoneHash)]);

/** Unblock repayment obligations survive account erasure without an account/contact link. */
export const unblockRefundRequests=pgTable('unblock_refund_requests',{
 id:text('id').primaryKey(),enrollmentId:text('enrollment_id').references(()=>unblockEnrollments.id,{onDelete:'set null'}),reason:text('reason').notNull(),requestedAt:timestamp('requested_at',{withTimezone:true}).notNull(),repayBy:timestamp('repay_by',{withTimezone:true}).notNull(),guaranteed:boolean('guaranteed').notNull().default(false),status:text('status').notNull().default('requested'),
 checkoutReference:text('checkout_reference'),provider:text('provider'),subscriptionId:text('subscription_id'),invoiceId:text('invoice_id'),productId:text('product_id'),amountMinor:integer('amount_minor'),currency:text('currency'),cancelConfirmedAt:timestamp('cancel_confirmed_at',{withTimezone:true}),nextAttemptAt:timestamp('next_attempt_at',{withTimezone:true}).notNull(),refundId:text('refund_id').unique(),resolvedAt:timestamp('resolved_at',{withTimezone:true}),
},t=>[uniqueIndex('unblock_refunds_enrollment_reason_idx').on(t.enrollmentId,t.reason).where(sql`${t.status}='requested'`),index('unblock_refunds_pending_idx').on(t.repayBy).where(sql`${t.status}='requested'`),check('unblock_refunds_reason_check',sql`${t.reason} in ('withdrawal','service_failure','billing_error')`),check('unblock_refunds_status_check',sql`${t.status} in ('requested','refunded','resolved_no_payment','reviewed')`),check('unblock_refunds_amount_check',sql`${t.amountMinor} is null or ${t.amountMinor}>=0`)]);
