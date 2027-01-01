// src/components/dashboard/TutorialStrip.tsx

import React, { useMemo } from 'react';
import { CheckCircle2 } from 'lucide-react';
import {
  useShowcaseStore,
  DEFAULT_TUTORIAL_PROGRESS,
  PACK_CONFIGS,
  TUTORIAL_STEP_ORDER,
  TUTORIAL_REWARDS,
  type TutorialProgress,
  type TutorialStepId,
} from '@/store/useShowcaseStore';
import { isSponsoredPaymasterActive, useChainStore } from '@/store/useChainStore';
import { findCleanInventoryCandidate } from '@/lib/forgeHeuristics';
import { formatBadgeProjectName } from '@/lib/badgeVectors';
import { SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';
import { Button } from '@/components/ui/button';
import InkDrop from '@/components/ui/InkDrop';

interface TutorialStripProps {
  onOpenRewards: () => void;
  onGoToPacks: () => void;
  onGoToGacha: () => void;
  onGoToShowcase: () => void;
  onGoToForge: () => void;
}

interface TutorialStepSpec {
  id: TutorialStepId;
  title: string;
  description: string;
  rewardBadge: React.ReactNode;
  ctaLabel: string;
  onAction: () => void;
}

export default function TutorialStrip({
  onOpenRewards,
  onGoToPacks,
  onGoToGacha,
  onGoToShowcase,
  onGoToForge,
}: TutorialStripProps) {
  const tutorialDismissed = useShowcaseStore((state) => state.tutorialDismissed);
  const tutorialProgress = useShowcaseStore((state) => state.tutorialProgress);
  const tutorialStarterProject = useShowcaseStore((state) => state.tutorialStarterProject);
  const dismissTutorial = useShowcaseStore((state) => state.dismissTutorial);
  const claimTutorialCompletion = useShowcaseStore((state) => state.claimTutorialCompletion);
  const badges = useShowcaseStore((state) => state.badges);
  const inkBalance = useShowcaseStore((state) => state.inkBalance);

  const chainMode = useChainStore((state) => state.mode);
  const isSessionDeployed = useChainStore((state) => state.isSessionDeployed);
  const paymasterEnabled = useChainStore((state) => state.paymasterEnabled);
  const sepoliaTutorialDismissed = useChainStore((state) => state.sepoliaTutorialDismissed);
  const sepoliaTutorialProgress = useChainStore((state) => state.sepoliaTutorialProgress);
  const dismissSepoliaTutorial = useChainStore((state) => state.dismissSepoliaTutorial);
  const isSepoliaMode = chainMode === 'sepolia';
  const sponsoredActive = isSponsoredPaymasterActive(paymasterEnabled);

  const effectiveDismissed = isSepoliaMode ? sepoliaTutorialDismissed : tutorialDismissed;
  const effectiveProgress = isSepoliaMode ? sepoliaTutorialProgress : tutorialProgress;
  const effectiveDismiss = isSepoliaMode ? dismissSepoliaTutorial : dismissTutorial;

  const hasForgeCandidate = useMemo(
    () => findCleanInventoryCandidate(badges) !== null,
    [badges]
  );

  if (effectiveDismissed) {
    return null;
  }

  const progress: TutorialProgress = {
    ...DEFAULT_TUTORIAL_PROGRESS,
    ...effectiveProgress,
  };

  const activeIndex = TUTORIAL_STEP_ORDER.findIndex((key) => !progress[key]);

  if (activeIndex === -1) {
    return (
      <aside
        aria-label="Playtester Tutorial Complete"
        className={`w-full px-3 py-2 sm:px-4 sm:py-2.5 border-bronze-bright/35 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 shrink-0 ${SURFACE_THEMES.panelCompact}`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
          <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-2 min-w-0">
            <span className={`text-xs sm:text-[13px] text-emerald-300 shrink-0 ${TYPOGRAPHY_THEMES.cardTitle}`}>
              Tutorial Complete
            </span>
            <span className="text-[11px] sm:text-xs text-neutral-300 tracking-normal leading-snug">
              {isSepoliaMode
                ? "You've completed the full onchain loop on Starknet Sepolia!"
                : "You've mastered the core loop — claim your bonus INK to keep collecting and building synergies!"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 justify-end">
          {isSepoliaMode ? (
            <Button
              type="button"
              size="sm"
              onClick={dismissSepoliaTutorial}
              className={`h-8 px-3.5 rounded-lg text-xs font-semibold tracking-normal cursor-pointer active:scale-95 transition-all inline-flex items-center gap-1 ${CONTROL_THEMES.ctaGlossyEmerald}`}
            >
              <span>Done</span>
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              onClick={() => claimTutorialCompletion()}
              className={`h-8 px-3.5 rounded-lg text-xs font-semibold tracking-normal cursor-pointer active:scale-95 transition-all inline-flex items-center gap-1 ${CONTROL_THEMES.ctaGlossyEmerald} ${CONTROL_THEMES.tutorialHighlight}`}
            >
              <span>Claim +{TUTORIAL_REWARDS.completion}</span>
              <InkDrop className="text-white fill-white/30" />
            </Button>
          )}
        </div>
      </aside>
    );
  }

  const starterProjectLabel = tutorialStarterProject
    ? formatBadgeProjectName(tutorialStarterProject)
    : null;

  const sepoliaGuideChip = <>Sepolia Guide</>;

  const stepById: Record<TutorialStepId, TutorialStepSpec> = {
    claimedInk: {
      id: 'claimedInk',
      title: 'Claim Starting INK',
      description: isSepoliaMode
        ? isSessionDeployed
          ? 'Open Rewards to claim your onchain Daily Faucet & Day 1 Calendar gift.'
          : sponsoredActive
            ? 'Connect your Sepolia wallet in the top bar, then claim in Rewards — your first onchain claim auto-deploys gaslessly via AVNU.'
            : 'Connect & deploy your Sepolia session wallet in the top bar, then claim your Daily Faucet in Rewards.'
        : 'Open Rewards to claim your Daily Faucet (unlocks Calendar Day 1).',
      rewardBadge: isSepoliaMode ? (
        sepoliaGuideChip
      ) : (
        <>
          +{TUTORIAL_REWARDS.claimedInk} <InkDrop />
        </>
      ),
      ctaLabel: 'Open Rewards',
      onAction: onOpenRewards,
    },
    boughtPack: {
      id: 'boughtPack',
      title: 'Buy an Explorer Pack',
      description: `Head to Packs and buy an Explorer Pack (${PACK_CONFIGS.explorer.cost} INK) for your first 5 badges.`,
      rewardBadge: isSepoliaMode ? (
        sepoliaGuideChip
      ) : (
        <>
          +{TUTORIAL_REWARDS.boughtPack} <InkDrop />
        </>
      ),
      ctaLabel: 'Go to Packs',
      onAction: onGoToPacks,
    },
    openedPack: {
      id: 'openedPack',
      title: 'Unseal Your Pack',
      description: 'Switch to Open Packs and rip open your pack to reveal 5 Loot badges.',
      rewardBadge: isSepoliaMode ? (
        sepoliaGuideChip
      ) : (
        <>
          +{TUTORIAL_REWARDS.openedPack} <InkDrop /> + Forge Kit
        </>
      ),
      ctaLabel: 'Open Packs',
      onAction: onGoToGacha,
    },
    forgedBadge: {
      id: 'forgedBadge',
      title: 'Forge a Higher Tier',
      description: isSepoliaMode
        ? hasForgeCandidate
          ? 'Combine 3 same-tier badges in The Forge (try Autofill) to craft a rarer tier onchain.'
          : 'Combine 3 same-tier badges in The Forge — grab another pack if you need a matching trio.'
        : starterProjectLabel && hasForgeCandidate
          ? `Starter Kit added (2× T5 ${starterProjectLabel} + Wildcard) — tap Autofill to craft a T4.`
          : hasForgeCandidate
            ? 'Combine 3 same-tier badges in The Forge (try Autofill) to craft a rarer tier.'
            : 'Combine 3 same-tier badges in The Forge — grab another pack if you need a matching trio.',
      rewardBadge: isSepoliaMode ? (
        sepoliaGuideChip
      ) : (
        <>
          +{TUTORIAL_REWARDS.forgedBadge} <InkDrop />
        </>
      ),
      ctaLabel: hasForgeCandidate || inkBalance < PACK_CONFIGS.explorer.cost ? 'Go to Forge' : 'Go to Packs',
      onAction: hasForgeCandidate || inkBalance < PACK_CONFIGS.explorer.cost ? onGoToForge : onGoToPacks,
    },
    inscribedBadge: {
      id: 'inscribedBadge',
      title: 'Inscribe in Your Showcase',
      description: isSepoliaMode
        ? 'Tap an empty Showcase slot and pick a badge to inscribe onchain for daily passive INK.'
        : 'Tap an empty Showcase slot and pick your new T4 badge for daily passive INK (+synergies).',
      rewardBadge: isSepoliaMode ? (
        sepoliaGuideChip
      ) : (
        <>
          +{TUTORIAL_REWARDS.inscribedBadge} <InkDrop />
        </>
      ),
      ctaLabel: 'Go to Showcase',
      onAction: onGoToShowcase,
    },
  };

  const currentStep = stepById[TUTORIAL_STEP_ORDER[activeIndex]];

  return (
    <aside
      aria-label="Playtester Tutorial"
      className={`w-full px-3 py-2 sm:px-4 sm:py-2.5 border-bronze-bright/35 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 shrink-0 ${SURFACE_THEMES.panelCompact}`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="font-mono text-[11px] font-bold tabular-nums tracking-normal px-2 py-0.5 rounded-md border border-bronze-bright/35 bg-bronze-bright/12 text-bronze-bright shrink-0">
          {activeIndex + 1}/5
        </span>

        <div className="hidden md:flex items-center gap-1 shrink-0" aria-hidden="true">
          {TUTORIAL_STEP_ORDER.map((key, idx) => {
            const isCompleted = progress[key];
            const isActive = idx === activeIndex;
            return (
              <span
                key={key}
                className={`h-1.5 w-3.5 rounded-full transition-colors ${
                  isCompleted
                    ? 'bg-emerald-400'
                    : isActive
                      ? 'bg-bronze-bright'
                      : 'bg-obsidian-800 border border-bronze-bright/20'
                }`}
              />
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-2 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            <span className={`text-xs sm:text-[13px] shrink-0 ${TYPOGRAPHY_THEMES.cardTitle}`}>
              {currentStep.title}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-500/35 bg-emerald-950/50 text-emerald-300 font-mono text-[10px] sm:text-[11px] font-bold tabular-nums tracking-normal shrink-0 whitespace-nowrap">
              {currentStep.rewardBadge}
            </span>
          </div>
          <span className="text-[11px] sm:text-xs text-neutral-300 tracking-normal leading-snug">
            {currentStep.description}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 justify-end">
        <Button
          type="button"
          size="sm"
          onClick={currentStep.onAction}
          className={`h-8 px-3 rounded-lg text-xs font-semibold tracking-normal cursor-pointer active:scale-95 transition-all ${CONTROL_THEMES.ctaGlossyEmerald}`}
        >
          {currentStep.ctaLabel}
        </Button>

        <button
          type="button"
          onClick={effectiveDismiss}
          className="h-8 px-2.5 rounded-lg text-[11px] font-medium tracking-normal text-neutral-400 hover:text-ivory hover:bg-obsidian-800/70 transition-colors cursor-pointer"
        >
          Skip
        </button>
      </div>
    </aside>
  );
}
