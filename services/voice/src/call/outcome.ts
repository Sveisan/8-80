import type { ScriptLines } from '../script.ts';
import type { AttemptStatus } from '../schedule/scheduler.ts';
import type { CallOutcome } from '../store/types.ts';
import { extractCommitment } from './commitment.ts';
import { extractReschedule, type SpokenTime } from './reschedule.ts';
import { readBack } from './readback.ts';
import { containsWeeklyLine, weeklyReadBackSpan } from './weekly-lines.ts';
import { lastWeek } from './lastweek.ts';
import { carries } from './scorecard.ts';
import { normalise } from '../turn/endpointer.ts';
import { callerSupportedProposal } from './proposal.ts';

/** One line of a call, from whichever platform ran it. */
export interface Turn {
  speaker: 'agent' | 'caller';
  text: string;
}

/**
 * What a platform hands back when a call is over.
 *
 * Deliberately the smallest shape every vendor can fill: who said what, how
 * long it lasted, and their own word for how it ended. Anything richer would
 * bind this to one of them, and the transcript is the only artefact all of
 * them produce.
 */
export interface CallTranscript {
  providerCallId: string;
  turns: Turn[];
  durationMs: number;
  /** The platform's own word for it, kept verbatim for their support desk. */
  endedReason?: string;
}

export interface Settlement {
  status: Exclude<AttemptStatus, 'claimed' | 'placed' | 'settling' | 'missed'>;
  outcome?: CallOutcome;
  /** Why, in our words. Never anything the caller said. */
  note?: string;
  /**
   * They asked to move the weekly call, and the mentor had to say it cannot be
   * done from a call. `setup.change_slot` is that sentence, so its presence is
   * the request — read from the mentor's own branch, like the week's verdict,
   * because the alternative is guessing at "can we do Thursdays instead" in
   * free speech.
   *
   * The other half of the sentence is a text with a link, sent by the settle
   * path. Without it the mentor apologises and nothing follows, which is the
   * shape of a promise this product cannot keep.
   */
  wantsSlotChange?: boolean;
  /**
   * A time the mentor agreed to ring back at, as spoken. Left unresolved here:
   * turning "17:30 today" into an instant needs the caller's zone and the
   * moment the call ended, and this function has neither.
   */
  callAgain?: SpokenTime;
}

/** Below this, a call with no caller in it is a failure rather than a short call. */
const TOO_SHORT_MS = 90_000;

/**
 * Decide what a finished call actually was, and what to remember from it.
 *
 * The case worth the code is `silent`. A platform reported a call as Succeeded
 * when its own transcript showed the agent speaking from the first second and
 * the caller hearing none of it — no error, no alert, a green tick and a dead
 * phone. Nothing external will tell us that happened, so it is inferred here:
 * the agent spoke, the caller never did, and it ended quickly. That covers two
 * different events — audio that never arrived, and someone who answered and
 * said nothing — and they are deliberately one status, because the response to
 * both is the same. Look at it, and do not pretend a week happened.
 *
 * A call that reached no commitment is not a failure. Plenty of real calls
 * end without one, and treating that as an error would put a red mark against
 * the weeks a person most needed the call to be ordinary.
 */
export function settle(transcript: CallTranscript, script: ScriptLines, now = new Date(),options:{strictActionAgreement?:boolean}={}): Settlement {
  // Keep the old caller option source-compatible; all routes now require
  // explicit caller evidence for agreement and for choosing no action.
  void options;
  const agentTurns = transcript.turns.filter((t) => t.speaker === 'agent' && t.text.trim());
  const callerTurns = transcript.turns.filter((t) => t.speaker === 'caller' && t.text.trim());

  if (agentTurns.length === 0) {
    return { status: 'failed', note: `the agent never spoke (${transcript.endedReason ?? 'no reason given'})` };
  }

  if (callerTurns.length === 0 && transcript.durationMs < TOO_SHORT_MS) {
    return {
      status: 'silent',
      note: `agent spoke ${agentTurns.length}×, caller never did, ${Math.round(transcript.durationMs / 1000)}s`,
    };
  }
  if (callerTurns.length === 0) return { status: 'unverified', note: 'no caller transcript; conversation could not be verified' };

  // Extract only a complete read-back; the caller must then explicitly approve
  // it. An agent proposal or a courteous acknowledgement is never an agreement.
  const said = agentTurns.map((t) => t.text);
  const spoken = said.join(' ');
  const positions = transcript.turns.flatMap((t, i) => t.speaker === 'agent' && t.text.trim() ? [i] : []);
  // The turn that carries the whole read-back first; the whole call only when
  // a backchannel split it.
  const currentSpan = weeklyReadBackSpan(said, script, 'next.confirm', { strict: true });
  const current = currentSpan
    ? extractCommitment(said.slice(currentSpan.start, currentSpan.end + 1).join(' '), new Map(script).set('next.confirm', currentSpan.template), { strict: true })
    : undefined;
  // Older recordings used a question at the end of the fixed read-back.
  const legacyScript = new Map(script).set('next.confirm', 'Right. {{commitment}}, {{day}}. Will you?');
  const legacyIndex = said.findLastIndex(text => /^right[\s.—-]/i.test(text.trim()) && /will you\??[.!]?$/i.test(text.trim()) && !!extractCommitment(text, legacyScript));
  const legacy = legacyIndex >= 0 ? extractCommitment(said[legacyIndex]!, legacyScript) : undefined;
  const currentAt = currentSpan && current ? positions[currentSpan.end] ?? -1 : -1;
  const legacyAt = legacy ? positions[legacyIndex] ?? -1 : -1;
  const committedAt = Math.max(currentAt, legacyAt);
  let commitment = currentAt === committedAt ? current : legacy;
  const actionReadBack = currentAt === committedAt ? currentSpan?.values['commitment'] : legacy?.text;
  const callAgain = extractReschedule(spoken, script);
  // This fixed branch is used only after an explicit choice of no action.
  // A later read-back can replace it, but an earlier proposal cannot survive it.
  const invitations=[...script].filter(([key])=>key.startsWith('next.ask.')&&!key.endsWith('.calibrate')).map(([,text])=>text);
  const declinedAt = transcript.turns.findLastIndex((t,i) => t.speaker==='caller' && (explicitNoAction(t.text)
    || /^(no|nope|not this week|nei|ikke denne uken)\b/.test(spokenAnswer(t.text))
      && invitations.some(line=>carries(transcript.turns.slice(0,i).findLast(p=>p.speaker==='agent')?.text??'',line))));
  const noAction = declinedAt >= 0 && declinedAt > committedAt
    && (transcript.turns[declinedAt]?.speaker === 'caller' || transcript.turns.slice(0, declinedAt).some(t => t.speaker === 'caller' && t.text.trim()));
  const reply: Turn[] = [];
  for (const turn of transcript.turns.slice(committedAt + 1)) {
    if (!turn.text.trim()) continue;
    if (turn.speaker === 'agent') break;
    reply.push(turn);
  }
  // A direct rejection cannot be turned into an agreement just because the
  // mentor forgot the fixed no-action line. Do not infer a replacement action.
  const rejected = /^(no\b(?! problem\b| worries\b)|nope\b|not (that|this week)\b|i (refuse|decline)\b|i (dont|do not) want (that|to)\b|nei\b|jeg vil ikke\b)/.test(spokenAnswer(reply.map(t => t.text).join(' ')));
  const withdrawalAt=transcript.turns.findLastIndex(t=>t.speaker==='caller'
    && /\b(dont save that|do not save that|dont remember that|that is not my action|thats not my action|i withdraw|ikke lagre det|ikke husk det)\b/.test(normalise(t.text)));
  const withdrawn=withdrawalAt>committedAt;
  // An explicit diversion is never action agreement, including on the ordinary
  // legacy route. Retain its historical courtesy handling without persisting a
  // booking request as a commitment.
  const diverted = divertsReadBack(reply.map(t => t.text).join(' '), actionReadBack);
  // Ordinary calls need the same fresh agreement as the private pilot. A
  // courtesy reply or missing extraction is neither consent nor a refusal.
  if (noAction || rejected || diverted || withdrawn || !confirmsAction(reply, actionReadBack)) commitment = undefined;
  // More conversation, or an unnecessary repeated read-back of the SAME
  // agreed action, cannot erase the caller's earlier explicit agreement.
  // A different proposal, rejection, withdrawal or no-action choice cannot
  // reuse that agreement. Compare the full wording, including any day.
  if (!commitment && current && currentSpan && !noAction && !rejected && !withdrawn) {
    let end = currentSpan.start;
    while (end > 0) {
      const previous = weeklyReadBackSpan(said.slice(0, end), script, 'next.confirm', { strict: true });
      if (!previous) break;
      if (Math.max(withdrawalAt, declinedAt) > (positions[previous.end] ?? -1)) break;
      const parsed = extractCommitment(said.slice(previous.start, previous.end + 1).join(' '), new Map(script).set('next.confirm', previous.template), { strict: true });
      if (!parsed || normalise(`${parsed.text} ${parsed.day ?? ''}`) !== normalise(`${current.text} ${current.day ?? ''}`)) break;
      const answer: Turn[] = [];
      for (const turn of transcript.turns.slice((positions[previous.end] ?? -1) + 1)) {
        if (!turn.text.trim()) continue;
        if (turn.speaker === 'agent') break;
        answer.push(turn);
      }
      if (confirmsAction(answer, previous.values['commitment'])) { commitment = parsed; break; }
      end = previous.start;
    }
  }
  const proposalDenied = rejected || withdrawn || /\b(not (that|this)|wrong|incorrect|but|except|instead)\b/.test(normalise(reply.map(t => t.text).join(' ')));
  const proposedAction = !commitment && !noAction && !proposalDenied && current && currentSpan
    && current.text.length <= 240 && callerSupportedProposal(current.text, transcript.turns.slice(Math.max(withdrawalAt, declinedAt) + 1, positions[currentSpan.start])) ? current.text : undefined;
  const map = weeklyReadBackSpan(said, script, 'read.first.keep');
  const selves = map?.values;
  const noPrevious = script.get('open.return.no_action');
  const week = noPrevious && said.some(t => carries(t, noPrevious)) ? undefined : lastWeek(said, script);

  // A call moved before it got anywhere is not a failed call and not a week
  // that happened. It is an appointment, and the only thing to carry out of it
  // is the time. Recording it as completed would make next week's call open by
  // asking what happened to a commitment nobody ever made.
  const hasSubstantiveResult = !!commitment || !!selves || noAction || week === 'done';
  if (callAgain && !hasSubstantiveResult && transcript.durationMs < TOO_SHORT_MS) {
    return {
      status: 'rescheduled',
      callAgain,
      note: 'moved during the call',
    };
  }

  // Their own eight and eighty, and an assumption they chose to test — each
  // taken from the line where the mentor read it back, like the commitment.
  if (!hasSubstantiveResult && transcript.durationMs < TOO_SHORT_MS) {
    return { status: 'interrupted', note: 'conversation ended before a substantive exchange' };
  }
  // A correction says back only the part that changed. A newer complete map
  // supersedes older corrections, including a map split across messages.
  let mapEnd = map?.end ?? -1;
  if (selves) for (const [field, key] of [['eight', 'read.first.fix_eight'], ['eighty', 'read.first.fix_eighty'], ['goals', 'read.first.fix']] as const) {
    const fix = weeklyReadBackSpan(said, script, key);
    if (fix && fix.end > (map?.end ?? -1) && fix.values[field]) {
      selves[field] = fix.values[field]!;
      mapEnd = Math.max(mapEnd, fix.end);
    }
  }
  const belief = readBack(said, script.get('belief.name'))?.['belief'];
  const wantsSlotChange = said.some(t => containsWeeklyLine(t, script, 'setup.change_slot'));
  const mappedAt = mapEnd < 0 ? -1 : positions[mapEnd] ?? -1;
  const confirmedAt = transcript.turns.findLastIndex(t => t.speaker === 'agent' && containsWeeklyLine(t.text, script, 'onboarding.confirmed'));
  const onboardingComplete = !!selves && mappedAt >= 0 && confirmedAt > mappedAt
    && confirmsMap(transcript.turns.slice(mappedAt + 1, confirmedAt));

  const outcome: CallOutcome = {
    at: now.toISOString(),
    durationMs: transcript.durationMs,
    actionState: commitment ? 'confirmed' : noAction ? 'declined' : 'unconfirmed',
    ...(proposedAction ? { proposedAction } : {}),
    ...(onboardingComplete ? { onboardingComplete: true } : {}),
    ...(commitment ? { commitment: commitment.text, ...(commitment.day ? { day: commitment.day } : {}) } : {}),
    ...(noAction ? { noAction: true } : {}),
    ...(selves?.['eight'] ? { eight: selves['eight'] } : {}),
    ...(selves?.['eighty'] ? { eighty: selves['eighty'] } : {}),
    ...(selves?.['goals'] ? { goals: selves['goals'] } : {}),
    ...(belief ? { belief } : {}),
    ...(week ? { lastWeek: week } : {}),
  };

  return {
    status: 'completed',
    outcome,
    ...(wantsSlotChange ? { wantsSlotChange } : {}),
    ...(callAgain ? { callAgain } : {}),
    ...(commitment ? {} : { note: 'no commitment was reached' }),
  };
}
/** Agreement to the complete read-back, not assent inferred from politeness. */
export function confirmsAction(turns:readonly Turn[], expectedAction?: string):boolean {
  const text=turns.filter(t=>t.speaker==='caller').map(t=>t.text).join(' ');
  const answer=spokenAnswer(text);
  if (divertsReadBack(text, expectedAction)) return false;
  if(/\b(no|nope|not|wrong|incorrect|but|except|maybe|perhaps|nei|ikke|feil|men|kanskje)\b/.test(answer))return false;
  return /^(yes|yeah|yep|exactly|correct|thats right|that is right|you got it|go ahead|ja|stemmer|riktig|det stemmer)\b/.test(answer);
}
/** A clear acknowledgement, rather than treating any caller speech as agreement.
 * Unknown phrasing leaves onboarding unfinished; the saved map can be checked
 * next time. This deliberately does not try to infer agreement from a story.
 */
function confirmsMap(turns: readonly Turn[]): boolean {
  // A yes to an intervening clarification is not map consent. A later fixed
  // map/correction read-back moves mappedAt past its own question, so a genuine
  // fresh answer to that read-back still reaches this check without it.
  if (turns.some(t => t.speaker === 'agent' && t.text.includes('?'))) return false;
  const text = turns.filter(t => t.speaker === 'caller').map(t => t.text).join(' ');
  const answer = spokenAnswer(text);
  if (divertsReadBack(text)) return false;
  if (/\b(no|nope|none|not|wrong|incorrect|but|except|nej|nei|ikke|feil|men)\b/.test(answer)) return false;
  return /^(yes|yeah|yep|exactly|correct|right|thats right|that is right|you got it|ja|stemmer|riktig|det stemmer)\b/.test(answer);
}

/** A leading yes cannot approve a read-back while the caller is asking something
 * else or changing a detail. This is a conservative storage veto, not a time or
 * booking parser; the live agent must clarify and ask the full read-back again. */
function divertsReadBack(text: string, expectedAction?: string): boolean {
  const answer = spokenAnswer(text);
  // Repeating the exact proposed activity is not a diversion merely because
  // it contains "move", "change" or an already read-back cue. Require both a
  // clear affirmative and an exact match; a different appointment still fails.
  const affirmed = /^(?:yes|yeah|yep|exactly|correct|thats right|that is right|you got it|go ahead|ja|stemmer|riktig|det stemmer)\b\s+(.+)$/.exec(answer)?.[1];
  const activity = (value: string) => value.replace(/^(?:i will|ill|jeg vil|jeg skal)\s+/, '');
  // normalise() intentionally drops digits, so a numeric time can never use
  // this exact-wording exception: 16:30 and 18:30 would otherwise look equal.
  if (!/[?\d]/.test(text) && expectedAction && affirmed && activity(affirmed) === activity(normalise(expectedAction))) return false;
  return text.includes('?')
    || /\b(change|changing|move|moving|reschedule|switch|instead|endre|endrer|flytt|flytte|heller|i stedet)\b/.test(answer)
    || /\b(can|could|would|will) (?:you|we)\b|\b(kan|kunne|vil) (?:du|vi)\b/.test(answer)
    || /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mandag|tirsdag|onsdag|torsdag|fredag|lordag|lørdag|sondag|søndag)\b/i.test(text)
    || /\b(?:at|kl|klokken|clock|half past|quarter past|quarter to|halv|kvart)\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|ett|to|tre|fire|fem|seks|sju|syv|åtte|ni|ti|elleve|tolv)\b|\b\d{1,2}:\d{2}\b/i.test(text);
}

/** Narrow explicit choices, not a general intent classifier. */
function explicitNoAction(text: string): boolean {
  if (/^i(?:d| would) rather skip (?:choosing|picking) (?:anything|an action|a commitment)(?: today| this week)?$/.test(spokenAnswer(text))) return true;
  if (/^(actually |then |no |nei )?(no (new )?(action|commitment)( this week)?|i (dont|do not) want (an action|a commitment)|ingen (handling|forpliktelse)( denne uken)?)\b/.test(spokenAnswer(text))) return true;
  // A caller can explain the week before declining a new action in the same
  // turn. Accept only a complete first-person choice clause, not a quoted
  // third-party remark, a request for advice or a temporary timing condition.
  return text.split(/[.!?]+\s*|\r?\n/).some(clause =>
    /^i (?:dont|do not) want to (?:choose|pick) (?:an?|a new) (?:action|commitment)(?: this week)?(?: either)?$/.test(spokenAnswer(clause)));
}

/** Ignore only leading non-semantic speech fillers. Keep the existing
 * affirmative, negative, correction and diversion rules exactly as before. */
function spokenAnswer(text: string): string {
  return normalise(text).replace(/^(?:(?:uh|um|erm|eh|ehm|hm|hmm|øh|öh)\s+)+/u, '');
}
