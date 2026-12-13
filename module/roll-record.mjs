// Storyteller "Edit roll" on chat cards.
//
// Every roll card rendered through renderRollCard() keeps its template, its
// render context (which already holds the dice faces) and any extra meta on
// the message as flags.vtm-v20.rollCard. The GM can then right-click the
// card, recount the same dice at a new difficulty, toggle specialty, add or
// remove successes, or (attacks) set a target. Nothing is rerolled. The card
// is re-rendered from its own template with an audit line, and Revert puts
// it back exactly as rolled.
//
// Kind-specific follow-ups (Defend button, damage health difference, the
// resisted winner) are registered by combat.mjs through registerCardKind().

const SYS = 'vtm-v20';
const T = 'systems/vtm-v20/templates/';

// ---------------------------------------------------------------- tally ----

// One count for every roll card: specialty 10s count double, 1s cancel
// successes, a botch needs no successes and no auto successes, auto
// successes (Potence, Willpower, ST adjustments) add on top.
export function tallyDice(values, { difficulty = 6, specialty = false, auto = 0 } = {}) {
  let successes = 0, ones = 0;
  const dice = values.map(v => {
    let status = 'fail';
    if (v >= difficulty) {
      successes++;
      status = 'success';
      if (v === 10 && specialty) { successes++; status = 'crit'; }
    }
    if (v === 1) { ones++; status = 'botch'; }
    return { value: v, status };
  });
  const hadSuccess = successes > 0;
  const diceTotal = Math.max(successes - ones, 0);
  const total = Math.max(diceTotal + auto, 0);
  let outcome = 'failure';
  if (total > 0) outcome = 'success';
  else if (auto > 0) outcome = 'failure';
  else if (ones > 0 && !hadSuccess) outcome = 'botch';
  return { dice, diceTotal, total, outcome };
}

// --------------------------------------------------------- card entries ----

// Which render-context keys hold each roll on a card. A key that's absent
// from the context just isn't written back.
export function cardEntries(template, ctx, meta = {}) {
  const name = String(template || '').replace(T, '');
  const main = { key: 'main', label: '', dice: 'dice', total: 'total', outcome: 'outcome', auto: 'autoSuccesses', diceTotal: 'diceTotal', difficulty: 'difficulty', specialty: 'specialty', defDiff: 6 };
  switch (name) {
    case 'roll-result.hbs':
      return Array.isArray(ctx?.dice) && ctx.dice.length ? [main] : [];
    case 'combat-card.hbs':
      return (!ctx?.noDice && Array.isArray(ctx?.dice) && ctx.dice.length) ? [main] : [];
    case 'falling-card.hbs':
      return Array.isArray(ctx?.dice) && ctx.dice.length ? [{ ...main, label: 'Falling', outcome: null, auto: null, diceTotal: null, difficulty: null, specialty: null }] : [];
    case 'damage-card.hbs': {
      const out = [];
      if (Array.isArray(ctx?.dmgDice) && ctx.dmgDice.length) out.push({ key: 'damage', label: 'Damage', dice: 'dmgDice', total: 'dmgSuccesses', outcome: null, auto: 'dmgAutoSuccesses', diceTotal: 'dmgDiceTotal', difficulty: 'dmgDifficulty', specialty: null, defDiff: 6 });
      if (!ctx?.soakSkipped && Array.isArray(ctx?.soakDice) && ctx.soakDice.length) out.push({ key: 'soak', label: 'Soak', dice: 'soakDice', total: 'soakSuccesses', outcome: null, auto: null, diceTotal: null, difficulty: 'soakDifficulty', specialty: null, defDiff: meta.soakDifficulty ?? 6 });
      return out;
    }
    case 'resisted-card.hbs':
      return [
        { key: 'esc', label: ctx?.escaperName || 'Escape', dice: 'escDice', total: 'escTotal', outcome: null, auto: 'escAuto', diceTotal: 'escDiceTotal', difficulty: 'escDiff', specialty: null, defDiff: 6 },
        { key: 'hold', label: ctx?.holderName || 'Hold', dice: 'holdDice', total: 'holdTotal', outcome: null, auto: 'holdAuto', diceTotal: 'holdDiceTotal', difficulty: 'holdDiff', specialty: null, defDiff: 6 },
      ].filter(e => Array.isArray(ctx?.[e.dice]) && ctx[e.dice].length);
    default:
      return [];
  }
}

export function cardKind(template, ctx, meta = {}) {
  if (meta.kind) return meta.kind;
  const name = String(template || '').replace(T, '');
  if (name === 'combat-card.hbs') return ctx?.isAttack ? 'attack' : 'roll';
  if (name === 'damage-card.hbs') return 'damage';
  if (name === 'resisted-card.hbs') return 'resisted';
  if (name === 'falling-card.hbs') return 'falling';
  return 'roll';
}

// The roll as it was rolled
export function originalOf(entry, ctx) {
  const dice = ctx[entry.dice] || [];
  const values = dice.map(d => Number(d.value) || 0);
  const difficulty = (entry.difficulty && ctx[entry.difficulty] != null) ? Number(ctx[entry.difficulty]) : entry.defDiff;
  const specialty = entry.specialty && ctx[entry.specialty] != null
    ? !!ctx[entry.specialty]
    : dice.some(d => d.status === 'crit');
  let auto = entry.auto ? Number(ctx[entry.auto]) || 0 : 0;
  // Entries without an auto key (soak, falling): recover any extra the card
  // showed over the dice so a plain recount reproduces it
  if (!entry.auto) {
    const base = tallyDice(values, { difficulty, specialty }).total;
    auto = (Number(ctx[entry.total]) || 0) - base;
  }
  return { values, difficulty, specialty, auto };
}

// Apply the GM's edits to a fresh copy of the original context. Edits are
// always measured from the original roll, so repeated edits don't stack and
// the audit line always describes the change from what was rolled.
export function applyEdits(rec, edits = {}) {
  const ctx = foundry.utils.deepClone(rec.ctx);
  const entries = cardEntries(rec.template, rec.ctx, rec.meta);
  const audit = [];
  const results = {};
  const multi = entries.length > 1;
  for (const entry of entries) {
    const orig = originalOf(entry, rec.ctx);
    const e = edits[entry.key] || {};
    const difficulty = clampDiff(e.difficulty ?? orig.difficulty);
    const specialty = e.specialty ?? orig.specialty;
    const adj = Number(e.adj) || 0;
    const t = tallyDice(orig.values, { difficulty, specialty, auto: orig.auto + adj });
    ctx[entry.dice] = t.dice;
    ctx[entry.total] = t.total;
    if (entry.outcome) ctx[entry.outcome] = t.outcome;
    if (entry.diceTotal) ctx[entry.diceTotal] = t.diceTotal;
    if (entry.auto) ctx[entry.auto] = orig.auto + adj;
    if (entry.difficulty) ctx[entry.difficulty] = difficulty;
    if (entry.specialty && entry.specialty in rec.ctx) ctx[entry.specialty] = specialty;
    if (adj && entry.auto && 'autoLabel' in rec.ctx) {
      const st = `ST ${adj > 0 ? '+' : ''}${adj}`;
      ctx.autoLabel = rec.ctx.autoSuccesses ? `${rec.ctx.autoLabel || rec.ctx.autoSuccesses} + ${st}` : st;
    }
    const pre = multi ? `${entry.label.toLowerCase()} ` : '';
    if (difficulty !== orig.difficulty) audit.push(`${pre}diff ${orig.difficulty} → ${difficulty}`);
    if (specialty !== orig.specialty) audit.push(`${pre}specialty ${specialty ? 'on' : 'off'}`);
    if (adj) audit.push(`${pre}${adj > 0 ? '+' : ''}${adj} success${Math.abs(adj) === 1 ? '' : 'es'}`);
    results[entry.key] = { ...t, difficulty, specialty, adj, orig };
  }
  return { ctx, audit, results, entries };
}

function clampDiff(d) {
  return Math.min(Math.max(Math.round(Number(d) || 6), 2), 10);
}

// -------------------------------------------------------------- kinds ----

const KINDS = new Map();

// fn({ ctx, rec, msg, edits, results, preview, options }) → {
//   combat?: object | null | undefined   (undefined = leave flags alone)
//   flags?: { [path]: value }            (extra message updates)
//   apply?: async () => void             (side effects, skipped in preview)
//   audit?: string[]  warn?: string  summary?: string  state?: object
// }
export function registerCardKind(kind, fn) {
  KINDS.set(kind, fn);
}

KINDS.set('falling', ({ ctx, msg }) => {
  const fall = msg.flags?.[SYS]?.fall;
  if (!fall || fall.resolved) return { warn: fall?.resolved ? 'Soak already rolled — the later card won\'t change.' : '' };
  return { flags: { 'flags.vtm-v20.fall.dmgTotal': ctx.total }, summary: `${ctx.total} damage` };
});

// ------------------------------------------------------------ capture ----

const pending = new Map();

function render(path, ctx) {
  const fn = foundry.applications?.handlebars?.renderTemplate ?? globalThis.renderTemplate;
  return fn(path, ctx);
}

// Drop-in for renderTemplate on roll cards. The card's root element gets a
// data-vtm-roll id; preCreateChatMessage finds it in the message content and
// attaches the record. (Matching on the whole HTML failed: Foundry tidies the
// markup when the message is created.)
export async function renderRollCard(path, ctx, meta = {}) {
  let html = await render(path, ctx);
  if (cardEntries(path, ctx, meta).length) {
    const id = foundry.utils.randomID();
    html = html.replace(/^(\s*<[a-zA-Z][\w-]*)/, `$1 data-vtm-roll="${id}"`);
    const rec = { template: path, ctx: foundry.utils.deepClone(ctx), meta };
    pending.set(id, rec);
    pendingByText.set(normalizeHtml(html), id);
    const timer = setTimeout(() => { pending.delete(id); pendingByText.delete(normalizeHtml(html)); }, 300000);
    timer?.unref?.(); // node tests only; browsers return a number
  }
  return html;
}

// Fallback match if a sanitizer ever drops the data attribute: compare the
// markup with whitespace, quotes, self-closing slashes and our attribute
// normalized away
const pendingByText = new Map();
export function normalizeHtml(html) {
  return String(html || '')
    .replace(/\sdata-vtm-roll="[^"]*"/g, '')
    .replace(/\s*\/>/g, '>')
    .replace(/["']/g, '')
    .replace(/\s+/g, '');
}

export function rollIdOf(content) {
  return /data-vtm-roll="([^"]+)"/.exec(String(content || ''))?.[1] ?? null;
}

export function registerRollRecordHooks() {
  Hooks.on('preCreateChatMessage', (msg, data) => {
    const content = data?.content ?? msg.content;
    const id = rollIdOf(content) ?? rollIdOf(msg.content) ?? pendingByText.get(normalizeHtml(content)) ?? null;
    const rec = id ? pending.get(id) : null;
    if (!rec) return;
    pending.delete(id);
    pendingByText.delete(normalizeHtml(content));
    msg.updateSource({ flags: { [SYS]: { rollCard: rec } } });
  });

  const addOptions = (_app, options) => {
    const msgOf = li => {
      const el = li?.[0] ?? li;
      const id = el?.dataset?.messageId ?? el?.closest?.('[data-message-id]')?.dataset?.messageId;
      return id ? game.messages.get(id) : null;
    };
    const has = li => {
      const m = msgOf(li);
      const rec = m?.flags?.[SYS]?.rollCard;
      return !!(game.user.isGM && rec && cardEntries(rec.template, rec.ctx, rec.meta).length);
    };
    // v14 entries use label / visible / onClick(event, target); v13 used
    // name / condition / callback(li). Give only the set this core expects,
    // so nothing fires twice through a compatibility shim.
    const v14 = (game.release?.generation ?? 13) >= 14;
    const entry = (label, icon, visible, run) => v14
      ? { label, icon, visible, onClick: (_event, target) => run(msgOf(target)) }
      : { name: label, icon, condition: visible, callback: li => run(msgOf(li)) };
    options.push(entry('Edit roll…', '<i class="fas fa-pen-to-square"></i>', li => has(li), openEditDialog));
    options.push(entry('Revert edit', '<i class="fas fa-rotate-left"></i>',
      li => has(li) && !!msgOf(li)?.flags?.[SYS]?.rollCard?.originalContent, revertEdit));
  };
  Hooks.on('getChatMessageContextOptions', addOptions); // v13+
  Hooks.on('getChatLogEntryContext', addOptions);       // v12
}

// ------------------------------------------------------------- compute ----

function compute(msg, edits, preview, options = {}) {
  const rec = msg.flags[SYS].rollCard;
  const { ctx, audit, results, entries } = applyEdits(rec, edits);
  const kind = cardKind(rec.template, rec.ctx, rec.meta);
  const fn = KINDS.get(kind);
  const out = fn ? (fn({ ctx, rec, msg, edits, results, preview, options }) || {}) : {};
  return { ctx, audit: [...audit, ...(out.audit || [])], results, entries, out, kind, rec };
}

async function commit(msg, edits, options) {
  const { ctx, audit, out, rec } = compute(msg, edits, false, options);
  const html = await render(rec.template, ctx);
  const first = !rec.originalContent;
  const orig = first ? msg.content : rec.originalContent;
  const origCombat = first ? (msg.flags?.[SYS]?.combat ?? null) : (rec.originalCombat ?? null);
  const after = out.warn ? ` (${out.after || 'after the next step'})` : '';
  const auditHtml = audit.length
    ? `<div class="vtm-st-edit" style="font-size:11px;opacity:.85;padding:3px 6px;border-top:1px dashed rgba(201,169,89,.4);"><i class="fas fa-pen"></i> Edited by ST: ${audit.join(', ')}${after}</div>`
    : '';

  const update = {
    content: audit.length ? html + auditHtml : orig,
    [`flags.${SYS}.rollCard.edits`]: edits,
    [`flags.${SYS}.rollCard.originalContent`]: orig,
    [`flags.${SYS}.rollCard.originalCombat`]: origCombat,
    ...(out.state ? { [`flags.${SYS}.rollCard.state`]: out.state } : {}),
    ...(out.flags || {}),
  };
  if (out.combat === null) update[`flags.${SYS}.-=combat`] = null;
  else if (out.combat) update[`flags.${SYS}.combat`] = out.combat;
  if (out.apply) await out.apply();
  await msg.update(update);
}

async function revertEdit(msg) {
  const rec = msg?.flags?.[SYS]?.rollCard;
  if (!rec?.originalContent) return;
  // Run the kind's follow-up with no edits so side effects (the health
  // difference) unwind, then restore the card exactly as rolled
  const kind = cardKind(rec.template, rec.ctx, rec.meta);
  let adjustHealth = true;
  if (kind === 'damage' && rec.meta?.targetActorId) {
    adjustHealth = await Dialog.confirm({
      title: 'Revert edit',
      content: '<p>Undo the health change this edit made too?</p>',
      defaultYes: true,
    });
  }
  const { out } = compute(msg, {}, false, { adjustHealth });
  if (out.apply) await out.apply();
  const resolved = !!msg.flags?.[SYS]?.combat?.resolved;
  const update = {
    content: rec.originalContent,
    [`flags.${SYS}.rollCard.-=edits`]: null,
    [`flags.${SYS}.rollCard.-=originalContent`]: null,
    [`flags.${SYS}.rollCard.-=originalCombat`]: null,
    ...(out.state ? { [`flags.${SYS}.rollCard.state`]: out.state } : {}),
    ...(out.flags || {}),
  };
  if (rec.originalCombat) update[`flags.${SYS}.combat`] = { ...rec.originalCombat, ...(resolved ? { resolved: true } : {}) };
  else if (!resolved && msg.flags?.[SYS]?.combat) update[`flags.${SYS}.-=combat`] = null;
  await msg.update(update);
}

// -------------------------------------------------------------- dialog ----

function diceHtml(dice) {
  return dice.map(d => `<span class="die ${d.status}" style="display:inline-block;min-width:18px;text-align:center;">${d.value}</span>`).join(' ');
}

function readEdits(root, entries, base) {
  const edits = { ...(base.target ? { target: base.target } : {}) };
  for (const entry of entries) {
    const q = s => root.querySelector(`[name="${entry.key}-${s}"]`);
    edits[entry.key] = {
      difficulty: parseInt(q('diff')?.value) || undefined,
      specialty: q('spec') ? q('spec').checked : undefined,
      adj: parseInt(q('adj')?.value) || 0,
    };
  }
  const tSet = root.querySelector('[name="target-set"]');
  const tClear = root.querySelector('[name="target-clear"]');
  if (tSet?.checked) edits.target = { mode: 'set', ...JSON.parse(tSet.dataset.target) };
  else if (tClear?.checked) edits.target = { mode: 'clear' };
  else if (tSet) delete edits.target; // offered and not ticked: back to the original target
  return edits;
}

export async function openEditDialog(msg) {
  if (!game.user.isGM || !msg) return;
  const rec = msg.flags?.[SYS]?.rollCard;
  if (!rec) return;
  const prior = rec.edits || {};
  const kind = cardKind(rec.template, rec.ctx, rec.meta);
  const entries = cardEntries(rec.template, rec.ctx, rec.meta);

  let html = '<form class="vtm-roll-dialog vtm-edit-roll" style="color:#ddd;">';
  for (const entry of entries) {
    const orig = originalOf(entry, rec.ctx);
    const e = prior[entry.key] || {};
    const diff = e.difficulty ?? orig.difficulty;
    const spec = e.specialty ?? orig.specialty;
    html += `<fieldset style="margin:4px 0;padding:4px 8px;"><legend>${entry.label || 'Roll'} — rolled at diff ${orig.difficulty}</legend>`;
    html += `<div class="form-group"><label>Difficulty</label><input type="number" name="${entry.key}-diff" value="${diff}" min="2" max="10" style="width:60px;" /></div>`;
    html += `<div class="form-group check"><label><input type="checkbox" name="${entry.key}-spec" ${spec ? 'checked' : ''} /> Specialty (10s count double)</label></div>`;
    html += `<div class="form-group"><label>Successes ±</label><input type="number" name="${entry.key}-adj" value="${e.adj || 0}" style="width:60px;" /></div>`;
    html += `<div class="edit-preview" data-entry="${entry.key}" style="margin:4px 0;"></div>`;
    html += '</fieldset>';
  }

  if (kind === 'attack' && (rec.meta?.combatSeed || msg.flags?.[SYS]?.combat)) {
    const tok = game.user.targets.first();
    const cur = prior.target?.mode === 'set' ? prior.target.name : (rec.ctx.targetName || null);
    if (tok?.actor) {
      const t = { actorId: tok.actor.id, tokenId: tok.id, name: tok.name, img: tok.actor.img };
      html += `<div class="form-group check"><label><input type="checkbox" name="target-set" data-target='${JSON.stringify(t).replace(/'/g, '&#39;')}' ${prior.target?.mode === 'set' && prior.target.tokenId === tok.id ? 'checked' : ''} /> Set target: <b>${tok.name}</b></label></div>`;
    } else {
      html += '<p style="font-size:11px;color:#aaa;">Target a token to add or change this attack\'s target.</p>';
    }
    if (cur) html += `<div class="form-group check"><label><input type="checkbox" name="target-clear" ${prior.target?.mode === 'clear' ? 'checked' : ''} /> Clear target (${cur})</label></div>`;
  }
  if (kind === 'damage' && rec.meta?.targetActorId) {
    html += '<div class="form-group check"><label><input type="checkbox" name="adjust-health" checked /> Adjust health by the difference</label></div>';
  }
  html += '<div class="edit-summary" style="margin:6px 0;font-weight:bold;"></div>';
  html += '<p class="edit-warn" style="margin:4px 0;color:var(--vtm-red,#c44);font-size:12px;"></p>';
  html += '<p style="margin:4px 0;font-size:11px;color:#999;">Recounts the same dice, nothing is rerolled. Effects the roll already caused (statuses, blood, Willpower, ammo, healing) stay as they are.</p>';
  html += '</form>';

  const refresh = root => {
    const edits = readEdits(root, entries, prior);
    const { results, out } = compute(msg, edits, true, { adjustHealth: true });
    for (const entry of entries) {
      const r = results[entry.key];
      const el = root.querySelector(`.edit-preview[data-entry="${entry.key}"]`);
      if (el && r) el.innerHTML = `${diceHtml(r.dice)} → <b>${r.total}</b>${entry.outcome ? ` (${r.outcome})` : ''}`;
    }
    root.querySelector('.edit-summary').textContent = out.summary || '';
    root.querySelector('.edit-warn').textContent = out.warn || '';
  };

  new Dialog({
    title: 'Edit roll',
    content: html,
    buttons: {
      apply: {
        icon: '<i class="fas fa-check"></i>', label: 'Apply',
        callback: async dlg => {
          const root = dlg[0] ?? dlg;
          const edits = readEdits(root, entries, prior);
          const adjustHealth = root.querySelector('[name="adjust-health"]')?.checked ?? true;
          await commit(msg, edits, { adjustHealth });
        },
      },
      cancel: { label: 'Cancel' },
    },
    default: 'apply',
    render: h => {
      const root = h[0] ?? h;
      root.querySelectorAll('input').forEach(i => i.addEventListener('input', () => refresh(root)));
      root.querySelectorAll('input[type="checkbox"]').forEach(i => i.addEventListener('change', () => refresh(root)));
      refresh(root);
    },
  }, { classes: ['vtm-v20', 'dialog'], width: 400 }).render(true);
}

// For tests only
export const _internals = { compute, commit, revertEdit };
