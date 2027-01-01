// src/components/rewards/DailyRewardsTab.tsx

import React, { useState, useEffect, useMemo } from 'react';
import type { Quest } from '@/store/useQuestStore';
import DailyQuestCard from './DailyQuestCard';
import { Button } from '@/components/ui/button';
import { Flame, Check } from 'lucide-react';
import InkDrop from '@/components/ui/InkDrop';
import {
  useShowcaseStore,
  BASE_FAUCET_INK,
  LATE_CATCHUP_WARMUP_CHECKINS,
  LATE_CATCHUP_DURATION_CHECKINS,
  computeEffectiveFaucetHolderBps,
  computeNextSeasonWeekStreak,
  getActiveTutorialStep,
  type PackType,
} from '@/store/useShowcaseStore';
import { useChainStore } from '@/store/useChainStore';
import { calculateShowcaseTotalYield } from '@/lib/inscriptionYield';
import { SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

interface DailyRewardsTabProps {
  inkBalance: number;
  streakCount: number;
  isDailyClaimed: boolean;
  dailyQuests: Quest[];
  weeklyQuests: Quest[];
  dailyRerollsUsed: number;
  weeklyRerollsUsed: number;
  onClaimDailyInk: (event: React.MouseEvent) => void;
  onClaimQuest: (questId: string, isWeekly: boolean, event: React.MouseEvent) => void;
  onRerollQuest: (questId: string, isWeekly: boolean) => void;
  onNavigateRoute: (route: 'forge' | 'gacha' | 'showcase', packType?: PackType) => void;
}

export default function DailyRewardsTab({
  streakCount,
  isDailyClaimed,
  dailyQuests,
  weeklyQuests,
  dailyRerollsUsed,
  weeklyRerollsUsed,
  onClaimDailyInk,
  onClaimQuest,
  onRerollQuest,
  onNavigateRoute,
}: DailyRewardsTabProps) {
  const [timeUntilReset, setTimeUntilReset] = useState<string>('');

  const slots = useShowcaseStore((state) => state.slots);
  const currentDay = useShowcaseStore((state) => state.currentDay);
  const lastClaimDay = useShowcaseStore((state) => state.lastClaimDay);
  const firstClaimDay = useShowcaseStore((state) => state.firstClaimDay);
  const totalCheckins = useShowcaseStore((state) => state.totalCheckins);
  const claimMultiplierBonus = useShowcaseStore((state) => state.claimMultiplierBonus);
  const holderMultBps = useShowcaseStore((state) => state.holderMultBps);
  const tutorialDismissed = useShowcaseStore((state) => state.tutorialDismissed);
  const tutorialProgress = useShowcaseStore((state) => state.tutorialProgress);
  const activeTutorialStep = getActiveTutorialStep(tutorialDismissed, tutorialProgress);
  const chainMode = useChainStore((state) => state.mode);

  useEffect(() => {
    const updateTimer = () => {
      const now = new Date();
      const tomorrow = new Date(now);
      tomorrow.setHours(24, 0, 0, 0);
      const diff = tomorrow.getTime() - now.getTime();

      const h = Math.floor(diff / (1000 * 60 * 60));
      const m = Math.floor((diff / (1000 * 60)) % 60);
      setTimeUntilReset(`${h}h ${m.toString().padStart(2, '0')}m`);
    };

    updateTimer();
    const interval = setInterval(updateTimer, 60000);
    return () => clearInterval(interval);
  }, []);

  const previewStreak = isDailyClaimed
    ? streakCount
    : computeNextSeasonWeekStreak(streakCount, lastClaimDay, currentDay);
  const streakBonusPercent = Math.min(60, previewStreak * 10);
  const previewFirstClaimDay = firstClaimDay > 0 ? firstClaimDay : currentDay;
  const previewCheckins = isDailyClaimed ? totalCheckins : totalCheckins + 1;
  const baseHolderBps = Math.max(10000, holderMultBps || 10000);
  const effHolderBps = computeEffectiveFaucetHolderBps(
    baseHolderBps,
    previewFirstClaimDay,
    previewCheckins
  );
  const catchupBonusBps = Math.max(0, effHolderBps - baseHolderBps);
  const catchupStep = previewCheckins - LATE_CATCHUP_WARMUP_CHECKINS + 1;
  const calendarBoostPct = Math.round((claimMultiplierBonus || 0) * 100);
  const totalMultBps = effHolderBps + streakBonusPercent * 100 + calendarBoostPct * 100;
  const faucetBaseClaim = Math.floor((BASE_FAUCET_INK * totalMultBps) / 10000);

  const { claimableYield: inscriptionYield } = useMemo(
    () => calculateShowcaseTotalYield(slots),
    [slots]
  );

  const totalDailyPayout = faucetBaseClaim + inscriptionYield;
  const emptySlotsCount = Math.max(0, 6 - dailyQuests.length);

  return (
    <div className="flex flex-col gap-3 w-full">
      {/* 1. Daily Streak Faucet Card */}
      <div className={`p-3 flex flex-col items-start gap-2.5 w-full ${SURFACE_THEMES.panelCompact}`}>
        <div className="flex items-center gap-2.5 w-full">
          <div className={`w-9 h-9 flex items-center justify-center shrink-0 ${SURFACE_THEMES.well}`}>
            <Flame size={16} className={isDailyClaimed ? 'text-amber-500/60' : 'text-amber-500'} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className={`${TYPOGRAPHY_THEMES.cardTitle} text-xs sm:text-sm whitespace-nowrap`}>
                Daily Faucet
              </h3>
              <span className={`px-1.5 py-0.5 rounded-full bg-amber-950/60 border border-amber-800/60 text-amber-300 text-[9px] whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue}`}>
                {previewStreak}-Day Streak (+{streakBonusPercent}%)
              </span>
              {holderMultBps > 10000 && (
                <span className={`px-1.5 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-700/60 text-emerald-300 text-[9px] whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue}`}>
                  {(holderMultBps / 10000).toFixed(2).replace(/\.00$/, '.0')}x Holder
                </span>
              )}
              {catchupBonusBps > 0 && (
                <span className={`px-1.5 py-0.5 rounded-full bg-sky-950/60 border border-sky-700/60 text-sky-300 text-[9px] whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue}`}>
                  +{(catchupBonusBps / 10000).toFixed(2)}x Catch-Up ({catchupStep}/{LATE_CATCHUP_DURATION_CHECKINS})
                </span>
              )}
              {claimMultiplierBonus > 0 && (
                <span className={`px-1.5 py-0.5 rounded-full bg-purple-950/60 border border-purple-800/60 text-purple-300 text-[9px] whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue}`}>
                  +{(claimMultiplierBonus * 100).toFixed(0)}% Calendar
                </span>
              )}
            </div>

            <div className={`flex items-center gap-3 text-[11px] text-neutral-400 mt-0.5 leading-tight ${TYPOGRAPHY_THEMES.numericValue}`}>
              <span className="inline-flex items-center gap-1 font-normal">
                Base: <strong className="text-ivory">{faucetBaseClaim}</strong>
                <InkDrop />
              </span>
              {inscriptionYield > 0 && (
                <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                  +{inscriptionYield}
                  <InkDrop />
                  <span>Showcase</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <Button
          variant="ghost"
          onClick={onClaimDailyInk}
          disabled={isDailyClaimed}
          className={`w-full h-9 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-transform ${
            !isDailyClaimed
              ? `${CONTROL_THEMES.ctaGlossyEmerald} cursor-pointer active:scale-95 ${
                  activeTutorialStep === 'claimedInk' ? CONTROL_THEMES.tutorialHighlight : ''
                }`
              : `${CONTROL_THEMES.ctaDisabled} cursor-default`
          }`}
        >
          {isDailyClaimed ? (
            <>
              <Check size={14} />
              <span>Claimed Today</span>
            </>
          ) : (
            <>
              <span>Claim +{totalDailyPayout}</span>
              <InkDrop className="text-white fill-white/30" />
            </>
          )}
        </Button>
      </div>

      {/* 2. Weekly Quests Tray */}
      {chainMode === 'sepolia' && (
        <div className={`px-3 py-2 text-[11px] text-amber-300/90 border-amber-700/40 bg-amber-950/25 ${SURFACE_THEMES.well}`}>
          Daily Faucet &amp; 40-Day Calendar are live on Starknet Sepolia. Weekly &amp; Active Bounties are local Sandbox-only rewards.
        </div>
      )}
      <div className="flex flex-col gap-1.5 w-full">
        <div className="flex items-center justify-between gap-1 text-xs px-0.5">
          <h3 className={`${TYPOGRAPHY_THEMES.sectionTitle} text-xs sm:text-sm truncate`}>
            Weekly Quests
          </h3>
          <span className={`text-[10px] text-neutral-400 shrink-0 whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue}`}>
            Rerolls: {1 - weeklyRerollsUsed}/1
          </span>
        </div>

        <div className="grid grid-cols-1 gap-1.5">
          {weeklyQuests.map((quest) => (
            <DailyQuestCard
              key={quest.id}
              quest={quest}
              onClaim={onClaimQuest}
              onNavigateRoute={onNavigateRoute}
              onReroll={onRerollQuest}
              canReroll={weeklyRerollsUsed < 1}
            />
          ))}
        </div>
      </div>

      {/* 3. Active Bounties Tray */}
      <div className="flex flex-col gap-1.5 w-full">
        <div className="flex items-center justify-between gap-1 text-xs px-0.5">
          <h3 className={`${TYPOGRAPHY_THEMES.sectionTitle} text-xs sm:text-sm truncate`}>
            Active Bounties
          </h3>
          <span className={`text-[10px] text-neutral-400 shrink-0 whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue}`}>
            Rerolls: {1 - dailyRerollsUsed}/1
          </span>
        </div>

        <div className="grid grid-cols-1 gap-1.5">
          {dailyQuests.map((quest) => (
            <DailyQuestCard
              key={quest.id}
              quest={quest}
              onClaim={onClaimQuest}
              onNavigateRoute={onNavigateRoute}
              onReroll={onRerollQuest}
              canReroll={dailyRerollsUsed < 1}
            />
          ))}

          {emptySlotsCount > 0 && (
            <div
              className={`px-3 py-2.5 flex items-center justify-between gap-2 text-[11px] text-neutral-400 ${SURFACE_THEMES.well}`}
            >
              <span>
                {emptySlotsCount} Open Bounty Slot{emptySlotsCount === 1 ? '' : 's'}
              </span>
              <span
                className={`text-[10px] text-neutral-500 whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue}`}
              >
                Refills in {timeUntilReset}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}