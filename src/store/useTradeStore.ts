// src/store/useTradeStore.ts

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useShowcaseStore } from './useShowcaseStore';
import { useChainStore } from './useChainStore';
import { useFeedStore } from './useFeedStore';
import { STARKNET_CONFIG, isBadgeSwapConfigured } from '@/lib/starknet/config';
import { decodeBadgeId, encodeBadgeId } from '@/lib/starknet/badgeCodec';
import {
  ANY_FILTER,
  MAX_OPEN_ORDERS_PER_USER,
  MAX_WANT_RULES,
  ORDER_STATUS_CANCELLED,
  ORDER_STATUS_FILLED,
  ORDER_STATUS_OPEN,
  WILDCARD_PROJECT,
  WILDCARD_SHAPE,
  addressesEqual,
  badgeMatchesAnyWantRule,
  isValidStarknetAddress,
  isZeroAddress,
  validateWantRule,
  type SwapOrder,
  type WantRule,
} from '@/lib/starknet/badgeSwap';
import {
  buildCancelSwapOrderCall,
  buildCreateSwapOrderCall,
  buildFillSwapOrderCall,
  buildPruneStaleOrderCall,
  buildSetApprovalForAllCall,
  fetchActiveSwapOrders,
  fetchIncomingSwapOffers,
  fetchIsSwapApproved,
  fetchSwapOrderById,
  fetchUserSwapOrders,
  parseOrderCreatedFromReceipt,
} from '@/lib/starknet/onchainAdapter';

export const SANDBOX_PLAYER_ADDRESS = '0x05a0d00000000000000000000000000000000000000000000000000000000001';

function buildSeededSandboxOrders(): SwapOrder[] {
  const now = Math.floor(Date.now() / 1000);
  const hour = 3600;
  return [
    {
      orderId: 101,
      maker: '0x04a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d',
      taker: '0x0',
      offerBadgeId: encodeBadgeId(4, 'realms', 'circle'),
      offerQty: 1,
      wantQty: 1,
      wantRules: [{ tier: 4, project: 0, shape: ANY_FILTER }], // Any T4 Realms (synergy)
      expiry: now + 48 * hour,
      status: ORDER_STATUS_OPEN,
      isFillable: true,
      source: 'sandbox',
    },
    {
      orderId: 102,
      maker: '0x07c2d3e4f5061728394a5b6c7d8e9f0a1b2c3d4e5f60718293a4b5c6d7e8f901',
      taker: '0x0',
      offerBadgeId: encodeBadgeId(5, 'treasure', 'square'),
      offerQty: 2,
      wantQty: 2,
      wantRules: [{ tier: 5, project: ANY_FILTER, shape: 1 }], // Any T5 Square
      expiry: now + 24 * hour,
      status: ORDER_STATUS_OPEN,
      isFillable: true,
      source: 'sandbox',
    },
    {
      orderId: 103,
      maker: '0x039f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1',
      taker: '0x0',
      offerBadgeId: encodeBadgeId(3, 'dope wars', 'triangle'),
      offerQty: 1,
      wantQty: 2,
      wantRules: [
        { tier: 4, project: WILDCARD_PROJECT, shape: WILDCARD_SHAPE },
        { tier: 3, project: 2, shape: ANY_FILTER },
      ],
      expiry: now + 72 * hour,
      status: ORDER_STATUS_OPEN,
      isFillable: true,
      source: 'sandbox',
    },
    {
      orderId: 104,
      maker: '0x021f3e5d7c9b0a182736455463728190a1b2c3d4e5f60718293a4b5c6d7e8f90',
      taker: '0x0',
      offerBadgeId: encodeBadgeId(5, 'wildcard', 'wildcard'),
      offerQty: 1,
      wantQty: 3,
      wantRules: [{ tier: 5, project: ANY_FILTER, shape: ANY_FILTER }],
      expiry: now + 18 * hour,
      status: ORDER_STATUS_OPEN,
      isFillable: true,
      source: 'sandbox',
    },
    {
      orderId: 105,
      maker: '0x06112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
      taker: '0x0',
      offerBadgeId: encodeBadgeId(4, 'bibliotheca', 'hexagon'),
      offerQty: 1,
      wantQty: 1,
      wantRules: [{ tier: 4, project: 4, shape: 0 }], // Exact T4 Bibliotheca Circle
      expiry: now + 36 * hour,
      status: ORDER_STATUS_OPEN,
      isFillable: true,
      source: 'sandbox',
    },
    {
      // Direct OTC offer addressed to the local Sandbox player
      orderId: 106,
      maker: '0x0555666777888999aaabbbcccdddeeefff000111222333444555666777888999',
      taker: SANDBOX_PLAYER_ADDRESS,
      offerBadgeId: encodeBadgeId(3, 'adventure gold', 'circle'),
      offerQty: 1,
      wantQty: 1,
      wantRules: [
        { tier: 5, project: ANY_FILTER, shape: ANY_FILTER },
        { tier: 4, project: ANY_FILTER, shape: ANY_FILTER },
      ],
      expiry: now + 96 * hour,
      status: ORDER_STATUS_OPEN,
      isFillable: true,
      source: 'sandbox',
    },
  ];
}

export interface CreateOrderInput {
  taker: string; // '0x0' for Public Swap Board or valid Starknet address for Direct OTC
  offerBadgeId: number;
  offerQty: number;
  wantQty: number;
  wantRules: WantRule[];
  durationSecs: number;
}

export interface TradeState {
  // Live Starknet Sepolia orders
  activeOrders: SwapOrder[];
  myOrders: SwapOrder[];
  incomingOffers: SwapOrder[];
  isSwapApproved: boolean;
  isLoading: boolean;
  lastError: string | null;
  lastCreatedOrderId: number | null;

  // Local Sandbox simulated peer board (persisted)
  sandboxOrders: SwapOrder[];
  sandboxNextOrderId: number;

  clearError: () => void;
  clearLastCreatedOrder: () => void;
  refreshOrders: () => Promise<void>;
  fetchOrderById: (orderId: number) => Promise<SwapOrder | null>;
  postOrder: (input: CreateOrderInput) => Promise<number | null>;
  fillOrder: (order: SwapOrder, takerBadgeId: number) => Promise<boolean>;
  cancelOrder: (orderId: number) => Promise<boolean>;
  pruneStaleOrder: (orderId: number) => Promise<boolean>;
  resetSandboxOrders: () => void;
}

export const useTradeStore = create<TradeState>()(
  persist(
    (set, get) => ({
      activeOrders: [],
      myOrders: [],
      incomingOffers: [],
      isSwapApproved: false,
      isLoading: false,
      lastError: null,
      lastCreatedOrderId: null,
      sandboxOrders: buildSeededSandboxOrders(),
      sandboxNextOrderId: 107,

      clearError: () => set({ lastError: null }),
      clearLastCreatedOrder: () => set({ lastCreatedOrderId: null }),

      refreshOrders: async () => {
        const chain = useChainStore.getState();
        if (chain.mode !== 'sepolia') {
          const now = Math.floor(Date.now() / 1000);
          const showcase = useShowcaseStore.getState();
          const currentBadges = Object.values(showcase.badges);
          const countBadge = (id: number) => {
            const dec = decodeBadgeId(id);
            return currentBadges.filter(
              (b) => b.tier === dec.tier && b.projectId === dec.projectId && b.shape === dec.shape
            ).length;
          };
          set((state) => ({
            sandboxOrders: state.sandboxOrders.map((o) => {
              if (o.status !== ORDER_STATUS_OPEN) return { ...o, isFillable: false };
              const isMine = addressesEqual(o.maker, SANDBOX_PLAYER_ADDRESS);
              const notExpired = o.expiry > now && showcase.currentDay <= 50;
              const hasBalance = !isMine || countBadge(o.offerBadgeId) >= o.offerQty;
              return { ...o, isFillable: notExpired && hasBalance };
            }),
            lastError: null,
          }));
          return;
        }

        if (!isBadgeSwapConfigured()) {
          set({ activeOrders: [], myOrders: [], incomingOffers: [], isSwapApproved: false });
          return;
        }

        set({ isLoading: true, lastError: null });
        try {
          const player = chain.starknetAddress;
          const [activeRes, userOrders, incomingRes, approved] = await Promise.all([
            fetchActiveSwapOrders(0, 50),
            player ? fetchUserSwapOrders(player) : Promise.resolve([]),
            player
              ? fetchIncomingSwapOffers(player, 0, 50)
              : Promise.resolve({ orders: [], total: 0 }),
            player ? fetchIsSwapApproved(player) : Promise.resolve(false),
          ]);
          set({
            activeOrders: activeRes.orders,
            myOrders: userOrders,
            incomingOffers: incomingRes.orders,
            isSwapApproved: approved,
            isLoading: false,
          });
        } catch (err) {
          set({
            isLoading: false,
            lastError: err instanceof Error ? err.message : 'Failed to load trade orders',
          });
        }
      },

      fetchOrderById: async (orderId) => {
        const chain = useChainStore.getState();
        if (chain.mode !== 'sepolia') {
          return get().sandboxOrders.find((o) => o.orderId === orderId) ?? null;
        }
        return fetchSwapOrderById(orderId);
      },

      postOrder: async (input) => {
        const { offerBadgeId, offerQty, wantQty, wantRules, durationSecs } = input;
        const normalizedTaker = isZeroAddress(input.taker) ? '0x0' : input.taker.trim();

        if (offerBadgeId < 0 || offerBadgeId >= 325) {
          set({ lastError: 'Invalid offered badge.' });
          return null;
        }
        if (offerQty <= 0 || wantQty <= 0) {
          set({ lastError: 'Quantities must be at least 1.' });
          return null;
        }
        if (wantRules.length < 1 || wantRules.length > MAX_WANT_RULES) {
          set({ lastError: 'Add between 1 and 4 Want criteria.' });
          return null;
        }
        for (const r of wantRules) {
          const check = validateWantRule(r);
          if (!check.valid) {
            set({ lastError: check.reason ?? 'Invalid Want rule.' });
            return null;
          }
        }
        if (normalizedTaker !== '0x0' && !isValidStarknetAddress(normalizedTaker)) {
          set({ lastError: 'Enter a valid counterparty Starknet address (0x...).' });
          return null;
        }

        const chain = useChainStore.getState();
        const showcase = useShowcaseStore.getState();

        if (chain.mode !== 'sepolia') {
          if (showcase.currentDay > 50) {
            set({ lastError: 'Badge trading closes at Day 50.' });
            return null;
          }
          if (addressesEqual(normalizedTaker, SANDBOX_PLAYER_ADDRESS)) {
            set({ lastError: 'You cannot target your own address.' });
            return null;
          }
          const myOpenCount = get().sandboxOrders.filter(
            (o) =>
              o.status === ORDER_STATUS_OPEN &&
              addressesEqual(o.maker, SANDBOX_PLAYER_ADDRESS)
          ).length;
          if (myOpenCount >= MAX_OPEN_ORDERS_PER_USER) {
            set({ lastError: `Max ${MAX_OPEN_ORDERS_PER_USER} open orders reached.` });
            return null;
          }
          const dec = decodeBadgeId(offerBadgeId);
          const owned = Object.values(showcase.badges).filter(
            (b) => b.tier === dec.tier && b.projectId === dec.projectId && b.shape === dec.shape
          ).length;
          if (owned < offerQty) {
            set({ lastError: 'Insufficient badge balance in inventory.' });
            return null;
          }

          const orderId = get().sandboxNextOrderId;
          const now = Math.floor(Date.now() / 1000);
          const newOrder: SwapOrder = {
            orderId,
            maker: SANDBOX_PLAYER_ADDRESS,
            taker: normalizedTaker,
            offerBadgeId,
            offerQty,
            wantQty,
            wantRules: wantRules.map((r) => ({ ...r })),
            expiry: now + durationSecs,
            status: ORDER_STATUS_OPEN,
            isFillable: true,
            source: 'sandbox',
          };
          set((state) => ({
            sandboxOrders: [newOrder, ...state.sandboxOrders],
            sandboxNextOrderId: state.sandboxNextOrderId + 1,
            lastCreatedOrderId: orderId,
            lastError: null,
          }));
          return orderId;
        }

        if (!isBadgeSwapConfigured()) {
          set({ lastError: 'BadgeSwap contract is not deployed yet.' });
          return null;
        }
        if (chain.starknetAddress && addressesEqual(normalizedTaker, chain.starknetAddress)) {
          set({ lastError: 'You cannot target your own wallet.' });
          return null;
        }

        set({ lastError: null });
        try {
          const approved =
            get().isSwapApproved ||
            (chain.starknetAddress ? await fetchIsSwapApproved(chain.starknetAddress) : false);
          const calls = [
            ...(approved
              ? []
              : [buildSetApprovalForAllCall(STARKNET_CONFIG.badgeSwapAddress, true)]),
            buildCreateSwapOrderCall({
              taker: normalizedTaker,
              offerBadgeId,
              offerQty,
              wantQty,
              wantRules,
              durationSecs,
            }),
          ];
          const createdId = await chain.executeQueuedCalls<number | null>({
            id: `swap-create-${Date.now()}`,
            label: normalizedTaker === '0x0' ? 'Swap offer posted' : 'Direct OTC offer posted',
            calls,
            coalesce: false,
            parseReceipt: ({ provider, receipt, txHash }) =>
              parseOrderCreatedFromReceipt(provider, receipt, txHash),
          });
          set({
            isSwapApproved: true,
            lastCreatedOrderId: createdId,
          });
          await get().refreshOrders();
          return createdId ?? 0;
        } catch (err) {
          set({ lastError: err instanceof Error ? err.message : 'Failed to post trade offer' });
          return null;
        }
      },

      fillOrder: async (order, takerBadgeId) => {
        if (order.status !== ORDER_STATUS_OPEN) {
          set({ lastError: 'This order is no longer open.' });
          return false;
        }
        if (!badgeMatchesAnyWantRule(takerBadgeId, order.wantRules)) {
          set({ lastError: 'Selected badge does not match the seller criteria.' });
          return false;
        }

        const chain = useChainStore.getState();
        const showcase = useShowcaseStore.getState();

        if (chain.mode !== 'sepolia') {
          if (showcase.currentDay > 50) {
            set({ lastError: 'Badge trading closes at Day 50.' });
            return false;
          }
          if (addressesEqual(order.maker, SANDBOX_PLAYER_ADDRESS)) {
            set({ lastError: 'Cannot fill your own order.' });
            return false;
          }
          const ok = showcase.executeSandboxTradeSwap(
            order.offerBadgeId,
            order.offerQty,
            takerBadgeId,
            order.wantQty
          );
          if (!ok) {
            set({ lastError: 'Insufficient badges to fill this trade.' });
            return false;
          }
          set((state) => ({
            sandboxOrders: state.sandboxOrders.map((o) =>
              o.orderId === order.orderId
                ? { ...o, status: ORDER_STATUS_FILLED, isFillable: false }
                : o
            ),
            lastError: null,
          }));
          const received = decodeBadgeId(order.offerBadgeId);
          useFeedStore.getState().addEvent({
            actor: 'YOU',
            isPlayer: true,
            actionText: 'completed a P2P swap for',
            highlightText: `${order.offerQty}x T${received.tier} ${received.projectId.toUpperCase()}`,
            tier: received.tier,
          });
          return true;
        }

        if (!isBadgeSwapConfigured()) {
          set({ lastError: 'BadgeSwap contract is not deployed yet.' });
          return false;
        }

        set({ lastError: null });
        try {
          const approved =
            get().isSwapApproved ||
            (chain.starknetAddress ? await fetchIsSwapApproved(chain.starknetAddress) : false);
          const calls = [
            ...(approved
              ? []
              : [buildSetApprovalForAllCall(STARKNET_CONFIG.badgeSwapAddress, true)]),
            buildFillSwapOrderCall({
              orderId: order.orderId,
              expectedOfferId: order.offerBadgeId,
              expectedOfferQty: order.offerQty,
              expectedWantQty: order.wantQty,
              takerBadgeId,
            }),
          ];
          await chain.executeQueuedCalls({
            id: `swap-fill-${order.orderId}-${Date.now()}`,
            label: `Filled swap #${order.orderId}`,
            calls,
            coalesce: false,
          });
          set({ isSwapApproved: true });
          await Promise.all([
            get().refreshOrders(),
            chain.refreshAccountAndState({ silent: true, preserveSelection: true }),
          ]);
          return true;
        } catch (err) {
          set({ lastError: err instanceof Error ? err.message : 'Failed to fill swap order' });
          return false;
        }
      },

      cancelOrder: async (orderId) => {
        const chain = useChainStore.getState();
        if (chain.mode !== 'sepolia') {
          set((state) => ({
            sandboxOrders: state.sandboxOrders.map((o) =>
              o.orderId === orderId
                ? { ...o, status: ORDER_STATUS_CANCELLED, isFillable: false }
                : o
            ),
            lastError: null,
          }));
          return true;
        }
        set({ lastError: null });
        try {
          await chain.executeQueuedCalls({
            id: `swap-cancel-${orderId}-${Date.now()}`,
            label: `Cancelled swap #${orderId}`,
            calls: [buildCancelSwapOrderCall(orderId)],
            coalesce: false,
          });
          await get().refreshOrders();
          return true;
        } catch (err) {
          set({ lastError: err instanceof Error ? err.message : 'Failed to cancel order' });
          return false;
        }
      },

      pruneStaleOrder: async (orderId) => {
        const chain = useChainStore.getState();
        if (chain.mode !== 'sepolia') {
          set((state) => ({
            sandboxOrders: state.sandboxOrders.map((o) =>
              o.orderId === orderId
                ? { ...o, status: ORDER_STATUS_CANCELLED, isFillable: false }
                : o
            ),
            lastError: null,
          }));
          return true;
        }
        set({ lastError: null });
        try {
          await chain.executeQueuedCalls({
            id: `swap-prune-${orderId}-${Date.now()}`,
            label: `Pruned stale order #${orderId}`,
            calls: [buildPruneStaleOrderCall(orderId)],
            coalesce: false,
          });
          await get().refreshOrders();
          return true;
        } catch (err) {
          set({ lastError: err instanceof Error ? err.message : 'Failed to prune order' });
          return false;
        }
      },

      resetSandboxOrders: () => {
        set({
          sandboxOrders: buildSeededSandboxOrders(),
          sandboxNextOrderId: 107,
          lastError: null,
        });
      },
    }),
    {
      name: 'loot-showcase-sandbox-trades',
      partialize: (state) => ({
        sandboxOrders: state.sandboxOrders,
        sandboxNextOrderId: state.sandboxNextOrderId,
      }),
    }
  )
);
