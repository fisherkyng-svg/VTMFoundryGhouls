// Edit roll on combat cards, with Foundry stubbed out.
// Run with: node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.foundry = { utils: { deepClone: o => structuredClone(o) }, applications: { api: {}, sheets: {}, handlebars: {} } };
globalThis.Hooks = { on() {}, once() {}, callAll() {} };
globalThis.CONFIG = { statusEffects: [] };
const vera = { id: 'vera', name: 'Vera', img: 'vera.png', type: 'mortal', items: [], flags: {}, getFlag() { return null; },
  system: { health: { levels: { bruised: 0, hurt: 0, injured: 0, wounded: 0, mauled: 0, crippled: 0, incapacitated: 0 }, extra: [] }, woundPenalty: 0 },
  updates: [], async update(u) { this.updates.push(u); const lv = u['system.health.levels']; if (lv) this.system.health.levels = lv; } };
globalThis.canvas = { tokens: { get: () => null } };
globalThis.game = { user: { isGM: true, targets: { first: () => null } }, settings: { get: () => null }, i18n: { localize: s => s }, actors: { get: id => id === 'vera' ? vera : null } };
globalThis.renderTemplate = async (p, ctx) => `<card ${p.split('/').pop()}>${JSON.stringify(ctx)}</card>`;
const deep = (o, path, v) => { const ks = path.split('.'); let t = o; for (const k of ks.slice(0, -1)) { if (k.startsWith('-=')) return; t = t[k] ??= {}; } const last = ks.at(-1); if (last.startsWith('-=')) delete t[last.slice(2)]; else t[last] = v; };
function makeMsg(rec, combat) {
  return { content: 'ORIGINAL', flags: { 'vtm-v20': { rollCard: rec, ...(combat ? { combat } : {}) } },
    async update(u) { for (const [k, v] of Object.entries(u)) { if (k === 'content') this.content = v; else deep(this, k, v); } } };
}
test('Edit roll: attack target, defense, damage health and revert', async () => {
await import('../module/combat.mjs');
const { _internals } = await import('../module/roll-record.mjs');
const T = 'systems/vtm-v20/templates/';

// A. attack with no target → set target
const seed = { phase: 'attack', attackerId: 'enzo', attackSuccesses: 2, weaponName: 'Pistol', damageFormula: '4', damageType: 'lethal', isRanged: true };
const atkCtx = { label: 'Pistol Attack', isAttack: true, pool: 5, difficulty: 6, dice: [{ value: 8, status: 'success' }, { value: 6, status: 'success' }, { value: 3, status: 'fail' }], total: 2, outcome: 'success', autoSuccesses: 0, diceTotal: 2, canDefend: false };
const m = makeMsg({ template: T + 'combat-card.hbs', ctx: atkCtx, meta: { kind: 'attack', combatSeed: seed, target: null } });
await _internals.commit(m, { target: { mode: 'set', actorId: 'vera', tokenId: null, name: 'Vera', img: 'vera.png' }, main: { difficulty: 7 } }, {});
const c = m.flags['vtm-v20'].combat;
assert.equal(c.defenderId, 'vera'); assert.equal(c.attackSuccesses, 1); assert.equal(c.phase, 'attack');
assert.match(m.content, /"canDefend":true/); assert.match(m.content, /Pistol -> Vera/); assert.match(m.content, /target → Vera/);
// miss after recount at 9 → Defend flags removed
await _internals.commit(m, { target: { mode: 'set', actorId: 'vera', name: 'Vera', img: 'vera.png' }, main: { difficulty: 9 } }, {});
assert.equal(m.flags['vtm-v20'].combat, undefined); assert.match(m.content, /"canDefend":false/);
// revert → original content, no combat flags
await _internals.revertEdit(m);
assert.equal(m.content, 'ORIGINAL'); assert.equal(m.flags['vtm-v20'].combat, undefined); assert.equal(m.flags['vtm-v20'].rollCard.edits, undefined);
console.log('A ok');

// A2. attack after defense rolled: card only, warning
const m2 = makeMsg({ template: T + 'combat-card.hbs', ctx: { ...atkCtx, canDefend: true, targetName: 'Vera', targetImg: 'v' }, meta: { kind: 'attack', combatSeed: seed, target: { actorId: 'vera' } } }, { ...seed, defenderId: 'vera', resolved: true });
await _internals.commit(m2, { main: { adj: 1 } }, {});
assert.equal(m2.flags['vtm-v20'].combat.resolved, true); assert.equal(m2.flags['vtm-v20'].combat.attackSuccesses, 2);
assert.match(m2.content, /after defense/); assert.match(m2.content, /"canDefend":false/);
console.log('A2 ok');

// B. defense card defended → recount makes it hit
const base = { phase: 'defense', attackSuccesses: 3, weaponName: 'Knife', defenderId: 'vera' };
const defCtx = { label: 'Dodge Defense', isAttack: false, pool: 4, difficulty: 6, dice: [{ value: 7, status: 'success' }, { value: 6, status: 'success' }, { value: 9, status: 'success' }, { value: 2, status: 'fail' }], total: 3, outcome: 'success', autoSuccesses: 0, diceTotal: 3, defendedLabel: 'Vera dodges the attack!' };
const m3 = makeMsg({ template: T + 'combat-card.hbs', ctx: defCtx, meta: { kind: 'defense', base, defendedText: 'Vera dodges the attack!' } });
await _internals.commit(m3, { main: { difficulty: 8 } }, {});
assert.equal(m3.flags['vtm-v20'].combat.netSuccesses, 2); assert.match(m3.content, /"showDamageBtn":true/);
console.log('B ok');

// C. damage card: soak recount at 5 → one less damage, health healed by 1
vera.system.health.levels = { bruised: 2, hurt: 2, injured: 0, wounded: 0, mauled: 0, crippled: 0, incapacitated: 0 };
const dmgCtx = { dmgDice: [{ value: 8, status: 'success' }, { value: 6, status: 'success' }, { value: 9, status: 'success' }], dmgSuccesses: 3, dmgAutoSuccesses: 0, dmgDiceTotal: 3, soakDice: [{ value: 5, status: 'fail' }, { value: 3, status: 'fail' }], soakSuccesses: 0, soakSkipped: false, netDamage: 2, noDamage: false, damageType: 'lethal' };
// netDamage 2 with 3 dmg / 0 soak is odd but tests heuristic: halve false? orig raw 3 != net 2 → halve heuristic on; mortal → no halving anyway
const m4 = makeMsg({ template: T + 'damage-card.hbs', ctx: { ...dmgCtx, netDamage: 3 }, meta: { targetActorId: 'vera', dt: 'lethal', soakDifficulty: 6, halve: true } });
await _internals.commit(m4, { soak: { difficulty: 5 } }, { adjustHealth: true });
assert.match(m4.content, /"netDamage":2/); assert.equal(m4.flags['vtm-v20'].rollCard.state.netDamage, 2);
const lv = vera.system.health.levels; assert.equal(Object.values(lv).filter(v => v === 2).length, 1);
// revert puts the level back

globalThis.Dialog = { confirm: async () => true };
await _internals.revertEdit(m4);
assert.equal(m4.content, 'ORIGINAL');
assert.equal(Object.values(vera.system.health.levels).filter(v => v === 2).length, 2);
assert.equal(m4.flags['vtm-v20'].rollCard.state.netDamage, 3);
// a second edit after revert starts from the original again
await _internals.commit(m4, { damage: { adj: 1 } }, { adjustHealth: true });
assert.equal(Object.values(vera.system.health.levels).filter(v => v === 2).length, 3);
console.log('C revert ok');
});
