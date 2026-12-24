---
name: showcase-onchain
description: "Architect and implement Loot Showcase Phase 5 onchain smart contracts natively on Starknet (Pure Cairo 2, bit-packed felt252 storage, split RNG/bias Gacha, 3-recipe Forge, 2x4 Synergy, EVM secp256k1 + Poseidon Merkle alignment, and Day-50 Soulbound->Tradable Showcase NFT unlock)."
---

# Starknet-Native Pure Cairo 2 Smart Contracts Playbook

## Objective
Implement, test, benchmark, and deploy Loot Showcase's complete 50-day seasonal gameplay natively on **Starknet Sepolia** using **Pure Cairo 2 (`Scarb` + Starknet Foundry `snforge` / `sncast`)** without Dojo/Cartridge lock-in or an Ethereum L1 settlement bridge.

## Reference Specification
Read `.agents/skills/references/protocol-spec.md` before writing contracts or tests for:
* Unified modular Cairo contract layout, `StorePacking` bit layouts, 16-project / 325-badge deterministic encoding, split RNG vs. affiliation bias rolls, EVM `secp256k1` + Poseidon Merkle alignment, and Day-50 Showcase unlock rules.

## Implementation Standards
1. **Frontend Store Parity:**
   * Mirror `src/store/useShowcaseStore.ts`, `src/lib/inscriptionYield.ts`, `src/lib/forgeHeuristics.tsx`, and `src/lib/calendarData.ts` 1:1 (`16` projects `0..15`, `4` standard shapes `0..3` + Wildcard, tiers `1..5` -> `325` deterministic IDs).
2. **Starknet Gas Optimization:**
   * Keep core gameplay inside one unified contract to eliminate inter-contract `call_contract_syscall` overhead.
   * Pack player state (`1 felt252`), `2x4` Showcase matrix (`88 bits` -> `1 felt252`), and pack counts + pack-type nonces (`192 bits` -> `1 felt252`) via `starknet::StorePacking`.
   * Aggregate batch pack mints in memory (`Felt252Dict<u32>`) and use internal `u32` badge balances (widened to `u256` on ERC-1155 views).
3. **Security & Economic Invariants:**
   * Enforce Sybil protection (`claimed_evm_addresses`) during `align_evm_wallet` via native `secp256k1` + Poseidon Merkle proof.
   * Enforce strict Wildcard non-inscribability (`project < 16 && shape < 4`).
   * Enforce `block_timestamp < season_end_timestamp` on gameplay mutations and unlock Showcase transfers at `block_timestamp >= season_end_timestamp`.

## Done Criteria
* `scarb build` succeeds cleanly.
* `snforge test --detailed-resources` passes unit, fuzz, parity, RNG/bias invariance, EVM `secp256k1` alignment, Day-50 freeze/unlock, and gas benchmark tests.
