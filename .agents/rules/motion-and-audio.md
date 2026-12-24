---
trigger: model_decision
description: "Rules for Gacha pack unsealing choreography, HTML5 Canvas particles, Forge hammer strike animations, and Web Audio synthesis."
---

# Motion Choreography & Web Audio Standards

## 1. GPU Compositor & Accessibility Constraints
* Restrict all CSS and Framer Motion animations exclusively to GPU-composited properties: `transform` (`translate3d`, `scale`, `scaleX`, `scaleY`, `rotate`, `rotateY`) and `opacity`. Never animate layout properties (`width`, `height`, `top`, `left`, `margin`, `padding`) or SVG `strokeWidth`.
* Respect `prefers-reduced-motion` across all kinetic sequences and provide immediate skip/resolve controls.

## 2. Gacha Shrine 4-Beat Physical Split Pipeline
* **Stage Coordinator (`PackOpeningStage.tsx`):** Manages `tapping` -> `bursting` -> `revealing` -> `resolved` phases with rarity-scaled `'auto'` curves (`linear` / `increasing` / `decreasing` over `~810–1140ms`) and `'step'` (`0/4 -> 4/4`) QA playback, `DevPanel` `gachaFxPreview` (`natural` | `epic` | `wildcard`) override, `3px` micro-recoil + giant translucent `GhostProjectCrestWatermark` on jackpot flips, plus click-anywhere / `Skip` / `Flip All` escape hatches.
* **Best-Rarity Telemetry (`gachaRarity.ts`):** Evaluates the highest excitement rank pulled (`common` → `uncommon` → `rare` → `epic` → `wildcard`) to drive Beat 3 color charge, core flash, particle counts/colors, and audio dynamics.
* **4-Beat Foil Friction -> White Crack -> Rarity Charge -> Breach (`FoilPackFissure.tsx`):**
  1. `tapCount = 1` (**Top Rip**): Fast metallic seam glint shears off the top serrated `FoilCrimpStrip`, exposing a glowing top mouth rim.
  2. `tapCount = 2` (**Foil Friction Struggle → White Crack**): Clipped left/right foil halves (`CLIP_LEFT` / `CLIP_RIGHT`) visibly resist/tug for `~170ms` before popping apart (`±8.5° → ±7.5°`) with **neutral white light** (`RARITY_FX_PALETTES.common`) on every pack via backlit seam polylines, unclipped `closest-side` ambient bloom, 4 diagonal god-ray shafts, and a tapered V-cleft core.
  3. `tapCount = 3` (**Contract & Rarity Color Shift**): Halves and pouch coil inward (`scaleX: 0.90, scaleY: 1.08`, halves pulled taut to `±3.5px / ±4.2°`) as the interior glow, god-rays, and stage spotlight morph from white into the **true highest rarity** inside (with tight horizontal tremor on `epic` / `wildcard`).
  4. `tapCount = 4` (**Instant Detonation Breach**): Immediate frame-0 outward burst (`scaleX: 1.14, scaleY: 0.95`), white-hot rarity core flash (plus rotating vector `ArcaneSealHalo` on `epic` / `wildcard`), and halves snapping off-screen left/right as `UnsealParticleCanvas` erupts.
* **Viewport-Portaled Particle Canvas (`UnsealParticleCanvas.tsx`):**
  * Renders via `createPortal(..., document.body)` at `fixed inset-0 z-[60] mix-blend-screen` anchored to measured viewport coordinates (`originX`, `originY`) across both `'breach'` (`2100ms` two-stage lifespan, double shockwaves for `epic`/`wildcard`) and `'cardPop'` (`780ms` localized burst behind flipping high-tier cards).
  * Fires thematic Loot particles: tumbling wrapper-colored metallic foil slivers (`foil`), crisp light spears (`needle`), rotating hollow badge-shape glyphs (`○`, `□`, `▽`, `⬡`, `✦`), and weightless upward drifting dust motes (`mote`) with zero `ctx.shadowBlur` and adaptive DPR (`<= 1.5` mobile, `<= 2` desktop).
* **Open-Stage Worst → Best Crescendo Reveal (`LootRevealGrid.tsx`):**
  * Single-pack openings sort cards worst → best (`getBadgeExcitementRank` ascending) on an open dark stage (5 across on desktop, `3 + 2` pyramid on portrait mobile), using non-uniform musical flip pacing (`105ms` common, `165ms` uncommon/rare, `240ms` dramatic breath before `epic`/`wildcard`), shape-matched T5-neutral backs (`SealedBadgeBack`), a crisp diagonal metallic landing sheen, localized `cardPop` particle bursts, and deferred bottom actions (`min-h-[44px]` reserved height).
  * Batch openings (`10x`/`50x`/`All`) group stacks rarest-first inside the `max-w-3xl` Reliquary summary shell with a `55ms` ripple.

## 3. Procedural Web Audio (`src/lib/forgeAudio.ts`)
* Route all sound effects through the exported `forgeAudio` singleton (`playStrike1()`, `playStrike2()`, `playStrike3()`, `playQuenchSteam()`, `playPackTopRip()`, `playPackStrain()`, `playPackBreach()`, `playCardFlip()`, `setMasterVolume()`, `setMuted()`).
* Never introduce external `.mp3` or `.wav` network assets, and never alter the public Forge method signatures consumed by `Forge.tsx`.
* **Gacha Pack Opening — Rarity-Scaled C-Major Specification (`I -> V -> I`):**
  * **Beat 1 (`playPackTopRip`):** Silky serrated `zzzip` foil noise sweep (`1500Hz -> 4400Hz`) + subtle fracture tick & soft `C4 -> E4 -> G4` harp whisper.
  * **Beat 2 (`playPackStrain(2, rarity)`):** Light snap + rising `C-Major` strum for `common`, `G3` harmonic bed + `V` dominant strum for `uncommon`/`rare`, and an `80ms` silence breath into a warm `G3 + D4` dominant-9th flare for `epic`/`wildcard`.
  * **Beat 3 (`playPackBreach(rarity)`):** Crisp foil tear burst + C-root sub-thump (`130.81Hz -> 65.41Hz`) + rarity-scaled C-Major resolution arpeggio (`C5 -> E5 -> G5 -> B5/C6`).
  * **Badge Flips (`playCardFlip(isBatch, flipIndex, rarity)`):** Steps up `C5 -> D5 -> E5 -> G5 -> C6` scaled by rarity (light tick for `common`, bell + fifth harmonic for `uncommon`/`rare`, `C3` sub-swell + celebratory major-9th chord for `epic`/`wildcard`; batch mode preserves `110ms` throttling and gain tapering).

## 4. GPU Glossy Foil & CTA Sheen (`src/index.css`)
* **Booster Packs (`BoosterPackVisual.tsx`, `FoilPackFissure.tsx`):** Use serrated SVG foil crimps (`FoilCrimpStrip`), vertical metallic specular bands, bespoke tier crests (`PackCrestSvg`), and `.animate-pack-sheen` (`@keyframes packFoilSheen`, `4.5s ease-in-out infinite`, `translate3d` + `skewX(-22deg)`).
* **Header `Rewards` CTA (`DashboardHeader.tsx`):** Glass top-lip specular bevel (`inset_0_1px_0_rgba(255,255,255,0.28)`) + `.animate-btn-gloss-loop` (`@keyframes btnGlossSweep`, `3.8s ease-in-out infinite`) active only when unclaimed rewards are waiting.
* **Pack Shop `Buy` CTAs (`PacksInventory.tsx`):** Glass top-lip specular bevel + `.animate-btn-gloss-once` (`1.15s ease-out 1 forwards`) triggered randomly every `4.8s` on a single affordable pack CTA so shop cards never compete visually with neighboring booster packs.
* All `.animate-pack-sheen`, `.animate-btn-gloss-loop`, and `.animate-btn-gloss-once` classes must remain disabled under `@media (prefers-reduced-motion: reduce)`.
