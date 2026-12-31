// src/components/forge/ForgeAnvilTrigger.tsx

import React from 'react';
import { Button } from '@/components/ui/button';
import { motion } from 'framer-motion';
import { Hammer, AlertCircle } from 'lucide-react';
import InkDrop from '@/components/ui/InkDrop';
import { CONTROL_THEMES } from '@/lib/theme';

interface ForgeAnvilTriggerProps {
  isValid: boolean;
  isForging: boolean;
  canAfford: boolean;
  totalCost: number;
  batchCount: number;
  slottedCount: number;
  strikeStep: number;
  highlightForge?: boolean;
  onStrike: () => void;
}

export default function ForgeAnvilTrigger({
  isValid,
  isForging,
  canAfford,
  totalCost,
  batchCount,
  slottedCount,
  strikeStep,
  highlightForge = false,
  onStrike,
}: ForgeAnvilTriggerProps) {
  const isReady = isValid && canAfford && !isForging;

  const renderButtonContent = () => {
    if (isForging) {
      if (strikeStep === 1) return <span>Striking Anvil...</span>;
      if (strikeStep === 2) return <span>Forging Core...</span>;
      if (strikeStep === 3) return <span>Transmuting...</span>;
      return <span>Quenching Ingot...</span>;
    }

    if (slottedCount < 3) {
      const remaining = 3 - slottedCount;
      if (slottedCount === 0) return <span>Put in 3 compatible badges</span>;
      return (
        <span>
          Put in {remaining} more badge{remaining > 1 ? 's' : ''} to forge
        </span>
      );
    }

    if (!isValid) return <span>Incompatible badge selection</span>;

    const countLabel = batchCount === 1 ? '1 badge' : `${batchCount} badges`;
    return (
      <span className="truncate">
        Forge {countLabel} ({totalCost.toLocaleString()}{' '}
        <InkDrop
          className={
            isReady ? 'text-white fill-white/30' : 'text-red-400 fill-red-400/25'
          }
        />
        )
      </span>
    );
  };

  return (
    <div className="w-full max-w-xl mx-auto flex flex-col items-center gap-2 mt-1">
      <motion.div
        className="w-full"
        whileTap={isReady ? { scale: 0.98 } : undefined}
        transition={{ duration: 0.1 }}
      >
        <Button
          type="button"
          variant="ghost"
          onClick={onStrike}
          disabled={!isReady}
          className={`w-full h-11 text-xs sm:text-[13px] font-bold rounded-xl tracking-normal transition-all flex items-center justify-center gap-2 ${
            isReady
              ? `${CONTROL_THEMES.ctaGlossyEmerald} cursor-pointer active:scale-[0.99] ${
                  highlightForge ? CONTROL_THEMES.tutorialHighlight : ''
                }`
              : isForging
                ? 'border border-amber-400/60 bg-gradient-to-b from-amber-950/75 to-obsidian-950 text-amber-200 cursor-wait shadow-md'
                : CONTROL_THEMES.ctaDisabled
          }`}
        >
          <motion.div
            animate={
              isForging
                ? {
                    rotate: [0, -35, 15, -35, 15, 0],
                    scale: [1, 1.25, 0.95, 1.25, 0.95, 1],
                  }
                : { rotate: 0, scale: 1 }
            }
            transition={{ duration: 0.65, ease: 'easeInOut' }}
          >
            <Hammer
              size={16}
              className={
                isForging
                  ? 'text-amber-400'
                  : isReady
                    ? 'text-white'
                    : 'text-neutral-500'
              }
            />
          </motion.div>

          <span className="text-[11px] sm:text-xs truncate">
            {renderButtonContent()}
          </span>
        </Button>
      </motion.div>

      {isValid && !canAfford && (
        <div className="flex items-center justify-center gap-1.5 text-[11px] text-red-400 text-center">
          <AlertCircle size={12} className="shrink-0" />
          <span>
            Insufficient <InkDrop className="text-red-400 fill-red-400/25" /> for this batch size.
          </span>
        </div>
      )}
    </div>
  );
}