'use strict';

const { classifyAsk } = require('./assignment');
const INTENTS = {
  mode_on: 'Turn on assignment or homework mode',
  mode_off: 'Stop assignment mode entirely',
  answers_only: 'Turn walkthrough mode off or request only final answers',
  walkthrough_on: 'Turn walkthrough mode on or ask to be walked through the problem',
  voice_off: 'Mute spoken replies while continuing assignment mode',
  voice_on: 'Enable spoken replies when the student asks by voice',
  next: 'Go to the next walkthrough step',
  back: 'Go to the previous walkthrough step',
  done: 'Dismiss the current answer or walkthrough',
  where_is: 'Point to a control or location in an application',
  question_about_problem: 'An actual question about the current coursework problem or reasoning',
  not_for_me: 'Background conversation, noise, a different command, or no request to this assistant',
};

// Only complete, standalone commands may act on an unfinished transcript.
function earlyVoiceCommand(text) {
  const t = String(text || '').trim();
  if (/^(?:(?:ok(?:ay)?|please)[,!.]?\s+)*(?:voice (?:mode )?(?:off|of)|(?:turn|switch) off (?:the )?voice(?: mode)?|mute(?: your(?:self| voice))?)[.!?\s]*$/i.test(t)) return 'voice_off';
  if (/^(?:(?:ok(?:ay)?|please)[,!.]?\s+)*(?:voice (?:mode )?on|(?:turn|switch) on (?:the )?voice(?: mode)?|unmute)[.!?\s]*$/i.test(t)) return 'voice_on';
  return null;
}

function obvious(text, on, showing) {
  const t = String(text || '').trim();
  if (/^(?:ok(?:ay)?[,!.]?\s+)?(?:please\s+)?solve this(?: problem| question| one)?(?: too)?[.!?\s]*$/i.test(t)) return on ? 'question_about_problem' : 'mode_on';
  if (/\bvoice (?:mode )?(?:off|of)\b|\b(?:turn|switch) off (?:the )?voice(?: mode)?\b|^mute(?: your(?:self| voice))?[.!\s]*$/i.test(t)) return 'voice_off';
  if (/\bvoice (?:mode )?on\b|\b(?:turn|switch) on (?:the )?voice(?: mode)?\b|^unmute[.!\s]*$/i.test(t)) return 'voice_on';
  if (/\b(?:walk\s*through|walkthrough)\s+mode\s+(?:off|of)\b|\b(?:just\s+)?give me (?:the\s+)?answers\b|\banswers? only\b|\banswer mode\b/i.test(t)) return 'answers_only';
  if (/\b(?:walk\s*through|walkthrough)\s+mode\s+on\b|\bwalk me through it\b/i.test(t)) return 'walkthrough_on';
  if (/\ba sign meant mode\b/i.test(t)) return 'mode_on';
  const k = classifyAsk(t, false);
  if (k === 'off') return 'mode_off';
  if (k === 'on') return 'mode_on';
  if ((on || showing) && /^(?:next(?: step)?|go on|continue)[.!\s]*$/i.test(t)) return 'next';
  if ((on || showing) && /^(?:back|go back|previous)[.!\s]*$/i.test(t)) return 'back';
  if ((on || showing) && /^(?:done|ok|okay|got it)[.!\s]*$/i.test(t)) return 'done';
  if (/^\s*(?:where(?:'s| is| are| do i click)|point (?:at|to|me)|show me where)\b/i.test(t)) return 'where_is';
  // A mention of solving is not necessarily addressed to us, even before mode-on.
  return null;
}

function createAssignmentRouter() {
  return async function route(text, { on = false, showing = false, source = 'typed', problem = '' } = {}) {
    const local = obvious(text, on, showing);
    if (local) return { intent: local, confidence: 1, addressed: 1, ms: 0 };
    if (!on && classifyAsk(text, false) !== 'solve') return null;
    if (on && classifyAsk(text, false) === 'solve') return { intent: 'question_about_problem', confidence: 0.65, addressed: 0.65, ms: 0 };
    return { intent: 'unknown', confidence: 0, addressed: 0, ms: 0 };
  };
}

module.exports = { INTENTS, obvious, earlyVoiceCommand, createAssignmentRouter };
