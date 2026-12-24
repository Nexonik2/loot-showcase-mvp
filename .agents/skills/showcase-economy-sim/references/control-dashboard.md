# Economy Control Dashboard & Simulation Parameters

## 1. Gacha Pack Configurations (5 Badges per Pack)
* **Global Rules:**
  * Every pack unseals **5 badges**.
  * Every badge roll has an independent **5%** chance to mutate into a tier-matched **Wildcard** (`projectId: 'wildcard'`, `shape: 'wildcard'`).
  * **Tier 1 (Legendary)** never drops from packs (`0%` across all packs) and is strictly Forge-crafted.
* **Pack Table:**
| Pack Type | Cost (INK) | T5 | T4 | T3 | T2 | T1 | True EV (INK) | EV / Cost | Affiliation Bias |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **Explorer** | `150` | `80%` | `20%` | `0%` | `0%` | `0%` | `180.0` | `1.20` | Optional Shape (`50%` target, `16.7%` others) |
| **Adventurer** | `400` | `65%` | `30%` | `5%` | `0%` | `0%` | `402.5` | `1.01` | Unbiased (`25%` shape, `12.5%` project) |
| **Degen** | `850` | `45%` | `45%` | `9%` | `1%` | `0%` | `738.0` | `0.87` | Optional Project (`50%` target, `7.14%` others) |

## 2. Forge & Inscription Sinks
* **Linear Forge Cost Formula:** `getForgeCost(sourceTier) = 100 * 1.1 * (5 - sourceTier)`
  * `T5 -> T4`: `0 INK` | `T4 -> T3`: `110 INK` | `T3 -> T2`: `220 INK` | `T2 -> T1`: `330 INK`
* **3-to-1 Merge Recipes (Same Source Tier):**
  1. **Standard Project Merge:** `3` badges of same Project + Tier -> `1` higher-tier badge of that Project (`33.3%` shape inheritance per input).
  2. **Wildcard Merge:** `2` badges of same Project + Tier + `1` same-tier Wildcard -> `1` higher-tier badge of that Project (`50%` shape inheritance per standard input).
  3. **Mixed-Project Shape Merge:** `3` badges of same Shape + Tier split `2 + 1` across two Projects -> `1` higher-tier badge of that Shape (`66.7%` majority project / `33.3%` minority project).
* **Linear Inscription Cost Formula:** `10 * (6 - tier)` (`T5=10`, `T4=20`, `T3=30`, `T2=40`, `T1=50 INK`). Wildcards cannot be inscribed.
* **2x4 Showcase Matrix Orthogonal Resonance:**
  * Base Daily Yields: `T5 = 2`, `T4 = 5`, `T3 = 10`, `T2 = 20`, `T1 = 35 INK/day`.
  * Orthogonal Adjacency (10 edges across `2x4` grid; no diagonals): `+25%` per neighbor sharing Project, `+25%` per neighbor sharing Shape (`+50%` Dual match).

## 3. Faucets, Multipliers, Quests & 40-Day Calendar
* **Daily Faucet Claim:**
  * `baseDailyClaim = 150 INK`
  * Rolling 7-day streak: `nextStreak = currentStreak >= 7 ? 1 : currentStreak + 1`; `streakBonus = Math.min(0.60, nextStreak * 0.10)`.
  * Logarithmic Holder Multiplier curve by wallet percentile $x \in [0.01, 1.0]$:
    $$M(x) = \max\big(1.0, \min(2.5, 1.0 - 0.3257 \cdot \ln(x))\big)$$
  * Total daily faucet claim: `Math.floor(150 * (1 + streakBonus + calendarAdditiveBoost) * holderMultiplier) + claimableShowcaseYield`.
* **Daily Quests (5-Slot Board: 2 Easy + 2 Medium + 1 Hard):**
  * Easy Pool (`20 INK` each): Calendar Check-in (`20`), Pack Opener I (`20`), Apprentice Smith (`20`) -> Slot EV = `20.0 INK`.
  * Medium Pool (`30–45 INK`): Pack Opener II (`30`), Journeyman Smith (`35`), The Adventurer (`40`), Project Loyalty (`40`), Rare Find (`45`) -> Slot EV = `38.0 INK`.
  * Hard Pool (`60–100 INK`): Pack Opener III (`60`), Master Smith (`70`), The Degen (`80`), Epic Discovery (`100`) -> Slot EV = `77.5 INK`.
  * **100% Daily Board EV:** `(2 * 20.0) + (2 * 38.0) + (1 * 77.5) = 193.5 INK/day`.
* **40-Day Seasonal Calendar Milestones (10-day grace buffer within 50-day season):**
  * **Additive Claim Boosts (`+5%` each, max `+25%`):** Days `3, 9, 15, 21, 27`.
  * **Free Packs:** Day `6` (`1x Adventurer`), Day `18` (`2x Explorer`), Day `24` (`1x Adventurer`), Day `33` (`1x Degen`), Day `39` (`2x Explorer`).
  * **Wildcard Badges:** Day `12` (`1x T4`), Day `30` (`1x T3`), Day `36` (`1x T2`).
  * **Trophy Cosmetic:** Day `40` (`shiny: true` Showcase trait).
  * **All Other Check-in Days:** `150 INK` resource reward.

## 4. Player Archetypes & Google Sheets Coordinates
| Archetype | Preferred Pack | Score Percentile | Holder Mult | Streak Consistency | Max Quest Tier | Quest Consistency | Daily Quest EV |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Dedicated Grinder** | Explorer (`150`) | `80%` | `1.073x` | `100%` | Hard | `100%` | `193.5 INK` |
| **Aligned Whale** | Degen (`850`) | `1%` | `2.500x` | `100%` | Medium | `100%` | `116.0 INK` |
| **Casual Player** | Adventurer (`400`) | `100%` | `1.000x` | `50%` | Easy | `50%` | `20.0 INK` |

* **Google Sheets Locator:**
  * `Control Dashboard`: `B20` Base Daily Claim, `B21` Daily Task Bonus, `B22` Streak Step, `D3:F3` Pack Costs, `D4:F8` Pack Odds, `D10:F11` Pack EV & EV/Cost, `F2:G10` Baseline & Linear Forge Costs.
  * `Daily Quests`: `B2:D13` Quest Pool, `G2:G5` Easy/Medium/Hard/Total Board EVs.
  * `Player Profiles`: `B1:D8` Grinder/Whale/Casual parameters.
  * `Seasonal Calendar`: `A2:G41` Day 1–40 milestone schedule.
  * `50-Day Simulation`: `Rows 1–50` Daily Ledger, `Rows 53–55` Max Packs Affordable, `Row 56` Trapped Liquidity (`MOD`), `Row 57` True Player EV, `Rows 58–62` Expected T5–T1 Breakdown.