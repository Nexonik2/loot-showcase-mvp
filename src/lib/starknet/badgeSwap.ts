// src/lib/starknet/badgeSwap.ts

import {
  LOOT_PROJECTS,
  STANDARD_SHAPES,
  type Badge,
  type BadgeShape,
} from '@/store/useShowcaseStore';
import { decodeBadgeId, encodeBadgeId } from './badgeCodec';

export const ANY_FILTER = 255;
export const WILDCARD_PROJECT = 16;
export const WILDCARD_SHAPE = 4;
export const MAX_WANT_RULES = 4;
export const MAX_OPEN_ORDERS_PER_USER = 20;
export const MAX_ORDER_QTY = 1000;
export const MAX_ORDER_DURATION_SECS = 14 * 86400;

export const ORDER_STATUS_NONE = 0;
export const ORDER_STATUS_OPEN = 1;
export const ORDER_STATUS_FILLED = 2;
export const ORDER_STATUS_CANCELLED = 3;

export const ORDER_DURATION_PRESETS: ReadonlyArray<{ label: string; seconds: number }> = [
  { label: '6h', seconds: 6 * 3600 },
  { label: '24h', seconds: 24 * 3600 },
  { label: '3d', seconds: 3 * 86400 },
  { label: '7d', seconds: 7 * 86400 },
];

export interface WantRule {
  tier: number; // 1..5 or ANY_FILTER (255)
  project: number; // 0..15, WILDCARD_PROJECT (16), or ANY_FILTER (255)
  shape: number; // 0..3, WILDCARD_SHAPE (4), or ANY_FILTER (255)
}

export interface SwapOrder {
  orderId: number;
  maker: string;
  taker: string; // '0x0' / normalized zero = Public Board; non-zero = Direct OTC
  offerBadgeId: number;
  offerQty: number;
  wantQty: number;
  wantRules: WantRule[];
  expiry: number; // unix seconds
  status: number; // 0=NONE, 1=OPEN, 2=FILLED, 3=CANCELLED
  isFillable: boolean;
  source?: 'sepolia' | 'sandbox';
}

export function normalizeStarknetAddress(addr?: string | null): string {
  if (!addr) return '0x0';
  const trimmed = addr.trim();
  if (!/^0x[0-9a-fA-F]+$/.test(trimmed)) return trimmed.toLowerCase();
  return `0x${BigInt(trimmed).toString(16)}`;
}

export function isZeroAddress(addr?: string | null): boolean {
  if (!addr) return true;
  const trimmed = addr.trim();
  if (!/^0x[0-9a-fA-F]+$/.test(trimmed)) return false;
  return BigInt(trimmed) === 0n;
}

export function addressesEqual(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const normA = normalizeStarknetAddress(a);
  const normB = normalizeStarknetAddress(b);
  return normA === normB;
}

export function isValidStarknetAddress(addr: string): boolean {
  const trimmed = addr.trim();
  if (!/^0x[0-9a-fA-F]{1,64}$/.test(trimmed)) return false;
  return BigInt(trimmed) > 0n && BigInt(trimmed) < 1n << 251n;
}

export function validateWantRule(rule: WantRule): { valid: boolean; reason?: string } {
  const validTier = (rule.tier >= 1 && rule.tier <= 5) || rule.tier === ANY_FILTER;
  if (!validTier) {
    return { valid: false, reason: 'Tier must be T1–T5 or Any.' };
  }
  if (rule.project === WILDCARD_PROJECT || rule.shape === WILDCARD_SHAPE) {
    if (rule.project !== WILDCARD_PROJECT || rule.shape !== WILDCARD_SHAPE) {
      return {
        valid: false,
        reason: 'Wildcard project and Wildcard shape must be set together.',
      };
    }
    return { valid: true };
  }
  const validProject =
    (rule.project >= 0 && rule.project < LOOT_PROJECTS.length) || rule.project === ANY_FILTER;
  const validShape =
    (rule.shape >= 0 && rule.shape < STANDARD_SHAPES.length) || rule.shape === ANY_FILTER;
  if (!validProject || !validShape) {
    return { valid: false, reason: 'Invalid project or shape filter.' };
  }
  return { valid: true };
}

export function badgeMatchesWantRule(badgeId: number, rule: WantRule): boolean {
  if (badgeId < 0 || badgeId >= 325) return false;
  const decoded = decodeBadgeId(badgeId);
  const projectIdx =
    decoded.projectId === 'wildcard'
      ? WILDCARD_PROJECT
      : (LOOT_PROJECTS as readonly string[]).indexOf(decoded.projectId);
  const shapeIdx =
    decoded.shape === 'wildcard'
      ? WILDCARD_SHAPE
      : STANDARD_SHAPES.indexOf(decoded.shape);

  const tierOk = rule.tier === ANY_FILTER || rule.tier === decoded.tier;
  const projOk = rule.project === ANY_FILTER || rule.project === projectIdx;
  const shapeOk = rule.shape === ANY_FILTER || rule.shape === shapeIdx;
  return tierOk && projOk && shapeOk;
}

export function badgeMatchesAnyWantRule(
  badgeId: number,
  rules: ReadonlyArray<WantRule>
): boolean {
  return rules.some((rule) => badgeMatchesWantRule(badgeId, rule));
}

function titleCase(str: string): string {
  return str
    .split(/\s+/)
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

export function formatWantRuleLabel(rule: WantRule): string {
  const tierPart = rule.tier === ANY_FILTER ? 'Any Tier' : `T${rule.tier}`;
  const isWildcardRule =
    rule.project === WILDCARD_PROJECT && rule.shape === WILDCARD_SHAPE;

  if (isWildcardRule) {
    return rule.tier === ANY_FILTER ? 'Any Wildcard' : `T${rule.tier} Wildcard`;
  }
  const hasProj = rule.project !== ANY_FILTER;
  const hasShape = rule.shape !== ANY_FILTER;
  const projLabel = hasProj ? titleCase(LOOT_PROJECTS[rule.project] ?? `P${rule.project}`) : '';
  const shapeLabel = hasShape ? titleCase(STANDARD_SHAPES[rule.shape] ?? `S${rule.shape}`) : '';

  if (hasProj && hasShape) {
    return `${tierPart} ${projLabel} ${shapeLabel}`;
  }
  if (hasProj) {
    return `${tierPart} ${projLabel} (Any Shape)`;
  }
  if (hasShape) {
    return `${tierPart} Any ${shapeLabel}`;
  }
  return rule.tier === ANY_FILTER ? 'Any Badge' : `Any T${rule.tier}`;
}

export function formatWantRuleBadgePreview(rule: WantRule): string {
  const isWildcardRule =
    rule.project === WILDCARD_PROJECT && rule.shape === WILDCARD_SHAPE;
  if (rule.tier !== ANY_FILTER && isWildcardRule) {
    return `Exact: T${rule.tier} Wildcard`;
  }
  if (
    rule.tier !== ANY_FILTER &&
    rule.project !== ANY_FILTER &&
    rule.shape !== ANY_FILTER
  ) {
    return `Exact: ${formatWantRuleLabel(rule)}`;
  }
  if (isWildcardRule) {
    return 'Synergy: Any Wildcard (T1–T5)';
  }
  if (rule.project !== ANY_FILTER && rule.shape === ANY_FILTER) {
    return `Synergy: ${formatWantRuleLabel(rule)}`;
  }
  if (rule.project === ANY_FILTER && rule.shape !== ANY_FILTER) {
    return `Synergy: ${formatWantRuleLabel(rule)}`;
  }
  return `Filter: ${formatWantRuleLabel(rule)}`;
}

export interface QualifyingBadgeStack {
  badgeId: number;
  tier: number;
  projectId: string;
  shape: BadgeShape;
  count: number;
}

export function getQualifyingInventoryStacks(
  rules: ReadonlyArray<WantRule>,
  wantQty: number,
  badges: Record<string, Badge>
): QualifyingBadgeStack[] {
  const counts = new Map<number, number>();
  for (const badge of Object.values(badges)) {
    const id = encodeBadgeId(badge.tier, badge.projectId, badge.shape);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const out: QualifyingBadgeStack[] = [];
  for (const [badgeId, count] of counts.entries()) {
    if (count < wantQty) continue;
    if (!badgeMatchesAnyWantRule(badgeId, rules)) continue;
    const decoded = decodeBadgeId(badgeId);
    out.push({
      badgeId,
      tier: decoded.tier,
      projectId: decoded.projectId,
      shape: decoded.shape,
      count,
    });
  }
  out.sort((a, b) => a.tier - b.tier || a.projectId.localeCompare(b.projectId) || a.shape.localeCompare(b.shape));
  return out;
}

export function formatOrderTimeRemaining(expirySec: number, nowSec = Math.floor(Date.now() / 1000)): string {
  const diff = expirySec - nowSec;
  if (diff <= 0) return 'Expired';
  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}
