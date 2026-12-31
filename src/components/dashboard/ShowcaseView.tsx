// src/components/dashboard/ShowcaseView.tsx

import React, { useMemo, useState } from 'react';
import BadgeCard from '@/components/BadgeCard';
import WorkbenchHelpBanner from './WorkbenchHelpBanner';
import InkDrop from '@/components/ui/InkDrop';
import { useShowcaseStore, INSCRIBE_SETTINGS, getActiveTutorialStep } from '@/store/useShowcaseStore';
import { useChainStore } from '@/store/useChainStore';
import {
  ADJACENCY_MAP,
  BASE_TIER_YIELDS,
  calculateShowcaseTotalYield,
  type SynergyType,
} from '@/lib/inscriptionYield';
import {
  Droplet,
  AlertTriangle,
  Check,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  ArrowLeftRight,
  Crown,
  ExternalLink,
} from 'lucide-react';
import { STARKNET_CONFIG } from '@/lib/starknet/config';
import { Button } from '@/components/ui/button';
import { SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

const SHOWCASE_HELP_BULLETS: React.ReactNode[] = [
  <React.Fragment key="daily-yield">
    Tap any of the 8 slots and select a badge from your inventory to inscribe it for daily bonus{' '}
    <InkDrop />.
  </React.Fragment>,
  'Inscribed badges are soulbound: overwriting an occupied slot permanently replaces the previous badge.',
  'Place matching Projects or Shapes next to each other (up/down/left/right) to boost both neighbors.',
];

const getSynergyStroke = (type: SynergyType): string => {
  switch (type) {
    case 'dual':
      return 'rgba(245, 158, 11, 0.85)';
    case 'project':
      return 'rgba(16, 185, 129, 0.85)';
    case 'shape':
      return 'rgba(139, 92, 246, 0.85)';
    default:
      return 'rgba(38, 38, 38, 0.35)';
  }
};

const getSynergyBadgeClass = (multiplier: number): string => {
  if (multiplier >= 2.0) return 'ui-keep-dark text-amber-300 border-amber-500/50 bg-amber-950/90';
  if (multiplier >= 1.5) return 'ui-keep-dark text-purple-300 border-purple-500/50 bg-purple-950/90';
  if (multiplier > 1.0) return 'ui-keep-dark text-emerald-300 border-emerald-500/50 bg-emerald-950/90';
  return 'ui-keep-dark text-neutral-300 border-bronze-bright/25 bg-neutral-950/95';
};

export default function ShowcaseView() {
  const slots = useShowcaseStore((state) => state.slots);
  const inkBalance = useShowcaseStore((state) => state.inkBalance);
  const badges = useShowcaseStore((state) => state.badges);

  const stagedSlotId = useShowcaseStore((state) => state.stagedSlotId);
  const stagedBadgeId = useShowcaseStore((state) => state.stagedBadgeId);
  const setStagedSlotId = useShowcaseStore((state) => state.setStagedSlotId);
  const confirmInscription = useShowcaseStore((state) => state.confirmInscription);
  const cancelInscription = useShowcaseStore((state) => state.cancelInscription);
  const currentDay = useShowcaseStore((state) => state.currentDay);
  const swapShowcaseSlots = useShowcaseStore((state) => state.swapShowcaseSlots);
  const tutorialDismissed = useShowcaseStore((state) => state.tutorialDismissed);
  const tutorialProgress = useShowcaseStore((state) => state.tutorialProgress);
  const chainMode = useChainStore((state) => state.mode);
  const isPostSeasonFlag = useChainStore((state) => state.isPostSeason);
  const isShowcaseMinted = useChainStore((state) => state.isShowcaseMinted);
  const onchainInscribeSlot = useChainStore((state) => state.onchainInscribeSlot);
  const onchainSwapShowcaseSlots = useChainStore((state) => state.onchainSwapShowcaseSlots);
  const onchainMintShowcase = useChainStore((state) => state.onchainMintShowcase);

  const [isBonusGuideOpen, setIsBonusGuideOpen] = useState(false);
  const [isSwapMode, setIsSwapMode] = useState(false);
  const [swapSourceSlot, setSwapSourceSlot] = useState<number | null>(null);
  const [confirmMintStep, setConfirmMintStep] = useState(false);

  const isPostSeason =
    chainMode === 'sepolia' ? isPostSeasonFlag || currentDay > 50 : currentDay > 50;
  const isLockedMinted = chainMode === 'sepolia' && isShowcaseMinted;

  const handleSlotClick = (slotId: number) => {
    if (isLockedMinted) return;
    if (isPostSeason && isSwapMode) {
      if (swapSourceSlot === null) {
        setSwapSourceSlot(slotId);
      } else if (swapSourceSlot === slotId) {
        setSwapSourceSlot(null);
      } else {
        if (chainMode === 'sepolia') {
          void onchainSwapShowcaseSlots(swapSourceSlot, slotId);
        } else {
          swapShowcaseSlots(swapSourceSlot, slotId);
        }
        setSwapSourceSlot(null);
      }
      return;
    }
    setStagedSlotId(slotId);
  };

  const activeTutorialStep = getActiveTutorialStep(tutorialDismissed, tutorialProgress);
  const firstEmptySlotId = [1, 2, 3, 4, 5, 6, 7, 8].find((id) => !slots[id]) ?? null;

  const yieldReport = useMemo(() => calculateShowcaseTotalYield(slots), [slots]);

  const stagedBadge = stagedBadgeId ? badges[stagedBadgeId] : null;
  const isStagedWildcard =
    stagedBadge?.projectId === 'wildcard' || stagedBadge?.shape === 'wildcard';
  const inscribeCost = isPostSeason
    ? 0
    : stagedBadge
      ? INSCRIBE_SETTINGS.calculateCost(stagedBadge.tier)
      : 0;
  const baseYield = stagedBadge ? (BASE_TIER_YIELDS[stagedBadge.tier] ?? 0) : 0;
  const canAfford = inkBalance >= inscribeCost;
  const occupiedBadge = stagedSlotId ? slots[stagedSlotId] : null;
  const hasValidPreview = Boolean(stagedSlotId && stagedBadge && !isStagedWildcard);

  const previewReport = useMemo(() => {
    if (!hasValidPreview || !stagedSlotId || !stagedBadge) return null;
    const hypotheticalSlots = { ...slots, [stagedSlotId]: stagedBadge };
    return calculateShowcaseTotalYield(hypotheticalSlots);
  }, [hasValidPreview, slots, stagedSlotId, stagedBadge]);

  const simulatedYieldDelta = previewReport
    ? previewReport.totalYield - yieldReport.totalYield
    : null;

  const stagedSynergies = useMemo(() => {
    if (!stagedSlotId || !stagedBadge || isStagedWildcard) return [];
    const neighbors = ADJACENCY_MAP[stagedSlotId] ?? [];
    const synergies: Array<{ neighborSlotId: number; label: string; color: string }> = [];

    for (const nId of neighbors) {
      const neighborBadge = slots[nId];
      if (!neighborBadge) continue;

      const projMatch = stagedBadge.projectId === neighborBadge.projectId;
      const shapeMatch = stagedBadge.shape === neighborBadge.shape;

      if (projMatch && shapeMatch) {
        synergies.push({
          neighborSlotId: nId,
          label: `Dual: #${nId} ${neighborBadge.projectId} (+50%)`,
          color: 'text-amber-300 border-amber-800/60 bg-amber-950/40',
        });
      } else if (projMatch) {
        synergies.push({
          neighborSlotId: nId,
          label: `Project: #${nId} ${neighborBadge.projectId} (+25%)`,
          color: 'text-emerald-300 border-emerald-800/60 bg-emerald-950/40',
        });
      } else if (shapeMatch) {
        synergies.push({
          neighborSlotId: nId,
          label: `Shape: #${nId} ${neighborBadge.shape} (+25%)`,
          color: 'text-purple-300 border-purple-800/60 bg-purple-950/40',
        });
      }
    }
    return synergies;
  }, [stagedSlotId, stagedBadge, isStagedWildcard, slots]);

  const isPipelineActive = stagedSlotId !== null || stagedBadgeId !== null;

  return (
    <div className="min-h-0 h-auto lg:min-h-[500px] lg:h-full p-3.5 sm:p-5 flex flex-col items-center gap-3.5 sm:gap-4 justify-start overflow-y-auto custom-scrollbar">
      {/* 1. Contextual Onboarding Banner / Guide Toggle */}
      <WorkbenchHelpBanner
        tipId="showcase"
        title="How The Showcase Works"
        bullets={SHOWCASE_HELP_BULLETS}
      />

      {/* 2. Daily Bonus Telemetry Card + Collapsible Neighbor Bonus Guide */}
      <div className={`w-full max-w-xl mx-auto overflow-hidden shrink-0 ${SURFACE_THEMES.panelCompact}`}>
        <div className="p-3 sm:p-3.5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-950/60 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0 shadow-inner">
            <Droplet size={20} className="fill-emerald-400/25" />
          </div>
          <div className="flex-1 min-w-0">
            {/* Top Row: Hero Total */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className={`${TYPOGRAPHY_THEMES.cardTitle} text-xs sm:text-sm text-neutral-200`}>
                Daily Bonus:
              </span>
              <span className={`text-base sm:text-lg font-extrabold text-emerald-400 whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue}`}>
                +{yieldReport.totalYield.toFixed(1)} <InkDrop />
              </span>
            </div>

            {/* Bottom Row: Itemized Component Split */}
            <div className={`flex items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-neutral-400 mt-0.5 flex-wrap ${TYPOGRAPHY_THEMES.numericValue}`}>
              <span className="whitespace-nowrap font-normal">
                Base:{' '}
                <strong className="text-ivory font-semibold">
                  {yieldReport.baseYieldSum.toFixed(1)}
                </strong>{' '}
                <InkDrop className="text-neutral-400 fill-neutral-400/20" />
                /day
              </span>
              <span className="text-bronze-bright/35">•</span>
              <span
                className={`whitespace-nowrap font-normal ${
                  yieldReport.synergyBonusSum > 0 ? 'text-amber-400' : 'text-neutral-400'
                }`}
              >
                Neighbor Bonus:{' '}
                <strong className="font-semibold">
                  +{yieldReport.synergyBonusSum.toFixed(1)}
                </strong>{' '}
                <InkDrop
                  className={
                    yieldReport.synergyBonusSum > 0
                      ? 'text-amber-400 fill-amber-400/25'
                      : 'text-neutral-400 fill-neutral-400/20'
                  }
                />
                /day
              </span>
            </div>
          </div>
        </div>

        {/* Attached Collapsible Neighbor Bonus Guide */}
        <div className="border-t border-bronze-bright/12 bg-obsidian-950/60">
          <button
            type="button"
            onClick={() => setIsBonusGuideOpen((prev) => !prev)}
            className="w-full px-3.5 py-1.5 flex items-center justify-between gap-2 text-[11px] font-sans font-medium tracking-normal text-neutral-400 hover:text-ivory hover:bg-obsidian-850/60 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <HelpCircle size={12} className="text-bronze-bright/70 shrink-0" />
              <span>Neighbor Bonus Guide</span>
              <span className="inline-flex items-center gap-1 ml-1">
                <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                <span className="w-2 h-2 rounded-full bg-purple-500 inline-block" />
                <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
              </span>
            </span>
            {isBonusGuideOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>

          {isBonusGuideOpen && (
            <div className="px-3.5 pb-3 pt-2 border-t border-bronze-bright/12 bg-obsidian-950/90 text-xs text-neutral-300 flex flex-col gap-2 animate-in fade-in duration-150">
              <p className="text-[11px] sm:text-xs text-neutral-400 leading-relaxed">
                Adjacent badges (up, down, left, right) that share traits boost{' '}
                <strong className="text-ivory">both</strong> neighbors&apos; base daily{' '}
                <InkDrop /> yield:
              </p>
              <div className={`grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-[11px] ${TYPOGRAPHY_THEMES.numericValue}`}>
                <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-emerald-950/35 border border-emerald-800/50 text-emerald-300 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                  <span>
                    <strong>Project:</strong> +25%
                  </span>
                </div>
                <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-purple-950/35 border border-purple-800/50 text-purple-300 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-purple-500 shrink-0" />
                  <span>
                    <strong>Shape:</strong> +25%
                  </span>
                </div>
                <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-amber-950/35 border border-amber-800/50 text-amber-300 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
                  <span>
                    <strong>Dual (Both):</strong> +50%
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Post-Season / Minted Showcase Strip */}
      {isLockedMinted ? (
        <div className={`w-full max-w-xl mx-auto p-3 border-emerald-500/45 bg-emerald-950/30 flex flex-wrap items-center justify-between gap-2 shrink-0 ${SURFACE_THEMES.well}`}>
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-200">
            <Crown size={15} className="text-amber-300 shrink-0" />
            <span>Showcase NFT Minted — permanently locked &amp; tradable!</span>
          </span>
          {STARKNET_CONFIG.showcaseNftAddress && (
            <a
              href={`${STARKNET_CONFIG.VOYAGER_BASE_URL}/contract/${STARKNET_CONFIG.showcaseNftAddress}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-300 hover:underline shrink-0"
            >
              <span>View on Voyager</span>
              <ExternalLink size={11} />
            </a>
          )}
        </div>
      ) : isPostSeason ? (
        <div className={`w-full max-w-xl mx-auto p-3 border-amber-500/40 bg-amber-950/25 flex flex-wrap items-center justify-between gap-2 shrink-0 ${SURFACE_THEMES.well}`}>
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-xs font-semibold text-amber-200">
              Post-Season Active · Free Inscriptions (0 INK)
            </span>
            <span className="text-[10px] text-neutral-300">
              {isSwapMode
                ? swapSourceSlot
                  ? `Tap a second slot to swap with #${swapSourceSlot}.`
                  : 'Tap two slots to swap positions for 0 INK.'
                : 'Rearrange freely before minting your tradable Showcase NFT.'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setIsSwapMode((v) => !v);
                setSwapSourceSlot(null);
                setConfirmMintStep(false);
              }}
              className={`h-8 px-2.5 text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer ${
                isSwapMode ? CONTROL_THEMES.chipActive : CONTROL_THEMES.ctaSecondary
              }`}
            >
              <ArrowLeftRight size={12} />
              <span>{isSwapMode ? 'Done Swapping' : 'Rearrange Slots'}</span>
            </Button>

            {chainMode === 'sepolia' && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (!confirmMintStep) {
                    setConfirmMintStep(true);
                  } else {
                    setConfirmMintStep(false);
                    void onchainMintShowcase();
                  }
                }}
                className={`h-8 px-3 text-[11px] font-bold rounded-lg inline-flex items-center gap-1 cursor-pointer active:scale-95 ${
                  confirmMintStep
                    ? CONTROL_THEMES.ctaGlossyAmber
                    : CONTROL_THEMES.ctaGlossyPurple
                }`}
              >
                <Crown size={12} />
                <span>
                  {confirmMintStep ? 'Confirm Mint (Locks Showcase)' : 'Mint Showcase NFT'}
                </span>
              </Button>
            )}
          </div>
        </div>
      ) : null}

      {/* 3 & 4. Centered Focal Stage: 2x4 Inscription Matrix + Confirmation Card */}
      <div className="w-full max-w-xl mx-auto lg:flex-1 flex flex-col items-center justify-center gap-3.5 sm:gap-4">
        <div className={`w-full p-2.5 sm:p-3.5 shrink-0 ${SURFACE_THEMES.well}`}>
        <div className="relative w-full">
          <svg
            className="absolute inset-0 w-full h-full pointer-events-none z-0"
            preserveAspectRatio="none"
          >
            {yieldReport.edges.map((edge, idx) => {
              const colSrc = (edge.sourceSlot - 1) % 4;
              const rowSrc = Math.floor((edge.sourceSlot - 1) / 4);
              const colTgt = (edge.targetSlot - 1) % 4;
              const rowTgt = Math.floor((edge.targetSlot - 1) / 4);

              const x1 = `${12.5 + colSrc * 25}%`;
              const y1 = `${25 + rowSrc * 50}%`;
              const x2 = `${12.5 + colTgt * 25}%`;
              const y2 = `${25 + rowTgt * 50}%`;

              const isIncidentToStaged =
                previewReport !== null &&
                (edge.sourceSlot === stagedSlotId || edge.targetSlot === stagedSlotId);
              const previewEdge = isIncidentToStaged ? previewReport.edges[idx] : null;
              const displayType = previewEdge ? previewEdge.type : edge.type;
              const strokeColor = getSynergyStroke(displayType);
              const isSynergized = displayType !== 'none';
              const isPreviewLine = isIncidentToStaged && isSynergized;

              return (
                <line
                  key={edge.edgeKey}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={strokeColor}
                  strokeWidth={isSynergized ? 2.5 : 1}
                  strokeDasharray={isPreviewLine ? '6 4' : isSynergized ? 'none' : '4 4'}
                  opacity={isPreviewLine ? 0.95 : undefined}
                  className="transition-all duration-300"
                />
              );
            })}
          </svg>

          <div className="relative z-10 grid grid-cols-4 gap-2.5 sm:gap-3 w-full">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((slotId) => {
              const slotData = yieldReport.breakdown[slotId];
              const inscribedBadge = slotData.badge;
              const isTargeted =
                (isPostSeason && isSwapMode && swapSourceSlot === slotId) ||
                (!isSwapMode && stagedSlotId === slotId);
              const isGhostPreview =
                !isSwapMode && !isLockedMinted && isTargeted && hasValidPreview && stagedBadge !== null;

              if (inscribedBadge && isGhostPreview) {
                return (
                  <div
                    key={slotId}
                    onClick={() => handleSlotClick(slotId)}
                    className="relative group flex flex-col items-center justify-center w-full aspect-square cursor-pointer transition-all z-10 rounded-xl border-2 border-dashed border-amber-400/85 bg-amber-950/25 shadow-[0_0_16px_rgba(245,158,11,0.22)]"
                  >
                    <span className="absolute top-1 right-1.5 text-[8px] font-mono font-bold text-amber-300/80 z-20 pointer-events-none">
                      #{slotId}
                    </span>

                    <div className="w-full aspect-square p-1 opacity-60 pointer-events-none">
                      <BadgeCard
                        tier={stagedBadge.tier}
                        projectId={stagedBadge.projectId}
                        shape={stagedBadge.shape}
                      />
                    </div>

                    <span className="ui-keep-dark absolute -bottom-2 px-1.5 py-0.5 rounded-full border border-amber-500/70 bg-amber-950/95 text-amber-300 text-[9px] font-sans font-semibold tracking-normal shadow-md z-20 whitespace-nowrap">
                      Replace
                    </span>
                  </div>
                );
              }

              if (inscribedBadge) {
                const badgeClass = getSynergyBadgeClass(slotData.totalMultiplier);

                return (
                  <div
                    key={slotId}
                    onClick={() => handleSlotClick(slotId)}
                    className={`relative group flex flex-col items-center ${isLockedMinted ? 'cursor-default' : 'cursor-pointer'} transition-all ${
                      isTargeted ? 'scale-105' : isLockedMinted ? '' : 'hover:scale-102'
                    }`}
                  >
                    <span className="absolute top-1 right-1.5 text-[8px] font-mono font-bold text-neutral-500/70 z-20 pointer-events-none">
                      #{slotId}
                    </span>

                    <div className="w-full aspect-square">
                      <BadgeCard
                        tier={inscribedBadge.tier}
                        projectId={inscribedBadge.projectId}
                        shape={inscribedBadge.shape}
                        isSelected={isTargeted}
                      />
                    </div>

                    <div
                      className={`absolute -bottom-2 px-1.5 py-0.5 rounded-full border text-[9px] ${TYPOGRAPHY_THEMES.numericValue} shadow-md z-20 flex items-center gap-0.5 ${badgeClass}`}
                    >
                      <span>+{slotData.slotYield.toFixed(1)}</span>
                      {slotData.totalMultiplier > 1.0 && (
                        <span className="opacity-75 text-[8px]">
                          ({slotData.totalMultiplier.toFixed(2)}x)
                        </span>
                      )}
                    </div>
                  </div>
                );
              }

              if (isGhostPreview) {
                return (
                  <button
                    key={slotId}
                    type="button"
                    onClick={() => handleSlotClick(slotId)}
                    className="relative flex flex-col items-center justify-center w-full aspect-square transition-all cursor-pointer z-10 rounded-xl border-2 border-dashed border-emerald-400/85 bg-emerald-950/30 shadow-[0_0_16px_rgba(16,185,129,0.22)]"
                  >
                    <span className="absolute top-1 right-1.5 text-[8px] font-mono font-bold text-emerald-300/80 z-20 pointer-events-none">
                      #{slotId}
                    </span>

                    <div className="w-full aspect-square p-1 opacity-55 pointer-events-none">
                      <BadgeCard
                        tier={stagedBadge.tier}
                        projectId={stagedBadge.projectId}
                        shape={stagedBadge.shape}
                      />
                    </div>

                    <span className="ui-keep-dark absolute -bottom-2 px-1.5 py-0.5 rounded-full border border-emerald-500/70 bg-emerald-950/95 text-emerald-300 text-[9px] font-sans font-semibold tracking-normal shadow-md z-20 whitespace-nowrap">
                      Preview
                    </span>
                  </button>
                );
              }

              const shouldHighlightEmptySlot =
                activeTutorialStep === 'inscribedBadge' &&
                !stagedSlotId &&
                slotId === firstEmptySlotId;

              return (
                <button
                  key={slotId}
                  type="button"
                  disabled={isLockedMinted}
                  onClick={() => handleSlotClick(slotId)}
                  className={`flex flex-col items-center justify-center w-full aspect-square transition-all ${isLockedMinted ? 'cursor-default opacity-70' : 'cursor-pointer'} relative z-10 ${
                    isTargeted
                      ? 'rounded-xl border-2 border-emerald-400 bg-emerald-950/45 shadow-[0_0_16px_rgba(16,185,129,0.25)]'
                      : SURFACE_THEMES.socketEmpty
                  } ${shouldHighlightEmptySlot ? CONTROL_THEMES.tutorialHighlight : ''}`}
                >
                  <div className="flex flex-col items-center gap-0.5 opacity-65 group-hover:opacity-90">
                    <span
                      className={`text-[10px] ${TYPOGRAPHY_THEMES.numericValue} ${
                        isTargeted ? 'text-emerald-300' : 'text-neutral-400'
                      }`}
                    >
                      #{slotId}
                    </span>
                    <span className="text-neutral-500 text-[10px] font-sans font-medium tracking-normal">
                      {isTargeted ? 'Selected' : 'Empty'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. Inline Inscription Confirmation Card */}
      {isPipelineActive && (
        <div
          className={`w-full max-w-xl p-3 sm:p-3.5 border-bronze-bright/25 flex flex-col gap-2.5 animate-in fade-in zoom-in-95 duration-150 mx-auto shrink-0 ${SURFACE_THEMES.panelCompact}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span
                className={`px-2 py-0.5 rounded-md border text-xs font-mono font-bold shrink-0 ${
                  stagedSlotId
                    ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300'
                    : 'bg-amber-950/50 border-amber-700/60 text-amber-300'
                }`}
              >
                {stagedSlotId ? `Slot #${stagedSlotId}` : 'Tap a Slot Above'}
              </span>

              {stagedBadge ? (
                <span className="text-xs sm:text-sm font-semibold capitalize text-ivory break-words">
                  {stagedBadge.projectId} {stagedBadge.shape} (T{stagedBadge.tier})
                </span>
              ) : (
                <span className="text-xs font-sans text-neutral-400">
                  Tap a badge in inventory
                </span>
              )}
            </div>

            {stagedSlotId && stagedBadge && !isStagedWildcard && simulatedYieldDelta !== null && (
              <span
                className={`text-xs px-2 py-0.5 rounded-md border shrink-0 whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue} ${
                  simulatedYieldDelta >= 0
                    ? 'text-emerald-300 bg-emerald-950/50 border-emerald-700/60'
                    : 'text-neutral-300 bg-obsidian-800 border-bronze-bright/20'
                }`}
              >
                Net:{' '}
                {simulatedYieldDelta >= 0
                  ? `+${simulatedYieldDelta.toFixed(1)}`
                  : simulatedYieldDelta.toFixed(1)}{' '}
                <InkDrop />
                /day
              </span>
            )}
          </div>

          {isStagedWildcard && (
            <div className="flex items-center gap-2 rounded-md bg-destructive/15 p-2 text-xs font-medium text-destructive">
              <ShieldAlert size={14} className="shrink-0" />
              <span>Wildcard badges can&apos;t be inscribed in the Showcase.</span>
            </div>
          )}

          {/* Base Yield & Neighbor Synergy Breakdown Pills */}
          {!isStagedWildcard && stagedBadge && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`px-2.5 py-0.5 rounded-full border border-bronze-bright/20 bg-obsidian-850/90 text-ivory text-[11px] font-semibold whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue}`}>
                Base: +{baseYield} <InkDrop />
                /day
              </span>
              {stagedSynergies.map((s, idx) => (
                <span
                  key={idx}
                  className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${s.color}`}
                >
                  {s.label}
                </span>
              ))}
            </div>
          )}

          {!isStagedWildcard && occupiedBadge && (
            <div className="flex items-start sm:items-center gap-2 rounded-md bg-amber-950/40 border border-amber-800/60 p-2 text-xs text-amber-300">
              <AlertTriangle size={14} className="shrink-0 text-amber-400 mt-0.5 sm:mt-0" />
              <span>
                <strong>Overwrite:</strong> Slot #{stagedSlotId} will replace{' '}
                <span className="capitalize font-bold">
                  {occupiedBadge.projectId} {occupiedBadge.shape}
                </span>{' '}
                (T{occupiedBadge.tier}).
              </span>
            </div>
          )}

          {!isStagedWildcard && stagedBadge && !canAfford && (
            <div className="flex items-center gap-1.5 rounded-md bg-destructive/15 p-2 text-xs font-medium text-destructive">
              <AlertTriangle size={14} className="shrink-0" />
              <span>
                Insufficient balance ({inkBalance.toLocaleString()}{' '}
                <InkDrop className="text-red-400 fill-red-400/25" /> /{' '}
                {inscribeCost.toLocaleString()}{' '}
                <InkDrop className="text-red-400 fill-red-400/25" />
                ).
              </span>
            </div>
          )}

          {/* Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-bronze-bright/12">
            <div className="text-xs">
              {stagedBadge && !isStagedWildcard ? (
                isPostSeason ? (
                  <span className="px-2 py-0.5 rounded-full border border-amber-500/50 bg-amber-950/50 text-amber-300 text-[11px] font-semibold whitespace-nowrap">
                    FREE (Post-Season)
                  </span>
                ) : (
                  <span className={`text-neutral-400 whitespace-nowrap ${TYPOGRAPHY_THEMES.numericValue}`}>
                    Cost: <strong className="text-ivory">{inscribeCost.toLocaleString()}</strong>{' '}
                    <InkDrop />
                  </span>
                )
              ) : (
                <span className="text-neutral-500 text-[11px] font-sans">
                  {!stagedSlotId ? 'Select a slot above to preview yield' : 'Select a badge below'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <Button
                variant="ghost"
                size="sm"
                onClick={cancelInscription}
                className="h-8 px-3 text-xs rounded-lg border border-red-900/60 bg-red-950/35 text-red-300 hover:border-red-600 hover:bg-red-900/45 hover:text-white cursor-pointer transition-all active:scale-95"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={
                  !stagedSlotId || !stagedBadge || isStagedWildcard || !canAfford || isLockedMinted
                }
                onClick={() => {
                  if (chainMode === 'sepolia' && stagedSlotId && stagedBadge) {
                    void onchainInscribeSlot(stagedSlotId, stagedBadge);
                  } else {
                    confirmInscription();
                  }
                }}
                className={`h-8 px-3.5 text-xs font-bold gap-1 rounded-lg transition-all ${
                  stagedSlotId && stagedBadge && !isStagedWildcard && canAfford
                    ? `${CONTROL_THEMES.ctaGlossyEmerald} cursor-pointer active:scale-95 ${
                        activeTutorialStep === 'inscribedBadge' ? CONTROL_THEMES.tutorialHighlight : ''
                      }`
                    : CONTROL_THEMES.ctaDisabled
                }`}
              >
                <Check size={14} />
                Inscribe
              </Button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}