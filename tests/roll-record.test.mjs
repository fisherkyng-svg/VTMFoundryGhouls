// Run with: node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.foundry = { utils: { deepClone: o => structuredClone(o) } };
const { tallyDice, cardEntries, originalOf, applyEdits } = await import('../module/roll-record.mjs');

const T = 'systems/vtm-v20/templates/';

// The three counts the system already uses, copied from the code
function evalPoolCombat(values, diff) {
  let succ = 0, ones = 0;
  const dice = values.map(v => { let st = 'fail'; if (v >= diff) { succ++; st = 'success'; } if (v === 1) { ones++; st = 'botch'; } return { value: v, status: st }; });
  const had = succ > 0; succ -= ones;
  let outcome = 'failure'; if (succ > 0) outcome = 'success'; else if (ones > 0 && !had) outcome = 'botch';
  return { dice, total: Math.max(succ, 0), outcome };
}
function rollDicePoolCount(values, difficulty, specialty, autoSucc) {
  let successes = 0, ones = 0;
  const dice = values.map(val => { let status = 'fail'; if (val >= difficulty) { successes++; status = 'success'; if (val === 10 && specialty) { successes++; status = 'crit'; } } if (val === 1) { ones++; status = 'botch'; } return { value: val, status }; });
  const had = successes > 0; successes -= ones;
  const diceTotal = Math.max(successes, 0); const total = diceTotal + autoSucc;
  let outcome = 'failure'; if (total > 0) outcome = 'success'; else if (autoSucc > 0) outcome = 'failure'; else if (ones > 0 && !had) outcome = 'botch';
  return { dice, diceTotal, total, outcome };
}

test('tallyDice matches the system counts on 2000 random rolls', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 2000; n++) {
    const pool = 1 + Math.floor(rnd() * 12);
    const values = Array.from({ length: pool }, () => 1 + Math.floor(rnd() * 10));
    const diff = 2 + Math.floor(rnd() * 9);
    const spec = rnd() < 0.3;
    const auto = Math.floor(rnd() * 3);
    const a = rollDicePoolCount(values, diff, spec, auto);
    const t = tallyDice(values, { difficulty: diff, specialty: spec, auto });
    assert.deepEqual([t.dice, t.diceTotal, t.total, t.outcome], [a.dice, a.diceTotal, a.total, a.outcome]);
    const c = evalPoolCombat(values, diff);
    const t0 = tallyDice(values, { difficulty: diff });
    assert.deepEqual([t0.dice, t0.total, t0.outcome], [c.dice, c.total, c.outcome]);
  }
});

test('Recount a trait roll at a new difficulty, specialty and +1', () => {
  const dice = rollDicePoolCount([10, 7, 6, 3, 1], 6, false, 0).dice;
  const rec = { template: T + 'roll-result.hbs', meta: {}, ctx: { label: 'Dex + Firearms', pool: 5, difficulty: 6, specialty: false, dice, total: 2, outcome: 'success', autoSuccesses: 0, autoLabel: '', diceTotal: 2 } };
  const r1 = applyEdits(rec, { main: { difficulty: 7 } });
  assert.equal(r1.ctx.total, 1);
  assert.equal(r1.ctx.difficulty, 7);
  assert.deepEqual(r1.audit, ['diff 6 → 7']);
  const r2 = applyEdits(rec, { main: { difficulty: 7, specialty: true, adj: 1 } });
  assert.equal(r2.ctx.total, 3); // 10 counts double (2) + 7 (1) - one 1 = 2, +1 ST
  assert.equal(r2.ctx.autoLabel, 'ST +1');
  assert.deepEqual(r2.audit, ['diff 6 → 7', 'specialty on', '+1 success']);
  // Edits are measured from the original roll
  assert.deepEqual(applyEdits(rec, {}).audit, []);
  assert.equal(applyEdits(rec, {}).ctx.total, 2);
});

test('Botch rules survive a recount', () => {
  const rec = { template: T + 'roll-result.hbs', meta: {}, ctx: { difficulty: 6, specialty: false, dice: rollDicePoolCount([1, 4, 3], 6, false, 0).dice, total: 0, outcome: 'botch', autoSuccesses: 0, diceTotal: 0 } };
  assert.equal(applyEdits(rec, { main: { difficulty: 4 } }).ctx.outcome, 'failure'); // 4 succeeds, the 1 cancels it
  assert.equal(applyEdits(rec, { main: { adj: 1 } }).ctx.outcome, 'success');
});

test('Damage card: damage and soak entries, soak difficulty from meta', () => {
  const ctx = { dmgDice: evalPoolCombat([8, 6, 2], 6).dice, dmgSuccesses: 3, dmgAutoSuccesses: 1, dmgDiceTotal: 2, soakDice: evalPoolCombat([6, 5], 6).dice, soakSuccesses: 1, soakSkipped: false, netDamage: 2 };
  const entries = cardEntries(T + 'damage-card.hbs', ctx, { soakDifficulty: 6 });
  assert.deepEqual(entries.map(e => e.key), ['damage', 'soak']);
  const o = originalOf(entries[0], ctx);
  assert.equal(o.auto, 1);
  const r = applyEdits({ template: T + 'damage-card.hbs', ctx, meta: { soakDifficulty: 6 } }, { soak: { difficulty: 5 } });
  assert.equal(r.ctx.soakSuccesses, 2);
  assert.deepEqual(r.audit, ['soak diff 6 → 5']);
});

test('Cards without dice get no record', () => {
  assert.equal(cardEntries(T + 'combat-card.hbs', { noDice: true }).length, 0);
  assert.equal(cardEntries(T + 'roll-dialog.hbs', { dice: [{ value: 5 }] }).length, 0);
});

test('Roll id survives Foundry tidying the HTML', async () => {
  globalThis.foundry.utils.randomID = () => 'abc123';
  globalThis.foundry.applications = { handlebars: { renderTemplate: async () => '<div class="vtm-roll success">\n  <img class="roll-portrait" src="a.png" style="" />\n</div>' } };
  globalThis.Hooks = { on() {} };
  const { renderRollCard, rollIdOf, normalizeHtml } = await import('../module/roll-record.mjs');
  const html = await renderRollCard(T + 'roll-result.hbs', { dice: [{ value: 7, status: 'success' }], difficulty: 6, total: 1, outcome: 'success' });
  assert.match(html, /^<div data-vtm-roll="abc123" class="vtm-roll success">/);
  const tidied = html.replace(' />', '>');
  assert.equal(rollIdOf(tidied), 'abc123');
  // and if the attribute were stripped, the normalized text still matches
  assert.equal(normalizeHtml(tidied.replace(' data-vtm-roll="abc123"', '')), normalizeHtml(html));
});
