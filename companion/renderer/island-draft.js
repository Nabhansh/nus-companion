'use strict';

function createPressDraft(onChange = () => {}) {
  let active = false;
  let text = '';
  const seen = new Set();
  return {
    begin() { active = true; text = ''; seen.clear(); onChange(text); },
    append(segment, id) {
      if (!active) return { accepted: false, text };
      const value = String(segment || '').trim();
      if (!value) return { accepted: false, text };
      if (id !== undefined && id !== null) {
        const key = String(id);
        if (seen.has(key)) return { accepted: false, text };
        seen.add(key);
      }
      text = text ? text + ' ' + value : value;
      onChange(text);
      return { accepted: true, text };
    },
    release() { active = false; return text; },
    cancel() { active = false; text = ''; seen.clear(); onChange(text); return text; },
    get active() { return active; },
    get text() { return text; },
  };
}

// Enter sends the current composer value once. Shift+Enter remains native.
function bindComposer(input, submit, isIsland = () => false) {
  let submitted = '';
  const onInput = () => { if (input.value !== submitted) submitted = ''; };
  const onKeyDown = (event) => {
    if (!event || event.key !== 'Enter' || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false;
    const text = String(input.value || '').trim();
    if (!text && isIsland()) { event.preventDefault(); return true; }
    if (text && text === submitted) { event.preventDefault(); return true; }
    event.preventDefault();
    submitted = text;
    submit();
    return true;
  };
  input.addEventListener('input', onInput);
  input.addEventListener('keydown', onKeyDown);
  return {
    setDraft(text) { input.value = String(text || ''); if (input.value !== submitted) submitted = ''; },
    dispose() { input.removeEventListener('input', onInput); input.removeEventListener('keydown', onKeyDown); },
  };
}

const api = { createPressDraft, bindComposer };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.MadaraIslandDraft = api;
