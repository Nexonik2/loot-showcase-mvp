// src/components/gacha/gachaRarity.ts

import type { Badge } from '@/store/useShowcaseStore';

export type RevealRarityLevel = 'common' | 'uncommon' | 'rare' | 'epic' | 'wildcard';

export function getBadgeExcitementRank(badge: Badge): number {
  const isWild = badge.projectId === 'wildcard' || badge.shape === 'wildcard';
  if (isWild) {
    if (badge.tier <= 1) return 75;
    if (badge.tier === 2) return 62;
    if (badge.tier === 3) return 60;
    if (badge.tier === 4) return 42;
    return 40;
  }

  if (badge.tier <= 1) return 70;
  if (badge.tier === 2) return 50;
  if (badge.tier === 3) return 30;
  if (badge.tier === 4) return 20;
  return 10;
}

export function getBadgeRarityLevel(badge: Badge): RevealRarityLevel {
  const isWild = badge.projectId === 'wildcard' || badge.shape === 'wildcard';
  if (isWild) return 'wildcard';
  if (badge.tier <= 2) return 'epic';
  if (badge.tier === 3) return 'rare';
  if (badge.tier === 4) return 'uncommon';
  return 'common';
}

export function getBestPullSummary(badges: Badge[]): {
  level: RevealRarityLevel;
  bestTier: number;
  hasWildcard: boolean;
  isHighHit: boolean;
} {
  if (badges.length === 0) {
    return { level: 'common', bestTier: 5, hasWildcard: false, isHighHit: false };
  }

  let bestBadge = badges[0];
  let bestRank = getBadgeExcitementRank(badges[0]);
  let lowestTier = badges[0].tier;
  let hasWildcard = badges[0].projectId === 'wildcard' || badges[0].shape === 'wildcard';

  for (let i = 1; i < badges.length; i++) {
    const b = badges[i];
    const rank = getBadgeExcitementRank(b);
    if (rank > bestRank) {
      bestRank = rank;
      bestBadge = b;
    }
    if (b.tier < lowestTier) lowestTier = b.tier;
    if (b.projectId === 'wildcard' || b.shape === 'wildcard') hasWildcard = true;
  }

  const level = getBadgeRarityLevel(bestBadge);
  return {
    level,
    bestTier: lowestTier,
    hasWildcard,
    isHighHit: level === 'epic' || level === 'wildcard',
  };
}

export interface RarityFxPalette {
  core: string;
  accent: string;
  glow: string;
  shockwave: string;
  particles: string[];
  desktopCount: number;
  mobileCount: number;
  doubleShockwave: boolean;
}

export const RARITY_FX_PALETTES: Record<RevealRarityLevel, RarityFxPalette> = {
  common: {
    core: '#ffffff',
    accent: '#cbd5e1',
    glow: 'rgba(203, 213, 225, 0.28)',
    shockwave: '#e4e4e7',
    particles: ['#d4d4d8', '#e4e4e7', '#f4f4f5', '#ffffff'],
    desktopCount: 68,
    mobileCount: 42,
    doubleShockwave: false,
  },
  uncommon: {
    core: '#d1fae5',
    accent: '#34d399',
    glow: 'rgba(52, 211, 153, 0.42)',
    shockwave: '#6ee7b7',
    particles: ['#10b981', '#34d399', '#6ee7b7', '#a7f3d0', '#ffffff'],
    desktopCount: 98,
    mobileCount: 60,
    doubleShockwave: false,
  },
  rare: {
    core: '#dbeafe',
    accent: '#60a5fa',
    glow: 'rgba(96, 165, 250, 0.46)',
    shockwave: '#93c5fd',
    particles: ['#3b82f6', '#60a5fa', '#93c5fd', '#bfdbfe', '#ffffff'],
    desktopCount: 128,
    mobileCount: 76,
    doubleShockwave: false,
  },
  epic: {
    core: '#f3e8ff',
    accent: '#c084fc',
    glow: 'rgba(192, 132, 252, 0.52)',
    shockwave: '#e879f9',
    particles: ['#a855f7', '#c084fc', '#e879f9', '#f3e8ff', '#ffffff'],
    desktopCount: 165,
    mobileCount: 96,
    doubleShockwave: true,
  },
  wildcard: {
    core: '#fef9c3',
    accent: '#facc15',
    glow: 'rgba(250, 204, 21, 0.56)',
    shockwave: '#fde047',
    particles: ['#eab308', '#facc15', '#fde047', '#fef08a', '#ffffff'],
    desktopCount: 185,
    mobileCount: 108,
    doubleShockwave: true,
  },
};
