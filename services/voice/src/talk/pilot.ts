import { prompt } from './scenario.ts';
import type { AccountState } from '../link/account.ts';

export function providers(): string[] {
  const result: string[] = [];
  if (process.env.ELEVENLABS_API_KEY && process.env.TALK_ELEVEN_AGENT_ID) result.push('elevenlabs');
  if (process.env.TALK_OPENAI_ENABLED === 'true' && process.env.OPENAI_API_KEY) result.push('openai');
  return result;
}

export function pilotAllowed(hash: string, state?: AccountState): boolean {
  return !!(state?.canCall && !state.paused && !state.onHold &&
    process.env.TALK_PILOT_HASHES?.split(',').map(value => value.trim()).includes(hash) &&
    providers().length);
}

const nextStart = new Map<string, number>();

const daily = new Map<string, { date: string; starts: number }>();

export async function startTalk(hash: string, provider: string, sdp: string): Promise<{ status: number; body: object }> {
  if (!providers().includes(provider)) return { status: 400, body: { error: 'Provider unavailable.' } };
  if (provider === 'openai' && (!sdp.startsWith('v=0') || sdp.length > 64_000)) return { status: 400, body: { error: 'Invalid audio offer.' } };
  const now = Date.now();
  const date = new Date(now).toISOString().slice(0, 10);
  const prior = daily.get(hash);
  const usage = prior?.date === date ? prior : { date, starts: 0 };
  if (usage.starts >= 6) return { status: 429, body: { error: 'Daily pilot limit reached.' } };
  if ((nextStart.get(hash) ?? 0) > now) return { status: 429, body: { error: 'Please wait one minute before starting again.' } };
  nextStart.set(hash, now + 60_000);
  usage.starts++;
  daily.set(hash, usage);
  try {
    if (provider === 'openai') {
      const form = new FormData();
      form.set('sdp', sdp);
      form.set('session', JSON.stringify({
        type: 'realtime', model: process.env.TALK_OPENAI_MODEL || 'gpt-realtime-2.1-mini',
        instructions: prompt,
        max_output_tokens: 384,
      }));
      const response = await fetch('https://api.openai.com/v1/realtime/calls', {
        method: 'POST', headers: { authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
        body: form, signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error('Session unavailable');
      const answer = await response.text();
      if (!answer.startsWith('v=0')) throw new Error('Invalid session');
      const call = response.headers.get('location')?.split('/').pop();
      if (call && /^rtc_[a-zA-Z0-9_-]+$/.test(call)) {
        setTimeout(() => {
          void fetch('https://api.openai.com/v1/realtime/calls/' + call + '/hangup', {
            method: 'POST', headers: { authorization: 'Bearer ' + process.env.OPENAI_API_KEY }, signal: AbortSignal.timeout(5000),
          }).catch(() => {});
        }, 15 * 60_000).unref();
      }
      return { status: 200, body: { sdp: answer } };
    }
    const url = new URL('https://api.elevenlabs.io/v1/convai/conversation/get-signed-url');
    url.searchParams.set('agent_id', process.env.TALK_ELEVEN_AGENT_ID!);
    const response = await fetch(url, {
      headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY! }, signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      const payload = await response.json() as { signed_url?: string };
      if (payload.signed_url?.startsWith('wss://api.elevenlabs.io/')) return { status: 200, body: { url: payload.signed_url } };
    }
  } catch { /* A provider failure is safe to retry. */ }
  nextStart.delete(hash);
  return { status: 503, body: { error: 'Voice is unavailable. Please try again.' } };
}

export const talkPage = () => `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Talk now · 8&amp;80</title>
<style>body{font:1.1rem/1.6 system-ui;max-width:32rem;margin:12vh auto;padding:1.5rem;color:#282725;background:#faf8f3}button{font:inherit;padding:.55rem 1rem;border-radius:.5rem}button,a{cursor:pointer}a{color:inherit}</style>
<main><a href="/me">Back to your account</a><h1>Talk now</h1>
<p>Try a weekly reflection. Use an invented situation for this pilot. Starting shares your microphone audio with the selected provider. Your account memory and appointments stay separate.</p>
<label>Voice provider <select id="provider">${providers().map(id => '<option value="' + id + '">' + (id === 'openai' ? 'OpenAI Realtime' : 'ElevenLabs') + '</option>').join('')}</select></label><p>Sessions last up to 15 minutes.</p>
<button id="start">Start conversation</button> <button id="end" disabled>End</button>
<p id="status" role="status" aria-live="polite">Microphone access is required.</p></main>
<script src="/me/talk/client.js" defer></script></html>`;
