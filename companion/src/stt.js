// Speech-to-text factory. Transcription runs locally with whisper.cpp. It is decoupled from the LLM provider: Groq is
// the only answer provider and has no audio API used here. Returns { text,
// provider } or { text:'', error }.
const { pcmToWav } = require('./wav');

function createSTT(settings) {
  const chain = [];
  // Local whisper.cpp first: free, offline, and keyless.
  let sttLocal = null;
  try { sttLocal = require('../../src/stt-local'); } catch { sttLocal = null; }
  if (sttLocal && sttLocal.status().available) {
    chain.push({ p: 'local', fn: async (_wav, pcm) => {
      const res = await sttLocal.transcribePcm(pcm);
      if (res.error) throw new Error(res.error);
      return res.text || '';
    } });
  }

  return {
    available: chain.length > 0,
    providers: chain.map((c) => c.p),
    async transcribe(pcm) {
      if (!chain.length || !pcm || pcm.length < 3200) return { text: '' };
      const wav = pcmToWav(pcm, 16000, 1);
      let lastErr = null;
      for (const c of chain) {
        try {
          const text = await c.fn(wav, pcm);
          return { text, provider: c.p };
        } catch (e) {
          lastErr = { status: e && e.status, code: e && e.code, message: (e && e.message) || String(e), provider: c.p };
        }
      }
      return { text: '', error: lastErr };
    }
  };
}

module.exports = { createSTT };
