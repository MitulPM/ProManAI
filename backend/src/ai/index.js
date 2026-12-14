import { makeAsr } from './asr.js'
import { makeLlm } from './llm.js'
import { makeTts } from './tts.js'
import { makeEvaluator } from './evaluator.js'

// Every model sits behind one interface, and each has a stub that needs no key.
// Swap one provider without touching the engine: set ASR_PROVIDER / LLM_PROVIDER / TTS_PROVIDER / EVALUATOR_PROVIDER.
export function makeAI(cfg) {
  const asr = makeAsr(cfg.asr)
  const llm = makeLlm(cfg.llm)
  const tts = makeTts(cfg.tts)
  const evaluator = makeEvaluator(cfg.evaluator)
  return {
    asr,
    llm,
    tts,
    evaluator,
    describe: () => ({
      asr: { provider: asr.provider, model: asr.real ? cfg.asr.model : 'stub', real: asr.real },
      llm: { provider: llm.provider, model: llm.real ? cfg.llm.model : 'stub', real: llm.real },
      tts: { provider: tts.provider, model: tts.real ? cfg.tts.model : 'stub', real: tts.real },
      evaluator: { provider: evaluator.provider, model: evaluator.real ? cfg.evaluator.model : 'stub', real: evaluator.real },
    }),
  }
}
