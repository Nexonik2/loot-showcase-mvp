// src/components/gacha/PackOpeningStage.tsx

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  useShowcaseStore,
  type PackType,
  type Badge,
  type BadgeShape,
  type GachaDelayCurve,
  type GachaOpeningMode,
  PACK_CONFIGS,
} from '@/store/useShowcaseStore';
import { useQuestStore } from '@/store/useQuestStore';
import { useChainStore } from '@/store/useChainStore';
import { PROJECT_ICON_VECTORS } from '@/lib/badgeVectors';
import FoilPackFissure from './FoilPackFissure';
import UnsealParticleCanvas from './UnsealParticleCanvas';
import LootRevealGrid from './LootRevealGrid';
import { getBestPullSummary, RARITY_FX_PALETTES, type RevealRarityLevel } from './gachaRarity';
import { Button } from '@/components/ui/button';
import InkDrop from '@/components/ui/InkDrop';
import { FastForward, Check, RefreshCw, ShoppingBag } from 'lucide-react';
import {
  getPackTheme,
  PACK_VISUAL_THEMES,
  SURFACE_THEMES,
  CONTROL_THEMES,
  TYPOGRAPHY_THEMES,
} from '@/lib/theme';
import { forgeAudio } from '@/lib/forgeAudio';

export type OpeningDelayCurve = GachaDelayCurve;

function getBeatTimestamps(
  curve: OpeningDelayCurve,
  rarity: RevealRarityLevel,
  isBatch: boolean
): readonly [number, number, number, number] {
  const at1 = isBatch ? 110 : 160;
  const totalMs = isBatch
    ? 960
    : rarity === 'common'
      ? 1220
      : rarity === 'uncommon' || rarity === 'rare'
        ? 1360
        : 1480;
  const span = totalMs - at1;

  // Proportional inter-beat gaps (Beat 1->2, Beat 2->3, Beat 3->4):
  // linear: [1/3, 1/3, 1/3], increasing: [0.22, 0.33, 0.45], decreasing: [0.45, 0.33, 0.22]
  const [r1, r2] =
    curve === 'increasing'
      ? [0.22, 0.33]
      : curve === 'decreasing'
        ? [0.45, 0.33]
        : [1 / 3, 1 / 3];

  const at2 = Math.round(at1 + span * r1);
  const at3 = Math.round(at1 + span * (r1 + r2));

  return [at1, at2, at3, totalMs];
}

interface PackOpeningStageProps {
  packType: PackType;
  batchCount: number;
  quickBuy?: boolean;
  affiliation?: { shape?: BadgeShape; projectId?: string };
  openingMode?: GachaOpeningMode;
  delayCurve?: OpeningDelayCurve;
  onClose: () => void;
}

type StagePhase = 'tapping' | 'bursting' | 'revealing' | 'resolved';

interface CardBurstPayload {
  id: number;
  x: number;
  y: number;
  rarity: RevealRarityLevel;
  projectId: string;
  isWildcard: boolean;
}

function GhostProjectCrestWatermark({
  projectId,
  isWildcard,
  rarity,
}: {
  projectId: string;
  isWildcard: boolean;
  rarity: RevealRarityLevel;
}) {
  const fxColor = RARITY_FX_PALETTES[rarity].accent;
  const key = isWildcard ? 'wildcard' : projectId.toLowerCase();
  const layers = PROJECT_ICON_VECTORS[key] ?? PROJECT_ICON_VECTORS.wildcard;
  if (!layers) return null;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.55 }}
      animate={{ opacity: [0, 0.22, 0], scale: [0.55, 1.28] }}
      transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
      className="pointer-events-none fixed inset-0 z-[5] flex items-center justify-center"
      style={{ willChange: 'transform, opacity' }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 100 100"
        className="w-64 h-64 sm:w-80 sm:h-80"
        style={{ color: fxColor }}
      >
        {layers.map((layer, idx) => (
          <path
            key={idx}
            d={layer.d}
            fill={layer.fill ?? 'none'}
            fillOpacity={layer.fillOpacity}
            stroke={layer.stroke ?? 'currentColor'}
            strokeWidth={layer.strokeWidth ?? 1.8}
            strokeOpacity={layer.strokeOpacity ?? 0.9}
            strokeLinecap="round"
            strokeLinejoin="round"
            fillRule={layer.fillRule}
          />
        ))}
      </svg>
    </motion.div>
  );
}

export default function PackOpeningStage({
  packType,
  batchCount,
  quickBuy = false,
  affiliation,
  openingMode = 'auto',
  delayCurve = 'increasing',
  onClose,
}: PackOpeningStageProps) {
  const openPacksBatch = useShowcaseStore((state) => state.openPacksBatch);
  const buyPacks = useShowcaseStore((state) => state.buyPacks);
  const unopenedPacks = useShowcaseStore((state) => state.unopenedPacks);
  const inkBalance = useShowcaseStore((state) => state.inkBalance);
  const gachaFxPreview = useShowcaseStore((state) => state.gachaFxPreview);

  const pauseQuestToasts = useQuestStore((state) => state.pauseQuestToasts);
  const resumeQuestToasts = useQuestStore((state) => state.resumeQuestToasts);

  const chainMode = useChainStore((state) => state.mode);
  const vrfStage = useChainStore((state) => state.vrfStage);
  const onchainOpenPacksBatch = useChainStore((state) => state.onchainOpenPacksBatch);
  const onchainQuickBuyAndOpen = useChainStore((state) => state.onchainQuickBuyAndOpen);
  const setPackStageActive = useChainStore((state) => state.setPackStageActive);

  const [phase, setPhase] = useState<StagePhase>('tapping');
  const [tapCount, setTapCount] = useState<number>(0);
  const [isParticlesActive, setIsParticlesActive] = useState<boolean>(false);
  const [isAwaitingChainConfirm, setIsAwaitingChainConfirm] = useState<boolean>(false);
  const [showSlowChainNotice, setShowSlowChainNotice] = useState<boolean>(false);
  const [recoilStrength, setRecoilStrength] = useState<'none' | 'micro' | 'light' | 'heavy'>('none');
  const [burstOrigin, setBurstOrigin] = useState<{ x: number; y: number } | null>(null);
  const [cardBurst, setCardBurst] = useState<CardBurstPayload | null>(null);
  const [activeBatchCount, setActiveBatchCount] = useState<number>(batchCount);
  const [pulledBadges, setPulledBadges] = useState<Badge[] | null>(null);
  const [cycleKey, setCycleKey] = useState<number>(0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const packAnchorRef = useRef<HTMLDivElement | null>(null);
  const tappingTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const breachTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const hasPulledRef = useRef<boolean>(false);
  const pulledBadgesRef = useRef<Badge[] | null>(null);
  const cardBurstSeqRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const cycleKeyRef = useRef<number>(0);
  const beat2AtRef = useRef<number>(0);
  const revealStartedAtRef = useRef<number>(0);
  const quickBuyCycleRef = useRef<boolean>(quickBuy);
  const slowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setPackStageActive(true);
    return () => setPackStageActive(false);
  }, [setPackStageActive]);

  useEffect(() => {
    cycleKeyRef.current = cycleKey;
  }, [cycleKey]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const theme = getPackTheme(packType);
  const packVis = PACK_VISUAL_THEMES[packType];
  const shouldReduceMotion = useReducedMotion();
  const ownedPacksRemaining = unopenedPacks[packType] || 0;
  const packCost = PACK_CONFIGS[packType].cost;
  const canAffordSingle = inkBalance >= packCost;

  const bestPull = useMemo(
    () => (pulledBadges ? getBestPullSummary(pulledBadges) : null),
    [pulledBadges]
  );
  const naturalRarity: RevealRarityLevel = bestPull?.level ?? 'common';
  const effectiveRarity: RevealRarityLevel =
    gachaFxPreview === 'natural' ? naturalRarity : gachaFxPreview;
  const rarityFx = RARITY_FX_PALETTES[effectiveRarity];
  const isBatch = activeBatchCount > 1;

  useEffect(() => {
    if (phase !== 'resolved') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [phase, onClose]);

  const clearSlowTimer = () => {
    if (slowTimerRef.current !== null) {
      clearTimeout(slowTimerRef.current);
      slowTimerRef.current = null;
    }
  };

  const clearTappingTimers = () => {
    clearSlowTimer();
    tappingTimersRef.current.forEach((timer) => clearTimeout(timer));
    tappingTimersRef.current = [];
  };

  const clearBreachTimers = () => {
    breachTimersRef.current.forEach((timer) => clearTimeout(timer));
    breachTimersRef.current = [];
  };

  const clearAllTimers = () => {
    clearTappingTimers();
    clearBreachTimers();
  };

  useEffect(() => {
    return () => {
      clearBreachTimers();
      resumeQuestToasts();
    };
  }, [resumeQuestToasts]);

  useEffect(() => {
    if (phase === 'revealing' || phase === 'resolved') {
      resumeQuestToasts();
    }
  }, [phase, resumeQuestToasts]);

  const executePullOnce = (count: number): Badge[] | null => {
    if (hasPulledRef.current) {
      return pulledBadgesRef.current;
    }

    hasPulledRef.current = true;
    pauseQuestToasts();

    const pulls = openPacksBatch(packType, count, affiliation);
    if (pulls && pulls.length > 0) {
      pulledBadgesRef.current = pulls;
      setPulledBadges(pulls);
      return pulls;
    }

    resumeQuestToasts();
    return null;
  };

  const measurePackCenter = (): { x: number; y: number } | null => {
    const targetEl = packAnchorRef.current ?? stageRef.current;
    if (!targetEl) return null;
    const rect = targetEl.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  };

  const triggerInstantBreach = (rarity: RevealRarityLevel) => {
    const center = measurePackCenter();
    if (center) {
      setBurstOrigin(center);
    }
    setTapCount(4);
    forgeAudio.playPackBreach(rarity);
    setIsParticlesActive(true);
    setPhase('bursting');

    if (!shouldReduceMotion) {
      const strength =
        rarity === 'epic' || rarity === 'wildcard'
          ? 'heavy'
          : rarity === 'uncommon' || rarity === 'rare'
            ? 'light'
            : 'micro';
      const resetDelayMs =
        strength === 'heavy' ? 260 : strength === 'light' ? 180 : 140;
      setRecoilStrength(strength);
      const recoilReset = setTimeout(() => setRecoilStrength('none'), resetDelayMs);
      breachTimersRef.current.push(recoilReset);
    }
  };

  // Pull pack contents once and run Auto 4-beat sequence (or Elastic Beat 2 Hold on Starknet Sepolia)
  useEffect(() => {
    if (phase !== 'tapping') return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (chainMode === 'sepolia') {
      const myCycle = cycleKey;

      // Always (re-)schedule wind-up & slow-notice timers when still awaiting onchain confirmation
      // so React 19 <StrictMode> double-mounts never leave Beat 1/2 timers cancelled.
      if (!pulledBadgesRef.current) {
        clearSlowTimer();
        slowTimerRef.current = setTimeout(() => {
          slowTimerRef.current = null;
          if (isMountedRef.current && cycleKeyRef.current === myCycle) {
            setShowSlowChainNotice(true);
          }
        }, 2500);

        if (!prefersReducedMotion && openingMode === 'auto') {
          const at1 = 280;
          const at2 = 680;
          beat2AtRef.current = Date.now() + at2;

          const t1 = setTimeout(() => {
            setTapCount((prev) => (prev < 1 ? 1 : prev));
            forgeAudio.playPackTopRip();
          }, at1);

          const t2 = setTimeout(() => {
            const center = measurePackCenter();
            if (center) setBurstOrigin(center);
            setTapCount((prev) => (prev < 2 ? 2 : prev));
            forgeAudio.playPackStrain(1, 'common');
          }, at2);
          tappingTimersRef.current.push(t1, t2);
        }
      }

      if (!hasPulledRef.current) {
        hasPulledRef.current = true;
        pauseQuestToasts();
        setIsAwaitingChainConfirm(true);
        setShowSlowChainNotice(false);

        const cappedBatch = Math.min(20, Math.max(1, activeBatchCount));
        const openPromise = quickBuyCycleRef.current
          ? onchainQuickBuyAndOpen(packType, cappedBatch, affiliation)
          : onchainOpenPacksBatch(packType, cappedBatch, affiliation);

        void openPromise
          .then((pulls) => {
            if (!isMountedRef.current || cycleKeyRef.current !== myCycle) return;
            clearSlowTimer();
            setShowSlowChainNotice(false);
            if (!pulls || pulls.length === 0) {
              setIsAwaitingChainConfirm(false);
              resumeQuestToasts();
              onClose();
              return;
            }

            pulledBadgesRef.current = pulls;
            setPulledBadges(pulls);
            setIsAwaitingChainConfirm(false);

            if (prefersReducedMotion) {
              clearTappingTimers();
              setPhase('resolved');
              return;
            }

            const pullSummary = getBestPullSummary(pulls);
            const runRarity: RevealRarityLevel =
              gachaFxPreview === 'natural' ? pullSummary.level : gachaFxPreview;

            if (openingMode === 'auto') {
              // Do not cancel pending t1/t2 on a fast (<680ms) confirmation;
              // wait until Beat 2 finishes + 360ms crack settle before Beat 3 ignition.
              const minHoldRemaining = Math.max(120, beat2AtRef.current + 360 - Date.now());
              const beat3DurationMs =
                activeBatchCount > 1
                  ? 380
                  : runRarity === 'common'
                    ? 420
                    : runRarity === 'uncommon' || runRarity === 'rare'
                      ? 520
                      : 640;

              const t3 = setTimeout(() => {
                const center = measurePackCenter();
                if (center) setBurstOrigin(center);
                setTapCount(3);
                forgeAudio.playPackStrain(2, runRarity);
              }, minHoldRemaining);

              const t4 = setTimeout(() => {
                triggerInstantBreach(runRarity);
              }, minHoldRemaining + beat3DurationMs);

              tappingTimersRef.current.push(t3, t4);
            }
          })
          .catch(() => {
            if (!isMountedRef.current || cycleKeyRef.current !== myCycle) return;
            clearTappingTimers();
            setShowSlowChainNotice(false);
            setIsAwaitingChainConfirm(false);
            resumeQuestToasts();
            onClose();
          });
      }

      return () => {
        clearTappingTimers();
      };
    }

    const t0 = setTimeout(() => {
      const pulls = executePullOnce(activeBatchCount);
      if (!pulls) {
        onClose();
        return;
      }

      if (prefersReducedMotion) {
        setPhase('resolved');
        return;
      }

      const pullSummary = getBestPullSummary(pulls);
      const runRarity: RevealRarityLevel =
        gachaFxPreview === 'natural' ? pullSummary.level : gachaFxPreview;

      if (openingMode === 'auto') {
        const [at1, at2, at3, at4] = getBeatTimestamps(
          delayCurve,
          runRarity,
          activeBatchCount > 1
        );

        const t1 = setTimeout(() => {
          setTapCount(1);
          forgeAudio.playPackTopRip();
        }, at1);

        const t2 = setTimeout(() => {
          setTapCount(2);
          forgeAudio.playPackStrain(1, 'common');
        }, at2);

        const t3 = setTimeout(() => {
          const center = measurePackCenter();
          if (center) {
            setBurstOrigin(center);
          }
          setTapCount(3);
          forgeAudio.playPackStrain(2, runRarity);
        }, at3);

        const t4 = setTimeout(() => {
          triggerInstantBreach(runRarity);
        }, at4);

        tappingTimersRef.current = [t1, t2, t3, t4];
      }
    }, 0);

    tappingTimersRef.current = [t0];

    return () => {
      clearTappingTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, activeBatchCount, openingMode, delayCurve, gachaFxPreview, cycleKey, chainMode]);

  // Manual 3-tap interactive sequence (Tap 1: top rip -> auto 240ms white crack | Tap 2: rarity charge | Tap 3: breach)
  const handleAdvancePackTap = () => {
    if (phase !== 'tapping' || openingMode !== 'step') return;

    if (tapCount === 0) {
      setTapCount(1);
      forgeAudio.playPackTopRip();
      const step2Timer = setTimeout(() => {
        setTapCount(2);
        forgeAudio.playPackStrain(1, 'common');
      }, 240);
      tappingTimersRef.current = [step2Timer];
      return;
    }

    if (isAwaitingChainConfirm) {
      return;
    }

    if (tapCount === 1) {
      // Fast double-tap safeguard: cancel pending Beat 1->2 timer and jump straight to Beat 3 charge
      clearTappingTimers();
      const center = measurePackCenter();
      if (center) {
        setBurstOrigin(center);
      }
      setTapCount(3);
      forgeAudio.playPackStrain(2, effectiveRarity);
      return;
    }

    if (tapCount === 2) {
      const center = measurePackCenter();
      if (center) {
        setBurstOrigin(center);
      }
      setTapCount(3);
      forgeAudio.playPackStrain(2, effectiveRarity);
      return;
    }

    triggerInstantBreach(effectiveRarity);
  };

  const handleRevealOverlapStart = () => {
    setPhase((prev) => {
      if (prev === 'bursting') {
        revealStartedAtRef.current = Date.now();
        return 'revealing';
      }
      return prev;
    });
  };

  const handleParticlesComplete = () => {
    setIsParticlesActive(false);
  };

  const handleCardHighlightFlip = (
    origin: { x: number; y: number },
    rarity: RevealRarityLevel,
    projectId: string,
    isWildcard: boolean
  ) => {
    cardBurstSeqRef.current += 1;
    setCardBurst({
      id: cardBurstSeqRef.current,
      x: origin.x,
      y: origin.y,
      rarity,
      projectId,
      isWildcard,
    });
  };

  const handleSkip = () => {
    if (isAwaitingChainConfirm) return;
    clearAllTimers();
    setIsParticlesActive(false);
    setRecoilStrength('none');
    setCardBurst(null);
    if (chainMode === 'sepolia') {
      if (!pulledBadgesRef.current) return;
      setPhase('resolved');
      return;
    }
    const currentPulls = executePullOnce(activeBatchCount);
    if (!currentPulls) {
      onClose();
      return;
    }
    setPhase('resolved');
  };

  const startNewCycle = (nextCount: number, withQuickBuy = false) => {
    clearAllTimers();
    hasPulledRef.current = false;
    pulledBadgesRef.current = null;
    quickBuyCycleRef.current = withQuickBuy;
    cycleKeyRef.current = cycleKey + 1;
    setIsParticlesActive(false);
    setShowSlowChainNotice(false);
    setRecoilStrength('none');
    setBurstOrigin(null);
    setCardBurst(null);
    setTapCount(0);
    setPulledBadges(null);
    setActiveBatchCount(nextCount);
    setCycleKey((k) => k + 1);
    setPhase('tapping');
  };

  const handleOpenAnotherOwned = () => {
    const nextCount = Math.min(activeBatchCount, ownedPacksRemaining);
    if (nextCount <= 0) return;
    startNewCycle(nextCount, false);
  };

  const handleQuickBuyAndOpenAnother = () => {
    if (!canAffordSingle) return;
    if (chainMode === 'sepolia') {
      // Launch immediately using single atomic [buy_packs, open_packs_batch] multicall
      startNewCycle(1, true);
      return;
    }
    const bought = buyPacks(packType, 1);
    if (bought) {
      startNewCycle(1, false);
    }
  };

  const isStepTapping = phase === 'tapping' && openingMode === 'step';

  const tapStatusText =
    isAwaitingChainConfirm && vrfStage === 'proving'
      ? 'Verifying VRF proof...'
      : isAwaitingChainConfirm && vrfStage === 'revealing'
        ? 'Revealing badges onchain...'
        : isAwaitingChainConfirm && (showSlowChainNotice || vrfStage === 'committing')
          ? 'Sealing roll on Starknet...'
          : !isStepTapping
        ? isBatch
          ? `Unsealing ${activeBatchCount} packs...`
          : 'Unsealing pack...'
        : tapCount === 0
          ? 'Tap pack to unseal (0/3)'
          : tapCount === 1
            ? 'Cracking seal...'
            : tapCount === 2
              ? 'Tap to ignite rarity (1/3)'
              : tapCount === 3
                ? 'Tap to burst open! (2/3)'
                : isBatch
                  ? `Unsealing ${activeBatchCount} packs...`
                  : 'Unsealing pack...';

  const showLetterbox = phase === 'tapping' || phase === 'bursting';
  const isBeat2Struggle = phase === 'tapping' && tapCount === 2;
  const isBeat3OrBurst = (phase === 'tapping' && tapCount >= 3) || phase === 'bursting';

  const revealOverlapDelayMs = isBatch
    ? 340
    : effectiveRarity === 'epic' || effectiveRarity === 'wildcard'
      ? 480
      : effectiveRarity === 'uncommon' || effectiveRarity === 'rare'
        ? 420
        : 350;

  const recoilAnimate =
    recoilStrength === 'heavy'
      ? { x: [0, -3.5, 3.5, -2.2, 1.8, 0], y: [0, 3.5, -2.2, 1.2, 0] }
      : recoilStrength === 'light'
        ? { x: [0, -1.6, 1.6, -0.8, 0], y: [0, 1.6, -1, 0] }
        : recoilStrength === 'micro'
          ? { x: 0, y: [0, 1.8, 0] }
          : { x: 0, y: 0 };
  const recoilDuration =
    recoilStrength === 'heavy' ? 0.24 : recoilStrength === 'light' ? 0.18 : 0.14;
  const flashPeak =
    effectiveRarity === 'epic' || effectiveRarity === 'wildcard'
      ? 0.5
      : effectiveRarity === 'uncommon' || effectiveRarity === 'rare'
        ? 0.32
        : 0.22;

  const renderActionRow = () => (
    <div className="min-h-[44px] flex flex-wrap items-center justify-center gap-3 pt-1 shrink-0">
      {phase === 'resolved' && (
        <div className="flex flex-wrap items-center justify-center gap-3 animate-in fade-in duration-250">
          {ownedPacksRemaining > 0 && (
            <Button
              type="button"
              onClick={handleOpenAnotherOwned}
              size="sm"
              className={`h-9 px-4 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer active:scale-95 ${CONTROL_THEMES.ctaSecondary}`}
            >
              <RefreshCw size={13} />
              <span>
                Open Another{' '}
                {Math.min(activeBatchCount, ownedPacksRemaining) > 1
                  ? `${Math.min(activeBatchCount, ownedPacksRemaining)}x `
                  : ''}
                ({ownedPacksRemaining} left)
              </span>
            </Button>
          )}

          {ownedPacksRemaining === 0 && canAffordSingle && (
            <Button
              type="button"
              onClick={handleQuickBuyAndOpenAnother}
              size="sm"
              className={`h-9 px-4 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-md active:scale-95 ${theme.btn}`}
            >
              <ShoppingBag size={13} />
              <span className="inline-flex items-center gap-1">
                {`Buy & Open 1x (-${packCost}`}{' '}
                <InkDrop className="text-white fill-white/30" />
                {')'}
              </span>
            </Button>
          )}

          <Button
            type="button"
            onClick={onClose}
            size="sm"
            className={`h-9 px-5 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer active:scale-95 ${CONTROL_THEMES.ctaGlossyEmerald}`}
          >
            <Check size={13} /> Done
          </Button>
        </div>
      )}
    </div>
  );

  if (typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <motion.div
      ref={stageRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${PACK_CONFIGS[packType].name} Unsealing`}
      animate={recoilAnimate}
      transition={{ duration: recoilDuration, ease: 'easeOut' }}
      onClick={
        isStepTapping
          ? handleAdvancePackTap
          : phase === 'revealing'
            ? () => {
                if (Date.now() - revealStartedAtRef.current >= 350) {
                  handleSkip();
                }
              }
            : undefined
      }
      className={`ui-keep-dark fixed inset-0 z-[55] flex flex-col items-center justify-center bg-[#050507]/92 backdrop-blur-md p-3 sm:p-6 overflow-hidden ${
        isStepTapping || phase === 'revealing' ? 'cursor-pointer' : ''
      }`}
    >
      {/* Ambient Radial Spotlight (Smooth GPU opacity crossfade locked to 50% 47%) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 z-0 transition-opacity duration-500 ease-out ${
          !isBeat2Struggle && !isBeat3OrBurst ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          background: `radial-gradient(circle at 50% 47%, ${packVis.glow} 0%, rgba(5, 5, 7, 0.28) 48%, transparent 76%)`,
        }}
      />
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 z-0 transition-opacity duration-500 ease-out ${
          isBeat2Struggle ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          background:
            'radial-gradient(circle at 50% 47%, rgba(203, 213, 225, 0.14) 0%, rgba(5, 5, 7, 0.35) 34%, transparent 50%)',
        }}
      />
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 z-0 transition-opacity duration-500 ease-out ${
          isBeat3OrBurst ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          background: `radial-gradient(circle at 50% 47%, ${rarityFx.glow} 0%, rgba(5, 5, 7, 0.24) 42%, transparent 64%)`,
        }}
      />

      {/* Landscape-Only Cinematic Letterbox Bars during Pack Tear & Breach */}
      {!shouldReduceMotion && (
        <>
          <div
            aria-hidden="true"
            className="hidden lg:block fixed top-0 left-0 right-0 h-12 bg-black z-[56] pointer-events-none origin-top reliquary-letterbox-bar"
            style={{ transform: showLetterbox ? 'scaleY(1)' : 'scaleY(0)' }}
          />
          <div
            aria-hidden="true"
            className="hidden lg:block fixed bottom-0 left-0 right-0 h-12 bg-black z-[56] pointer-events-none origin-bottom reliquary-letterbox-bar"
            style={{ transform: showLetterbox ? 'scaleY(1)' : 'scaleY(0)' }}
          />
        </>
      )}

      {/* Full-Viewport Brief Exposure Flash on Beat 4 Breach */}
      {phase === 'bursting' && !shouldReduceMotion && (
        <motion.div
          key={`flash-${cycleKey}`}
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, flashPeak, 0] }}
          transition={{ duration: 0.16, times: [0, 0.22, 1], ease: 'easeOut' }}
          className="fixed inset-0 z-[58] pointer-events-none mix-blend-screen"
          style={{
            background: `radial-gradient(circle at 50% 47%, #ffffff 0%, ${rarityFx.core} 42%, ${rarityFx.glow} 100%)`,
            willChange: 'opacity',
          }}
        />
      )}

      {/* Corner Skip / Flip-All Button */}
      {phase !== 'resolved' && !isAwaitingChainConfirm && (
        <div
          className={`fixed right-4 z-[57] ${
            showLetterbox ? 'top-4 lg:top-14 lg:right-6' : 'top-4 sm:top-6 sm:right-6'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleSkip}
            className={`h-8 px-3 text-xs rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors shadow-md ${CONTROL_THEMES.ctaSecondary}`}
          >
            <FastForward size={13} className="text-amber-400" />
            <span>{phase === 'revealing' ? 'Flip All' : 'Skip'}</span>
          </Button>
        </div>
      )}

      {/* Beat 2 Chain-Tension White Sparks While Straining Along Seam */}
      {phase === 'tapping' && tapCount === 2 && isAwaitingChainConfirm && !shouldReduceMotion && (
        <UnsealParticleCanvas
          key={`strain-${cycleKey}`}
          packType={packType}
          rarityLevel="common"
          mode="chargeSparks"
          originX={burstOrigin?.x}
          originY={burstOrigin?.y}
        />
      )}

      {/* Beat 3 Containment Pressure Sparks Leaking Along Seam */}
      {phase === 'tapping' && tapCount === 3 && !shouldReduceMotion && (
        <UnsealParticleCanvas
          key={`charge-${cycleKey}`}
          packType={packType}
          rarityLevel={effectiveRarity}
          mode="chargeSparks"
          originX={burstOrigin?.x}
          originY={burstOrigin?.y}
        />
      )}

      {/* Main Breach Thematic Particle Canvas */}
      {isParticlesActive && (
        <UnsealParticleCanvas
          packType={packType}
          rarityLevel={effectiveRarity}
          mode="breach"
          originX={burstOrigin?.x}
          originY={burstOrigin?.y}
          revealDelayMs={revealOverlapDelayMs}
          onRevealStart={handleRevealOverlapStart}
          onComplete={handleParticlesComplete}
        />
      )}

      {/* Giant Ghost Project Crest Watermark + Localized Card Pop on Jackpot Finale */}
      {cardBurst && (
        <>
          {!shouldReduceMotion && (
            <GhostProjectCrestWatermark
              key={`ghost-crest-${cardBurst.id}`}
              projectId={cardBurst.projectId}
              isWildcard={cardBurst.isWildcard}
              rarity={cardBurst.rarity}
            />
          )}
          <UnsealParticleCanvas
            key={`card-pop-${cardBurst.id}`}
            packType={packType}
            rarityLevel={cardBurst.rarity}
            mode="cardPop"
            originX={cardBurst.x}
            originY={cardBurst.y}
            onComplete={() => setCardBurst(null)}
          />
        </>
      )}

      {/* 3-Beat Physical 2-Half Foil Pack Split */}
      {(phase === 'tapping' || phase === 'bursting') && (
        <div className="relative z-10 flex flex-col items-center my-auto">
          <div ref={packAnchorRef}>
            <FoilPackFissure
              packType={packType}
              tapCount={tapCount}
              rarityLevel={effectiveRarity}
              batchCount={activeBatchCount}
              isInteractive={isStepTapping || isAwaitingChainConfirm}
              isChargingTension={isAwaitingChainConfirm && tapCount === 2}
              disabled={true}
            />
          </div>
          <div
            className={`flex flex-col items-center gap-1.5 mt-6 transition-opacity duration-100 ${
              phase === 'bursting' ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            <div className="text-xs sm:text-sm text-ivory font-medium tracking-normal">
              <span>{tapStatusText}</span>
            </div>
            {(showSlowChainNotice || isStepTapping || !isAwaitingChainConfirm) && (
              <span className="text-[11px] font-sans text-neutral-400 tracking-normal">
                {isAwaitingChainConfirm
                  ? 'Waiting for Starknet L2 confirmation'
                  : 'Use Skip to reveal immediately'}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Reveal Stage: Open Stage for 1x Pack (5-across / 3+2), Summary Shell for Batches */}
      {(phase === 'revealing' || phase === 'resolved') && pulledBadges && (
        <div
          key={`reveal-${cycleKey}`}
          onClick={(e) => e.stopPropagation()}
          className={
            isBatch
              ? `relative z-10 ${SURFACE_THEMES.modalShell} p-4 sm:p-6 w-full max-w-3xl max-h-[86dvh] flex flex-col items-center gap-3.5 sm:gap-4 animate-in fade-in duration-300`
              : 'relative z-10 w-full max-w-3xl flex flex-col items-center gap-5 px-2 animate-in fade-in duration-300'
          }
        >
          {isBatch ? (
            <div className="w-full flex items-center justify-between gap-2 pb-2 border-b border-bronze-bright/15 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`${TYPOGRAPHY_THEMES.sectionTitle} text-base sm:text-lg truncate`}>
                  {PACK_CONFIGS[packType].name}
                </span>
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded-md border shrink-0 ${packVis.badge}`}
                >
                  {activeBatchCount}x Batch
                </span>
              </div>
              <span className={`${TYPOGRAPHY_THEMES.numericValue} text-xs text-neutral-400 shrink-0`}>
                {pulledBadges.length} {pulledBadges.length === 1 ? 'Badge' : 'Badges'}
              </span>
            </div>
          ) : (
            <div className="w-full max-w-xl flex flex-col items-center gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <span className={`${TYPOGRAPHY_THEMES.sectionTitle} text-lg sm:text-xl`}>
                  {PACK_CONFIGS[packType].name}
                </span>
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded-md border shrink-0 ${packVis.badge}`}
                >
                  Unsealed
                </span>
              </div>
              <div className={SURFACE_THEMES.divider} />
            </div>
          )}

          <LootRevealGrid
            badges={pulledBadges}
            packType={packType}
            isSkipped={phase === 'resolved'}
            isBatch={isBatch}
            forceHighlightRarity={gachaFxPreview !== 'natural' ? gachaFxPreview : null}
            onCardHighlightFlip={handleCardHighlightFlip}
            onAllFlipped={() => setPhase('resolved')}
          />

          {renderActionRow()}
        </div>
      )}
    </motion.div>,
    document.body
  );
}
