// src/components/rewards/CalendarDayCard.tsx

import React from 'react';
import type { CalendarRewardConfig } from './types';
import { Button } from '@/components/ui/button';
import { Check, Lock, Crown, Zap } from 'lucide-react';
import BadgeCard from '@/components/BadgeCard';
import { SealedPackIcon } from '@/components/ui/ReliquaryIcons';
import InkDrop from '@/components/ui/InkDrop';
import {
  TIER_THEMES,
  PACK_THEMES,
  SURFACE_THEMES,
  CONTROL_THEMES,
  TYPOGRAPHY_THEMES,
} from '@/lib/theme';

interface CalendarDayCardProps {
  config: CalendarRewardConfig;
  currentDayProgress: number;
  isClaimed: boolean;
  isCurrentDay: boolean;
  onClaim: (day: number, event: React.MouseEvent) => void;
}

const GLOSSY_BLUE_CTA =
  'relative overflow-hidden border border-blue-400/70 bg-gradient-to-b from-blue-600/90 via-blue-700/90 to-blue-950/95 hover:from-blue-500/95 hover:to-blue-900/95 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_0_16px_rgba(59,130,246,0.28)]';

interface CalendarThemeStyle {
  titleColor: string;
  dayBadge: string;
  currentDayTile: string;
  availableRow: string;
  lockedMilestoneBorder: string;
  claimBtn: string;
}

function resolveCalendarTheme(config: CalendarRewardConfig): CalendarThemeStyle {
  switch (config.type) {
    case 'engine_builder':
      return {
        titleColor: 'text-amber-300',
        dayBadge: 'bg-amber-950/80 border-amber-500/80 text-amber-300',
        currentDayTile:
          'border-2 border-amber-400 bg-amber-950/60 text-amber-200 shadow-[0_0_12px_rgba(245,158,11,0.3)]',
        availableRow: 'border-amber-500/70 shadow-[0_0_16px_rgba(245,158,11,0.18)]',
        lockedMilestoneBorder: 'border-amber-900/50',
        claimBtn: CONTROL_THEMES.ctaGlossyAmber,
      };
    case 'gacha': {
      const pack = config.packType ?? 'explorer';
      const pt = PACK_THEMES[pack];
      const ctaMap = {
        explorer: CONTROL_THEMES.ctaGlossyEmerald,
        adventurer: GLOSSY_BLUE_CTA,
        degen: CONTROL_THEMES.ctaGlossyPurple,
      } as const;
      const glowMap = {
        explorer: 'shadow-[0_0_16px_rgba(16,185,129,0.18)]',
        adventurer: 'shadow-[0_0_16px_rgba(59,130,246,0.18)]',
        degen: 'shadow-[0_0_16px_rgba(168,85,247,0.18)]',
      } as const;
      return {
        titleColor: pt.text,
        dayBadge: pt.badge,
        currentDayTile: `border-2 ${pt.border} ${pt.bgMuted} ${pt.text}`,
        availableRow: `${pt.border} ${glowMap[pack]}`,
        lockedMilestoneBorder: pt.borderMuted,
        claimBtn: ctaMap[pack],
      };
    }
    case 'utility': {
      const tier = config.wildcardTier ?? 4;
      const tt = TIER_THEMES[tier] ?? TIER_THEMES[4];
      const ctaMap: Record<number, string> = {
        2: CONTROL_THEMES.ctaGlossyPurple,
        3: GLOSSY_BLUE_CTA,
        4: CONTROL_THEMES.ctaGlossyEmerald,
      };
      return {
        titleColor: tt.text,
        dayBadge: `${tt.bgSubtle} ${tt.border} ${tt.text}`,
        currentDayTile: `border-2 ${tt.border} ${tt.bgSubtle} ${tt.text}`,
        availableRow: `${tt.border} shadow-[0_0_16px_${tt.glowColor}]`,
        lockedMilestoneBorder: tt.muted,
        claimBtn: ctaMap[tier] ?? CONTROL_THEMES.ctaGlossyEmerald,
      };
    }
    case 'trophy':
      return {
        titleColor: 'text-yellow-300',
        dayBadge: 'bg-yellow-950/80 border-yellow-500/80 text-yellow-300',
        currentDayTile:
          'border-2 border-yellow-400 bg-yellow-950/60 text-yellow-200 shadow-[0_0_14px_rgba(250,204,21,0.35)]',
        availableRow:
          'border-yellow-500/80 bg-gradient-to-r from-yellow-950/30 via-obsidian-900/95 to-obsidian-950/95 shadow-[0_0_20px_rgba(234,179,8,0.22)]',
        lockedMilestoneBorder:
          'border-yellow-500/45 bg-gradient-to-r from-yellow-950/25 via-obsidian-900/95 to-obsidian-950/95',
        claimBtn: CONTROL_THEMES.ctaGlossyAmber,
      };
    case 'resource':
    default:
      return {
        titleColor: 'text-emerald-400',
        dayBadge: 'bg-obsidian-950 border-emerald-600/70 text-emerald-400',
        currentDayTile:
          'border-2 border-emerald-400 bg-emerald-950/55 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.28)]',
        availableRow: 'border-emerald-600/65 shadow-[0_0_12px_rgba(16,185,129,0.14)]',
        lockedMilestoneBorder: 'border-bronze-bright/12',
        claimBtn: CONTROL_THEMES.ctaGlossyEmerald,
      };
  }
}

export default function CalendarDayCard({
  config,
  currentDayProgress,
  isClaimed,
  isCurrentDay,
  onClaim,
}: CalendarDayCardProps) {
  const isAvailable = config.day <= currentDayProgress && !isClaimed;
  const isLocked = config.day > currentDayProgress;
  const isMilestone = config.type !== 'resource';
  const theme = resolveCalendarTheme(config);
  const packTheme = config.packType ? PACK_THEMES[config.packType] : null;

  const rowSurfaceClass = isMilestone
    ? `${SURFACE_THEMES.panelCompact} p-2.5 sm:p-3 ${
        isClaimed
          ? 'bg-emerald-950/20 border-emerald-900/40 opacity-70'
          : isAvailable
            ? theme.availableRow
            : `${theme.lockedMilestoneBorder} opacity-75`
      }`
    : `${SURFACE_THEMES.well} px-2.5 py-2 sm:px-3 sm:py-2 ${
        isClaimed
          ? 'bg-emerald-950/15 border-emerald-900/35 opacity-65'
          : isAvailable
            ? theme.availableRow
            : 'opacity-45 hover:bg-obsidian-850/55'
      }`;

  const renderMilestoneArt = () => {
    if (!isMilestone) return null;

    if (config.type === 'utility') {
      return (
        <div className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 pointer-events-none flex items-center justify-center">
          <BadgeCard tier={config.wildcardTier ?? 4} projectId="wildcard" shape="wildcard" />
        </div>
      );
    }

    if (config.type === 'gacha' && packTheme) {
      return (
        <div
          className={`w-9 h-9 sm:w-10 sm:h-10 rounded-lg border flex items-center justify-center shrink-0 ${packTheme.borderMuted} ${packTheme.bgMuted}`}
        >
          <SealedPackIcon size={19} className={packTheme.icon} />
        </div>
      );
    }

    if (config.type === 'engine_builder') {
      return (
        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg border border-amber-500/35 bg-amber-950/45 flex items-center justify-center shrink-0">
          <Zap size={17} className="text-amber-400" />
        </div>
      );
    }

    if (config.type === 'trophy') {
      return (
        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg border border-yellow-400/50 bg-yellow-950/50 shadow-[0_0_12px_rgba(250,204,21,0.22)] flex items-center justify-center shrink-0">
          <Crown size={18} className="text-yellow-300" />
        </div>
      );
    }

    return null;
  };

  return (
    <div
      className={`relative flex items-center justify-between gap-2.5 transition-all duration-200 select-none ${rowSurfaceClass}`}
    >
      {/* Left: Day Node, Game Art & Reward Title */}
      <div className="flex items-center gap-2.5 sm:gap-3 flex-1 min-w-0">
        {/* Day Number Tile */}
        <div
          className={`flex flex-col items-center justify-center rounded-lg sm:rounded-xl border shrink-0 transition-colors ${TYPOGRAPHY_THEMES.numericValue} ${
            isMilestone ? 'w-9 h-9 sm:w-10 sm:h-10' : 'w-8 h-8 sm:w-9 sm:h-9'
          } ${
            isCurrentDay && !isClaimed
              ? theme.currentDayTile
              : isAvailable
                ? theme.dayBadge
                : isClaimed
                  ? 'bg-emerald-950/40 border-emerald-900/60 text-emerald-400/80'
                  : 'bg-obsidian-950 border-bronze-bright/12 text-neutral-500'
          }`}
        >
          <span className="text-[8px] font-sans font-semibold tracking-normal leading-none opacity-75">
            Day
          </span>
          <span className="text-[11px] sm:text-xs font-black leading-tight">{config.day}</span>
        </div>

        {/* Real Milestone Art Preview */}
        {renderMilestoneArt()}

        {/* Reward Title & Optional Subtitle */}
        <div className="flex flex-col min-w-0 flex-1">
          {config.type === 'resource' ? (
            <h4
              className={`text-xs sm:text-sm leading-tight whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue} ${
                isClaimed ? 'text-neutral-500' : theme.titleColor
              }`}
            >
              +{config.inkAmount ?? 150}{' '}
              <InkDrop
                className={
                  isClaimed
                    ? 'text-neutral-500 fill-neutral-500/20'
                    : 'text-emerald-400 fill-emerald-400/25'
                }
              />
            </h4>
          ) : (
            <h4
              className={`font-display font-medium tracking-normal leading-tight break-words text-xs sm:text-sm ${
                isClaimed ? 'text-neutral-500' : theme.titleColor
              }`}
            >
              {config.title}
            </h4>
          )}

          {config.description && (
            <p className="text-[10px] sm:text-[11px] text-neutral-400 leading-snug break-words mt-0.5">
              {config.description}
            </p>
          )}
        </div>
      </div>

      {/* Right: State Readout & Claim CTA */}
      <div className="shrink-0 flex items-center pl-1">
        {isClaimed ? (
          <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-950/40 border border-emerald-900/60 text-emerald-400 text-[10px] sm:text-xs font-mono">
            <Check size={12} className="text-emerald-400" />
            <span className="hidden sm:inline font-semibold">Claimed</span>
          </div>
        ) : isAvailable ? (
          <Button
            size="sm"
            onClick={(e) => onClaim(config.day, e)}
            className={`h-7 px-3 text-[11px] font-bold rounded-lg cursor-pointer active:scale-95 transition-all flex items-center gap-1 ${theme.claimBtn}`}
          >
            <span>Claim</span>
          </Button>
        ) : isLocked ? (
          <div className="flex items-center justify-center w-7 h-7 rounded-lg bg-obsidian-950/70 border border-bronze-bright/12 text-neutral-500">
            <Lock size={12} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
