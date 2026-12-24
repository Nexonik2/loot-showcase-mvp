---
name: showcase-badge-svg
description: "Design and implement procedural SVG badge silhouettes (circle, square, triangle, hexagon, wildcard) and custom project crests for the 8 Loot ecosystem projects inside BadgeCard.tsx and src/lib/badgeVectors.ts."
---

# Procedural SVG Badge Implementation Playbook

## Objective
Replace the 3:4 rectangular card placeholder in `src/components/BadgeCard.tsx` with composable, Inkscape-parity procedural SVG badges (`5` Shape Frames x `8` Project Crests x `5` Tier Palettes) while preserving layout alignment, mobile touch guards, stack counters, and Showcase conduit masking.

## Reference Specifications
Before writing vector paths or modifying `BadgeCard.tsx`, read `.agents/skills/showcase-badge-svg/references/visual-specs.md` for:
* Exact Tier 1–5 stroke/glow/fill hex values from `src/lib/theme.ts`.
* Standardized `viewBox="0 0 100 100"` coordinate zones and `2x4` Showcase Matrix conduit masking requirements.
* Visual geometry specs for the 5 Shape Frames and 8 `LOOT_PROJECTS` crests.

## Implementation Steps
1. **Create `src/lib/badgeVectors.ts`:**
   * Export `SHAPE_VECTORS: Record<BadgeShape, { outerPath: string; innerRimPath: string; clipPath: string }>` on a `100x100` coordinate grid.
   * Export `PROJECT_CREST_VECTORS: Record<string, string[]>` containing clean, compact `<path d="..." />` definitions centered inside the safe inner zone (`x: 28..72, y: 28..72`) for all 8 `LOOT_PROJECTS` (`loot`, `realms`, `banners`, `rings`, `survivor`, `dope wars`, `codex`, `m3taloot`) plus `'wildcard'`.
   * Keep path data lightweight (`< 6 KB` total) so it ports 1:1 to the Phase 5 onchain SVG renderer contract.
2. **Build Modular `<BadgeSvg />` Component (or sub-renderer inside `BadgeCard.tsx`):**
   * **Layer 1 (Opaque Base Plate):** Render an opaque dark fill (`#0a0a0a` / `neutral-950`) clipped to the exact geometric silhouette (`circle`, `square`, `triangle`, `hexagon`, `wildcard`) so center-to-center SVG synergy conduit lines in `ShowcaseView.tsx` (`z-0`) mask cleanly at the badge's outer border.
   * **Layer 2 (Tier Tint & Inner Rim):** Apply tier-colored subtle wash, inner metallic bevel rim, and active selection glow (`getTierTheme(tier)`).
   * **Layer 3 (Project Crest & Tier Mark):** Render the centered project vector crest and subtle tier indicator (`T1`–`T5`) with crisp contrast in both active and `isDisabled` / `isSlottedOut` states.
3. **Update `src/components/BadgeCard.tsx`:**
   * Keep the outer container as an invisible `w-full aspect-square` (or uniform aspect-ratio) wrapper without rectangular card borders so CSS Grid columns, `> 8px` pointer-drag scroll protection, and hitboxes remain uniform while each badge displays its true geometric silhouette.
   * Position the inset `xN` stack pill (`-top-1.5 -right-1`) and `New` beacon pill (`-top-1.5 -left-1.5`) so they never clip against container edges or obscure the project crest.
   * Preserve all existing `BadgeCardProps` (`badge`, `tier`, `projectId`, `shape`, `count`, `isSelected`, `isSlottedOut`, `isDisabled`, `isNew`, `onClick`, `onMouseEnter`).

## Done Criteria
* All 165 badge combinations (`5 tiers x 4 shapes x 8 projects + 5 wildcards`) render cleanly with zero clipped paths or missing project crests.
* Showcase Matrix (`ShowcaseView.tsx`) synergy conduits terminate cleanly at each shaped badge's outer border without bleeding through transparent corners.
* `npm run build` succeeds with zero TypeScript (`verbatimModuleSyntax`) or Tailwind v4 errors.