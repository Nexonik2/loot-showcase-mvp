// src/components/trade/FillOrderModal.tsx

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, ShieldCheck, X, AlertCircle, Check } from 'lucide-react';
import BadgeCard from '@/components/BadgeCard';
import { Button } from '@/components/ui/button';
import { useShowcaseStore } from '@/store/useShowcaseStore';
import { useChainStore } from '@/store/useChainStore';
import { useTradeStore } from '@/store/useTradeStore';
import { decodeBadgeId } from '@/lib/starknet/badgeCodec';
import { formatBadgeProjectName } from '@/lib/badgeVectors';
import {
  formatWantRuleLabel,
  getQualifyingInventoryStacks,
  isZeroAddress,
  type SwapOrder,
} from '@/lib/starknet/badgeSwap';
import { truncateAddress } from '@/lib/starknet/evmSessionWallet';
import { CONTROL_THEMES, SURFACE_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

interface FillOrderModalProps {
  order: SwapOrder | null;
  onClose: () => void;
  onSuccess?: () => void;
}

export default function FillOrderModal({ order, onClose, onSuccess }: FillOrderModalProps) {
  const badges = useShowcaseStore((s) => s.badges);
  const chainMode = useChainStore((s) => s.mode);
  const isSwapApproved = useTradeStore((s) => s.isSwapApproved);
  const fillOrder = useTradeStore((s) => s.fillOrder);

  const [selectedBadgeId, setSelectedBadgeId] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const qualifyingStacks = useMemo(() => {
    if (!order) return [];
    return getQualifyingInventoryStacks(order.wantRules, order.wantQty, badges);
  }, [order, badges]);

  useEffect(() => {
    if (!order) {
      setSelectedBadgeId(null);
      setLocalError(null);
      return;
    }
    setLocalError(null);
    setSelectedBadgeId((prev) =>
      prev !== null && qualifyingStacks.some((st) => st.badgeId === prev)
        ? prev
        : qualifyingStacks[0]?.badgeId ?? null
    );
  }, [order, qualifyingStacks]);

  useEffect(() => {
    if (!order) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [order, isSubmitting, onClose]);

  if (!order || typeof document === 'undefined') return null;

  const offered = decodeBadgeId(order.offerBadgeId);
  const selectedStack =
    qualifyingStacks.find((st) => st.badgeId === selectedBadgeId) ?? null;
  const isDirectOtc = !isZeroAddress(order.taker);

  const handleConfirm = async () => {
    if (!selectedStack || isSubmitting) return;
    setIsSubmitting(true);
    setLocalError(null);
    const ok = await fillOrder(order, selectedStack.badgeId);
    setIsSubmitting(false);
    if (ok) {
      onSuccess?.();
      onClose();
    } else {
      setLocalError(useTradeStore.getState().lastError ?? 'Trade execution failed.');
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Accept Trade Order #${order.orderId}`}
      onClick={() => !isSubmitting && onClose()}
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-5 bg-[#050507]/85 backdrop-blur-md animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden ${SURFACE_THEMES.modalShell}`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-bronze-bright/15 bg-obsidian-950/60 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ArrowLeftRight size={15} className="text-sky-400 shrink-0" />
            <h2 className={`${TYPOGRAPHY_THEMES.sectionTitle} text-sm sm:text-base truncate`}>
              Accept Trade #{order.orderId}
            </h2>
            {isDirectOtc && (
              <span className="px-1.5 py-0.5 rounded-full border border-amber-500/45 bg-amber-950/60 text-amber-300 text-[10px] font-semibold shrink-0">
                Direct OTC
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            aria-label="Close trade modal"
            onClick={onClose}
            className={CONTROL_THEMES.dismissBtn}
          >
            <X size={14} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 flex flex-col gap-3.5 overflow-y-auto custom-scrollbar text-xs">
          {/* Atomic Swap Preview */}
          <div className={`p-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2.5 ${SURFACE_THEMES.well}`}>
            <div className="flex flex-col items-center gap-1.5 min-w-0">
              <span className="text-[10px] font-semibold text-emerald-400 uppercase tracking-wide">
                You Receive
              </span>
              <div className="w-20 sm:w-24">
                <BadgeCard
                  tier={offered.tier}
                  projectId={offered.projectId}
                  shape={offered.shape}
                  count={order.offerQty}
                />
              </div>
              <span className="text-[11px] text-ivory font-medium truncate max-w-full">
                {order.offerQty}x {formatBadgeProjectName(offered.projectId, offered.shape === 'wildcard')}
              </span>
              <span className="text-[10px] text-neutral-400 font-mono truncate">
                From {truncateAddress(order.maker)}
              </span>
            </div>

            <div className="flex flex-col items-center gap-1">
              <div className="w-8 h-8 rounded-full border border-sky-500/40 bg-sky-950/45 flex items-center justify-center text-sky-300">
                <ArrowLeftRight size={14} />
              </div>
            </div>

            <div className="flex flex-col items-center gap-1.5 min-w-0">
              <span className="text-[10px] font-semibold text-amber-400 uppercase tracking-wide">
                You Give
              </span>
              <div className="w-20 sm:w-24">
                {selectedStack ? (
                  <BadgeCard
                    tier={selectedStack.tier}
                    projectId={selectedStack.projectId}
                    shape={selectedStack.shape}
                    count={order.wantQty}
                    isSelected
                  />
                ) : (
                  <div className={`w-full aspect-square flex items-center justify-center text-[10px] text-neutral-500 text-center p-2 ${SURFACE_THEMES.socketEmpty}`}>
                    No Match
                  </div>
                )}
              </div>
              <span className="text-[11px] text-ivory font-medium truncate max-w-full">
                {selectedStack
                  ? `${order.wantQty}x ${formatBadgeProjectName(selectedStack.projectId, selectedStack.shape === 'wildcard')}`
                  : `${order.wantQty}x Qualifying Badge`}
              </span>
              <span className="text-[10px] text-neutral-400 font-mono">
                T{selectedStack?.tier ?? '?'}
              </span>
            </div>
          </div>

          {/* Accepted Criteria */}
          <div className="flex flex-col gap-1.5">
            <span className={TYPOGRAPHY_THEMES.microLabel}>
              Seller Accepts ({order.wantQty}x of any one match)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {order.wantRules.map((rule, idx) => (
                <span
                  key={idx}
                  className="px-2 py-0.5 rounded-full border border-sky-500/35 bg-sky-950/40 text-sky-200 text-[11px] font-medium"
                >
                  {formatWantRuleLabel(rule)}
                </span>
              ))}
            </div>
          </div>

          {/* Qualifying Inventory Picker */}
          <div className="flex flex-col gap-1.5">
            <span className={TYPOGRAPHY_THEMES.microLabel}>
              Choose From Your Inventory ({qualifyingStacks.length} matching stack
              {qualifyingStacks.length === 1 ? '' : 's'})
            </span>

            {qualifyingStacks.length === 0 ? (
              <div className={`p-3.5 text-center text-neutral-400 ${SURFACE_THEMES.well}`}>
                You do not hold at least <strong className="text-ivory">{order.wantQty}x</strong> of any badge matching these criteria.
              </div>
            ) : (
              <div className={`pt-3.5 px-3 pb-2.5 grid grid-cols-4 sm:grid-cols-5 gap-2 max-h-48 overflow-y-auto custom-scrollbar ${SURFACE_THEMES.well}`}>
                {qualifyingStacks.map((st) => {
                  const isSel = st.badgeId === selectedBadgeId;
                  return (
                    <div key={st.badgeId} className="flex flex-col items-center gap-1 min-w-0">
                      <BadgeCard
                        tier={st.tier}
                        projectId={st.projectId}
                        shape={st.shape}
                        count={st.count}
                        isSelected={isSel}
                        onClick={() => setSelectedBadgeId(st.badgeId)}
                      />
                      <span
                        className={`text-[10px] truncate w-full text-center ${
                          isSel ? 'text-emerald-300 font-semibold' : 'text-neutral-400'
                        }`}
                      >
                        {formatBadgeProjectName(st.projectId, st.shape === 'wildcard')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {localError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-800/60 bg-red-950/40 p-2.5 text-[11px] text-red-200">
              <AlertCircle size={14} className="text-red-400 shrink-0 mt-0.5" />
              <span>{localError}</span>
            </div>
          )}

          {/* Non-custodial assurance */}
          <div className="flex items-start gap-2 px-2.5 py-2 rounded-lg border border-emerald-800/35 bg-emerald-950/20 text-[11px] text-emerald-200/90">
            <ShieldCheck size={14} className="text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Non-custodial atomic swap: both badge transfers execute together or revert completely.
              {chainMode === 'sepolia' && !isSwapApproved && (
                <> Approval for <strong className="text-ivory">BadgeSwap</strong> is bundled automatically in this transaction.</>
              )}
            </span>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-bronze-bright/12">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isSubmitting}
              onClick={onClose}
              className={`h-9 px-3.5 text-xs rounded-xl cursor-pointer ${CONTROL_THEMES.ctaSecondary}`}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!selectedStack || isSubmitting || !order.isFillable}
              onClick={() => void handleConfirm()}
              className={`h-9 px-4 text-xs font-bold rounded-xl inline-flex items-center gap-1.5 ${
                selectedStack && !isSubmitting && order.isFillable
                  ? `${CONTROL_THEMES.ctaGlossyEmerald} cursor-pointer active:scale-95`
                  : CONTROL_THEMES.ctaDisabled
              }`}
            >
              <Check size={14} />
              <span>
                {isSubmitting ? 'Swapping...' : 'Confirm Atomic Swap'}
              </span>
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
