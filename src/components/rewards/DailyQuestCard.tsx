// src/components/rewards/DailyQuestCard.tsx

import React from 'react';
import type { Quest } from '@/store/useQuestStore';
import type { PackType } from '@/store/useShowcaseStore';
import { Button } from '@/components/ui/button';
import { Check, RefreshCw } from 'lucide-react';
import InkDrop from '@/components/ui/InkDrop';
import { SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

interface DailyQuestCardProps {
  quest: Quest;
  onClaim: (questId: string, isWeekly: boolean, event: React.MouseEvent) => void;
  onNavigateRoute?: (route: 'forge' | 'gacha' | 'showcase', packType?: PackType) => void;
  onReroll?: (questId: string, isWeekly: boolean) => void;
  canReroll?: boolean;
}

export default function DailyQuestCard({
  quest,
  onClaim,
  onNavigateRoute,
  onReroll,
  canReroll,
}: DailyQuestCardProps) {
  const progressRatio = Math.min(1, quest.currentProgress / quest.target);
  const percent = Math.round(progressRatio * 100);

  const getActionRoute = (): 'forge' | 'gacha' | 'showcase' | undefined => {
    if (quest.type.includes('pack_') || quest.type === 'spend_ink') return 'gacha';
    if (quest.type.includes('forge_') || quest.type === 'wildcard') return 'forge';
    if (quest.type.includes('acquire_') || quest.type.includes('tier_')) return 'gacha';
    if (quest.type === 'inscribe') return 'showcase';
    return undefined;
  };

  const getTargetPackType = (): PackType | undefined => {
    if (quest.type === 'pack_adv') return 'adventurer';
    if (quest.type === 'pack_degen') return 'degen';
    if (quest.type === 'pack_any' || quest.type === 'pack_bulk') return 'explorer';
    return undefined;
  };

  const route = getActionRoute();
  const targetPack = getTargetPackType();

  const getTheme = () => {
    if (quest.isWeekly) {
      return {
        titleColor: 'text-purple-400',
        progressBar: 'bg-purple-500',
        cardBorder: 'border-purple-900/40 hover:border-purple-800/60',
      };
    }
    if (quest.difficulty === 'medium') {
      return {
        titleColor: 'text-blue-400',
        progressBar: 'bg-blue-500',
        cardBorder: 'hover:border-bronze-bright/35',
      };
    }
    return {
      titleColor: 'text-emerald-400',
      progressBar: 'bg-emerald-500',
      cardBorder: 'hover:border-bronze-bright/35',
    };
  };

  const theme = getTheme();
  const isReadyToClaim = quest.isCompleted && !quest.isClaimed;

  const containerSurfaceClass = isReadyToClaim
    ? `${SURFACE_THEMES.panelCompact} border-emerald-500/45 bg-gradient-to-r from-emerald-950/25 via-obsidian-900/95 to-obsidian-950/95 shadow-[0_0_16px_rgba(16,185,129,0.12)]`
    : quest.isClaimed
      ? `${SURFACE_THEMES.well} opacity-60`
      : `${SURFACE_THEMES.well} ${theme.cardBorder}`;

  return (
    <div
      className={`relative flex flex-col sm:flex-row items-stretch sm:items-center justify-between p-3 transition-colors gap-2.5 select-none overflow-hidden ${containerSurfaceClass}`}
    >
      {/* Top/Left: Info Section */}
      <div className="flex flex-col gap-1 flex-1 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <h4 className={`text-xs font-bold truncate shrink min-w-0 ${theme.titleColor}`}>
            {quest.title}
          </h4>
        </div>

        <p className="text-[11px] text-neutral-400 leading-snug break-words">
          {quest.description}
        </p>

        {/* Progress Bar */}
        <div className="flex items-center gap-2 mt-0.5 w-full">
          <div className="flex-1 min-w-0 bg-obsidian-950 rounded-full h-1.5 border border-bronze-bright/12 overflow-hidden">
            <div
              className={`${theme.progressBar} h-full rounded-full transition-all duration-300`}
              style={{ width: `${percent}%` }}
            />
          </div>
          <span className={`text-[10px] text-neutral-500 whitespace-nowrap shrink-0 ${TYPOGRAPHY_THEMES.numericValue}`}>
            {quest.currentProgress}/{quest.target}
          </span>
        </div>
      </div>

      {/* Bottom/Right: Postfix Reward & CTA Section */}
      <div className="flex sm:flex-col items-center sm:items-end justify-between w-full sm:w-auto gap-2 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-bronze-bright/10">
        <div className={`text-xs text-emerald-400 shrink-0 whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue}`}>
          +{quest.rewardInk} <InkDrop />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {canReroll && !quest.isCompleted && !quest.isClaimed && (
            <button
              type="button"
              onClick={() => onReroll?.(quest.id, quest.isWeekly || false)}
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors cursor-pointer active:scale-95 ${CONTROL_THEMES.chipIdle}`}
              title="Reroll Quest"
              aria-label="Reroll Quest"
            >
              <RefreshCw size={12} />
            </button>
          )}

          {quest.isClaimed ? (
            <div className="flex items-center gap-1 text-[11px] font-mono text-neutral-500 px-2 py-0.5 rounded-md bg-obsidian-900/70 border border-bronze-bright/12 shrink-0">
              <Check size={12} className="text-emerald-500" />
              <span>Claimed</span>
            </div>
          ) : quest.isCompleted ? (
            <Button
              size="sm"
              onClick={(e) => onClaim(quest.id, quest.isWeekly || false, e)}
              className={`h-7 px-3 text-xs font-bold rounded-lg cursor-pointer active:scale-95 transition-transform shrink-0 ${CONTROL_THEMES.ctaGlossyEmerald}`}
            >
              Claim
            </Button>
          ) : route && onNavigateRoute ? (
            <Button
              type="button"
              size="sm"
              onClick={() => onNavigateRoute(route, targetPack)}
              className={`h-7 px-3 text-[11px] font-semibold rounded-lg cursor-pointer transition-all active:scale-95 shrink-0 ${CONTROL_THEMES.ctaSecondary}`}
            >
              <span>Go</span>
            </Button>
          ) : quest.currentProgress > 0 ? (
            <span className="text-[10px] font-sans font-medium text-neutral-400 px-1.5 py-0.5 rounded bg-obsidian-900 border border-bronze-bright/12 shrink-0">
              In Progress
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}