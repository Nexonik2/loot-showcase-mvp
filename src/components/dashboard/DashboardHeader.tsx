// src/components/dashboard/DashboardHeader.tsx

import React, { useState, useEffect, useMemo } from 'react';
import { Gift, Droplet, Radio, Clock, Flame, Link2, Loader2 } from 'lucide-react';
import { BrandRelicIcon } from '@/components/ui/ReliquaryIcons';
import { Button } from '@/components/ui/button';
import { TIER_THEMES, SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';
import { useFeedStore } from '@/store/useFeedStore';
import { useShowcaseStore } from '@/store/useShowcaseStore';
import { useQuestStore } from '@/store/useQuestStore';
import { useChainStore } from '@/store/useChainStore';
import { SEASONAL_CALENDAR_CONFIG } from '@/lib/calendarData';
import { STARKNET_CONFIG } from '@/lib/starknet/config';
import { truncateAddress } from '@/lib/starknet/evmSessionWallet';
import StarknetWalletModal from '@/components/starknet/StarknetWalletModal';

interface DashboardHeaderProps {
  currentDay: number;
  inkBalance: number;
  onOpenRewards?: () => void;
  highlightRewards?: boolean;
}

const EPOCH_HOURS = 2; // 1 in-game day = 2 real-world hours
const TOTAL_SEASON_DAYS = 50;

export default function DashboardHeader({
  currentDay,
  inkBalance,
  onOpenRewards,
  highlightRewards = false,
}: DashboardHeaderProps) {
  const events = useFeedStore((state) => state.events);
  const advanceDay = useShowcaseStore((state) => state.advanceDay);
  const totalCheckins = useShowcaseStore((state) => state.totalCheckins);
  const isDailyFaucetClaimed = useShowcaseStore((state) => state.isDailyFaucetClaimed);
  const claimedCalendarDays = useShowcaseStore((state) => state.claimedCalendarDays);

  const dailyQuests = useQuestStore((state) => state.dailyQuests);
  const weeklyQuests = useQuestStore((state) => state.weeklyQuests);

  const chainMode = useChainStore((state) => state.mode);
  const starknetAddress = useChainStore((state) => state.starknetAddress);
  const chainTxStatus = useChainStore((state) => state.txStatus);
  const pendingTxCount = useChainStore((state) => state.pendingTxCount);
  const isWalletModalOpen = useChainStore((state) => state.isWalletModalOpen);
  const setWalletModalOpen = useChainStore((state) => state.setWalletModalOpen);
  const refreshAccountAndState = useChainStore((state) => state.refreshAccountAndState);

  const [epochTimeRemaining, setEpochTimeRemaining] = useState<string>('');

  // Sync Starknet Sepolia state on initial load when Sepolia mode is active
  useEffect(() => {
    if (chainMode === 'sepolia' && starknetAddress) {
      void refreshAccountAndState();
    }
  }, [chainMode, starknetAddress, refreshAccountAndState]);

  // Total unclaimed rewards across Daily/Weekly quests (Sandbox only), Daily Faucet, and Seasonal Calendar
  const totalUnclaimedRewards = useMemo(() => {
    if (chainMode === 'sepolia' && !starknetAddress) {
      return 0;
    }

    const unclaimedQuests =
      chainMode === 'sepolia'
        ? 0
        : dailyQuests.filter((q) => q.isCompleted && !q.isClaimed).length +
          weeklyQuests.filter((q) => q.isCompleted && !q.isClaimed).length;

    const unclaimedFaucet = isDailyFaucetClaimed ? 0 : 1;

    const currentProgressDay = Math.min(40, totalCheckins);
    const claimedSet = new Set(claimedCalendarDays);
    const unclaimedCalendar = SEASONAL_CALENDAR_CONFIG.filter(
      (c) => c.day <= currentProgressDay && !claimedSet.has(c.day)
    ).length;

    return unclaimedQuests + unclaimedFaucet + unclaimedCalendar;
  }, [chainMode, starknetAddress, dailyQuests, weeklyQuests, isDailyFaucetClaimed, claimedCalendarDays, totalCheckins]);

  // Continuous real-time countdown (2h local epoch in Sandbox, 24h onchain rollover in Sepolia)
  useEffect(() => {
    const updateEpochTimer = () => {
      if (chainMode === 'sepolia') {
        if (currentDay >= TOTAL_SEASON_DAYS) {
          setEpochTimeRemaining('Season End');
          return;
        }
        const nowSec = Math.floor(Date.now() / 1000);
        const startSec = STARKNET_CONFIG.seasonStartTimestamp || nowSec;
        const elapsed = Math.max(0, nowSec - startSec);
        const remSec = 86400 - (elapsed % 86400);

        const epHours = Math.floor(remSec / 3600);
        const epMinutes = Math.floor((remSec % 3600) / 60);
        const epSeconds = remSec % 60;

        setEpochTimeRemaining(
          `${epHours.toString().padStart(2, '0')}:${epMinutes.toString().padStart(2, '0')}:${epSeconds.toString().padStart(2, '0')}`
        );
        return;
      }

      const now = Date.now();
      const epochMs = EPOCH_HOURS * 60 * 60 * 1000;
      const msIntoCurrentEpoch = now % epochMs;
      const msRemainingInEpoch = epochMs - msIntoCurrentEpoch;

      const epHours = Math.floor(msRemainingInEpoch / (1000 * 60 * 60));
      const epMinutes = Math.floor((msRemainingInEpoch % (1000 * 60 * 60)) / (1000 * 60));
      const epSeconds = Math.floor((msRemainingInEpoch % (1000 * 60)) / 1000);

      setEpochTimeRemaining(
        `${epHours.toString().padStart(2, '0')}:${epMinutes.toString().padStart(2, '0')}:${epSeconds.toString().padStart(2, '0')}`
      );

      if (msRemainingInEpoch < 1000) {
        advanceDay();
      }
    };

    updateEpochTimer();
    const interval = setInterval(updateEpochTimer, 1000);
    return () => clearInterval(interval);
  }, [advanceDay, chainMode, currentDay]);

  // Duplicate events array to form a continuous, seamless loop
  const displayEvents = events.length > 0 ? [...events, ...events] : [];
  const isFinalStretch =
    currentDay >= TOTAL_SEASON_DAYS - 4 && currentDay <= TOTAL_SEASON_DAYS;
  const hasUnclaimed = totalUnclaimedRewards > 0;

  return (
    <>
      {/* Ticker Animation Styling */}
      <style>{`
        @keyframes tickerMarquee {
          0% { transform: translateX(0%); }
          100% { transform: translateX(-50%); }
        }
        .animate-feed-marquee {
          display: flex;
          width: max-content;
          animation: tickerMarquee 35s linear infinite;
        }
        .animate-feed-marquee:hover {
          animation-play-state: paused;
        }
      `}</style>

      {/* Sticky 1-Row Global Status Bar */}
      <nav
        className={`sticky top-2 z-40 flex items-center justify-between ${SURFACE_THEMES.hudBar} px-1.5 py-1.5 min-[400px]:px-2 sm:px-5 sm:py-2.5 lg:px-6 lg:py-3 gap-1 min-[400px]:gap-1.5 sm:gap-3`}
      >
        {/* 1. Left Zone: Branding */}
        <div className="flex items-center gap-1 sm:gap-2 min-w-0 shrink-0">
          <BrandRelicIcon size={18} className="text-bronze-bright w-3.5 h-3.5 min-[400px]:w-4 min-[400px]:h-4 sm:w-5 sm:h-5 shrink-0" />
          <h1 className={`${TYPOGRAPHY_THEMES.brandTitle} text-xs min-[400px]:text-[13px] sm:text-lg lg:text-xl whitespace-nowrap`}>
            Loot Showcase
          </h1>
        </div>

        {/* 2. Center Zone: Dedicated Day & Countdown Pill (Visible on both Mobile & Desktop) */}
        <div className="flex items-center justify-center shrink-0">
          <div
            className={`h-8 sm:h-9 lg:h-10 px-1.5 min-[400px]:px-2 sm:px-3.5 lg:px-4 flex items-center gap-1 min-[400px]:gap-1.5 sm:gap-3 ${
              isFinalStretch
                ? 'rounded-xl border border-red-900/60 bg-red-950/35 text-red-200 shadow-inner'
                : `${SURFACE_THEMES.pillRecessed} text-neutral-300`
            }`}
          >
            <div className={`flex items-center gap-1 text-[11px] sm:text-xs lg:text-sm ${TYPOGRAPHY_THEMES.numericValue}`}>
              {isFinalStretch && (
                <Flame size={13} className="text-red-500 animate-pulse shrink-0" />
              )}
              <span className="whitespace-nowrap text-neutral-400 font-medium">
                <span className="min-[430px]:hidden">D</span>
                <span className="hidden min-[430px]:inline">Day </span>
                <strong className="text-ivory font-extrabold">
                  {currentDay}/{TOTAL_SEASON_DAYS}
                </strong>
              </span>
            </div>

            <span className="h-3.5 w-px bg-bronze-bright/20 shrink-0" />

            <div className={`flex items-center gap-1 sm:gap-1.5 text-amber-400 whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue}`}>
              <Clock size={12} className="hidden min-[400px]:inline shrink-0" />
              <span className="hidden md:inline font-sans text-xs text-neutral-400 font-normal tracking-normal">
                Next:
              </span>
              <span className="text-[11px] sm:text-sm lg:text-base font-extrabold">
                {epochTimeRemaining || '--:--:--'}
              </span>
            </div>
          </div>
        </div>

        {/* 3. Right Zone: Network/Wallet Pill + Compact Droplet Balance Pill + Desktop-Only Rewards Trigger */}
        <div className="flex items-center justify-end gap-1 sm:gap-2 lg:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setWalletModalOpen(true)}
            title="Switch Sandbox / Starknet Sepolia or Connect EVM Wallet"
            className={`h-7 w-7 min-[400px]:h-8 min-[400px]:w-8 sm:w-auto sm:h-9 lg:h-10 px-0 sm:px-3 justify-center rounded-xl border flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold transition-all cursor-pointer active:scale-95 shrink-0 ${
              chainMode === 'sepolia'
                ? 'border-emerald-700/60 bg-emerald-950/45 text-emerald-200 hover:border-emerald-500/80'
                : `${CONTROL_THEMES.chipIdle}`
            }`}
          >
            {pendingTxCount > 0 || chainTxStatus === 'submitting' || chainTxStatus === 'signing' ? (
              <Loader2 size={12} className="animate-spin text-emerald-400 shrink-0" />
            ) : chainMode === 'sepolia' ? (
              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
            ) : (
              <Link2 size={12} className="text-neutral-400 shrink-0" />
            )}
            <span className="whitespace-nowrap hidden sm:inline">
              {chainMode === 'sepolia'
                ? pendingTxCount > 0
                  ? pendingTxCount > 1
                    ? `Syncing (${pendingTxCount})`
                    : 'Syncing'
                  : starknetAddress
                    ? truncateAddress(starknetAddress)
                    : 'Sepolia'
                : 'Sandbox'}
            </span>
          </button>

          <div
            title="Available Currency"
            className={`h-8 sm:h-9 lg:h-10 px-1.5 min-[400px]:px-2 sm:px-3.5 lg:px-4 ${SURFACE_THEMES.pillRecessed} flex items-center gap-1 sm:gap-1.5 select-none shrink-0`}
          >
            <span className={`${TYPOGRAPHY_THEMES.numericValue} font-extrabold text-emerald-400 text-[11px] sm:text-sm lg:text-base whitespace-nowrap`}>
              {inkBalance.toLocaleString()}
            </span>
            <Droplet
              size={14}
              className="text-emerald-400 fill-emerald-400/25 shrink-0"
            />
          </div>

          {/* Desktop-Only Rewards Button (On mobile, Rewards lives in the 5th bottom dock tab) */}
          <div className="hidden lg:inline-flex relative shrink-0">
            {hasUnclaimed && (
              <span className={`absolute -top-1.5 -right-1.5 z-20 pointer-events-none ${CONTROL_THEMES.alertPill}`}>
                {totalUnclaimedRewards}
              </span>
            )}

            <Button
              variant="outline"
              onClick={onOpenRewards}
              className={`h-10 px-5 rounded-xl transition-all active:scale-95 cursor-pointer flex items-center gap-2 ${
                hasUnclaimed
                  ? CONTROL_THEMES.ctaGlossyPurple
                  : 'ui-keep-dark relative overflow-hidden border-bronze-bright/25 bg-gradient-to-b from-purple-950/75 via-neutral-900/95 to-neutral-950/95 hover:border-bronze-bright/45 hover:from-purple-900/80 hover:to-neutral-900 text-purple-100 hover:text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
              } ${highlightRewards ? CONTROL_THEMES.tutorialHighlight : ''}`}
            >
              {/* Top Specular Glass Lip */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/15 to-transparent"
              />

              {/* Periodic Glossy Sheen Sweep When Rewards Are Unclaimed */}
              {hasUnclaimed && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 overflow-hidden"
                >
                  <span
                    className="animate-btn-gloss-loop block w-1/2 h-[150%] -top-[25%] relative"
                    style={{
                      background:
                        'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.34) 50%, transparent 100%)',
                    }}
                  />
                </span>
              )}

              <Gift size={15} className="relative z-10 text-purple-200 shrink-0" />
              <span className="relative z-10 font-semibold text-sm tracking-normal">Rewards</span>
            </Button>
          </div>
        </div>
      </nav>

      {/* Infinite Auto-Scrolling Public Chronicle */}
      <div className={`${SURFACE_THEMES.well} w-full px-2 py-1 sm:px-2.5 sm:py-1.5 flex items-center overflow-hidden`}>
        <div className="flex items-center gap-1.5 text-neutral-400 font-sans text-[10px] sm:text-[11px] font-semibold tracking-normal mr-3 pl-1 pr-3 -my-1.5 py-1.5 shrink-0 border-r border-bronze-bright/15 z-10 bg-obsidian-950/95">
          <Radio size={12} className="text-emerald-400 animate-pulse" />
          <span>Chronicle</span>
        </div>

        <div className="overflow-hidden w-full relative">
          <div className="animate-feed-marquee flex items-center gap-6 text-xs text-neutral-300 font-sans">
            {displayEvents.map((evt, idx) => {
              const tierStyle =
                evt.tier && TIER_THEMES[evt.tier] ? TIER_THEMES[evt.tier].text : 'text-amber-400';

              return (
                <div
                  key={`${evt.id}-${idx}`}
                  className="inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  {evt.isPlayer ? (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 font-mono font-bold text-[10px] leading-none">
                      YOU
                    </span>
                  ) : (
                    <span className="inline-flex items-center font-bold text-neutral-200 font-mono text-xs leading-none">
                      {evt.actor}
                    </span>
                  )}
                  <span className="text-neutral-400 leading-none">{evt.actionText}</span>
                  <span className={`font-semibold leading-none ${tierStyle}`}>
                    {evt.highlightText}
                  </span>
                  <span className="opacity-25 text-neutral-600 select-none ml-4">•</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <StarknetWalletModal isOpen={isWalletModalOpen} onClose={() => setWalletModalOpen(false)} />
    </>
  );
}