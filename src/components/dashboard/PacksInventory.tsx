// src/components/dashboard/PacksInventory.tsx

import React, { useState, useEffect, useRef } from 'react';
import { ShoppingCart } from 'lucide-react';
import { OpenPackIcon } from '@/components/ui/ReliquaryIcons';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  useShowcaseStore,
  getActiveTutorialStep,
  type PackType,
  PACK_CONFIGS,
} from '@/store/useShowcaseStore';
import { useChainStore } from '@/store/useChainStore';
import { PACK_THEMES, TIER_THEMES, SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';
import BoosterPackVisual from '@/components/gacha/BoosterPackVisual';
import InkDrop from '@/components/ui/InkDrop';

interface PacksInventoryProps {
  onOpenInShrine: (packType: PackType) => void;
}

interface TierOddsSegment {
  tier: 2 | 3 | 4 | 5;
  pct: number;
  barClass: string;
}

const PACK_ORDER: PackType[] = ['explorer', 'adventurer', 'degen'];

const PACK_META: Record<
  PackType,
  {
    biasTag: string;
    segments: TierOddsSegment[];
  }
> = {
  explorer: {
    biasTag: 'Shape Bias (50%)',
    segments: [
      { tier: 5, pct: 80, barClass: 'bg-neutral-500' },
      { tier: 4, pct: 20, barClass: 'bg-emerald-500' },
    ],
  },
  adventurer: {
    biasTag: 'Even Parity',
    segments: [
      { tier: 5, pct: 65, barClass: 'bg-neutral-500' },
      { tier: 4, pct: 30, barClass: 'bg-emerald-500' },
      { tier: 3, pct: 5, barClass: 'bg-blue-500' },
    ],
  },
  degen: {
    biasTag: 'Project Bias (50%)',
    segments: [
      { tier: 5, pct: 45, barClass: 'bg-neutral-500' },
      { tier: 4, pct: 45, barClass: 'bg-emerald-500' },
      { tier: 3, pct: 9, barClass: 'bg-blue-500' },
      { tier: 2, pct: 1, barClass: 'bg-purple-500' },
    ],
  },
};

export default function PacksInventory({ onOpenInShrine }: PacksInventoryProps) {
  const unopenedPacks = useShowcaseStore((state) => state.unopenedPacks);
  const buyPacks = useShowcaseStore((state) => state.buyPacks);
  const inkBalance = useShowcaseStore((state) => state.inkBalance);
  const tutorialDismissed = useShowcaseStore((state) => state.tutorialDismissed);
  const tutorialProgress = useShowcaseStore((state) => state.tutorialProgress);
  const activeTutorialStep = getActiveTutorialStep(tutorialDismissed, tutorialProgress);
  const firstOwnedPackType = PACK_ORDER.find((t) => (unopenedPacks[t] || 0) > 0) ?? null;
  const chainMode = useChainStore((state) => state.mode);
  const chainTxStatus = useChainStore((state) => state.txStatus);
  const onchainBuyPacks = useChainStore((state) => state.onchainBuyPacks);
  const isChainPending =
    chainMode === 'sepolia' && (chainTxStatus === 'submitting' || chainTxStatus === 'signing');

  const [buyQuantities, setBuyQuantities] = useState<Record<PackType, number>>({
    explorer: 1,
    adventurer: 1,
    degen: 1,
  });

  // Occasional random single-button gloss glint across affordable Buy CTAs
  const [activeGlint, setActiveGlint] = useState<{ type: PackType; seq: number } | null>(null);
  const glintSeqRef = useRef<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let clearTimer: ReturnType<typeof setTimeout> | null = null;
    const interval = setInterval(() => {
      const affordable = PACK_ORDER.filter((t) => {
        const total = PACK_CONFIGS[t].cost * (buyQuantities[t] || 1);
        return inkBalance >= total;
      });
      if (affordable.length === 0) return;

      const chosen = affordable[Math.floor(Math.random() * affordable.length)];
      glintSeqRef.current += 1;
      setActiveGlint({ type: chosen, seq: glintSeqRef.current });

      if (clearTimer) clearTimeout(clearTimer);
      clearTimer = setTimeout(() => {
        setActiveGlint(null);
      }, 1200);
    }, 4800);

    return () => {
      clearInterval(interval);
      if (clearTimer) clearTimeout(clearTimer);
    };
  }, [inkBalance, buyQuantities]);

  return (
    <Card className={`${SURFACE_THEMES.panel} ring-0 min-h-0 lg:flex-1`}>
      <CardContent className="p-2.5 sm:p-4 flex flex-col gap-3">
        {PACK_ORDER.map((type) => {
          const cfg = PACK_CONFIGS[type];
          const count = unopenedPacks[type] || 0;
          const style = PACK_THEMES[type];
          const meta = PACK_META[type];
          const qty = buyQuantities[type] || 1;
          const totalCost = cfg.cost * qty;
          const canAfford = inkBalance >= totalCost;

          return (
            <div
              key={type}
              className={`${SURFACE_THEMES.well} ${style.borderMuted} ${style.bgMuted} transition-all overflow-hidden flex flex-col`}
            >
              {/* Upper Asset & Drop Odds Overview */}
              <div className="p-3 sm:p-3.5 pt-3.5 flex items-center gap-3 sm:gap-3.5">
                <BoosterPackVisual
                  packType={type}
                  size="sm"
                  count={count}
                  dimmed={count === 0}
                  onClick={() => onOpenInShrine(type)}
                />

                <div className="flex-1 min-w-0 flex flex-col gap-2">
                  {/* Pack Title, Mechanic Tag & Base Price */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`${TYPOGRAPHY_THEMES.cardTitle} text-xs sm:text-sm truncate`}>
                        {cfg.name}
                      </span>
                      <span
                        className={`text-[10px] font-medium px-2 py-0.5 rounded-md border shrink-0 ${style.badge}`}
                      >
                        {meta.biasTag}
                      </span>
                    </div>

                    <span className={`text-[11px] text-neutral-400 shrink-0 whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue}`}>
                      {cfg.cost.toLocaleString()} <InkDrop /> / ea
                    </span>
                  </div>

                  {/* Segmented Probability Distribution Bar */}
                  <div className="w-full h-1.5 rounded-full bg-obsidian-950 overflow-hidden flex gap-0.5 p-[1px] border border-bronze-bright/12">
                    {meta.segments.map((seg) => (
                      <div
                        key={seg.tier}
                        style={{ width: `${Math.max(seg.pct, 3)}%` }}
                        className={`h-full first:rounded-l-full last:rounded-r-full ${seg.barClass}`}
                      />
                    ))}
                  </div>

                  {/* Tier Probability Chips */}
                  <div className={`flex flex-wrap items-center gap-1.5 text-[10px] sm:text-[11px] ${TYPOGRAPHY_THEMES.numericValue}`}>
                    {meta.segments.map((seg) => {
                      const t = TIER_THEMES[seg.tier];
                      return (
                        <span
                          key={seg.tier}
                          className={`px-1.5 sm:px-2 py-0.5 rounded border font-semibold ${t.border} ${t.bgSubtle} ${t.text}`}
                        >
                          T{seg.tier}: {seg.pct}%
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Bottom-Docked Store & Unseal Action Bar */}
              <div className="px-3 sm:px-3.5 py-2.5 border-t border-bronze-bright/12 bg-obsidian-950/75 flex flex-wrap items-center justify-between gap-2">
                {/* Segmented Quantity Switcher */}
                <div className={`inline-flex items-center shrink-0 ${CONTROL_THEMES.tabRail}`}>
                  {[1, 5, 10].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setBuyQuantities((prev) => ({ ...prev, [type]: q }))}
                      className={`h-7 px-2.5 rounded-lg text-[11px] transition-colors cursor-pointer ${TYPOGRAPHY_THEMES.numericValue} ${
                        qty === q
                          ? CONTROL_THEMES.tabActive
                          : CONTROL_THEMES.tabInactive
                      }`}
                    >
                      {q}x
                    </button>
                  ))}
                </div>

                {/* Primary CTAs: Buy & Open Side-by-Side */}
                <div className="flex items-center gap-2 ml-auto">
                  <Button
                    size="sm"
                    disabled={!canAfford || isChainPending}
                    onClick={() => {
                      if (chainMode === 'sepolia') {
                        void onchainBuyPacks(type, qty);
                      } else {
                        buyPacks(type, qty);
                      }
                    }}
                    className={`relative overflow-hidden h-9 px-3 sm:px-3.5 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 shrink-0 ${
                      canAfford && !isChainPending
                        ? `${style.btn} shadow-[inset_0_1px_0_rgba(255,255,255,0.24)] cursor-pointer active:scale-95 ${
                            activeTutorialStep === 'boughtPack' && type === 'explorer'
                              ? CONTROL_THEMES.tutorialHighlight
                              : ''
                          }`
                        : CONTROL_THEMES.ctaDisabled
                    }`}
                  >
                    {canAfford && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/15 to-transparent"
                      />
                    )}

                    {canAfford && activeGlint?.type === type && (
                      <span
                        key={activeGlint.seq}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 overflow-hidden"
                      >
                        <span
                          className="animate-btn-gloss-once block w-1/2 h-[150%] -top-[25%] relative"
                          style={{
                            background:
                              'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.36) 50%, transparent 100%)',
                          }}
                        />
                      </span>
                    )}

                    <ShoppingCart size={13} className="relative z-10 shrink-0" />
                    <span className="relative z-10 whitespace-nowrap">
                      Buy {qty}x (-{totalCost.toLocaleString()}{' '}
                      <InkDrop
                        className={
                          canAfford
                            ? 'text-white fill-white/30'
                            : 'text-neutral-500 fill-neutral-500/20'
                        }
                      />
                      )
                    </span>
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenInShrine(type)}
                    className={`h-9 px-3 sm:px-3.5 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-95 ${CONTROL_THEMES.ctaSecondary} ${style.border} ${
                      activeTutorialStep === 'openedPack' && count > 0 && type === firstOwnedPackType
                        ? CONTROL_THEMES.tutorialHighlight
                        : ''
                    }`}
                  >
                    <OpenPackIcon size={14} className={`${style.icon} shrink-0`} />
                    <span className="whitespace-nowrap">
                      Open Pack{count !== 1 ? 's' : ''}
                    </span>
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}