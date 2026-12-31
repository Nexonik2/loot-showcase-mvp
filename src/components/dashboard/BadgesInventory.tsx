// src/components/dashboard/BadgesInventory.tsx

import React, { useState, useMemo } from 'react';
import {
  Layers,
  Shapes,
  Clock,
  Award,
  ArrowDown,
  ArrowUp,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import BadgeCard from '@/components/BadgeCard';
import { ProjectCrestIcon } from '@/components/ui/ReliquaryIcons';
import { formatBadgeProjectName } from '@/lib/badgeVectors';
import { encodeBadgeId } from '@/lib/starknet/badgeCodec';
import {
  type Badge,
  type BadgeShape,
  LOOT_PROJECTS,
  STANDARD_SHAPES,
  useShowcaseStore,
  getActiveTutorialStep,
} from '@/store/useShowcaseStore';
import { SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

export type OrderMode = 'age' | 'tier' | 'project' | 'shape';
export type OrderDirection = 'desc' | 'asc';
export type GroupingMode = OrderMode;

interface BadgesInventoryProps {
  badges: Record<string, Badge>;
  selectedForgeIds: string[];
  unseenBadgeIds?: string[];
  isForgeActive?: boolean;
  isShowcaseActive?: boolean;
  isTradeActive?: boolean;
  selectedTradeBadgeId?: number | null;
  isCompactMobile?: boolean;
  onBadgeClick: (stack: Badge & { count: number; ids: string[] }) => void;
  onHoverStack?: (stackIds: string[]) => void;
}

const ALL_TIERS = [1, 2, 3, 4, 5] as const;
const FILTER_SHAPES: BadgeShape[] = [...STANDARD_SHAPES, 'wildcard'];

// Extracts numeric timestamp from badge IDs (e.g. badge-1700000000000-...)
const getBadgeTimestamp = (id: string): number => {
  const match = id.match(/\d{10,14}/);
  return match ? parseInt(match[0], 10) : 0;
};

export default function BadgesInventory({
  badges,
  selectedForgeIds,
  isForgeActive = false,
  isShowcaseActive = false,
  isTradeActive = false,
  selectedTradeBadgeId = null,
  isCompactMobile = false,
  onBadgeClick,
}: BadgesInventoryProps) {
  const [orderMode, setOrderMode] = useState<OrderMode>('age');
  const [orderDirection, setOrderDirection] = useState<OrderDirection>('desc');

  // Multi-select filter state (OR within category, AND across categories)
  const [isFilterOpen, setIsFilterOpen] = useState<boolean>(false);
  const [selectedTiers, setSelectedTiers] = useState<number[]>([]);
  const [selectedShapes, setSelectedShapes] = useState<BadgeShape[]>([]);
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);

  const stagedBadgeId = useShowcaseStore((state) => state.stagedBadgeId);
  const stagedSlotId = useShowcaseStore((state) => state.stagedSlotId);
  const tutorialDismissed = useShowcaseStore((state) => state.tutorialDismissed);
  const tutorialProgress = useShowcaseStore((state) => state.tutorialProgress);
  const activeTutorialStep = getActiveTutorialStep(tutorialDismissed, tutorialProgress);

  const activeFilterCount =
    selectedTiers.length + selectedShapes.length + selectedProjects.length;

  const toggleTier = (tier: number) => {
    setSelectedTiers((prev) =>
      prev.includes(tier) ? prev.filter((t) => t !== tier) : [...prev, tier]
    );
  };

  const toggleShape = (shape: BadgeShape) => {
    setSelectedShapes((prev) =>
      prev.includes(shape) ? prev.filter((s) => s !== shape) : [...prev, shape]
    );
  };

  const toggleProject = (project: string) => {
    setSelectedProjects((prev) =>
      prev.includes(project) ? prev.filter((p) => p !== project) : [...prev, project]
    );
  };

  const clearAllFilters = () => {
    setSelectedTiers([]);
    setSelectedShapes([]);
    setSelectedProjects([]);
  };

  // Derive active tier for Forge compatibility lock & tier-floating
  const activeForgeTier = useMemo(() => {
    if (!isForgeActive || selectedForgeIds.length === 0) return null;
    const firstBadge = badges[selectedForgeIds[0]];
    return firstBadge ? firstBadge.tier : null;
  }, [isForgeActive, selectedForgeIds, badges]);

  // Handle order selection: clicking a new button sets it to 'desc', clicking active toggles direction
  const handleOrderClick = (mode: OrderMode) => {
    if (orderMode === mode) {
      setOrderDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setOrderMode(mode);
      setOrderDirection('desc');
    }
  };

  const renderSortIndicator = (mode: OrderMode) => {
    if (orderMode !== mode) return null;
    return orderDirection === 'desc' ? (
      <ArrowDown size={12} className="text-emerald-400" />
    ) : (
      <ArrowUp size={12} className="text-emerald-400" />
    );
  };

  // Filter, stack identical badges (same project, shape, tier), and sort with deterministic tie-breakers
  const stackedInventory = useMemo(() => {
    const grouped = Object.values(badges).reduce((acc, badge) => {
      if (selectedTiers.length > 0 && !selectedTiers.includes(badge.tier)) return acc;
      if (selectedShapes.length > 0 && !selectedShapes.includes(badge.shape)) return acc;
      if (selectedProjects.length > 0 && !selectedProjects.includes(badge.projectId)) return acc;

      const stackKey = `${badge.projectId}-${badge.shape}-${badge.tier}`;

      if (!acc[stackKey]) {
        acc[stackKey] = { ...badge, count: 0, ids: [] };
      }
      acc[stackKey].count += 1;
      acc[stackKey].ids.push(badge.id);
      return acc;
    }, {} as Record<string, Badge & { count: number; ids: string[] }>);

    return Object.values(grouped).sort((a, b) => {
      // Float compatible tier badges to the top when forging
      if (isForgeActive) {
        if (activeForgeTier !== null) {
          const aMatchesTier = a.tier === activeForgeTier ? 0 : 1;
          const bMatchesTier = b.tier === activeForgeTier ? 0 : 1;
          if (aMatchesTier !== bMatchesTier) {
            return aMatchesTier - bMatchesTier;
          }
        }

        // Keep forgeable tiers (T2-T5) above unforgeable Tier 1 badges in Forge view
        const aIsTier1 = a.tier === 1 ? 1 : 0;
        const bIsTier1 = b.tier === 1 ? 1 : 0;
        if (aIsTier1 !== bIsTier1) {
          return aIsTier1 - bIsTier1;
        }
      }

      if (orderMode === 'age') {
        const timeA = Math.max(...a.ids.map(getBadgeTimestamp));
        const timeB = Math.max(...b.ids.map(getBadgeTimestamp));
        if (timeA !== timeB) {
          return orderDirection === 'desc' ? timeB - timeA : timeA - timeB;
        }
        if (a.tier !== b.tier) return a.tier - b.tier;
        return a.projectId.localeCompare(b.projectId);
      }

      if (orderMode === 'tier') {
        if (a.tier !== b.tier) {
          return orderDirection === 'desc' ? a.tier - b.tier : b.tier - a.tier;
        }
        const projectComp = a.projectId.localeCompare(b.projectId);
        if (projectComp !== 0) return projectComp;
        return (a.shape || '').localeCompare(b.shape || '');
      }

      if (orderMode === 'project') {
        const projectComp = a.projectId.localeCompare(b.projectId);
        if (projectComp !== 0) {
          return orderDirection === 'desc' ? projectComp : -projectComp;
        }
        if (a.tier !== b.tier) return a.tier - b.tier;
        return (a.shape || '').localeCompare(b.shape || '');
      }

      if (orderMode === 'shape') {
        const shapeComp = (a.shape || '').localeCompare(b.shape || '');
        if (shapeComp !== 0) {
          return orderDirection === 'desc' ? shapeComp : -shapeComp;
        }
        if (a.tier !== b.tier) return a.tier - b.tier;
        return a.projectId.localeCompare(b.projectId);
      }

      return 0;
    });
  }, [
    badges,
    selectedTiers,
    selectedShapes,
    selectedProjects,
    orderMode,
    orderDirection,
    isForgeActive,
    activeForgeTier,
  ]);

  const totalOwnedBadges = Object.keys(badges).length;

  const firstShowcaseTutorialKey = useMemo(() => {
    if (
      activeTutorialStep !== 'inscribedBadge' ||
      !isShowcaseActive ||
      stagedSlotId === null ||
      stagedBadgeId !== null
    ) {
      return null;
    }
    const candidate = stackedInventory.find(
      (item) => item.count > 0 && item.projectId !== 'wildcard' && item.shape !== 'wildcard'
    );
    return candidate ? `${candidate.projectId}-${candidate.shape}-${candidate.tier}` : null;
  }, [activeTutorialStep, isShowcaseActive, stagedSlotId, stagedBadgeId, stackedInventory]);

  return (
    <div className="flex flex-col gap-2 sm:gap-3 lg:flex-1 lg:min-h-0">
      {/* Single-Row Sorting & Filter Control Toolbar (Omits standalone "Order:" line on mobile) */}
      <div className="flex flex-col gap-2 px-0.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between sm:justify-center lg:justify-between gap-1.5 sm:gap-2 text-xs text-neutral-400">
          <div className="flex items-center gap-2">
            <span className={`hidden sm:inline shrink-0 ${TYPOGRAPHY_THEMES.microLabel}`}>
              Order:
            </span>

            <div className={`flex items-center ${CONTROL_THEMES.tabRail}`}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleOrderClick('age')}
                className={`h-7 sm:h-8 px-2 sm:px-2.5 text-[11px] sm:text-xs rounded-lg flex items-center gap-1 tracking-normal transition-all cursor-pointer ${
                  orderMode === 'age'
                    ? `${CONTROL_THEMES.tabActive} hover:bg-obsidian-800 hover:text-ivory`
                    : CONTROL_THEMES.tabInactive
                }`}
              >
                <Clock size={12} />
                <span>New</span>
                {renderSortIndicator('age')}
              </Button>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleOrderClick('tier')}
                className={`h-7 sm:h-8 px-2 sm:px-2.5 text-[11px] sm:text-xs rounded-lg flex items-center gap-1 tracking-normal transition-all cursor-pointer ${
                  orderMode === 'tier'
                    ? `${CONTROL_THEMES.tabActive} hover:bg-obsidian-800 hover:text-ivory`
                    : CONTROL_THEMES.tabInactive
                }`}
              >
                <Award size={12} />
                <span>Tier</span>
                {renderSortIndicator('tier')}
              </Button>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleOrderClick('project')}
                className={`h-7 sm:h-8 px-2 sm:px-2.5 text-[11px] sm:text-xs rounded-lg flex items-center gap-1 tracking-normal transition-all cursor-pointer ${
                  orderMode === 'project'
                    ? `${CONTROL_THEMES.tabActive} hover:bg-obsidian-800 hover:text-ivory`
                    : CONTROL_THEMES.tabInactive
                }`}
              >
                <Layers size={12} />
                <span>Project</span>
                {renderSortIndicator('project')}
              </Button>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleOrderClick('shape')}
                className={`h-7 sm:h-8 px-2 sm:px-2.5 text-[11px] sm:text-xs rounded-lg flex items-center gap-1 tracking-normal transition-all cursor-pointer ${
                  orderMode === 'shape'
                    ? `${CONTROL_THEMES.tabActive} hover:bg-obsidian-800 hover:text-ivory`
                    : CONTROL_THEMES.tabInactive
                }`}
              >
                <Shapes size={12} />
                <span>Shape</span>
                {renderSortIndicator('shape')}
              </Button>
            </div>
          </div>

          {/* Collapsible Filter Toggle Pill */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setIsFilterOpen((prev) => !prev)}
            className={`h-9 px-3 rounded-xl text-[11px] sm:text-xs font-semibold tracking-normal flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
              isFilterOpen || activeFilterCount > 0
                ? CONTROL_THEMES.chipActive
                : CONTROL_THEMES.chipIdle
            }`}
          >
            <SlidersHorizontal size={12} />
            <span>Filter</span>
            {activeFilterCount > 0 && (
              <span className={CONTROL_THEMES.alertPill}>
                {activeFilterCount}
              </span>
            )}
          </Button>
        </div>

        {/* Structured 3-Row Multi-Select Filter Drawer */}
        {isFilterOpen && (
          <div className={`w-full p-2.5 sm:p-3 flex flex-col gap-2 text-[11px] animate-in fade-in duration-150 ${SURFACE_THEMES.panelCompact}`}>
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-bronze-bright/12">
              <span className={TYPOGRAPHY_THEMES.microLabel}>
                {activeFilterCount > 0
                  ? `Active Filters (${activeFilterCount})`
                  : 'Filter Badges (Multi-Select)'}
              </span>

              <div className="flex items-center gap-1.5">
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-semibold tracking-normal transition-all active:scale-95 cursor-pointer ${CONTROL_THEMES.ctaSecondary}`}
                  >
                    <span>Reset</span>
                  </button>
                )}

                {/* Standardized Circular Crimson Close Button */}
                <button
                  type="button"
                  aria-label="Close Filter Drawer"
                  onClick={() => setIsFilterOpen(false)}
                  className={`${CONTROL_THEMES.dismissBtn} w-7 h-7 sm:w-7 sm:h-7 active:scale-95`}
                >
                  <X size={13} />
                </button>
              </div>
            </div>

            {/* Row 1: Tier */}
            <div className="flex items-start gap-2 min-w-0">
              <span className={`w-14 shrink-0 pt-1 ${TYPOGRAPHY_THEMES.microLabel}`}>
                Tier:
              </span>
              <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
                {ALL_TIERS.map((t) => {
                  const active = selectedTiers.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleTier(t)}
                      className={`h-7 px-2.5 rounded-lg border transition-colors cursor-pointer ${TYPOGRAPHY_THEMES.numericValue} ${
                        active
                          ? 'border-emerald-500/70 bg-emerald-950/60 text-emerald-300'
                          : CONTROL_THEMES.chipIdle
                      }`}
                    >
                      T{t}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Row 2: Shape */}
            <div className="flex items-start gap-2 min-w-0">
              <span className={`w-14 shrink-0 pt-1 ${TYPOGRAPHY_THEMES.microLabel}`}>
                Shape:
              </span>
              <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
                {FILTER_SHAPES.map((s) => {
                  const active = selectedShapes.includes(s);
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => toggleShape(s)}
                      className={`h-7 px-2.5 rounded-lg border capitalize font-medium tracking-normal transition-colors cursor-pointer ${
                        active
                          ? 'border-emerald-500/70 bg-emerald-950/60 text-emerald-300'
                          : CONTROL_THEMES.chipIdle
                      }`}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Row 3: Project */}
            <div className="flex items-start gap-2 min-w-0">
              <span className={`w-14 shrink-0 pt-1 ${TYPOGRAPHY_THEMES.microLabel}`}>
                Project:
              </span>
              <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5 max-h-28 overflow-y-auto custom-scrollbar pr-1">
                {LOOT_PROJECTS.map((proj) => {
                  const active = selectedProjects.includes(proj);
                  return (
                    <button
                      key={proj}
                      type="button"
                      onClick={() => toggleProject(proj)}
                      className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border capitalize font-medium tracking-normal whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? 'border-emerald-500/70 bg-emerald-950/60 text-emerald-300'
                          : CONTROL_THEMES.chipIdle
                      }`}
                    >
                      <ProjectCrestIcon projectId={proj} size={13} className="shrink-0" />
                      <span>{proj}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Badges Grid Card (pb-14 on mobile ensures bottom row scrolls clear of floating cog) */}
      <Card
        className={`${SURFACE_THEMES.panel} ring-0 flex-1 flex flex-col lg:min-h-0 ${
          isCompactMobile ? 'min-h-0 py-2.5 sm:py-4 lg:py-5' : 'min-h-[550px]'
        }`}
      >
        <CardContent className="p-2.5 sm:p-4 lg:p-5 flex-1 flex flex-col lg:min-h-0">
          {totalOwnedBadges === 0 ? (
            <div
              className={`flex-1 flex items-center justify-center ${SURFACE_THEMES.well} ${
                isCompactMobile ? 'min-h-[200px] lg:min-h-0' : 'min-h-[400px] lg:min-h-0'
              }`}
            >
              <p className="text-neutral-500 text-sm">Un-inscribed badges will appear here.</p>
            </div>
          ) : stackedInventory.length === 0 ? (
            <div
              className={`flex-1 flex flex-col items-center justify-center gap-2.5 p-4 ${SURFACE_THEMES.well} ${
                isCompactMobile ? 'min-h-[200px] lg:min-h-0' : 'min-h-[400px] lg:min-h-0'
              }`}
            >
              <p className="text-neutral-400 text-xs sm:text-sm text-center">
                No badges match your active filters.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={clearAllFilters}
                className={`h-8 px-3.5 text-xs rounded-lg cursor-pointer ${CONTROL_THEMES.ctaSecondary}`}
              >
                Reset Filters
              </Button>
            </div>
          ) : (
            <div
              className={`grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(110px,1fr))] content-start gap-2.5 sm:gap-3.5 overflow-y-auto pt-2.5 px-1.5 pb-14 lg:pb-2 pr-2.5 custom-scrollbar lg:flex-1 lg:min-h-0 ${
                isCompactMobile
                  ? 'max-h-[clamp(300px,46dvh,540px)] lg:max-h-none'
                  : 'max-h-[650px] lg:max-h-none'
              }`}
            >
              {stackedInventory.map((stackedBadge) => {
                const slottedCount = isForgeActive
                  ? stackedBadge.ids.filter((id) => selectedForgeIds.includes(id)).length
                  : 0;
                const remainingCount = stackedBadge.count - slottedCount;
                const isStaged =
                  isShowcaseActive && stagedBadgeId
                    ? stackedBadge.ids.includes(stagedBadgeId)
                    : false;
                const isTradeSelected =
                  isTradeActive && selectedTradeBadgeId !== null
                    ? encodeBadgeId(
                        stackedBadge.tier,
                        stackedBadge.projectId,
                        stackedBadge.shape
                      ) === selectedTradeBadgeId
                    : false;

                const isWildcard =
                  stackedBadge.projectId === 'wildcard' || stackedBadge.shape === 'wildcard';

                // Dim incompatible cards strictly for the active visible workbench
                const isForgeDisabled =
                  isForgeActive &&
                  (stackedBadge.tier === 1 ||
                    (activeForgeTier !== null && stackedBadge.tier !== activeForgeTier));
                const isShowcaseDisabled = isShowcaseActive && isWildcard;
                const isCardDisabled = isForgeDisabled || isShowcaseDisabled;
                const isItemSelected = slottedCount > 0 || isStaged || isTradeSelected;
                const isMutedItem = isCardDisabled || remainingCount === 0;
                const stackKey = `${stackedBadge.projectId}-${stackedBadge.shape}-${stackedBadge.tier}`;
                const isTutorialHighlighted = firstShowcaseTutorialKey === stackKey;

                return (
                  <div
                    key={stackKey}
                    className={`flex flex-col items-center gap-1 min-w-0 ${
                      isTutorialHighlighted
                        ? `rounded-xl p-1 -m-1 ${CONTROL_THEMES.tutorialHighlight}`
                        : ''
                    }`}
                  >
                    <BadgeCard
                      tier={stackedBadge.tier}
                      projectId={stackedBadge.projectId}
                      shape={stackedBadge.shape}
                      count={remainingCount}
                      isSelected={isItemSelected}
                      isSlottedOut={remainingCount === 0}
                      isDisabled={isCardDisabled}
                      onClick={() => {
                        if (remainingCount > 0 && !isCardDisabled) {
                          onBadgeClick(stackedBadge);
                        }
                      }}
                    />
                    <span
                      className={`w-full text-center text-[10px] sm:text-[11px] font-sans font-medium tracking-normal leading-tight truncate px-0.5 select-none pointer-events-none transition-colors ${
                        isMutedItem
                          ? 'text-neutral-600'
                          : isItemSelected
                            ? 'text-emerald-300'
                            : 'text-neutral-400'
                      }`}
                    >
                      {formatBadgeProjectName(stackedBadge.projectId, isWildcard)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}