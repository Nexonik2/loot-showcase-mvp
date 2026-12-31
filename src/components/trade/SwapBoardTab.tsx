// src/components/trade/SwapBoardTab.tsx

import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, Trash2, Link2 } from 'lucide-react';
import BadgeCard from '@/components/BadgeCard';
import { Button } from '@/components/ui/button';
import { LOOT_PROJECTS, STANDARD_SHAPES, useShowcaseStore } from '@/store/useShowcaseStore';
import { useChainStore } from '@/store/useChainStore';
import { SANDBOX_PLAYER_ADDRESS, useTradeStore } from '@/store/useTradeStore';
import { decodeBadgeId } from '@/lib/starknet/badgeCodec';
import { formatBadgeProjectName } from '@/lib/badgeVectors';
import {
  addressesEqual,
  formatOrderTimeRemaining,
  formatWantRuleLabel,
  getQualifyingInventoryStacks,
  isZeroAddress,
  type SwapOrder,
} from '@/lib/starknet/badgeSwap';
import { truncateAddress } from '@/lib/starknet/evmSessionWallet';
import { CONTROL_THEMES, SURFACE_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

interface SwapBoardTabProps {
  orders: SwapOrder[];
  onAcceptOrder: (order: SwapOrder) => void;
  onCopyLink: (orderId: number) => void;
  isFrozen: boolean;
}

export default function SwapBoardTab({
  orders,
  onAcceptOrder,
  onCopyLink,
  isFrozen,
}: SwapBoardTabProps) {
  const badges = useShowcaseStore((s) => s.badges);
  const chainMode = useChainStore((s) => s.mode);
  const starknetAddress = useChainStore((s) => s.starknetAddress);
  const pruneStaleOrder = useTradeStore((s) => s.pruneStaleOrder);

  const [onlyFillable, setOnlyFillable] = useState(false);
  const [tierFilter, setTierFilter] = useState<number | 'all'>('all');
  const [shapeFilter, setShapeFilter] = useState<string>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');

  const viewerAddress = chainMode === 'sepolia' ? starknetAddress : SANDBOX_PLAYER_ADDRESS;

  const filteredOrders = useMemo(() => {
    const publicOrders = orders.filter((o) => isZeroAddress(o.taker));
    return publicOrders.filter((order) => {
      const offered = decodeBadgeId(order.offerBadgeId);
      if (tierFilter !== 'all' && offered.tier !== tierFilter) return false;
      if (shapeFilter !== 'all' && offered.shape !== shapeFilter) return false;
      if (projectFilter !== 'all' && offered.projectId !== projectFilter) return false;
      if (onlyFillable) {
        if (!order.isFillable) return false;
        if (addressesEqual(order.maker, viewerAddress)) return false;
        if (getQualifyingInventoryStacks(order.wantRules, order.wantQty, badges).length === 0) {
          return false;
        }
      }
      return true;
    });
  }, [orders, tierFilter, shapeFilter, projectFilter, onlyFillable, badges, viewerAddress]);

  return (
    <div className="flex flex-col gap-2.5 w-full min-h-0">
      {/* Filter Toolbar */}
      <div className={`p-2 flex flex-wrap items-center gap-1.5 ${SURFACE_THEMES.well}`}>
        <button
          type="button"
          onClick={() => setOnlyFillable((v) => !v)}
          className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer ${
            onlyFillable
              ? 'border border-emerald-500/70 bg-emerald-950/60 text-emerald-300'
              : CONTROL_THEMES.chipIdle
          }`}
        >
          <CheckCircle2 size={12} />
          <span>Can Fill Now</span>
        </button>

        <select
          id="trade-filter-tier"
          name="trade-filter-tier"
          aria-label="Filter offered tier"
          value={String(tierFilter)}
          onChange={(e) =>
            setTierFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
          }
          className="h-7 px-2 rounded-lg text-[11px] bg-obsidian-900 border border-bronze-bright/20 text-ivory focus:outline-none focus:border-bronze-bright/50 cursor-pointer"
        >
          <option value="all">All Tiers</option>
          {[1, 2, 3, 4, 5].map((t) => (
            <option key={t} value={t}>
              Tier {t}
            </option>
          ))}
        </select>

        <select
          id="trade-filter-shape"
          name="trade-filter-shape"
          aria-label="Filter offered shape"
          value={shapeFilter}
          onChange={(e) => setShapeFilter(e.target.value)}
          className="h-7 px-2 rounded-lg text-[11px] capitalize bg-obsidian-900 border border-bronze-bright/20 text-ivory focus:outline-none focus:border-bronze-bright/50 cursor-pointer"
        >
          <option value="all">All Shapes</option>
          {[...STANDARD_SHAPES, 'wildcard'].map((sh) => (
            <option key={sh} value={sh}>
              {sh}
            </option>
          ))}
        </select>

        <select
          id="trade-filter-project"
          name="trade-filter-project"
          aria-label="Filter offered project"
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="h-7 px-2 rounded-lg text-[11px] capitalize bg-obsidian-900 border border-bronze-bright/20 text-ivory focus:outline-none focus:border-bronze-bright/50 cursor-pointer max-w-[140px]"
        >
          <option value="all">All Projects</option>
          <option value="wildcard">Wildcard</option>
          {LOOT_PROJECTS.map((proj) => (
            <option key={proj} value={proj}>
              {proj}
            </option>
          ))}
        </select>
      </div>

      {/* Orders Feed */}
      {filteredOrders.length === 0 ? (
        <div className={`p-6 text-center text-xs text-neutral-400 ${SURFACE_THEMES.well}`}>
          No matching public swap offers found. Try loosening filters or post your own offer.
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {filteredOrders.map((order) => {
            const offered = decodeBadgeId(order.offerBadgeId);
            const isMine = addressesEqual(order.maker, viewerAddress);
            const matchingStacks = getQualifyingInventoryStacks(
              order.wantRules,
              order.wantQty,
              badges
            );
            const canFill = !isFrozen && order.isFillable && !isMine && matchingStacks.length > 0;
            const timeLeft = formatOrderTimeRemaining(order.expiry);

            return (
              <div
                key={order.orderId}
                className={`p-2.5 sm:p-3 flex flex-col gap-2 ${SURFACE_THEMES.well} ${
                  canFill ? 'border-emerald-500/35' : !order.isFillable ? 'border-amber-700/40' : ''
                }`}
              >
                <div className="flex items-start gap-2.5 sm:gap-3">
                  {/* Offered Badge */}
                  <div className="w-16 sm:w-[72px] shrink-0">
                    <BadgeCard
                      tier={offered.tier}
                      projectId={offered.projectId}
                      shape={offered.shape}
                      count={order.offerQty}
                    />
                  </div>

                  {/* Order Summary */}
                  <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`${TYPOGRAPHY_THEMES.cardTitle} text-xs sm:text-sm truncate`}>
                          {order.offerQty}x{' '}
                          {formatBadgeProjectName(offered.projectId, offered.shape === 'wildcard')}
                        </span>
                        <span className="text-[10px] font-mono text-neutral-400 shrink-0">
                          T{offered.tier}
                        </span>
                        {isMine && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-950/60 border border-sky-600/40 text-sky-300 text-[9px] font-semibold shrink-0">
                            Yours
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 text-[10px] text-neutral-400 shrink-0">
                        <Clock size={10} />
                        <span className={TYPOGRAPHY_THEMES.numericValue}>{timeLeft}</span>
                        <span className="text-neutral-600">·</span>
                        <span className="font-mono">{truncateAddress(order.maker)}</span>
                      </div>
                    </div>

                    {/* Want Criteria Chips */}
                    <div className="flex flex-wrap items-center gap-1 mt-0.5">
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-neutral-400 mr-0.5">
                        <ArrowRight size={10} className="text-sky-400" />
                        Wants {order.wantQty}x:
                      </span>
                      {order.wantRules.map((rule, idx) => (
                        <span
                          key={idx}
                          className="px-1.5 py-0.5 rounded-md border border-bronze-bright/20 bg-obsidian-950/75 text-[10px] text-neutral-200 font-medium"
                        >
                          {formatWantRuleLabel(rule)}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-bronze-bright/10">
                  <div className="flex items-center gap-2 text-[10px]">
                    <span className="font-mono text-neutral-500">#{order.orderId}</span>
                    {!order.isFillable && (
                      <span className="px-1.5 py-0.5 rounded border border-amber-700/50 bg-amber-950/40 text-amber-300 font-semibold">
                        Stale
                      </span>
                    )}
                    {order.isFillable && !isMine && matchingStacks.length > 0 && (
                      <span className="text-emerald-400 font-semibold">
                        {matchingStacks.length} match{matchingStacks.length === 1 ? '' : 'es'} in bag
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onCopyLink(order.orderId)}
                      title="Copy trade link"
                      className={`h-7 px-2 rounded-lg text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer ${CONTROL_THEMES.chipIdle}`}
                    >
                      <Link2 size={11} />
                      <span className="hidden sm:inline">Link</span>
                    </button>

                    {!order.isFillable ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void pruneStaleOrder(order.orderId)}
                        className="h-7 px-2.5 text-[11px] rounded-lg border border-amber-700/50 bg-amber-950/35 text-amber-200 hover:bg-amber-900/50 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 size={11} />
                        <span>Prune</span>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isFrozen || isMine}
                        onClick={() => onAcceptOrder(order)}
                        className={`h-7 px-3 text-[11px] font-bold rounded-lg transition-all ${
                          isFrozen || isMine
                            ? CONTROL_THEMES.ctaDisabled
                            : canFill
                              ? `${CONTROL_THEMES.ctaGlossyEmerald} cursor-pointer active:scale-95`
                              : `${CONTROL_THEMES.ctaSecondary} cursor-pointer active:scale-95`
                        }`}
                      >
                        {isMine ? 'Your Offer' : canFill ? 'Accept Trade' : 'Inspect'}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
