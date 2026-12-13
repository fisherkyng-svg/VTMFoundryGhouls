// Run with: node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
const { countSunsets, presetFor, computeRow } = await import('../module/nightfall.mjs');

const H = 3600, D = 24 * H;
// A clock with midnight day starts and a sunset that drifts by date
const clock = sunsetHour => ({ secondsPerDay: D, dayStartOf: t => Math.floor(t / D) * D, sunsetOf: ds => ds + Math.round(sunsetHour(ds) * H) });
const at = (day, h, m = 0) => day * D + h * H + m * 60;
const jan = clock(() => 17 + 40 / 60); // ~5:40 PM

test("CD's moves: 11:58 PM → 2 AM → 7 AM pay nothing; passing sunset pays one night", () => {
  assert.equal(countSunsets({ t0: at(18, 23, 58), t1: at(19, 2), ...jan }).length, 0);
  assert.equal(countSunsets({ t0: at(19, 2), t1: at(19, 7), ...jan }).length, 0);
  assert.equal(countSunsets({ t0: at(19, 7), t1: at(19, 17, 30), ...jan }).length, 0);
  assert.equal(countSunsets({ t0: at(19, 17, 30), t1: at(19, 17, 45), ...jan }).length, 1);
});

test('Jumps count every sunset crossed; backwards and zero moves count none', () => {
  assert.equal(countSunsets({ t0: at(18, 23, 58), t1: at(21, 20), ...jan }).length, 3);
  assert.equal(countSunsets({ t0: at(21, 20), t1: at(18, 23), ...jan }).length, 0);
  assert.equal(countSunsets({ t0: at(18, 12), t1: at(18, 12), ...jan }).length, 0);
  assert.equal(countSunsets({ t0: at(0, 0), t1: at(30, 0), ...jan }).length, 30);
});

test('Landing exactly on sunset counts once, not twice', () => {
  const s = at(19, 17, 40);
  assert.equal(countSunsets({ t0: at(19, 12), t1: s, ...jan }).length, 1);
  assert.equal(countSunsets({ t0: s, t1: at(19, 23), ...jan }).length, 0);
});

test('Seasonal sunset from the calendar is used per date', () => {
  const seasonal = clock(ds => (ds / D < 100 ? 17.5 : 20.5)); // winter vs summer
  assert.equal(countSunsets({ t0: at(150, 19), t1: at(150, 20), ...seasonal }).length, 0); // not yet dusk in summer
  assert.equal(countSunsets({ t0: at(150, 20), t1: at(150, 21), ...seasonal }).length, 1);
});

test('Presets per mode', () => {
  assert.deepEqual(presetFor('night', 3), { blood: -3, wp: 3, full: false, xp: 0 });
  assert.deepEqual(presetFor('chapter'), { blood: 0, wp: 0, full: false, xp: 0 });
  assert.deepEqual(presetFor('story'), { blood: 0, wp: 0, full: true, xp: 0 });
});

test('Rows clamp and only vampires lose blood', () => {
  const enzo = { vampire: true, blood: 7, bloodMax: 12, wp: 3, wpMax: 5 };
  assert.deepEqual(computeRow(enzo, { blood: -1, wp: 1 }), { blood: { from: 7, to: 6, empty: false }, wp: { from: 3, to: 4 } });
  const moth = { vampire: true, blood: 1, bloodMax: 10, wp: 5, wpMax: 5 };
  assert.deepEqual(computeRow(moth, { blood: -2, wp: 1 }), { blood: { from: 1, to: 0, empty: true } });
  const deedee = { vampire: false, blood: 3, bloodMax: 3, wp: 4, wpMax: 6 };
  assert.deepEqual(computeRow(deedee, { blood: -1, wp: 1 }), { wp: { from: 4, to: 5 } });
  assert.deepEqual(computeRow(deedee, { full: true, xp: 3 }), { wp: { from: 4, to: 6 }, xp: 3 });
  assert.deepEqual(computeRow(enzo, { blood: 10 }), { blood: { from: 7, to: 12, empty: false } });
});
