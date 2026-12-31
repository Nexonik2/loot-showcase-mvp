// src/components/trade/TradeHub.tsx

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Crown,
  ListChecks,
  PlusCircle,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import WorkbenchHelpBanner from '@/components/dashboard/WorkbenchHelpBanner';
import SwapBoardTab from './SwapBoardTab';
import PostOfferTab from './PostOfferTab';
import MyOrdersTab from './MyOrdersTab';
import FillOrderModal from './FillOrderModal';
import { useShowcaseStore } from '@/store/useShowcaseStore';
import { useChainStore } from '@/store/useChainStore';
import { SANDBOX_PLAYER_ADDRESS, useTradeStore } from '@/store/useTradeStore';
import { isBadgeSwapConfigured } from '@/lib/starknet/config';
import {
  ORDER_STATUS_OPEN,
  addressesEqual,
  type SwapOrder,
} from '@/lib/starknet/badgeSwap';
import { CONTROL_THEMES, SURFACE_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

type TradeSubTab = 'board' | 'post' | 'mine';

const TRADE_HELP_BULLETS = [
  'Strictly non-custodial badge-to-badge barter: your badges stay in your wallet until a trade executes atomically.',
  'Use Want Criteria (Tier / Project / Shape / Wildcard) to ask for exact badges or synergy-compatible substitutes.',
  'Trading freezes automatically on Day 50 with zero trapped escrow; Post-Season lets you rearrange your Showcase for free.',
];

interface TradeHubProps {
  selectedOfferBadgeId: number | null;
  onSelectOfferBadgeId: (badgeId: number | null) => void;
  deepLinkOrderId?: number | null;
  onClearDeepLink?: () => void;
  onNavigateShowcase?: () => void;
}

export default function TradeHub({
  selectedOfferBadgeId,
  onSelectOfferBadgeId,
  deepLinkOrderId = null,
  onClearDeepLink,
  onNavigateShowcase,
}: TradeHubProps) {
  const currentDay = useShowcaseStore((s) => s.currentDay);
  const chainMode = useChainStore((s) => s.mode);
  const starknetAddress = useChainStore((s) => s.starknetAddress);
  const isPostSeason = useChainStore((s) => s.isPostSeason);

  const activeOrders = useTradeStore((s) => s.activeOrders);
  const myOrders = useTradeStore((s) => s.myOrders);
  const incomingOffers = useTradeStore((s) => s.incomingOffers);
  const sandboxOrders = useTradeStore((s) => s.sandboxOrders);
  const isLoading = useTradeStore((s) => s.isLoading);
  const refreshOrders = useTradeStore((s) => s.refreshOrders);
  const fetchOrderById = useTradeStore((s) => s.fetchOrderById);
  const resetSandboxOrders = useTradeStore((s) => s.resetSandboxOrders);

  const [subTab, setSubTab] = useState<TradeSubTab>('board');
  const [inspectOrder, setInspectOrder] = useState<SwapOrder | null>(null);
  const [linkToast, setLinkToast] = useState<string | null>(null);
  const [recentPostedOrderId, setRecentPostedOrderId] = useState<number | null>(null);
  const [copiedRecentLink, setCopiedRecentLink] = useState(false);

  const isSepolia = chainMode === 'sepolia';
  const isFrozen = isSepolia ? isPostSeason : currentDay > 50;

  useEffect(() => {
    void refreshOrders();
  }, [chainMode, starknetAddress, refreshOrders]);

  // Switch to Post Offer automatically when clicking a badge from desktop inventory
  useEffect(() => {
    if (selectedOfferBadgeId !== null && subTab !== 'post') {
      setSubTab('post');
    }
  }, [selectedOfferBadgeId]);

  // Handle ?trade=<orderId> deep-link
  useEffect(() => {
    if (!deepLinkOrderId) return;
    let cancelled = false;
    void fetchOrderById(deepLinkOrderId).then((order) => {
      if (!cancelled && order) {
        setInspectOrder(order);
      }
      onClearDeepLink?.();
    });
    return () => {
      cancelled = true;
    };
  }, [deepLinkOrderId, fetchOrderById, onClearDeepLink]);

  const effectiveActiveOrders = useMemo(() => {
    if (isSepolia) return activeOrders;
    return sandboxOrders.filter((o) => o.status === ORDER_STATUS_OPEN);
  }, [isSepolia, activeOrders, sandboxOrders]);

  const effectiveMyOrders = useMemo(() => {
    if (isSepolia) return myOrders;
    return sandboxOrders.filter(
      (o) =>
        o.status === ORDER_STATUS_OPEN &&
        addressesEqual(o.maker, SANDBOX_PLAYER_ADDRESS)
    );
  }, [isSepolia, myOrders, sandboxOrders]);

  const effectiveIncomingOffers = useMemo(() => {
    if (isSepolia) return incomingOffers;
    return sandboxOrders.filter(
      (o) =>
        o.status === ORDER_STATUS_OPEN &&
        addressesEqual(o.taker, SANDBOX_PLAYER_ADDRESS)
    );
  }, [isSepolia, incomingOffers, sandboxOrders]);

  const handleCopyLink = (orderId: number) => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}${window.location.pathname}?trade=${orderId}`;
    void navigator.clipboard?.writeText(url);
    setLinkToast(`Copied link for Order #${orderId}`);
    setTimeout(() => setLinkToast(null), 1800);
  };

  return (
    <div className="w-full max-w-xl mx-auto flex flex-col items-center justify-start min-h-0 h-auto lg:h-full lg:flex-1 p-3.5 sm:p-5 gap-3 overflow-y-auto custom-scrollbar">
      <WorkbenchHelpBanner
        tipId="trade"
        title="How P2P Badge Trading Works"
        bullets={TRADE_HELP_BULLETS}
      />

      {/* Mode / Day-50 Banner */}
      {isFrozen ? (
        <div className={`w-full p-3 border-amber-600/50 bg-amber-950/30 flex flex-wrap items-center justify-between gap-2 ${SURFACE_THEMES.well}`}>
          <span className="text-xs text-amber-200 font-medium">
            Badge trading closed at Day 50. Zero badges are trapped in escrow.
          </span>
          {onNavigateShowcase && (
            <button
              type="button"
              onClick={onNavigateShowcase}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${CONTROL_THEMES.chipActive}`}
            >
              <Crown size={12} />
              <span>Open Showcase</span>
            </button>
          )}
        </div>
      ) : isSepolia && !isBadgeSwapConfigured() ? (
        <div className={`w-full p-3 text-xs text-amber-200 border-amber-700/50 bg-amber-950/30 ${SURFACE_THEMES.well}`}>
          BadgeSwap contract address is not configured yet.
        </div>
      ) : null}

      {/* Top Sub-Tab Switcher + Refresh */}
      <div className="w-full flex items-center gap-2 shrink-0">
        <div className={`flex-1 grid grid-cols-3 text-[11px] ${CONTROL_THEMES.tabRail}`}>
          <button
            type="button"
            onClick={() => setSubTab('board')}
            className={`h-8 rounded-lg inline-flex items-center justify-center gap-1 transition-all cursor-pointer ${
              subTab === 'board' ? CONTROL_THEMES.tabActive : CONTROL_THEMES.tabInactive
            }`}
          >
            <ArrowLeftRight size={12} className={subTab === 'board' ? 'text-sky-400' : ''} />
            <span>Board</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('post')}
            className={`h-8 rounded-lg inline-flex items-center justify-center gap-1 transition-all cursor-pointer ${
              subTab === 'post' ? CONTROL_THEMES.tabActive : CONTROL_THEMES.tabInactive
            }`}
          >
            <PlusCircle size={12} className={subTab === 'post' ? 'text-emerald-400' : ''} />
            <span>Post</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('mine')}
            className={`relative h-8 rounded-lg inline-flex items-center justify-center gap-1 transition-all cursor-pointer ${
              subTab === 'mine' ? CONTROL_THEMES.tabActive : CONTROL_THEMES.tabInactive
            }`}
          >
            <ListChecks size={12} className={subTab === 'mine' ? 'text-amber-400' : ''} />
            <span>My &amp; OTC</span>
            {effectiveIncomingOffers.length > 0 && (
              <span className={`${CONTROL_THEMES.alertPill} min-w-[16px] h-4 text-[9px] ml-0.5`}>
                {effectiveIncomingOffers.length}
              </span>
            )}
          </button>
        </div>

        {isSepolia ? (
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void refreshOrders()}
            title="Refresh live Sepolia orders"
            className={`h-9 w-9 rounded-xl flex items-center justify-center cursor-pointer shrink-0 ${CONTROL_THEMES.chipIdle}`}
          >
            <RefreshCw size={13} className={isLoading ? 'animate-spin text-sky-400' : ''} />
          </button>
        ) : (
          <button
            type="button"
            onClick={resetSandboxOrders}
            title="Reset simulated Sandbox trade board"
            className={`h-9 w-9 rounded-xl flex items-center justify-center cursor-pointer shrink-0 ${CONTROL_THEMES.chipIdle}`}
          >
            <RotateCcw size={13} />
          </button>
        )}
      </div>

      {/* Transient Link Toast */}
      {linkToast && (
        <div className="w-full px-3 py-1.5 rounded-lg border border-sky-600/40 bg-sky-950/40 text-sky-200 text-[11px] text-center font-medium">
          {linkToast}
        </div>
      )}

      {/* Persistent Confirmation Strip After Posting */}
      {recentPostedOrderId !== null && (
        <div className="w-full flex items-center justify-between gap-2 rounded-xl border border-emerald-600/55 bg-emerald-950/35 px-3 py-2 text-xs text-emerald-200">
          <span className="inline-flex items-center gap-1.5">
            <Check size={14} className="text-emerald-400 shrink-0" />
            <span>
              Order <strong>#{recentPostedOrderId}</strong> posted live!
            </span>
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                handleCopyLink(recentPostedOrderId);
                setCopiedRecentLink(true);
                setTimeout(() => setCopiedRecentLink(false), 1600);
              }}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${CONTROL_THEMES.chipActive}`}
            >
              {copiedRecentLink ? <Check size={11} /> : <Copy size={11} />}
              <span>{copiedRecentLink ? 'Copied!' : 'Copy Trade Link'}</span>
            </button>
            <button
              type="button"
              aria-label="Dismiss posted order notice"
              onClick={() => setRecentPostedOrderId(null)}
              className="text-emerald-300/70 hover:text-white text-[11px] px-1 cursor-pointer"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* Mode Badge */}
      <div className="w-full flex items-center justify-between px-0.5 text-[10px] text-neutral-400">
        <span className={TYPOGRAPHY_THEMES.microLabel}>
          {isSepolia ? 'Live Starknet Sepolia Swap Hub' : 'Local Sandbox Simulated Swap Board'}
        </span>
        <span className="font-mono">
          {effectiveActiveOrders.length} open
        </span>
      </div>

      {/* Active Sub-Tab */}
      <div className="w-full lg:flex-1 min-h-0">
        {subTab === 'board' && (
          <SwapBoardTab
            orders={effectiveActiveOrders}
            onAcceptOrder={(order) => setInspectOrder(order)}
            onCopyLink={handleCopyLink}
            isFrozen={isFrozen}
          />
        )}
        {subTab === 'post' && (
          <PostOfferTab
            selectedOfferBadgeId={selectedOfferBadgeId}
            onSelectOfferBadgeId={onSelectOfferBadgeId}
            isFrozen={isFrozen}
            onPosted={(orderId) => {
              setRecentPostedOrderId(orderId);
              setSubTab('mine');
            }}
          />
        )}
        {subTab === 'mine' && (
          <MyOrdersTab
            myOrders={effectiveMyOrders}
            incomingOffers={effectiveIncomingOffers}
            onAcceptOrder={(order) => setInspectOrder(order)}
            onCopyLink={handleCopyLink}
            isFrozen={isFrozen}
          />
        )}
      </div>

      <FillOrderModal
        order={inspectOrder}
        onClose={() => setInspectOrder(null)}
        onSuccess={() => void refreshOrders()}
      />
    </div>
  );
}
