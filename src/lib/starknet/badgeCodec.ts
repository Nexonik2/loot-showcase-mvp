// src/lib/starknet/badgeCodec.ts

import {
  LOOT_PROJECTS,
  STANDARD_SHAPES,
  type Badge,
  type BadgeShape,
  type PackType,
} from '@/store/useShowcaseStore';

export const NONE_BIAS = 255;

export interface RawShowcaseSlot {
  tier: bigint | number | string;
  project: bigint | number | string;
  shape: bigint | number | string;
}

export interface RawShowcaseGrid {
  slot1: RawShowcaseSlot;
  slot2: RawShowcaseSlot;
  slot3: RawShowcaseSlot;
  slot4: RawShowcaseSlot;
  slot5: RawShowcaseSlot;
  slot6: RawShowcaseSlot;
  slot7: RawShowcaseSlot;
  slot8: RawShowcaseSlot;
}

export function isWildcardBadge(badge: Pick<Badge, 'projectId' | 'shape'>): boolean {
  return badge.projectId.toLowerCase() === 'wildcard' || badge.shape === 'wildcard';
}

export function encodeBadgeId(tier: number, projectId: string, shape: BadgeShape): number {
  if (tier < 1 || tier > 5) {
    throw new Error(`Invalid badge tier: ${tier}`);
  }
  if (projectId.toLowerCase() === 'wildcard' || shape === 'wildcard') {
    return 320 + (tier - 1);
  }
  const projectIdx = (LOOT_PROJECTS as readonly string[]).indexOf(projectId.toLowerCase());
  if (projectIdx < 0) {
    throw new Error(`Unknown Loot project: ${projectId}`);
  }
  const shapeIdx = STANDARD_SHAPES.indexOf(shape);
  if (shapeIdx < 0 || shapeIdx >= 4) {
    throw new Error(`Invalid badge shape: ${shape}`);
  }
  return (tier - 1) * 64 + projectIdx * 4 + shapeIdx;
}

export function decodeBadgeId(badgeId: number): {
  tier: number;
  projectId: string;
  shape: BadgeShape;
} {
  if (badgeId < 0 || badgeId >= 325) {
    throw new Error(`Invalid badge ID: ${badgeId}`);
  }
  if (badgeId >= 320) {
    return {
      tier: badgeId - 320 + 1,
      projectId: 'wildcard',
      shape: 'wildcard',
    };
  }
  const tier = Math.floor(badgeId / 64) + 1;
  const rem = badgeId % 64;
  const projectIdx = Math.floor(rem / 4);
  const shapeIdx = rem % 4;
  return {
    tier,
    projectId: LOOT_PROJECTS[projectIdx] ?? 'realms',
    shape: STANDARD_SHAPES[shapeIdx] ?? 'circle',
  };
}

export function packTypeToUint8(packType: PackType): 0 | 1 | 2 {
  if (packType === 'explorer') return 0;
  if (packType === 'adventurer') return 1;
  return 2;
}

export function biasToUint8(
  packType: PackType,
  affiliation?: { shape?: BadgeShape; projectId?: string }
): number {
  if (!affiliation) return NONE_BIAS;
  if (packType === 'explorer' && affiliation.shape) {
    const idx = STANDARD_SHAPES.indexOf(affiliation.shape);
    return idx >= 0 && idx < 4 ? idx : NONE_BIAS;
  }
  if ((packType === 'degen' || packType === 'adventurer') && affiliation.projectId) {
    const idx = (LOOT_PROJECTS as readonly string[]).indexOf(affiliation.projectId.toLowerCase());
    return idx >= 0 && idx < 16 ? idx : NONE_BIAS;
  }
  return NONE_BIAS;
}

export function expandBalancesToBadgeRecord(
  balances: ReadonlyArray<{ id: number; count: number }>
): Record<string, Badge> {
  const out: Record<string, Badge> = {};
  for (const { id, count } of balances) {
    if (count <= 0 || id < 0 || id >= 325) continue;
    const decoded = decodeBadgeId(id);
    for (let k = 0; k < count; k += 1) {
      const key = `onchain-${id}-${k}`;
      out[key] = {
        id: key,
        tier: decoded.tier,
        projectId: decoded.projectId,
        shape: decoded.shape,
      };
    }
  }
  return out;
}

export function unpackShowcaseSlots(grid: RawShowcaseGrid): Record<number, Badge | null> {
  const rawSlots: ReadonlyArray<RawShowcaseSlot> = [
    grid.slot1,
    grid.slot2,
    grid.slot3,
    grid.slot4,
    grid.slot5,
    grid.slot6,
    grid.slot7,
    grid.slot8,
  ];
  const slots: Record<number, Badge | null> = {
    1: null,
    2: null,
    3: null,
    4: null,
    5: null,
    6: null,
    7: null,
    8: null,
  };
  rawSlots.forEach((raw, idx) => {
    const slotNum = idx + 1;
    const tier = Number(raw?.tier ?? 0);
    if (tier >= 1 && tier <= 5) {
      const projIdx = Number(raw.project ?? 0);
      const shapeIdx = Number(raw.shape ?? 0);
      slots[slotNum] = {
        id: `inscribed-${slotNum}`,
        tier,
        projectId: LOOT_PROJECTS[projIdx] ?? 'realms',
        shape: STANDARD_SHAPES[shapeIdx] ?? 'circle',
      };
    }
  });
  return slots;
}

export function unpackClaimedCalendarDays(mask: bigint): number[] {
  const days: number[] = [];
  for (let i = 0; i < 40; i += 1) {
    if (((mask >> BigInt(i)) & 1n) === 1n) {
      days.push(i + 1);
    }
  }
  return days;
}
