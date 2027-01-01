// src/store/useChainStore.ts

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  BASE_FAUCET_INK,
  DEFAULT_TUTORIAL_PROGRESS,
  INSCRIBE_SETTINGS,
  PACK_CONFIGS,
  computeEffectiveFaucetHolderBps,
  computeNextSeasonWeekStreak,
  getForgeCost,
  useShowcaseStore,
  type Badge,
  type BadgeShape,
  type PackType,
  type ShowcaseState,
  type TutorialProgress,
} from './useShowcaseStore';
import { calculateShowcaseTotalYield } from '@/lib/inscriptionYield';
import { STARKNET_CONFIG, isContractConfigured, isPaymasterConfigured } from '@/lib/starknet/config';
import {
  VRF_FALLBACK_BLOCKS,
  computeForgePayloadHash,
  computePackPayloadHash,
  computeVrfInputHash,
  requestVrfProof,
  verifyEcvrfProof,
  type PendingForgeCommit,
  type PendingPackCommit,
  type VrfCommitKind,
} from '@/lib/starknet/vrf';
import {
  QA_TEST_WALLETS,
  connectInjectedEvmWallet,
  connectQaTestWallet,
  fetchEligibilityEntry,
  signAlignmentMessage,
  type EligibilityEntry,
} from '@/lib/starknet/evmSessionWallet';
import {
  OnchainExecutionError,
  buildBuyPacksCall,
  buildClaimCalendarDayCall,
  buildClaimDailyFaucetCall,
  buildCommitForgeCall,
  buildCommitOpenPacksCall,
  buildForgeBatchCall,
  buildInscribeSlotCall,
  buildMintShowcaseCall,
  buildRevealForgeCall,
  buildRevealForgeFallbackCall,
  buildRevealOpenPacksCall,
  buildRevealOpenPacksFallbackCall,
  buildSwapShowcaseSlotsCall,
  buildTestnetAdvanceDaysCall,
  deployStarknetSessionAccount,
  encodeForgeTrios,
  executeAlignEvmWallet,
  executeAlignStarknetWallet,
  fetchCurrentBlockNumber,
  fetchOnchainPlayerData,
  fetchSessionAccountStatus,
  parseForgeCommitFromReceipt,
  parseForgedBadgesFromReceipt,
  parseOpenedBadgesFromReceipt,
  parsePackCommitFromReceipt,
  type ContractCallSpec,
  type ExecutionModeOptions,
  type TxExecutionResult,
} from '@/lib/starknet/onchainAdapter';
import { StarknetTxQueue, type ReceiptParseContext } from '@/lib/starknet/txQueue';
import {
  STARKNET_QA_WALLETS,
  connectInjectedStarknetWallet,
  disconnectInjectedStarknetWallet,
  fetchStarknetEligibilityEntry,
  previewCombinedMultBps,
  signStarknetAlignmentMessage,
  type StarknetEligibilityEntry,
} from '@/lib/starknet/starknetWallet';

export type NetworkMode = 'sandbox' | 'sepolia';
export type TxStatus = 'idle' | 'signing' | 'submitting' | 'confirmed' | 'error';
export type TxKind = 'gameplay' | 'wallet' | null;
export type VrfStage = 'idle' | 'committing' | 'proving' | 'revealing';

const SANDBOX_BACKUP_KEY = 'loot-showcase-sandbox-backup';
const SESSION_KEY_STORAGE = 'loot-showcase-starknet-session-key';
const SEASON_MAX_DAYS = 50;
const CALENDAR_MAX_DAYS = 40;
const MAX_BATCH_CALLS = 20;

let optimisticSeq = 0;

// Cairo-exact optimistic state helpers (zero Sandbox tutorial bonus INK leakage)
export function computeOptimisticFaucetState(
  state: Pick<
    ShowcaseState,
    | 'inkBalance'
    | 'currentStreak'
    | 'isDailyFaucetClaimed'
    | 'claimMultiplierBonus'
    | 'holderMultBps'
    | 'slots'
  > & { lastClaimDay?: number; currentDay?: number; firstClaimDay?: number; totalCheckins?: number }
): Partial<ShowcaseState> {
  if (state.isDailyFaucetClaimed) return {};

  const curDay = state.currentDay ?? 1;
  const lastClaim = state.lastClaimDay ?? 0;
  const nextFirstClaimDay = (state.firstClaimDay ?? 0) > 0 ? (state.firstClaimDay ?? 0) : curDay;
  const nextCheckins = (state.totalCheckins ?? 0) + 1;
  const nextStreak = computeNextSeasonWeekStreak(state.currentStreak, lastClaim, curDay);
  const streakBonusPct = Math.min(60, nextStreak * 10);
  const effHolderBps = computeEffectiveFaucetHolderBps(
    state.holderMultBps || 10000,
    nextFirstClaimDay,
    nextCheckins
  );
  const calendarBoostPct = Math.round((state.claimMultiplierBonus || 0) * 100);
  const totalMultBps =
    BigInt(effHolderBps) + BigInt(streakBonusPct) * 100n + BigInt(calendarBoostPct) * 100n;
  const faucetBase = Number((BigInt(BASE_FAUCET_INK) * totalMultBps) / 10000n);
  const { claimableYield } = calculateShowcaseTotalYield(state.slots);

  return {
    inkBalance: state.inkBalance + faucetBase + claimableYield,
    lastClaimDay: curDay,
    firstClaimDay: nextFirstClaimDay,
    totalCheckins: nextCheckins,
    calendarProgress: Math.min(CALENDAR_MAX_DAYS, nextCheckins),
    currentStreak: nextStreak,
    isDailyFaucetClaimed: true,
  };
}

export function computeOptimisticCalendarState(
  state: Pick<
    ShowcaseState,
    | 'inkBalance'
    | 'currentDay'
    | 'claimedCalendarDays'
    | 'claimMultiplierBonus'
    | 'unopenedPacks'
    | 'traits'
    | 'badges'
  > & { totalCheckins?: number },
  days: ReadonlyArray<number>
): Partial<ShowcaseState> {
  const claimedSet = new Set(state.claimedCalendarDays);
  const unlockedCheckins = state.totalCheckins ?? 0;
  const updatedPacks = { ...state.unopenedPacks };
  const updatedTraits = { ...state.traits };
  const updatedBadges = { ...state.badges };
  let boostPct = Math.round((state.claimMultiplierBonus || 0) * 100);
  let inkBalance = state.inkBalance;
  let mutated = false;

  for (const day of days) {
    if (day < 1 || day > CALENDAR_MAX_DAYS || day > unlockedCheckins || claimedSet.has(day)) {
      continue;
    }
    mutated = true;
    claimedSet.add(day);

    if (day === 2 || day === 5 || day === 9 || day === 14 || day === 22) {
      boostPct += 5;
    } else if (day === 3 || day === 11) {
      updatedPacks.adventurer = (updatedPacks.adventurer || 0) + 1;
    } else if (day === 8 || day === 28) {
      updatedPacks.explorer = (updatedPacks.explorer || 0) + 2;
    } else if (day === 15) {
      updatedPacks.degen = (updatedPacks.degen || 0) + 1;
    } else if (day === 6 || day === 12 || day === 18) {
      const tier = day === 6 ? 4 : day === 12 ? 3 : 2;
      optimisticSeq += 1;
      const id = `opt-cal-d${day}-t${tier}-${optimisticSeq}`;
      updatedBadges[id] = { id, projectId: 'wildcard', shape: 'wildcard', tier };
    } else if (day === 40) {
      updatedTraits.shiny = true;
    } else {
      inkBalance += 150;
    }
  }

  if (!mutated) return {};

  return {
    inkBalance,
    claimedCalendarDays: Array.from(claimedSet),
    claimMultiplierBonus: boostPct / 100,
    unopenedPacks: updatedPacks,
    traits: updatedTraits,
    badges: updatedBadges,
  };
}

export function computeOptimisticBuyPacksState(
  state: Pick<ShowcaseState, 'inkBalance' | 'unopenedPacks'>,
  packType: PackType,
  count: number
): Partial<ShowcaseState> {
  if (count <= 0) return {};
  const totalCost = PACK_CONFIGS[packType].cost * count;
  if (state.inkBalance < totalCost) return {};

  return {
    inkBalance: state.inkBalance - totalCost,
    unopenedPacks: {
      ...state.unopenedPacks,
      [packType]: (state.unopenedPacks[packType] || 0) + count,
    },
  };
}

export function computeOptimisticInscribeState(
  state: Pick<ShowcaseState, 'inkBalance' | 'badges' | 'slots' | 'unseenBadgeIds'> & {
    currentDay?: number;
  },
  slotId: number,
  badge: Badge
): Partial<ShowcaseState> {
  if (badge.projectId === 'wildcard' || badge.shape === 'wildcard') return {};
  const cost = (state.currentDay ?? 1) > 50 ? 0 : INSCRIBE_SETTINGS.calculateCost(badge.tier);
  if (state.inkBalance < cost) return {};

  const updatedBadges = { ...state.badges };
  delete updatedBadges[badge.id];

  return {
    inkBalance: state.inkBalance - cost,
    badges: updatedBadges,
    slots: { ...state.slots, [slotId]: badge },
    unseenBadgeIds: state.unseenBadgeIds.filter((id) => id !== badge.id),
    stagedSlotId: null,
    stagedBadgeId: null,
  };
}

export function computeOptimisticForgeState(
  state: Pick<ShowcaseState, 'inkBalance' | 'badges'>,
  trios: ReadonlyArray<ReadonlyArray<Badge>>,
  mintedBadges: ReadonlyArray<Badge>
): Partial<ShowcaseState> {
  let totalCost = 0;
  const updatedBadges = { ...state.badges };

  for (const trio of trios) {
    if (trio.length !== 3) continue;
    totalCost += Math.round(getForgeCost(trio[0].tier));
    for (const burned of trio) {
      delete updatedBadges[burned.id];
    }
  }

  for (const minted of mintedBadges) {
    updatedBadges[minted.id] = minted;
  }

  return {
    inkBalance: Math.max(0, state.inkBalance - totalCost),
    badges: updatedBadges,
  };
}

export function computeOptimisticOpenPacksState(
  state: Pick<ShowcaseState, 'unopenedPacks' | 'badges'>,
  packType: PackType,
  countToDeduct: number,
  pulledBadges: ReadonlyArray<Badge>
): Partial<ShowcaseState> {
  const updatedBadges = { ...state.badges };
  for (const pulled of pulledBadges) {
    updatedBadges[pulled.id] = pulled;
  }

  const nextPacks =
    countToDeduct > 0
      ? {
          ...state.unopenedPacks,
          [packType]: Math.max(0, (state.unopenedPacks[packType] || 0) - countToDeduct),
        }
      : state.unopenedPacks;

  return {
    badges: updatedBadges,
    unopenedPacks: nextPacks,
  };
}

export function computeOptimisticAdvanceDaysState(
  state: Pick<ShowcaseState, 'currentDay'>,
  days: number
): Partial<ShowcaseState> {
  const nextDay = Math.min(SEASON_MAX_DAYS, state.currentDay + Math.max(0, days));
  if (nextDay === state.currentDay) return {};

  return {
    currentDay: nextDay,
    isDailyFaucetClaimed: false,
  };
}

const EMPTY_ONCHAIN_STATE: Parameters<
  ReturnType<typeof useShowcaseStore.getState>['hydrateFromChain']
>[0] = {
  inkBalance: 0,
  currentDay: 1,
  lastClaimDay: 0,
  firstClaimDay: 0,
  totalCheckins: 0,
  calendarProgress: 0,
  claimedCalendarDays: [],
  currentStreak: 0,
  isDailyFaucetClaimed: false,
  claimMultiplierBonus: 0,
  holderMultBps: 10000,
  unopenedPacks: { explorer: 0, adventurer: 0, degen: 0 },
  traits: {},
  slots: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: null },
  badges: {},
};

function mergeSepoliaTutorialFromPayload(
  prev: TutorialProgress,
  payload: {
    inkBalance: number;
    claimedCalendarDays: number[];
    isDailyFaucetClaimed: boolean;
    aligned: boolean;
    unopenedPacks: Record<PackType, number>;
    slots: Record<number, Badge | null>;
    badges: Record<string, Badge>;
  }
): TutorialProgress {
  const totalPacks = Object.values(payload.unopenedPacks).reduce((sum, count) => sum + count, 0);
  const badgeCount = Object.keys(payload.badges).length;
  const hasInscribedSlot = Object.values(payload.slots).some((slot) => slot !== null);

  return {
    claimedInk:
      prev.claimedInk ||
      payload.isDailyFaucetClaimed ||
      payload.inkBalance > 0 ||
      payload.aligned ||
      payload.claimedCalendarDays.length > 0,
    boughtPack: prev.boughtPack || totalPacks > 0 || badgeCount > 0 || hasInscribedSlot,
    openedPack: prev.openedPack || badgeCount > 0 || hasInscribedSlot,
    forgedBadge: prev.forgedBadge,
    inscribedBadge: prev.inscribedBadge || hasInscribedSlot,
  };
}

function getStoredSessionKey(): string | null {
  if (typeof sessionStorage === 'undefined') return null;
  return sessionStorage.getItem(SESSION_KEY_STORAGE);
}

function setStoredSessionKey(key: string | null) {
  if (typeof sessionStorage === 'undefined') return;
  if (key) {
    sessionStorage.setItem(SESSION_KEY_STORAGE, key);
  } else {
    sessionStorage.removeItem(SESSION_KEY_STORAGE);
  }
}

function snapshotSandboxBeforeSepolia() {
  if (typeof localStorage === 'undefined') return;
  const s = useShowcaseStore.getState();
  const snapshot = {
    inkBalance: s.inkBalance,
    currentDay: s.currentDay,
    lastClaimDay: s.lastClaimDay,
    firstClaimDay: s.firstClaimDay,
    totalCheckins: s.totalCheckins,
    calendarProgress: s.calendarProgress,
    claimedCalendarDays: s.claimedCalendarDays,
    currentStreak: s.currentStreak,
    isDailyFaucetClaimed: s.isDailyFaucetClaimed,
    claimMultiplierBonus: s.claimMultiplierBonus,
    holderMultBps: s.holderMultBps,
    unopenedPacks: s.unopenedPacks,
    traits: s.traits,
    slots: s.slots,
    badges: s.badges,
  };
  localStorage.setItem(SANDBOX_BACKUP_KEY, JSON.stringify(snapshot));
}

function restoreSandboxAfterSepolia() {
  if (typeof localStorage === 'undefined') return;
  const raw = localStorage.getItem(SANDBOX_BACKUP_KEY);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as Parameters<
      ReturnType<typeof useShowcaseStore.getState>['hydrateFromChain']
    >[0];
    useShowcaseStore.getState().hydrateFromChain(parsed);
  } catch {
    // ignore corrupt backup
  }
}

export function isSponsoredPaymasterActive(paymasterEnabled: boolean): boolean {
  return isPaymasterConfigured() && paymasterEnabled;
}

function formatConfirmedMessage(
  baseMessage: string,
  res: Pick<TxExecutionResult, 'fallbackReason'>
): string {
  return res.fallbackReason
    ? `${baseMessage} (AVNU fallback -> Self-Funded STRK)`
    : baseMessage;
}

export interface ChainState {
  mode: NetworkMode;
  evmAddress: string | null;
  starknetAddress: string | null;
  walletKind: 'injected' | 'qa' | null;
  qaWalletIndex: number;
  isSessionDeployed: boolean;
  strkBalanceWei: string;
  isAligned: boolean;
  isEvmAligned: boolean;
  isStarknetAligned: boolean;
  isShowcaseMinted: boolean;
  isPostSeason: boolean;
  postSeasonWallets: Record<string, boolean>;
  linkedStarknetWallet: string | null;
  linkedStarknetWalletKind: 'injected' | 'qa' | null;
  linkedStarknetWalletName: string | null;
  qaStarknetWalletIndex: number;
  holderMultBps: number;
  paymasterEnabled: boolean;
  isWalletModalOpen: boolean;
  txStatus: TxStatus;
  txKind: TxKind;
  txMessage: string | null;
  vrfStage: VrfStage;
  pendingPackCommit: PendingPackCommit | null;
  pendingForgeCommit: PendingForgeCommit | null;
  pendingTxCount: number;
  isSyncing: boolean;
  isPackStageActive: boolean;
  lastTxHash: string | null;
  lastError: string | null;
  sepoliaTutorialDismissed: boolean;
  sepoliaTutorialProgress: TutorialProgress;

  setMode: (mode: NetworkMode) => Promise<void>;
  setPaymasterEnabled: (enabled: boolean) => void;
  setWalletModalOpen: (open: boolean) => void;
  setPackStageActive: (active: boolean) => void;
  connectEvm: () => Promise<boolean>;
  connectQaWallet: (index: number) => Promise<boolean>;
  disconnectWallet: () => void;
  connectLinkedStarknetWallet: () => Promise<boolean>;
  connectQaStarknetWallet: (index: number) => void;
  disconnectLinkedStarknetWallet: () => void;
  refreshAccountAndState: (opts?: {
    silent?: boolean;
    skipAccountStatus?: boolean;
    preserveSelection?: boolean;
  }) => Promise<void>;
  deploySessionAccount: () => Promise<boolean>;
  alignEvmWallet: (customEntry?: EligibilityEntry) => Promise<boolean>;
  alignStarknetWallet: (customEntry?: StarknetEligibilityEntry) => Promise<boolean>;
  clearTxStatus: () => void;
  clearError: () => void;
  dismissSepoliaTutorial: () => void;
  resetSepoliaTutorial: () => void;

  // Onchain gameplay actions
  onchainClaimDailyFaucet: () => Promise<boolean>;
  onchainClaimCalendarDay: (day: number) => Promise<boolean>;
  onchainClaimCalendarDays: (days: number[]) => Promise<boolean>;
  onchainBuyPacks: (packType: PackType, count: number) => Promise<boolean>;
  onchainOpenPacksBatch: (
    packType: PackType,
    count: number,
    affiliation?: { shape?: BadgeShape; projectId?: string }
  ) => Promise<Badge[]>;
  onchainQuickBuyAndOpen: (
    packType: PackType,
    count: number,
    affiliation?: { shape?: BadgeShape; projectId?: string }
  ) => Promise<Badge[]>;
  onchainForgeBatch: (
    trios: ReadonlyArray<ReadonlyArray<Badge>>,
    opts?: { deterministicOutputs?: Badge[] }
  ) => Promise<Badge[]>;
  onchainInscribeSlot: (slotId: number, badge: Badge) => Promise<boolean>;
  onchainSwapShowcaseSlots: (slotA: number, slotB: number) => Promise<boolean>;
  onchainMintShowcase: () => Promise<boolean>;
  onchainTestnetAdvanceDays: (days: number) => Promise<boolean>;
  recoverPendingCommit: (kind: VrfCommitKind) => Promise<Badge[] | null>;
  executeQueuedCalls: <T = TxExecutionResult>(action: {
    id: string;
    label: string;
    calls: ContractCallSpec[];
    coalesce?: boolean;
    parseReceipt?: (ctx: ReceiptParseContext) => Promise<T> | T;
    onSettled?: (result: T, meta: TxExecutionResult) => void;
  }) => Promise<T>;
}

let txQueueInstance: StarknetTxQueue | null = null;

function getTxQueue(): StarknetTxQueue {
  if (!txQueueInstance) {
    txQueueInstance = new StarknetTxQueue({
      debounceMs: 220,
      maxCallsPerBatch: MAX_BATCH_CALLS,
      getExecContext: () => {
        const s = useChainStore.getState();
        const sessionKey = getStoredSessionKey();
        if (!s.starknetAddress || !sessionKey) return null;
        return {
          starknetAddress: s.starknetAddress,
          sessionPrivateKey: sessionKey,
          execOpts: {
            usePaymaster: isSponsoredPaymasterActive(s.paymasterEnabled),
            isSessionDeployed: s.isSessionDeployed,
          },
        };
      },
      onStateChange: ({ pendingCount, inFlightLabel }) => {
        useChainStore.setState((state) => {
          if (pendingCount > 0) {
            return {
              pendingTxCount: pendingCount,
              isSyncing: true,
              ...(state.txKind === 'wallet' && (state.txStatus === 'signing' || state.txStatus === 'submitting')
                ? {}
                : {
                    txStatus: 'submitting' as const,
                    txKind: 'gameplay' as const,
                    txMessage:
                      pendingCount > 1
                        ? `Syncing ${pendingCount} actions on Starknet...`
                        : inFlightLabel || 'Syncing with Starknet...',
                  }),
            };
          }
          return {
            pendingTxCount: 0,
            isSyncing: false,
          };
        });
      },
      onBatchConfirmed: (meta, labels) => {
        const summary =
          labels.length === 1
            ? labels[0]
            : `Synced ${labels.length} actions`;
        useChainStore.setState((state) => ({
          isSessionDeployed:
            meta.deployedInTx || !state.isSessionDeployed ? true : state.isSessionDeployed,
          txStatus: 'confirmed',
          txKind: 'gameplay',
          txMessage: formatConfirmedMessage(summary, meta),
          lastTxHash: meta.txHash || state.lastTxHash,
          lastError: null,
        }));
      },
      onBatchError: (err) => {
        const msg = err instanceof Error ? err.message : 'Transaction failed';
        useChainStore.setState((state) => ({
          isSessionDeployed:
            err instanceof OnchainExecutionError && err.deployedInTx
              ? true
              : state.isSessionDeployed,
          pendingTxCount: 0,
          isSyncing: false,
          txStatus: 'error',
          txKind: 'gameplay',
          txMessage: null,
          lastError: msg,
        }));
        void useChainStore.getState().refreshAccountAndState({
          silent: true,
          preserveSelection: false,
        });
      },
      onDrain: (gen) => {
        const queue = getTxQueue();
        if (gen !== queue.getGeneration() || queue.getPendingCount() > 0) return;
        const s = useChainStore.getState();
        const sponsored = isSponsoredPaymasterActive(s.paymasterEnabled);
        void s.refreshAccountAndState({
          silent: true,
          skipAccountStatus: s.isSessionDeployed && sponsored,
          preserveSelection: true,
        });
      },
    });
  }
  return txQueueInstance;
}

function validateGameplayGuard(): boolean {
  const { starknetAddress, isSessionDeployed, paymasterEnabled } = useChainStore.getState();
  const sponsored = isSponsoredPaymasterActive(paymasterEnabled);
  const sessionKey = getStoredSessionKey();
  if (!starknetAddress || !sessionKey) {
    useChainStore.setState({
      txStatus: 'error',
      txKind: 'gameplay',
      txMessage: null,
      lastError: 'Connect your wallet in the Wallet panel first.',
    });
    return false;
  }
  if (!sponsored && !isSessionDeployed) {
    useChainStore.setState({
      txStatus: 'error',
      txKind: 'gameplay',
      txMessage: null,
      lastError: 'Deploy your Starknet session account in the Wallet panel first.',
    });
    return false;
  }
  return true;
}

export const useChainStore = create<ChainState>()(
  persist(
    (set, get) => ({
      mode: 'sandbox',
      evmAddress: null,
      starknetAddress: null,
      walletKind: null,
      qaWalletIndex: 0,
      isSessionDeployed: false,
      strkBalanceWei: '0',
      isAligned: false,
      isEvmAligned: false,
      isStarknetAligned: false,
      isShowcaseMinted: false,
      isPostSeason: false,
      postSeasonWallets: {},
      linkedStarknetWallet: null,
      linkedStarknetWalletKind: null,
      linkedStarknetWalletName: null,
      qaStarknetWalletIndex: 0,
      holderMultBps: 10000,
      paymasterEnabled: true,
      isWalletModalOpen: false,
      txStatus: 'idle',
      txKind: null,
      txMessage: null,
      vrfStage: 'idle',
      pendingPackCommit: null,
      pendingForgeCommit: null,
      pendingTxCount: 0,
      isSyncing: false,
      isPackStageActive: false,
      lastTxHash: null,
      lastError: null,
      sepoliaTutorialDismissed: false,
      sepoliaTutorialProgress: { ...DEFAULT_TUTORIAL_PROGRESS },

      setPaymasterEnabled: (enabled) => set({ paymasterEnabled: enabled }),

      setWalletModalOpen: (open) => set({ isWalletModalOpen: open }),

      setPackStageActive: (active) => set({ isPackStageActive: active }),

      clearTxStatus: () => set({ txStatus: 'idle', txKind: null, txMessage: null, lastError: null }),

      clearError: () =>
        set((state) => ({
          lastError: null,
          ...(state.txStatus === 'error'
            ? { txStatus: 'idle' as const, txKind: null, txMessage: null }
            : {}),
        })),

      dismissSepoliaTutorial: () => set({ sepoliaTutorialDismissed: true }),

      resetSepoliaTutorial: () =>
        set({
          sepoliaTutorialDismissed: false,
          sepoliaTutorialProgress: { ...DEFAULT_TUTORIAL_PROGRESS },
        }),

      setMode: async (nextMode) => {
        const current = get().mode;
        if (current === nextMode) return;

        if (nextMode === 'sepolia') {
          snapshotSandboxBeforeSepolia();
          useShowcaseStore.getState().hydrateFromChain(EMPTY_ONCHAIN_STATE);
          set({ mode: 'sepolia', txStatus: 'idle', txKind: null, txMessage: null, lastError: null });
          if (get().starknetAddress && !getStoredSessionKey() && get().walletKind === 'qa') {
            await get().connectQaWallet(get().qaWalletIndex);
            return;
          }
          await get().refreshAccountAndState();
        } else {
          txQueueInstance?.reset();
          restoreSandboxAfterSepolia();
          set({
            mode: 'sandbox',
            txStatus: 'idle',
            txKind: null,
            txMessage: null,
            vrfStage: 'idle',
            pendingPackCommit: null,
            pendingForgeCommit: null,
            pendingTxCount: 0,
            isSyncing: false,
            lastError: null,
          });
        }
      },

      connectEvm: async () => {
        set({
          txStatus: 'signing',
          txKind: 'wallet',
          txMessage: 'Requesting EVM signature...',
          lastError: null,
        });
        try {
          const { evmAddress, session } = await connectInjectedEvmWallet();
          setStoredSessionKey(session.privateKey);
          const sameAddress = get().starknetAddress === session.address;
          set({
            evmAddress,
            starknetAddress: session.address,
            walletKind: 'injected',
            isSessionDeployed: sameAddress ? get().isSessionDeployed : false,
            txStatus: 'idle',
            txMessage: null,
          });
          await get().refreshAccountAndState();
          return true;
        } catch (err) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: err instanceof Error ? err.message : 'Failed to connect EVM wallet',
          });
          return false;
        }
      },

      connectQaWallet: async (index) => {
        set({ lastError: null });
        const { qaWallet, evmAddress, session } = connectQaTestWallet(index);
        setStoredSessionKey(session.privateKey);
        const sameAddress = get().starknetAddress === session.address;
        set({
          evmAddress,
          starknetAddress: session.address,
          walletKind: 'qa',
          qaWalletIndex: qaWallet.index,
          isSessionDeployed: sameAddress ? get().isSessionDeployed : false,
          txStatus: 'idle',
          txMessage: null,
        });
        await get().refreshAccountAndState();
        return true;
      },

      disconnectWallet: () => {
        txQueueInstance?.reset();
        setStoredSessionKey(null);
        disconnectInjectedStarknetWallet();
        if (get().mode === 'sepolia') {
          useShowcaseStore.getState().hydrateFromChain(EMPTY_ONCHAIN_STATE);
        }
        set({
          evmAddress: null,
          starknetAddress: null,
          walletKind: null,
          isSessionDeployed: false,
          strkBalanceWei: '0',
          isAligned: false,
          isEvmAligned: false,
          isStarknetAligned: false,
          isShowcaseMinted: false,
          linkedStarknetWallet: null,
          linkedStarknetWalletKind: null,
          linkedStarknetWalletName: null,
          holderMultBps: 10000,
          txStatus: 'idle',
          txKind: null,
          txMessage: null,
          vrfStage: 'idle',
          pendingPackCommit: null,
          pendingForgeCommit: null,
          pendingTxCount: 0,
          isSyncing: false,
          lastError: null,
        });
      },

      connectLinkedStarknetWallet: async () => {
        set({ txStatus: 'signing', txMessage: 'Connecting Starknet wallet...', lastError: null });
        try {
          const { starknetAddress, walletName } = await connectInjectedStarknetWallet();
          set({
            linkedStarknetWallet: starknetAddress,
            linkedStarknetWalletKind: 'injected',
            linkedStarknetWalletName: walletName,
            txStatus: 'idle',
            txMessage: null,
          });
          return true;
        } catch (err) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: err instanceof Error ? err.message : 'Failed to connect Starknet wallet',
          });
          return false;
        }
      },

      connectQaStarknetWallet: (index) => {
        const qa = STARKNET_QA_WALLETS[index] ?? STARKNET_QA_WALLETS[0];
        set((state) => ({
          linkedStarknetWallet: qa.starknetAddress,
          linkedStarknetWalletKind: 'qa',
          linkedStarknetWalletName: qa.label,
          qaStarknetWalletIndex: qa.index,
          lastError: null,
          ...(state.txStatus === 'error' ? { txStatus: 'idle' as const, txMessage: null } : {}),
        }));
      },

      disconnectLinkedStarknetWallet: () => {
        disconnectInjectedStarknetWallet();
        set((state) => ({
          linkedStarknetWallet: null,
          linkedStarknetWalletKind: null,
          linkedStarknetWalletName: null,
          lastError: null,
          ...(state.txStatus === 'error' ? { txStatus: 'idle' as const, txMessage: null } : {}),
        }));
      },

      refreshAccountAndState: async (opts) => {
        const { walletKind, qaWalletIndex } = get();
        let { starknetAddress } = get();
        if (!starknetAddress) return;

        // Automatically rehydrate deterministic QA session key after page reload
        if (!getStoredSessionKey() && walletKind === 'qa') {
          const reconnected = connectQaTestWallet(qaWalletIndex);
          setStoredSessionKey(reconnected.session.privateKey);
          starknetAddress = reconnected.session.address;
        }

        try {
          if (!opts?.skipAccountStatus) {
            const acct = await fetchSessionAccountStatus(starknetAddress);
            set((state) => ({
              isSessionDeployed: acct.isDeployed
                ? true
                : acct.deployCheckOk
                  ? false
                  : state.starknetAddress === starknetAddress
                    ? state.isSessionDeployed
                    : false,
              strkBalanceWei: acct.strkBalanceWei.toString(),
            }));
          }

          if (get().mode === 'sepolia' && isContractConfigured()) {
            const payload = await fetchOnchainPlayerData(starknetAddress);
            const globalPostSeason =
              STARKNET_CONFIG.seasonStartTimestamp > 0 &&
              Math.floor(Date.now() / 1000) >= STARKNET_CONFIG.seasonStartTimestamp + 50 * 86400;
            const addrKey = starknetAddress.toLowerCase();
            set((state) => {
              const postSeasonActive =
                globalPostSeason ||
                payload.showcaseMinted ||
                Boolean(state.postSeasonWallets[addrKey]);
              return {
                isAligned: payload.aligned,
                isEvmAligned: payload.evmAligned,
                isStarknetAligned: payload.starknetAligned,
                isShowcaseMinted: payload.showcaseMinted,
                isPostSeason: postSeasonActive,
                holderMultBps: payload.holderMultBps,
                pendingPackCommit: payload.pendingPackCommit,
                pendingForgeCommit: payload.pendingForgeCommit,
                sepoliaTutorialProgress: mergeSepoliaTutorialFromPayload(
                  { ...DEFAULT_TUTORIAL_PROGRESS, ...state.sepoliaTutorialProgress },
                  payload
                ),
              };
            });
            useShowcaseStore.getState().hydrateFromChain(payload, {
              preserveSelection: opts?.preserveSelection,
              preserveStableBadges: opts?.preserveSelection,
            });
          }
        } catch (err) {
          if (!opts?.silent) {
            set({
              lastError: err instanceof Error ? err.message : 'Failed to sync Starknet Sepolia state',
            });
          }
        }
      },

      deploySessionAccount: async () => {
        const { starknetAddress, strkBalanceWei, paymasterEnabled } = get();
        const sponsored = isSponsoredPaymasterActive(paymasterEnabled);
        const sessionKey = getStoredSessionKey();
        if (!starknetAddress || !sessionKey) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: 'Connect an EVM wallet or QA Test Wallet first.',
          });
          return false;
        }
        if (!sponsored && BigInt(strkBalanceWei || '0') === 0n) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: 'Fund your Starknet session address with Sepolia STRK before deploying.',
          });
          return false;
        }

        set({
          txStatus: 'submitting',
          txKind: 'wallet',
          txMessage: sponsored ? 'Deploying session account (AVNU Gasless)...' : 'Deploying session account...',
          lastError: null,
        });
        try {
          const res = await deployStarknetSessionAccount(sessionKey, starknetAddress, {
            usePaymaster: sponsored,
          });
          set({
            isSessionDeployed: true,
            txStatus: 'confirmed',
            txMessage: formatConfirmedMessage('Session account deployed', res),
            lastTxHash: res.txHash || null,
          });
          await get().refreshAccountAndState();
          return true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Account deployment failed';
          set((state) => ({
            isSessionDeployed:
              err instanceof OnchainExecutionError && err.deployedInTx
                ? true
                : state.isSessionDeployed,
            txStatus: 'error',
            txMessage: null,
            lastError: msg,
          }));
          return false;
        }
      },

      alignEvmWallet: async (customEntry) => {
        const {
          evmAddress,
          starknetAddress,
          walletKind,
          qaWalletIndex,
          isSessionDeployed,
          paymasterEnabled,
        } = get();
        const sponsored = isSponsoredPaymasterActive(paymasterEnabled);
        const sessionKey = getStoredSessionKey();
        if (!evmAddress || !starknetAddress || !sessionKey) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: 'Connect an EVM wallet first.',
          });
          return false;
        }
        if (!sponsored && !isSessionDeployed) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: 'Deploy your Starknet session account before aligning.',
          });
          return false;
        }
        let eligibility: EligibilityEntry | null;
        try {
          eligibility = customEntry ?? (await fetchEligibilityEntry(evmAddress));
        } catch (err) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: err instanceof Error ? err.message : 'Failed to fetch EVM allowlist eligibility',
          });
          return false;
        }
        if (!eligibility) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: 'This EVM address is not in the active testnet Merkle allowlist.',
          });
          return false;
        }

        if (txQueueInstance && !txQueueInstance.isIdle()) {
          await txQueueInstance.waitForIdle();
        }
        set({
          txStatus: 'signing',
          txKind: 'wallet',
          txMessage: 'Signing EVM alignment proof...',
          lastError: null,
        });
        try {
          const qaPriv =
            walletKind === 'qa' ? QA_TEST_WALLETS[qaWalletIndex]?.privKeyHex : undefined;
          const signature = await signAlignmentMessage(evmAddress, starknetAddress, qaPriv);
          set({ txStatus: 'submitting', txMessage: 'Verifying secp256k1 & Merkle on Starknet...' });
          const execOpts: ExecutionModeOptions = { usePaymaster: sponsored, isSessionDeployed };
          const res = await executeAlignEvmWallet({
            starknetAddress,
            sessionPrivateKey: sessionKey,
            evmAddress,
            signature,
            eligibility,
            execOpts,
          });
          set((state) => ({
            isSessionDeployed:
              res.deployedInTx || !state.isSessionDeployed ? true : state.isSessionDeployed,
            isAligned: true,
            isEvmAligned: true,
            holderMultBps: previewCombinedMultBps(state.holderMultBps, eligibility.multBps),
            txStatus: 'confirmed',
            txMessage: formatConfirmedMessage('EVM wallet aligned onchain', res),
            lastTxHash: res.txHash || null,
          }));
          await get().refreshAccountAndState();
          return true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Wallet alignment failed';
          set((state) => ({
            isSessionDeployed:
              err instanceof OnchainExecutionError && err.deployedInTx
                ? true
                : state.isSessionDeployed,
            txStatus: 'error',
            txMessage: null,
            lastError: msg,
          }));
          return false;
        }
      },

      alignStarknetWallet: async (customEntry) => {
        const {
          starknetAddress,
          linkedStarknetWallet,
          linkedStarknetWalletKind,
          qaStarknetWalletIndex,
          isSessionDeployed,
          paymasterEnabled,
        } = get();
        const sponsored = isSponsoredPaymasterActive(paymasterEnabled);
        const sessionKey = getStoredSessionKey();
        if (!starknetAddress || !sessionKey) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: 'Connect your primary session wallet first.',
          });
          return false;
        }
        if (!sponsored && !isSessionDeployed) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: 'Deploy your Starknet session account before aligning.',
          });
          return false;
        }
        if (!linkedStarknetWallet) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: 'Connect or select a Starknet wallet to align.',
          });
          return false;
        }
        let eligibility: StarknetEligibilityEntry | null;
        try {
          eligibility = customEntry ?? (await fetchStarknetEligibilityEntry(linkedStarknetWallet));
        } catch (err) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: err instanceof Error ? err.message : 'Failed to fetch Starknet allowlist eligibility',
          });
          return false;
        }
        if (!eligibility) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: 'This Starknet address is not in the active Merkle allowlist.',
          });
          return false;
        }

        if (txQueueInstance && !txQueueInstance.isIdle()) {
          await txQueueInstance.waitForIdle();
        }
        set({
          txStatus: 'signing',
          txKind: 'wallet',
          txMessage: 'Signing SNIP-12 Starknet alignment proof...',
          lastError: null,
        });
        try {
          const qaPriv =
            linkedStarknetWalletKind === 'qa'
              ? STARKNET_QA_WALLETS[qaStarknetWalletIndex]?.privateKey
              : undefined;
          const signature = await signStarknetAlignmentMessage({
            linkedStarknetWallet,
            playerAddress: starknetAddress,
            qaPrivateKey: qaPriv,
          });
          set({
            txStatus: 'submitting',
            txMessage: 'Verifying ISRC6 signature & Merkle proof on Starknet...',
          });
          const execOpts: ExecutionModeOptions = { usePaymaster: sponsored, isSessionDeployed };
          const res = await executeAlignStarknetWallet({
            starknetAddress,
            sessionPrivateKey: sessionKey,
            linkedStarknetWallet,
            signature,
            eligibility,
            execOpts,
          });
          set((state) => ({
            isSessionDeployed:
              res.deployedInTx || !state.isSessionDeployed ? true : state.isSessionDeployed,
            isAligned: true,
            isStarknetAligned: true,
            holderMultBps: previewCombinedMultBps(state.holderMultBps, eligibility.multBps),
            txStatus: 'confirmed',
            txMessage: formatConfirmedMessage('Starknet wallet aligned onchain', res),
            lastTxHash: res.txHash || null,
          }));
          await get().refreshAccountAndState();
          return true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Starknet alignment failed';
          set((state) => ({
            isSessionDeployed:
              err instanceof OnchainExecutionError && err.deployedInTx
                ? true
                : state.isSessionDeployed,
            txStatus: 'error',
            txMessage: null,
            lastError: msg,
          }));
          return false;
        }
      },

      onchainClaimDailyFaucet: async () => {
        if (!validateGameplayGuard()) return false;
        const showcase = useShowcaseStore.getState();
        if (showcase.isDailyFaucetClaimed) return false;

        showcase.applyOptimisticChainUpdate((state) => computeOptimisticFaucetState(state));
        set((state) => ({
          lastError: null,
          sepoliaTutorialProgress: {
            ...DEFAULT_TUTORIAL_PROGRESS,
            ...state.sepoliaTutorialProgress,
            claimedInk: true,
          },
        }));

        void getTxQueue()
          .enqueue({
            id: `faucet-${Date.now()}`,
            label: 'Daily faucet claimed',
            calls: [buildClaimDailyFaucetCall()],
            coalesce: true,
          })
          .catch(() => {
            // Rollback and error toast handled by txQueue.onBatchError
          });

        return true;
      },

      onchainClaimCalendarDay: async (day) => {
        return get().onchainClaimCalendarDays([day]);
      },

      onchainClaimCalendarDays: async (days) => {
        if (!validateGameplayGuard()) return false;
        const showcase = useShowcaseStore.getState();
        const claimedSet = new Set(showcase.claimedCalendarDays);
        const validDays = days.filter(
          (d) => d >= 1 && d <= CALENDAR_MAX_DAYS && d <= showcase.totalCheckins && !claimedSet.has(d)
        );
        if (validDays.length === 0) return false;

        showcase.applyOptimisticChainUpdate((state) =>
          computeOptimisticCalendarState(state, validDays)
        );
        set((state) => ({
          lastError: null,
          sepoliaTutorialProgress: {
            ...DEFAULT_TUTORIAL_PROGRESS,
            ...state.sepoliaTutorialProgress,
            claimedInk: true,
          },
        }));

        const queue = getTxQueue();
        for (let i = 0; i < validDays.length; i += MAX_BATCH_CALLS) {
          const chunk = validDays.slice(i, i + MAX_BATCH_CALLS);
          const label =
            chunk.length === 1
              ? `Claimed Day ${chunk[0]}`
              : `Claimed ${chunk.length} calendar days`;
          void queue
            .enqueue({
              id: `cal-${Date.now()}-${i}`,
              label,
              calls: chunk.map((d) => buildClaimCalendarDayCall(d)),
              coalesce: true,
            })
            .catch(() => {
              // Rollback and error toast handled by txQueue.onBatchError
            });
        }

        return true;
      },

      onchainBuyPacks: async (packType, count) => {
        if (!validateGameplayGuard()) return false;
        if (count <= 0) return false;

        const showcase = useShowcaseStore.getState();
        const totalCost = PACK_CONFIGS[packType].cost * count;
        if (showcase.inkBalance < totalCost) return false;

        showcase.applyOptimisticChainUpdate((state) =>
          computeOptimisticBuyPacksState(state, packType, count)
        );
        set((state) => ({
          lastError: null,
          sepoliaTutorialProgress: {
            ...DEFAULT_TUTORIAL_PROGRESS,
            ...state.sepoliaTutorialProgress,
            boughtPack: true,
          },
        }));

        void getTxQueue()
          .enqueue({
            id: `buy-${packType}-${Date.now()}`,
            label: `Bought ${count}x ${packType} pack`,
            calls: [buildBuyPacksCall(packType, count)],
            coalesce: true,
          })
          .catch(() => {
            // Rollback and error toast handled by txQueue.onBatchError
          });

        return true;
      },

      onchainOpenPacksBatch: async (packType, count, affiliation) => {
        if (!validateGameplayGuard()) {
          throw new Error(get().lastError || 'Wallet is not ready for Starknet transactions.');
        }
        const player = get().starknetAddress!;
        set({ vrfStage: 'committing', lastError: null });

        try {
          const commit = await getTxQueue().enqueue<PendingPackCommit | null>({
            id: `commit-open-${packType}-${Date.now()}`,
            label: 'Sealing pack roll onchain',
            calls: [buildCommitOpenPacksCall(packType, count, affiliation)],
            coalesce: false,
            parseReceipt: ({ provider, contract, receipt, txHash }) =>
              parsePackCommitFromReceipt(provider, contract, receipt, txHash),
            onSettled: (parsedCommit) => {
              useShowcaseStore.getState().applyOptimisticChainUpdate((state) => ({
                unopenedPacks: {
                  ...state.unopenedPacks,
                  [packType]: Math.max(0, (state.unopenedPacks[packType] || 0) - count),
                },
              }));
              if (parsedCommit) {
                set({ pendingPackCommit: parsedCommit });
              }
            },
          });

          set({ vrfStage: 'proving' });
          const reveal = await requestVrfProof({
            endpointUrl: STARKNET_CONFIG.vrfEndpointUrl,
            player,
            kind: 'pack',
            contractAddress: STARKNET_CONFIG.contractAddress,
          });
          if (STARKNET_CONFIG.vrfPublicKeyX && STARKNET_CONFIG.vrfPublicKeyY) {
            const expectedMsg = commit
              ? computeVrfInputHash({
                  contractAddress: STARKNET_CONFIG.contractAddress,
                  chainId: STARKNET_CONFIG.network,
                  player,
                  kind: 'pack',
                  commitId: commit.commitId,
                  commitBlock: commit.commitBlock,
                  payloadHash: computePackPayloadHash(commit),
                })
              : reveal.msgHash;
            const check = verifyEcvrfProof({
              pkX: STARKNET_CONFIG.vrfPublicKeyX,
              pkY: STARKNET_CONFIG.vrfPublicKeyY,
              msgHash: expectedMsg,
              proof: reveal.proof,
            });
            if (!check.valid) {
              throw new Error(`Invalid VRF proof returned by server: ${check.reason ?? 'failed'}`);
            }
          }

          set({ vrfStage: 'revealing' });
          const pulledBadges = await getTxQueue().enqueue<Badge[]>({
            id: `reveal-open-${packType}-${Date.now()}`,
            label: 'Packs unsealed onchain',
            calls: [buildRevealOpenPacksCall(player, reveal.proof)],
            coalesce: false,
            parseReceipt: ({ provider, contract, receipt, txHash }) =>
              parseOpenedBadgesFromReceipt(provider, contract, receipt, txHash),
            onSettled: (badges) => {
              useShowcaseStore
                .getState()
                .applyOptimisticChainUpdate((state) =>
                  computeOptimisticOpenPacksState(state, packType, 0, badges)
                );
              set((state) => ({
                vrfStage: 'idle',
                pendingPackCommit: null,
                sepoliaTutorialProgress: {
                  ...DEFAULT_TUTORIAL_PROGRESS,
                  ...state.sepoliaTutorialProgress,
                  openedPack: true,
                },
              }));
            },
          });

          return pulledBadges;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Pack reveal failed';
          set({ vrfStage: 'idle', txStatus: 'error', txKind: 'gameplay', lastError: msg });
          throw err;
        }
      },

      onchainQuickBuyAndOpen: async (packType, count, affiliation) => {
        if (!validateGameplayGuard()) {
          throw new Error(get().lastError || 'Wallet is not ready for Starknet transactions.');
        }
        const player = get().starknetAddress!;
        const totalCost = PACK_CONFIGS[packType].cost * count;
        const showcase = useShowcaseStore.getState();
        if (showcase.inkBalance < totalCost) {
          const msg = 'Insufficient INK balance.';
          set({ txStatus: 'error', txKind: 'gameplay', txMessage: null, lastError: msg });
          throw new Error(msg);
        }

        // Optimistically deduct INK at 0ms while the atomic [buy_packs, commit_open_packs] runs.
        showcase.applyOptimisticChainUpdate((state) => ({
          inkBalance: Math.max(0, state.inkBalance - totalCost),
        }));
        set((state) => ({
          vrfStage: 'committing',
          lastError: null,
          sepoliaTutorialProgress: {
            ...DEFAULT_TUTORIAL_PROGRESS,
            ...state.sepoliaTutorialProgress,
            boughtPack: true,
          },
        }));

        try {
          const commit = await getTxQueue().enqueue<PendingPackCommit | null>({
            id: `quickbuy-commit-${packType}-${Date.now()}`,
            label: `Bought & sealed ${count}x ${packType}`,
            calls: [
              buildBuyPacksCall(packType, count),
              buildCommitOpenPacksCall(packType, count, affiliation),
            ],
            coalesce: false,
            parseReceipt: ({ provider, contract, receipt, txHash }) =>
              parsePackCommitFromReceipt(provider, contract, receipt, txHash),
            onSettled: (parsedCommit) => {
              if (parsedCommit) {
                set({ pendingPackCommit: parsedCommit });
              }
            },
          });

          set({ vrfStage: 'proving' });
          const reveal = await requestVrfProof({
            endpointUrl: STARKNET_CONFIG.vrfEndpointUrl,
            player,
            kind: 'pack',
            contractAddress: STARKNET_CONFIG.contractAddress,
          });
          if (STARKNET_CONFIG.vrfPublicKeyX && STARKNET_CONFIG.vrfPublicKeyY) {
            const expectedMsg = commit
              ? computeVrfInputHash({
                  contractAddress: STARKNET_CONFIG.contractAddress,
                  chainId: STARKNET_CONFIG.network,
                  player,
                  kind: 'pack',
                  commitId: commit.commitId,
                  commitBlock: commit.commitBlock,
                  payloadHash: computePackPayloadHash(commit),
                })
              : reveal.msgHash;
            const check = verifyEcvrfProof({
              pkX: STARKNET_CONFIG.vrfPublicKeyX,
              pkY: STARKNET_CONFIG.vrfPublicKeyY,
              msgHash: expectedMsg,
              proof: reveal.proof,
            });
            if (!check.valid) {
              throw new Error(`Invalid VRF proof returned by server: ${check.reason ?? 'failed'}`);
            }
          }

          set({ vrfStage: 'revealing' });
          const pulledBadges = await getTxQueue().enqueue<Badge[]>({
            id: `quickbuy-reveal-${packType}-${Date.now()}`,
            label: `Unsealed ${count}x ${packType}`,
            calls: [buildRevealOpenPacksCall(player, reveal.proof)],
            coalesce: false,
            parseReceipt: ({ provider, contract, receipt, txHash }) =>
              parseOpenedBadgesFromReceipt(provider, contract, receipt, txHash),
            onSettled: (badges) => {
              useShowcaseStore
                .getState()
                .applyOptimisticChainUpdate((state) =>
                  computeOptimisticOpenPacksState(state, packType, 0, badges)
                );
              set((state) => ({
                vrfStage: 'idle',
                pendingPackCommit: null,
                sepoliaTutorialProgress: {
                  ...DEFAULT_TUTORIAL_PROGRESS,
                  ...state.sepoliaTutorialProgress,
                  openedPack: true,
                },
              }));
            },
          });

          return pulledBadges;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Quick buy & reveal failed';
          set({ vrfStage: 'idle', txStatus: 'error', txKind: 'gameplay', lastError: msg });
          throw err;
        }
      },

      onchainForgeBatch: async (trios, opts) => {
        if (!validateGameplayGuard()) {
          throw new Error(get().lastError || 'Wallet is not ready for Starknet transactions.');
        }

        const deterministicOutputs = opts?.deterministicOutputs;
        if (deterministicOutputs && deterministicOutputs.length === trios.length) {
          useShowcaseStore
            .getState()
            .applyOptimisticChainUpdate((state) =>
              computeOptimisticForgeState(state, trios, deterministicOutputs)
            );
          set((state) => ({
            lastError: null,
            sepoliaTutorialProgress: {
              ...DEFAULT_TUTORIAL_PROGRESS,
              ...state.sepoliaTutorialProgress,
              forgedBadge: true,
            },
          }));

          void getTxQueue()
            .enqueue({
              id: `forge-pure-${Date.now()}`,
              label:
                trios.length === 1
                  ? 'Forge confirmed onchain'
                  : `Forged ${trios.length}x onchain`,
              calls: [buildForgeBatchCall(trios)],
              coalesce: true,
            })
            .catch(() => {
              // Rollback and error toast handled by txQueue.onBatchError
            });

          return deterministicOutputs;
        }

        const player = get().starknetAddress!;
        const encodedTrios = encodeForgeTrios(trios);
        set({ vrfStage: 'committing', lastError: null });

        try {
          const commit = await getTxQueue().enqueue<PendingForgeCommit | null>({
            id: `commit-forge-${Date.now()}`,
            label:
              trios.length === 1 ? 'Sealing Forge roll onchain' : `Sealing ${trios.length}x Forge`,
            calls: [buildCommitForgeCall(trios)],
            coalesce: false,
            parseReceipt: ({ provider, contract, receipt, txHash }) =>
              parseForgeCommitFromReceipt(provider, contract, receipt, txHash, encodedTrios),
            onSettled: (parsedCommit) => {
              // Deduct INK and burn input badges on commit; outputs arrive on reveal.
              useShowcaseStore
                .getState()
                .applyOptimisticChainUpdate((state) =>
                  computeOptimisticForgeState(state, trios, [])
                );
              if (parsedCommit) {
                set({ pendingForgeCommit: parsedCommit });
              }
            },
          });

          set({ vrfStage: 'proving' });
          const reveal = await requestVrfProof({
            endpointUrl: STARKNET_CONFIG.vrfEndpointUrl,
            player,
            kind: 'forge',
            contractAddress: STARKNET_CONFIG.contractAddress,
          });
          if (STARKNET_CONFIG.vrfPublicKeyX && STARKNET_CONFIG.vrfPublicKeyY) {
            const expectedMsg = commit
              ? computeVrfInputHash({
                  contractAddress: STARKNET_CONFIG.contractAddress,
                  chainId: STARKNET_CONFIG.network,
                  player,
                  kind: 'forge',
                  commitId: commit.commitId,
                  commitBlock: commit.commitBlock,
                  payloadHash: computeForgePayloadHash(commit),
                })
              : reveal.msgHash;
            const check = verifyEcvrfProof({
              pkX: STARKNET_CONFIG.vrfPublicKeyX,
              pkY: STARKNET_CONFIG.vrfPublicKeyY,
              msgHash: expectedMsg,
              proof: reveal.proof,
            });
            if (!check.valid) {
              throw new Error(`Invalid VRF proof returned by server: ${check.reason ?? 'failed'}`);
            }
          }

          set({ vrfStage: 'revealing' });
          const mintedBadges = await getTxQueue().enqueue<Badge[]>({
            id: `reveal-forge-${Date.now()}`,
            label:
              trios.length === 1
                ? 'Forge confirmed onchain'
                : `Forged ${trios.length}x onchain`,
            calls: [buildRevealForgeCall(player, reveal.proof)],
            coalesce: false,
            parseReceipt: ({ provider, contract, receipt, txHash }) =>
              parseForgedBadgesFromReceipt(provider, contract, receipt, txHash),
            onSettled: (badges) => {
              useShowcaseStore
                .getState()
                .applyOptimisticChainUpdate((state) =>
                  computeOptimisticForgeState(state, [], badges)
                );
              set((state) => ({
                vrfStage: 'idle',
                pendingForgeCommit: null,
                sepoliaTutorialProgress: {
                  ...DEFAULT_TUTORIAL_PROGRESS,
                  ...state.sepoliaTutorialProgress,
                  forgedBadge: true,
                },
              }));
            },
          });

          return mintedBadges;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Forge reveal failed';
          set({ vrfStage: 'idle', txStatus: 'error', txKind: 'gameplay', lastError: msg });
          throw err;
        }
      },

      onchainInscribeSlot: async (slotId, badge) => {
        if (!validateGameplayGuard()) return false;
        if (badge.projectId === 'wildcard' || badge.shape === 'wildcard') return false;

        const showcase = useShowcaseStore.getState();
        const cost = showcase.currentDay > 50 ? 0 : INSCRIBE_SETTINGS.calculateCost(badge.tier);
        if (showcase.inkBalance < cost) return false;

        showcase.applyOptimisticChainUpdate((state) =>
          computeOptimisticInscribeState(state, slotId, badge)
        );
        set((state) => ({
          lastError: null,
          sepoliaTutorialProgress: {
            ...DEFAULT_TUTORIAL_PROGRESS,
            ...state.sepoliaTutorialProgress,
            inscribedBadge: true,
          },
        }));

        void getTxQueue()
          .enqueue({
            id: `inscribe-${slotId}-${Date.now()}`,
            label: `Slot #${slotId} inscribed`,
            calls: [buildInscribeSlotCall(slotId, badge)],
            coalesce: true,
          })
          .catch(() => {
            // Rollback and error toast handled by txQueue.onBatchError
          });

        return true;
      },

      onchainSwapShowcaseSlots: async (slotA, slotB) => {
        if (!validateGameplayGuard()) return false;
        if (slotA < 1 || slotA > 8 || slotB < 1 || slotB > 8 || slotA === slotB) return false;

        useShowcaseStore.getState().swapShowcaseSlots(slotA, slotB);
        set({ lastError: null });

        void getTxQueue()
          .enqueue({
            id: `swap-${slotA}-${slotB}-${Date.now()}`,
            label: `Swapped Slots #${slotA} & #${slotB}`,
            calls: [buildSwapShowcaseSlotsCall(slotA, slotB)],
            coalesce: true,
          })
          .catch(() => {
            // Rollback and error toast handled by txQueue.onBatchError
          });

        return true;
      },

      onchainMintShowcase: async () => {
        if (!validateGameplayGuard()) return false;
        if (get().isShowcaseMinted) return false;

        set({ isShowcaseMinted: true, lastError: null });

        void getTxQueue()
          .enqueue({
            id: `mint-showcase-${Date.now()}`,
            label: 'Showcase NFT minted',
            calls: [buildMintShowcaseCall()],
            coalesce: false,
          })
          .catch(() => {
            // Rollback and error toast handled by txQueue.onBatchError
          });

        return true;
      },

      onchainTestnetAdvanceDays: async (days) => {
        if (!validateGameplayGuard()) return false;

        const prevDay = useShowcaseStore.getState().currentDay;
        const addrKey = (get().starknetAddress ?? '').toLowerCase();
        const crossesPostSeason = days >= 50 || prevDay + days > 50;

        useShowcaseStore
          .getState()
          .applyOptimisticChainUpdate((state) =>
            computeOptimisticAdvanceDaysState(state, days)
          );
        set((state) => ({
          lastError: null,
          ...(crossesPostSeason && addrKey
            ? {
                isPostSeason: true,
                postSeasonWallets: { ...state.postSeasonWallets, [addrKey]: true },
              }
            : {}),
        }));

        void getTxQueue()
          .enqueue({
            id: `advance-${Date.now()}`,
            label: `Advanced +${days} testnet day${days === 1 ? '' : 's'}`,
            calls: [buildTestnetAdvanceDaysCall(days)],
            coalesce: true,
          })
          .catch(() => {
            // Rollback and error toast handled by txQueue.onBatchError
          });

        return true;
      },

      executeQueuedCalls: async (action) => {
        if (!validateGameplayGuard()) {
          throw new Error(get().lastError || 'Wallet is not ready for Starknet transactions.');
        }
        return getTxQueue().enqueue({
          id: action.id,
          label: action.label,
          calls: action.calls,
          coalesce: action.coalesce ?? false,
          parseReceipt: action.parseReceipt,
          onSettled: action.onSettled,
        });
      },

      recoverPendingCommit: async (kind) => {
        if (!validateGameplayGuard()) return null;
        const player = get().starknetAddress!;
        const commit = kind === 'pack' ? get().pendingPackCommit : get().pendingForgeCommit;
        if (!commit) return null;

        set({ vrfStage: 'proving', lastError: null });
        let revealProof = null;
        try {
          const reveal = await requestVrfProof({
            endpointUrl: STARKNET_CONFIG.vrfEndpointUrl,
            player,
            kind,
            contractAddress: STARKNET_CONFIG.contractAddress,
            maxRetries: 2,
          });
          if (STARKNET_CONFIG.vrfPublicKeyX && STARKNET_CONFIG.vrfPublicKeyY) {
            const payloadHash =
              kind === 'pack'
                ? computePackPayloadHash(commit as PendingPackCommit)
                : computeForgePayloadHash(commit as PendingForgeCommit);
            const expectedMsg = computeVrfInputHash({
              contractAddress: STARKNET_CONFIG.contractAddress,
              chainId: STARKNET_CONFIG.network,
              player,
              kind,
              commitId: commit.commitId,
              commitBlock: commit.commitBlock,
              payloadHash,
            });
            const check = verifyEcvrfProof({
              pkX: STARKNET_CONFIG.vrfPublicKeyX,
              pkY: STARKNET_CONFIG.vrfPublicKeyY,
              msgHash: expectedMsg,
              proof: reveal.proof,
            });
            if (!check.valid) {
              throw new Error(`Invalid VRF proof: ${check.reason ?? 'failed'}`);
            }
          }
          revealProof = reveal.proof;
        } catch (vrfErr) {
          try {
            const currentBlock = await fetchCurrentBlockNumber();
            const unlockBlock = commit.commitBlock + VRF_FALLBACK_BLOCKS;
            if (currentBlock < unlockBlock) {
              const remaining = unlockBlock - currentBlock;
              set({
                vrfStage: 'idle',
                txStatus: 'error',
                txKind: 'gameplay',
                lastError: `VRF server unavailable (${vrfErr instanceof Error ? vrfErr.message : 'error'}). Fallback unlocks in ${remaining} block${remaining === 1 ? '' : 's'}.`,
              });
              return null;
            }
          } catch {
            set({
              vrfStage: 'idle',
              txStatus: 'error',
              txKind: 'gameplay',
              lastError: vrfErr instanceof Error ? vrfErr.message : 'Failed to recover commit',
            });
            return null;
          }
        }

        set({ vrfStage: 'revealing' });
        try {
          const badges = await getTxQueue().enqueue<Badge[]>({
            id: `recover-${kind}-${Date.now()}`,
            label:
              kind === 'pack'
                ? revealProof
                  ? 'Pending packs unsealed'
                  : 'Pending packs settled (fallback)'
                : revealProof
                  ? 'Pending forge settled'
                  : 'Pending forge settled (fallback)',
            calls: [
              kind === 'pack'
                ? revealProof
                  ? buildRevealOpenPacksCall(player, revealProof)
                  : buildRevealOpenPacksFallbackCall(player)
                : revealProof
                  ? buildRevealForgeCall(player, revealProof)
                  : buildRevealForgeFallbackCall(player),
            ],
            coalesce: false,
            parseReceipt: ({ provider, contract, receipt, txHash }) =>
              kind === 'pack'
                ? parseOpenedBadgesFromReceipt(provider, contract, receipt, txHash)
                : parseForgedBadgesFromReceipt(provider, contract, receipt, txHash),
            onSettled: (settledBadges) => {
              if (kind === 'pack') {
                useShowcaseStore
                  .getState()
                  .applyOptimisticChainUpdate((state) =>
                    computeOptimisticOpenPacksState(state, 'explorer', 0, settledBadges)
                  );
                set({ vrfStage: 'idle', pendingPackCommit: null });
              } else {
                useShowcaseStore
                  .getState()
                  .applyOptimisticChainUpdate((state) =>
                    computeOptimisticForgeState(state, [], settledBadges)
                  );
                set({ vrfStage: 'idle', pendingForgeCommit: null });
              }
            },
          });
          return badges;
        } catch (err) {
          set({
            vrfStage: 'idle',
            txStatus: 'error',
            txKind: 'gameplay',
            lastError: err instanceof Error ? err.message : 'Failed to settle pending commit',
          });
          return null;
        }
      },
    }),
    {
      name: 'loot-showcase-chain-state',
      partialize: (state) => ({
        mode: state.mode,
        evmAddress: state.evmAddress,
        starknetAddress: state.starknetAddress,
        walletKind: state.walletKind,
        qaWalletIndex: state.qaWalletIndex,
        linkedStarknetWallet: state.linkedStarknetWallet,
        linkedStarknetWalletKind: state.linkedStarknetWalletKind,
        linkedStarknetWalletName: state.linkedStarknetWalletName,
        qaStarknetWalletIndex: state.qaStarknetWalletIndex,
        paymasterEnabled: state.paymasterEnabled,
        postSeasonWallets: state.postSeasonWallets,
        sepoliaTutorialDismissed: state.sepoliaTutorialDismissed,
        sepoliaTutorialProgress: state.sepoliaTutorialProgress,
      }),
    }
  )
);
