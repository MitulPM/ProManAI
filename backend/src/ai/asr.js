// Speech to text. One interface, two implementations.
// The design has the browser do a fast first-pass transcript and the server produce the accurate one;
// either way the server stores what it is given here.

const SYNTHETIC = {
  'product-sense': 'I would start with the shop owners who lose a sale when a payment fails, because they feel it immediately. My first step would be to segment them by how many payments they take a day, then pick the group with the highest volume. For that group I would test a clearer confirmation screen, measure whether repeat use goes up, and accept slower checkout for fewer failed payments.',
  execution: 'I would tell engineering and the commercial owner on the same call, in the same hour, and put the date question to them rather than deciding alone. Then I would cut the lowest-value scope item, write down what we are not shipping, and confirm the new plan in writing. The risk I would watch is that the cut item was the reason the customer wanted the feature, so I would check that with the account owner first.',
  metrics: 'I would define the metric and its denominator before looking for causes, then cut the drop by platform, channel, new against returning users, and release timing. That tells me whether it is a mix shift or a real behavioural change. If it is real, I would look at the funnel step where it starts, and I would check a guardrail metric before calling the fix a success.',
  strategy: 'I would start from what the segment needs that we cannot serve today, and whether we can serve it without diluting the core product. My worry is that entering early costs us focus, so I would set a small bet with a clear kill criterion, and I would say out loud what we are choosing not to do. If the market moves against us in a year, the option to stop should still be cheap.',
  behavioral: 'In my last project the engineering lead disagreed with the priority I had set. I asked for thirty minutes, walked through the customer evidence I had, and asked what would change his mind. He pointed out a maintenance cost I had not counted, so I changed the order and gave him the reason in writing. It was slower than deciding alone, but the plan held because he had shaped it.',
}

function stubAnswer(category, questionText) {
  const body = SYNTHETIC[category] || SYNTHETIC['product-sense']
  return `${body} (Stub transcript for: ${String(questionText || '').slice(0, 60)})`
}

export function makeAsr(cfg = {}) {
  const provider = cfg.provider || 'stub'
  if (provider === 'stub') {
    return {
      name: 'asr-stub',
      provider,
      real: false,
      async transcribe({ transcript, category, questionText }) {
        if (transcript && String(transcript).trim()) return { text: String(transcript).trim(), provider: 'client', synthetic: false }
        return { text: stubAnswer(category, questionText), provider: 'stub', synthetic: true }
      },
    }
  }
  // OpenAI-compatible transcription endpoint (Qwen ASR on DashScope compatible mode, Whisper, Groq, ...).
  return {
    name: `asr-${provider}`,
    provider,
    real: true,
    async transcribe({ audioBase64, mime = 'audio/webm', transcript, language = 'en' }) {
      if (transcript && String(transcript).trim()) return { text: String(transcript).trim(), provider: 'client', synthetic: false }
      if (!audioBase64) throw Object.assign(new Error('No audio to transcribe. Send audio_base64, or the client-side transcript.'), { code: 'audio_required', retryable: false })
      const form = new FormData()
      form.append('file', new Blob([Buffer.from(audioBase64, 'base64')], { type: mime }), 'turn.webm')
      form.append('model', cfg.model || 'whisper-1')
      if (language) form.append('language', language)
      const res = await fetch(`${cfg.baseUrl || 'https://api.openai.com/v1'}/audio/transcriptions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${cfg.apiKey}` },
        body: form,
      })
      if (!res.ok) throw Object.assign(new Error(`Speech to text failed (${res.status}).`), { code: 'asr_failed', retryable: res.status >= 500 || res.status === 429 })
      const data = await res.json()
      return { text: String(data.text || '').trim(), provider, synthetic: false }
    },
  }
}
