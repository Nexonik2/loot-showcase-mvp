// src/components/forge/ForgeAltarSlots.tsx

import React from 'react';
import { motion } from 'framer-motion';
import type { Badge } from '@/store/useShowcaseStore';
import BadgeCard from '@/components/BadgeCard';
import { X, Plus } from 'lucide-react';
import { getTierTheme, SURFACE_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

interface ForgeAltarSlotsProps {
  slots: (Badge | null)[];
  onRemoveBadge: (slotIndex: number) => void;
  isValidRecipe: boolean;
  activeTier: number | null;
  strikeStep: number;
}

export default function ForgeAltarSlots({
  slots,
  onRemoveBadge,
  isValidRecipe,
  activeTier,
  strikeStep,
}: ForgeAltarSlotsProps) {
  const activeTheme = activeTier ? getTierTheme(activeTier) : null;
  const strokeColor = activeTheme ? activeTheme.stroke : '#404040';
  const glowColor = activeTheme ? activeTheme.glowColor : 'transparent';

  const slottedCount = slots.filter(Boolean).length;

  const arcTransforms = [
    'translate3d(0, 0, 0)',
    'translate3d(0, 8px, 0)',
    'translate3d(0, 0, 0)',
  ];

  const getStrikeVariant = () => {
    switch (strikeStep) {
      case 1: return { scale: 0.97, transition: { duration: 0.08 } };
      case 2: return { scale: 0.94, transition: { duration: 0.08 } };
      case 3: return { scale: 0.88, opacity: 0.3, transition: { duration: 0.12 } };
      default: return { scale: 1, opacity: 1, transition: { duration: 0.2 } };
    }
  };

  return (
    <div className="relative w-full max-w-xl mx-auto pt-1 flex flex-col items-center">
      {/* Trio Arc Interactive Badges */}
      <motion.div
        animate={getStrikeVariant()}
        className="relative z-10 grid grid-cols-3 gap-3 sm:gap-6 w-full px-1 sm:px-2"
        style={{ willChange: 'transform, opacity' }}
      >
        {[0, 1, 2].map((index) => {
          const badge = slots[index];

          return (
            <div
              key={index}
              className="flex flex-col items-center justify-center transition-transform duration-200"
              style={{ transform: arcTransforms[index] }}
            >
              {badge ? (
                <div
                  className="relative group w-full aspect-square max-w-[100px] xs:max-w-[115px] sm:max-w-[125px] transition-all cursor-pointer"
                  onClick={() => strikeStep === 0 && onRemoveBadge(index)}
                  title="Click anywhere on slot to remove badge"
                >
                  <div
                    className="w-full h-full"
                    style={{
                      filter: isValidRecipe ? `drop-shadow(0 0 10px ${glowColor})` : undefined,
                    }}
                  >
                    <BadgeCard
                      tier={badge.tier}
                      projectId={badge.projectId}
                      shape={badge.shape}
                    />
                  </div>

                  {strikeStep === 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveBadge(index);
                      }}
                      className="absolute top-1 right-1 w-4.5 h-4.5 sm:w-5 sm:h-5 rounded-full bg-red-950/95 border border-red-500/80 text-red-300 hover:bg-red-800 hover:text-white hover:border-red-300 flex items-center justify-center shadow-md transition-all cursor-pointer z-30 hover:scale-110 active:scale-90"
                      title="Remove badge from forge"
                    >
                      <X size={10} strokeWidth={3} />
                    </button>
                  )}
                </div>
              ) : (
                <div
                  className={`w-full aspect-square max-w-[100px] xs:max-w-[115px] sm:max-w-[125px] flex flex-col items-center justify-center p-1.5 sm:p-2 text-center select-none ${SURFACE_THEMES.socketEmpty}`}
                >
                  <div className="w-5 h-5 sm:w-6 sm:h-6 rounded-md border border-bronze-bright/20 bg-obsidian-900/80 flex items-center justify-center mb-1 sm:mb-1.5 opacity-75">
                    <Plus size={12} className="text-bronze-bright/70" />
                  </div>
                  <span className={`text-[10px] font-semibold tracking-normal text-neutral-400 ${TYPOGRAPHY_THEMES.uiLabel}`}>
                    Slot {index + 1}
                  </span>
                  <span className="text-[9px] text-neutral-500 mt-0.5 tracking-normal">Empty</span>
                </div>
              )}
            </div>
          );
        })}
      </motion.div>

      {/* Clean Energy Conduits */}
      <div className="relative w-full h-6 pointer-events-none">
        {slottedCount > 0 && (
          <svg
            className="w-full h-full"
            viewBox="0 0 360 24"
            preserveAspectRatio="none"
            fill="none"
          >
            {slots[0] && (
              <path
                d="M 60 4 C 60 16, 130 18, 180 24"
                stroke={strokeColor}
                strokeWidth={2}
                strokeLinecap="round"
              />
            )}
            {slots[1] && (
              <path
                d="M 180 10 L 180 24"
                stroke={strokeColor}
                strokeWidth={2}
                strokeLinecap="round"
              />
            )}
            {slots[2] && (
              <path
                d="M 300 4 C 300 16, 230 18, 180 24"
                stroke={strokeColor}
                strokeWidth={2}
                strokeLinecap="round"
              />
            )}
          </svg>
        )}
      </div>
    </div>
  );
}