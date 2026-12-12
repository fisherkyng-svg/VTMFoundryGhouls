# Ghouls fork of Foundry-VTM-V20

A fork of [The Final Artificer's Foundry-VTM-V20](https://github.com/The-Final-Artificer/Foundry-VTM-V20) (MIT), based on upstream **v1.1.5**. It adds three things:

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
| `tests/celerity-v20.test.mjs` | New: tests for the rules helpers |
| `module/discipline-effects.mjs` | Dexterity bonus by Celerity mode |
| `module/vampire-sheet.mjs` | Celerity bolt, V20 confirm, end-of-turn slots, realloc, full auto prompt |
| `module/combat.mjs` | V20 abort paths, full auto bonus, Celerity labels |
| `module/initiative.mjs` | Initiative correction, end-of-turn slot order, flag cleanup |
| `vtm-v20.mjs` | Setting registration |
| `system.json` | Fork manifest |

## Merging upstream

```bash
git remote add upstream https://github.com/The-Final-Artificer/Foundry-VTM-V20.git
git fetch upstream
git merge upstream/main
grep -rn "type === 'vampire'\|type !== 'vampire'\|=== 'mortal'" module vtm-v20.mjs
```

The `grep` lists any new hard-coded type checks the merge brought in. Each one needs to route through the helpers.
