---
name: showcase-economy-sim
description: "Build, run, and analyze Python or TypeScript Monte Carlo simulations of Loot Showcase's 50-day seasonal economy, player archetypes, pack EVs, Forge sinks, and secondary market velocity."
---

# Loot Showcase Monte Carlo Economy Simulation Playbook

## Objective
Implement and run a stochastic Monte Carlo simulator (`10,000+` simulated 50-day seasons per player archetype) that mirrors the exact rules in `src/store/useShowcaseStore.ts`, `src/lib/inscriptionYield.ts`, and the Google Sheets Control Dashboard.

## Reference Parameters
Before coding formulas or simulation loops, read `.agents/skills/showcase-economy-sim/references/control-dashboard.md` for:
* Exact pack costs, drop tables, EVs, and `5%` Wildcard mutation rules.
* Linear Forge costs, 3-to-1 merge recipes, and linear Inscription costs.
* Daily Faucet formulas, 7-day rolling streak, logarithmic Holder Multiplier curve, Daily Quest EV (`193.5 INK`), 40-day Seasonal Calendar milestones, and player archetype profiles.

## Simulation Architecture Requirements
1. **Language & Output:**
   * Prefer Python (`numpy` + `pandas` + `matplotlib` if charts are requested) or TypeScript (`tsx` script importing constants directly from `src/store/useShowcaseStore.ts`).
   * Parameterize all tunable levers in a top-level `CONFIG` dictionary so parameters can be swept without rewriting simulation logic.
2. **Daily Step Loop (`Day 1` to `Day 50`):**
   * **Streak & Check-In:** Apply archetype `streakConsistency` probability; increment 7-day rolling streak (`+10%/day` up to `+60%`) or reset to `1` on missed days.
   * **Seasonal Calendar (`Day 1..40`):** Track sequential check-in progress (`calendarProgress`), applying `+5%` additive claim boosts (Days `3, 9, 15, 21, 27`), free packs (Days `6, 18, 24, 33, 39`), and tier-specific Wildcard injections (Days `12, 30, 36`).
   * **Daily Faucet + Showcase Resonance:** Compute `Math.floor(baseDailyClaim * (1 + streakBonus + calendarBoost) * holderMultiplier) + claimableShowcaseYield`.
   * **Daily Quests:** Sample or apply archetype quest completion rate against the 5-slot daily board (`2 Easy + 2 Medium + 1 Hard`).
   * **Purchasing, Unsealing & Greedy Crafting:** Buy preferred packs whenever `inkBalance` covers pack cost + reserve Forge/Inscription INK; simulate exact 5-badge pulls (`5%` Wildcard roll) and execute valid 3-to-1 Forge merges (`Standard Project`, `Wildcard`, `Mixed-Project Shape`) toward T1/T2 Showcase targets, inscribing upgrades into the `2x4` matrix when net daily yield ROI is positive.
3. **Key Economic Metrics to Report (1st, 10th, 50th, 90th, 99th Percentiles):**
   * Total seasonal INK earned vs. INK burned (Packs, Forge, Inscription) and **Trapped Liquidity** (unspent INK at Day 50).
   * Self-funded **T1 Legendary** and **T2 Epic** badge counts by Day 50.
   * **Exclusive Market Velocity Check:** Verify that an **Aligned Whale** (`2.5x` holder multiplier, Degen pack buyer) organically caps at **3 to 4 self-funded T1 badges** over 50 days—leaving 4–5 Showcase slots dependent on P2P trading with Grinders.
   * **Casual Viability Check:** Verify whether a Casual player (`50%` consistency) reaches at least 1 self-funded T1 or strong T2/T3 synergy board by Day 45–50.

## Done Criteria
* Simulation runs `10,000` trials in under 10 seconds with deterministic random seed reproducibility.
* Outputs a clean summary table comparing **Dedicated Grinder**, **Aligned Whale**, and **Casual Player** across P10, P50, and P90 outcomes, flagging any inflation or liquidity bottlenecks.