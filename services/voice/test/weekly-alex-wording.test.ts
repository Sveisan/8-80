import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { weeklyFlow, weeklyFlowRoles, type WeeklyFlow } from '../src/agent/weekly-flow.ts';
import { loadScript } from '../src/script.ts';
import { settle, type Turn } from '../src/call/outcome.ts';
import { composeRecap } from '../src/recap/compose.ts';

const script = loadScript();
const fixture = JSON.parse(brotliDecompressSync(readFileSync(new URL('./fixtures/weekly-flow-pr91-predecessor.json.br', import.meta.url))).toString()) as { flows: { first: WeeklyFlow; return: WeeklyFlow } };
const a = (text: string): Turn => ({ speaker: 'agent', text });
const c = (text: string): Turn => ({ speaker: 'caller', text });
const line = (id: string, values: Record<string, string> = {}) => script.get(id)!.replace(/\{\{([^}]+)\}\}/g, (_, key: string) => values[key] ?? key);
const finish = (turns: Turn[]) => settle({ providerCallId: 'fictional-editorial-review', durationMs: 360_000, turns }, script, new Date('2026-11-29T12:00:00Z'), { strictActionAgreement: true });

test('wording changes preserve PR91 phase boundaries, spoken markers, bindings and waiting conditions', () => {
  for (const role of weeklyFlowRoles) {
    const current = weeklyFlow(role), previous = fixture.flows[role.endsWith('first') ? 'first' : 'return'];
    assert.deepEqual(current.edges, previous.edges);
    assert.deepEqual(current.nodes.map(n => [n.key, n.type]), previous.nodes.map(n => [n.key, n.type]));
    for (const node of current.nodes) {
      const old = previous.nodes.find(n => n.key === node.key)!;
      if (node.type !== 'subagent') assert.deepEqual(node, old);
      else {
        const withoutPrompt = (n: typeof node) => { const config = { ...n.config }; delete config.system_prompt_override; return config; };
        assert.deepEqual(withoutPrompt(node), withoutPrompt(old));
        const prompt = String(node.config?.system_prompt_override);
        assert.match(prompt, /at most ONE optional longer-view reflection/);
        assert.match(prompt, /Never call them inconsistent/);
        assert.match(prompt, /Neither reflection changes the fixed map or action read-back/);
        assert.doesNotMatch(prompt, /Alex|seagull|sister put it on the fridge|kettle late/);
      }
    }
  }
});

test('returning day and moment questions remain optional and do not restart answered stages', () => {
  for (const role of ['return', 'female-return'] as const) {
    const prompt = String(weeklyFlow(role).nodes.find(n => n.key === 'conversation')!.config?.system_prompt_override);
    assert.ok(prompt.includes(script.get('open.return.day')!));
    assert.ok(prompt.includes(script.get('read.eight.moment')!));
    assert.ok(prompt.includes(script.get('read.eighty.moment')!));
    assert.match(prompt, /Skip it if they already described their day, gave the action update/);
    assert.match(prompt, /A volunteered answer already covers its perspective; skip the question/);
    assert.match(prompt, /At most one question for each perspective/);
    assert.match(prompt, /Driving and privacy checks take priority/);
  }
});

test('a longer-view reflection cannot become action agreement, a map or a saved commitment', () => {
  const prefix = [c('I like practising the violin, but I worry a routine will feel like work.'),
    a(line('reflection.days_years')), c('That is an interesting thought.'),
    a(line('next.ask.from_focus', { focus: 'playing the violin' })), c('Play the violin for ten minutes after lunch.'),
    a(line('next.confirm', { commitment: 'play the violin for ten minutes after lunch' }))];
  for (const reply of ['Thanks.', 'Let me think.', 'That is an interesting thought.', 'Yes, but make it five minutes.']) {
    const result = finish([...prefix, c(reply)]);
    assert.equal(result.outcome?.commitment, undefined);
    assert.equal(result.outcome?.onboardingComplete, undefined);
    assert.equal(result.outcome?.eight, undefined);
    assert.equal(result.outcome?.eighty, undefined);
  }
});

test('first and returning editorial exchanges keep only the explicitly confirmed caller action in the recap', () => {
  const map = [c('My younger self would enjoy playing music. I want time with friends and to learn a tune.'),
    a(line('read.first.keep', { eight: 'playing music', eighty: 'time with friends', goals: 'learn a tune' })),
    c('Yes, that is right.'), a(line('onboarding.confirmed'))];
  for (const first of [true, false]) {
    const turns = [...(first ? map : [c('I played the tune last time.'), a(line('last.did'))]),
      c('I like it, but I worry a routine will feel like work.'), a(line('reflection.days_years')),
      c('I would like to play the violin for ten minutes after lunch.'),
      a(line('next.confirm', { commitment: 'play the violin for ten minutes after lunch' })),
      c('Yes, that is the action I want you to remember.'), a(line('next.agreed')), c('Goodbye.'), a('Take care.')];
    const result = finish(turns);
    assert.equal(result.status, 'completed');
    assert.equal(result.outcome?.commitment, 'play the violin for ten minutes after lunch');
    assert.equal(result.outcome?.onboardingComplete, first ? true : undefined);
    const recap = composeRecap(result.outcome!, script);
    assert.match(recap.body, /play the violin for ten minutes after lunch/i);
    assert.doesNotMatch(recap.body, /consistent|inconsistent|days look|years look|Alex|kitchen table/i);
  }
});
