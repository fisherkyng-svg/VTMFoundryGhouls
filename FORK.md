# Ghouls fork of Foundry-VTM-V20

A fork of [The Final Artificer's Foundry-VTM-V20](https://github.com/The-Final-Artificer/Foundry-VTM-V20) (MIT), based on upstream **v1.1.5**. It adds five things:

## 1. Ghoul / Revenant actor type

Create Actor → **Ghoul / Revenant**.

- **Sheet:** uses the vampire layout. That gives it the Advantages tab, Disciplines, Virtues, the Path selector, a blood pool, Heal with blood, and blood buffs.
- **Header:** has **Variety** (Ghoul / Revenant), **Family** (revenants only), **Domitor / Regnant**, and **Blood Pool Max** fields.
- **Limits:** 1 blood per turn, traits max 5. There's no generation, clan, Bite, Torpor box, frenzy, Rötschreck, or sunlight.
- **Damage works as for a mortal:**
  - Firearms stay lethal.
  - Bashing is not halved.
  - Daze threshold is Stamina.
  - There's no Kindred aggravated or sunlight prompt.
  - **Fortitude** is the exception. A ghoul with Fortitude soaks lethal damage with Fortitude dice only, plus armor, and aggravated damage with Fortitude dice only. Without Fortitude, it can't soak lethal or aggravated at all, same as a mortal.
  - Fortitude also soaks fire.
- **Revenants** show a reminder to regain 1 blood point each night. There's no automation for this.
- **Character creation:** the chargen wizard stays vampire-only. Build ghouls by hand.

All type checks route through `module/actor-kind.mjs`: `isKindred`, `hasVitae`, `isMortalBody`, `cannotSoakLethal`, `staminaSoaks`.

**Mortals cannot soak aggravated damage.** Upstream lets mortals soak aggravated damage with Stamina plus armor. This fork follows V20 instead: no soak roll at all, the same as for lethal.

## 2. Path virtues start one dot lower

There's a world setting, **"Path virtues start one dot lower"**, on by default.

- **Chargen:** Conviction and Instinct start at 0 instead of 1, and the 7-dot pool counts from there. Switching a label back to Conscience or Self-Control returns the free dot.
- **Sheet:** changing the Path dropdown does two things:
  - Lowers a virtue by 1 (minimum 0) when its label goes from Conscience to Conviction or from Self-Control to Instinct.
  - Raises it back by 1 when you return to Humanity.

  The virtue labels stay in sync with the chosen Path. Moving from one Path to another changes nothing if the labels stay the same.

## 3. V20 Celerity and full auto (world settings)

Two world settings. Both default to the upstream behaviour.

**Celerity rules: V20** follows V20 p. 142 and p. 271:

- In the Declaration panel, a character with Celerity gets a **bolt** button on each declared action. A bolted action is a Celerity extra action.
- You can bolt up to your Celerity rating, limited by your blood. At least one action must stay regular.
- Each Celerity action rolls a **full pool**. It has no slider and can't be split. The regular actions split their smallest pool as usual.
- Each dot used stops adding a Dexterity die for the turn. This comes from the actor flag `vtm-v20.celerityUsed`, which `effectiveTraitValue` reads. Each dot used also stops adding to initiative: initiative drops when declarations end, and the tracker re-sorts before Resolution.
- Confirming takes **1 blood per Celerity action**, even past the per-turn blood limit.
- In Resolution, Celerity actions wait until after **End Turn**. Once every regular action is done (including delayed and yielded characters), they resolve highest initiative first. Each slot can be **Resolved** or **Skipped**.
- A Celerity Dodge, Block or Parry is used from the Defend prompt whenever an attack comes in, with a full pool.
- Aborting works on either the regular actions (which are re-split) or one Celerity action (which becomes a full-pool defense). The Willpower roll or spend is the same.
- If the wound penalty changes mid-round, every Celerity pool is recomputed and only the regular split is offered for reallocation.
- Speed Burst is hidden in this mode. Movement Burst stays.

**Full auto rules: V20** follows V20 p. 277: +10 dice at +2 difficulty. It needs a full clip and fires every round in it.

Logic lives in `module/celerity-v20.mjs`. Its pure helpers have tests: `node --test tests/celerity-v20.test.mjs`.

## 4. Storyteller "Edit roll" on chat cards

- Right-click a roll card in chat as GM and you get **Edit roll…** and **Revert edit**, next to Foundry's own options. Players see no change.
- **Edit roll** recounts the **same dice**; nothing is rerolled. For each roll on the card you can set the difficulty, toggle the specialty, and add or remove successes. On attack cards you can also set the target to your currently targeted token, or clear it. A live preview shows the result before you apply it.
- **Recording:** roll cards render through `renderRollCard()` in `module/roll-record.mjs` instead of `renderTemplate`. The template, its render context (which already holds the dice faces) and some extra meta go onto the message as `flags.vtm-v20.rollCard`, matched to the message in `preCreateChatMessage` through a `data-vtm-roll` id on the card root (whole-HTML matching failed because Foundry tidies chat markup). Cards rolled before this update have no record, so they get no menu item.
- **Re-render:** the card is drawn again from its own template, with an audit line under it that everyone sees ("Edited by ST: diff 6 → 7, target → Vera"). Edits are always measured from the original roll, which is kept so Revert restores the card exactly.
- **What each kind of card does after an edit** is registered in combat.mjs with `registerCardKind`:
  - **Attack:** the Defend button and the `combat` flags follow the new successes and target.
  - **Defense:** the Roll Damage button and net successes follow the new total.
  - **Damage:** net damage is recalculated, and the health track is adjusted by the difference (on by default). The card remembers how much damage it has actually applied in `rollCard.state.netDamage`.
  - **Resisted:** the winner is decided again.
  - **Falling:** `fall.dmgTotal` is updated until the soak has been rolled.
- **Editing after the next step has run** (`combat.resolved`) changes only that card. The dialog warns first, and the audit line says "(after defense)" or "(after damage)".
- **Not undone by an edit:** statuses, blood, Willpower, ammo and healing the original roll already caused. The dialog says so.
- `tallyDice` is a single counting function for every card. Tests check it against the system's existing counts on 2,000 random rolls. The existing roll code still does its own counting; `tallyDice` is used only for recounts.
- Tests: `node --test tests/*.test.mjs`. `roll-record-combat.test.mjs` runs the attack, defense and damage flows with Foundry stubbed out.

## 5. Nightfall and the hand-edit report

**Calendar Nightfall** (V20 pp. 267–268)
- The GM's client watches the world clock (`updateWorldTime`). Calendaria advances through `game.time.advance`, so its clock, chat `/advance` and time skips all count.
- Each **sunset** the clock passes is one night. Sunset comes from `CALENDARIA.api.getActiveCalendar().sunset(time, zone)` for that date. Without Calendaria it uses the **Fallback waking hour** (default 18).
- Each night: vampires lose 1 blood, and everyone included gains 1 Willpower (capped at the rating). That means player characters, plus Companions while that setting is on (the default).
- A jump of 7 or more nights opens the window for the ST to check instead of applying. Moving the clock backwards does nothing.

**The Nightfall window**
- Open it with the moon tool in the Token controls (GM only) or `game.vtm.openNightfall()`.
- Modes: Night passes (× nights), End of Chapter, End of Story (full Willpower).
- Each row has Blood ±, Willpower ±, Full and XP, with an ALL row that copies to every ticked row. Player characters and Companions are ticked.
- XP goes through vtm-v20-xp `api.award`, grouped by amount, with the reason.
- One summary card is posted.

**Hand-edit report**
- The sheet's Blood + and −, Willpower squares and Health boxes pass a `vtmHand` option with their update.
- The active GM whispers all GMs when a non-GM makes one.

**Nightfall card** names the sunset it crossed (e.g. "sunset 20 January 1998, 5:41 PM"), so it's clear why a move triggered it.

**Nightmares flaw** (V20 p. 484)
- Anyone included in a night (calendar or Night passes) who has a merit or flaw item named **Nightmares** wakes and rolls.
- Each Nightfall first clears last night's **Nightmares (−1 die)** status (`vtm-nightmares`).
- The roll is **permanent Willpower** at difficulty 7 (V20 p. 266: Willpower rolls use the rating).
  - **Prompt** (default): a chat card with a Roll button for the owner or the GM.
  - **Automatic:** Nightfall rolls it.
- A failure or botch sets the status. A botch adds the "still locked in a nightmare" note. Jumping several nights rolls once.
- The roll card is a normal roll card, so Edit roll works on it, and the status follows the edited result (card kind `nightmares`).
- The status takes 1 die from every action pool. It does this through `system.conditionPenalty`, which is folded into `woundPenalty` after Frenzy and Willpower zero the wounds. Initiative subtracts it back out.

**Settings:** Calendar Nightfall, Calendar Nightfall includes Companions, Fallback waking hour, Nightmares roll (Prompt / Automatic), Report hand edits to the GM.

**Code:** `module/nightfall.mjs`. Tests: `tests/nightfall*.test.mjs`.

## Changed files

| File | Change |
|---|---|
| `module/actor-kind.mjs` | New: actor-kind helpers |
| `module/ghoul-data.mjs` | New: ghoul data model |
| `module/path-virtues.mjs` | New: Path virtue setting and hook |
| `module/vampire-sheet.mjs` | Ghoul routing |
| `module/combat.mjs` | Ghoul routing |
| `vtm-v20.mjs` | Ghoul registration |
| `template.json` | Ghoul registration |
| `lang/en.json` | Ghoul registration |
| `templates/vampire-sheet.hbs` | Ghoul header and status blocks |
| `module/chargen.mjs` | Path virtue base |
| `module/celerity-v20.mjs` | New: V20 Celerity / full auto settings and rules |
| `tests/celerity-v20.test.mjs` | New: tests for the Celerity rules helpers |
| `module/discipline-effects.mjs` | Dexterity bonus by Celerity mode |
| `module/vampire-sheet.mjs` | Celerity bolt, V20 confirm, end-of-turn slots, realloc, full auto prompt; roll cards through renderRollCard with damage meta; hand-edit tags on Blood/WP/Health clicks |
| `module/combat.mjs` | V20 abort paths, full auto bonus, Celerity labels; Edit roll card kinds, attack seed, damage meta |
| `module/initiative.mjs` | Initiative correction, end-of-turn slot order, flag cleanup; condition penalties left out of initiative |
| `vtm-v20.mjs` | Setting, Edit roll and Nightfall registration; `game.vtm.openNightfall` |
| `module/roll-record.mjs` | New: roll records, Edit roll / Revert, tallyDice |
| `tests/roll-record*.test.mjs` | New: tally equivalence, recounts, combat card flows |
| `module/dice.mjs` | Roll cards through renderRollCard |
| `module/nightfall.mjs` | New: calendar Nightfall, Nightfall window, hand-edit report |
| `tests/nightfall*.test.mjs`, `tests/nightmares.test.mjs` | Sunset counting, presets, calendar flow, XP grouping, hand-edit whispers, Nightmares prompt/auto/botch |
| `module/status-effects.mjs`, `module/vampire-data.mjs`, `module/mortal-data.mjs` | Nightmares status and its -1 die (`conditionPenalty`) |
| `system.json` | Fork manifest |

## Merging upstream

```bash
git remote add upstream https://github.com/The-Final-Artificer/Foundry-VTM-V20.git
git fetch upstream
git merge upstream/main
grep -rn "type === 'vampire'\|type !== 'vampire'\|=== 'mortal'" module vtm-v20.mjs
```

The `grep` lists any new hard-coded type checks the merge brought in. Each one needs to route through the helpers.
