// src/components/Dashboard.tsx

import React, { useState, useEffect, useMemo } from 'react';
import {
  useShowcaseStore,
  PACK_CONFIGS,
  getActiveTutorialStep,
  type PackType,
  type Badge,
} from '@/store/useShowcaseStore';
import { useQuestStore } from '@/store/useQuestStore';
import { useChainStore } from '@/store/useChainStore';
import { findCleanInventoryCandidate } from '@/lib/forgeHeuristics';
import { SEASONAL_CALENDAR_CONFIG } from '@/lib/calendarData';
import DashboardHeader from './dashboard/DashboardHeader';
import TutorialStrip from './dashboard/TutorialStrip';
import BadgesInventory from './dashboard/BadgesInventory';
import PacksInventory from './dashboard/PacksInventory';
import ShowcaseView from './dashboard/ShowcaseView';
import Forge from './Forge';
import Gacha from './Gacha';
import TradeHub from './trade/TradeHub';
import MobileBottomNav, { type MobileTab } from './dashboard/MobileBottomNav';
import { Button } from '@/components/ui/button';
import QuestProgressToast from '@/components/rewards/QuestProgressToast';
import StarknetTxToast from '@/components/starknet/StarknetTxToast';
import RewardsModal from './rewards/RewardsModal';
import {
  SURFACE_THEMES,
  CONTROL_THEMES,
  getWorkbenchMood,
  type WorkbenchMood,
} from '@/lib/theme';
import { ArrowLeftRight, Crown, Flame, Shield } from 'lucide-react';
import { SealedPackIcon, OpenPackIcon } from '@/components/ui/ReliquaryIcons';
import { encodeBadgeId } from '@/lib/starknet/badgeCodec';
import { ORDER_STATUS_OPEN, addressesEqual } from '@/lib/starknet/badgeSwap';
import { SANDBOX_PLAYER_ADDRESS, useTradeStore } from '@/store/useTradeStore';

export type StackedBadgeItem = Badge & {
  count: number;
  ids: string[];
};

export default function Dashboard() {
  const currentDay = useShowcaseStore((state) => state.currentDay);
  const inkBalance = useShowcaseStore((state) => state.inkBalance);
  const badges = useShowcaseStore((state) => state.badges);
  const unopenedPacks = useShowcaseStore((state) => state.unopenedPacks);
  const stagedSlotId = useShowcaseStore((state) => state.stagedSlotId);
  const stagedBadgeId = useShowcaseStore((state) => state.stagedBadgeId);
  const setStagedBadgeId = useShowcaseStore((state) => state.setStagedBadgeId);
  const cancelInscription = useShowcaseStore((state) => state.cancelInscription);
  const totalCheckins = useShowcaseStore((state) => state.totalCheckins);
  const isDailyFaucetClaimed = useShowcaseStore((state) => state.isDailyFaucetClaimed);
  const claimedCalendarDays = useShowcaseStore((state) => state.claimedCalendarDays);
  const tutorialDismissed = useShowcaseStore((state) => state.tutorialDismissed);
  const tutorialProgress = useShowcaseStore((state) => state.tutorialProgress);

  const dailyQuests = useQuestStore((state) => state.dailyQuests);
  const weeklyQuests = useQuestStore((state) => state.weeklyQuests);

  const chainMode = useChainStore((state) => state.mode);
  const starknetAddress = useChainStore((state) => state.starknetAddress);
  const sepoliaTutorialDismissed = useChainStore((state) => state.sepoliaTutorialDismissed);
  const sepoliaTutorialProgress = useChainStore((state) => state.sepoliaTutorialProgress);
  const sepoliaIncomingOffers = useTradeStore((state) => state.incomingOffers);
  const sandboxOrders = useTradeStore((state) => state.sandboxOrders);
  const refreshTradeOrders = useTradeStore((state) => state.refreshOrders);

  const effectiveTutorialDismissed =
    chainMode === 'sepolia' ? sepoliaTutorialDismissed : tutorialDismissed;
  const effectiveTutorialProgress =
    chainMode === 'sepolia' ? sepoliaTutorialProgress : tutorialProgress;

  const [isRewardsOpen, setIsRewardsOpen] = useState<boolean>(false);

  // Desktop active views
  const [inventoryView, setInventoryView] = useState<'badges' | 'packs'>('badges');
  const [activeTab, setActiveTab] = useState<'showcase' | 'forge' | 'gacha' | 'trade'>('showcase');
  const [selectedGachaPack, setSelectedGachaPack] = useState<PackType>('explorer');
  const [selectedTradeOfferBadgeId, setSelectedTradeOfferBadgeId] = useState<number | null>(null);
  const [tradeDeepLinkId, setTradeDeepLinkId] = useState<number | null>(null);

  // Mobile dedicated tab state & viewport listener
  const [mobileTab, setMobileTab] = useState<MobileTab>('showcase');
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );

  // Forge slotting & shake state
  const [selectedForgeIds, setSelectedForgeIds] = useState<string[]>([]);
  const [isForgeShaking, setIsForgeShaking] = useState<boolean>(false);

  // Detect ?trade=<orderId> URL deep-link on initial mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const rawParam = new URLSearchParams(window.location.search).get('trade');
    if (!rawParam) return;
    const parsed = Number(rawParam);
    if (Number.isInteger(parsed) && parsed > 0) {
      setTradeDeepLinkId(parsed);
      setActiveTab('trade');
      setMobileTab('trade');
      setInventoryView('badges');
    }
  }, []);

  // Load incoming OTC badge count
  useEffect(() => {
    void refreshTradeOrders();
  }, [chainMode, starknetAddress, refreshTradeOrders]);

  const incomingOffersCount = useMemo(() => {
    if (chainMode === 'sepolia') return sepoliaIncomingOffers.length;
    return sandboxOrders.filter(
      (o) =>
        o.status === ORDER_STATUS_OPEN &&
        addressesEqual(o.taker, SANDBOX_PLAYER_ADDRESS)
    ).length;
  }, [chainMode, sepoliaIncomingOffers, sandboxOrders]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia('(max-width: 1023px)');
    const handleViewportChange = (e: MediaQueryListEvent) => {
      setIsMobile(e.matches);
      if (e.matches) {
        // Sync mobileTab to activeTab (or rewards if modal was open) when resizing down
        setMobileTab(isRewardsOpen ? 'rewards' : activeTab);
        setIsRewardsOpen(false);
      }
    };
    setIsMobile(mediaQuery.matches);
    mediaQuery.addEventListener('change', handleViewportChange);
    return () => mediaQuery.removeEventListener('change', handleViewportChange);
  }, [activeTab, isRewardsOpen]);

  // Desktop-only soft-sync: clicking a Showcase slot switches left column from Packs to Badges
  useEffect(() => {
    if (stagedSlotId !== null && !isMobile) {
      setInventoryView('badges');
    }
  }, [stagedSlotId, isMobile]);

  const totalBadges = Object.keys(badges).length;
  const totalPacks = Object.values(unopenedPacks).reduce((sum, count) => sum + count, 0);

  const activeTutorialStep = getActiveTutorialStep(
    effectiveTutorialDismissed,
    effectiveTutorialProgress
  );
  const hasForgeCandidate = useMemo(
    () => findCleanInventoryCandidate(badges) !== null,
    [badges]
  );

  const tutorialHighlightMobileTab = useMemo<MobileTab | null>(() => {
    if (!activeTutorialStep) return null;
    switch (activeTutorialStep) {
      case 'claimedInk':
        return mobileTab !== 'rewards' ? 'rewards' : null;
      case 'boughtPack':
        return mobileTab !== 'packs' ? 'packs' : null;
      case 'openedPack':
        return mobileTab !== 'gacha' ? 'gacha' : null;
      case 'inscribedBadge':
        return mobileTab !== 'showcase' ? 'showcase' : null;
      case 'forgedBadge': {
        const targetTab: MobileTab = hasForgeCandidate
          ? 'forge'
          : inkBalance >= PACK_CONFIGS.explorer.cost
            ? 'packs'
            : 'forge';
        return mobileTab !== targetTab ? targetTab : null;
      }
      default:
        return null;
    }
  }, [activeTutorialStep, mobileTab, hasForgeCandidate, inkBalance]);

  // Total unclaimed rewards for MobileBottomNav badge
  const totalUnclaimedRewards = useMemo(() => {
    if (chainMode === 'sepolia' && !starknetAddress) {
      return 0;
    }

    const unclaimedQuests =
      chainMode === 'sepolia'
        ? 0
        : dailyQuests.filter((q) => q.isCompleted && !q.isClaimed).length +
          weeklyQuests.filter((q) => q.isCompleted && !q.isClaimed).length;
    const unclaimedFaucet = isDailyFaucetClaimed ? 0 : 1;
    const currentProgressDay = Math.min(40, totalCheckins);
    const claimedSet = new Set(claimedCalendarDays);
    const unclaimedCalendar = SEASONAL_CALENDAR_CONFIG.filter(
      (c) => c.day <= currentProgressDay && !claimedSet.has(c.day)
    ).length;

    return unclaimedQuests + unclaimedFaucet + unclaimedCalendar;
  }, [chainMode, starknetAddress, dailyQuests, weeklyQuests, isDailyFaucetClaimed, claimedCalendarDays, totalCheckins]);

  // Clear pending Showcase, Forge & Trade selections whenever switching workbenches
  const clearAllSelections = () => {
    cancelInscription();
    setSelectedForgeIds([]);
    setSelectedTradeOfferBadgeId(null);
  };

  // Desktop Action Hub tab switcher with desktop-only inventory soft-sync & mobileTab sync
  const handleDesktopTabChange = (nextTab: 'showcase' | 'forge' | 'gacha' | 'trade') => {
    if (nextTab !== activeTab) {
      clearAllSelections();
      setActiveTab(nextTab);
    }
    setMobileTab(nextTab);

    if (!isMobile) {
      setInventoryView(nextTab === 'gacha' ? 'packs' : 'badges');
    }
  };

  // Synchronized mobile dock handler
  const handleSelectMobileTab = (tab: MobileTab) => {
    clearAllSelections();
    setMobileTab(tab);

    if (tab === 'packs') {
      setInventoryView('packs');
      if (isMobile) {
        document.getElementById('inventory-section')?.scrollIntoView({ behavior: 'smooth' });
      }
    } else if (tab === 'showcase' || tab === 'forge' || tab === 'trade') {
      setActiveTab(tab);
      setInventoryView('badges');
      if (isMobile) {
        requestAnimationFrame(() => {
          document.getElementById('action-hub-section')?.scrollIntoView({ behavior: 'smooth' });
        });
      }
    } else if (tab === 'gacha') {
      setActiveTab('gacha');
      if (isMobile) {
        requestAnimationFrame(() => {
          document.getElementById('action-hub-section')?.scrollIntoView({ behavior: 'smooth' });
        });
      }
    } else if (tab === 'rewards') {
      if (isMobile) {
        requestAnimationFrame(() => {
          document.getElementById('action-hub-section')?.scrollIntoView({ behavior: 'smooth' });
        });
      }
    }
  };

  const handleOpenPackInShrine = (packType: PackType) => {
    clearAllSelections();
    setSelectedGachaPack(packType);
    setActiveTab('gacha');
    setMobileTab('gacha');
  };

  const handleTutorialOpenRewards = () => {
    if (isMobile) {
      handleSelectMobileTab('rewards');
    } else {
      setIsRewardsOpen(true);
    }
  };

  const handleTutorialGoToPacks = () => {
    if (isMobile) {
      handleSelectMobileTab('packs');
    } else {
      clearAllSelections();
      setInventoryView('packs');
    }
  };

  const handleTutorialGoToGacha = () => {
    if (isMobile) {
      handleSelectMobileTab('gacha');
    } else {
      handleDesktopTabChange('gacha');
    }
  };

  const handleTutorialGoToShowcase = () => {
    if (isMobile) {
      handleSelectMobileTab('showcase');
    } else {
      handleDesktopTabChange('showcase');
    }
  };

  const handleTutorialGoToForge = () => {
    if (isMobile) {
      handleSelectMobileTab('forge');
    } else {
      handleDesktopTabChange('forge');
    }
  };

  const handleRemoveFromSlot = (slotIndex: number) => {
    setSelectedForgeIds((prev) => prev.filter((_, idx) => idx !== slotIndex));
  };

  const handleClearSlots = () => {
    setSelectedForgeIds([]);
  };

  // Determine which workbench is actively visible to the user right now
  const isShowcaseWorkbenchVisible = isMobile
    ? mobileTab === 'showcase'
    : activeTab === 'showcase';
  const isForgeWorkbenchVisible = isMobile
    ? mobileTab === 'forge'
    : activeTab === 'forge';
  const isTradeWorkbenchVisible = isMobile
    ? mobileTab === 'trade'
    : activeTab === 'trade';

  const handleBadgeClick = (stack: StackedBadgeItem) => {
    if (isTradeWorkbenchVisible) {
      const encoded = encodeBadgeId(stack.tier, stack.projectId, stack.shape);
      setSelectedTradeOfferBadgeId((prev) => (prev === encoded ? null : encoded));
      return;
    }

    if (isForgeWorkbenchVisible) {
      if (stack.tier === 1) return;

      if (selectedForgeIds.length >= 3) {
        setIsForgeShaking(true);
        setTimeout(() => setIsForgeShaking(false), 350);
        return;
      }

      if (selectedForgeIds.length > 0) {
        const firstBadge = badges[selectedForgeIds[0]];
        if (firstBadge && firstBadge.tier !== stack.tier) {
          setIsForgeShaking(true);
          setTimeout(() => setIsForgeShaking(false), 350);
          return;
        }
      }

      const nextAvailableId = stack.ids.find((id) => !selectedForgeIds.includes(id));
      if (nextAvailableId) {
        setSelectedForgeIds((prev) => [...prev, nextAvailableId]);
      }
      return;
    }

    if (isShowcaseWorkbenchVisible) {
      if (stack.projectId === 'wildcard' || stack.shape === 'wildcard') {
        return;
      }

      if (stagedBadgeId && stack.ids.includes(stagedBadgeId)) {
        setStagedBadgeId(null);
        return;
      }

      const targetBadgeId = stack.ids[0] ?? stack.id;
      if (targetBadgeId) {
        setStagedBadgeId(targetBadgeId);
      }
    }
  };

  const handleNavigateActionRoute = (
    route: 'forge' | 'gacha' | 'showcase',
    packType?: PackType
  ) => {
    clearAllSelections();
    if (packType) {
      setSelectedGachaPack(packType);
    }
    setActiveTab(route);
    setMobileTab(route);
    if (!isMobile) {
      setInventoryView(route === 'gacha' ? 'packs' : 'badges');
    } else {
      setInventoryView('badges');
      requestAnimationFrame(() => {
        document.getElementById('action-hub-section')?.scrollIntoView({ behavior: 'smooth' });
      });
    }
  };

  const isSplitWorkbenchMobile =
    mobileTab === 'showcase' || mobileTab === 'forge' || mobileTab === 'trade';
  const showInventoryOnMobile = mobileTab === 'packs' || isSplitWorkbenchMobile;
  const showHubOnMobile =
    mobileTab === 'showcase' ||
    mobileTab === 'forge' ||
    mobileTab === 'gacha' ||
    mobileTab === 'trade' ||
    mobileTab === 'rewards';

  const activeMood: WorkbenchMood = isMobile ? mobileTab : activeTab;
  const moodTokens = getWorkbenchMood(activeMood);

  return (
    <div
      className={`relative min-h-screen overflow-x-clip ${SURFACE_THEMES.backdrop} flex flex-col items-center`}
    >
      {/* Workbench Ambient Radial Stage Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 transition-opacity duration-500"
        style={{ background: moodTokens.ambientGlow }}
      />

      <QuestProgressToast />
      <StarknetTxToast />

      <div className="relative z-10 w-full max-w-screen-2xl mx-auto px-3 sm:px-6 lg:px-8 py-2 lg:py-4 pb-24 lg:pb-6 flex flex-col gap-2.5 sm:gap-3.5">
        {/* Sticky Navigation Header & Public Feed */}
        <DashboardHeader
          currentDay={currentDay}
          inkBalance={inkBalance}
          onOpenRewards={() => setIsRewardsOpen(true)}
          highlightRewards={activeTutorialStep === 'claimedInk' && !isRewardsOpen}
        />

        {/* Reactive 5-Step Playtester Tutorial Strip */}
        <TutorialStrip
          onOpenRewards={handleTutorialOpenRewards}
          onGoToPacks={handleTutorialGoToPacks}
          onGoToGacha={handleTutorialGoToGacha}
          onGoToShowcase={handleTutorialGoToShowcase}
          onGoToForge={handleTutorialGoToForge}
        />

        {/* 2. Main Workspace: Viewport-clamped on desktop so Left Inventory & Right Action Hub stay locked in height */}
        <div
          className={`w-full flex flex-col lg:grid lg:grid-cols-12 gap-6 lg:gap-8 relative items-stretch lg:max-h-[960px] my-auto ${
            effectiveTutorialDismissed
              ? 'lg:h-[calc(100vh-145px)] lg:min-h-[640px]'
              : 'lg:h-[calc(100vh-212px)] lg:min-h-[580px]'
          }`}
        >
          {/* Action Hub Column */}
          <section
            id="action-hub-section"
            className={`w-full lg:col-span-6 lg:order-2 flex-col gap-4 scroll-mt-20 lg:h-full lg:min-h-0 ${
              showHubOnMobile ? 'flex order-1' : 'hidden lg:flex'
            }`}
          >
            {/* Desktop Switcher: Hidden on mobile */}
            <div className={`hidden lg:grid grid-cols-4 text-xs w-full shrink-0 ${CONTROL_THEMES.tabRail}`}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleDesktopTabChange('showcase')}
                className={`h-8 rounded-lg tracking-normal transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'showcase'
                    ? `${CONTROL_THEMES.tabActive} hover:bg-obsidian-800 hover:text-ivory`
                    : CONTROL_THEMES.tabInactive
                } ${
                  activeTutorialStep === 'inscribedBadge' && activeTab !== 'showcase'
                    ? CONTROL_THEMES.tutorialHighlight
                    : ''
                }`}
              >
                <Crown size={13} className={activeTab === 'showcase' ? 'text-emerald-400' : 'text-neutral-400'} />
                <span>Showcase</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleDesktopTabChange('forge')}
                className={`h-8 rounded-lg tracking-normal transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'forge'
                    ? `${CONTROL_THEMES.tabActive} hover:bg-obsidian-800 hover:text-ivory`
                    : CONTROL_THEMES.tabInactive
                } ${
                  activeTutorialStep === 'forgedBadge' && hasForgeCandidate && activeTab !== 'forge'
                    ? CONTROL_THEMES.tutorialHighlight
                    : ''
                }`}
              >
                <Flame size={13} className={activeTab === 'forge' ? 'text-amber-400' : 'text-neutral-400'} />
                <span>Forge</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleDesktopTabChange('gacha')}
                className={`h-8 rounded-lg tracking-normal transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'gacha'
                    ? `${CONTROL_THEMES.tabActive} hover:bg-obsidian-800 hover:text-ivory`
                    : CONTROL_THEMES.tabInactive
                } ${
                  activeTutorialStep === 'openedPack' && activeTab !== 'gacha'
                    ? CONTROL_THEMES.tutorialHighlight
                    : ''
                }`}
              >
                <OpenPackIcon size={14} className={activeTab === 'gacha' ? 'text-purple-400' : 'text-neutral-400'} />
                <span>Open Packs</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleDesktopTabChange('trade')}
                className={`h-8 rounded-lg tracking-normal transition-all flex items-center justify-center gap-1.5 cursor-pointer relative ${
                  activeTab === 'trade'
                    ? `${CONTROL_THEMES.tabActive} hover:bg-obsidian-800 hover:text-ivory`
                    : CONTROL_THEMES.tabInactive
                }`}
              >
                <ArrowLeftRight size={13} className={activeTab === 'trade' ? 'text-sky-400' : 'text-neutral-400'} />
                <span>Trade</span>
                {incomingOffersCount > 0 && (
                  <span className={`${CONTROL_THEMES.alertPill} min-w-[16px] h-4 text-[9px]`}>
                    {incomingOffersCount}
                  </span>
                )}
              </Button>
            </div>

            {/* Action Hub Card */}
            <div
              className={`w-full ${SURFACE_THEMES.panel} relative min-h-0 h-auto lg:flex-1 lg:h-full flex flex-col justify-center overflow-hidden`}
            >
              {isMobile && mobileTab === 'rewards' ? (
                <RewardsModal
                  isOpen={true}
                  mode="inline"
                  onClose={() => {}}
                  onNavigateActionRoute={handleNavigateActionRoute}
                />
              ) : (
                <>
                  {activeTab === 'showcase' && <ShowcaseView />}
                  {activeTab === 'forge' && (
                    <Forge
                      selectedBadgeIds={selectedForgeIds}
                      onRemoveFromSlot={handleRemoveFromSlot}
                      onClearSlots={handleClearSlots}
                      onSelectBadgeIds={(ids) => setSelectedForgeIds(ids)}
                      isShaking={isForgeShaking}
                    />
                  )}
                  {activeTab === 'gacha' && (
                    <Gacha
                      selectedPackType={selectedGachaPack}
                      onSelectPackType={setSelectedGachaPack}
                    />
                  )}
                  {activeTab === 'trade' && (
                    <TradeHub
                      selectedOfferBadgeId={selectedTradeOfferBadgeId}
                      onSelectOfferBadgeId={setSelectedTradeOfferBadgeId}
                      deepLinkOrderId={tradeDeepLinkId}
                      onClearDeepLink={() => setTradeDeepLinkId(null)}
                      onNavigateShowcase={() => handleDesktopTabChange('showcase')}
                    />
                  )}
                </>
              )}
            </div>
          </section>

          {/* Inventory Column */}
          <section
            id="inventory-section"
            className={`w-full lg:col-span-6 lg:order-1 flex-col gap-4 scroll-mt-20 lg:h-full lg:min-h-0 ${
              showInventoryOnMobile ? 'flex order-2' : 'hidden lg:flex'
            }`}
          >
            {/* Desktop Switcher: Hidden on mobile */}
            <div className={`hidden lg:grid grid-cols-2 text-xs w-full shrink-0 ${CONTROL_THEMES.tabRail}`}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setInventoryView('badges')}
                className={`h-8 rounded-lg tracking-normal transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  inventoryView === 'badges'
                    ? `${CONTROL_THEMES.tabActive} hover:bg-obsidian-800 hover:text-ivory`
                    : CONTROL_THEMES.tabInactive
                }`}
              >
                <Shield size={13} className={inventoryView === 'badges' ? 'text-bronze-bright' : 'text-neutral-400'} />
                <span>Badges ({totalBadges})</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setInventoryView('packs')}
                className={`h-8 rounded-lg tracking-normal transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  inventoryView === 'packs'
                    ? `${CONTROL_THEMES.tabActive} hover:bg-obsidian-800 hover:text-ivory`
                    : CONTROL_THEMES.tabInactive
                } ${
                  ((activeTutorialStep === 'boughtPack' ||
                    (activeTutorialStep === 'forgedBadge' && !hasForgeCandidate && inkBalance >= PACK_CONFIGS.explorer.cost)) &&
                    inventoryView !== 'packs')
                    ? CONTROL_THEMES.tutorialHighlight
                    : ''
                }`}
              >
                <SealedPackIcon size={14} className={inventoryView === 'packs' ? 'text-blue-400' : 'text-neutral-400'} />
                <span>Packs ({totalPacks})</span>
              </Button>
            </div>

            {/* Dynamic Viewport Content */}
            {inventoryView === 'badges' ? (
              <div className="w-full flex flex-col gap-4 lg:flex-1 lg:min-h-0">
                <div className="w-full lg:flex-1 lg:min-h-0 lg:flex lg:flex-col">
                  <BadgesInventory
                    badges={badges}
                    isForgeActive={isForgeWorkbenchVisible}
                    isShowcaseActive={isShowcaseWorkbenchVisible}
                    isTradeActive={isTradeWorkbenchVisible}
                    selectedTradeBadgeId={selectedTradeOfferBadgeId}
                    isCompactMobile={isSplitWorkbenchMobile}
                    selectedForgeIds={selectedForgeIds}
                    onBadgeClick={handleBadgeClick}
                  />
                </div>
              </div>
            ) : (
              <div className="w-full lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:pr-1 custom-scrollbar">
                <PacksInventory onOpenInShrine={handleOpenPackInShrine} />
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Desktop Modal Overlay for Rewards */}
      {!isMobile && (
        <RewardsModal
          isOpen={isRewardsOpen}
          mode="modal"
          onClose={() => setIsRewardsOpen(false)}
          onNavigateActionRoute={handleNavigateActionRoute}
        />
      )}

      {/* Mobile-Only Bottom Navigation Dock */}
      <MobileBottomNav
        currentTab={mobileTab}
        onSelectTab={handleSelectMobileTab}
        packCount={totalPacks}
        incomingOffersCount={incomingOffersCount}
        unclaimedRewardsCount={totalUnclaimedRewards}
        tutorialHighlightTab={tutorialHighlightMobileTab}
      />
    </div>
  );
}