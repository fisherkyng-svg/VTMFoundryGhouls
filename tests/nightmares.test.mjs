// Nightmares flaw at Nightfall, with Foundry stubbed out.
// Run with: node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const chat = [];
let nextDice = [];
let idN = 0;
const settings = { nightmaresMode: 'prompt' };
globalThis.Hooks = { on() {} };
globalThis.CONST = { CHAT_MESSAGE_STYLES: { OTHER: 0 } };
globalThis.ui = { notifications: { info() {}, warn() {} } };
globalThis.ChatMessage = { create: async m => chat.push(m), getSpeaker: () => ({}) };
globalThis.foundry = { utils: { deepClone: o => structuredClone(o), randomID: () => `id${++idN}` }, applications: { handlebars: { renderTemplate: async (p, ctx) => `<div>${JSON.stringify(ctx)}</div>` } } };
globalThis.Roll = class { constructor(f) { this.n = parseInt(f); } async evaluate() { this.terms = [{ results: nextDice.slice(0, this.n).map(result => ({ result })) }]; } };
globalThis.game = { user: { isGM: true }, settings: { register() {}, get: (_s, k) => settings[k] }, modules: { get: () => null } };

const moth = {
  id: 'Moth', name: 'Moth', uuid: 'Actor.Moth', isOwner: true, type: 'vampire',
  items: [{ type: 'merit', name: 'Nightmares' }],
  statuses: new Set(), flags: {},
  system: { blood: { value: 5, max: 10 }, willpower: { value: 2, max: 4 } },
  getFlag(s, k) { return this.flags[k]; },
  async setFlag(s, k, v) { this.flags[k] = v; },
  async update() {},
  async toggleStatusEffect(id, { active }) { if (active) this.statuses.add(id); else this.statuses.delete(id); },
};
globalThis.fromUuidSync = u => (u === moth.uuid ? moth : null);

const nf = await import('../module/nightfall.mjs');

test('Flaw found by name on a merit item', () => {
  assert.equal(nf.hasNightmaresFlaw(moth), true);
  assert.equal(nf.hasNightmaresFlaw({ items: [{ type: 'merit', name: 'Light Sleeper' }] }), false);
});

test('Prompt mode: Nightfall clears last night, posts a prompt; the roll uses the permanent rating at diff 7', async () => {
  moth.statuses.add('vtm-nightmares');
  await nf.applyNightfall([{ actor: moth, blood: -1, wp: 1 }], { title: 'Nightfall', wake: true });
  assert.equal(moth.statuses.has('vtm-nightmares'), false);
  const prompt = chat.at(-1);
  assert.equal(prompt.flags['vtm-v20'].nightmarePrompt.actorUuid, 'Actor.Moth');
  assert.match(prompt.content, /rating 4, difficulty 7/);
  const id = moth.flags.nightmares.id;
  nextDice = [3, 5, 6, 2]; // no success at 7
  const res = await nf.rollNightmares(moth, id);
  assert.equal(res.outcome, 'failure');
  assert.equal(moth.statuses.has('vtm-nightmares'), true);
  assert.equal(moth.flags.nightmares.state, 'failure');
  // can't roll twice
  assert.equal(await nf.rollNightmares(moth, id), null);
});

test('Automatic mode: fail puts it on, a pass clears it, a botch adds the note', async () => {
  settings.nightmaresMode = 'auto';
  nextDice = [8, 4, 2, 1]; // the 1 cancels the 8: failure
  await nf.applyNightfall([{ actor: moth, blood: 0, wp: 0 }], { title: 'Nightfall', wake: true });
  assert.equal(moth.flags.nightmares.state, 'failure');
  assert.equal(moth.statuses.has('vtm-nightmares'), true);
  nextDice = [9, 9, 2, 2];
  await nf.applyNightfall([{ actor: moth, blood: 0, wp: 0 }], { title: 'Nightfall', wake: true });
  assert.equal(moth.flags.nightmares.state, 'success');
  assert.equal(moth.statuses.has('vtm-nightmares'), false);
  nextDice = [1, 2, 3, 4];
  await nf.applyNightfall([{ actor: moth, blood: 0, wp: 0 }], { title: 'Nightfall', wake: true });
  assert.equal(moth.flags.nightmares.state, 'botch');
  assert.equal(moth.statuses.has('vtm-nightmares'), true);
  assert.match(chat.at(-1).content, /locked in a nightmare/);
});

test('End of Chapter (no wake) does not roll', async () => {
  const before = moth.flags.nightmares.id;
  await nf.applyNightfall([{ actor: moth, blood: 0, wp: 1 }], { title: 'End of Chapter' });
  assert.equal(moth.flags.nightmares.id, before);
});
