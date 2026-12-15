'use strict';

function createGroqFetch({ chunks, hang = false, delays = [] }) {
  const requests = [];
  const fetchImpl = async (input, init = {}) => {
    requests.push({ url: String(input), init });
    const encoder = new TextEncoder();
    const keepAlive = hang ? setInterval(() => {}, 1000) : null;
    const body = new ReadableStream({
      start(controller) {
        const send = (delta) => controller.enqueue(encoder.encode('data: ' + JSON.stringify({
          id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model',
          choices: [{ index: 0, delta, finish_reason: null }],
        }) + '\n\n'));
        send({ role: 'assistant', content: '' });
        (async () => {
          for (let i = 0; i < chunks.length; i++) {
            if (delays[i]) await new Promise((resolve) => setTimeout(resolve, delays[i]));
            send({ content: chunks[i] });
          }
          if (!hang) {
            controller.enqueue(encoder.encode('data: ' + JSON.stringify({ id: 'test', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\n'));
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          }
        })().catch((error) => { try { controller.error(error); } catch (_) {} });
        const abort = () => { if (keepAlive) clearInterval(keepAlive); try { controller.error(new Error('aborted')); } catch (_) {} };
        if (init.signal && init.signal.aborted) abort();
        else if (init.signal) init.signal.addEventListener('abort', abort, { once: true });
      },
      cancel() { if (keepAlive) clearInterval(keepAlive); },
    });
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  return { fetchImpl, requests };
}

module.exports = { createGroqFetch };
