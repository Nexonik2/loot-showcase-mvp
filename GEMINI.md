# Loot Showcase — Project Constitution

## 1. Project Identity & Core Loop
**Loot Showcase** is a 50-day onchain gachified collecting season celebrating Loot's 5th anniversary:
1. **Wallet Alignment & Daily Faucet:** Wallet history determines an initial Score Percentile and logarithmic Holder Multiplier (`1.0x` to `2.0x`) applied to daily soulbound **INK** claims (`BASE_FAUCET_INK = 300`), paired with a 7-day season-week rolling check-in streak (`+10%/day` up to `+60%`), warmup-bounded linear late-joiner catch-up (`+0.05x/day`, check-ins `#2–#11`, bonus cap `+1.0x`, total cap `2.0x`), and additive sequential Seasonal Calendar boosts.
2. **Gacha Shrine:** Players spend INK to buy and unseal 5-badge packs (**Explorer** `200 INK`, `80%` shape bias, `5%` WC; **Adventurer** `400 INK`, `15%` project bias, `10%` WC; **Degen** `800 INK`, `45%` project bias, `5%` WC). Tier 1 (Legendary) badges never drop from packs.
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
  `['realms', 'treasure', 'dope wars', 'adventure gold', 'bibliotheca', 'genesis project', 'the crypt', 'loot dungeon', 'banners', 'loot survivor', 'loot characters', 'explorers', 'hyperloot', 'ability score', 'loot alliance', 'lootwatcher']`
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
* `contracts/` — Pure Cairo 2 4-contract stack (`LootShowcase` ERC-1155 core, `ShowcaseNFT` ERC-721 trophy, stateless `ShowcaseSvgRenderer`, standalone non-custodial `BadgeSwap`; `types.cairo`, `synergy.cairo`, `gacha.cairo`, `forge.cairo`, `alignment.cairo`, `vrf.cairo`, `base64.cairo`, `standards.cairo`, `svg_vectors.cairo`, `svg_renderer.cairo`, `showcase_nft.cairo`, `loot_showcase.cairo`, `badge_swap.cairo`; `117` `snforge` tests across `test_loot_showcase.cairo`, `test_adversarial.cairo`, and `test_badge_swap.cairo`, 0 warnings).
* `server/` & `api/` — Stateless Stark-curve Chaum–Pedersen ECVRF reveal signer (`server/vrfSigner.mjs`, `server/vrfSigner.d.mts`, `api/vrf-reveal.mjs`, dev-only Vite `/api/vrf-reveal` middleware).
* `src/lib/starknet/` — Starknet Sepolia config (`config.ts`, `deployment.json`, `abi.json`, `showcaseNftAbi.json`, `badgeSwapAbi.json`), badge codec (`badgeCodec.ts`), P2P WantRule parity helpers (`badgeSwap.ts`), ECVRF client/verifier (`vrf.ts`), EVM `personal_sign` deterministic session wallet (`evmSessionWallet.ts`), Starknet wallet linking (`starknetWallet.ts`), coalescing multicall queue (`txQueue.ts`), and multi-contract `onchainAdapter.ts`.
* `src/components/starknet/StarknetTxToast.tsx` — Non-blocking Sepolia transaction status toast (auto-dismisses confirmed in `3500ms`; hides non-error toasts during active pack reveals).
* `src/components/trade/` — Non-custodial P2P Badge Trade Hub UI (`TradeHub.tsx`, `SwapBoardTab.tsx`, `FillOrderModal.tsx`, `PostOfferTab.tsx`, `MyOrdersTab.tsx`).
* `src/store/useChainStore.ts` — Isolated `Local Sandbox` ↔ `Starknet Sepolia` mode switcher, EVM session wallet state, `executeQueuedCalls` shared multicall queue bridge, `isPostSeason` tracking, and client-side Sepolia tutorial progress.
* `src/store/useTradeStore.ts` — Live Sepolia `BadgeSwap` orderbook + seeded Local Sandbox simulated peer swap board (`loot-showcase-sandbox-trades`).
* `public/eligibility-proofs/` & `public/starknet-eligibility-proofs/` — Prefix-sharded static Poseidon Merkle proofs for EVM and Starknet alignment lanes.
* `scripts/` — `sync-cairo-svg.mjs` (`npm run svg:sync`), `generate-merkle.mjs` (Poseidon Merkle tree parity with `alignment.cairo`), `eligibility-input.json`, `starknet-eligibility-input.json`, `deploy-sepolia.mjs`, `deploy-badge-swap.mjs` (`npm run deploy:swap`), `deploy-qa-starknet-wallets.mjs`, `set-merkle-root.mjs`, `verify-paymaster-ux.mjs`, `verify-fast-onchain.mjs`, and `probe-sepolia-defenses.mjs`.
* `indexer/` — Alchemy + `viem` multi-chain wallet activity indexer & Poseidon Merkle exporter (`indexer/output/eligibility_scored.json`: `46,043` EVM wallets; `starknet_eligibility_scored.json`: `3,891` Starknet wallets).
* `monte-carlo/` — Gitignored offchain Cairo-exact Numba whole-loop simulator (`sim/{config,wallets,engine,metrics}.py`, `tests/test_cairo_parity.py`, `cli.py`, Streamlit + Plotly dashboard `app.py`, `.streamlit/config.toml`, `tuning-candidates.md`, `baseline_report.md`).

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
    * Current 4-contract live deployment on Starknet Sepolia (`src/lib/starknet/deployment.json`, RPC: `https://starknet-sepolia.drpc.org`):
      * **`LootShowcase` (ERC-1155 core):** `0x04957409fd33cfde4a401f1962f27e36c6a3bbc27159f6c463be0c9d98e000c1` (Class Hash: `0x4d50610c02fdffc64486df3ff9766a145858ef5a0bcf9223c418896a31933dc`).
      * **`ShowcaseNFT` (ERC-721 trophy):** `0x071a54b18163558445a9c6bc7bae39c277234b807db8da423ca9d8c856e73b0e` (Class Hash: `0x7ccb99da596bb6ef6919f070248087b3ad4774c8d81ed1a775296f0666afeae`).
      * **`ShowcaseSvgRenderer` (stateless onchain SVG):** `0x022b73f407cd0eb1b1fa6e7ef9e3630951b36a2465f16718b2ee07928245fb1c` (Class Hash: `0x71ffcae6991cb80334844c90ea38f0fc70afb5b531cd7655b35e6192b2944a4`).
      * **`BadgeSwap` (standalone non-custodial P2P Trade Hub):** `0x0563a3e42ed7e4be4bd47a8a8891e3200cf3ec3ac72670b8c5d0522d4cbb46fa` (Class Hash: `0x496935a90149194ec12d571904b7bebcf3d9ac7963645a45a37f66d4a8b7ca3`).
      * **Owner (`loot_deployer`):** `0x069934ef93f113f7a734b8cf844290842643613e8128410e516c96fccbc40fc1` (`set_eligibility_merkle_root` + `set_starknet_eligibility_merkle_root` via `scripts/set-merkle-root.mjs`).
      * **VRF Public Key (`VRF_SIGNER_PRIVATE_KEY` in `.env.local`):** `x=0x2b3062f164bd1cda88d492d96b846af37054da895375402ce85d4c549899a4d`, `y=0x3490fe49c44ea7277e2ae2130c2a2cfed980db9c92970db97a5f27b073515b2`.
      * **Dual-Lane Alignment & Sharded Proofs:** Capped `1× EVM + 1× Starknet` wallet alignment (`2.00x` / `20000 bps` commutative cap), EIP-191 `secp256k1` + SNIP-12 `SRC6` signature verification, prefix-sharded static proofs (`public/eligibility-proofs/`, `public/starknet-eligibility-proofs/`), EVM root `0x3be90618b7084dfcde5f23a37312004f9b51478e2954cd1653babf5fc30ed40`, Starknet root `0x6d8908c44704d0a8f10b167deace03c6bff613a2096f04683facbfc2bb58652`.
      * **AVNU Paymaster *(Sepolia Testnet-Only)* & Fast-Lane Onchain UX:** SNIP-29 gasless `deploy_and_invoke`/`invoke` sponsorship with Self-Funded STRK fallback **(testnet-only — Starknet Mainnet requires players to bring their own gas, no sponsored paymaster on Mainnet)**, `PRE_CONFIRMED` fast-lane receipts (`350ms`), `StarknetTxQueue` (`220ms` coalescing multicalls + atomic `buy_packs` + `open_packs_batch` barrier fusion), Cairo-exact optimistic UI with drain-only reconciliation, and `StrictMode`-safe kinetic pack wind-up.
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
      * **Chunk 3 — Marketplace Compliance, Onchain Renderer & 3-Contract Sepolia Redeploy (L-03, live on Sepolia):**
        * Split into 3 Pure Cairo 2 contracts (avoiding Starknet ERC-1155/ERC-721 selector collisions): `LootShowcase` (ERC-1155 + `SRC-5` + `safe_batch_transfer_from` + camelCase aliases + `TransferSingle`/`TransferBatch` on mints/burns/transfers + OZ receiver-or-SRC6 checks + `uri(id)`), `ShowcaseNFT` (ERC-721 + `SRC-5` + `token_uri`/`tokenURI` + `approve`/`transfer_from`/`safe_transfer_from` + `mint_from_game` locked to game contract), and stateless `ShowcaseSvgRenderer` (owner-swappable `set_svg_renderer` with irreversible `freeze_svg_renderer`).
        * Added `scripts/sync-cairo-svg.mjs` (`npm run svg:sync`) generating `contracts/src/svg_vectors.cairo` from `src/lib/badgeVectors.ts`, 3-word `Serde`-streamed `contracts/src/base64.cairo`, and single-pass `data:application/json;utf8,` metadata wrapping Base64 SVG images (`badge uri`: ~65.7M gas, 8-badge Shiny `render_showcase_token_uri`: ~256.7M gas, default inlining enabled, all 3 contracts `<= 1.6 MiB`).
        * Generated fresh Sepolia-only `VRF_SIGNER_PRIVATE_KEY` in `.env.local`, deployed and wired all 3 contracts live on Starknet Sepolia, refreshed `abi.json` + `showcaseNftAbi.json` + `deployment.json`, and verified live (`100/100` `snforge` tests / 0 warnings, `144/144` read-only `scripts/probe-sepolia-defenses.mjs --avnu`, `npm run build` 0 errors, `22/22` `verify-paymaster-ux.mjs`, `16/16` `verify-fast-onchain.mjs`, plus headless Chrome visual QA of live onchain SVGs).
      * **Chunk 4 — UI Polish Pass & Non-Custodial P2P Badge Trade Hub (live on Sepolia):**
        * Added standalone immutable, non-custodial pull-on-fill `contracts/src/badge_swap.cairo` (Sierra 327K, CASM 435K, `StorePacking` for `OrderMeta` & `PackedWantRules`, O(1) swap-and-pop global/maker/taker indices, synergy-aware `WantRule` wildcard validation, CEI + `reentrancy_locked`, slippage guards, `MAX_OPEN_ORDERS_PER_USER = 20`, expiry capped at `season_end`, permissionless `prune_stale_order`, zero redeploys of the 3 core contracts).
        * Deployed `BadgeSwap` via `scripts/deploy-badge-swap.mjs` (`npm run deploy:swap`), saved `src/lib/starknet/badgeSwapAbi.json`, updated `deployment.json` & `config.ts`, and verified (`114/114` `snforge` tests incl. `test_badge_swap.cairo`, `166/166` read-only `scripts/probe-sepolia-defenses.mjs --avnu`, `0` warnings, `0` broadcasts, `0` STRK spent).
        * Added multi-contract `target: 'game' | 'swap'` routing in `onchainAdapter.ts`, shared `executeQueuedCalls` bridge in `useChainStore.ts`, Cairo-parity helpers in `badgeSwap.ts`, `useTradeStore.ts` (live Sepolia + seeded Sandbox board), and full Trade Hub UI (`src/components/trade/`: Board with `"Can Fill Now"`, `FillOrderModal`, Post Offer 1–4 Want Rule builder + Direct OTC + `?trade=<orderId>` link, My & OTC tab) wired into `Dashboard.tsx` (4-tab desktop rail) & `MobileBottomNav.tsx` (6-tab compact dock).
        * Fixed white disabled/secondary `<Button>` bleed globally in `src/lib/theme.ts` (`tailwind-merge` overrides for Shadcn `variant="default"` + `variant="ghost"`), switched `UnsealAltar.tsx` bulk button to `Open 20x` on Sepolia, clarified `DevPanel.tsx` Sepolia notice + disabled `Reset Sandbox`, added Post-Season `0 INK` inscription / `Rearrange Slots` / 2-click `Mint Showcase NFT` strip to `ShowcaseView.tsx`, and added `BadgeSwap Trade Hub` Voyager link to `StarknetWalletModal.tsx`.
        * Verified `npm run build` (0 errors), `verify-paymaster-ux.mjs` (`22/22`), `verify-fast-onchain.mjs` (`18/18` incl. multi-contract routing + `WantRule` parity), and headless Chrome visual QA (Desktop `1440×900`, Obsidian & Parchment themes, Sepolia DevPanel, Mobile `390×844` 6-tab dock, 0 console errors).
      * **Mainnet Pre-Flight Reminders:** Disable AVNU Paymaster sponsorship on Mainnet (players bring their own Starknet gas — naturally prices out `$0`-cost multi-wallet bot farms), remove `testnet_advance_days` / `player_day_offsets`, apply locked `S_300_trad` economy weights (`mainnet_lock_s300`), linear `+0.05×/day` catch-up (`#2–#11`, bonus cap `+1.0×`, total cap `2.0×`), M-01 `sequential` Calendar gate (`early_ramp`), and optional batched `commit_forge_batch` (reduces self-funded Grinder random-forge gas/tx fatigue).
  * **Monte Carlo Economy Simulator & Mainnet Weights Lock (`monte-carlo/`, simulation-only — zero contract/frontend changes yet):**
    * Built unified Cairo-exact Numba `@njit(parallel=True, cache=True)` coupled-world simulator (`1,000 × 64 = 64,000` honest player-seasons in `1.65s`, `21/21` unit parity tests passing, pure `BadgeSwap` only / zero external OTC, continuous stochastic behavioral distributions, blended + T1-only Adaptive Meta elasticity, 5-mode Sybil suite, dual `1.00×`/`1.30×` join-day monotonicity sweeps, real `46,043` EVM + `3,891` Starknet wallets, Obsidian-dark Streamlit dashboard at `http://localhost:8501`).
    * Completed Option C minimax optimization, 2 blind multi-model audits (`blind-dossier.md` + `blind-dossier-v2.md` with Opus & Carbon), and the unclogged-orderbook `base = 300` vs `310` pre-lock check (`final_lock_check_results.json`).
    * **LOCKED FOR MAINNET — `S_300_trad` (`mainnet_lock_s300`, manifest: `monte-carlo/mainnet-locked-weights.json`):**
      * **Faucet & Caps:** `BASE_FAUCET_INK = 300`, `holder_mult_cap = 2.00× (20000 bps)`, `additive` faucet, season-week rolling streak (`+10%/day`, cap `+60%`).
      * **Calendar (M-01):** `calendar_gate = sequential` (`day <= checkins`), `early_ramp` 40-day budget (Boost `D2/5/9/14/22`, Adv `D3/11`, 2×Exp `D8/28`, Deg `D15`, WC `D6(T4)/D12(T3)/D18(T2)`, Shiny `D40`, 26× `150 INK`).
      * **Late-Joiner Catch-Up (Linear):** `+0.05×/day` (`+500 bps × (first_join_day - 1)`), active check-ins `#2–#11` (`#1 = +0.00×`), bonus cap `+1.00× (10000 bps)` at Day 21+, combined total cap `2.00× (20000 bps)` (`0` join-day cliffs for `1.00×` & `1.30×`).
      * **Packs (`200 / 400 / 800 INK`, 5 badges/pack, all 325 ERC-1155 badges tradable):**
        * **Explorer (`200`):** `65/35/0/0`, `5%` WC, `80%` Shape bias.
        * **Adventurer (`400`):** `49/35/14/2`, `10%` WC, `15%` Project bias.
        * **Degen (`800`):** `35/38/22/5`, `5%` WC, `45%` Project bias.
      * **Frozen Anchors Unchanged:** Forge `0/110/220/330`, Inscribe `10/20/30/40/50`, Showcase yields `2/5/10/20/35` + `+25%/+25%` synergies, `50+7` days, pure `BadgeSwap`, **Mainnet = self-funded gas (no AVNU Paymaster)**.
  * **LOCKED DESIGN — Wallet Score Assigner v2 (`indexer/`, decoupled 3-stage pipeline — design locked, pending implementation):**
    * **Roster (21 Loot-ecosystem contracts across 3 chains; no ERC-20s, no non-Loot guest communities):**
      * **Ethereum L1 (`14`):** existing `9` (`OG Loot`, `Genesis Adventurer`, `Realms L1` + custodial vaults, `Treasure L1` + vanity burn `0x0000feed...`, `Crypts & Caverns`, `Dope Wars`, `Loot Characters`, `Painted Banners`, `mLoot`) + `5` canonical additions (`Genesis Mana`, `Loot Explorers`, `Loot Dungeon`, `Ability Score`, `M3taLoot`).
      * **Arbitrum One (`2`):** `Legions Genesis` (`1.5`), `Smol Brains` (`1.25`) *(requires Arbitrum Mainnet enabled on Alchemy app key)*.
      * **Starknet Mainnet (`5`):** `Realms L2` (`3.0`), `Golden Token` (`2.5`), `Beasts` (`2.0`), `Blobert` (`1.5`), plus **`Loot Survivor` Adventurers / gameplay runs** (Type C gameplay credit, capped `sqrt(runs)`).
    * **3-Archetype Scoring & Anti-Flipper Rules:**
      * Wash-trade dedup per `(wallet, collection, tokenId)` + **`7-day` minimum hold gate** (`<7d` flips = `0` pts; official burns/bridges/gameplay exempt).
      * **Type A Collectibles:** tenure-weighted `currentHold` (`0.50× <30d`, `1.00× 30–364d`, `1.25× >=365d` Diamond-Hand) + `mint (25)` + `buy (15)`, `sell = 0`.
      * **Type B Open Mints (`mLoot`, `Ability Score`):** `weight = 0.50`, capped at `5` tokens per stat.
      * **Type C Burn-to-Migrate / Gameplay (`Treasure L1` burns, `Realms` bridge, `Loot Survivor` runs):** flipper-exempt engaged credit (`1.00×`).
      * Cross-collection diversity multiplier up to `2.25×`.
    * **Milestone-Anchored Multiplier Curve (`2.00×` cap) & Starters:**
      * Open participation at `1.00×` (zero allowlist gate); aligned wallets map via milestone-anchored absolute log curve `1.10×–2.00×` (`S_0 = 75, S_MAX = 600` initial targets, calibrated empirically on cached transfers after Stage 1 fetch: `1× OG Loot >=1yr ≈ 1.55–1.65×`, multi-collection OG OR solid `1× EVM + 1× Starknet` dual-lane hits `2.00×`).
      * Score-anchored starter bands (`Initiate 200 INK + 1E`, `Explorer 250 + 1E`, `Veteran 400 + 1E+1A`, `Whale 600 + 1E+1A+1D`; dual-lane starters stack independently).
    * **Cold Vaults & Snapshots:** Offchain `delegate.xyz` v1/v2 strict 1-to-1 anti-double-dip resolution (delegations active before snapshot block; `vault → 1 canonical hot EOA`, zero out vault leaf, zero Cairo change). Two-stage retroactive snapshot (Sepolia soak now; fresh unannounced snapshot right before Mainnet).
    * **Decoupled 3-Stage Pipeline:** Stage 1 Raw Fetcher (`deployBlock → snapshotBlock` via Alchemy `getAssetTransfers` w/ metadata on EVM + batched `starknet_getEvents` on Starknet → compact `indexer/cache/raw_<id>.json.gz`) → Stage 2 Offline Scorer (`<2s`, zero RPC calls, empirically tune curve & sanity-check in `monte-carlo/`) → Stage 3 Poseidon Merkle Exporter (`scripts/generate-merkle.mjs` updated for `20000` bps cap).
* **Completed — Track 1 (Wallet Score Assigner v2 & Sharded Poseidon Merkle Proofs):**
    * **Roster (`13` ETH L1 + `2` Arbitrum One + `5` Starknet; `m3taloot → hyperloot`, `Loot Dungeon` omitted):** ETH adds `Genesis Mana`, `Loot Explorers`, `Ability Score`, `HyperLoot`; Arbitrum adds `Legions Genesis`, `Smol Brains`; Starknet includes `Realms L2`, `Golden Token (v1+v2)`, `Beasts`, `Blobert`, `Loot Survivor (LS1.0+1.1+2)`.
    * **Smoothed Curve & Overflow Starters:** `S_0 = 20, S_MAX = 1400` (`1.10×–2.00×`, cap `20000` bps), Whale Overflow I (`1400–2999`: `750 INK + 1E+1A+2D`) & II (`>=3000`: `800 INK + 2E+2A+2D`), `delegate.xyz` v1/v2 1-to-1 Safe rescue (`856` vaults resolved), `<7d` flip gate.
    * **Sharded Proofs (512 files, `0` bound errors):** EVM `66,314` wallets (depth `17`, Root `0x3be90618b7084dfcde5f23a37312004f9b51478e2954cd1653babf5fc30ed40`); Starknet `5,730` wallets (depth `13`, Root `0x6d8908c44704d0a8f10b167deace03c6bff613a2096f04683facbfc2bb58652`).
* **Completed & Live on Starknet Sepolia — Track 2 (`S_300_trad` + Upright `HyperLoot` Crown SVG):**
    * Applied all 18 `S_300_trad` diffs across Cairo (`types.cairo`, `gacha.cairo`, `loot_showcase.cairo`) and frontend (`useShowcaseStore.ts`, `useChainStore.ts`, `calendarData.ts`, `DailyRewardsTab.tsx`, `RewardsModal.tsx`, `SeasonalRewardsTab.tsx`, `PacksInventory.tsx`, `AffiliationBiasSelector.tsx`, `Gacha.tsx`, `UnsealAltar.tsx`, `StarknetWalletModal.tsx`, `evmSessionWallet.ts`, `starknetWallet.ts`, `badgeCodec.ts`, `onchainAdapter.ts`).
    * Renamed `m3taloot → hyperloot` (project `12`), authored upright symmetrical HyperLoot crown + flanking diamond shards vector, and synced `contracts/src/svg_vectors.cairo` via `npm run svg:sync`.
    * Deployed fresh 4-contract Sepolia soak stack with Track 1 Merkle roots (`0x3be906...`, `0x6d8908...`), AVNU Paymaster & `testnet_advance_days` active, `scarb --release build` (`LootShowcase` `1.62 MB`, `ShowcaseSvgRenderer` `1.18 MB`, `BadgeSwap` `335 KB`, `ShowcaseNFT` `221 KB`), `snforge test` (`117/117`, `0` warnings), live `uri(304)` HyperLoot SVG verified (`6,695` B), `verify-paymaster-ux.mjs` (`22/22`), `verify-fast-onchain.mjs` (`18/18` incl. live AVNU policy probe), and `probe-sepolia-defenses.mjs --avnu` (`169/169`, `0` broadcasts).
* **Pending:**
  * **Track 3 — Final Mainnet Cutover:** Complete Sepolia soak playtesting, take final unannounced retroactive snapshot, disable AVNU Paymaster (self-funded Starknet gas only), strip `testnet_advance_days` / `player_day_offsets`, run independent pre-Mainnet audit (recommended `/boost` in a fresh chat on the frozen candidate), and deploy to Starknet Mainnet.

---

## 6. Anti-Regression Blacklist
* **NEVER** import `useOnchainMock.ts` — it was deleted. Components must consume `useShowcaseStore`, `useQuestStore`, and `useFeedStore` directly.
* **NEVER** use legacy aliases (`useArchiverStore`, `ArchiverState`) in new or edited files; always use `useShowcaseStore` and `ShowcaseState`.
* **NEVER** recreate deleted/superseded modals (`InscribeModal.tsx`, `ForgeResultModal.tsx`, `ForgeAnimationModal.tsx`, `BatchLootSummary.tsx`) or the removed square Showcase SVG canvas box.
* **NEVER** replace `forgeAudio` in `src/lib/forgeAudio.ts` with standalone functions; `Forge.tsx` depends on the `forgeAudio` singleton methods.