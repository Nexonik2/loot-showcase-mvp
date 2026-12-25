# Loot Showcase — Project Constitution

## 1. Project Identity & Core Loop
**Loot Showcase** is a 50-day onchain gachified collecting season celebrating Loot's 5th anniversary:
1. **Wallet Alignment & Daily Faucet:** Wallet history determines an initial Score Percentile and logarithmic Holder Multiplier (`1.0x` to `2.5x`) applied to daily soulbound **INK** claims, paired with a 7-day rolling check-in streak (`+10%/day` up to `+60%`) and additive Seasonal Calendar boosts.
2. **Gacha Shrine:** Players spend INK to buy and unseal 5-badge packs (**Explorer** `150 INK`, **Adventurer** `400 INK`, **Degen** `850 INK`). Each badge roll has an independent `5%` chance to mutate into a tier-matched **Wildcard**. Tier 1 (Legendary) badges never drop from packs.
3. **The Forge:** Players burn 3 same-tier badges + linear INK to craft 1 badge of the next higher tier (`T5 -> T4 -> T3 -> T2 -> T1`) across 3 valid recipes (Standard Project Merge, Wildcard Merge, Mixed-Project Shape Merge).
4. **2x4 Showcase Matrix:** Players spend linear INK to permanently inscribe up to 8 non-Wildcard badges into an orthogonal `2x4` planar grid (10 shared edges), generating daily passive INK yields boosted by orthogonal Project (`+25%`), Shape (`+25%`), and Dual (`+50%`) neighbor synergies.
5. **The Great Burning (Day 50):** At season end, seasonal gameplay freezes natively on Starknet (100% Starknet-native finality — no Ethereum L1 settlement bridge), unlocking each player's Soulbound Showcase ERC-721 NFT to become permanently tradable on Starknet.

---

## 2. Exact Tech Stack & Compiler Rules
* **Framework:** React 19 + Vite + TypeScript.
* **Strict Type Imports:** `tsconfig.app.json` enforces `"verbatimModuleSyntax": true`. Always import types/interfaces with the explicit `type` keyword (e.g., `import { type Badge, useShowcaseStore } from '@/store/useShowcaseStore'`).
* **Styling:** Tailwind CSS v4 (`@import "tailwindcss";` in `src/index.css` via `@tailwindcss/vite`; no `tailwind.config.ts`) + shadcn/ui (Radix UI base, Nova preset, Lucide icons).
* **Animations & Audio:** Framer Motion (`motion`), HTML5 2D Canvas for particle bursts, and native Web Audio API (`src/lib/forgeAudio.ts`) for zero-asset procedural sound synthesis.
* **State & Persistence:** Zustand stores with `localStorage` persistence (`loot-showcase-gameplay-state`, `archiver-quest-board`, `loot-showcase-chain-state`, and `loot-showcase-sandbox-backup`).
* **Onchain Stack (`feat/starknet-sepolia`):** Pure Cairo 2 (`scarb 2.22.0`, `snforge`/`sncast 0.65.0`, no Dojo/Cartridge lock-in) + `starknet@^11.14.2` frontend adapter (note v11 uses option-object constructors: `new Account({ ... })`, `new Contract({ ... })`).

---

## 3. Canonical Constants & Formulas
* **Project Roster (`LOOT_PROJECTS`, 16 canonical derivatives):**
  `['realms', 'treasure', 'dope wars', 'adventure gold', 'bibliotheca', 'genesis project', 'the crypt', 'loot dungeon', 'banners', 'loot survivor', 'loot characters', 'explorers', 'm3taloot', 'ability score', 'loot alliance', 'lootwatcher']`
* **Shape Roster (`STANDARD_SHAPES`, 4 standard + Wildcard):**
  `['circle', 'square', 'triangle', 'hexagon']` + `'wildcard'` (320 standard combinations + 5 tier-matched Wildcards = **325 unique badges**).
* **Linear Forge Cost:** `getForgeCost(sourceTier) = 100 * 1.1 * (5 - sourceTier)`
  (`T5->T4`: `0 INK`, `T4->T3`: `110 INK`, `T3->T2`: `220 INK`, `T2->T1`: `330 INK`).
* **Linear Inscription Cost:** `INSCRIBE_SETTINGS.calculateCost(tier) = Math.max(0, 10 * (6 - tier))`
  (`T5`: `10 INK`, `T4`: `20 INK`, `T3`: `30 INK`, `T2`: `40 INK`, `T1`: `50 INK`).
* **Base Daily Slot Yields (`BASE_TIER_YIELDS`):**
  `{ 1: 35, 2: 20, 3: 10, 4: 5, 5: 2 }` INK/day.

---

## 4. Key Directory Map
* `src/index.css` — Tier 1 Tailwind v4 `@theme` primitive color tokens (`--color-tier-1..5`, `--color-pack-*`).
* `src/lib/theme.ts` — Tier 2 semantic theme registry (`PACK_THEMES`, `PACK_VISUAL_THEMES`, `TIER_THEMES`, `SHAPE_THEMES`, `getTierTheme`, `getPackTheme`).
* `src/lib/badgeVectors.ts` — Optically balanced `100x100` SVG badge silhouettes (`SHAPE_VECTORS`), `getBadgeLabelLayout`, `getTierSvgPalette`, and `PROJECT_ICON_VECTORS` hook.
* `src/lib/inscriptionYield.ts` — `2x4` orthogonal adjacency graph, base yields, and slot/edge synergy math.
* `src/lib/forgeHeuristics.ts` — 3-recipe validation, batch `k_max` calculation, and 4-pass contextual Autofill.
* `src/lib/forgeAudio.ts` — Singleton `forgeAudio` Web Audio synthesizer (`playStrike1..3`, `playQuenchSteam`, `playPackTopRip`, `playPackStrain`, `playPackBreach`, `playCardFlip`).
* `src/store/useShowcaseStore.ts` — Primary gameplay state store (exported as `useShowcaseStore`).
* `src/store/useQuestStore.ts` — Daily/weekly bounties and prioritized HUD toast deferral queue.
* `src/store/useFeedStore.ts` — In-memory live public ticker feed.
* `src/components/BadgeCard.tsx` — Universal badge renderer across Inventory, Forge, Gacha, and Showcase.
* `contracts/` — Pure Cairo 2 `LootShowcase` contract (`types.cairo`, `synergy.cairo`, `gacha.cairo`, `forge.cairo`, `alignment.cairo`, `vrf.cairo`, `loot_showcase.cairo`, 94 `snforge` tests across `test_loot_showcase.cairo` and `test_adversarial.cairo`).
* `server/` & `api/` — Stateless Stark-curve Chaum–Pedersen ECVRF reveal signer (`server/vrfSigner.mjs`, `server/vrfSigner.d.mts`, `api/vrf-reveal.mjs`, dev-only Vite `/api/vrf-reveal` middleware).
* `src/lib/starknet/` — Starknet Sepolia config (`config.ts`, `deployment.json`, `abi.json`), badge codec (`badgeCodec.ts`), ECVRF client/verifier (`vrf.ts`), EVM `personal_sign` deterministic session wallet (`evmSessionWallet.ts`), Starknet wallet linking (`starknetWallet.ts`), coalescing multicall queue (`txQueue.ts`), and `onchainAdapter.ts`.
* `src/components/starknet/StarknetTxToast.tsx` — Non-blocking Sepolia transaction status toast (auto-dismisses confirmed in `3500ms`; hides non-error toasts during active pack reveals).
* `src/store/useChainStore.ts` — Isolated `Local Sandbox` ↔ `Starknet Sepolia` mode switcher, EVM session wallet state, and client-side Sepolia tutorial progress.
* `public/eligibility-proofs/` & `public/starknet-eligibility-proofs/` — Prefix-sharded static Poseidon Merkle proofs for EVM and Starknet alignment lanes.
* `scripts/` — `generate-merkle.mjs` (Poseidon Merkle tree parity with `alignment.cairo`), `eligibility-input.json`, `starknet-eligibility-input.json`, `deploy-sepolia.mjs`, `deploy-qa-starknet-wallets.mjs`, `set-merkle-root.mjs`, `verify-paymaster-ux.mjs`, `verify-fast-onchain.mjs`, and `probe-sepolia-defenses.mjs`.
* `indexer/` — Alchemy + `viem` multi-chain wallet activity indexer (currently Loot + mLoot, ready for expanded Loot derivative scoring & Poseidon Merkle export).

---

## 5. Roadmap Status
* **Completed:**
  * Phase 1–3 Core UI & Economy MVP: Asymmetric viewport shell (`Dashboard.tsx`), Gacha Shrine 4-beat unsealing (`FoilPackFissure.tsx`, `BoosterPackVisual.tsx`) + viewport-portaled delta-time Canvas sparks + shape-matched T5-neutral 3D card flips + Magical C-Major Web Audio (`forgeAudio.ts`), glossy `Rewards` & Pack Shop `Buy` CTAs, 3-recipe Forge + 3-strike Web Audio anvil + contextual Autofill, `2x4` Showcase Matrix with live yield & conduit previews, Rewards Modal (Daily/Weekly Bounties + 40-day Seasonal Calendar), contextual onboarding banners (`WorkbenchHelpBanner.tsx`), and mobile split-workbench + bottom navigation dock.
  * Phase 4A Geometric Badge Shapes & 16-Project Roster: Replaced rectangular `BadgeCard.tsx` placeholder with optically area-balanced procedural SVG shape frames (`src/lib/badgeVectors.ts`), bold white project labels, and pure color-communicated tiers (`T1–T5`).
  * Phase 4B Custom SVG Project Crests & Obsidian Reliquary UI: Authored all 17 multi-layer vector crests (`PROJECT_ICON_VECTORS` for 16 projects + `wildcard`), downward heraldic triangle, unified Obsidian Reliquary theme (`Lora` + `Geist`, beveled obsidian surfaces, Spotlight Theater pack opening, bespoke `ReliquaryIcons.tsx`), and 1-line inventory/reveal project labels.
  * Playtester Onboarding: Lightweight reactive 5-step tutorial strip (`TutorialStrip.tsx`) guiding new players from `Rewards` Faucet → `Packs` → `Open Packs` → `The Forge` → `The Showcase` with reactive target highlights, a Step-3 randomized `2× T5 + 1× T5 Wildcard` Forge Starter Kit, `400 INK` total milestone/completion rewards, Showcase ghost preview staging, and a `DevPanel → Settings` replay toggle.
  * 5 UI Skins & Pack Unsealing Choreography: 5 selectable UI themes in DevPanel, cinematic 4-beat Foil Pack crack/squeeze/burst sequence, and Auto / Tap-to-Open modes.
  * **Starknet Sepolia Live Deploy (`feat/starknet-sepolia`):**
    * Pure Web2 vertical slice safely checkpointed on `main` (`3cad01e`, pushed to `origin/main`).
    * Current `LootShowcase` deployment on Starknet Sepolia (`src/lib/starknet/deployment.json`):
      * **Contract:** `0x045f60fab9d6885422ea8944eeca5ece4f13e56394cb168ce8e7001bf29920b9` (Class Hash: `0x447457039d36f13b2450897b3f23b6f2d64c4b3b482c42b91c6927bec61a34a`, RPC: `https://starknet-sepolia.drpc.org`).
      * **Owner (`loot_deployer`):** `0x069934ef93f113f7a734b8cf844290842643613e8128410e516c96fccbc40fc1` (`set_eligibility_merkle_root` + `set_starknet_eligibility_merkle_root` via `scripts/set-merkle-root.mjs`).
      * **Dual-Lane Alignment & Sharded Proofs:** Capped `1× EVM + 1× Starknet` wallet alignment (`2.50x` / `25000 bps` commutative cap), EIP-191 `secp256k1` + SNIP-12 `SRC6` signature verification, prefix-sharded static proofs (`public/eligibility-proofs/`, `public/starknet-eligibility-proofs/`), EVM root `0x4f1c2dff8e6bdc5706d67db056f1e698ece336b1d6ec7c0e4dee6c66317d5e9`, Starknet root `0x44bc873d3d2d48d0fb88fbc1a10d094a8e1071ab1d992fb54af45fd45a0fc01`.
      * **AVNU Paymaster & Fast-Lane Onchain UX:** SNIP-29 gasless `deploy_and_invoke`/`invoke` sponsorship with Self-Funded STRK fallback, `PRE_CONFIRMED` fast-lane receipts (`350ms`), `StarknetTxQueue` (`220ms` coalescing multicalls + atomic `buy_packs` + `open_packs_batch` barrier fusion), Cairo-exact optimistic UI with drain-only reconciliation, and `StrictMode`-safe kinetic pack wind-up.
      * **Recessed Medallion Badges & Pack Unsealing Polish:** Pure-SVG 5-pass recessed ("intruded") crest lighting (`Layer 1 Icon < Layer 2 Badge < Layer 3 Border`, pure `<mask>` inner overhang shadow, zero `<filter>`), sculpted metallic bezel + stepped inner seam, T3+ filigree (bare T4 ring removed), minted `AGLD` coin emblem, inverted-mask luminous foil crack + unboxed conic god-rays, and boosted breach particles with secondary aftershock wave.
      * **Testnet Time Controls:** Production `SECONDS_PER_DAY = 86400` + per-player `testnet_advance_days(days)` helper wired to DevPanel (`+1 Day`, `+5 Days`, `Jump to Day 50`).
      * **Chunk 1 Contract Hardening & Post-Season Lifecycle (local, pending redeploy):**
        * Independent adversarial audit (`87` `snforge` tests incl. `test_adversarial.cairo` + `104/104` read-only `scripts/probe-sepolia-defenses.mjs`).
        * Fixed **H-01** (`reentrancy_locked` guard + CEI + Merkle-before-SRC6 in `align_starknet_wallet`), **L-01** (249-byte domain-bound EIP-191 v2 binding `Player`/`Contract`/`Chain` with exact Cairo↔TS parity), **L-02** (zero-owner check, `MAX_STARTER_INK = 10000`, `MAX_STARTER_PACKS = 20`, root update events, two-step `transfer_ownership`/`accept_ownership`), and **L-04** (Season-week `(day - 1) / 7` rolling streak across Cairo + frontend stores).
        * Implemented 3-phase lifecycle: Season Days 1–50 (badges tradable), Post-Season Days 51–57 (`POST_SEASON_DURATION_SECS = 7 * 86400`: core gameplay & ERC-1155 badge transfers freeze, `inscribe_slot` costs `0 INK`, new `swap_showcase_slots` 0 INK rearrangement), and explicit `mint_showcase()` (unlocks Day 50+, freezes edits, enables `transfer_showcase`).
      * **Chunk 2 — RNG Hardening (H-02, local, pending redeploy):**
        * Added `contracts/src/vrf.cairo` (Stark-curve try-and-increment `hash_to_curve` with canonical EVEN `y` + Chaum–Pedersen DLEQ ECVRF verification + `VRF_FALLBACK_BLOCKS = 100` `get_block_hash_syscall(commit_block + 1)` escape hatch).
        * Replaced `tx_entropy` and removed `open_packs_batch`; added `commit_open_packs` / `reveal_open_packs` / `reveal_open_packs_fallback`, `commit_forge` / `reveal_forge` / `reveal_forge_fallback`, `vrf_pk_x`/`vrf_pk_y` constructor args + owner `set_vrf_public_key`, packed `PendingPackCommit`/`PendingForgeCommit` storage, and Audit I-03 fix in `validate_pack_bias`.
        * Split Forge into instant deterministic 1-tx (`forge_badges`/`forge_batch`, rejecting random recipes) vs. random commit–reveal, and fixed `Forge.tsx` `isPureDeterministic` check (`projectOdds.length === 1 && shapeOdds.length === 1`).
        * Inverted all 3 remaining H-02 `exploit_poc_*` tests into regression guards + added VRF tamper/replay/fallback/rotation/fuzz tests (`94/94` `snforge` tests passing, 0 `exploit_poc_*` left).
        * Created stateless signer (`server/vrfSigner.mjs`, `api/vrf-reveal.mjs`, dev-only Vite middleware), browser client (`src/lib/starknet/vrf.ts`), pinned cross-language vector parity (Cairo ↔ TS ↔ Node), `useChainStore` commit→prove→reveal + `recoverPendingCommit`, `PackOpeningStage` VRF progress text, `StarknetTxToast` pending-commit recovery CTA, and updated `scripts/deploy-sepolia.mjs` + `abi.json` (`40` entries).
      * **Mainnet Pre-Flight Reminders:** Remove `testnet_advance_days` / `player_day_offsets`, drop `inlining-strategy = "avoid"` in `contracts/Scarb.toml`, and add `uri`/`token_uri` + SRC-5 delegation to a separate stateless `ShowcaseSvgRenderer` contract.
* **Pending:**
  * **Chunk 3 — Marketplace Compliance, Onchain Renderer & Sepolia Redeploy (L-03, Next):** Standard ERC-1155/721 events & `SRC-5` (`approve`/`transfer_from`, `TransferSingle`/`Transfer` on mints/burns), separate stateless Pure Cairo `ShowcaseSvgRenderer` (`uri`/`token_uri`), Sepolia redeploy (requires `VRF_SIGNER_PRIVATE_KEY` in `.env.local`/env), and re-run `scripts/probe-sepolia-defenses.mjs`.
  * **Chunk 4 — UI Polish Pass & Non-Custodial Mid-Season Trading UI:** Fix white disabled `Open 10x`/`50x` buttons on `UnsealAltar.tsx`, clarify DevPanel Sepolia notice, polish screens to match recessed badges/packs, and build non-custodial badge trading UI.
  * **Economy Validation & Mainnet Pre-Flight:** Monte Carlo 50-day validation (`monte-carlo/`), evaluate mainnet M-01 Sybil gating on Calendar Wildcards/Packs, remove `testnet_advance_days` / `player_day_offsets`, drop `inlining-strategy = "avoid"`, and deploy to Starknet Mainnet.

---

## 6. Anti-Regression Blacklist
* **NEVER** import `useOnchainMock.ts` — it was deleted. Components must consume `useShowcaseStore`, `useQuestStore`, and `useFeedStore` directly.
* **NEVER** use legacy aliases (`useArchiverStore`, `ArchiverState`) in new or edited files; always use `useShowcaseStore` and `ShowcaseState`.
* **NEVER** recreate deleted/superseded modals (`InscribeModal.tsx`, `ForgeResultModal.tsx`, `ForgeAnimationModal.tsx`, `BatchLootSummary.tsx`) or the removed square Showcase SVG canvas box.
* **NEVER** replace `forgeAudio` in `src/lib/forgeAudio.ts` with standalone functions; `Forge.tsx` depends on the `forgeAudio` singleton methods.