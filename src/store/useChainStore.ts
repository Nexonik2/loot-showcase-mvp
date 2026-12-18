// src/store/useChainStore.ts

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  useShowcaseStore,
  type Badge,
  type BadgeShape,
  type PackType,
} from './useShowcaseStore';
import { isContractConfigured } from '@/lib/starknet/config';
import {
  QA_TEST_WALLETS,
  connectInjectedEvmWallet,
  connectQaTestWallet,
  getEligibilityEntry,
  signAlignmentMessage,
  type EligibilityEntry,
} from '@/lib/starknet/evmSessionWallet';
import {
  deployStarknetSessionAccount,
  executeAlignEvmWallet,
  executeBuyPacks,
  executeClaimCalendarDay,
  executeClaimDailyFaucet,
  executeForgeBatch,
  executeInscribeSlot,
  executeOpenPacksBatch,
  fetchOnchainPlayerData,
  fetchSessionAccountStatus,
} from '@/lib/starknet/onchainAdapter';

export type NetworkMode = 'sandbox' | 'sepolia';
export type TxStatus = 'idle' | 'signing' | 'submitting' | 'confirmed' | 'error';

const SANDBOX_BACKUP_KEY = 'loot-showcase-sandbox-backup';
const SESSION_KEY_STORAGE = 'loot-showcase-starknet-session-key';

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

export interface ChainState {
  mode: NetworkMode;
  evmAddress: string | null;
  starknetAddress: string | null;
  walletKind: 'injected' | 'qa' | null;
  qaWalletIndex: number;
  isSessionDeployed: boolean;
  strkBalanceWei: string;
  isAligned: boolean;
  holderMultBps: number;
  txStatus: TxStatus;
  txMessage: string | null;
  lastTxHash: string | null;
  lastError: string | null;

  setMode: (mode: NetworkMode) => Promise<void>;
  connectEvm: () => Promise<boolean>;
  connectQaWallet: (index: number) => Promise<boolean>;
  disconnectWallet: () => void;
  refreshAccountAndState: () => Promise<void>;
  deploySessionAccount: () => Promise<boolean>;
  alignEvmWallet: (customEntry?: EligibilityEntry) => Promise<boolean>;
  clearError: () => void;

  // Onchain gameplay actions
  onchainClaimDailyFaucet: () => Promise<boolean>;
  onchainClaimCalendarDay: (day: number) => Promise<boolean>;
  onchainBuyPacks: (packType: PackType, count: number) => Promise<boolean>;
  onchainOpenPacksBatch: (
    packType: PackType,
    count: number,
    affiliation?: { shape?: BadgeShape; projectId?: string }
  ) => Promise<Badge[]>;
  onchainForgeBatch: (trios: ReadonlyArray<ReadonlyArray<Badge>>) => Promise<Badge[]>;
  onchainInscribeSlot: (slotId: number, badge: Badge) => Promise<boolean>;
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
      holderMultBps: 10000,
      txStatus: 'idle',
      txMessage: null,
      lastTxHash: null,
      lastError: null,

      clearError: () => set({ lastError: null }),

      setMode: async (nextMode) => {
        const current = get().mode;
        if (current === nextMode) return;

        if (nextMode === 'sepolia') {
          snapshotSandboxBeforeSepolia();
          set({ mode: 'sepolia', lastError: null });
          if (get().starknetAddress && !getStoredSessionKey() && get().walletKind === 'qa') {
            await get().connectQaWallet(get().qaWalletIndex);
            return;
          }
          await get().refreshAccountAndState();
        } else {
          restoreSandboxAfterSepolia();
          set({ mode: 'sandbox', txStatus: 'idle', txMessage: null, lastError: null });
        }
      },

      connectEvm: async () => {
        set({ txStatus: 'signing', txMessage: 'Requesting EVM signature...', lastError: null });
        try {
          const { evmAddress, session } = await connectInjectedEvmWallet();
          setStoredSessionKey(session.privateKey);
          set({
            evmAddress,
            starknetAddress: session.address,
            walletKind: 'injected',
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
        set({
          evmAddress,
          starknetAddress: session.address,
          walletKind: 'qa',
          qaWalletIndex: qaWallet.index,
          txStatus: 'idle',
          txMessage: null,
        });
        await get().refreshAccountAndState();
        return true;
      },

      disconnectWallet: () => {
        setStoredSessionKey(null);
        set({
          evmAddress: null,
          starknetAddress: null,
          walletKind: null,
          isSessionDeployed: false,
          strkBalanceWei: '0',
          isAligned: false,
          holderMultBps: 10000,
          txStatus: 'idle',
          txMessage: null,
          lastError: null,
        });
      },

      refreshAccountAndState: async () => {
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
          const acct = await fetchSessionAccountStatus(starknetAddress);
          set({
            isSessionDeployed: acct.isDeployed,
            strkBalanceWei: acct.strkBalanceWei.toString(),
          });

          if (get().mode === 'sepolia' && isContractConfigured()) {
            const payload = await fetchOnchainPlayerData(starknetAddress);
            set({
              isAligned: payload.aligned,
              holderMultBps: payload.holderMultBps,
            });
            useShowcaseStore.getState().hydrateFromChain(payload);
          }
        } catch (err) {
          set({
            lastError: err instanceof Error ? err.message : 'Failed to sync Starknet Sepolia state',
          });
        }
      },

      deploySessionAccount: async () => {
        const { starknetAddress, strkBalanceWei } = get();
        const sessionKey = getStoredSessionKey();
        if (!starknetAddress || !sessionKey) {
          set({ lastError: 'Connect an EVM wallet or QA Test Wallet first.' });
          return false;
        }
        if (BigInt(strkBalanceWei || '0') === 0n) {
          set({ lastError: 'Fund your Starknet session address with Sepolia STRK before deploying.' });
          return false;
        }

        set({ txStatus: 'submitting', txMessage: 'Deploying session account...', lastError: null });
        try {
          const { txHash } = await deployStarknetSessionAccount(sessionKey, starknetAddress);
          set({
            isSessionDeployed: true,
            txStatus: 'confirmed',
            txMessage: 'Session account deployed',
            lastTxHash: txHash,
          });
          await get().refreshAccountAndState();
          return true;
        } catch (err) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: err instanceof Error ? err.message : 'Account deployment failed',
          });
          return false;
        }
      },

      alignEvmWallet: async (customEntry) => {
        const { evmAddress, starknetAddress, walletKind, qaWalletIndex, isSessionDeployed } = get();
        const sessionKey = getStoredSessionKey();
        if (!evmAddress || !starknetAddress || !sessionKey) {
          set({ lastError: 'Connect an EVM wallet first.' });
          return false;
        }
        if (!isSessionDeployed) {
          set({ lastError: 'Deploy your Starknet session account before aligning.' });
          return false;
        }
        const eligibility = customEntry ?? getEligibilityEntry(evmAddress);
        if (!eligibility) {
          set({ lastError: 'This EVM address is not in the active testnet Merkle allowlist.' });
          return false;
        }

        set({ txStatus: 'signing', txMessage: 'Signing EVM alignment proof...', lastError: null });
        try {
          const qaPriv =
            walletKind === 'qa' ? QA_TEST_WALLETS[qaWalletIndex]?.privKeyHex : undefined;
          const signature = await signAlignmentMessage(evmAddress, starknetAddress, qaPriv);
          set({ txStatus: 'submitting', txMessage: 'Verifying secp256k1 & Merkle on Starknet...' });
          const { txHash } = await executeAlignEvmWallet({
            starknetAddress,
            sessionPrivateKey: sessionKey,
            evmAddress,
            signature,
            eligibility,
          });
          set({
            isAligned: true,
            holderMultBps: eligibility.multBps,
            txStatus: 'confirmed',
            txMessage: 'EVM wallet aligned onchain',
            lastTxHash: txHash,
          });
          await get().refreshAccountAndState();
          return true;
        } catch (err) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: err instanceof Error ? err.message : 'Wallet alignment failed',
          });
          return false;
        }
      },

      onchainClaimDailyFaucet: async () => {
        const { starknetAddress, isSessionDeployed } = get();
        const sessionKey = getStoredSessionKey();
        if (!starknetAddress || !sessionKey || !isSessionDeployed) {
          set({ lastError: 'Deploy your Starknet session account in the Wallet panel first.' });
          return false;
        }
        set({ txStatus: 'submitting', txMessage: 'Claiming daily faucet...', lastError: null });
        try {
          const { txHash } = await executeClaimDailyFaucet(starknetAddress, sessionKey);
          set({ txStatus: 'confirmed', txMessage: 'Daily faucet claimed', lastTxHash: txHash });
          await get().refreshAccountAndState();
          return true;
        } catch (err) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: err instanceof Error ? err.message : 'Faucet claim failed',
          });
          return false;
        }
      },

      onchainClaimCalendarDay: async (day) => {
        const { starknetAddress, isSessionDeployed } = get();
        const sessionKey = getStoredSessionKey();
        if (!starknetAddress || !sessionKey || !isSessionDeployed) {
          set({ lastError: 'Deploy your Starknet session account in the Wallet panel first.' });
          return false;
        }
        set({ txStatus: 'submitting', txMessage: `Claiming Calendar Day ${day}...`, lastError: null });
        try {
          const { txHash } = await executeClaimCalendarDay(starknetAddress, sessionKey, day);
          set({ txStatus: 'confirmed', txMessage: `Claimed Day ${day}`, lastTxHash: txHash });
          await get().refreshAccountAndState();
          return true;
        } catch (err) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: err instanceof Error ? err.message : 'Calendar claim failed',
          });
          return false;
        }
      },

      onchainBuyPacks: async (packType, count) => {
        const { starknetAddress, isSessionDeployed } = get();
        const sessionKey = getStoredSessionKey();
        if (!starknetAddress || !sessionKey || !isSessionDeployed) {
          set({ lastError: 'Deploy your Starknet session account in the Wallet panel first.' });
          return false;
        }
        set({ txStatus: 'submitting', txMessage: `Buying ${count}x ${packType} pack...`, lastError: null });
        try {
          const { txHash } = await executeBuyPacks(starknetAddress, sessionKey, packType, count);
          set({ txStatus: 'confirmed', txMessage: 'Packs purchased', lastTxHash: txHash });
          await get().refreshAccountAndState();
          return true;
        } catch (err) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: err instanceof Error ? err.message : 'Pack purchase failed',
          });
          return false;
        }
      },

      onchainOpenPacksBatch: async (packType, count, affiliation) => {
        const { starknetAddress, isSessionDeployed } = get();
        const sessionKey = getStoredSessionKey();
        if (!starknetAddress || !sessionKey || !isSessionDeployed) {
          throw new Error('Deploy your Starknet session account in the Wallet panel first.');
        }
        set({ txStatus: 'submitting', txMessage: 'Sealing pack roll on Starknet...', lastError: null });
        try {
          const { txHash, badges } = await executeOpenPacksBatch(
            starknetAddress,
            sessionKey,
            packType,
            count,
            affiliation
          );
          set({ txStatus: 'confirmed', txMessage: 'Packs unsealed onchain', lastTxHash: txHash });
          await get().refreshAccountAndState();
          return badges;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Pack opening failed';
          set({ txStatus: 'error', txMessage: null, lastError: msg });
          throw err;
        }
      },

      onchainForgeBatch: async (trios) => {
        const { starknetAddress, isSessionDeployed } = get();
        const sessionKey = getStoredSessionKey();
        if (!starknetAddress || !sessionKey || !isSessionDeployed) {
          throw new Error('Deploy your Starknet session account in the Wallet panel first.');
        }
        set({ txStatus: 'submitting', txMessage: 'Forging badges on Starknet...', lastError: null });
        try {
          const { txHash, badges } = await executeForgeBatch(starknetAddress, sessionKey, trios);
          set({ txStatus: 'confirmed', txMessage: 'Forge confirmed onchain', lastTxHash: txHash });
          await get().refreshAccountAndState();
          return badges;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Forge transaction failed';
          set({ txStatus: 'error', txMessage: null, lastError: msg });
          throw err;
        }
      },

      onchainInscribeSlot: async (slotId, badge) => {
        const { starknetAddress, isSessionDeployed } = get();
        const sessionKey = getStoredSessionKey();
        if (!starknetAddress || !sessionKey || !isSessionDeployed) {
          set({ lastError: 'Deploy your Starknet session account in the Wallet panel first.' });
          return false;
        }
        set({ txStatus: 'submitting', txMessage: `Inscribing Slot #${slotId}...`, lastError: null });
        try {
          const { txHash } = await executeInscribeSlot(
            starknetAddress,
            sessionKey,
            slotId,
            badge
          );
          set({ txStatus: 'confirmed', txMessage: `Slot #${slotId} inscribed`, lastTxHash: txHash });
          await get().refreshAccountAndState();
          return true;
        } catch (err) {
          set({
            txStatus: 'error',
            txMessage: null,
            lastError: err instanceof Error ? err.message : 'Inscription failed',
          });
          return false;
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
      }),
    }
  )
);
