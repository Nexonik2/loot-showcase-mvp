# Procedural Badge SVG Visual Specifications

## 1. Coordinate Grid & Layer Architecture (`viewBox="0 0 100 100"`)
* **Outer Frame Zone (`x: 6..94, y: 6..94`):** Reserved for the 5 geometric shape silhouettes.
* **Safe Crest Zone (`x: 30..70, y: 28..68`):** Reserved for the 8 project crests so every crest fits comfortably inside every shape (including the narrower apex of `triangle`).
* **Tier Label Zone (`x: 50, y: 82`):** Compact typographic or Roman/pip tier badge anchored near the lower frame edge.
* **Layer Stack (Bottom to Top):**
  1. **Base Plate:** Solid `#09090b` (`neutral-950`) path matching the shape's outer boundary. Must be `100%` opaque to mask `ShowcaseView.tsx` orthogonal conduit lines (`z-0`) behind inscribed badges (`z-10`).
  2. **Surface Wash & Stroke:** Tier-tinted translucent fill (`10%–14%` opacity) + `2.5px` outer stroke (`stroke` from `TIER_THEMES`) + `1px` inner chamfer ring.
  3. **Project Crest:** Centered crisp vector mark (`fill="currentColor"` or `stroke="currentColor"`, `strokeWidth="2"`, `strokeLinecap="round"`, `strokeLinejoin="round"`).
  4. **Selection / New Overlay:** When `isSelected`, render an outer `#34d399` (`emerald-400`) halo stroke without scaling the card container.

## 2. Tier Color Palette (`src/lib/theme.ts` Parity)
| Tier | Rarity | Primary Stroke (`stroke`) | Glow RGBA (`glowColor`) | Muted / Disabled State |
| :--- | :--- | :--- | :--- | :--- |
| **T1** | Legendary | `#facc15` (Yellow 400) | `rgba(250, 204, 21, 0.45)` | Desaturated `#ca8a04` at `35%` opacity |
| **T2** | Epic | `#c084fc` (Purple 400) | `rgba(192, 132, 252, 0.45)` | Desaturated `#9333ea` at `35%` opacity |
| **T3** | Rare | `#60a5fa` (Blue 400) | `rgba(96, 165, 250, 0.45)` | Desaturated `#2563eb` at `35%` opacity |
| **T4** | Uncommon | `#34d399` (Emerald 400) | `rgba(52, 211, 153, 0.45)` | Desaturated `#059669` at `35%` opacity |
| **T5** | Common | `#a3a3a3` (Neutral 400) | `rgba(163, 163, 163, 0.35)` | `#525252` at `35%` opacity |

## 3. Five Shape Silhouettes (`100x100` Grid)
* **`circle`:** Concentric medallion (`cx="50" cy="50" r="43"`) with subtle cardinal tick notches at 12, 3, 6, and 9 o'clock.
* **`square`:** Chamfered/beveled tactical plate (`x="10" y="10" width="80" height="80" rx="12"`) with corner rivet accents.
* **`triangle`:** Equilateral upward shield (`M 50 8 L 92 84 L 8 84 Z` with `strokeLinejoin="round"`). Shift crest center slightly downward (`cy="54"`) to balance visual weight.
* **`hexagon`:** Flat-top or pointy-top arcane crest (`M 50 6 L 89 28 L 89 72 L 50 94 L 11 72 L 11 28 Z`).
* **`wildcard`:** 8-point celestial compass star (`M 50 5 L 61 36 L 95 50 L 61 64 L 50 95 L 39 64 L 5 50 L 39 36 Z`) with subtle prismatic inner facets.

## 4. Eight Canonical Project Crests (`LOOT_PROJECTS`)
* **`loot`:** Classic minimalist Greatsword / Crossed Blades & Bag silhouette (homage to OG white-on-black Loot).
* **`realms`:** Twin-turreted Citadel / Fortress crown with battlements.
* **`banners`:** Heraldic swallowtail War Standard / Pennant hung from a crossbar.
* **`rings`:** Interlocking Signet / Arcane Band with a faceted bezel gemstone.
* **`survivor`:** Skull-and-Torch or Adventurer's Compass / Crossed Daggers (Loot Survivor roguelike motif).
* **`dope wars`:** Crowned Hustler's Medallion / Stylized Dollar-Leaf emblem.
* **`codex`:** Open Arcane Tome / Grimoire with radiating glyph lines.
* **`m3taloot`:** 3D Isometric Cube / VR Visor wireframe lattice (open metaverse interoperability motif).