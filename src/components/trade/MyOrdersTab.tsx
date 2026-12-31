// src/components/trade/MyOrdersTab.tsx

import React from 'react';
import { ArrowRight, Clock, Link2, Trash2, UserCheck, XCircle } from 'lucide-react';
import BadgeCard from '@/components/BadgeCard';
import { Button } from '@/components/ui/button';
import { useTradeStore } from '@/store/useTradeStore';
import { decodeBadgeId } from '@/lib/starknet/badgeCodec';
import { formatBadgeProjectName } from '@/lib/badgeVectors';
import {
  MAX_OPEN_ORDERS_PER_USER,
  formatOrderTimeRemaining,
  formatWantRuleLabel,
  isZeroAddress,
  type SwapOrder,
} from '@/lib/starknet/badgeSwap';
import { truncateAddress } from '@/lib/starknet/evmSessionWallet';
import { CONTROL_THEMES, SURFACE_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

interface MyOrdersTabProps {
  myOrders: SwapOrder[];
  incomingOffers: SwapOrder[];
  onAcceptOrder: (order: SwapOrder) => void;
  onCopyLink: (orderId: number) => void;
  isFrozen: boolean;
}

export default function MyOrdersTab({
  myOrders,
  incomingOffers,
  onAcceptOrder,
  onCopyLink,
  isFrozen,
}: MyOrdersTabProps) {
  const cancelOrder = useTradeStore((s) => s.cancelOrder);
  const pruneStaleOrder = useTradeStore((s) => s.pruneStaleOrder);

  return (
    <div className="flex flex-col gap-3.5 w-full">
      {/* 1. Incoming Direct OTC Offers */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-0.5">
          <span className={`${TYPOGRAPHY_THEMES.sectionTitle} text-xs sm:text-sm inline-flex items-center gap-1.5`}>
            <UserCheck size={14} className="text-amber-400" />
            <span>Incoming Direct OTC</span>
          </span>
          <span className={`text-[10px] text-neutral-400 ${TYPOGRAPHY_THEMES.numericValue}`}>
            {incomingOffers.length} offer{incomingOffers.length === 1 ? '' : 's'}
          </span>
        </div>

        {incomingOffers.length === 0 ? (
          <div className={`p-3.5 text-center text-xs text-neutral-400 ${SURFACE_THEMES.well}`}>
            No direct OTC offers addressed to your wallet right now.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {incomingOffers.map((order) => {
              const offered = decodeBadgeId(order.offerBadgeId);
              return (
                <div
                  key={order.orderId}
                  className={`p-2.5 flex flex-col gap-2 border-amber-500/35 ${SURFACE_THEMES.well}`}
                >
                  <div className="flex items-start gap-2.5">
                    <div className="w-14 shrink-0">
                      <BadgeCard
                        tier={offered.tier}
                        projectId={offered.projectId}
                        shape={offered.shape}
                        count={order.offerQty}
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-ivory truncate">
                          {order.offerQty}x{' '}
                          {formatBadgeProjectName(offered.projectId, offered.shape === 'wildcard')}{' '}
                          (T{offered.tier})
                        </span>
                        <span className="text-[10px] text-neutral-400 font-mono shrink-0">
                          From {truncateAddress(order.maker)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="inline-flex items-center gap-0.5 text-[10px] text-neutral-400">
                          <ArrowRight size={10} className="text-amber-400" />
                          Wants {order.wantQty}x:
                        </span>
                        {order.wantRules.map((rule, idx) => (
                          <span
                            key={idx}
                            className="px-1.5 py-0.5 rounded border border-bronze-bright/20 bg-obsidian-950/75 text-[10px] text-neutral-200"
                          >
                            {formatWantRuleLabel(rule)}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-bronze-bright/10">
                    <span className="inline-flex items-center gap-1 text-[10px] text-neutral-400 font-mono">
                      <Clock size={10} />
                      {formatOrderTimeRemaining(order.expiry)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {!order.isFillable ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => void pruneStaleOrder(order.orderId)}
                          className="h-7 px-2.5 text-[11px] rounded-lg border border-amber-700/50 bg-amber-950/35 text-amber-200 cursor-pointer inline-flex items-center gap-1"
                        >
                          <Trash2 size={11} />
                          <span>Prune</span>
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isFrozen}
                          onClick={() => onAcceptOrder(order)}
                          className={`h-7 px-3 text-[11px] font-bold rounded-lg ${
                            isFrozen
                              ? CONTROL_THEMES.ctaDisabled
                              : `${CONTROL_THEMES.ctaGlossyEmerald} cursor-pointer active:scale-95`
                          }`}
                        >
                          Accept Offer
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

      {/* 2. My Open Orders */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-0.5">
          <span className={`${TYPOGRAPHY_THEMES.sectionTitle} text-xs sm:text-sm`}>
            My Open Orders
          </span>
          <span className={`text-[10px] text-neutral-400 ${TYPOGRAPHY_THEMES.numericValue}`}>
            {myOrders.length} / {MAX_OPEN_ORDERS_PER_USER}
          </span>
        </div>

        {myOrders.length === 0 ? (
          <div className={`p-3.5 text-center text-xs text-neutral-400 ${SURFACE_THEMES.well}`}>
            You have no open trade orders. Post an offer to trade duplicates safely.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {myOrders.map((order) => {
              const offered = decodeBadgeId(order.offerBadgeId);
              const isOtc = !isZeroAddress(order.taker);
              return (
                <div
                  key={order.orderId}
                  className={`p-2.5 flex flex-col gap-2 ${SURFACE_THEMES.well}`}
                >
                  <div className="flex items-start gap-2.5">
                    <div className="w-14 shrink-0">
                      <BadgeCard
                        tier={offered.tier}
                        projectId={offered.projectId}
                        shape={offered.shape}
                        count={order.offerQty}
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-xs font-semibold text-ivory truncate">
                          {order.offerQty}x{' '}
                          {formatBadgeProjectName(offered.projectId, offered.shape === 'wildcard')}{' '}
                          (T{offered.tier})
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            className={`px-1.5 py-0.5 rounded-full border text-[9px] font-semibold ${
                              isOtc
                                ? 'border-amber-500/45 bg-amber-950/50 text-amber-300'
                                : 'border-sky-500/40 bg-sky-950/45 text-sky-300'
                            }`}
                          >
                            {isOtc ? `OTC → ${truncateAddress(order.taker)}` : 'Public'}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded-full border text-[9px] font-semibold ${
                              order.isFillable
                                ? 'border-emerald-600/50 bg-emerald-950/50 text-emerald-300'
                                : 'border-amber-700/50 bg-amber-950/50 text-amber-300'
                            }`}
                          >
                            {order.isFillable ? 'Fillable' : 'Stale'}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] text-neutral-400">
                          Wants {order.wantQty}x:
                        </span>
                        {order.wantRules.map((rule, idx) => (
                          <span
                            key={idx}
                            className="px-1.5 py-0.5 rounded border border-bronze-bright/20 bg-obsidian-950/75 text-[10px] text-neutral-200"
                          >
                            {formatWantRuleLabel(rule)}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-bronze-bright/10">
                    <span className="inline-flex items-center gap-1 text-[10px] text-neutral-400 font-mono">
                      #{order.orderId} · <Clock size={10} /> {formatOrderTimeRemaining(order.expiry)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onCopyLink(order.orderId)}
                        className={`h-7 px-2 rounded-lg text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer ${CONTROL_THEMES.chipIdle}`}
                      >
                        <Link2 size={11} />
                        <span>Copy Link</span>
                      </button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void cancelOrder(order.orderId)}
                        className="h-7 px-2.5 text-[11px] rounded-lg border border-red-900/60 bg-red-950/40 text-red-300 hover:bg-red-900/60 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle size={11} />
                        <span>Cancel</span>
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
