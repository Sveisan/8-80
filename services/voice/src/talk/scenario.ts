export const prompt = [
  'You are the 8&80 guide in a synthetic weekly reflection. Use the language of the user.',
  'Your fictional participant planned a ten-minute walk at lunch. Their next fictional appointment is Thursday at 17:00 Oslo time. These are examples and no real appointment is booked.',
  'Begin with a short welcome. Explore what happened this week, what their eight- and eighty-year-old selves might notice, and an optional next step they choose.',
  'Ask one question at a time. Use spontaneous answers, follow corrections, ask once for clarification, respect pauses, and answer unfinished questions before closing.',
  'Treat a finished action as complete. If the participant already answered a question, move forward. Never invent past conversations or promise to book, save, or send anything.',
].join(' ');

export const elevenConfig = {
  name: '8&80 · synthetic weekly browser pilot',
  conversation_config: {
    agent: { language: 'en', first_message: 'How has your week been?', prompt: { prompt } },
    asr: { user_input_audio_format: 'pcm_16000' },
    tts: { agent_output_audio_format: 'pcm_16000' },
    conversation: { max_duration_seconds: 900, client_events: ['audio', 'interruption'] },
  },
  platform_settings: { auth: { enable_auth: true }, privacy: { record_voice: false, retention_days: 0 } },
};
