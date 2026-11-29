# Browser voice pilot

The account page links eligible allowlisted weekly callers to /me/talk. Each session uses fictional weekly context shared by both arms. The pilot does not read or update customer memory, call history or appointments.

Run the following from the repository root to inspect the dedicated ElevenLabs agent configuration.

```sh
node --import tsx services/voice/src/talk/provision.ts
```

With a server-side ELEVENLABS_API_KEY, passing --create creates a new private agent and prints its identifier. Use the resulting TALK_ELEVEN_AGENT_ID. Provision once and retain the identifier. Verify the provider's effective model, duration limit, privacy settings and PCM audio settings on its console before inviting testers.

Set TALK_PILOT_HASHES to comma-separated existing tester account hashes on the application server. For OpenAI, set OPENAI_API_KEY and TALK_OPENAI_ENABLED=true. TALK_OPENAI_MODEL defaults to gpt-realtime-2.1-mini. Keep all provider credentials on the server. The authenticated account must be eligible for weekly calls and available. Production microphone use needs HTTPS. The public reverse proxy must allow /me/talk and /me/talk/client.js through to the control server.

The pilot allows six starts per UTC day and a one-minute interval per account within a control-server process. These counters reset at restart. A browser timer closes sessions after 15 minutes. The ElevenLabs agent also enforces its configured duration. When OpenAI returns a call ID the server schedules a hangup. Set separate provider project budgets before a public rollout. Live microphone behavior, mobile device compatibility and actual charges require measured test sessions.
