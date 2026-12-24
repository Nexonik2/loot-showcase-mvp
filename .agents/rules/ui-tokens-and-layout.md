---
trigger: glob
globs: "src/components/**/*.tsx"
---

# UI Tokens, Layout & Touch Standards — Obsidian Reliquary

## 1. Art Direction ("Obsidian Reliquary")
* **Visual Identity:** Honor OG Loot's dark editorial heritage with layered obsidian-charcoal surfaces, subtle brushed-bronze hairlines (`#c9a96e` at low opacity), crisp top specular bevels (`inset 0 1px 0`), carved recessed socket wells, and workbench-tinted radial stage glows (`WORKBENCH_MOODS`).
* **Single-Layer Stage Rule:** Never nest bordered panels inside bordered panels (`border-neutral-800` inside `border-neutral-800`). Use **one** stage panel (`SURFACE_THEMES.panel`) framing carved recessed sockets (`SURFACE_THEMES.well` / `SURFACE_THEMES.socketEmpty`) and hairline dividers (`SURFACE_THEMES.divider`).
* **Forbidden SaaS Chrome:** Do not introduce raw flat `bg-neutral-900 border-neutral-800` boxes, dashed placeholder dropzones, or ad-hoc tier color `switch` statements inside React components.

## 2. Typography & Readability Guardrails
* **Display Serif (`Lora Variable` / `font-display`):** Reserved strictly for brand titles (`LOOT SHOWCASE`), workbench/modal section titles, and pack titles (`TYPOGRAPHY_THEMES.brandTitle`, `sectionTitle`, `cardTitle`).
  * Always use `tracking-normal` and natural font proportions—never apply narrow condensed compression or wide `tracking-widest` letter gaps that cause wrappers or labels to overflow.
* **UI Sans (`Geist Variable` / `font-sans`):** Used for all buttons, tabs, filter chips, tooltips, descriptions, and badge labels (`TYPOGRAPHY_THEMES.uiLabel`, `microLabel`) with `tracking-normal`.
* **Numeric Mono (`font-mono tabular-nums`):** Used exclusively for timers, INK balances, yields, multipliers, stack counters, and drop odds (`TYPOGRAPHY_THEMES.numericValue`).

## 3. Two-Tier Design Token Architecture
* **Tier 1 (`src/index.css`):** Primitive color variables (`--color-tier-1` through `--color-tier-5`, `--color-pack-explorer`, `--color-pack-adventurer`, `--color-pack-degen`, `--color-obsidian-*`, `--color-bronze-*`, `--color-ivory`), font variables (`--font-display`, `--font-sans`), and `@layer components` surface utilities (`.reliquary-backdrop`, `.reliquary-panel`, `.reliquary-hud`, `.reliquary-well`, `.reliquary-divider`, `.reliquary-letterbox-bar`).
* **Tier 2 (`src/lib/theme.ts`):** All composite UI classes must be imported from `SURFACE_THEMES`, `CONTROL_THEMES`, `TYPOGRAPHY_THEMES`, `WORKBENCH_MOODS`, `getWorkbenchMood()`, `PACK_THEMES`, `PACK_VISUAL_THEMES`, `TIER_THEMES`, `SHAPE_THEMES`, `getTierTheme()`, or `getPackTheme()`.
* **Strict Type Imports:** Maintain `verbatimModuleSyntax` (`import { type ... }`).

## 4. Layout, Spotlight Theater & Portrait Mobile Rules
* **Desktop Split (`lg:` / `>= 1024px`):** Preserve the 50/50 asymmetric `100dvh` split for *Showcase*, *Forge*, and *Packs* so inventory scales naturally up to 165+ unique badge stacks without modal pickers.
* **Action Hub Focal Ceiling:** Constrain workbench content inside `ShowcaseView.tsx`, `Forge.tsx`, and `Gacha.tsx` to `max-w-xl` (`576px`) to maintain 1:1 visual scale parity with left-column inventory cards and prevent dead horizontal gutters.
* **Top-Anchored Workbenches:** All desktop workbenches (`ShowcaseView.tsx`, `Forge.tsx`, `Gacha.tsx`) anchor top controls (`justify-start`) consistently across tab switches and center their focal stage (`lg:flex-1`) in the remaining height without introducing inner scrollbars on 1080p+ desktop viewports.
* **Bespoke Reliquary Icons (`src/components/ui/ReliquaryIcons.tsx`):** Use custom SVG icons (`SealedPackIcon` for Packs depot, `OpenPackIcon` for Open Packs / Shrine actions, `BrandRelicIcon` for header brand mark) rather than generic `Package`/`Sparkles` icons; avoid decorative icons on compact Bias accordion headers.
* **Pack Unsealing Spotlight Theater Overlay:**
  * Opening packs (`1x` or batch `10x`/`50x`/`All`) transitions into a centered dimmed viewport Spotlight Theater so unsealing feels like a focal event on both desktop and mobile.
  * Batch reveals expand up to `max-w-3xl` on desktop so grouped badge stacks breathe cleanly; "Open Another" stays seamlessly inside the theater.
  * On landscape/desktop viewports (`>= 1024px`), subtle GPU `scaleY` letterbox bars (`.reliquary-letterbox-bar`) frame the `tapping -> bursting` ritual and retract smoothly upon `revealing -> resolved`. Disable letterbox bars on portrait viewports and under `prefers-reduced-motion: reduce`.
* **Header Breakpoints (`DashboardHeader.tsx`):** Maintain responsive 3-zone clarity across `< 560px`, `560px–1023px`, and `>= 1024px` without text collisions or overflow.
* **Portrait Mobile (`< 1024px`):**
  * Use the 5-tab Obsidian HUD bottom dock (`MobileBottomNav.tsx`) with split-workbench mode for *Showcase* and *Forge*.
  * Keep the sticky top HUD and ticker bar compact so core workbench actions remain above the fold on `375×812` and `390×844` portrait screens.
* **Dev UI Boundary:** Debug and tuning controls (such as Gacha `Curve` / `Flow` selectors) must live in `DevPanel.tsx`, never inside player-facing workbenches.

## 5. Visual Component & Touch Standards
* **Dismiss, Close & Slot Eject (`X`) Buttons:** Must always use `CONTROL_THEMES.dismissBtn` (circular crimson outline icon button).
* **Counters & Alerts:**
  * *Actionable Unclaimed Counts:* Use `CONTROL_THEMES.alertPill` (circular emerald pill).
  * *Passive Stack Counters (`xN`):* Use `CONTROL_THEMES.stackPill` positioned at `-top-1.5 -right-1`, with `pr-2` on the scroll container to prevent scrollbar clipping.
* **Zero-Scale Grid Selection Rule:** Never apply `scale-*` hover or selection transforms to cards inside `BadgesInventory.tsx`. Indicate selection strictly via `ring-2 ring-emerald-400`, outer glow shadows, and subtle inner surface tinting.
* **Disabled / Unaffordable CTAs:** Use `CONTROL_THEMES.ctaDisabled` (`bg-white/5 border border-white/10 text-neutral-400/60`) paired with a horizontal rejection shake rather than invisible opacity washing.
* **Mobile Touch Guardrails:** Maintain `36px–44px` (`h-8` to `h-10`) minimum hit targets, preserve the `> 8px` pointer-displacement guard in `BadgeCard.tsx` so thumb-scrolling never triggers accidental taps, and keep `DevPanel.tsx` anchored above `MobileBottomNav`.
