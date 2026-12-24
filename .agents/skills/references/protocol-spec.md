# Loot Showcase Protocol & Onchain Architecture Specification (Starknet Native)

## 1. Deployment Topology (100% Starknet-Native Pure Cairo 2)
* **Unified Starknet Execution & Finality:** Hosts all 50-day seasonal gameplay and permanent Showcase settlement natively on Starknet (no Dojo/Cartridge lock-in and no Ethereum L1 bridge).
* **Onboarding & Gas Model:** EVM wallets (`personal_sign`) deterministically spin up a Starknet session account (avoiding per-click wallet popups during gameplay). Players fund their derived Starknet account with STRK for gas, mirroring mainnet execution costs.
* **Day-50 ("The Great Burning") Settlement:** At `block_timestamp >= season_end_timestamp`, seasonal gameplay mutations freeze automatically onchain and the soulbound **Showcase NFT** transitions directly into a permanently frozen, tradable ERC-721 on Starknet.

## 2. Core Contract Architecture (`contracts/src/loot_showcase.cairo`)
Rather than splitting gameplay across 6–7 separate contracts (avoiding expensive `call_contract_syscall` hops), all gameplay modules compile into **one unified Pure Cairo 2 contract** with bit-packed `felt252` storage slots:

1. **Bit-Packed Storage (`types.cairo`):**
   * `PlayerState` (**1 `felt252`**): `ink_balance` (`u64`), `last_claim_day` (`u8`), `current_streak` (`u8`), `holder_mult_bps` (`u16`, `10000..25000`), `calendar_boost_pct` (`u8`, `0..25`), `calendar_claimed_mask` (`u64`, 40-bit bitmask), `shiny` (`bool`), `aligned` (`bool`), `showcase_minted` (`bool`).
   * `ShowcaseGrid` (**1 `felt252`**): `8` slots × `11` bits (`tier: 3`, `project_id: 5`, `shape: 3`) = `88 bits`.
   * `PackStash` (**1 `felt252`**): `3` `u32` unopened pack balances (`explorer`, `adventurer`, `degen`) + `3` isolated `u32` pack-type RNG nonces = `192 bits`.
   * `BadgeBalances`: Internal `u32` ledger over `325` deterministic badge IDs (`0..319` standard `[tier 1..5 × 16 projects × 4 shapes]` + `320..324` tier-matched Wildcards), widened to `u256` on ERC-1155 views/transfers.

2. **EVM Wallet Alignment & Holder Benefits (`alignment.cairo`):**
   * One-time `align_evm_wallet(...)` verifies an Ethereum EIP-191 `personal_sign` signature natively in Cairo via `starknet::secp256k1` (`recover_public_key` + keccak) alongside a sorted-pair **Poseidon Merkle proof** against `eligibility_merkle_root`.
   * Enforces `claimed_evm_addresses[evm_address] = true` (Sybil-safe) and grants `holder_mult_bps` (`1.0x–2.5x`) + optional starter INK/packs once per indexed EVM wallet.

3. **Faucet, 40-Day Calendar & `2×4` Showcase Matrix (`synergy.cairo`):**
   * **Daily Faucet:** `150 INK` base scaled by `1.0x + streakBonus (10%..60% rolling 7-day) + calendarBoost + holderBonus` plus live `2×4` Showcase daily yield.
   * **40-Day Calendar:** Mirrors `src/lib/calendarData.ts` (`+5%` boosts on Days `3,9,15,21,27`, packs on Days `6,18,24,33,39`, Wildcards on Days `12,30,36`, `shiny` trait on Day `40`, and `+150 INK` on all remaining days).
   * **`2×4` Orthogonal Resonance:** Fixed-point (`× 4`) integer yield calculation across all 10 orthogonal edges (`+25%` Project, `+25%` Shape, `+50%` Dual), floored cleanly (`floor(sum)`). Rejects Wildcards in slots; burns badge + deducts `10 * (6 - tier)` INK on inscription. All workbenches start unlocked for Sepolia QA testing.

4. **Gacha Pack Opening — Split RNG Skeleton vs. Affiliation Fill (`gacha.cairo`):**
   * **Pack Costs & Odds:** Explorer (`150 INK`: `80/20`, optional Shape bias), Adventurer (`400 INK`: `65/30/5`, unbiased), Degen (`850 INK`: `45/45/9/1`, optional Project bias) + independent `5%` Wildcard mutation per roll.
   * **Anti-Bias-Shopping Split:** Each pack in `open_packs_batch(pack_type, count, bias)` expands a pack-type-isolated Poseidon seed into `5` bias-independent skeletons (`tier`, `is_wildcard`, `bias_hit_bool`, `fallback_project`, `fallback_shape`), then fills any `bias_hit` slot afterward. Changing bias never alters rolled tiers or Wildcard counts.
   * **In-Memory Aggregation:** Accumulates `5 × count` drops in a `Felt252Dict<u32>` before writing storage once per unique badge ID (`MAX_BATCH_SIZE = 20`).

5. **The Forge (`forge.cairo`):**
   * Validates the 3 recipes (`Standard Project`, `Wildcard`, `Mixed-Project Shape`) at matching `source_tier` (`2..5`), deducts `110 * (5 - source_tier)` INK, resolves shape/project inheritance deterministically via Poseidon, and supports `forge_batch`.
