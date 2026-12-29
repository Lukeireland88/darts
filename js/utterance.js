// Groups speech results that arrive in pieces into one utterance.
import { parseEntry, canBeDart, isUnfinished, isFiller, looksLikeScore, joinSpoken } from './parse.js';

// How long to wait for another dart after a pause.
export const PAUSE_MS = 2000;
// Longest wait while the recogniser is still producing interim words.
const SPEAKING_MS = 5000;

const parse = (text, mode) => parseEntry(text, mode, { spoken: true });
const size = (r) => (r.type === 'darts' ? r.darts.length : 1);
const dartLike = (r) => r.type === 'darts' || (r.type === 'visit' && r.total > 0 && canBeDart(r.total));

/** Picks the best reading of one result. `before` is what was already heard. */
function choose(alts, mode, before = '') {
  const read = (a) => {
    const text = before ? joinSpoken(before, a) : a;
    return { text, r: parse(text, mode) };
  };
  const first = read(alts[0]);
  if (first.r.type !== 'error') return first;
  if (first.r.incomplete) return first;
  // Fall back to the alternative that keeps the most darts.
  let best = null;
  for (const a of alts.slice(1)) {
    const alt = read(a);
    if (alt.r.type !== 'error' && (!best || size(alt.r) > size(best.r))) best = alt;
  }
  return best || first;
}

/**
 * context(): { mode, key, complete(darts) } — complete() is true when these darts end the visit.
 * onWait({ heard, r }): more may follow.
 * onDone({ heard, r }): returns true when applying it ended the visit.
 * onIgnored({ heard }): a stray piece arrived just after the turn passed.
 */
export function createUtterance({ context, onWait, onDone, onIgnored, active = () => true, now = Date.now, later = setTimeout, cancelTimer = clearTimeout }) {
  let buf = null;
  let timer = null;
  let guard = null; // { until, key }

  const clear = () => { if (timer !== null) cancelTimer(timer); timer = null; buf = null; };
  const arm = (ms) => { if (timer !== null) cancelTimer(timer); timer = later(() => finish(false), ms); };

  function finish(early) {
    const b = buf;
    clear();
    if (!b || b.key !== context().key) return false;
    const ended = onDone({ heard: b.text, r: b.r });
    if (ended && early && b.r.type !== 'command') guard = { until: now() + PAUSE_MS, key: context().key };
    return ended;
  }

  function accept({ text, r }, ctx) {
    buf = { text, r, key: ctx.key };
    const open = isUnfinished(text) ||
      (r.type === 'darts' && !r.then && !ctx.complete(r.darts)) ||
      (r.type === 'visit' && dartLike(r));
    if (!open) return finish(true);
    arm(PAUSE_MS);
    onWait({ heard: text, r });
    return false;
  }

  function start(alts, ctx) {
    const pick = choose(alts, ctx.mode);
    if (guard && now() < guard.until && guard.key === ctx.key) {
      const { r } = pick;
      const stray = dartLike(r) || (r.type === 'error' && looksLikeScore(alts[0])) ||
        (r.type === 'command' && r.command !== 'undo');
      if (stray) {
        guard.until = now() + PAUSE_MS;
        onIgnored({ heard: alts[0] });
        return;
      }
    }
    guard = null;
    accept(pick, ctx);
  }

  return {
    get waiting() { return Boolean(buf); },
    get heard() { return buf ? buf.text : ''; },

    interim() {
      if (buf) arm(SPEAKING_MS);
      else if (guard && now() < guard.until) guard.until = now() + SPEAKING_MS;
    },

    add(alts) {
      if (!alts.length) return;
      const ctx = context();
      if (buf && buf.key !== ctx.key) clear();
      if (buf && isFiller(alts[0])) { arm(PAUSE_MS); return; }
      if (!buf) return start(alts, ctx);

      const alone = choose(alts, ctx.mode);
      const together = choose(alts, ctx.mode, buf.text);
      if (alone.r.type === 'command' && alone.r.command === 'undo') { clear(); onDone({ heard: alone.text, r: alone.r }); return; }
      if (together.r.type !== 'error' || (isUnfinished(together.text) && looksLikeScore(together.text))) return accept(together, ctx);

      const held = buf.r.type !== 'error';
      if (held && (alone.r.type !== 'error' || !looksLikeScore(alts[0]))) {
        // This piece belongs to something else, so close what was held.
        if (alone.r.type === 'error') {
          // Unrelated words: keep the darts already heard.
          finish(true);
          return;
        }
        finish(true);
        if (active()) start(alts, context());
        return;
      }
      buf = { ...together, key: ctx.key };
      finish(false);
    },

    flush() { if (buf) finish(false); },
    cancel() { clear(); guard = null; },
  };
}
