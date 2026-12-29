// Turns typed or spoken text into darts, visit totals and commands.
import { dart, MISS } from './darts.js';

const dict = (o) => Object.assign(Object.create(null), o);
const SEP = '|';

const UNITS = dict({
  zero: 0, nought: 0, naught: 0, nil: 0, one: 1, won: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
});
const TENS = dict({ twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 });
const HOMOPHONES = dict({ to: 2, too: 2, for: 4, fore: 4, ate: 8, tree: 3, free: 3, sicks: 6, tin: 10 });
// Homophones accepted without a multiplier, only inside a list of darts.
const LOOSE = dict({ to: 2, too: 2, for: 4, fore: 4, ate: 8 });
const MULT = dict({
  t: 3, treble: 3, trebles: 3, trebled: 3, triple: 3, triples: 3, tripled: 3, tripple: 3, tripples: 3,
  tripel: 3, tripal: 3, trippel: 3, trouble: 3, troubles: 3, travel: 3, trebel: 3, trebble: 3, trebbles: 3,
  trible: 3, trebal: 3,
  d: 2, double: 2, doubles: 2, doubled: 2, dubble: 2, dubbel: 2, doubel: 2, doubal: 2,
  s: 1, single: 1, singles: 1, big: 1, small: 1, fat: 1, thin: 1, top: 1,
});
// Spoken letters and near misses: only a multiplier when a number follows.
const SOFT_MULT = dict({ tee: 3, tea: 3, dee: 2, dub: 2, outer: 1, inner: 1, large: 1, little: 1 });
const MISS_WORDS = new Set(['miss', 'missed', 'misses', 'mist', 'ms', 'm', 'x', 'outside', 'off', 'bounce', 'bounced', 'bounces', 'bounceout']);
const FILLER = new Set(['and', 'n', 'then', 'score', 'scored', 'i', 'got', 'a', 'an', 'the', 'is', 'it', 'was', 'plus', 'please', 'hit', 'of', 'points', 'point', 'dart', 'darts', 'scorer', 'um', 'uh', 'er', 'erm', 'umm', 'threw', 'throw', 'with', 'followed', 'by', 'in', 'on', 'okay', 'ok', 'also', 'finally', 'lastly', 'another', 'board', 'number']);

const COMMANDS = [
  [/^(undo|undo that|undo last|take (that|it) back|go back|scratch that|cancel that|oops)$/, 'undo'],
  [/^(bust|busted|bust it|i bust|i'm bust|i busted|bust score)$/, 'bust'],
  [/^(game shot|gameshot|game shot and the (leg|match)|checkout|check out|checked out|finish|finished)$/, 'checkout'],
  [/^(next|next player|done|end turn|end visit|pass|skip|turn over)$/, 'skip'],
];
// A command tacked onto the end of a list of darts: "20, double 10, game shot".
const TRAILING = [
  [/(?:\s+(?:and|\|))*\s+(?:i'm |i )?(?:bust|busted)$/, 'bust'],
  [/(?:\s+(?:and|\|))*\s+(?:game ?shot(?: and the (?:leg|match))?|check ?out|checked out)$/, 'checkout'],
  [/(?:\s+(?:and|\|))*\s+(?:next|next player|done|end turn|end visit)$/, 'skip'],
];

const PLURALS = dict({
  ones: 'one', twos: 'two', threes: 'three', fours: 'four', fives: 'five', sixes: 'six', sevens: 'seven',
  eights: 'eight', nines: 'nine', tens: 'ten', elevens: 'eleven', twelves: 'twelve', thirteens: 'thirteen',
  fourteens: 'fourteen', fifteens: 'fifteen', sixteens: 'sixteen', seventeens: 'seventeen',
  eighteens: 'eighteen', nineteens: 'nineteen', twenties: 'twenty',
});

function normalise(text) {
  return text.toLowerCase()
    .replace(/[’`‘]/g, "'")
    .replace(/["“”()[\]]/g, ' ')
    .replace(/&/g, ' and ')
    // "twenty-five", "T-20", "bull's-eye" join; "20-5-1" separates.
    .replace(/([a-z])[-–]([a-z0-9])/g, '$1 $2')
    .replace(/([a-z])[-–]([a-z0-9])/g, '$1 $2')
    .replace(/\b([sdt])\.\s*(?=\d)/g, '$1 ')
    .replace(/[,.;:!?/+–—…-]+/g, ` ${SEP} `)
    .replace(/(\d)'?s\b/g, '$1 plural')
    .replace(/\b[a-z]+s\b/g, (x) => (PLURALS[x] ? `${PLURALS[x]} plural` : x))
    .replace(/(\d)(?=[sdtb](?:\d|\b)|tr[aeio]|doub|sing|miss|bull)/g, '$1 ')
    .replace(/\b([sdt]|tr[aeio][a-z]*|doub[a-z]*|sing[a-z]*)(?=\d)/g, '$1 ')
    .replace(/\s+/g, ' ')
    .replace(/\bbull'?s?'? ?eyes\b|\bbullseyes\b/g, 'bulls')
    .replace(/\bbull'?s?'? ?eye\b|\bbulleye\b/g, 'bullseye')
    .replace(/\b(?:inner|red|double|d|centre|center|middle|inside) (?:bull|bullseye)\b/g, 'bullseye')
    .replace(/\b(?:outer|outter|green|single|s|outside) (?:bull|bullseye)\b/g, 'outerbull')
    .replace(/\b(?:half bull|half bullseye|sb)\b/g, 'outerbull')
    .replace(/\b(?:db|d 25)\b/g, 'bullseye')
    .replace(/\b(?:double tops?|d tops?|tops|top top)\b/g, 'double 20')
    .replace(/\bmad ?house\b/g, 'double 1')
    .replace(/\bbed and breakfast\b/g, '26')
    .replace(/\b(?:out of|outside of|off of|off|outside) (?:the )?board\b/g, 'miss')
    .replace(/\b(?:no score|no scoring|scored nothing|nothing)\b/g, 'noscore')
    .replace(/\s+/g, ' ').trim();
}

const tokens = (clean) => clean.split(' ').filter(Boolean);
const trimSeps = (w) => {
  let a = 0, b = w.length;
  while (a < b && w[a] === SEP) a++;
  while (b > a && w[b - 1] === SEP) b--;
  return w.slice(a, b);
};
const isDigits = (w) => /^\d+$/.test(w || '');
const small = (w) => (isDigits(w) ? Number(w) : UNITS[w] ?? TENS[w]);

function under100(w, j, join = () => true) {
  const x = w[j];
  if (x === undefined) return null;
  if (TENS[x] !== undefined) {
    const u = UNITS[w[j + 1]];
    if (u >= 1 && u <= 9 && join(TENS[x], u)) return { n: TENS[x] + u, len: 2 };
    return { n: TENS[x], len: 1 };
  }
  if (UNITS[x] !== undefined) return { n: UNITS[x], len: 1 };
  return null;
}

/** Reads a number the way a visit total is said. */
function readTotal(w, i) {
  const t = w[i];
  if (t === undefined) return null;
  const any = (j) => under100(w, j) || (isDigits(w[j]) ? { n: Number(w[j]), len: 1 } : null);
  const one = t === 'one' || t === '1';

  // "hundred", "a hundred", "one hundred and eighty", "ton forty", "ton"
  let j = -1;
  if (t === 'hundred' || t === 'ton' || t === 'tonne' || t === 'tun') j = i + 1;
  else if ((one && w[i + 1] === 'hundred') || (t === 'a' && (w[i + 1] === 'hundred' || w[i + 1] === 'ton'))) j = i + 2;
  if (j > 0) {
    let k = j;
    if (w[k] === 'and') k++;
    const rest = any(k);
    if (rest && rest.n <= 80 && (k > j || rest.n >= 10)) return { n: 100 + rest.n, len: k + rest.len - i };
    return { n: 100, len: j - i };
  }
  if (t === '100' && w[i + 1] === 'and') {
    const rest = any(i + 2);
    if (rest && rest.n >= 1 && rest.n <= 80) return { n: 100 + rest.n, len: 2 + rest.len };
  }
  if (t === 'maximum') return { n: 180, len: 1 };
  if (one) {
    // "one oh five"
    if (['oh', 'o', 'owe'].includes(w[i + 1])) {
      const u = small(w[i + 2]);
      if (u >= 1 && u <= 9) return { n: 100 + u, len: 3 };
    }
    // "one eighty", "one forty five", "one twenty", "1 80"
    const next = w[i + 1];
    if (TENS[next] !== undefined || (isDigits(next) && Number(next) >= 20 && (t === 'one' || w.length === 2))) {
      const rest = any(i + 1);
      if (rest.n <= 80) return { n: 100 + rest.n, len: 1 + rest.len };
    }
  }
  return any(i);
}

function toDart(n, m) {
  if (m === 0) {
    if (n === 0) return MISS;
    if (n >= 1 && n <= 20) return dart(n, 1);
    if (n === 25) return dart(25, 1);
    if (n === 50) return dart(25, 2);
    return null;
  }
  if (n === 25 && m <= 2) return dart(25, m);
  if (n >= 1 && n <= 20) return dart(n, m);
  return null;
}

export const canBeDart = (n) => Boolean(toDart(n, 0));

/** Splits digits a recogniser ran together ("44" after "triple" is T4, 4). Only when unambiguous. */
function unfuse(s, m, room) {
  if (!isDigits(s) || s.length < 2 || s.length > 6) return null;
  const found = [];
  const walk = (rest, acc) => {
    if (!rest) { if (acc.length > 1) found.push(acc); return; }
    if (acc.length >= room) return;
    for (const len of [2, 1]) {
      const part = rest.slice(0, len);
      if (part.length < len || part[0] === '0') continue;
      const n = Number(part);
      const d = n <= 20 ? toDart(n, acc.length ? 1 : m) : null;
      if (d) walk(rest.slice(len), [...acc, d]);
    }
  };
  walk(s, []);
  if (found.length === 1) return found[0];
  const same = found.filter((f) => f.every((d) => d.n === f[0].n));
  return same.length === 1 ? same[0] : null;
}

const multAt = (w, i) => {
  const t = w[i];
  if (t === 'top') return small(w[i + 1]) !== undefined ? 1 : 0;
  if (MULT[t]) return MULT[t];
  if (SOFT_MULT[t] && small(w[i + 1]) !== undefined) return SOFT_MULT[t];
  return 0;
};
const isBull = (t) => t === 'bull' || t === 'bulls' || t === 'bullseye' || t === 'b';
const skip = (t) => t === SEP || FILLER.has(t);

function readAsTotal(w) {
  let found = null;
  for (let i = 0; i < w.length;) {
    if (w[i] === 'noscore') { if (found) return null; found = { n: 0 }; i++; continue; }
    const r = readTotal(w, i);
    if (r) { if (found) return null; found = r; i += r.len; continue; }
    if (skip(w[i])) { i++; continue; }
    return null;
  }
  return found;
}

function readDarts(w, raw, { fuse, max }) {
  const darts = [];
  const err = (message, extra = {}) => ({ type: 'error', message, ...extra });
  const unknown = err(`Didn't understand "${raw}".`);
  // A bare homophone counts only beside at least one real dart.
  const hasReal = w.some((t, k) => small(t) !== undefined || MISS_WORDS.has(t) || isBull(t) || t === 'outerbull');
  let i = 0;
  while (i < w.length) {
    const t = w[i];
    if (t === 'plural') { i++; continue; }
    if (MISS_WORDS.has(t) || t === 'noscore') {
      darts.push(MISS);
      i += w[i + 1] === 'out' ? 2 : 1;
      continue;
    }
    if (isBull(t)) { darts.push(dart(25, 2)); i++; continue; }
    if (t === 'outerbull') { darts.push(dart(25, 1)); i++; continue; }

    // "three treble 20s", "two misses"
    const count = small(t);
    if ((count === 2 || count === 3) && w[i + 1] !== undefined) {
      const nx = w[i + 1];
      if (nx === 'misses' || nx === 'bulls') {
        for (let k = 0; k < count; k++) darts.push(nx === 'misses' ? MISS : dart(25, 2));
        i += 2; continue;
      }
      const mm = MULT[nx] && nx.length > 1 ? MULT[nx] : 0;
      const n = mm ? small(w[i + 2]) : undefined;
      if (n !== undefined && (w[i + 3] === 'plural' || /[^s]s$/.test(nx)) && toDart(n, mm)) {
        for (let k = 0; k < count; k++) darts.push(toDart(n, mm));
        i += 3; continue;
      }
    }

    const m = multAt(w, i);
    if (m) {
      let j = i + 1;
      if (w[j] === 'top' && m === 1) j++;
      if (w[j] === undefined) return err(`Which number after "${t}"?`, { incomplete: true });
      let r;
      if (isDigits(w[j])) r = { n: Number(w[j]), len: 1 };
      else if (HOMOPHONES[w[j]] !== undefined) r = { n: HOMOPHONES[w[j]], len: 1 };
      else r = under100(w, j, (tens, u) => tens === 20 && u === 5 && m <= 2);
      if (!r) return err(`Which number after "${t}"?`);
      const d = toDart(r.n, m);
      if (d) darts.push(d);
      else {
        const split = fuse && unfuse(w[j], m, 3 - darts.length);
        if (!split) return err(`"${w.slice(i, j + r.len).join(' ')}" isn't on the board.`);
        darts.push(...split);
      }
      i = j + r.len;
      continue;
    }

    // Inside a list, "twenty one" is two darts; "twenty five" stays the outer bull.
    const r = isDigits(t) ? { n: Number(t), len: 1 } : under100(w, i, (tens, u) => tens !== 20 || u === 5);
    if (r) {
      const d = toDart(r.n, 0);
      if (d) darts.push(d);
      else {
        const split = fuse && unfuse(t, 1, 3 - darts.length);
        if (!split) return err(`${r.n} isn't a single dart. Try T20, D16, 5 or Bull.`);
        darts.push(...split);
      }
      i += r.len;
      continue;
    }
    if (LOOSE[t] !== undefined && hasReal && !['the', 'a', 'an', 'it', 'me', 'you'].includes(w[i + 1])) {
      darts.push(dart(LOOSE[t], 1)); i++; continue;
    }
    if (skip(t)) { i++; continue; }
    return unknown;
  }
  if (!darts.length) return unknown;
  if (darts.length > max) return err('Enter at most three darts at a time.');
  return { type: 'darts', darts };
}

/**
 * Parses text.
 * mode 'total': a lone plain number is a visit total.
 * mode 'darts': plain numbers are single darts.
 * spoken: allow recogniser quirks and let the caller trim extra darts.
 * Returns { type: 'darts', darts, then? } | { type: 'visit', total } | { type: 'command', command } | { type: 'error', message }.
 */
export function parseEntry(text, mode = 'darts', { spoken = false } = {}) {
  const raw = String(text || '').trim();
  if (!raw) return { type: 'error', message: 'Nothing entered.' };
  const clean = raw.toLowerCase().replace(/’/g, "'").replace(/[.!?,]/g, '').replace(/\s+/g, ' ').trim();
  for (const [re, command] of COMMANDS) if (re.test(clean)) return { type: 'command', command };

  let w = trimSeps(tokens(normalise(raw)));
  const unknown = { type: 'error', message: `Didn't understand "${raw}".` };
  if (!w.length) return unknown;

  const content = w.filter((t) => !skip(t));
  if (content.length === 1 && content[0] === 'noscore') {
    return mode === 'total' ? { type: 'visit', total: 0 } : { type: 'command', command: 'skip' };
  }
  if (mode === 'total') {
    const r = readAsTotal(w);
    if (r) return { type: 'visit', total: r.n };
  }

  let then;
  const joined = w.join(' ');
  for (const [re, command] of TRAILING) {
    if (re.test(joined)) { then = command; w = trimSeps(tokens(joined.replace(re, ''))); break; }
  }
  const r = readDarts(w, raw, { fuse: spoken, max: spoken ? 6 : 3 });
  if (then && r.type === 'darts') r.then = then;
  return r;
}

/** True when the text stops part-way through a dart, such as "double" or "20 and". */
export function isUnfinished(text) {
  const w = trimSeps(tokens(normalise(String(text || ''))));
  const last = w[w.length - 1];
  if (!last) return false;
  if (['and', 'then', 'plus', 'outer', 'outter', 'inner', "bull's", 'followed', 'by'].includes(last)) return true;
  return Boolean((MULT[last] && last !== 'top') || ['tee', 'dee'].includes(last));
}

/** True when the text has nothing in it but filler such as "um". */
export function isFiller(text) {
  return tokens(normalise(String(text || ''))).every((t) => skip(t) && t !== 'and');
}

/** True when the text looks like an attempt at a score. */
export function looksLikeScore(text) {
  return tokens(normalise(String(text || ''))).some((t) => small(t) !== undefined || MULT[t] || MISS_WORDS.has(t) || isBull(t) || t === 'outerbull');
}

/** Joins two pieces of one spoken utterance. */
export function joinSpoken(a, b) {
  const wa = trimSeps(tokens(normalise(a)));
  const wb = trimSeps(tokens(normalise(b)));
  const last = wa[wa.length - 1], first = wb[0];
  const space = `${a} ${b}`;
  if (isUnfinished(a) || ['and', 'then', 'plus', 'hundred', 'eye', 'eyes', 'out'].includes(first)) return space;
  if (['hundred', 'ton', 'tonne', 'tun'].includes(last)) return space;
  // "one" … "eighty" and "eighty" … "five" can only be one total.
  const n = small(first);
  if ((last === 'one' || last === '1') && n > 20 && n !== 25 && n !== 50 && n <= 80) return space;
  if (TENS[last] > 20 && TENS[last] !== 50 && UNITS[first] >= 1 && UNITS[first] <= 9) return space;
  return `${a.replace(/[\s,.;:!?]+$/, '')}, ${b}`;
}
