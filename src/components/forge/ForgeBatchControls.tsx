// src/components/forge/ForgeBatchControls.tsx

import React from 'react';
import { Button } from '@/components/ui/button';
import { RotateCcw, Plus, Minus, Wand2 } from 'lucide-react';
import InkDrop from '@/components/ui/InkDrop';
import { SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

interface ForgeBatchControlsProps {
  batchCount: number;
  maxBatchCount: number;
  costPerCraft: number;
  inkBalance: number;
  isValidRecipe: boolean;
  slottedCount: number;
  onBatchChange: (count: number) => void;
  onAutoFill: () => void;
  onClearForge: () => void;
  hasAutoFillCandidate: boolean;
  highlightAutoFill?: boolean;
  disabled?: boolean;
}

export default function ForgeBatchControls({
  batchCount,
  maxBatchCount,
  costPerCraft,
  inkBalance,
  isValidRecipe,
  slottedCount,
  onBatchChange,
  onAutoFill,
  onClearForge,
  hasAutoFillCandidate,
  highlightAutoFill = false,
  disabled = false,
}: ForgeBatchControlsProps) {
  const roundedCost = Math.round(costPerCraft);
  const totalCost = roundedCost * batchCount;
  const canAfford = inkBalance >= totalCost;
  const isAtMax = batchCount === maxBatchCount && maxBatchCount > 1;

  const handleMaxOrReset = () => {
    if (isAtMax) {
      onBatchChange(1);
    } else {
      onBatchChange(maxBatchCount);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto flex flex-col gap-2 sm:gap-2.5">
      {/* Top Utility Row: 2-column stretch on mobile when no cost counter is active */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className={`flex items-center gap-2 ${
            !isValidRecipe ? 'grid grid-cols-2 w-full sm:flex sm:w-auto' : ''
          }`}
        >
          {/* Autofill Forge Button (Standardized Emerald Utility Pill, 36px height) */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onAutoFill}
            disabled={!hasAutoFillCandidate || disabled}
            className={`h-9 px-3 text-xs font-semibold rounded-xl border transition-all flex items-center justify-center gap-1.5 ${
              hasAutoFillCandidate && !disabled
                ? `border-emerald-700/60 bg-emerald-950/35 text-emerald-300 hover:bg-emerald-900/45 hover:border-emerald-500 hover:text-emerald-100 cursor-pointer shadow-sm active:scale-95 ${
                    highlightAutoFill ? CONTROL_THEMES.tutorialHighlight : ''
                  }`
                : `${CONTROL_THEMES.ctaDisabled} opacity-50 pointer-events-none`
            }`}
            title="Autofill Forge: Auto-slots the highest-tier valid trio from inventory"
          >
            <Wand2
              size={13}
              className={hasAutoFillCandidate ? 'text-emerald-400' : 'text-neutral-500'}
            />
            <span>Autofill</span>
          </Button>

          {/* Clear Forge Button (Standardized Secondary Control, 36px height) */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClearForge}
            disabled={slottedCount === 0 || disabled}
            className={`h-9 px-3 text-xs font-medium rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              slottedCount > 0 && !disabled
                ? `${CONTROL_THEMES.ctaSecondary} cursor-pointer active:scale-95`
                : `${CONTROL_THEMES.ctaDisabled} opacity-45 pointer-events-none`
            }`}
            title="Clear all badges currently slotted on the forge altar"
          >
            <RotateCcw size={13} />
            <span>Clear</span>
          </Button>
        </div>

        {/* Total Cost Counter */}
        {isValidRecipe && (
          <div className={`text-xs px-1 whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue}`}>
            <span className="font-sans font-medium text-neutral-400">Total: </span>
            <span className={`font-bold ${canAfford ? 'text-ivory' : 'text-red-400'}`}>
              {totalCost.toLocaleString()}
            </span>{' '}
            <InkDrop
              className={
                canAfford
                  ? 'text-emerald-400 fill-emerald-400/25'
                  : 'text-red-400 fill-red-400/25'
              }
            />
          </div>
        )}
      </div>

      {/* Stepper Toolbar */}
      {isValidRecipe && (
        <div className={`flex items-center justify-between p-1.5 ${SURFACE_THEMES.well}`}>
          <span className="text-[11px] font-sans font-semibold text-neutral-400 ml-2 tracking-normal">
            Batch Multiplier
          </span>

          <div className="flex items-center gap-1.5">
            {/* [-] Button */}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onBatchChange(Math.max(1, batchCount - 1))}
              disabled={batchCount <= 1 || disabled}
              className={`h-8 w-8 p-0 rounded-lg font-bold transition-all ${
                batchCount > 1 && !disabled
                  ? `${CONTROL_THEMES.chipIdle} cursor-pointer active:scale-95`
                  : `${CONTROL_THEMES.ctaDisabled} opacity-45 pointer-events-none`
              }`}
              title="Decrease batch size"
            >
              <Minus size={13} />
            </Button>

            {/* Current Multiplier Display */}
            <div className={`min-w-[44px] h-8 px-2 flex items-center justify-center text-xs text-ivory ${SURFACE_THEMES.pillRecessed} ${TYPOGRAPHY_THEMES.numericValue}`}>
              {batchCount}x
            </div>

            {/* [+] Button */}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onBatchChange(Math.min(maxBatchCount, batchCount + 1))}
              disabled={batchCount >= maxBatchCount || disabled}
              className={`h-8 w-8 p-0 rounded-lg font-bold transition-all ${
                batchCount < maxBatchCount && !disabled
                  ? `${CONTROL_THEMES.chipIdle} cursor-pointer active:scale-95`
                  : `${CONTROL_THEMES.ctaDisabled} opacity-45 pointer-events-none`
              }`}
              title="Increase batch size"
            >
              <Plus size={13} />
            </Button>

            {/* Dynamic [Max] / [Reset] Toggle */}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleMaxOrReset}
              disabled={(maxBatchCount <= 1 && batchCount <= 1) || disabled}
              className={`h-8 px-3 rounded-lg font-bold text-xs transition-all flex items-center gap-1 ${
                isAtMax
                  ? 'border border-amber-700/60 bg-amber-950/35 text-amber-300 hover:bg-amber-900/50 hover:border-amber-500 hover:text-white cursor-pointer active:scale-95'
                  : maxBatchCount > 1 && !disabled
                    ? `${CONTROL_THEMES.chipIdle} cursor-pointer active:scale-95`
                    : `${CONTROL_THEMES.ctaDisabled} opacity-45 pointer-events-none`
              }`}
            >
              {isAtMax ? (
                <>
                  <RotateCcw size={11} />
                  <span>Reset</span>
                </>
              ) : (
                <span>Max {maxBatchCount > 1 ? `(${maxBatchCount})` : ''}</span>
              )}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}