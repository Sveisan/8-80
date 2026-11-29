import { elevenConfig } from './scenario.ts';

// Printing a config is the default. Creating a new dedicated pilot is explicit.
if (!process.argv.includes('--create')) {
  console.log(JSON.stringify(elevenConfig, null, 2));
} else {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error('ELEVENLABS_API_KEY is required');
  const response = await fetch('https://api.elevenlabs.io/v1/convai/agents/create', {
    method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify(elevenConfig), signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error('Agent creation returned HTTP ' + response.status);
  const result = await response.json() as { agent_id: string };
  console.log('TALK_ELEVEN_AGENT_ID=' + result.agent_id);
}
