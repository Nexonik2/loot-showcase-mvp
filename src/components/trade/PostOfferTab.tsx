// src/components/trade/PostOfferTab.tsx

import React, { useMemo, useState } from 'react';
import {
  Minus,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
  Globe,
  AlertCircle,
} from 'lucide-react';
import BadgeCard from '@/components/BadgeCard';
import { Button } from '@/components/ui/button';
import {
  LOOT_PROJECTS,
  STANDARD_SHAPES,
  useShowcaseStore,
  type BadgeShape,
} from '@/store/useShowcaseStore';
import { useChainStore } from '@/store/useChainStore';
import { useTradeStore } from '@/store/useTradeStore';
import { decodeBadgeId, encodeBadgeId } from '@/lib/starknet/badgeCodec';
import { formatBadgeProjectName } from '@/lib/badgeVectors';
import {
  ANY_FILTER,
  MAX_WANT_RULES,
  ORDER_DURATION_PRESETS,
  WILDCARD_PROJECT,
  WILDCARD_SHAPE,
  formatWantRuleBadgePreview,
  isValidStarknetAddress,
  type WantRule,
} from '@/lib/starknet/badgeSwap';
import { CONTROL_THEMES, SURFACE_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

interface PostOfferTabProps {
  selectedOfferBadgeId: number | null;
  onSelectOfferBadgeId: (badgeId: number | null) => void;
  isFrozen: boolean;
  onPosted?: (orderId: number) => void;
}

export default function PostOfferTab({
  selectedOfferBadgeId,
  onSelectOfferBadgeId,
  isFrozen,
  onPosted,
}: PostOfferTabProps) {
  const badges = useShowcaseStore((s) => s.badges);
  const chainMode = useChainStore((s) => s.mode);
  const isSwapApproved = useTradeStore((s) => s.isSwapApproved);
  const postOrder = useTradeStore((s) => s.postOrder);
  const storeError = useTradeStore((s) => s.lastError);

  const [offerQty, setOfferQty] = useState(1);
  const [wantQty, setWantQty] = useState(1);
  const [wantRules, setWantRules] = useState<WantRule[]>([
    { tier: 5, project: ANY_FILTER, shape: ANY_FILTER },
  ]);
  const [visibility, setVisibility] = useState<'public' | 'otc'>('public');
  const [takerInput, setTakerInput] = useState('');
  const [durationSecs, setDurationSecs] = useState(ORDER_DURATION_PRESETS[1].seconds);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showInlinePicker, setShowInlinePicker] = useState(false);

  const ownedStacks = useMemo(() => {
    const map = new Map<
      number,
      { badgeId: number; tier: number; projectId: string; shape: BadgeShape; count: number }
    >();
    for (const b of Object.values(badges)) {
      const id = encodeBadgeId(b.tier, b.projectId, b.shape);
      const prev = map.get(id);
      if (prev) {
        prev.count += 1;
      } else {
        map.set(id, {
          badgeId: id,
          tier: b.tier,
          projectId: b.projectId,
          shape: b.shape,
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => a.tier - b.tier || a.projectId.localeCompare(b.projectId)
    );
  }, [badges]);

  const selectedStack =
    selectedOfferBadgeId !== null
      ? ownedStacks.find((st) => st.badgeId === selectedOfferBadgeId) ?? null
      : null;
  const maxOfferQty = selectedStack?.count ?? 1;
  const clampedOfferQty = Math.min(offerQty, Math.max(1, maxOfferQty));

  const updateRule = (idx: number, patch: Partial<WantRule>) => {
    setWantRules((prev) =>
      prev.map((rule, i) => {
        if (i !== idx) return rule;
        const next = { ...rule, ...patch };
        // Keep Wildcard project & shape synchronized
        if (patch.project === WILDCARD_PROJECT) {
          next.shape = WILDCARD_SHAPE;
        } else if (patch.project !== undefined && rule.shape === WILDCARD_SHAPE) {
          next.shape = ANY_FILTER;
        } else if (patch.shape === WILDCARD_SHAPE) {
          next.project = WILDCARD_PROJECT;
        } else if (patch.shape !== undefined && rule.project === WILDCARD_PROJECT) {
          next.project = ANY_FILTER;
        }
        return next;
      })
    );
  };

  const addRule = () => {
    if (wantRules.length >= MAX_WANT_RULES) return;
    setWantRules((prev) => [...prev, { tier: ANY_FILTER, project: ANY_FILTER, shape: ANY_FILTER }]);
  };

  const removeRule = (idx: number) => {
    if (wantRules.length <= 1) return;
    setWantRules((prev) => prev.filter((_, i) => i !== idx));
  };

  const isTakerValid = visibility === 'public' || isValidStarknetAddress(takerInput);
  const canPost =
    !isFrozen &&
    !isSubmitting &&
    selectedStack !== null &&
    clampedOfferQty >= 1 &&
    clampedOfferQty <= selectedStack.count &&
    wantQty >= 1 &&
    wantRules.length >= 1 &&
    isTakerValid;

  const handleSubmit = async () => {
    if (!selectedStack || !canPost) return;
    setIsSubmitting(true);
    const createdId = await postOrder({
      taker: visibility === 'otc' ? takerInput.trim() : '0x0',
      offerBadgeId: selectedStack.badgeId,
      offerQty: clampedOfferQty,
      wantQty,
      wantRules,
      durationSecs,
    });
    setIsSubmitting(false);
    if (createdId !== null) {
      setOfferQty(1);
      onPosted?.(createdId);
    }
  };

  const offeredDecoded = selectedStack ? decodeBadgeId(selectedStack.badgeId) : null;

  return (
    <div className="flex flex-col gap-3 w-full">
      {/* 1. Offered Badge & Quantity */}
      <div className={`p-3 flex flex-col gap-2.5 ${SURFACE_THEMES.well}`}>
        <div className="flex items-center justify-between gap-2">
          <span className={TYPOGRAPHY_THEMES.microLabel}>1. You Offer</span>
          <button
            type="button"
            onClick={() => setShowInlinePicker((v) => !v)}
            className={`h-6 px-2 rounded-md text-[10px] font-semibold cursor-pointer ${CONTROL_THEMES.chipIdle}`}
          >
            {showInlinePicker ? 'Hide Picker' : selectedStack ? 'Change Badge' : 'Pick Badge'}
          </button>
        </div>

        <div className="flex items-center gap-3">
          <div className="w-16 sm:w-20 shrink-0">
            {offeredDecoded && selectedStack ? (
              <BadgeCard
                tier={offeredDecoded.tier}
                projectId={offeredDecoded.projectId}
                shape={offeredDecoded.shape}
                count={selectedStack.count}
                isSelected
              />
            ) : (
              <button
                type="button"
                onClick={() => setShowInlinePicker(true)}
                className={`w-full aspect-square flex items-center justify-center text-[10px] text-neutral-400 text-center p-1.5 cursor-pointer ${SURFACE_THEMES.socketEmpty}`}
              >
                Tap a Badge
              </button>
            )}
          </div>

          <div className="flex-1 min-w-0 flex flex-col gap-2">
            <span className="text-xs font-semibold text-ivory truncate">
              {selectedStack
                ? `T${selectedStack.tier} ${formatBadgeProjectName(selectedStack.projectId, selectedStack.shape === 'wildcard')} (${selectedStack.shape})`
                : 'Select from inventory or picker'}
            </span>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-neutral-400">Qty:</span>
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={!selectedStack || clampedOfferQty <= 1}
                  onClick={() => setOfferQty((q) => Math.max(1, q - 1))}
                  className={`h-7 w-7 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${CONTROL_THEMES.chipIdle}`}
                >
                  <Minus size={12} />
                </button>
                <span className={`min-w-[32px] h-7 px-2 flex items-center justify-center text-xs text-ivory ${SURFACE_THEMES.pillRecessed} ${TYPOGRAPHY_THEMES.numericValue}`}>
                  {selectedStack ? clampedOfferQty : 0}
                </span>
                <button
                  type="button"
                  disabled={!selectedStack || clampedOfferQty >= maxOfferQty}
                  onClick={() => setOfferQty((q) => Math.min(maxOfferQty, q + 1))}
                  className={`h-7 w-7 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${CONTROL_THEMES.chipIdle}`}
                >
                  <Plus size={12} />
                </button>
              </div>
              {selectedStack && (
                <span className="text-[10px] text-neutral-500 font-mono">
                  / {selectedStack.count} owned
                </span>
              )}
            </div>
          </div>
        </div>

        {showInlinePicker && (
          <div className="pt-2 border-t border-bronze-bright/12 grid grid-cols-4 sm:grid-cols-5 gap-2 max-h-44 overflow-y-auto custom-scrollbar">
            {ownedStacks.length === 0 ? (
              <span className="col-span-full text-[11px] text-neutral-400 text-center py-3">
                No badges in inventory.
              </span>
            ) : (
              ownedStacks.map((st) => (
                <div key={st.badgeId} className="flex flex-col items-center gap-0.5 min-w-0">
                  <BadgeCard
                    tier={st.tier}
                    projectId={st.projectId}
                    shape={st.shape}
                    count={st.count}
                    isSelected={st.badgeId === selectedOfferBadgeId}
                    onClick={() => {
                      onSelectOfferBadgeId(st.badgeId);
                      setOfferQty(1);
                      setShowInlinePicker(false);
                    }}
                  />
                  <span className="text-[9px] text-neutral-400 truncate w-full text-center">
                    {formatBadgeProjectName(st.projectId, st.shape === 'wildcard')}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* 2. Want Criteria Builder */}
      <div className={`p-3 flex flex-col gap-2.5 ${SURFACE_THEMES.well}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={TYPOGRAPHY_THEMES.microLabel}>
            2. You Want (1–{MAX_WANT_RULES} rules, OR match)
          </span>

          <div className="flex items-center gap-1.5">
            <span className="text-[10px] text-neutral-400">Qty:</span>
            <button
              type="button"
              disabled={wantQty <= 1}
              onClick={() => setWantQty((q) => Math.max(1, q - 1))}
              className={`h-6 w-6 rounded flex items-center justify-center cursor-pointer disabled:opacity-40 ${CONTROL_THEMES.chipIdle}`}
            >
              <Minus size={11} />
            </button>
            <span className={`min-w-[26px] h-6 px-1.5 flex items-center justify-center text-[11px] text-ivory ${SURFACE_THEMES.pillRecessed} ${TYPOGRAPHY_THEMES.numericValue}`}>
              {wantQty}
            </span>
            <button
              type="button"
              disabled={wantQty >= 20}
              onClick={() => setWantQty((q) => Math.min(20, q + 1))}
              className={`h-6 w-6 rounded flex items-center justify-center cursor-pointer disabled:opacity-40 ${CONTROL_THEMES.chipIdle}`}
            >
              <Plus size={11} />
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {wantRules.map((rule, idx) => (
            <div
              key={idx}
              className="p-2 rounded-lg border border-bronze-bright/15 bg-obsidian-950/65 flex flex-col gap-1.5"
            >
              <div className="grid grid-cols-3 gap-1.5">
                <select
                  id={`trade-rule-${idx}-tier`}
                  name={`trade-rule-${idx}-tier`}
                  aria-label={`Rule ${idx + 1} tier`}
                  value={rule.tier}
                  onChange={(e) => updateRule(idx, { tier: Number(e.target.value) })}
                  className="h-7 px-1.5 rounded-md text-[11px] bg-obsidian-900 border border-bronze-bright/20 text-ivory cursor-pointer"
                >
                  <option value={ANY_FILTER}>Any Tier</option>
                  {[1, 2, 3, 4, 5].map((t) => (
                    <option key={t} value={t}>
                      T{t}
                    </option>
                  ))}
                </select>

                <select
                  id={`trade-rule-${idx}-project`}
                  name={`trade-rule-${idx}-project`}
                  aria-label={`Rule ${idx + 1} project`}
                  value={rule.project}
                  onChange={(e) => updateRule(idx, { project: Number(e.target.value) })}
                  className="h-7 px-1.5 rounded-md text-[11px] capitalize bg-obsidian-900 border border-bronze-bright/20 text-ivory cursor-pointer"
                >
                  <option value={ANY_FILTER}>Any Project</option>
                  <option value={WILDCARD_PROJECT}>Wildcard</option>
                  {LOOT_PROJECTS.map((proj, pIdx) => (
                    <option key={proj} value={pIdx}>
                      {proj}
                    </option>
                  ))}
                </select>

                <select
                  id={`trade-rule-${idx}-shape`}
                  name={`trade-rule-${idx}-shape`}
                  aria-label={`Rule ${idx + 1} shape`}
                  value={rule.shape}
                  onChange={(e) => updateRule(idx, { shape: Number(e.target.value) })}
                  className="h-7 px-1.5 rounded-md text-[11px] capitalize bg-obsidian-900 border border-bronze-bright/20 text-ivory cursor-pointer"
                >
                  <option value={ANY_FILTER}>Any Shape</option>
                  <option value={WILDCARD_SHAPE}>Wildcard</option>
                  {STANDARD_SHAPES.map((sh, sIdx) => (
                    <option key={sh} value={sIdx}>
                      {sh}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="text-sky-300 font-medium truncate">
                  {formatWantRuleBadgePreview(rule)}
                </span>
                {wantRules.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeRule(idx)}
                    className="text-red-400 hover:text-red-300 inline-flex items-center gap-0.5 cursor-pointer shrink-0"
                  >
                    <Trash2 size={11} />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {wantRules.length < MAX_WANT_RULES && (
          <button
            type="button"
            onClick={addRule}
            className={`h-7 w-fit px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${CONTROL_THEMES.chipIdle}`}
          >
            <Plus size={12} />
            <span>Add Alternative Rule</span>
          </button>
        )}
      </div>

      {/* 3. Visibility & Expiry */}
      <div className={`p-3 flex flex-col gap-2.5 ${SURFACE_THEMES.well}`}>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setVisibility('public')}
            className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              visibility === 'public' ? CONTROL_THEMES.chipActive : CONTROL_THEMES.chipIdle
            }`}
          >
            <Globe size={12} />
            <span>Public Swap Board</span>
          </button>
          <button
            type="button"
            onClick={() => setVisibility('otc')}
            className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              visibility === 'otc' ? CONTROL_THEMES.chipActive : CONTROL_THEMES.chipIdle
            }`}
          >
            <UserCheck size={12} />
            <span>Direct OTC</span>
          </button>
        </div>

        {visibility === 'otc' && (
          <div className="flex flex-col gap-1">
            <input
              id="trade-otc-taker"
              name="trade-otc-taker"
              type="text"
              value={takerInput}
              onChange={(e) => setTakerInput(e.target.value)}
              placeholder="Counterparty Starknet address (0x...)"
              className="h-8 px-2.5 rounded-lg text-[11px] font-mono bg-obsidian-950/90 border border-bronze-bright/25 text-ivory placeholder:text-neutral-500 focus:outline-none focus:border-sky-400/70"
            />
            {takerInput.trim().length > 0 && !isTakerValid && (
              <span className="text-[10px] text-red-400">
                Enter a valid non-zero Starknet address (0x...).
              </span>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-neutral-400">Expiry (capped Day 50):</span>
          <div className="flex items-center gap-1">
            {ORDER_DURATION_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setDurationSecs(preset.seconds)}
                className={`h-7 px-2 rounded-md text-[10px] font-mono font-bold cursor-pointer ${
                  durationSecs === preset.seconds
                    ? CONTROL_THEMES.chipActive
                    : CONTROL_THEMES.chipIdle
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {storeError && (
        <div className="flex items-start gap-2 rounded-lg border border-red-800/60 bg-red-950/40 p-2.5 text-[11px] text-red-200">
          <AlertCircle size={13} className="text-red-400 shrink-0 mt-0.5" />
          <span>{storeError}</span>
        </div>
      )}

      {chainMode === 'sepolia' && !isSwapApproved && (
        <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg border border-sky-700/35 bg-sky-950/20 text-[10px] text-sky-200">
          <ShieldCheck size={13} className="text-sky-400 shrink-0" />
          <span>
            First order bundles ERC-1155 approval for BadgeSwap automatically in one transaction. Badges stay in your wallet until filled.
          </span>
        </div>
      )}

      <Button
        type="button"
        variant="ghost"
        disabled={!canPost}
        onClick={() => void handleSubmit()}
        className={`w-full h-10 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 ${
          canPost
            ? `${CONTROL_THEMES.ctaGlossyEmerald} cursor-pointer active:scale-95`
            : CONTROL_THEMES.ctaDisabled
        }`}
      >
        <Send size={13} />
        <span>
          {isFrozen
            ? 'Trading Closed (Day 50)'
            : isSubmitting
              ? 'Posting Offer...'
              : visibility === 'otc'
                ? 'Post Direct OTC Offer'
                : 'Post to Swap Board'}
        </span>
      </Button>
    </div>
  );
}
