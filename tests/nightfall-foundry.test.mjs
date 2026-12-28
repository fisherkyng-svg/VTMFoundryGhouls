// Nightfall with Foundry and Calendaria stubbed out.
// Run with: node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const chat = [];
const awards = [];
const mkActor = (id, type, blood, bloodMax, wp, wpMax, opts = {}) => ({
  id, name: id, type, hasPlayerOwner: opts.owned ?? !opts.companion, folder: opts.companion ? { id: 'comp' } : null,
  system: { blood: { value: blood, max: bloodMax }, willpower: { value: wp, max: wpMax } },
  updates: [],
  async update(u, o) { this.updates.push([u, o]); for (const [k, v] of Object.entries(u)) { const p = k.split('.').slice(1); let t = this.system; for (const x of p.slice(0, -1)) t = t[x]; t[p.at(-1)] = v; } },
});
const enzo = mkActor('Enzo', 'vampire', 7, 12, 3, 5);
const moth = mkActor('Moth', 'vampire', 1, 10, 5, 5);
const deedee = mkActor('DeeDee', 'ghoul', 3, 3, 4, 6, { companion: true });
const villain = mkActor('Villain', 'vampire', 9, 10, 2, 5, { owned: false }); // no owner, not a companion
const actors = [enzo, moth, deedee, villain];
actors.get = id => actors.find(a => a.id === id);
const settings = {};
const handlers = {};
globalThis.Hooks = { on: (n, f) => { handlers[n] = f; } };
globalThis.CONST = { CHAT_MESSAGE_STYLES: { OTHER: 0 } };
globalThis.ChatMessage = { create: async m => chat.push(m) };
globalThis.ui = { notifications: { info() {}, warn() {} } };
const H = 3600, D = 86400;
globalThis.CALENDARIA = { api: {
  getActiveZone: () => null,
  formatDate: (c, preset) => c ? `19 January 1998, ${c.hour % 12 || 12}:${String(c.minute).padStart(2, '0')} ${c.hour < 12 ? 'AM' : 'PM'}${preset ? '' : ''}` : '19 January 1998',
  getActiveCalendar: () => ({
    days: { hoursPerDay: 24, minutesPerHour: 60, secondsPerMinute: 60 },
    timeToComponents: t => { const s = ((t % D) + D) % D; return { hour: Math.floor(s / H), minute: Math.floor((s % H) / 60), second: s % 60 }; },
    sunset: () => 17 + 40 / 60,
  }),
} };
globalThis.game = {
  user: { isGM: true, id: 'gm' },
  users: Object.assign([{ id: 'gm', isGM: true, name: 'CD' }, { id: 'phil', isGM: false, name: 'Phil' }], { activeGM: { id: 'gm' }, get(id) { return this.find(u => u.id === id); } }),
  settings: { register() {}, get: (_s, k) => settings[k] },
  folders: [{ id: 'comp', type: 'Actor', name: 'Companions', folder: null }],
  actors,
  modules: { get: id => id === 'vtm-v20-xp' ? { active: true, api: { award: async (a, n, r) => awards.push([a.map(x => x.id), n, r]) } } : null },
};

const nf = await import('../module/nightfall.mjs');
nf.registerNightfallHooks();

test('Calendar: passing sunset charges vampires, ghoul companion gains WP only, unowned NPC untouched', async () => {
  const t0 = 19 * D + 7 * H, t1 = 19 * D + 18 * H;
  await handlers.updateWorldTime(t1, t1 - t0);
  assert.equal(enzo.system.blood.value, 6); assert.equal(enzo.system.willpower.value, 4);
  assert.equal(moth.system.blood.value, 0); assert.equal(moth.system.willpower.value, 5);
  assert.equal(deedee.system.blood.value, 3); assert.equal(deedee.system.willpower.value, 5);
  assert.equal(villain.updates.length, 0);
  assert.match(chat.at(-1).content, /Nightfall \(1 night\) — sunset 19 January 1998, 5:40 PM/);
  assert.match(chat.at(-1).content, /⚠ empty/);
  assert.equal(enzo.updates.at(-1)[1].vtmNightfall, true);
});

test('Calendar: 11:58 PM to 2 AM does nothing; companions off leaves Dee Dee alone', async () => {
  const n = chat.length;
  await handlers.updateWorldTime(20 * D + 2 * H, 2 * 60 + 2 * H);
  assert.equal(chat.length, n);
  settings.nightfallCompanions = false;
  const wp = deedee.system.willpower.value;
  await handlers.updateWorldTime(20 * D + 18 * H, 11 * H);
  assert.equal(deedee.system.willpower.value, wp);
  assert.equal(enzo.system.blood.value, 5);
  settings.nightfallCompanions = undefined;
});

test('Calendar off: nothing happens', async () => {
  settings.nightfallCalendar = false;
  const b = enzo.system.blood.value;
  await handlers.updateWorldTime(21 * D + 18 * H, D);
  assert.equal(enzo.system.blood.value, b);
  settings.nightfallCalendar = undefined;
});

test('End of Story: full WP and XP through vtm-v20-xp, grouped by amount', async () => {
  await nf.applyNightfall([
    { actor: enzo, blood: 0, wp: 0, full: true, xp: 3 },
    { actor: moth, blood: 0, wp: 0, full: true, xp: 3 },
    { actor: deedee, blood: 0, wp: 0, full: true, xp: 2 },
  ], { title: 'End of Story — The Ten Nights', reason: 'The Ten Nights' });
  assert.equal(enzo.system.willpower.value, 5); assert.equal(deedee.system.willpower.value, 6);
  assert.deepEqual(awards, [[['Enzo', 'Moth'], 3, 'The Ten Nights'], [['DeeDee'], 2, 'The Ten Nights']]);
  assert.match(chat.at(-1).content, /End of Story — The Ten Nights/);
});

test('Hand edit by a player whispers the GM; GM edits and untagged updates do not', async () => {
  const n = chat.length;
  await handlers.updateActor(enzo, {}, nf.handEdit('blood', 4, 5), 'phil');
  assert.equal(chat.length, n + 1);
  assert.deepEqual(chat.at(-1).whisper, ['gm']);
  assert.match(chat.at(-1).content, /Phil.*Enzo.*Blood 4 → 5/);
  await handlers.updateActor(enzo, {}, nf.handEdit('health:injured', 0, 2), 'phil');
  assert.match(chat.at(-1).content, /Health: Injured box empty → lethal/);
  await handlers.updateActor(enzo, {}, nf.handEdit('blood', 4, 5), 'gm');
  await handlers.updateActor(enzo, {}, {}, 'phil');
  assert.equal(chat.length, n + 2);
});
