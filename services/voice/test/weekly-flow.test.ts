import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weeklyFlow, weeklyFlowRoles, assertAcyclicWeeklyFlow, bindWeeklyFlow } from '../src/agent/weekly-flow.ts';
import { settle } from '../src/call/outcome.ts';
import { loadScript } from '../src/script.ts';
import type { Turn } from '../src/call/outcome.ts';
import { weeklyFlowProbePlan } from '../src/quality/weekly-flow-probes.ts';
import { CONSOLE_VARIABLES } from '../src/prompt.ts';

const script = loadScript();
const a = (text: string): Turn => ({ speaker: 'agent', text });
const c = (text: string): Turn => ({ speaker: 'caller', text });
const fullMap = script.get('read.first.keep')!.replace('{{eight}}', 'playing games').replace('{{eighty}}', 'time with family').replace('{{goals}}', 'learn to sail');
const outcome = (turns: Turn[]) => settle({ providerCallId: 'fictional', durationMs: 160_000, turns }, script).outcome;

test('both first-call voice flows receive the new day-to-eight transition', () => {
  for (const role of weeklyFlowRoles.filter(role => role.endsWith('first'))) {
    const introduction = weeklyFlow(role).nodes.find(node => node.key === 'introduction');
    const prompt = String(introduction?.config?.system_prompt_override);
    assert.match(prompt, /Respond briefly to the detail before changing subject/);
    assert.ok(prompt.includes(script.get('open.first.transition')!));
    assert.ok(prompt.includes(script.get('eight.home')!));
    assert.match(prompt, /Wait for a clear yes before offering the scene/);
  }
});

test('both return flows repair unclear turns and preserve the caller’s floor before farewell', () => {
  for (const role of weeklyFlowRoles.filter(role => role.endsWith('return'))) {
    const flow = weeklyFlow(role);
    const conversation = flow.nodes.find(node => node.key === 'conversation')!;
    const text = String(conversation.config?.system_prompt_override);
    assert.ok(text.includes(script.get('open.return.recover')!));
    assert.ok(text.includes(script.get('read.return.recover')!));
    assert.match(text, /Follow the driving callback rule immediately/);
    assert.match(text, /A perspective the caller volunteers counts as answered/);
    assert.match(text, /before the full read-back/);
    for (const key of ['conversation', 'action_answer', 'post_action']) {
      const node = flow.nodes.find(node => node.key === key)!;
      const close = (node.config?.exit_conditions as Array<{name: string; description: string}>).find(condition => condition.name === 'caller_done');
      assert.match(close?.description ?? '', /followed by a question, feedback or a new topic is an open turn/);
      assert.match(close?.description ?? '', /clarify whether the answer or the call is done/);
      assert.match(close?.description ?? '', /direct request to end the call still qualifies immediately/);
    }
  }
});

test('statement handoffs speak an entry question while answer checkpoints retain a silent entry', () => {
  for (const role of weeklyFlowRoles) {
    const flow = weeklyFlow(role);
    const post = flow.nodes.find(n => n.key === 'post_action')!;
    assert.equal(post.config?.first_message, script.get('close.flow_offer'));
    assert.match(String(post.config?.system_prompt_override), /Thanks, okay or silence alone do not answer it/);
    for (const key of ['introduction', 'map_answer', 'action_answer']) {
      const checkpoint = flow.nodes.find(n => n.key === key);
      if (checkpoint) assert.equal(checkpoint.config?.first_message, undefined, key + ' must not talk over its pending answer');
    }
    const conversation = flow.nodes.find(n => n.key === 'conversation')!;
    assert.equal(conversation.config?.first_message, role.endsWith('first') ? script.get('work.flow_entry') : undefined);
    assert.match(String(conversation.config?.system_prompt_override), /If you accidentally asked the invitation anyway, use their existing choice/);
  }
});

test('entry questions and acknowledgements cannot supply map or action consent', () => {
  const confirm = script.get('next.confirm')!.replace('{{commitment}}', 'do something fun');
  for (const reply of [[], [c('Let me think.')], [c('Okay.')], [c('Thanks.')]]) {
    assert.equal(outcome([a(fullMap), ...reply, a(script.get('onboarding.confirmed')!), a(script.get('work.flow_entry')!)])?.onboardingComplete, undefined);
    assert.equal(outcome([c('Do something fun.'), a(confirm), ...reply, a(script.get('next.agreed')!), a(script.get('close.flow_offer')!)])?.commitment, undefined);
  }
  const good = outcome([a(fullMap), c('Uh, yeah, I guess so.'), a(script.get('onboarding.confirmed')!),
    a(script.get('work.flow_entry')!), c('The last one. Do something fun.'), a(confirm), c('Yeah.'),
    a(script.get('next.agreed')!), a(script.get('close.flow_offer')!), c('No, thank you.'), a('Take care.')]);
  assert.equal(good?.onboardingComplete, true);
  assert.equal(good?.commitment, 'do something fun');
});

test('provider pause probes carry each actual phase prompt without claiming exit or audio evidence', () => {
  const plan = weeklyFlowProbePlan('a'.repeat(40));
  assert.equal(plan.probes.length, 20);
  assert.equal(plan.phaseExitsTested, false); assert.equal(plan.voiceApproved, false);
  for (const p of plan.probes) {
    assert.equal(p.prompt, weeklyFlow(p.role).nodes.find(n => n.key === p.phase)?.config?.system_prompt_override);
    assert.equal(p.definition.config.expected_tool, 'skip_turn');
  }
  assert.throws(() => weeklyFlowProbePlan('not-a-revision'));
});

test('all private routes are acyclic and reject the provider-refused PR56 return edges before binding', () => {
  for (const role of weeklyFlowRoles) {
    const flow = weeklyFlow(role);
    assert.doesNotThrow(() => assertAcyclicWeeklyFlow(flow));
    for (const marker of ['action_kept', 'action_declined']) {
      assert.deepEqual(flow.edges.filter(e => e.from === marker), [{ from: marker, to: 'post_action', type: 'default' }]);
      const regression = structuredClone(flow);
      regression.edges.find(e => e.from === marker)!.to = 'conversation';
      assert.throws(() => assertAcyclicWeeklyFlow(regression), /must be acyclic/);
      assert.throws(() => bindWeeklyFlow(regression, []), /must be acyclic/);
    }
    const post = flow.nodes.find(n => n.key === 'post_action')!;
    assert.equal(post.config?.max_turns, 0);
    assert.deepEqual(flow.edges.filter(e => e.from === post.key), [
      { from: 'post_action', to: 'farewell', type: 'llm_condition', condition: 'caller_done' },
    ]);
    assert.match(String(post.config?.system_prompt_override), /handle later corrections HERE/);
    assert.match(String(post.config?.system_prompt_override), /wait for a NEW explicit answer/);
  }
});

test('later action revisions still require fresh approval and no second flow-owned marker', () => {
  const original = script.get('next.confirm')!.replace('{{commitment}}', 'read a book');
  const revised = script.get('next.confirm')!.replace('{{commitment}}', 'visit the library');
  const prefix = [a(original), c('Yes.'), a(script.get('next.agreed')!),
    c('I would rather visit the library.'), a(revised)];
  assert.equal(outcome([...prefix, c('Thanks, goodbye.')])?.commitment, undefined);
  assert.equal(outcome([...prefix, c('Yes, that is right.'), a('That is your updated choice.')])?.commitment, 'visit the library');
  assert.equal(outcome([...prefix, c('Yes, move my weekly call.'), a(script.get('setup.change_slot')!)])?.commitment, undefined);
});

test('the observed premature kept-map marker never completes onboarding', () => {
  for (const gap of [[], [c('Mhm.')], [c('Um, I...')]]) {
    const result = outcome([c('Yes.'), a(fullMap), ...gap, a(script.get('onboarding.confirmed')!), c('Goodbye.')]);
    assert.equal(result?.onboardingComplete, undefined);
    assert.equal(result?.commitment, undefined);
  }
  assert.equal(outcome([a(fullMap), c('Yes.'), a(script.get('onboarding.confirmed')!)])?.onboardingComplete, true);
});

test('a corrected map still needs a fresh answer after that correction', () => {
  const fix = script.get('read.first.fix_eighty')!.replace('{{eighty}}', 'time outdoors');
  const prefix = [a(fullMap), c('No, time outdoors at eighty.'), a(fix)];
  assert.equal(outcome([...prefix, a(script.get('onboarding.confirmed')!)])?.onboardingComplete, undefined);
  const good = outcome([...prefix, c('Yes, exactly.'), a(script.get('onboarding.confirmed')!)]);
  assert.equal(good?.onboardingComplete, true);
  assert.equal(good?.eighty, 'time outdoors');
});

test('every weekly route removes model hangup and puts one non-interruptible farewell before end', () => {
  for (const role of weeklyFlowRoles) {
    const flow = weeklyFlow(role);
    for (const m of JSON.stringify(flow).matchAll(/\{\{([^}]+)\}\}/g)) assert.ok(CONSOLE_VARIABLES.some(key => key === m[1]), 'model-filled read-back slots must not become provider variables');
    const phases = flow.nodes.filter(n => n.type === 'subagent');
    assert.ok(phases.length);
    for (const phase of phases) {
      assert.deepEqual(phase.config?.tools_filter, ['skip_turn', 'weekly_assist']);
      assert.equal(phase.config?.max_turns, 0, 'no silent turn-ceiling shortcut to the end');
      assert.match(String(phase.config?.system_prompt_override), /no new caller answer has arrived/);
      assert.match(String(phase.config?.system_prompt_override), /Do not say goodbye/);
      assert.ok(!flow.edges.some(e => e.from === phase.key && e.type === 'default'));
    }
    const end = flow.nodes.find(n => n.type === 'end')!;
    const intoEnd = flow.edges.filter(e => e.to === end.key);
    assert.deepEqual(intoEnd, [{ from: 'farewell', to: 'end', type: 'default' }]);
    assert.deepEqual(flow.nodes.find(n => n.key === 'farewell'), {
      key: 'farewell', type: 'say', config: { text: 'Take care.', allow_interruptions: false },
    });
    assert.equal(end.config, undefined, 'no second farewell queued by the end node');
    for (const edge of flow.edges.filter(e => e.to === 'farewell')) assert.equal(edge.condition, 'caller_done');
    assert.equal(flow.nodes.filter(n => n.key === 'greeting').length, 1);
    for (const edge of flow.edges) {
      assert.ok(flow.nodes.some(n => n.key === edge.from));
      assert.ok(flow.nodes.some(n => n.key === edge.to));
    }
  }
});

test('a first-call map can only reach its kept marker through the answer phase', () => {
  for (const role of ['first', 'female-first'] as const) {
    const flow = weeklyFlow(role);
    assert.deepEqual(flow.edges.filter(e => e.to === 'map_kept'), [
      { from: 'map_answer', to: 'map_kept', type: 'llm_condition', condition: 'map_agreed' },
    ]);
    assert.ok(!flow.edges.some(e => e.from === 'introduction' && e.to === 'conversation'));
    const wait = flow.nodes.find(n => n.key === 'map_answer')!;
    assert.match(String(wait.config?.system_prompt_override), /yes given BEFORE the read-back/);
    assert.match(String(wait.config?.system_prompt_override), /correction.*NEW explicit agreement/s);
    assert.ok(flow.edges.some(e => e.from === 'map_answer' && e.condition === 'caller_done' && e.to === 'farewell'));
    assert.ok(flow.edges.some(e => e.from === 'map_answer' && e.condition === 'map_declined' && e.to === 'conversation'));
  }
  assert.ok(weeklyFlow('return').nodes.every(n => !n.key.startsWith('map_')));
});

test('all four routes put the action marker behind a distinct fresh-answer checkpoint', () => {
  for (const role of weeklyFlowRoles) {
    const flow = weeklyFlow(role);
    assert.deepEqual(flow.edges.filter(e => e.to === 'action_kept'), [
      { from: 'action_answer', to: 'action_kept', type: 'llm_condition', condition: 'action_agreed' },
    ]);
    assert.deepEqual(flow.edges.filter(e => e.to === 'action_answer'), [
      { from: 'conversation', to: 'action_answer', type: 'llm_condition', condition: 'action_asked' },
    ]);
    assert.ok(!flow.edges.some(e => e.from === 'action_answer' && e.type === 'default'));
    const wait = flow.nodes.find(n => n.key === 'action_answer')!;
    assert.match(String(wait.config?.system_prompt_override), /A yes about the weekly call.*cannot approve the action/);
    const agree = (wait.config?.exit_conditions as Array<{name: string; description: string}>).find(c => c.name === 'action_agreed')!;
    assert.match(agree.description, /repeated COMPLETE read-back and fresh explicit agreement/);
    assert.equal(flow.nodes.find(n => n.key === 'action_kept')?.config?.text, script.get('next.agreed'));
    assert.ok(flow.edges.some(e => e.from === 'action_answer' && e.condition === 'caller_done' && e.to === 'farewell'));
  }
});
