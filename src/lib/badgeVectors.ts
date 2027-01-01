// src/lib/badgeVectors.ts

import type { BadgeShape } from '@/store/useShowcaseStore';

export interface CrestPathLayer {
  d: string;
  fill?: 'currentColor' | 'none';
  fillOpacity?: number;
  fillRule?: 'nonzero' | 'evenodd';
  stroke?: 'currentColor' | 'none';
  strokeWidth?: number;
  strokeOpacity?: number;
}

export interface ShapeVectorSpec {
  outerPath: string;
  innerRimPath: string;
  labelCenter: { x: number; y: number };
  labelScale: number;
  crestCenter: { x: number; y: number };
  crestScale: number;
}

export interface BadgeLabelLayout {
  lines: string[];
  fontSize: number;
}

export interface TierSvgPalette {
  stroke: string;
  strokeWidth: number;
  gradTop: string;
  gradTopOpacity: number;
  gradBottom: string;
  gradBottomOpacity: number;
  innerRim: string;
  innerRimOpacity: number;
  dropShadow: string;
  bezelLight: string;
  bezelMid: string;
  bezelDark: string;
  plateCenter: string;
  plateEdge: string;
  crestTop: string;
  crestMid: string;
  crestBottom: string;
  etchingOpacity: number;
}

/**
 * Optically area-balanced 100x100 SVG paths (~4,700-5,550 u^2 perceived mass).
 */
export const SHAPE_VECTORS: Record<BadgeShape, ShapeVectorSpec> = {
  square: {
    outerPath:
      'M 25 13 H 75 Q 87 13 87 25 V 75 Q 87 87 75 87 H 25 Q 13 87 13 75 V 25 Q 13 13 25 13 Z',
    innerRimPath:
      'M 26 17.5 H 74 Q 82.5 17.5 82.5 26 V 74 Q 82.5 82.5 74 82.5 H 26 Q 17.5 82.5 17.5 74 V 26 Q 17.5 17.5 26 17.5 Z',
    labelCenter: { x: 50, y: 50 },
    labelScale: 1.0,
    crestCenter: { x: 50, y: 50 },
    crestScale: 1.0,
  },
  circle: {
    outerPath: 'M 50 10.5 A 39.5 39.5 0 1 0 50 89.5 A 39.5 39.5 0 1 0 50 10.5 Z',
    innerRimPath: 'M 50 15 A 35 35 0 1 0 50 85 A 35 35 0 1 0 50 15 Z',
    labelCenter: { x: 50, y: 50 },
    labelScale: 1.0,
    crestCenter: { x: 50, y: 50 },
    crestScale: 1.0,
  },
  hexagon: {
    outerPath:
      'M 46.5 7 Q 50 5 53.5 7 L 85.5 25.5 Q 89 27.5 89 31.5 L 89 68.5 Q 89 72.5 85.5 74.5 L 53.5 93 Q 50 95 46.5 93 L 14.5 74.5 Q 11 72.5 11 68.5 L 11 31.5 Q 11 27.5 14.5 25.5 Z',
    innerRimPath:
      'M 47 11.7 Q 50 10 53 11.7 L 81.6 28.3 Q 84.6 30 84.6 33.5 L 84.6 66.5 Q 84.6 70 81.6 71.7 L 53 88.3 Q 50 90 47 88.3 L 18.4 71.7 Q 15.4 70 15.4 66.5 L 15.4 33.5 Q 15.4 30 18.4 28.3 Z',
    labelCenter: { x: 50, y: 50 },
    labelScale: 0.98,
    crestCenter: { x: 50, y: 50 },
    crestScale: 0.96,
  },
  triangle: {
    outerPath:
      'M 45.5 89 Q 50 95 54.5 89 Q 80 60 92.5 21.5 Q 95.5 13 86.5 12 Q 50 7 13.5 12 Q 4.5 13 7.5 21.5 Q 20 60 45.5 89 Z',
    innerRimPath:
      'M 46.1 82.9 Q 50 88.1 53.9 82.9 Q 76.1 57.7 87.0 24.2 Q 89.6 16.8 81.8 15.9 Q 50 11.5 18.2 15.9 Q 10.4 16.8 13.0 24.2 Q 23.9 57.7 46.1 82.9 Z',
    labelCenter: { x: 50, y: 39 },
    labelScale: 0.9,
    crestCenter: { x: 50, y: 42 },
    crestScale: 0.92,
  },
  wildcard: {
    outerPath:
      'M 50 4 L 61.5 22.3 L 77.6 22.4 L 77.7 38.5 L 96 50 L 77.7 61.5 L 77.6 77.6 L 61.5 77.7 L 50 96 L 38.5 77.7 L 22.4 77.6 L 22.3 61.5 L 4 50 L 22.3 38.5 L 22.4 22.4 L 38.5 22.3 Z',
    innerRimPath:
      'M 50 10.4 L 59.9 26.2 L 73.7 26.3 L 73.8 40.1 L 89.6 50 L 73.8 59.9 L 73.7 73.7 L 59.9 73.8 L 50 89.6 L 40.1 73.8 L 26.3 73.7 L 26.2 59.9 L 10.4 50 L 26.2 40.1 L 26.3 26.3 L 40.1 26.2 Z',
    labelCenter: { x: 50, y: 50 },
    labelScale: 0.86,
    crestCenter: { x: 50, y: 50 },
    crestScale: 0.84,
  },
};

/**
 * Custom SVG vector crests centered inside the 28..72 safe zone (null falls back to bold text label).
 */
export const PROJECT_ICON_VECTORS: Record<string, CrestPathLayer[] | null> = {
  realms: [
    {
      d: 'M 50 29 A 21 21 0 1 0 50 71 A 21 21 0 1 0 50 29 Z',
      fill: 'currentColor',
      fillOpacity: 0.1,
      stroke: 'currentColor',
      strokeWidth: 2.3,
    },
    {
      d: 'M 55 37 C 60 35 65 39 63 44 C 61 48 55 48 52 44 C 50 41 52 38 55 37 Z',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.9,
    },
    {
      d: 'M 31 44 C 38 39 44 43 49 48 C 54 53 62 54 70 49',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.95,
    },
    {
      d: 'M 31 54 C 40 50 48 55 55 60 C 60 63 65 62 69 58',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.95,
    },
    {
      d: 'M 38 60 C 42 57 48 59 50 63 C 51 66 46 68 41 67 C 37 66 35 62 38 60 Z',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.9,
    },
  ],
  treasure: [
    {
      d: 'M 50 28 L 66 38 V 62 L 50 72 L 34 62 V 38 Z',
      fill: 'currentColor',
      fillOpacity: 0.15,
      stroke: 'currentColor',
      strokeWidth: 2.25,
    },
    {
      d: 'M 50 28 V 36 M 66 38 L 59 43 M 34 38 L 41 43 M 50 72 V 64 M 66 62 L 59 57 M 34 62 L 41 57',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeOpacity: 0.78,
    },
    {
      d: 'M 50 39 L 53.2 46.8 L 61 50 L 53.2 53.2 L 50 61 L 46.8 53.2 L 39 50 L 46.8 46.8 Z',
      fill: 'currentColor',
      stroke: 'none',
    },
  ],
  'dope wars': [
    {
      d: 'M 32 30 H 35 V 33 H 32 Z M 29 33 H 32 V 45 H 29 Z M 32 45 H 35 V 42 H 38 V 39 H 41 V 36 H 50 V 39 H 53 V 42 H 56 V 30 H 59 V 33 H 62 V 36 H 65 V 33 H 68 V 30 H 71 V 48 H 68 V 54 H 65 V 66 H 68 V 69 H 59 V 57 H 56 V 54 H 53 V 51 H 44 V 54 H 41 V 66 H 44 V 69 H 35 V 54 H 32 Z M 59 39 H 62 V 42 H 59 Z M 65 39 H 68 V 42 H 65 Z',
      fill: 'currentColor',
      fillRule: 'evenodd',
      stroke: 'none',
    },
  ],
  'adventure gold': [
    {
      d: 'M 50 29 A 21 21 0 1 0 50 71 A 21 21 0 1 0 50 29 Z',
      fill: 'currentColor',
      fillOpacity: 0.16,
      stroke: 'currentColor',
      strokeWidth: 2.4,
    },
    {
      d: 'M 50 33.5 A 16.5 16.5 0 1 0 50 66.5 A 16.5 16.5 0 1 0 50 33.5 Z',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.1,
      strokeOpacity: 0.55,
    },
    {
      d: 'M 50 35.5 L 51.3 38 L 53.8 39.3 L 51.3 40.6 L 50 43.1 L 48.7 40.6 L 46.2 39.3 L 48.7 38 Z M 50 56.9 L 51.3 59.4 L 53.8 60.7 L 51.3 62 L 50 64.5 L 48.7 62 L 46.2 60.7 L 48.7 59.4 Z',
      fill: 'currentColor',
      stroke: 'none',
    },
    {
      d: 'M 36.8 54.2 L 39.6 45.8 L 42.4 54.2 M 37.8 51.6 H 41.4 M 49.4 47.6 C 48.8 46.3 47.8 45.8 46.7 45.8 C 45.0 45.8 44.1 47.6 44.1 50 C 44.1 52.4 45.0 54.2 46.9 54.2 C 48.4 54.2 49.5 53.2 49.5 51.7 V 50.2 H 47.0 M 51.9 45.8 V 54.2 H 56.1 M 58.1 45.8 V 54.2 H 60.4 C 62.4 54.2 63.4 52.6 63.4 50 C 63.4 47.4 62.4 45.8 60.4 45.8 Z',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2.15,
    },
  ],
  bibliotheca: [
    {
      d: 'M 50 38 C 44 34 36 33 30 36 V 63 C 36 60 44 61 50 65 Z',
      fill: 'currentColor',
      fillOpacity: 0.16,
      stroke: 'currentColor',
      strokeWidth: 2.2,
    },
    {
      d: 'M 50 38 C 56 34 64 33 70 36 V 63 C 64 60 56 61 50 65 Z',
      fill: 'currentColor',
      fillOpacity: 0.16,
      stroke: 'currentColor',
      strokeWidth: 2.2,
    },
    {
      d: 'M 50 38 V 66 M 33 65 C 39 63 45 64 50 67 C 55 64 61 63 67 65',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2.1,
    },
    {
      d: 'M 35 44 C 39 42.5 43 43 46 45 M 35 51 C 39 49.5 43 50 46 52 M 65 44 C 61 42.5 57 43 54 45 M 65 51 C 61 49.5 57 50 54 52',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.85,
      strokeOpacity: 0.9,
    },
  ],
  'genesis project': [
    {
      d: 'M 50 28 L 59 47 L 50 72 L 41 47 Z',
      fill: 'currentColor',
      fillOpacity: 0.22,
      stroke: 'currentColor',
      strokeWidth: 2.2,
    },
    {
      d: 'M 50 36 L 54.5 47 L 50 61 L 45.5 47 Z',
      fill: 'currentColor',
      fillOpacity: 0.85,
      stroke: 'none',
    },
    {
      d: 'M 36 37 C 30 44 30 56 36 63 M 64 37 C 70 44 70 56 64 63',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.9,
      strokeOpacity: 0.8,
    },
  ],
  'the crypt': [
    {
      d: 'M 36 53 C 29 48 29 39 36 35 C 39 33 41 31 39 28 M 60 58 C 66 59 71 63 67 68 C 64 71 59 71 56 69',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2.3,
      strokeOpacity: 0.72,
    },
    {
      d: 'M 50 34 C 59 34 65 40 65 48 C 65 52 63 55 61 57 V 62 H 57 V 59 H 55 V 63 H 51 V 59 H 49 V 63 H 44 V 57 C 39 55 36 51 36 46 C 36 39 42 34 50 34 Z M 42.9 46 A 3.6 4 0 1 0 50.1 46 A 3.6 4 0 1 0 42.9 46 Z M 56.1 46 A 3.1 3.8 0 1 0 62.3 46 A 3.1 3.8 0 1 0 56.1 46 Z M 53.6 50.5 L 55.6 55.2 H 51.6 Z',
      fill: 'currentColor',
      fillRule: 'evenodd',
      stroke: 'none',
    },
  ],
  'loot dungeon': [
    {
      d: 'M 34 70 V 47 C 34 37 41 31 50 29 C 59 31 66 37 66 47 V 70 Z',
      fill: 'currentColor',
      fillOpacity: 0.14,
      stroke: 'currentColor',
      strokeWidth: 2.3,
    },
    {
      d: 'M 31 70 H 69',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2.4,
    },
    {
      d: 'M 42 35 V 63 M 50 31 V 64 M 58 35 V 63',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2.0,
    },
    {
      d: 'M 36 45 H 64 M 35 55 H 65',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.95,
      strokeOpacity: 0.9,
    },
  ],
  banners: [
    {
      d: 'M 31 28 H 69',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2.4,
    },
    {
      d: 'M 35 28 H 65 V 73 L 50 61 L 35 73 Z',
      fill: 'currentColor',
      fillOpacity: 0.16,
      stroke: 'currentColor',
      strokeWidth: 2.2,
    },
    {
      d: 'M 35 28 H 65 V 37 H 60 V 34 H 56 V 37 H 52 V 34 H 48 V 37 H 44 V 34 H 40 V 37 H 35 Z',
      fill: 'currentColor',
      stroke: 'none',
    },
    {
      d: 'M 50 43 L 56 49.5 L 50 56 L 44 49.5 Z',
      fill: 'currentColor',
      fillOpacity: 0.92,
      stroke: 'none',
    },
  ],
  'loot survivor': [
    {
      d: 'M 37 28 H 63 V 33 H 67 V 60 H 57 V 72 H 43 V 60 H 33 V 33 H 37 Z M 39 42 H 47 V 53 H 39 Z M 53 42 H 61 V 53 H 53 Z M 46 53 H 54 V 60 H 46 Z',
      fill: 'currentColor',
      fillRule: 'evenodd',
      stroke: 'none',
    },
  ],
  'loot characters': [
    {
      d: 'M 50 29 C 60 29 66 35 66 44 V 59 L 50 71 L 34 59 V 44 C 34 35 40 29 50 29 Z M 39 45 H 61 V 49 H 52 V 63 H 48 V 49 H 39 Z',
      fill: 'currentColor',
      fillRule: 'evenodd',
      stroke: 'none',
    },
    {
      d: 'M 50 26 V 31',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2.4,
    },
  ],
  explorers: [
    {
      d: 'M 50 27 A 3.5 3.5 0 1 0 50 34 A 3.5 3.5 0 1 0 50 27 Z',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
    },
    {
      d: 'M 39 39 L 50 34 L 61 39 Z M 38 66 H 62 L 59 71 H 41 Z',
      fill: 'currentColor',
      fillOpacity: 0.3,
      stroke: 'currentColor',
      strokeWidth: 2,
    },
    {
      d: 'M 41 39 L 39 66 M 59 39 L 61 66',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2.1,
    },
    {
      d: 'M 50 45 C 53.5 50 55 54 54 57.5 C 53 60.5 47 60.5 46 57.5 C 45 54 46.5 50 50 45 Z',
      fill: 'currentColor',
      stroke: 'none',
    },
  ],
  hyperloot: [
    {
      d: 'M 28.5 42.5 L 33 47 L 38.5 37 L 43.5 45 L 50 32 L 56.5 45 L 61.5 37 L 67 47 L 71.5 42.5 C 73.5 51.5 73.5 59 67 64 Q 50 71 33 64 C 26.5 59 26.5 51.5 28.5 42.5 Z M 33.5 56.5 C 33.5 51.5 66.5 51.5 66.5 56.5 C 66.5 62 59 64 50 64 C 41 64 33.5 62 33.5 56.5 Z',
      fill: 'currentColor',
      fillOpacity: 0.2,
      fillRule: 'evenodd',
      stroke: 'currentColor',
      strokeWidth: 2.2,
    },
    {
      d: 'M 50 33.5 V 47.5 M 38.5 38.5 L 40.5 47 M 61.5 38.5 L 59.5 47 M 33 50.5 Q 50 48 67 50.5',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.5,
      strokeOpacity: 0.8,
    },
    {
      d: 'M 22 36.5 L 25.5 33.5 L 27.5 38 L 24 41 Z M 78 36.5 L 74.5 33.5 L 72.5 38 L 76 41 Z',
      fill: 'currentColor',
      stroke: 'none',
    },
  ],
  'ability score': [
    {
      d: 'M 50 29 L 68 39.5 V 60.5 L 50 71 L 32 60.5 V 39.5 Z',
      fill: 'currentColor',
      fillOpacity: 0.15,
      stroke: 'currentColor',
      strokeWidth: 2.25,
    },
    {
      d: 'M 50 38 L 61.5 57.5 H 38.5 Z',
      fill: 'currentColor',
      fillOpacity: 0.18,
      stroke: 'currentColor',
      strokeWidth: 2.0,
    },
    {
      d: 'M 50 29 V 38 M 68 39.5 L 50 38 M 32 39.5 L 50 38 M 68 39.5 L 61.5 57.5 M 32 39.5 L 38.5 57.5 M 68 60.5 L 61.5 57.5 M 32 60.5 L 38.5 57.5 M 50 71 L 61.5 57.5 M 50 71 L 38.5 57.5',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.75,
      strokeOpacity: 0.82,
    },
  ],
  'loot alliance': [
    {
      d: 'M 42.5 37.5 A 12.5 12.5 0 1 0 42.5 62.5 A 12.5 12.5 0 1 0 42.5 37.5 Z',
      fill: 'currentColor',
      fillOpacity: 0.1,
      stroke: 'currentColor',
      strokeWidth: 2.35,
    },
    {
      d: 'M 57.5 37.5 A 12.5 12.5 0 1 0 57.5 62.5 A 12.5 12.5 0 1 0 57.5 37.5 Z',
      fill: 'currentColor',
      fillOpacity: 0.1,
      stroke: 'currentColor',
      strokeWidth: 2.35,
    },
    {
      d: 'M 50 45 L 53.5 50 L 50 55 L 46.5 50 Z',
      fill: 'currentColor',
      stroke: 'none',
    },
    {
      d: 'M 44 33 L 50 29 L 56 33 M 44 67 L 50 71 L 56 67',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2.0,
      strokeOpacity: 0.86,
    },
  ],
  lootwatcher: [
    {
      d: 'M 28 50 Q 50 33 72 50 Q 50 67 28 50 Z',
      fill: 'currentColor',
      fillOpacity: 0.15,
      stroke: 'currentColor',
      strokeWidth: 2.3,
    },
    {
      d: 'M 50 41 A 9 9 0 1 0 50 59 A 9 9 0 1 0 50 41 Z',
      fill: 'currentColor',
      fillOpacity: 0.2,
      stroke: 'currentColor',
      strokeWidth: 2,
    },
    {
      d: 'M 50 44.5 L 53 50 L 50 55.5 L 47 50 Z',
      fill: 'currentColor',
      stroke: 'none',
    },
    {
      d: 'M 50 31 V 35 M 39 34 L 41 37.5 M 61 34 L 59 37.5',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeOpacity: 0.8,
    },
  ],
  wildcard: [
    {
      d: 'M 50 30 L 55 45 L 70 50 L 55 55 L 50 70 L 45 55 L 30 50 L 45 45 Z',
      fill: 'currentColor',
      fillOpacity: 0.22,
      stroke: 'currentColor',
      strokeWidth: 2.1,
    },
    {
      d: 'M 50 42 L 58 50 L 50 58 L 42 50 Z',
      fill: 'currentColor',
      stroke: 'none',
    },
  ],
};

const CANONICAL_LABEL_LAYOUTS: Record<string, BadgeLabelLayout> = {
  realms: { lines: ['REALMS'], fontSize: 12.5 },
  treasure: { lines: ['TREASURE'], fontSize: 11 },
  'dope wars': { lines: ['DOPE', 'WARS'], fontSize: 12.5 },
  'adventure gold': { lines: ['ADVENTURE', 'GOLD'], fontSize: 9.8 },
  bibliotheca: { lines: ['BIBLIOTHECA'], fontSize: 8.6 },
  'genesis project': { lines: ['GENESIS', 'PROJECT'], fontSize: 10.5 },
  'the crypt': { lines: ['THE', 'CRYPT'], fontSize: 12 },
  'loot dungeon': { lines: ['LOOT', 'DUNGEON'], fontSize: 10.5 },
  banners: { lines: ['BANNERS'], fontSize: 11.5 },
  'loot survivor': { lines: ['LOOT', 'SURVIVOR'], fontSize: 10.2 },
  'loot characters': { lines: ['LOOT', 'CHARACTERS'], fontSize: 9 },
  explorers: { lines: ['EXPLORERS'], fontSize: 10 },
  hyperloot: { lines: ['HYPERLOOT'], fontSize: 10.2 },
  'ability score': { lines: ['ABILITY', 'SCORE'], fontSize: 10.8 },
  'loot alliance': { lines: ['LOOT', 'ALLIANCE'], fontSize: 10.2 },
  lootwatcher: { lines: ['LOOT', 'WATCHER'], fontSize: 10.5 },
  wildcard: { lines: ['WILD', 'CARD'], fontSize: 11 },
};

export function getBadgeLabelLayout(
  projectId?: string,
  shape: BadgeShape = 'hexagon'
): BadgeLabelLayout {
  const normalized = (projectId || '').trim().toLowerCase();
  const shapeSpec = SHAPE_VECTORS[shape] ?? SHAPE_VECTORS.hexagon;

  const preset = CANONICAL_LABEL_LAYOUTS[normalized];
  if (preset) {
    return {
      lines: preset.lines,
      fontSize: Number((preset.fontSize * shapeSpec.labelScale).toFixed(2)),
    };
  }

  // Graceful fallback for any legacy/unknown projectId
  if (!normalized) {
    return {
      lines: shape === 'wildcard' ? ['WILD', 'CARD'] : ['BADGE'],
      fontSize: Number((11 * shapeSpec.labelScale).toFixed(2)),
    };
  }

  const words = normalized.toUpperCase().split(/\s+/).filter(Boolean);
  const lines =
    words.length <= 1
      ? [words[0] ?? 'BADGE']
      : [words[0], words.slice(1).join(' ')];

  const maxLen = Math.max(...lines.map((line) => line.length));
  const baseSize =
    maxLen <= 6 ? 12.5 : maxLen <= 8 ? 11 : maxLen <= 10 ? 9.6 : 8.4;

  return {
    lines,
    fontSize: Number((baseSize * shapeSpec.labelScale).toFixed(2)),
  };
}

const TIER_SVG_PALETTES: Record<number, TierSvgPalette> = {
  1: {
    stroke: '#facc15',
    strokeWidth: 3,
    gradTop: '#facc15',
    gradTopOpacity: 0.32,
    gradBottom: '#a16207',
    gradBottomOpacity: 0.16,
    innerRim: '#fef08a',
    innerRimOpacity: 0.55,
    dropShadow: 'drop-shadow(0 0 8px rgba(250,204,21,0.45))',
    bezelLight: '#fef9c3',
    bezelMid: '#eab308',
    bezelDark: '#854d0e',
    plateCenter: '#452806',
    plateEdge: '#120b03',
    crestTop: '#fffef0',
    crestMid: '#fde047',
    crestBottom: '#a16207',
    etchingOpacity: 0.22,
  },
  2: {
    stroke: '#c084fc',
    strokeWidth: 2.8,
    gradTop: '#c084fc',
    gradTopOpacity: 0.3,
    gradBottom: '#6b21a8',
    gradBottomOpacity: 0.16,
    innerRim: '#e9d5ff',
    innerRimOpacity: 0.48,
    dropShadow: 'drop-shadow(0 0 7px rgba(192,132,252,0.4))',
    bezelLight: '#f3e8ff',
    bezelMid: '#a855f7',
    bezelDark: '#581c87',
    plateCenter: '#331152',
    plateEdge: '#0d0614',
    crestTop: '#ffffff',
    crestMid: '#e9d5ff',
    crestBottom: '#8c5cc8',
    etchingOpacity: 0.16,
  },
  3: {
    stroke: '#60a5fa',
    strokeWidth: 2.6,
    gradTop: '#60a5fa',
    gradTopOpacity: 0.28,
    gradBottom: '#1d4ed8',
    gradBottomOpacity: 0.14,
    innerRim: '#bfdbfe',
    innerRimOpacity: 0.4,
    dropShadow: 'drop-shadow(0 0 5px rgba(96,165,250,0.3))',
    bezelLight: '#dbeafe',
    bezelMid: '#3b82f6',
    bezelDark: '#1e3a8a',
    plateCenter: '#132854',
    plateEdge: '#060c18',
    crestTop: '#ffffff',
    crestMid: '#dbeafe',
    crestBottom: '#5785cc',
    etchingOpacity: 0.11,
  },
  4: {
    stroke: '#34d399',
    strokeWidth: 2.5,
    gradTop: '#34d399',
    gradTopOpacity: 0.25,
    gradBottom: '#047857',
    gradBottomOpacity: 0.13,
    innerRim: '#a7f3d0',
    innerRimOpacity: 0.35,
    dropShadow: 'none',
    bezelLight: '#d1fae5',
    bezelMid: '#10b981',
    bezelDark: '#065f46',
    plateCenter: '#083a2c',
    plateEdge: '#04120e',
    crestTop: '#ffffff',
    crestMid: '#d1fae5',
    crestBottom: '#52a37e',
    etchingOpacity: 0,
  },
  5: {
    stroke: '#8a8a8a',
    strokeWidth: 2.3,
    gradTop: '#737373',
    gradTopOpacity: 0.18,
    gradBottom: '#262626',
    gradBottomOpacity: 0.12,
    innerRim: '#a3a3a3',
    innerRimOpacity: 0.22,
    dropShadow: 'none',
    bezelLight: '#e4e4e7',
    bezelMid: '#71717a',
    bezelDark: '#3f3f46',
    plateCenter: '#232329',
    plateEdge: '#0a0a0d',
    crestTop: '#ffffff',
    crestMid: '#d4d4d8',
    crestBottom: '#6a6a75',
    etchingOpacity: 0,
  },
};

export function getTierSvgPalette(tier: number): TierSvgPalette {
  return TIER_SVG_PALETTES[tier] ?? TIER_SVG_PALETTES[5];
}

const PROJECT_DISPLAY_NAMES: Record<string, string> = {
  hyperloot: 'HyperLoot',
  lootwatcher: 'LootWatcher',
  wildcard: 'Wildcard',
};

export function formatBadgeProjectName(projectId?: string, isWildcard?: boolean): string {
  if (isWildcard) return 'Wildcard';
  const normalized = (projectId || '').trim().toLowerCase();
  if (!normalized) return 'Badge';
  if (PROJECT_DISPLAY_NAMES[normalized]) return PROJECT_DISPLAY_NAMES[normalized];
  return normalized
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}
