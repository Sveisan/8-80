/* global document, window, AudioContext, navigator, WebSocket, atob, btoa, URLSearchParams, AbortController, setTimeout, clearTimeout, fetch, Audio, RTCPeerConnection */
// Browser-only audio transport for a private ElevenLabs PCM agent.
const startButton = document.querySelector('#start');
const endButton = document.querySelector('#end');
const statusLine = document.querySelector('#status');
const provider = document.querySelector('#provider');
let active;

function finish(run, message) {
  if (run !== active) return;
  active = undefined;
  clearTimeout(run.timer);
  run.abort.abort();
  run.socket?.close();
  run.peer?.close();
  if (run.audio) run.audio.srcObject = null;
  provider.disabled = false;
  run.stream?.getTracks().forEach(track => track.stop());
  run.context?.close().catch(() => {});
  startButton.disabled = false;
  endButton.disabled = true;
  statusLine.textContent = message;
}

function handleEvent(run, event) {
  const message = JSON.parse(event.data);
  if (message.type === 'conversation_initiation_metadata') {
    const metadata = message.conversation_initiation_metadata_event;
    if (metadata.user_input_audio_format !== 'pcm_16000' || !/^pcm_(16000|22050|24000|44100|48000)$/.test(metadata.agent_output_audio_format)) {
      throw new Error('Unsupported agent audio format.');
    }
    run.rate = Number(metadata.agent_output_audio_format.slice(4));
    statusLine.textContent = 'Listening. You can speak now.';
  } else if (message.type === 'ping') {
    run.socket.send(JSON.stringify({ type: 'pong', event_id: message.ping_event.event_id }));
  } else if (message.type === 'interruption') {
    for (const source of run.playing) source.stop();
    run.playing.clear();
    run.nextAudio = 0;
  } else if (message.type === 'audio' && run.rate) {
    const binary = atob(message.audio_event.audio_base_64);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const pcm = new DataView(bytes.buffer);
    const buffer = run.context.createBuffer(1, bytes.length / 2, run.rate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = pcm.getInt16(i * 2, true) / 32768;
    const source = run.context.createBufferSource();
    source.buffer = buffer;
    source.connect(run.context.destination);
    run.playing.add(source);
    source.onended = () => run.playing.delete(source);
    const at = Math.max(run.context.currentTime, run.nextAudio);
    source.start(at);
    run.nextAudio = at + buffer.duration;
  }
}

startButton.onclick = async () => {
  if (active) return;
  const run = { abort: new AbortController(), playing: new Set(), nextAudio: 0 };
  active = run;
  startButton.disabled = true;
  provider.disabled = true;
  endButton.disabled = false;
  statusLine.textContent = 'Connecting…';
  try {
    if (provider.value === 'elevenlabs') {
      run.context = new AudioContext({ sampleRate: 16000 });
      await run.context.resume();
    }
    if (run !== active) return;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true } });
    if (run !== active) { stream.getTracks().forEach(track => track.stop()); return; }
    run.stream = stream;
    const form = new URLSearchParams({ provider: provider.value });
    if (provider.value === 'openai') {
      run.peer = new RTCPeerConnection();
      run.audio = new Audio();
      run.audio.autoplay = true;
      run.peer.ontrack = event => { run.audio.srcObject = event.streams[0]; };
      run.peer.addTrack(stream.getAudioTracks()[0], stream);
      const channel = run.peer.createDataChannel('oai-events');
      channel.onopen = () => {
        statusLine.textContent = 'Listening. You can speak now.';
        channel.send(JSON.stringify({ type: 'response.create' }));
      };
      run.peer.onconnectionstatechange = () => {
        if (['failed', 'closed'].includes(run.peer.connectionState)) finish(run, 'Conversation ended.');
      };
      const offer = await run.peer.createOffer();
      await run.peer.setLocalDescription(offer);
      form.set('sdp', offer.sdp);
    }
    const response = await fetch('/me/talk', { method: 'POST', body: form, signal: run.abort.signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Voice is unavailable.');
    if (active !== run) return;
    run.timer = setTimeout(() => finish(run, 'Pilot time complete.'), 15 * 60 * 1000);
    if (run.peer) {
      await run.peer.setRemoteDescription({ type: 'answer', sdp: data.sdp });
      return;
    }
    run.socket = new WebSocket(data.url);
    run.socket.onopen = () => {
      if (active !== run) return;
      run.socket.send(JSON.stringify({ type: 'conversation_initiation_client_data' }));
      const microphone = run.context.createMediaStreamSource(stream);
      const capture = run.context.createScriptProcessor(2048, 1, 1);
      microphone.connect(capture);
      capture.connect(run.context.destination);
      run.capture = capture;
      capture.onaudioprocess = event => {
        if (!run.rate || run.socket.readyState !== WebSocket.OPEN) return;
        const samples = event.inputBuffer.getChannelData(0);
        const pcm = new Uint8Array(samples.length * 2);
        const view = new DataView(pcm.buffer);
        for (let i = 0; i < samples.length; i++) view.setInt16(i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
        run.socket.send(JSON.stringify({ user_audio_chunk: btoa(String.fromCharCode(...pcm)) }));
      };
    };
    run.socket.onmessage = event => {
      if (run !== active) return;
      try { handleEvent(run, event); } catch { finish(run, 'The audio connection failed. Please try again.'); }
    };
    run.socket.onerror = () => finish(run, 'Could not connect. Please try again.');
    run.socket.onclose = () => finish(run, 'Conversation ended.');
  } catch (error) {
    finish(run, error.name === 'NotAllowedError' ? 'Allow microphone access to start.' : error.message || 'Please try again.');
  }
};
endButton.onclick = () => active && finish(active, 'Conversation ended.');
window.addEventListener('pagehide', () => active && finish(active, 'Conversation ended.'));
