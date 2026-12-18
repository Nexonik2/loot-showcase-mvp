// src/components/gacha/PackTierSelector.tsx

import React from 'react';
import { type PackType, PACK_CONFIGS } from '@/store/useShowcaseStore';
import { THEME } from './gachaTheme';
import { SURFACE_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

interface PackTierSelectorProps {
  activePackType: PackType;
  unopenedPacks: Record<PackType, number>;
  onSelectPack: (pack: PackType) => void;
}

const PACK_ORDER: PackType[] = ['explorer', 'adventurer', 'degen'];

const OPAQUE_ACTIVE_PILL: Record<PackType, string> = {
  explorer: 'bg-emerald-950 border-emerald-600 text-emerald-300',
  adventurer: 'bg-blue-950 border-blue-600 text-blue-300',
  degen: 'bg-purple-950 border-purple-600 text-purple-300',
};

export default function PackTierSelector({
  activePackType,
  unopenedPacks,
  onSelectPack,
}: PackTierSelectorProps) {
  return (
    <div className="grid grid-cols-3 gap-2.5 sm:gap-3 w-full max-w-xl mx-auto pt-2 px-1.5 shrink-0">
      {PACK_ORDER.map((packType) => {
        const isActive = activePackType === packType;
        const theme = THEME[packType];
        const config = PACK_CONFIGS[packType];
        const count = unopenedPacks[packType] || 0;

        return (
          <button
            key={packType}
            type="button"
            onClick={() => onSelectPack(packType)}
            className={`relative overflow-visible min-h-[48px] sm:min-h-[52px] px-2.5 sm:px-3 py-2 flex items-center justify-center transition-all cursor-pointer ${
              isActive
                ? `${SURFACE_THEMES.panelCompact} ${theme.border} ${theme.bgMuted} ring-1 ${theme.ring}`
                : `${SURFACE_THEMES.well} ${theme.borderMuted} ${theme.bgMuted} hover:brightness-125`
            }`}
          >
            {/* Opaque Corner Counter Pill */}
            <span
              className={`absolute -top-2 -right-1.5 text-xs px-1.5 py-0.5 rounded-full border shadow-md z-10 leading-none ${TYPOGRAPHY_THEMES.numericValue} ${
                isActive
                  ? OPAQUE_ACTIVE_PILL[packType]
                  : `bg-obsidian-950 ${theme.borderMuted} ${theme.textMuted}`
              }`}
            >
              x{count}
            </span>

            {/* Centered Pack Label Inheriting Pack Color */}
            <span
              className={`text-center text-xs sm:text-sm font-display font-medium tracking-normal leading-snug ${
                isActive ? theme.text : theme.textMuted
              }`}
            >
              {config.name}
            </span>
          </button>
        );
      })}
    </div>
  );
}