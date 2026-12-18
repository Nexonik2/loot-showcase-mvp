// src/components/gacha/LootRevealGrid.tsx

import React, { useState, useMemo, useEffect, useRef, useId } from 'react';
import { motion } from 'framer-motion';
import type { Badge, BadgeShape, PackType } from '@/store/useShowcaseStore';
import BadgeCard from '@/components/BadgeCard';
import { SHAPE_VECTORS, getTierSvgPalette, formatBadgeProjectName } from '@/lib/badgeVectors';
import { TIER_THEMES, SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';
import { forgeAudio } from '@/lib/forgeAudio';
import {
  getBadgeExcitementRank,
  getBadgeRarityLevel,
  type RevealRarityLevel,
} from './gachaRarity';

interface LootRevealGridProps {
  badges: Badge[];
  packType?: PackType;
  isSkipped?: boolean;
  isBatch?: boolean;
  forceHighlightRarity?: RevealRarityLevel | null;
  onCardHighlightFlip?: (
    origin: { x: number; y: number },
    rarity: RevealRarityLevel,
    projectId: string,
    isWildcard: boolean
  ) => void;
  onAllFlipped?: () => void;
}

interface RevealCardItem {
  key: string;
  badge: Badge;
  count: number;
}

function SealedBadgeBack({ shape }: { shape: BadgeShape }) {
  const rawId = useId();
  const gradId = `sealed-back-${rawId.replace(/:/g, '')}`;
  const shapeSpec = SHAPE_VECTORS[shape] ?? SHAPE_VECTORS.hexagon;
  const t5Palette = getTierSvgPalette(5);
  const { x: cx, y: cy } = shapeSpec.labelCenter;

  return (
    <div className="w-full h-full flex items-center justify-center">
      <svg
        viewBox="0 0 100 100"
        className="w-full h-full overflow-visible"
        aria-label="Sealed Badge"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop
              offset="0%"
              stopColor={t5Palette.gradTop}
              stopOpacity={t5Palette.gradTopOpacity}
            />
            <stop
              offset="100%"
              stopColor={t5Palette.gradBottom}
              stopOpacity={t5Palette.gradBottomOpacity}
            />
          </linearGradient>
        </defs>

        {/* T5 Common Neutral Base Plate + Gradient Wash */}
        <path d={shapeSpec.outerPath} fill="#09090b" />
        <path
          d={shapeSpec.outerPath}
          fill={`url(#${gradId})`}
          stroke={t5Palette.stroke}
          strokeWidth={t5Palette.strokeWidth}
          strokeLinejoin="round"
        />

        {/* Neutral Inner Bevel Rim */}
        <path
          d={shapeSpec.innerRimPath}
          fill="none"
          stroke={t5Palette.innerRim}
          strokeWidth={1}
          strokeOpacity={t5Palette.innerRimOpacity}
          strokeLinejoin="round"
        />

        {/* Embossed Neutral Silver Seal Centered Inside Shape */}
        <g transform={`translate(${cx}, ${cy})`}>
          <circle
            cx="0"
            cy="0"
            r="11.5"
            fill="none"
            stroke="#a3a3a3"
            strokeWidth="1.2"
            strokeOpacity="0.32"
            strokeDasharray="2.5 2.5"
          />
          <path
            d="M 0 -9 L 3 -3 L 9 0 L 3 3 L 0 9 L -3 3 L -9 0 L -3 -3 Z"
            fill="#a3a3a3"
            fillOpacity="0.2"
            stroke="#a3a3a3"
            strokeWidth="1.3"
            strokeOpacity="0.65"
            strokeLinejoin="round"
          />
          <circle cx="0" cy="0" r="1.6" fill="#d4d4d8" fillOpacity="0.85" />
        </g>
      </svg>
    </div>
  );
}

export default function LootRevealGrid({
  badges,
  isSkipped = false,
  isBatch = false,
  forceHighlightRarity = null,
  onCardHighlightFlip,
  onAllFlipped,
}: LootRevealGridProps) {
  // Single packs sort worst -> best for a back-loaded finale; batches group stacks rarest-first
  const displayItems = useMemo<RevealCardItem[]>(() => {
    if (!isBatch) {
      return [...badges]
        .sort((a, b) => {
          const rankDiff = getBadgeExcitementRank(a) - getBadgeExcitementRank(b);
          if (rankDiff !== 0) return rankDiff;
          if (a.tier !== b.tier) return b.tier - a.tier;
          return a.projectId.localeCompare(b.projectId);
        })
        .map((badge) => ({
          key: badge.id,
          badge,
          count: 1,
        }));
    }

    const map = new Map<string, RevealCardItem>();
    for (const badge of badges) {
      const key = `${badge.tier}-${badge.projectId}-${badge.shape}`;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { key, badge, count: 1 });
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.badge.tier !== b.badge.tier) return a.badge.tier - b.badge.tier;
      const aWild = a.badge.projectId === 'wildcard' || a.badge.shape === 'wildcard' ? 0 : 1;
      const bWild = b.badge.projectId === 'wildcard' || b.badge.shape === 'wildcard' ? 0 : 1;
      return aWild - bWild;
    });
  }, [badges, isBatch]);

  const getEffectiveCardRarity = (item: RevealCardItem, index: number): RevealRarityLevel => {
    const natural = getBadgeRarityLevel(item.badge);
    if (!isBatch && forceHighlightRarity && index === displayItems.length - 1) {
      return forceHighlightRarity;
    }
    return natural;
  };

  // Cumulative non-uniform musical reveal schedule
  const flipScheduleMs = useMemo<number[]>(() => {
    const times: number[] = [];
    let cursor = isBatch ? 120 : 280;

    displayItems.forEach((item, idx) => {
      if (idx === 0) {
        times.push(cursor);
        return;
      }
      if (isBatch) {
        cursor += 55;
        times.push(cursor);
        return;
      }
      const natural = getBadgeRarityLevel(item.badge);
      const effective =
        forceHighlightRarity && idx === displayItems.length - 1 ? forceHighlightRarity : natural;
      const stepGap =
        effective === 'epic' || effective === 'wildcard'
          ? 320
          : effective === 'rare'
            ? 240
            : effective === 'uncommon'
              ? 155
              : 105;
      cursor += stepGap;
      times.push(cursor);
    });

    return times;
  }, [displayItems, isBatch, forceHighlightRarity]);

  const [flippedIndices, setFlippedIndices] = useState<Set<number>>(() => new Set());
  const [teasingIndices, setTeasingIndices] = useState<Set<number>>(() => new Set());
  const cardRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const onCardHighlightFlipRef = useRef(onCardHighlightFlip);
  const onAllFlippedRef = useRef(onAllFlipped);

  useEffect(() => {
    onCardHighlightFlipRef.current = onCardHighlightFlip;
    onAllFlippedRef.current = onAllFlipped;
  }, [onCardHighlightFlip, onAllFlipped]);

  useEffect(() => {
    if (isSkipped || displayItems.length === 0) {
      return;
    }

    const timers: ReturnType<typeof setTimeout>[] = [];

    displayItems.forEach((item, index) => {
      const delay = flipScheduleMs[index] ?? 280 + index * 105;
      const naturalRarity = getBadgeRarityLevel(item.badge);
      const effectiveRarity =
        !isBatch && forceHighlightRarity && index === displayItems.length - 1
          ? forceHighlightRarity
          : naturalRarity;
      const isWild =
        item.badge.projectId === 'wildcard' || item.badge.shape === 'wildcard';

      if (
        !isBatch &&
        (effectiveRarity === 'rare' ||
          effectiveRarity === 'epic' ||
          effectiveRarity === 'wildcard')
      ) {
        const teaseTimer = setTimeout(() => {
          forgeAudio.playCardTease(effectiveRarity);
          setTeasingIndices((prev) => {
            if (prev.has(index)) return prev;
            const next = new Set(prev);
            next.add(index);
            return next;
          });
        }, Math.max(40, delay - 180));
        timers.push(teaseTimer);
      }

      const timer = setTimeout(() => {
        forgeAudio.playCardFlip(isBatch, index, effectiveRarity);
        setTeasingIndices((prev) => {
          if (!prev.has(index)) return prev;
          const next = new Set(prev);
          next.delete(index);
          return next;
        });
        setFlippedIndices((prev) => {
          if (prev.has(index)) return prev;
          const next = new Set(prev);
          next.add(index);
          return next;
        });

        if (!isBatch && (effectiveRarity === 'epic' || effectiveRarity === 'wildcard')) {
          const el = cardRefs.current[index];
          if (el) {
            const rect = el.getBoundingClientRect();
            onCardHighlightFlipRef.current?.(
              { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
              effectiveRarity,
              item.badge.projectId,
              isWild
            );
          }
        }
      }, delay);

      timers.push(timer);
    });

    const lastFlipAt = flipScheduleMs[displayItems.length - 1] ?? 160;
    const settleTimer = setTimeout(() => {
      onAllFlippedRef.current?.();
    }, lastFlipAt + 280);
    timers.push(settleTimer);

    return () => {
      timers.forEach((t) => clearTimeout(t));
    };
  }, [displayItems, flipScheduleMs, isBatch, isSkipped, forceHighlightRarity]);

  const summary = useMemo(() => {
    if (!isBatch) return null;
    const tierCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let wildcardCount = 0;

    badges.forEach((b) => {
      tierCounts[b.tier] = (tierCounts[b.tier] || 0) + 1;
      if (b.projectId === 'wildcard' || b.shape === 'wildcard') {
        wildcardCount++;
      }
    });

    return { tierCounts, wildcardCount, total: badges.length };
  }, [badges, isBatch]);

  const getJackpotRingClass = (badge: Badge) => {
    if (badge.tier === 1) {
      return 'drop-shadow-[0_0_16px_rgba(250,204,21,0.75)]';
    }
    if (badge.tier === 2) {
      return 'drop-shadow-[0_0_14px_rgba(192,132,252,0.65)]';
    }
    if (badge.projectId === 'wildcard' || badge.shape === 'wildcard') {
      return 'drop-shadow-[0_0_14px_rgba(250,204,21,0.6)]';
    }
    if (badge.tier === 3) {
      return 'drop-shadow-[0_0_10px_rgba(96,165,250,0.45)]';
    }
    return '';
  };

  return (
    <div
      className={`w-full flex flex-col items-center gap-3 ${
        isBatch ? 'flex-1 min-h-0 justify-start' : 'justify-center'
      }`}
    >
      {summary && (
        <div
          className={`w-full max-w-3xl flex flex-col xs:flex-row items-start xs:items-center justify-between px-3.5 py-2.5 text-xs gap-2 shrink-0 ${SURFACE_THEMES.well}`}
        >
          <span className="font-semibold text-neutral-300">
            Batch Unsealed:{' '}
            <strong className={`${TYPOGRAPHY_THEMES.numericValue} text-ivory`}>
              {summary.total} Badges
            </strong>
          </span>
          <div className="flex flex-wrap items-center gap-2.5">
            {[1, 2, 3, 4, 5].map((t) => {
              const count = summary.tierCounts[t] || 0;
              const tierTheme = TIER_THEMES[t];
              return (
                <span
                  key={t}
                  className={`text-[11px] ${TYPOGRAPHY_THEMES.numericValue} ${
                    count > 0 ? tierTheme.text : 'text-neutral-600'
                  }`}
                >
                  T{t}:{' '}
                  <strong className={count > 0 ? 'font-extrabold' : 'font-normal'}>
                    {count}
                  </strong>
                </span>
              );
            })}
            {summary.wildcardCount > 0 && (
              <span
                className={`text-[11px] ${TYPOGRAPHY_THEMES.numericValue} text-amber-300 font-extrabold ml-1`}
              >
                ★ {summary.wildcardCount}
              </span>
            )}
          </div>
        </div>
      )}

      {/* 1x Packs: 5 across on sm+ desktop, 3+2 pyramid on portrait mobile; Batch: scrollable grouped grid */}
      <div
        className={
          isBatch
            ? 'w-full max-w-3xl mx-auto flex flex-wrap justify-center content-start gap-2.5 sm:gap-3 pt-2.5 px-2 pb-2 flex-1 min-h-0 max-h-[54dvh] sm:max-h-[58dvh] overflow-y-auto custom-scrollbar'
            : 'w-full max-w-3xl mx-auto flex flex-wrap sm:flex-nowrap items-start justify-center gap-x-2.5 gap-y-4 sm:gap-4 pt-2 px-1 pb-2'
        }
      >
        {displayItems.map((item, idx) => {
          const isFlipped = isSkipped || flippedIndices.has(idx);
          const jackpotRing = getJackpotRingClass(item.badge);
          const isWild =
            item.badge.projectId === 'wildcard' || item.badge.shape === 'wildcard';
          const effectiveRarity = getEffectiveCardRarity(item, idx);
          const isHighHit = effectiveRarity === 'epic' || effectiveRarity === 'wildcard';
          const isTeasing = !isSkipped && !isFlipped && teasingIndices.has(idx);
          const teaseGlow =
            effectiveRarity === 'wildcard'
              ? 'rgba(250, 204, 21, 0.76)'
              : effectiveRarity === 'epic'
                ? 'rgba(192, 132, 252, 0.72)'
                : 'rgba(96, 165, 250, 0.62)';
          const rareGlow =
            effectiveRarity === 'wildcard' || item.badge.tier === 1
              ? 'rgba(250, 204, 21, 0.58)'
              : 'rgba(192, 132, 252, 0.52)';
          const mid = (displayItems.length - 1) / 2;
          const offset = idx - mid;

          return (
            <motion.div
              key={item.key}
              ref={(el) => {
                cardRefs.current[idx] = el;
              }}
              className={
                isBatch
                  ? 'relative w-[92px] xs:w-[100px] sm:w-[106px] shrink-0'
                  : 'relative w-[30%] max-w-[106px] sm:w-[114px] md:w-[122px] sm:max-w-none shrink-0'
              }
              initial={
                isSkipped
                  ? false
                  : isBatch
                    ? { opacity: 0, y: 18, scale: 0.86 }
                    : {
                        opacity: 0,
                        x: -offset * 68,
                        y: 18 + Math.abs(offset) * 10,
                        scale: 0.38,
                        rotate: -offset * 7,
                      }
              }
              animate={{ opacity: 1, x: 0, y: 0, scale: 1, rotate: 0 }}
              transition={
                isBatch
                  ? {
                      duration: 0.24,
                      delay: isSkipped ? 0 : Math.min(idx * 0.035, 0.25),
                      ease: [0.16, 1, 0.3, 1],
                    }
                  : {
                      duration: 0.34,
                      delay: isSkipped ? 0 : Math.abs(offset) * 0.025,
                      ease: [0.16, 1, 0.3, 1],
                    }
              }
            >
              <motion.div
                animate={
                  isTeasing
                    ? { scale: 1.07, y: -5 }
                    : isHighHit && isFlipped && !isSkipped
                      ? { scale: [1, 1.16, 1], y: 0 }
                      : { scale: 1, y: 0 }
                }
                transition={{ duration: isTeasing ? 0.16 : 0.38, ease: [0.22, 1, 0.36, 1] }}
                className="relative w-full aspect-square [perspective:1000px]"
                style={{ willChange: 'transform' }}
              >
                {/* Pre-Flip Slow-Roll Anticipation Halo on Rare / Epic / Wildcard */}
                {isTeasing && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.82 }}
                    animate={{ opacity: [0, 0.88], scale: [0.82, 1.24] }}
                    transition={{ duration: 0.17, ease: 'easeOut' }}
                    className="absolute inset-0 rounded-full pointer-events-none z-0"
                    style={{
                      background: `radial-gradient(closest-side, ${teaseGlow} 0%, transparent 100%)`,
                      willChange: 'transform, opacity',
                    }}
                  />
                )}

                {/* High-Tier Pull Radial Arrival Flare */}
                {isHighHit && isFlipped && !isSkipped && (
                  <motion.div
                    initial={{ opacity: 0.92, scale: 0.65 }}
                    animate={{ opacity: 0, scale: 1.65 }}
                    transition={{ duration: 0.58, ease: 'easeOut' }}
                    className="absolute inset-0 rounded-full pointer-events-none z-0"
                    style={{
                      background: `radial-gradient(closest-side, ${rareGlow} 0%, transparent 100%)`,
                      willChange: 'transform, opacity',
                    }}
                  />
                )}

                <div
                  className={`relative z-10 w-full aspect-square transition-transform duration-500 ease-[cubic-bezier(0.22,1.15,0.36,1)] [transform-style:preserve-3d] ${
                    isFlipped ? '[transform:rotateY(180deg)]' : ''
                  }`}
                  style={{ willChange: 'transform' }}
                >
                  {/* Face Down Shape-Matched Silhouette Backing (T5 Neutral) */}
                  <div className="absolute inset-0 [backface-visibility:hidden]">
                    <SealedBadgeBack shape={item.badge.shape} />
                  </div>

                  {/* Face Up Badge Card + Batch Stack Pill */}
                  <div
                    className={`absolute inset-0 [transform:rotateY(180deg)] [backface-visibility:hidden] ${jackpotRing}`}
                  >
                    <BadgeCard
                      tier={item.badge.tier}
                      projectId={item.badge.projectId}
                      shape={item.badge.shape}
                    />

                    {/* Crisp Diagonal Metallic Flip Glint */}
                    {isFlipped && !isSkipped && (
                      <div className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none z-20">
                        <motion.div
                          initial={{ x: '-130%', opacity: 0 }}
                          animate={{ x: '150%', opacity: [0, 0.72, 0] }}
                          transition={{ duration: 0.42, delay: 0.16, ease: 'easeOut' }}
                          className="w-1/2 h-[140%] -top-[20%] relative -skew-x-[22deg]"
                          style={{
                            background:
                              'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.48) 50%, transparent 100%)',
                            willChange: 'transform, opacity',
                          }}
                        />
                      </div>
                    )}

                    {item.count > 1 && (
                      <span
                        className={`absolute -top-1.5 -right-1 z-20 shadow-md ${CONTROL_THEMES.stackPill}`}
                      >
                        x{item.count}
                      </span>
                    )}
                  </div>
                </div>
              </motion.div>

              <span
                className={`mt-1.5 block w-full text-center text-[10px] sm:text-[11px] font-sans font-medium tracking-normal leading-tight truncate px-0.5 select-none transition-opacity duration-200 ${
                  isSkipped ? '' : 'delay-150'
                } ${
                  isFlipped ? 'opacity-100 text-neutral-300' : 'opacity-0 text-neutral-300'
                }`}
              >
                {formatBadgeProjectName(item.badge.projectId, isWild)}
              </span>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
