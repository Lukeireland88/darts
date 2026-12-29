// Run with: node --test tests/voice.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEntry } from '../js/parse.js';
import { createUtterance, PAUSE_MS } from '../js/utterance.js';
import { label } from '../js/darts.js';

const show = (r) => (r.type === 'darts' ? r.darts.map(label).join(' ') + (r.then ? ` +${r.then}` : '')
  : r.type === 'visit' ? `=${r.total}` : r.type === 'command' ? r.command : 'error');
const say = (t, mode = 'total') => show(parseEntry(t, mode, { spoken: true }));

test('single totals stay totals', () => {
  const cases = { '85': 85, 'one eighty': 180, '1 80': 180, 'one forty five': 145, 'one hundred and twenty': 120,
    'eighty-five': 85, 'twenty five': 25, '20': 20, 'a ton': 100, 'one oh five': 105, 'no score': 0, '60.': 60 };
  for (const [t, n] of Object.entries(cases)) assert.equal(say(t), `=${n}`, t);
});

test('multi-dart utterances', () => {
  const cases = {
    'Double 20, Triple 4, 4': 'D20 T4 4',
    'Double 20, Tripple 4, 4': 'D20 T4 4',
    'double 20 triple 4 4': 'D20 T4 4',
    'double twenty treble four and four': 'D20 T4 4',
    'D20 T4 4': 'D20 T4 4',
    'd20t4': 'D20 T4',
    'T20T20T20': 'T20 T20 T20',
    'D-20, T. 4 & 4.': 'D20 T4 4',
    'double 20 triple 44': 'D20 T4 4',
    'double 20 triple 4 for': 'D20 T4 4',
    'treble twenty one twenty': 'T20 1 20',
    'miss bull outer bull': 'Miss Bull 25',
    'missed, bullseye and 25': 'Miss Bull 25',
    'three treble 20s': 'T20 T20 T20',
    '20 5 1': '20 5 1',
    'twenty, five, one': '20 5 1',
    '1 and 20': '1 20',
    '20 double 10 game shot': '20 D10 +checkout',
  };
  for (const [t, want] of Object.entries(cases)) assert.equal(say(t), want, t);
  assert.equal(say('60 60 20'), 'error');
  assert.equal(say('undo'), 'undo');
  assert.equal(say('game shot'), 'checkout');
});

function rig({ handsFree = true } = {}) {
  let clock = 0, id = 0, key = 0, on = true;
  const timers = new Map(), done = [], ignored = [];
  const u = createUtterance({
    context: () => ({ mode: 'total', key, complete: (d) => d.length >= 3 || d[0].m === 2 }),
    active: () => on,
    onWait() {},
    onIgnored: ({ heard }) => ignored.push(heard),
    onDone: ({ r }) => {
      done.push(show(r));
      if (!handsFree) on = false;
      const ended = r.type === 'visit' || (r.type === 'darts' && (r.darts.length >= 3 || r.darts[0].m === 2));
      if (r.type !== 'error') key++;
      return ended;
    },
    now: () => clock,
    later: (f, ms) => { timers.set(++id, { f, at: clock + ms }); return id; },
    cancelTimer: (i) => timers.delete(i),
  });
  const wait = (ms) => {
    clock += ms;
    for (const [i, t] of [...timers]) if (t.at <= clock && timers.has(i)) { timers.delete(i); t.f(); }
  };
  return { u, done, ignored, wait, add: (...a) => u.add(a), bump: () => key++ };
}

test('split results are joined', () => {
  const g = rig();
  g.add('20'); g.wait(800); g.add('triple'); g.wait(800); g.add('4'); g.wait(800); g.add('4');
  assert.deepEqual(g.done, ['20 T4 4']);
});

test('a held number becomes a total after the pause', () => {
  const g = rig();
  g.add('20');
  assert.deepEqual(g.done, []);
  g.wait(PAUSE_MS);
  assert.deepEqual(g.done, ['=20']);
  g.add('85');
  assert.deepEqual(g.done, ['=20', '=85']);
});

test('stray darts after the turn passes are ignored', () => {
  const g = rig();
  g.add('double 20'); g.wait(700); g.add('triple 4'); g.wait(700); g.add('4');
  assert.deepEqual(g.done, ['D20']);
  assert.equal(g.ignored.length, 2);
  g.wait(PAUSE_MS + 1); g.add('triple 4'); g.wait(PAUSE_MS);
  assert.deepEqual(g.done, ['D20', 'T4']);
});

test('undo and stale speech', () => {
  const g = rig();
  g.add('triple 4'); g.add('undo');
  assert.deepEqual(g.done, ['undo']);
  g.add('triple 4'); g.bump(); g.wait(PAUSE_MS);
  assert.deepEqual(g.done, ['undo']);
});

test('fallback prefers the fullest alternative', () => {
  const g = rig();
  g.add('double 20 tripelx 4', '20', 'double 20 triple 4');
  assert.deepEqual(g.done, ['D20 T4']);
});
