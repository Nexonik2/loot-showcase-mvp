// src/components/rewards/RewardsModal.tsx

import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Calendar, CheckCircle2 } from 'lucide-react';
import InkDrop from '@/components/ui/InkDrop';
import { Button } from '@/components/ui/button';
import DailyRewardsTab from './DailyRewardsTab';
import SeasonalRewardsTab from './SeasonalRewardsTab';
import ClaimSparkCanvas, { type SparkBurstPayload } from './ClaimSparkCanvas';
import {
  useShowcaseStore,
  BASE_FAUCET_INK,
  computeEffectiveFaucetHolderBps,
  computeNextSeasonWeekStreak,
  type PackType,
} from '@/store/useShowcaseStore';
import { useQuestStore } from '@/store/useQuestStore';
import { useChainStore } from '@/store/useChainStore';
import { SEASONAL_CALENDAR_CONFIG } from '@/lib/calendarData';
import { calculateShowcaseTotalYield } from '@/lib/inscriptionYield';
import { SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

interface RewardsModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode?: 'modal' | 'inline';
  onNavigateActionRoute?: (route: 'forge' | 'gacha' | 'showcase', packType?: PackType) => void;
}

export default function RewardsModal({
  isOpen,
  onClose,
  mode = 'modal',
  onNavigateActionRoute,
}: RewardsModalProps) {
  const [activeTab, setActiveTab] = useState<'daily' | 'seasonal'>('daily');
  const [activeBurst, setActiveBurst] = useState<SparkBurstPayload | null>(null);

  const inkBalance = useShowcaseStore((state) => state.inkBalance);
  const currentDay = useShowcaseStore((state) => state.currentDay);
  const lastClaimDay = useShowcaseStore((state) => state.lastClaimDay);
  const firstClaimDay = useShowcaseStore((state) => state.firstClaimDay);
  const totalCheckins = useShowcaseStore((state) => state.totalCheckins);
  const currentStreak = useShowcaseStore((state) => state.currentStreak);
  const isDailyFaucetClaimed = useShowcaseStore((state) => state.isDailyFaucetClaimed);
  const claimedCalendarDays = useShowcaseStore((state) => state.claimedCalendarDays);
  const claimMultiplierBonus = useShowcaseStore((state) => state.claimMultiplierBonus);
  const holderMultBps = useShowcaseStore((state) => state.holderMultBps);
  const slots = useShowcaseStore((state) => state.slots);
  const claimDailyFaucet = useShowcaseStore((state) => state.claimDailyFaucet);
  const claimCalendarDay = useShowcaseStore((state) => state.claimCalendarDay);
  const addInk = useShowcaseStore((state) => state.addInk);

  const chainMode = useChainStore((state) => state.mode);
  const onchainClaimDailyFaucet = useChainStore((state) => state.onchainClaimDailyFaucet);
  const onchainClaimCalendarDay = useChainStore((state) => state.onchainClaimCalendarDay);
  const onchainClaimCalendarDays = useChainStore((state) => state.onchainClaimCalendarDays);

  const dailyQuests = useQuestStore((state) => state.dailyQuests);
  const weeklyQuests = useQuestStore((state) => state.weeklyQuests);
  const dailyRerollsUsed = useQuestStore((state) => state.dailyRerollsUsed);
  const weeklyRerollsUsed = useQuestStore((state) => state.weeklyRerollsUsed);
  const syncQuests = useQuestStore((state) => state.syncQuests);
  const claimQuestReward = useQuestStore((state) => state.claimQuestReward);
  const rerollQuest = useQuestStore((state) => state.rerollQuest);

  useEffect(() => {
    syncQuests(currentDay);
  }, [currentDay, syncQuests]);

  // Calculate Daily Faucet payout for the Claim All summary (matches Cairo exactly)
  const totalDailyPayout = useMemo(() => {
    const previewStreak = isDailyFaucetClaimed
      ? currentStreak
      : computeNextSeasonWeekStreak(currentStreak, lastClaimDay, currentDay);
    const streakBonusPercent = Math.min(60, previewStreak * 10);
    const effHolderBps = computeEffectiveFaucetHolderBps(
      holderMultBps || 10000,
      firstClaimDay > 0 ? firstClaimDay : currentDay,
      isDailyFaucetClaimed ? totalCheckins : totalCheckins + 1
    );
    const calendarBoostPct = Math.round((claimMultiplierBonus || 0) * 100);
    const totalMultBps = effHolderBps + streakBonusPercent * 100 + calendarBoostPct * 100;
    const faucetBaseClaim = Math.floor((BASE_FAUCET_INK * totalMultBps) / 10000);
    const { claimableYield } = calculateShowcaseTotalYield(slots);
    return faucetBaseClaim + claimableYield;
  }, [currentDay, lastClaimDay, firstClaimDay, totalCheckins, isDailyFaucetClaimed, currentStreak, claimMultiplierBonus, holderMultBps, slots]);

  // 1. Unclaimed count & total claimable Ink for Active Bounties tab
  const { unclaimedBountiesCount, claimableBountiesInk } = useMemo(() => {
    if (chainMode === 'sepolia') {
      const unclaimedFaucet = isDailyFaucetClaimed ? 0 : 1;
      return {
        unclaimedBountiesCount: unclaimedFaucet,
        claimableBountiesInk: isDailyFaucetClaimed ? 0 : totalDailyPayout,
      };
    }
    const readyDaily = dailyQuests.filter((q) => q.isCompleted && !q.isClaimed);
    const readyWeekly = weeklyQuests.filter((q) => q.isCompleted && !q.isClaimed);
    const unclaimedFaucet = isDailyFaucetClaimed ? 0 : 1;

    const questsInk =
      readyDaily.reduce((sum, q) => sum + q.rewardInk, 0) +
      readyWeekly.reduce((sum, q) => sum + q.rewardInk, 0);
    const faucetInk = isDailyFaucetClaimed ? 0 : totalDailyPayout;

    return {
      unclaimedBountiesCount: readyDaily.length + readyWeekly.length + unclaimedFaucet,
      claimableBountiesInk: questsInk + faucetInk,
    };
  }, [chainMode, dailyQuests, weeklyQuests, isDailyFaucetClaimed, totalDailyPayout]);

  // 2. Unclaimed calendar days array & count (sequential M-01 gate: day <= totalCheckins)
  const unclaimedCalendarDays = useMemo(() => {
    const unlockedCheckins = Math.min(40, totalCheckins);
    const claimedSet = new Set(claimedCalendarDays);
    return SEASONAL_CALENDAR_CONFIG.filter(
      (c) => c.day <= unlockedCheckins && !claimedSet.has(c.day)
    ).map((c) => c.day);
  }, [totalCheckins, claimedCalendarDays]);

  const unclaimedCalendarCount = unclaimedCalendarDays.length;

  // Auto-focus Seasonal Calendar tab on open if only calendar rewards are waiting
  useEffect(() => {
    if (isOpen) {
      if (unclaimedBountiesCount === 0 && unclaimedCalendarCount > 0) {
        setActiveTab('seasonal');
      } else if (unclaimedBountiesCount > 0) {
        setActiveTab('daily');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (mode !== 'modal') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, mode]);

  if (!isOpen) return null;

  const triggerSparks = (e: React.MouseEvent, color?: string) => {
    setActiveBurst({ x: e.clientX, y: e.clientY, color });
  };

  const handleClaimDailyInk = (e: React.MouseEvent) => {
    if (chainMode === 'sepolia') {
      triggerSparks(e, '#10b981');
      void onchainClaimDailyFaucet();
      return;
    }
    triggerSparks(e, '#10b981');
    claimDailyFaucet();
  };

  const handleClaimQuest = (questId: string, isWeekly: boolean, e: React.MouseEvent) => {
    if (chainMode === 'sepolia') return;
    triggerSparks(e, isWeekly ? '#a855f7' : '#34d399');
    claimQuestReward(questId, isWeekly, addInk);
  };

  // Batch claim all ready Bounties + Daily Faucet (including any quest completed by claiming the Faucet)
  const handleClaimAllBounties = (e: React.MouseEvent) => {
    if (chainMode === 'sepolia') {
      if (!isDailyFaucetClaimed) {
        triggerSparks(e, '#10b981');
        void onchainClaimDailyFaucet();
      }
      return;
    }
    triggerSparks(e, '#10b981');
    if (!isDailyFaucetClaimed) {
      claimDailyFaucet();
    }
    const freshQuestState = useQuestStore.getState();
    freshQuestState.dailyQuests.forEach((q) => {
      if (q.isCompleted && !q.isClaimed) {
        freshQuestState.claimQuestReward(q.id, false, addInk);
      }
    });
    freshQuestState.weeklyQuests.forEach((q) => {
      if (q.isCompleted && !q.isClaimed) {
        freshQuestState.claimQuestReward(q.id, true, addInk);
      }
    });
  };

  const handleClaimCalendarDay = (day: number, e: React.MouseEvent) => {
    if (chainMode === 'sepolia') {
      triggerSparks(e, '#fbbf24');
      void onchainClaimCalendarDay(day);
      return;
    }
    triggerSparks(e, '#fbbf24');
    claimCalendarDay(day);
  };

  const handleClaimAllCalendar = (days: number[], e: React.MouseEvent) => {
    if (chainMode === 'sepolia') {
      triggerSparks(e, '#fbbf24');
      void onchainClaimCalendarDays(days);
      return;
    }
    triggerSparks(e, '#fbbf24');
    days.forEach((day) => claimCalendarDay(day));
  };

  const handleNavigate = (route: 'forge' | 'gacha' | 'showcase', packType?: PackType) => {
    if (mode === 'modal') {
      onClose();
    }
    onNavigateActionRoute?.(route, packType);
  };

  // Contextual Pinned Claim All Button (Appears whenever multiple Bounties or >=1 Calendar days are waiting)
  const renderPinnedClaimAllBar = () => {
    if (activeTab === 'daily' && unclaimedBountiesCount >= 2) {
      return (
        <Button
          type="button"
          onClick={handleClaimAllBounties}
          className={`w-full h-9 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer ${CONTROL_THEMES.ctaGlossyEmerald}`}
        >
          <span>Claim All ({unclaimedBountiesCount})</span>
          <span className="opacity-60">•</span>
          <span className={`inline-flex items-center gap-1 ${TYPOGRAPHY_THEMES.numericValue}`}>
            +{claimableBountiesInk.toLocaleString()}
            <InkDrop className="text-white fill-white/30" />
          </span>
        </Button>
      );
    }

    if (activeTab === 'seasonal' && unclaimedCalendarCount >= 1) {
      return (
        <Button
          type="button"
          onClick={(e) => handleClaimAllCalendar(unclaimedCalendarDays, e)}
          className={`w-full h-9 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer ${CONTROL_THEMES.ctaGlossyEmerald}`}
        >
          <span>
            {`Claim All Unlocked (${unclaimedCalendarCount} ${
              unclaimedCalendarCount === 1 ? 'Day' : 'Days'
            })`}
          </span>
        </Button>
      );
    }

    return null;
  };

  const renderSegmentedSwitcher = () => (
    <div className={`grid grid-cols-2 text-xs ${CONTROL_THEMES.tabRail}`}>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setActiveTab('daily')}
        className={`h-9 rounded-lg tracking-normal transition-all flex items-center justify-center gap-1.5 cursor-pointer px-2 min-w-0 ${
          activeTab === 'daily'
            ? `${CONTROL_THEMES.tabActive} hover:bg-obsidian-800 hover:text-ivory`
            : CONTROL_THEMES.tabInactive
        }`}
      >
        <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
        <span className="truncate">
          <span className="hidden sm:inline">Active </span>Bounties
        </span>
        {unclaimedBountiesCount > 0 && (
          <span className={`${CONTROL_THEMES.alertPill} shrink-0 ml-0.5`}>
            {unclaimedBountiesCount}
          </span>
        )}
      </Button>

      <Button
        variant="ghost"
        size="sm"
        onClick={() => setActiveTab('seasonal')}
        className={`h-9 rounded-lg tracking-normal transition-all flex items-center justify-center gap-1.5 cursor-pointer px-2 min-w-0 ${
          activeTab === 'seasonal'
            ? `${CONTROL_THEMES.tabActive} hover:bg-obsidian-800 hover:text-ivory`
            : CONTROL_THEMES.tabInactive
        }`}
      >
        <Calendar size={14} className="text-purple-400 shrink-0" />
        <span className="truncate">
          <span className="hidden sm:inline">Seasonal </span>Calendar
          <span className="hidden sm:inline"> ({Math.min(40, totalCheckins)}/40)</span>
        </span>
        {unclaimedCalendarCount > 0 && (
          <span className={`${CONTROL_THEMES.alertPill} shrink-0 ml-0.5`}>
            {unclaimedCalendarCount}
          </span>
        )}
      </Button>
    </div>
  );

  const renderTabBody = () =>
    activeTab === 'daily' ? (
      <DailyRewardsTab
        inkBalance={inkBalance}
        streakCount={currentStreak}
        isDailyClaimed={isDailyFaucetClaimed}
        dailyQuests={dailyQuests}
        weeklyQuests={weeklyQuests}
        dailyRerollsUsed={dailyRerollsUsed}
        weeklyRerollsUsed={weeklyRerollsUsed}
        onClaimDailyInk={handleClaimDailyInk}
        onClaimQuest={handleClaimQuest}
        onRerollQuest={rerollQuest}
        onNavigateRoute={handleNavigate}
      />
    ) : (
      <SeasonalRewardsTab
        currentEpochDay={currentDay}
        unlockedCheckins={Math.min(40, totalCheckins)}
        claimedCalendarDays={claimedCalendarDays}
        onClaimDay={handleClaimCalendarDay}
        onClaimAll={handleClaimAllCalendar}
      />
    );

  // Mobile Inline Tab Mode: Locked viewport height so scroll body never overlaps the bottom footer
  if (mode === 'inline') {
    const pinnedClaimAll = renderPinnedClaimAllBar();

    return (
      <>
        <ClaimSparkCanvas burst={activeBurst} onComplete={() => setActiveBurst(null)} />
        <div className="w-full h-[calc(100dvh-10.75rem)] min-h-[420px] flex flex-col overflow-hidden">
          {/* Independent Scroll Body */}
          <div className="p-3 sm:p-4 pb-6 flex-1 min-h-0 overflow-y-auto custom-scrollbar">
            {renderTabBody()}
          </div>

          {/* Flush Bottom Footer: Claim All Bar + Sub-View Switcher (Zero black gap below) */}
          <div className="shrink-0 p-2.5 bg-obsidian-950/95 border-t border-bronze-bright/15 flex flex-col gap-2">
            {pinnedClaimAll}
            {renderSegmentedSwitcher()}
          </div>
        </div>
      </>
    );
  }

  // Desktop Modal Mode
  const pinnedClaimAll = renderPinnedClaimAllBar();

  return (
    <>
      <ClaimSparkCanvas burst={activeBurst} onComplete={() => setActiveBurst(null)} />

      <AnimatePresence>
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-[#050507]/82 backdrop-blur-md animate-in fade-in duration-200"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className={`relative w-full max-w-3xl h-[92vh] flex flex-col overflow-hidden ${SURFACE_THEMES.modalShell}`}
          >
            {/* Header with Standardized Circular Crimson Close Button */}
            <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b border-bronze-bright/15 bg-obsidian-950/60 shrink-0">
              <h2 className={`${TYPOGRAPHY_THEMES.sectionTitle} text-base sm:text-lg truncate pr-2`}>
                Rewards &amp; Progression
              </h2>

              <button
                type="button"
                onClick={onClose}
                className={CONTROL_THEMES.dismissBtn}
                aria-label="Close modal"
              >
                <X size={15} />
              </button>
            </div>

            {/* Top Segmented Switcher + Pinned Claim All Bar on Desktop */}
            <div className="px-3 sm:px-6 pt-3 pb-2 flex flex-col gap-2 shrink-0 border-b border-bronze-bright/12">
              {renderSegmentedSwitcher()}
              {pinnedClaimAll}
            </div>

            {/* Tab Body */}
            <div className="px-3 sm:px-6 py-3 sm:py-4 overflow-y-auto custom-scrollbar flex-1 min-h-0">
              {renderTabBody()}
            </div>
          </motion.div>
        </div>
      </AnimatePresence>
    </>
  );
}