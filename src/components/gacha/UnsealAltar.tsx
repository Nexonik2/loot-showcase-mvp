// src/components/gacha/UnsealAltar.tsx

import React, { useState, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useShowcaseStore, getActiveTutorialStep, type PackType, PACK_CONFIGS } from '@/store/useShowcaseStore';
import { useChainStore } from '@/store/useChainStore';
import { THEME } from './gachaTheme';
import { PACK_VISUAL_THEMES, SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';
import { Button } from '@/components/ui/button';
import InkDrop from '@/components/ui/InkDrop';
import BoosterPackVisual from './BoosterPackVisual';

interface UnsealAltarProps {
  activePackType: PackType;
  ownedCount: number;
  batchCount: number;
  inkBalance: number;
  activeBiasLabel?: string;
  onBatchCountChange: (count: number | ((prev: number) => number)) => void;
  onStartOpening: (count?: number) => void;
  onQuickBuyAndOpen: () => void;
}

export default function UnsealAltar({
  activePackType,
  ownedCount,
  inkBalance,
  activeBiasLabel,
  onBatchCountChange,
  onStartOpening,
  onQuickBuyAndOpen,
}: UnsealAltarProps) {
  const currentConfig = PACK_CONFIGS[activePackType];
  const theme = THEME[activePackType];
  const packVis = PACK_VISUAL_THEMES[activePackType];
  const shouldReduceMotion = useReducedMotion();
  const tutorialDismissed = useShowcaseStore((state) => state.tutorialDismissed);
  const tutorialProgress = useShowcaseStore((state) => state.tutorialProgress);
  const activeTutorialStep = getActiveTutorialStep(tutorialDismissed, tutorialProgress);
  const chainMode = useChainStore((state) => state.mode);
  const chainTxStatus = useChainStore((state) => state.txStatus);
  const isChainPending =
    chainMode === 'sepolia' && (chainTxStatus === 'submitting' || chainTxStatus === 'signing');

  // Feedback states for disabled interactions
  const [shakingKey, setShakingKey] = useState<string | null>(null);
  const [activeTooltipKey, setActiveTooltipKey] = useState<string | null>(null);
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });
  const feedbackTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Availability constraints
  const canOpen1 = ownedCount >= 1;
  const canOpen10 = ownedCount >= 10;
  const canOpen50 = chainMode === 'sepolia' ? false : ownedCount >= 50;
  const canOpenAll = ownedCount >= 1;
  const allOpenCount = chainMode === 'sepolia' ? Math.min(20, ownedCount) : ownedCount;

  const handleTriggerOpen = (count: number) => {
    onBatchCountChange(count);
    onStartOpening(count);
  };

  const handleButtonClick = (count: number, isEnabled: boolean, key: string) => {
    if (!isEnabled) {
      setShakingKey(key);
      setActiveTooltipKey(key);
      if (feedbackTimeoutRef.current) clearTimeout(feedbackTimeoutRef.current);
      feedbackTimeoutRef.current = setTimeout(() => {
        setShakingKey(null);
        setActiveTooltipKey(null);
      }, 1000);
      return;
    }
    handleTriggerOpen(count);
  };

  const handlePackMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (shouldReduceMotion || !canOpen1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const normX = (e.clientX - rect.left) / rect.width - 0.5;
    const normY = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Number((-normY * 14).toFixed(2)),
      ry: Number((normX * 14).toFixed(2)),
    });
  };

  const handlePackMouseLeave = () => {
    setTilt({ rx: 0, ry: 0 });
  };

  const actionButtons = [
    {
      key: '1x',
      count: 1,
      enabled: canOpen1,
      label: (
        <span>
          Open <strong className="font-black text-sm tracking-normal">1x</strong> Pack
        </span>
      ),
    },
    {
      key: '10x',
      count: 10,
      enabled: canOpen10,
      label: (
        <span>
          Open <strong className="font-black text-sm tracking-normal">10x</strong> Packs
        </span>
      ),
    },
    {
      key: '50x',
      count: 50,
      enabled: canOpen50,
      label: (
        <span>
          Open <strong className="font-black text-sm tracking-normal">50x</strong> Packs
        </span>
      ),
    },
    {
      key: 'all',
      count: allOpenCount,
      enabled: canOpenAll,
      label: (
        <span>
          Open <strong className="font-black text-sm tracking-normal">All</strong>
          <span className={`font-normal ml-1 ${canOpenAll ? 'text-white/70' : 'text-neutral-400/50'}`}>
            ({allOpenCount})
          </span>
        </span>
      ),
    },
  ];

  return (
    <div
      className={`w-full max-w-xl mx-auto flex flex-col items-center justify-center lg:flex-1 lg:justify-between p-3.5 sm:p-4 ${SURFACE_THEMES.well} ${theme.borderMuted} ${theme.bgMuted} text-center relative overflow-hidden transition-colors`}
    >
      {/* Interactive Booster Pack Preview + Pedestal Glow */}
      <div className="relative flex flex-col items-center justify-center my-auto">
        {/* Soft Radial Pedestal Glow */}
        <div
          className="absolute w-48 h-48 sm:w-56 sm:h-56 rounded-full pointer-events-none blur-2xl opacity-55"
          style={{
            background: `radial-gradient(circle, ${packVis.glow} 0%, transparent 72%)`,
          }}
        />

        <div
          className="relative z-10 [perspective:900px]"
          onMouseMove={handlePackMouseMove}
          onMouseLeave={handlePackMouseLeave}
        >
          <motion.div
            animate={
              shouldReduceMotion
                ? { rotateX: 0, rotateY: 0 }
                : {
                    y: [0, -5, 0],
                    rotateX: tilt.rx,
                    rotateY: tilt.ry,
                  }
            }
            transition={{
              y: { duration: 3.5, repeat: Infinity, ease: 'easeInOut' },
              rotateX: { duration: 0.16, ease: 'easeOut' },
              rotateY: { duration: 0.16, ease: 'easeOut' },
            }}
            className="lg:scale-[0.94] origin-center"
            style={{ willChange: 'transform' }}
          >
            <BoosterPackVisual
              packType={activePackType}
              size="lg"
              dimmed={!canOpen1}
              onClick={canOpen1 ? () => handleTriggerOpen(1) : undefined}
            />
          </motion.div>
        </div>

        {/* Attuned Bias Seal Pill */}
        {activeBiasLabel && (
          <div
            className={`relative z-10 mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-medium tracking-normal shadow-sm ${packVis.badge}`}
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: packVis.accent }}
            />
            <span>Attuned: {activeBiasLabel} (50%)</span>
          </div>
        )}
      </div>

      {/* Bottom Action Controls Wrapper */}
      <div className="relative z-10 w-full flex flex-col items-center mt-2.5 shrink-0">
        {ownedCount > 0 ? (
          /* 2x2 Action Opening Grid (Shown when player owns >= 1 pack) */
          <div className="grid grid-cols-2 gap-2 w-full max-w-md sm:max-w-lg">
            {actionButtons.map((btn) => (
              <motion.div
                key={btn.key}
                className="relative w-full"
                animate={shakingKey === btn.key ? { x: [-6, 6, -5, 5, -2, 2, 0] } : { x: 0 }}
                transition={{ duration: 0.35, ease: 'easeInOut' }}
              >
                {/* Localized Floating Warning */}
                <AnimatePresence>
                  {activeTooltipKey === btn.key && (
                    <motion.div
                      initial={{ opacity: 0, y: 4, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -2, scale: 0.95 }}
                      transition={{ duration: 0.15 }}
                      className="absolute -top-7 left-1/2 -translate-x-1/2 bg-obsidian-900 border border-bronze-bright/30 text-[10px] text-amber-300 font-semibold px-2 py-0.5 rounded shadow-lg pointer-events-none whitespace-nowrap z-30"
                    >
                      Not enough packs
                    </motion.div>
                  )}
                </AnimatePresence>

                <Button
                  type="button"
                  onClick={() => handleButtonClick(btn.count, btn.enabled, btn.key)}
                  className={`w-full h-9 sm:h-10 rounded-xl text-xs font-medium tracking-normal transition-all ${
                    btn.enabled
                      ? `${theme.btn} relative overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] cursor-pointer active:scale-95 ${
                          activeTutorialStep === 'openedPack' && btn.key === '1x'
                            ? CONTROL_THEMES.tutorialHighlight
                            : ''
                        }`
                      : `${CONTROL_THEMES.ctaDisabled} shadow-inner hover:bg-white/5 hover:text-neutral-400/60`
                  }`}
                >
                  {btn.label}
                </Button>
              </motion.div>
            ))}
          </div>
        ) : (
          /* Empty Stash Replacement: Replaces 2x2 grid when ownedCount === 0 */
          <div className="w-full max-w-md flex flex-col items-center gap-2 py-1.5 px-3 rounded-xl">
            <p className="text-xs text-neutral-400">
              You currently hold <span className={`${TYPOGRAPHY_THEMES.numericValue} text-ivory`}>0</span>{' '}
              {currentConfig.name}s in your inventory.
            </p>
            <Button
              type="button"
              onClick={onQuickBuyAndOpen}
              disabled={inkBalance < currentConfig.cost || isChainPending}
              className={`w-full max-w-[260px] text-xs h-9 sm:h-10 px-5 font-bold rounded-xl transition-all ${
                inkBalance >= currentConfig.cost && !isChainPending
                  ? `${theme.btn} relative overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] cursor-pointer active:scale-95`
                  : CONTROL_THEMES.ctaDisabled
              }`}
            >
              <span className="inline-flex items-center gap-1">
                {isChainPending ? (
                  'Submitting Starknet Tx...'
                ) : (
                  <>
                    Quick Buy &amp; Open 1x (-{currentConfig.cost}{' '}
                    <InkDrop
                      className={
                        inkBalance >= currentConfig.cost
                          ? 'text-white fill-white/30'
                          : 'text-neutral-500 fill-neutral-500/20'
                      }
                    />
                    )
                  </>
                )}
              </span>
            </Button>
          </div>
        )}

        {/* Wildcard Info Tag */}
        <div className="flex items-center justify-center text-[11px] text-amber-300/80 mt-2 font-medium">
          <span>5 badges per pack · 5% wildcard chance</span>
        </div>
      </div>
    </div>
  );
}
