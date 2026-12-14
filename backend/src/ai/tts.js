// Interviewer voice. The client plays the audio; the server decides the words and can synthesise them.
// Stub returns the text and an estimated duration with no audio, so the client can still show the turn.

export function makeTts(cfg = {}) {
  const provider = cfg.provider || 'stub'
  const estimate = (text) => Math.round((String(text).split(/\s+/).filter(Boolean).length / 2.6) * 1000)
  if (provider === 'stub') {
    return {
      name: 'tts-stub',
      provider,
      real: false,
      async speak(text) { return { provider: 'stub', text, audio_base64: null, content_type: null, duration_ms_estimate: estimate(text), note: 'Stub: speak this with the browser voice, or set TTS_PROVIDER for server audio.' } },
    }
  }
  return {
    name: `tts-${provider}`,
    provider,
    real: true,
    async speak(text) {
      const res = await fetch(`${cfg.baseUrl}/audio/speech`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify({ model: cfg.model, input: text, voice: process.env.TTS_VOICE || 'alloy', response_format: 'mp3' }),
      })
      if (!res.ok) throw Object.assign(new Error(`Speech synthesis failed (${res.status}).`), { code: 'tts_failed', retryable: res.status >= 500 })
      const buf = Buffer.from(await res.arrayBuffer())
      return { provider, text, audio_base64: buf.toString('base64'), content_type: 'audio/mpeg', duration_ms_estimate: estimate(text) }
    },
  }
}
