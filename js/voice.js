// Thin wrapper around the Web Speech API.
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export const voiceSupported = Boolean(Recognition);

const IDLE_MS = 10000;

const ERRORS = {
  'not-allowed': 'Microphone access was blocked. Allow the microphone in your browser settings, or use the board or keypad.',
  'service-not-allowed': 'Speech recognition is turned off in this browser. Use the board or keypad instead.',
  'audio-capture': 'No microphone was found. Check your microphone, or use the board or keypad.',
  network: 'Speech recognition needs an internet connection. Check your connection, or use the board or keypad.',
  'language-not-supported': 'British English speech recognition is not available in this browser.',
  'no-speech': "Didn't hear anything. Tap the mic and try again.",
};

/**
 * Keeps listening across pauses in both modes. In tap-to-speak mode the
 * caller decides when the utterance is over and calls stop().
 * onPause() is called when the recogniser stops by itself; return false to give up.
 */
export function createVoice({ onInterim, onFinal, onState, onError, onPause = () => true }) {
  let rec = null;
  let wanted = false;
  let handsFree = false;
  let quickEnds = 0;
  let startedAt = 0;
  let heardAny = false;
  let idle = null;

  function halt() {
    wanted = false;
    clearTimeout(idle);
    const r = rec;
    rec = null;
    if (r) { try { r.abort(); } catch { /* already stopped */ } }
    onState(false);
  }

  function touch() {
    clearTimeout(idle);
    if (handsFree) return;
    idle = setTimeout(() => {
      if (!wanted) return;
      const silent = !heardAny;
      onPause(true);
      if (!wanted) return;
      halt();
      if (silent) onError(ERRORS['no-speech']);
    }, IDLE_MS);
  }

  function begin() {
    rec = new Recognition();
    rec.lang = 'en-GB';
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    // Without this the browser stops at the first pause, often after one dart.
    rec.continuous = true;
    const mine = rec;
    const seen = new Set();
    let last = { text: '', at: 0 };
    let pendingInterim = null;
    startedAt = Date.now();
    rec.onstart = () => { if (mine === rec) { startedAt = Date.now(); onState(true); } };
    rec.onresult = (ev) => {
      if (mine !== rec) return;
      heardAny = true;
      touch();
      let interim = '';
      pendingInterim = null;
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        const alts = Array.from(r, (a) => a.transcript.trim()).filter(Boolean);
        if (r.isFinal) {
          if (seen.has(i) || !alts.length) continue;
          seen.add(i);
          // Some Android browsers deliver the same result twice in a row.
          const t = Date.now();
          if (alts[0] === last.text && t - last.at < 300) continue;
          last = { text: alts[0], at: t };
          quickEnds = 0;
          onFinal(alts);
          if (mine !== rec) return;
        } else if (alts.length) {
          interim += (interim ? ' ' : '') + alts[0];
          pendingInterim = [interim];
        }
      }
      if (interim) onInterim(interim);
    };
    rec.onerror = (ev) => {
      if (mine !== rec || ev.error === 'aborted') return;
      if (ev.error === 'no-speech' && (handsFree || heardAny)) return;
      if (heardAny) onPause(true);
      if (mine !== rec) return;
      wanted = false;
      clearTimeout(idle);
      onError(ERRORS[ev.error] || 'Speech recognition stopped working. Try again, or use the board or keypad.');
    };
    rec.onend = () => {
      if (mine !== rec) return;
      // Safari can end with the last words still marked interim.
      if (pendingInterim && !seen.size) {
        const alts = pendingInterim;
        pendingInterim = null;
        onFinal(alts);
        if (mine !== rec) return;
      }
      rec = null;
      if (wanted && !handsFree) {
        if (!heardAny) { halt(); return; }
        if (!onPause(false) || !wanted) { if (wanted) halt(); return; }
      }
      if (wanted) {
        quickEnds = Date.now() - startedAt < 1500 ? quickEnds + 1 : 0;
        if (quickEnds < 4) { setTimeout(() => { if (wanted && !rec) begin(); }, handsFree ? 250 : 50); return; }
        if (!handsFree) { onPause(true); if (wanted) halt(); return; }
        onError('Listening kept stopping. Tap the mic to start again.');
      }
      wanted = false;
      clearTimeout(idle);
      onState(false);
    };
    try { rec.start(); } catch {
      rec = null;
      if (!handsFree && heardAny) { onPause(true); if (wanted) halt(); return; }
      wanted = false; clearTimeout(idle); onState(false);
      onError('Could not start the microphone. Try again.');
    }
  }

  return {
    get listening() { return wanted; },
    get handsFree() { return handsFree; },
    start(keepOn) {
      if (!voiceSupported || wanted) return;
      wanted = true; handsFree = Boolean(keepOn); quickEnds = 0; heardAny = false;
      touch();
      begin();
    },
    stop: halt,
  };
}
