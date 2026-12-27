import test from 'node:test';
import assert from 'node:assert/strict';
import { pilotAllowed, startTalk, talkPage } from '../src/talk/pilot.ts';
import { elevenConfig, prompt } from '../src/talk/scenario.ts';

test('pilot gates, private URL, synthetic model session and duplicate start', async t => {
  const values = { TALK_PILOT_HASHES: 'tester', OPENAI_API_KEY: 'fake', TALK_OPENAI_ENABLED: 'true', ELEVENLABS_API_KEY: 'fake', TALK_ELEVEN_AGENT_ID: 'agent' };
  const old = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  t.after(() => { for (const [key, value] of Object.entries(old)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const account = { paused: false, billing: 'comped', canCall: true };
  assert.equal(pilotAllowed('tester', account), true);
  assert.equal(pilotAllowed('unknown', account), false);
  assert.equal(pilotAllowed('tester', { ...account, onHold: true }), false);
  assert.match(talkPage(), /OpenAI Realtime/);
  const mock = t.mock.method(globalThis, 'fetch', async (url: string | URL, init: RequestInit) => {
    if (String(url).startsWith('https://api.elevenlabs.io/')) return Response.json({ signed_url: 'wss://api.elevenlabs.io/test' });
    const form = init.body as FormData;
    assert.equal(JSON.parse(String(form.get('session'))).instructions, prompt);
    assert.equal(elevenConfig.conversation_config.agent.prompt.prompt, prompt);
    return new Response('v=0\r\n');
  });
  assert.equal((await startTalk('a','openai','wrong')).status, 400);
  assert.equal((await startTalk('a','openai','v=0')).status, 200);
  assert.equal((await startTalk('a','openai','v=0')).status, 429);
  assert.deepEqual((await startTalk('b','elevenlabs','')).body, { url: 'wss://api.elevenlabs.io/test' });
  assert.equal(mock.mock.callCount(), 2);
});
