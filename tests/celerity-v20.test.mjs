// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { dexCelerityBonus, celerityLimit, v20Plan, applyV20Plan, regularSpent, sortEndOfTurn, fullAutoBonus } from '../module/celerity-v20.mjs';

test('Dex bonus: V20 keeps unused dots, DAV20 drops all under Speed Burst', () => {
  assert.equal(dexCelerityBonus({ mode: 'v20', cel: 2, used: 0 }), 2);
  assert.equal(dexCelerityBonus({ mode: 'v20', cel: 2, used: 1 }), 1);
  assert.equal(dexCelerityBonus({ mode: 'v20', cel: 2, used: 5 }), 0);
  assert.equal(dexCelerityBonus({ mode: 'dav20', cel: 3, speedBurst: false }), 3);
  assert.equal(dexCelerityBonus({ mode: 'dav20', cel: 3, speedBurst: true }), 0);
});

test('Celerity limit: rating, blood, and one regular action kept', () => {
  assert.equal(celerityLimit({ cel: 2, blood: 10, nonHealActions: 3 }), 2);
  assert.equal(celerityLimit({ cel: 3, blood: 1, nonHealActions: 4 }), 1);
  assert.equal(celerityLimit({ cel: 3, blood: 10, nonHealActions: 2 }), 1);
  assert.equal(celerityLimit({ cel: 3, blood: 10, nonHealActions: 1 }), 0);
});

test('Enzo: pistol plus 2 Celerity shots, full pool each', () => {
  // Dex 3 + Firearms 2 = 5 after both dots leave Dex
  const actions = [{ attackId: 'pistol', alloc: 1 }, { attackId: 'pistol', celerity: true, alloc: 1 }, { attackId: 'pistol', celerity: true, alloc: 1 }];
  const plan = v20Plan({ actions, poolFor: () => 5, wp: 0 });
  assert.equal(plan.regularBudget, 5);
  assert.equal(plan.celCount, 2);
  assert.deepEqual(plan.celAllocs, { 1: 5, 2: 5 });
  assert.equal(plan.totalPool, 15);
  applyV20Plan(actions, plan);
  assert.deepEqual(actions.map(a => a.alloc), [5, 5, 5]);
});

test('Regular actions still split the smallest regular pool; wounds hit every pool', () => {
  const pools = [6, 4, 7];
  const actions = [{ alloc: 2 }, { alloc: 2 }, { celerity: true, alloc: 1 }, { heal: 1 }];
  const plan = v20Plan({ actions, poolFor: a => a.heal ? undefined : pools[actions.indexOf(a)], wp: -1 });
  assert.equal(plan.basePool, 4);
  assert.equal(plan.regularBudget, 3);
  assert.deepEqual(plan.celAllocs, { 2: 6 });
  assert.equal(plan.totalPool, 9);
  applyV20Plan(actions, plan);
  assert.deepEqual(actions.map(a => a.alloc), [2, 2, 6, undefined]);
});

test('Regular spend ignores Celerity actions and Celerity aborts', () => {
  const actions = [{}, { celerity: true }, { defense: 'dodge', celerity: true }, { defense: 'dodge' }];
  const s = regularSpent({ actSpent: { 0: 3, 1: 5 }, defSpent: { 2: 4, 3: 2, abort: 1, abortCel: 6 }, actions });
  assert.equal(s, 3 + 2 + 1);
});

test('End-of-turn order: initiative, then rating', () => {
  const order = sortEndOfTurn([{ id: 'a', init: 12, rating: 6 }, { id: 'b', init: 15, rating: 5 }, { id: 'c', init: 12, rating: 8 }]);
  assert.deepEqual(order.map(e => e.id), ['b', 'c', 'a']);
});

test('Full auto bonus', () => {
  assert.equal(fullAutoBonus({ v20: true, rounds: 4 }), 10);
  assert.equal(fullAutoBonus({ v20: false, rounds: 20 }), 10);
  assert.equal(fullAutoBonus({ v20: false, rounds: 5 }), 3);
});
