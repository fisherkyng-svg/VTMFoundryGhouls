// Nightfall: the nightly blood cost and Willpower gain (V20 pp. 267-268),
// plus one Storyteller window for the end of a night, chapter or story.
//
// - Calendar: when the world clock moves forward past a sunset (Calendaria's
//   sunset for that date, else a fixed hour), each vampire loses 1 blood and
//   everyone included gains 1 Willpower, per night crossed.
// - Button: a moon tool in the Token controls opens the Nightfall window
//   (Night passes / End of Chapter / End of Story): blood and Willpower up or
//   down, full Willpower, and XP through vtm-v20-xp.
// - Hand-edit report: sheet clicks on Blood, Willpower and Health carry a
//   vtmHand option; the GM is whispered when a player makes one.

import { NIGHTMARES_STATUS_ID } from './status-effects.mjs';
import { rollFixedPool } from './dice.mjs';
import { registerCardKind } from './roll-record.mjs';

const SYS = 'vtm-v20';
const S = {
  calendar: 'nightfallCalendar',
  companions: 'nightfallCompanions',
  hour: 'nightfallHour',
  report: 'handEditReport',
  nightmares: 'nightmaresMode',
};
const BIG_JUMP = 7;
const HEALTH_STATES = ['empty', 'bashing', 'lethal', 'aggravated'];

// ---------------------------------------------------------------- pure ----

// Every sunset s with t0 < s <= t1. dayStartOf(t) gives the start of t's day,
// sunsetOf(dayStart) the absolute sunset that day.
export function countSunsets({ t0, t1, secondsPerDay, dayStartOf, sunsetOf, maxDays = 4000 }) {
  if (!(t1 > t0) || !(secondsPerDay > 0)) return [];
  const out = [];
  let day = dayStartOf(t0);
  const last = dayStartOf(t1);
  for (let n = 0; day <= last && n < maxDays; n++, day += secondsPerDay) {
    const s = sunsetOf(day);
    if (s > t0 && s <= t1) out.push(s);
  }
  return out;
}

export const isVampire = actor => actor?.type === 'vampire';

// Presets per mode. Blood only ever moves for vampires.
export function presetFor(mode, nights = 1) {
  nights = Math.max(Number(nights) || 1, 1);
  if (mode === 'night') return { blood: -nights, wp: nights, full: false, xp: 0 };
  if (mode === 'story') return { blood: 0, wp: 0, full: true, xp: 0 };
  return { blood: 0, wp: 0, full: false, xp: 0 }; // chapter
}

// The result of one row, clamped to the sheet's limits.
export function computeRow({ vampire, blood, bloodMax, wp, wpMax }, adj) {
  const out = {};
  if (vampire && adj.blood) {
    const to = Math.min(Math.max(blood + adj.blood, 0), bloodMax ?? Infinity);
    out.blood = { from: blood, to, empty: to === 0 && adj.blood < 0 };
  }
  const wpTo = adj.full ? wpMax : Math.min(Math.max(wp + (adj.wp || 0), 0), wpMax);
  if (wpTo !== wp) out.wp = { from: wp, to: wpTo };
  if (adj.xp) out.xp = adj.xp;
  return out;
}

// ------------------------------------------------------------ settings ----

export function registerNightfallSettings() {
  game.settings.register(SYS, S.calendar, {
    name: 'Calendar Nightfall',
    hint: 'When the world clock (Calendaria) passes sunset, each vampire loses 1 blood and everyone included gains 1 Willpower, per night (V20 p. 267).',
    scope: 'world', config: true, type: Boolean, default: true,
  });
  game.settings.register(SYS, S.companions, {
    name: 'Calendar Nightfall includes Companions',
    hint: 'Also apply the nightly blood and Willpower to actors in the Actors folder named Companions. Ghouls and mortals gain Willpower only.',
    scope: 'world', config: true, type: Boolean, default: true,
  });
  game.settings.register(SYS, S.hour, {
    name: 'Fallback waking hour',
    hint: 'Hour of the night boundary when Calendaria gives no sunset (0-23).',
    scope: 'world', config: true, type: Number, default: 18, range: { min: 0, max: 23, step: 1 },
  });
  game.settings.register(SYS, S.nightmares, {
    name: 'Nightmares roll',
    hint: 'Characters with the Nightmares flaw roll Willpower (diff 7) at each Nightfall; a failure gives -1 die on all actions that night (V20 p. 484). Prompt: a chat card with a Roll button for the player (or GM). Automatic: Nightfall rolls it.',
    scope: 'world', config: true, type: String,
    choices: { prompt: 'Prompt the player', auto: 'Roll automatically' },
    default: 'prompt',
  });
  game.settings.register(SYS, S.report, {
    name: 'Report hand edits to the GM',
    hint: 'Whisper the GM when a player changes Blood, Willpower or Health by clicking the sheet.',
    scope: 'world', config: true, type: Boolean, default: true,
  });
}

const setting = (k, d) => { try { return game.settings.get(SYS, k) ?? d; } catch { return d; } };

// ---------------------------------------------------------------- clock ----

// Day length, day starts and sunsets for the world clock: Calendaria when
// active, otherwise Foundry's calendar with a fixed waking hour.
export function worldClock() {
  const fallbackHour = Number(setting(S.hour, 18));
  const cApi = globalThis.CALENDARIA?.api;
  const cal = cApi?.getActiveCalendar?.() ?? game.time?.calendar ?? null;
  const d = cal?.days ?? {};
  const spm = d.secondsPerMinute ?? 60;
  const sph = spm * (d.minutesPerHour ?? 60);
  const spd = sph * (d.hoursPerDay ?? 24);
  const comps = t => { try { return cal?.timeToComponents?.(t); } catch { return null; } };
  const dayStartOf = t => {
    const c = comps(t);
    if (c && Number.isFinite(c.hour)) return t - ((c.hour * sph) + ((c.minute || 0) * spm) + (c.second || 0));
    return Math.floor(t / spd) * spd;
  };
  let zone = null;
  try { zone = cApi?.getActiveZone?.() ?? null; } catch { zone = null; }
  const useSun = !!(cApi && typeof cal?.sunset === 'function');
  const sunsetOf = dayStart => {
    let h = null;
    if (useSun) { try { h = cal.sunset(dayStart + Math.floor(spd / 2), zone); } catch { h = null; } }
    if (!Number.isFinite(h)) h = fallbackHour;
    return dayStart + Math.round(h * sph);
  };
  const dateLabel = (t = null) => {
    try {
      if (t == null) return cApi?.formatDate?.() ?? '';
      const c = comps(t);
      const out = c ? cApi?.formatDate?.(c, 'datetime12') : null;
      if (out) return out;
      if (c && Number.isFinite(c.hour)) {
        const h12 = c.hour % 12 || 12;
        return `${h12}:${String(c.minute || 0).padStart(2, '0')} ${c.hour < 12 ? 'AM' : 'PM'}`;
      }
    } catch { /* fall through */ }
    return '';
  };
  return { secondsPerDay: spd, dayStartOf, sunsetOf, dateLabel, source: useSun ? 'Calendaria sunset' : `${fallbackHour}:00` };
}

// --------------------------------------------------------------- actors ----

function companionsFolderIds() {
  const root = game.folders?.find(f => f.type === 'Actor' && f.name.trim().toLowerCase() === 'companions');
  if (!root) return new Set();
  const ids = new Set([root.id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of game.folders) {
      const parent = f.folder?.id ?? f.folder;
      if (f.type === 'Actor' && parent && ids.has(parent) && !ids.has(f.id)) { ids.add(f.id); grew = true; }
    }
  }
  return ids;
}

const TYPES = new Set(['vampire', 'ghoul', 'mortal']);

export function nightfallActors() {
  const folderIds = companionsFolderIds();
  const pcs = [], companions = [];
  for (const a of game.actors) {
    if (!TYPES.has(a.type)) continue;
    if (folderIds.has(a.folder?.id)) companions.push(a);
    else if (a.hasPlayerOwner) pcs.push(a);
  }
  const byName = (x, y) => x.name.localeCompare(y.name);
  return { pcs: pcs.sort(byName), companions: companions.sort(byName) };
}

function stateOf(actor) {
  const s = actor.system;
  return {
    vampire: isVampire(actor),
    blood: Number(s.blood?.value) || 0,
    bloodMax: Number(s.blood?.max) || 0,
    wp: Number(s.willpower?.value) || 0,
    wpMax: Number(s.willpower?.max) || 0,
  };
}

// ---------------------------------------------------------------- apply ----

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// rows: [{ actor, blood, wp, full, xp }]
export async function applyNightfall(rows, { title = 'Nightfall', reason = '', wake = false } = {}) {
  const lines = [];
  const xpGroups = new Map();
  for (const r of rows) {
    const res = computeRow(stateOf(r.actor), r);
    const upd = {};
    const bits = [];
    if (res.blood && res.blood.to !== res.blood.from) {
      upd['system.blood.value'] = res.blood.to;
      bits.push(`Blood ${res.blood.from} → ${res.blood.to}${res.blood.empty ? ' <b style="color:#c44">⚠ empty</b>' : ''}`);
    }
    if (res.wp) {
      upd['system.willpower.value'] = res.wp.to;
      bits.push(`WP ${res.wp.from} → ${res.wp.to}`);
    }
    if (Object.keys(upd).length) await r.actor.update(upd, { vtmNightfall: true });
    if (r.xp) {
      bits.push(`${r.xp > 0 ? '+' : ''}${r.xp} XP`);
      if (!xpGroups.has(r.xp)) xpGroups.set(r.xp, []);
      xpGroups.get(r.xp).push(r.actor);
    }
    if (bits.length) lines.push(`<li><b>${esc(r.actor.name)}</b>: ${bits.join(', ')}</li>`);
  }
  const xpApi = game.modules.get('vtm-v20-xp')?.active ? game.modules.get('vtm-v20-xp').api : null;
  for (const [amount, actors] of xpGroups) {
    if (xpApi?.award) await xpApi.award(actors, amount, reason || title);
  }
  if (lines.length) await ChatMessage.create({
    speaker: { alias: 'Nightfall' },
    content: `<div class="vtm-roll"><div class="roll-info" style="padding:6px 0"><span class="roll-actor"><i class="fas fa-moon"></i> ${esc(title)}</span></div>
      <ul style="margin:4px 0 6px 18px;padding:0;">${lines.join('')}</ul></div>`,
    style: CONST.CHAT_MESSAGE_STYLES.OTHER,
  });
  // A night passed: everyone with the Nightmares flaw wakes and rolls
  if (wake) {
    for (const r of rows) if (hasNightmaresFlaw(r.actor)) await wakeNightmares(r.actor);
  }
}

// ------------------------------------------------------------ nightmares ----

const NIGHTMARES_RE = /^\s*nightmares?\b/i;
export const hasNightmaresFlaw = actor => !!actor?.items?.some?.(i => i.type === 'merit' && NIGHTMARES_RE.test(i.name || ''));

export async function setNightmares(actor, on) {
  if (!actor) return;
  const has = !!actor.statuses?.has(NIGHTMARES_STATUS_ID);
  if (has === !!on) return;
  await actor.toggleStatusEffect(NIGHTMARES_STATUS_ID, { active: !!on });
}

// Nightfall: clear last night's condition, then roll now or prompt the player
async function wakeNightmares(actor) {
  await setNightmares(actor, false);
  const id = foundry.utils.randomID();
  await actor.setFlag(SYS, 'nightmares', { id, state: 'pending' });
  if (setting(S.nightmares, 'prompt') === 'auto') return rollNightmares(actor, id);
  await ChatMessage.create({
    speaker: { alias: 'Nightmares' },
    content: `<div class="vtm-roll"><div class="roll-info" style="padding:6px 0"><span class="roll-actor"><i class="fas fa-bed"></i> ${esc(actor.name)} wakes from nightmares</span></div>
      <div class="roll-meta">Roll Willpower (rating ${Number(actor.system.willpower?.max) || 0}, difficulty 7). Fail: -1 die on all actions tonight.</div>
      <div class="vtm-nightmares-slot" data-actor="${actor.uuid}" data-night="${id}" style="padding:4px 0 6px"></div></div>`,
    flags: { [SYS]: { nightmarePrompt: { actorUuid: actor.uuid, id } } },
    style: CONST.CHAT_MESSAGE_STYLES.OTHER,
  });
}

export async function rollNightmares(actor, id) {
  const flag = actor.getFlag(SYS, 'nightmares');
  if (!flag || flag.id !== id || flag.state !== 'pending') {
    ui.notifications.info(`${actor.name}: tonight's Nightmares roll is already done.`);
    return null;
  }
  await actor.setFlag(SYS, 'nightmares', { id, state: 'rolling' });
  const pool = Math.max(Number(actor.system.willpower?.max) || 0, 1);
  const res = await rollFixedPool(actor, { pool, difficulty: 7, label: 'Nightmares (Willpower)', meta: { kind: 'nightmares', actorUuid: actor.uuid } });
  const failed = res?.outcome !== 'success';
  await setNightmares(actor, failed);
  await actor.setFlag(SYS, 'nightmares', { id, state: res?.outcome || 'failure' });
  if (failed) {
    const botch = res?.outcome === 'botch';
    await ChatMessage.create({
      speaker: { alias: 'Nightmares' },
      content: `<div class="vtm-roll"><div class="roll-meta"><i class="fas fa-bed"></i> ${esc(actor.name)}: -1 die on all actions tonight.${botch ? ' <b>Botch:</b> even awake, still believes they are locked in a nightmare.' : ''}</div></div>`,
      style: CONST.CHAT_MESSAGE_STYLES.OTHER,
    });
  }
  return res;
}

// Edit roll on a Nightmares card: the condition follows the new result
registerCardKind('nightmares', ({ ctx, rec }) => {
  const failed = ctx.outcome !== 'success';
  return {
    summary: failed ? 'Nightmares: -1 die tonight' : 'No Nightmares penalty tonight',
    apply: async () => {
      const actor = rec.meta?.actorUuid ? fromUuidSync(rec.meta.actorUuid) : null;
      await setNightmares(actor, failed);
    },
  };
});

function bindNightmarePrompt(msg, html) {
  const root = html?.[0] ?? html;
  const slot = root?.querySelector?.('.vtm-nightmares-slot');
  if (!slot) return;
  const actor = fromUuidSync(slot.dataset.actor);
  const id = slot.dataset.night;
  const flag = actor?.getFlag(SYS, 'nightmares');
  if (!actor) { slot.textContent = 'Character not found.'; return; }
  if (!flag || flag.id !== id) { slot.innerHTML = '<i style="opacity:.6">Expired: a later Nightfall replaced this roll.</i>'; return; }
  if (flag.state !== 'pending') {
    const ok = flag.state === 'success';
    slot.innerHTML = `<i style="opacity:.8">${flag.state === 'rolling' ? 'Rolling…' : ok ? 'Rolled: no penalty tonight.' : 'Rolled: -1 die tonight.'}</i>`;
    return;
  }
  if (!actor.isOwner) { slot.innerHTML = '<i style="opacity:.6">Waiting for the player to roll.</i>'; return; }
  slot.innerHTML = '<button type="button" class="vtm-nightmares-roll"><i class="fas fa-dice-d10"></i> Roll Willpower (diff 7)</button>';
  slot.querySelector('button').addEventListener('click', async ev => {
    ev.currentTarget.disabled = true;
    await rollNightmares(actor, id);
    slot.innerHTML = '<i style="opacity:.8">Rolled.</i>';
  });
}

// ------------------------------------------------------------- calendar ----

function isActiveGM() {
  return game.user?.isGM && (game.users?.activeGM ? game.users.activeGM.id === game.user.id : true);
}

async function onWorldTime(worldTime, dt) {
  if (!isActiveGM() || !setting(S.calendar, true)) return;
  if (!(dt > 0)) return;
  const clock = worldClock();
  const crossed = countSunsets({ t0: worldTime - dt, t1: worldTime, ...clock });
  const nights = crossed.length;
  if (!nights) return;
  const { pcs, companions } = nightfallActors();
  const actors = [...pcs, ...(setting(S.companions, true) ? companions : [])];
  // Say which sunset fired it, so a surprise trigger is easy to read
  const sunsetAt = clock.dateLabel(crossed.at(-1));
  const title = `Nightfall (${nights} night${nights > 1 ? 's' : ''})${sunsetAt ? ` — ${nights > 1 ? 'last ' : ''}sunset ${sunsetAt}` : ''}`;
  if (nights >= BIG_JUMP) {
    ui.notifications.info(`The calendar moved ${nights} nights. Check the Nightfall window before applying.`);
    return openNightfall({ mode: 'night', nights, title, companionsTicked: setting(S.companions, true) });
  }
  const p = presetFor('night', nights);
  await applyNightfall(actors.map(actor => ({ actor, ...p })), { title, wake: true });
}

// --------------------------------------------------------------- window ----

export function openNightfall(opts = {}) {
  if (!game.user.isGM) return ui.notifications.warn('Only the Storyteller can run Nightfall.');
  const { pcs, companions } = nightfallActors();
  const xpOn = !!game.modules.get('vtm-v20-xp')?.active;
  let mode = opts.mode || 'night';
  const rowHtml = (a, ticked) => {
    const st = stateOf(a);
    const kind = a.type === 'vampire' ? '' : ` <span style="opacity:.6">(${a.type})</span>`;
    return `<tr data-actor="${a.id}">
      <td><input type="checkbox" class="nf-tick" ${ticked ? 'checked' : ''}></td>
      <td>${esc(a.name)}${kind}</td>
      <td>${st.vampire ? `<input type="number" class="nf-blood" style="width:48px">` : '—'} <span class="nf-bprev"></span></td>
      <td><input type="number" class="nf-wp" style="width:48px"> <span class="nf-wprev"></span></td>
      <td><input type="checkbox" class="nf-full"></td>
      ${xpOn ? '<td><input type="number" class="nf-xp" style="width:48px"></td>' : ''}
    </tr>`;
  };
  const head = `<tr><th></th><th>Character</th><th>Blood ±</th><th>Willpower ±</th><th>Full</th>${xpOn ? '<th>XP</th>' : ''}</tr>`;
  const allRow = `<tr class="nf-all" style="background:rgba(201,169,89,.12)"><td></td><td><b>ALL</b></td>
    <td><input type="number" class="nf-blood" style="width:48px"></td><td><input type="number" class="nf-wp" style="width:48px"></td>
    <td><input type="checkbox" class="nf-full"></td>${xpOn ? '<td><input type="number" class="nf-xp" style="width:48px"></td>' : ''}</tr>`;
  const compTicked = opts.companionsTicked ?? true;
  const content = `<form class="vtm-nightfall" style="color:#ddd">
    <div class="nf-modes" style="display:flex;gap:4px;margin-bottom:6px">
      <button type="button" data-mode="night">Night passes</button>
      <button type="button" data-mode="chapter">End of Chapter</button>
      <button type="button" data-mode="story">End of Story</button>
    </div>
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:6px">
      <label class="nf-nights-wrap">Nights <input type="number" name="nights" min="1" value="${opts.nights || 1}" style="width:48px"></label>
      <label style="flex:1">Reason <input type="text" name="reason" placeholder="Session 5" style="width:70%"></label>
    </div>
    <table style="width:100%;font-size:13px"><thead>${head}</thead><tbody>${allRow}
      <tr><td colspan="6"><b>Player characters</b></td></tr>
      ${pcs.map(a => rowHtml(a, true)).join('') || '<tr><td colspan="6" style="opacity:.6">No player-owned characters.</td></tr>'}
      <tr><td colspan="6"><b>Companions</b></td></tr>
      ${companions.map(a => rowHtml(a, compTicked)).join('') || '<tr><td colspan="6" style="opacity:.6">None. Put travelling NPCs in an Actors folder named Companions.</td></tr>'}
    </tbody></table>
    <p style="font-size:11px;color:#999;margin:6px 0 0">Blood only moves for vampires. Willpower stops at the rating, blood at 0 and the pool maximum.${xpOn ? ' XP is awarded through the XP module and logged with the reason.' : ''}</p>
  </form>`;

  const read = root => [...root.querySelectorAll('tr[data-actor]')].map(tr => ({
    actor: game.actors.get(tr.dataset.actor),
    tick: tr.querySelector('.nf-tick').checked,
    blood: parseInt(tr.querySelector('.nf-blood')?.value) || 0,
    wp: parseInt(tr.querySelector('.nf-wp').value) || 0,
    full: tr.querySelector('.nf-full').checked,
    xp: parseInt(tr.querySelector('.nf-xp')?.value) || 0,
  }));

  const preview = root => {
    for (const tr of root.querySelectorAll('tr[data-actor]')) {
      const r = read(root).find(x => x.actor?.id === tr.dataset.actor);
      if (!r?.actor) continue;
      const res = computeRow(stateOf(r.actor), r);
      const st = stateOf(r.actor);
      const b = tr.querySelector('.nf-bprev');
      if (b) b.innerHTML = r.tick && res.blood ? `${res.blood.from}→${res.blood.to}${res.blood.empty ? ' ⚠' : ''}` : `<span style="opacity:.5">${st.blood}</span>`;
      tr.querySelector('.nf-wprev').innerHTML = r.tick && res.wp ? `${res.wp.from}→${res.wp.to}` : `<span style="opacity:.5">${st.wp}</span>`;
      tr.style.opacity = r.tick ? '1' : '.5';
    }
  };

  const setAll = (root, field, value) => {
    for (const tr of root.querySelectorAll('tr[data-actor]')) {
      const el = tr.querySelector(`.nf-${field}`);
      if (!el) continue;
      if (el.type === 'checkbox') el.checked = !!value; else el.value = value || '';
    }
  };

  const applyMode = (root, m) => {
    mode = m;
    const nights = parseInt(root.querySelector('[name="nights"]').value) || 1;
    const p = presetFor(m, nights);
    const all = root.querySelector('.nf-all');
    all.querySelector('.nf-blood').value = p.blood || '';
    all.querySelector('.nf-wp').value = p.wp || '';
    all.querySelector('.nf-full').checked = p.full;
    setAll(root, 'blood', p.blood); setAll(root, 'wp', p.wp); setAll(root, 'full', p.full);
    root.querySelector('.nf-nights-wrap').style.visibility = m === 'night' ? 'visible' : 'hidden';
    root.querySelectorAll('.nf-modes button').forEach(b => {
      b.style.outline = b.dataset.mode === m ? '2px solid var(--vtm-gold,#c9a959)' : '';
    });
    preview(root);
  };

  new Dialog({
    title: opts.title || 'Nightfall',
    content,
    buttons: {
      apply: {
        icon: '<i class="fas fa-moon"></i>', label: 'Apply',
        callback: async html => {
          const root = html[0] ?? html;
          const reason = root.querySelector('[name="reason"]').value.trim();
          const nights = parseInt(root.querySelector('[name="nights"]').value) || 1;
          const label = mode === 'night' ? `Nightfall (${nights} night${nights > 1 ? 's' : ''})`
            : mode === 'story' ? 'End of Story' : 'End of Chapter';
          const title = opts.title && mode === 'night' ? opts.title : (reason ? `${label} — ${reason}` : label);
          const rows = read(root).filter(r => r.tick && r.actor);
          await applyNightfall(rows, { title, reason: reason || label, wake: mode === 'night' });
        },
      },
      cancel: { label: 'Cancel' },
    },
    default: 'apply',
    render: html => {
      const root = html[0] ?? html;
      root.querySelectorAll('.nf-modes button').forEach(b => b.addEventListener('click', () => applyMode(root, b.dataset.mode)));
      root.querySelector('[name="nights"]').addEventListener('input', () => { if (mode === 'night') applyMode(root, 'night'); });
      const all = root.querySelector('.nf-all');
      for (const f of ['blood', 'wp', 'full', 'xp']) {
        const el = all.querySelector(`.nf-${f}`);
        el?.addEventListener(el.type === 'checkbox' ? 'change' : 'input', () => {
          setAll(root, f, el.type === 'checkbox' ? el.checked : el.value);
          preview(root);
        });
      }
      root.querySelectorAll('tr[data-actor] input').forEach(i => i.addEventListener(i.type === 'checkbox' ? 'change' : 'input', () => preview(root)));
      applyMode(root, mode);
    },
  }, { classes: ['vtm-v20', 'dialog'], width: 560 }).render(true);
}

// ---------------------------------------------------------- hand edits ----

// Sheet click handlers call this to tag their update
export const handEdit = (field, from, to) => ({ vtmHand: { field, from, to } });

function describeHand(h) {
  if (h.field === 'blood') return `Blood ${h.from} → ${h.to}`;
  if (h.field === 'willpower') return `Willpower ${h.from} → ${h.to}`;
  if (h.field?.startsWith('health')) {
    const box = h.field.split(':')[1] || '';
    const name = box.startsWith('extra-') ? `extra box ${Number(box.slice(6)) + 1}` : `${box.charAt(0).toUpperCase()}${box.slice(1)} box`;
    return `Health: ${name} ${HEALTH_STATES[h.from] ?? h.from} → ${HEALTH_STATES[h.to] ?? h.to}`;
  }
  return `${h.field} ${h.from} → ${h.to}`;
}

async function onUpdateActor(actor, _changes, options, userId) {
  const h = options?.vtmHand;
  if (!h || !isActiveGM() || !setting(S.report, true)) return;
  const user = game.users.get(userId);
  if (!user || user.isGM) return;
  await ChatMessage.create({
    speaker: { alias: 'Hand edit' },
    whisper: game.users.filter(u => u.isGM).map(u => u.id),
    content: `<div class="vtm-roll"><div class="roll-meta"><i class="fas fa-hand-pointer"></i> <b>${esc(user.name)}</b> (${esc(actor.name)}) by hand: ${esc(describeHand(h))}</div></div>`,
    style: CONST.CHAT_MESSAGE_STYLES.OTHER,
  });
}

// ---------------------------------------------------------------- hooks ----

function onSceneControls(controls) {
  if (!game.user?.isGM) return;
  const tool = {
    name: 'vtmNightfall', title: 'Nightfall: end of night, chapter or story', icon: 'fas fa-moon',
    button: true, visible: true, order: 100,
    onChange: () => openNightfall(), onClick: () => openNightfall(),
  };
  if (Array.isArray(controls)) { // v12 shape
    controls.find(c => c.name === 'token')?.tools?.push(tool);
    return;
  }
  const tokens = controls?.tokens ?? controls?.token;
  if (tokens?.tools) tokens.tools[tool.name] = tool;
}

export function registerNightfallHooks() {
  Hooks.on('renderChatMessageHTML', (msg, html) => bindNightmarePrompt(msg, html));
  Hooks.on('updateWorldTime', onWorldTime);
  Hooks.on('updateActor', onUpdateActor);
  Hooks.on('getSceneControlButtons', onSceneControls);
}
