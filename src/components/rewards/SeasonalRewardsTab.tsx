// src/components/rewards/SeasonalRewardsTab.tsx

import React, { useRef, useEffect } from 'react';
import CalendarDayCard from './CalendarDayCard';
import { SEASONAL_CALENDAR_CONFIG } from '@/lib/calendarData';
import { Button } from '@/components/ui/button';
import { Calendar, Zap, ShieldCheck, Target } from 'lucide-react';
import { SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

interface SeasonalRewardsTabProps {
  currentEpochDay: number;
  unlockedCheckins: number;
  claimedCalendarDays: number[];
  onClaimDay: (day: number, event: React.MouseEvent) => void;
  onClaimAll?: (unclaimedDays: number[], event: React.MouseEvent) => void;
}

export default function SeasonalRewardsTab({
  unlockedCheckins,
  claimedCalendarDays,
  onClaimDay,
}: SeasonalRewardsTabProps) {
  const currentClaimedSet = new Set(claimedCalendarDays);
  const currentProgressDay = Math.min(40, unlockedCheckins);

  const activeDayNodeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeDayNodeRef.current) {
      activeDayNodeRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, []);

  const handleJumpToToday = () => {
    if (activeDayNodeRef.current) {
      activeDayNodeRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  };

  const boostMilestones = [2, 5, 9, 14, 22];
  const boostStepsClaimed = boostMilestones.filter((d) => currentClaimedSet.has(d)).length;
  const cumulativeBoost = boostStepsClaimed * 5;

  return (
    <div className="flex flex-col gap-3.5">
      {/* 1. Header Metrics Ribbon */}
      <div className={`grid grid-cols-3 gap-2 sm:gap-3 p-2.5 sm:p-3 ${SURFACE_THEMES.well}`}>
        <div className="flex items-center gap-2 min-w-0">
          <div className="hidden sm:flex w-8 h-8 rounded-lg bg-obsidian-900/80 border border-bronze-bright/15 items-center justify-center shrink-0">
            <Calendar size={14} className="text-purple-400" />
          </div>
          <div className="min-w-0">
            <span className={`${TYPOGRAPHY_THEMES.microLabel} text-[10px] block leading-tight truncate`}>
              Check-ins
            </span>
            <span className={`text-xs text-ivory ${TYPOGRAPHY_THEMES.numericValue}`}>
              {currentProgressDay} / 40
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 min-w-0">
          <div className="hidden sm:flex w-8 h-8 rounded-lg bg-obsidian-900/80 border border-bronze-bright/15 items-center justify-center shrink-0">
            <Zap size={14} className="text-amber-400" />
          </div>
          <div className="min-w-0">
            <span className={`${TYPOGRAPHY_THEMES.microLabel} text-[10px] block leading-tight truncate`}>
              Faucet Boost
            </span>
            <span className={`text-xs text-amber-400 ${TYPOGRAPHY_THEMES.numericValue}`}>
              +{cumulativeBoost}%
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 min-w-0">
          <div className="hidden sm:flex w-8 h-8 rounded-lg bg-obsidian-900/80 border border-bronze-bright/15 items-center justify-center shrink-0">
            <ShieldCheck size={14} className="text-emerald-400" />
          </div>
          <div className="min-w-0">
            <span className={`${TYPOGRAPHY_THEMES.microLabel} text-[10px] block leading-tight truncate`}>
              Grace Days
            </span>
            <span className={`text-xs text-emerald-400 ${TYPOGRAPHY_THEMES.numericValue}`}>
              10 Days
            </span>
          </div>
        </div>
      </div>

      {currentProgressDay === 0 && (
        <div className={`px-3 py-2 text-[11px] text-amber-300/90 border-amber-700/40 bg-amber-950/25 ${SURFACE_THEMES.well}`}>
          Claim your Daily Faucet to unlock Day 1. Calendar days unlock sequentially per check-in.
        </div>
      )}

      {/* 2. Track Navigation Bar (Jump to Day stays permanently accessible) */}
      <div className="flex items-center justify-between gap-2 px-1">
        <span className={`${TYPOGRAPHY_THEMES.sectionTitle} text-xs sm:text-sm`}>
          40-Day Milestones
        </span>

        {currentProgressDay > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={handleJumpToToday}
            className={`h-7 px-2.5 text-[11px] font-medium rounded-lg flex items-center gap-1 cursor-pointer shrink-0 ${CONTROL_THEMES.ctaSecondary}`}
          >
            <Target size={11} className="text-emerald-400" />
            <span>Jump to Day {currentProgressDay}</span>
          </Button>
        )}
      </div>

      {/* 3. Vertical Linear Battle Pass List */}
      <div className="flex flex-col gap-2">
        {SEASONAL_CALENDAR_CONFIG.map((config) => {
          const isCurrent = config.day === currentProgressDay;
          return (
            <div
              key={config.day}
              ref={isCurrent ? activeDayNodeRef : undefined}
            >
              <CalendarDayCard
                config={config}
                currentDayProgress={currentProgressDay}
                isClaimed={currentClaimedSet.has(config.day)}
                isCurrentDay={isCurrent}
                onClaim={onClaimDay}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}