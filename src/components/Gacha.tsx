// src/components/Gacha.tsx

import React, { useState, useEffect } from 'react';
import {
  useShowcaseStore,
  type PackType,
  type BadgeShape,
  PACK_CONFIGS,
} from '@/store/useShowcaseStore';
import { useChainStore } from '@/store/useChainStore';
import PackTierSelector from './gacha/PackTierSelector';
import AffiliationBiasSelector from './gacha/AffiliationBiasSelector';
import UnsealAltar from './gacha/UnsealAltar';
import PackOpeningStage from './gacha/PackOpeningStage';
import WorkbenchHelpBanner from './dashboard/WorkbenchHelpBanner';

interface GachaShrineProps {
  selectedPackType?: PackType;
  onSelectPackType?: (pack: PackType) => void;
}

const GACHA_HELP_BULLETS = [
  'Each pack unseals 5 badges. Every badge has an independent 5% chance to roll as a Wildcard.',
  'Explorer Packs let you bias toward a target Shape (50% hit rate); Degen Packs let you bias toward a Project (50% hit rate).',
  'Tier 1 Legendary badges cannot be pulled from packs—they can only be crafted in The Forge.',
];

export default function GachaShrine({
  selectedPackType: controlledPackType,
  onSelectPackType,
}: GachaShrineProps) {
  const inkBalance = useShowcaseStore((state) => state.inkBalance);
  const unopenedPacks = useShowcaseStore((state) => state.unopenedPacks);
  const buyPacks = useShowcaseStore((state) => state.buyPacks);
  const delayCurve = useShowcaseStore((state) => state.gachaDelayCurve);
  const openingMode = useShowcaseStore((state) => state.gachaOpeningMode);
  const chainMode = useChainStore((state) => state.mode);

  const [internalPackType, setInternalPackType] = useState<PackType>('explorer');
  const activePackType = controlledPackType ?? internalPackType;

  const setActivePackType = (pack: PackType) => {
    if (onSelectPackType) {
      onSelectPackType(pack);
    } else {
      setInternalPackType(pack);
    }
  };

  const [batchCount, setBatchCount] = useState<number>(1);
  const [isOpeningActive, setIsOpeningActive] = useState<boolean>(false);
  const [quickBuyOnOpen, setQuickBuyOnOpen] = useState<boolean>(false);

  const [selectedShapeBias, setSelectedShapeBias] = useState<BadgeShape | undefined>(undefined);
  const [selectedProjectBias, setSelectedProjectBias] = useState<string | undefined>(undefined);

  const ownedCount = unopenedPacks[activePackType] || 0;
  const currentConfig = PACK_CONFIGS[activePackType];

  const rawBias =
    activePackType === 'explorer'
      ? selectedShapeBias
      : activePackType === 'degen' || activePackType === 'adventurer'
        ? selectedProjectBias
        : undefined;
  const activeBiasLabel = rawBias
    ? rawBias
        .split(/\s+/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ')
    : undefined;

  useEffect(() => {
    setBatchCount(1);
    setIsOpeningActive(false);
    setQuickBuyOnOpen(false);
  }, [activePackType]);

  useEffect(() => {
    if (!isOpeningActive && ownedCount > 0 && batchCount > ownedCount) {
      setBatchCount(ownedCount);
    }
  }, [ownedCount, batchCount, isOpeningActive]);

  const handleQuickBuyAndOpen = () => {
    if (inkBalance < currentConfig.cost) return;
    if (chainMode === 'sepolia') {
      // Launch Spotlight Theater immediately at 0ms; atomic [buy_packs, open_packs_batch] runs in background
      setBatchCount(1);
      setQuickBuyOnOpen(true);
      setIsOpeningActive(true);
      return;
    }
    const bought = buyPacks(activePackType, 1);
    if (bought) {
      setBatchCount(1);
      setQuickBuyOnOpen(false);
      setIsOpeningActive(true);
    }
  };

  return (
    <div className="w-full flex flex-col gap-2.5 sm:gap-3 p-3.5 sm:p-4 min-h-0 h-auto lg:h-full lg:flex-1 overflow-y-auto custom-scrollbar">
      {/* Contextual Onboarding Banner / Subtle Guide Toggle */}
      <WorkbenchHelpBanner
        tipId="gacha"
        title="How Gacha Shrine Works"
        bullets={GACHA_HELP_BULLETS}
      />

      {/* 1. Pack Tier Selector */}
      <PackTierSelector
        activePackType={activePackType}
        unopenedPacks={unopenedPacks}
        onSelectPack={setActivePackType}
      />

      {/* 2. Altar Controls (Remains mounted behind Spotlight Theater) */}
      <div className="w-full max-w-xl mx-auto flex flex-col items-center gap-2.5 sm:gap-3 lg:flex-1 shrink-0">
        <AffiliationBiasSelector
          activePackType={activePackType}
          selectedShapeBias={selectedShapeBias}
          selectedProjectBias={selectedProjectBias}
          onSelectShapeBias={setSelectedShapeBias}
          onSelectProjectBias={setSelectedProjectBias}
        />

        <UnsealAltar
          activePackType={activePackType}
          ownedCount={ownedCount}
          batchCount={batchCount}
          inkBalance={inkBalance}
          activeBiasLabel={activeBiasLabel}
          onBatchCountChange={setBatchCount}
          onStartOpening={() => {
            setQuickBuyOnOpen(false);
            setIsOpeningActive(true);
          }}
          onQuickBuyAndOpen={handleQuickBuyAndOpen}
        />
      </div>

      {/* 3. Spotlight Theater Overlay (Portaled to document.body) */}
      {isOpeningActive && (
        <PackOpeningStage
          packType={activePackType}
          batchCount={batchCount}
          quickBuy={quickBuyOnOpen}
          affiliation={{
            shape: activePackType === 'explorer' ? selectedShapeBias : undefined,
            projectId:
              activePackType === 'degen' || activePackType === 'adventurer'
                ? selectedProjectBias
                : undefined,
          }}
          openingMode={openingMode}
          delayCurve={delayCurve}
          onClose={() => {
            setQuickBuyOnOpen(false);
            setIsOpeningActive(false);
          }}
        />
      )}
    </div>
  );
}