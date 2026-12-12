// V20 core Celerity (p. 142) and full auto (p. 277), behind world settings.
//
// Celerity rules = 'v20':
//   - 1 blood per extra action, up to the Celerity rating; may exceed the
//     per-turn blood limit.
//   - Each extra action rolls a full pool and can't be split.
//   - Dots used for extra actions stop adding Dexterity dice for the turn
//     and stop adding to initiative (p. 271).
//   - Extra actions resolve at the end of the turn, in initiative order;
//     defensive ones are spent whenever an attack comes in.
// Celerity rules = 'dav20': the upstream Speed Burst budget, unchanged.
//
// The helpers below are pure (no Foundry globals) except the two setting
// readers, so they can be unit tested with plain node.

export const SYSTEM = 'vtm-v20';
export const CELERITY_SETTING = 'celerityRules';
export const FULL_AUTO_SETTING = 'fullAutoRules';
export const USED_FLAG = 'celerityUsed';

export function registerCombatRuleSettings() {
  game.settings.register(SYSTEM, CELERITY_SETTING, {
    name: 'Celerity rules',
    hint: 'V20: 1 blood per extra action, each with a full dice pool, resolved at the end of the turn; dots used for actions leave Dexterity and initiative (V20 p. 142, 271). Dark Ages V20: one blood for a Speed Burst dice budget with a turn cap.',
    scope: 'world',
    config: true,
    type: String,
    choices: { dav20: 'Dark Ages V20 (Speed Burst budget)', v20: 'V20 (full pool per extra action)' },
    default: 'dav20',
  });
  game.settings.register(SYSTEM, FULL_AUTO_SETTING, {
    name: 'Full auto rules',
    hint: 'V20: +10 dice, +2 difficulty, needs a full clip and empties it (V20 p. 277). Rounds fired: half the rounds fired as bonus dice.',
    scope: 'world',
    config: true,
    type: String,
    choices: { rounds: 'Rounds fired (half as dice)', v20: 'V20 (+10 dice, empties the clip)' },
    default: 'rounds',
  });
}

function readSetting(key, fallback) {
  try { return game.settings.get(SYSTEM, key) ?? fallback; } catch { return fallback; }
}

export function isV20Celerity() {
  return readSetting(CELERITY_SETTING, 'dav20') === 'v20';
}

export function isV20FullAuto() {
  return readSetting(FULL_AUTO_SETTING, 'rounds') === 'v20';
}

// Dexterity dice Celerity adds right now.
//   mode 'v20':   every dot not committed to an extra action
//   mode 'dav20': every dot unless Speed Burst is on
export function dexCelerityBonus({ mode, cel, used = 0, speedBurst = false }) {
  cel = Math.max(Number(cel) || 0, 0);
  if (mode === 'v20') return Math.max(cel - Math.max(Number(used) || 0, 0), 0);
  return speedBurst ? 0 : cel;
}

// How many extra actions the character may still mark as Celerity.
// At least one action must stay the regular action.
export function celerityLimit({ cel, blood, nonHealActions }) {
  return Math.max(Math.min(cel, blood, nonHealActions - 1), 0);
}

// Build the V20 plan for a declaration.
//   actions: declared action objects (a.celerity marks an extra action)
//   poolFor(a): the action's pool with Dex already reduced for used dots,
//               undefined for reflexive actions (heal)
//   wp: wound penalty (<= 0)
// Returns the regular split budget, each Celerity action's fixed dice, the
// total that goes in decl.totalPool and the count of extra actions.
export function v20Plan({ actions, poolFor, wp = 0 }) {
  let lowest = Infinity;
  let regularCount = 0;
  const celAllocs = {};
  let celTotal = 0;
  actions.forEach((a, i) => {
    const p = poolFor(a);
    if (p === undefined) return;
    if (a.celerity) {
      const dice = Math.max(p + wp, 1);
      celAllocs[i] = dice;
      celTotal += dice;
    } else {
      regularCount++;
      if (p < lowest) lowest = p;
    }
  });
  if (!isFinite(lowest)) lowest = 0;
  const regularBudget = Math.max(lowest + wp, 1);
  return {
    basePool: lowest,
    regularBudget,
    regularCount,
    celAllocs,
    celCount: Object.keys(celAllocs).length,
    totalPool: regularBudget + celTotal,
  };
}

// Apply a plan to the action list: Celerity actions get their full pool,
// a lone regular action gets the whole regular budget.
export function applyV20Plan(actions, plan) {
  const regular = [];
  actions.forEach((a, i) => {
    if (a.heal) return;
    if (a.celerity) a.alloc = plan.celAllocs[i] ?? a.alloc;
    else regular.push(a);
  });
  if (regular.length === 1) regular[0].alloc = plan.regularBudget;
  return actions;
}

// Dice spent from the regular budget only: Celerity actions and Celerity
// aborts don't count against it.
export function regularSpent({ actSpent = {}, defSpent = {}, actions = [] }) {
  let sum = 0;
  for (const [k, v] of Object.entries(actSpent)) {
    if (!actions[Number(k)]?.celerity) sum += Number(v) || 0;
  }
  for (const [k, v] of Object.entries(defSpent)) {
    if (k === 'abortCel') continue;
    if (k !== 'abort' && actions[Number(k)]?.celerity) continue;
    sum += Number(v) || 0;
  }
  return sum;
}

// End-of-turn slots: highest initiative first, ties to the higher rating.
export function sortEndOfTurn(list) {
  return list.slice().sort((a, b) => (b.init - a.init) || ((b.rating || 0) - (a.rating || 0)));
}

// Full auto accuracy bonus.
export function fullAutoBonus({ v20, rounds }) {
  return v20 ? 10 : Math.round(Math.max(rounds || 2, 2) / 2);
}
