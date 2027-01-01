#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import {
  Account,
  CallData,
  Contract,
  PaymasterRpc,
  RpcProvider,
  TransactionExecutionStatus,
  TransactionFinalityStatus,
  ec,
  hash,
} from 'starknet';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const TEST_SESSION_PRIV = '0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_SESSION_ADDR = '0x045f60fab9d6885422ea8944eeca5ece4f13e56394cb168ce8e7001bf29920b9';

function createMemoryStorage() {
  const store = new Map();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    key(index) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key) {
      store.delete(key);
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
  };
}

function installStoragePolyfills() {
  for (const name of ['localStorage', 'sessionStorage']) {
    Object.defineProperty(globalThis, name, {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  }
}

function withPatchedPrototypes(patches, fn) {
  const originals = patches.map(([target, key, replacement]) => {
    const desc = Object.getOwnPropertyDescriptor(target, key);
    target[key] = replacement;
    return [target, key, desc];
  });
  const restore = () => {
    for (const [target, key, desc] of originals.reverse()) {
      if (desc) {
        Object.defineProperty(target, key, desc);
      } else {
        delete target[key];
      }
    }
  };
  return Promise.resolve().then(fn).finally(restore);
}

function readEnvLocalKey(name) {
  const envPath = path.join(ROOT_DIR, '.env.local');
  if (!fs.existsSync(envPath)) return '';
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    if (trimmed.slice(0, eq).trim() === name) {
      return trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    }
  }
  return '';
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

installStoragePolyfills();

const previousKey = process.env.VITE_AVNU_PAYMASTER_API_KEY;
process.env.VITE_AVNU_PAYMASTER_API_KEY = 'avnu-test-key-fast';
const server = await createServer({
  root: ROOT_DIR,
  configFile: path.join(ROOT_DIR, 'vite.config.ts'),
  envDir: false,
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
  logLevel: 'silent',
  optimizeDeps: { noDiscovery: true },
});
if (previousKey === undefined) {
  delete process.env.VITE_AVNU_PAYMASTER_API_KEY;
} else {
  process.env.VITE_AVNU_PAYMASTER_API_KEY = previousKey;
}

after(async () => {
  await server.close();
});

const adapter = await server.ssrLoadModule('/src/lib/starknet/onchainAdapter.ts');
const cfgMod = await server.ssrLoadModule('/src/lib/starknet/config.ts');
const queueMod = await server.ssrLoadModule('/src/lib/starknet/txQueue.ts');
const vrfMod = await server.ssrLoadModule('/src/lib/starknet/vrf.ts');
const vrfServer = await import('../server/vrfSigner.mjs');
const swapMod = await server.ssrLoadModule('/src/lib/starknet/badgeSwap.ts');
const codecMod = await server.ssrLoadModule('/src/lib/starknet/badgeCodec.ts');
const chainStoreMod = await server.ssrLoadModule('/src/store/useChainStore.ts');
const showcaseStoreMod = await server.ssrLoadModule('/src/store/useShowcaseStore.ts');

describe('1. Fast-lane PRE_CONFIRMED wait, event retry & SNIP-9 caching', () => {
  it('exposes FAST_WAIT_OPTIONS with <=400ms polling and PRE_CONFIRMED finality', () => {
    assert.ok(adapter.FAST_WAIT_OPTIONS.retryInterval <= 400);
    assert.ok(
      adapter.FAST_WAIT_OPTIONS.successStates.includes(TransactionFinalityStatus.PRE_CONFIRMED)
    );
    assert.ok(
      adapter.FAST_WAIT_OPTIONS.successStates.includes(TransactionFinalityStatus.ACCEPTED_ON_L2)
    );
    assert.ok(
      adapter.FAST_WAIT_OPTIONS.errorStates.includes(TransactionExecutionStatus.REVERTED)
    );
  });

  it('throws OnchainExecutionError if waitForTransaction returns a REVERTED receipt', async () => {
    let receivedOpts = null;
    await withPatchedPrototypes(
      [
        [
          Contract.prototype,
          'populate',
          (entrypoint, calldata) => ({
            contractAddress: cfgMod.STARKNET_CONFIG.contractAddress,
            entrypoint,
            calldata: Array.isArray(calldata) ? calldata : [],
          }),
        ],
        [
          Account.prototype,
          'executePaymasterTransaction',
          async () => ({ transaction_hash: '0xreverted_tx' }),
        ],
        [
          RpcProvider.prototype,
          'waitForTransaction',
          async (_txHash, opts) => {
            receivedOpts = opts;
            return { execution_status: 'REVERTED', revert_reason: 'Insufficient INK' };
          },
        ],
      ],
      async () => {
        await assert.rejects(
          () =>
            adapter.executeClaimDailyFaucet(TEST_SESSION_ADDR, TEST_SESSION_PRIV, {
              usePaymaster: true,
              isSessionDeployed: true,
            }),
          (err) => {
            assert.equal(err instanceof adapter.OnchainExecutionError, true);
            assert.match(err.message, /Insufficient INK/i);
            return true;
          }
        );
        assert.equal(receivedOpts?.retryInterval, 350);
      }
    );
  });

  it('retries getTransactionReceipt when initial PRE_CONFIRMED receipt has empty events', async () => {
    let receiptCalls = 0;
    const mockContract = {
      parseEvents(receipt) {
        return receipt.mockEvents ?? [];
      },
    };
    const mockProvider = {
      async getTransactionReceipt() {
        receiptCalls += 1;
        if (receiptCalls < 2) {
          return { mockEvents: [] };
        }
        return {
          mockEvents: [
            {
              'loot_showcase::LootShowcase::PacksOpened': {
                badge_ids: [0, 1],
              },
            },
          ],
        };
      },
    };

    const badges = await adapter.parseOpenedBadgesFromReceipt(
      mockProvider,
      mockContract,
      { mockEvents: [] },
      '0xabc123'
    );
    assert.equal(receiptCalls, 2);
    assert.equal(badges.length, 2);
  });

  it('routes sponsored multicalls through executePaymasterTransaction and skips getSnip9Version RPC', async () => {
    const sent = [];
    let rpcSnip9Calls = 0;
    await withPatchedPrototypes(
      [
        [
          Contract.prototype,
          'populate',
          (entrypoint, calldata) => ({
            contractAddress: cfgMod.STARKNET_CONFIG.contractAddress,
            entrypoint,
            calldata: Array.isArray(calldata) ? calldata : [],
          }),
        ],
        [
          Account.prototype,
          'executePaymasterTransaction',
          async function mockExec(calls, details) {
            const snip9 = await this.getSnip9Version();
            sent.push({ calls, details, snip9 });
            return { transaction_hash: `0xmc_${sent.length}` };
          },
        ],
        [
          RpcProvider.prototype,
          'callContract',
          async () => {
            rpcSnip9Calls += 1;
            return ['0x1'];
          },
        ],
        [
          RpcProvider.prototype,
          'waitForTransaction',
          async () => ({ execution_status: 'SUCCEEDED', events: [] }),
        ],
        [
          Contract.prototype,
          'parseEvents',
          () => [
            {
              PackOpenCommitted: {
                commit_id: 7n,
                commit_block: 42000n,
                pack_type: 0n,
                count: 1n,
                bias: 255n,
                base_nonce: 0n,
              },
            },
          ],
        ],
      ],
      async () => {
        const quickRes = await adapter.executeQuickBuyAndCommit(
          TEST_SESSION_ADDR,
          TEST_SESSION_PRIV,
          'explorer',
          1,
          undefined,
          { usePaymaster: true, isSessionDeployed: true }
        );
        assert.equal(quickRes.commit?.commitId, '7');
        assert.equal(quickRes.commit?.commitBlock, 42000);
        assert.equal(sent[0].calls.length, 2);
        assert.equal(sent[0].calls[0].entrypoint, 'buy_packs');
        assert.equal(sent[0].calls[1].entrypoint, 'commit_open_packs');
        assert.equal(sent[0].snip9, '2');
        assert.equal(rpcSnip9Calls, 0);

        await adapter.executeClaimCalendarDaysBatch(
          TEST_SESSION_ADDR,
          TEST_SESSION_PRIV,
          [1, 2, 3],
          { usePaymaster: true, isSessionDeployed: true }
        );
        assert.equal(sent[1].calls.length, 3);
        assert.deepEqual(
          sent[1].calls.map((c) => c.entrypoint),
          ['claim_calendar_day', 'claim_calendar_day', 'claim_calendar_day']
        );
      }
    );
  });

  it('routes self-funded multicalls through account.execute', async () => {
    let executedCalls = null;
    await withPatchedPrototypes(
      [
        [
          Contract.prototype,
          'populate',
          (entrypoint, calldata) => ({
            contractAddress: cfgMod.STARKNET_CONFIG.contractAddress,
            entrypoint,
            calldata: Array.isArray(calldata) ? calldata : [],
          }),
        ],
        [
          Account.prototype,
          'execute',
          async (calls) => {
            executedCalls = calls;
            return { transaction_hash: '0xself_mc' };
          },
        ],
        [
          RpcProvider.prototype,
          'waitForTransaction',
          async () => ({ execution_status: 'SUCCEEDED' }),
        ],
      ],
      async () => {
        const res = await adapter.executeContractCalls({
          starknetAddress: TEST_SESSION_ADDR,
          sessionPrivateKey: TEST_SESSION_PRIV,
          calls: [
            adapter.buildClaimCalendarDayCall(1),
            adapter.buildClaimCalendarDayCall(2),
          ],
          execOpts: { usePaymaster: false, isSessionDeployed: true },
        });
        assert.equal(res.txHash, '0xself_mc');
        assert.equal(executedCalls.length, 2);
      }
    );
  });
});

describe('2. StarknetTxQueue — Coalescing, barrier fusion, drain-only sync & rollback', () => {
  it('coalesces rapid deterministic actions into 1 FIFO multicall and fires onDrain once', async () => {
    const batches = [];
    const drains = [];
    const queue = new queueMod.StarknetTxQueue({
      debounceMs: 30,
      maxCallsPerBatch: 20,
      getExecContext: () => ({
        starknetAddress: TEST_SESSION_ADDR,
        sessionPrivateKey: TEST_SESSION_PRIV,
        execOpts: { usePaymaster: true, isSessionDeployed: true },
      }),
      executor: async ({ calls }) => {
        batches.push(calls.map((c) => c.method));
        await sleep(10);
        return {
          txHash: `0xbatch_${batches.length}`,
          receipt: {},
          contract: {},
          provider: {},
        };
      },
      onDrain: (gen) => drains.push(gen),
    });

    await Promise.all([
      queue.enqueue({
        id: '1',
        label: 'Faucet',
        calls: [{ method: 'claim_daily_faucet', args: [] }],
        coalesce: true,
      }),
      queue.enqueue({
        id: '2',
        label: 'Day 1',
        calls: [{ method: 'claim_calendar_day', args: [1] }],
        coalesce: true,
      }),
      queue.enqueue({
        id: '3',
        label: 'Buy',
        calls: [{ method: 'buy_packs', args: [0, 1] }],
        coalesce: true,
      }),
    ]);
    await queue.waitForIdle();

    assert.deepEqual(batches, [['claim_daily_faucet', 'claim_calendar_day', 'buy_packs']]);
    assert.equal(drains.length, 1);
    assert.equal(queue.getPendingCount(), 0);
  });

  it('fuses queued buy_packs + commit_open_packs barrier into 1 immediate atomic multicall', async () => {
    const batches = [];
    const queue = new queueMod.StarknetTxQueue({
      debounceMs: 500,
      maxCallsPerBatch: 20,
      getExecContext: () => ({
        starknetAddress: TEST_SESSION_ADDR,
        sessionPrivateKey: TEST_SESSION_PRIV,
        execOpts: { usePaymaster: true, isSessionDeployed: true },
      }),
      executor: async ({ calls }) => {
        batches.push(calls.map((c) => c.method));
        return { txHash: '0xfused', receipt: {}, contract: {}, provider: {} };
      },
    });

    const t0 = Date.now();
    const p1 = queue.enqueue({
      id: 'buy',
      label: 'Buy 1x',
      calls: [{ method: 'buy_packs', args: [0, 1] }],
      coalesce: true,
    });
    const p2 = queue.enqueue({
      id: 'commit-open',
      label: 'Seal 1x',
      calls: [{ method: 'commit_open_packs', args: [0, 1, 255] }],
      coalesce: false,
    });
    await Promise.all([p1, p2]);
    const elapsed = Date.now() - t0;

    assert.deepEqual(batches, [['buy_packs', 'commit_open_packs']]);
    assert.ok(elapsed < 200, `Expected immediate barrier flush, took ${elapsed}ms`);
  });

  it('propagates live isSessionDeployed across sequential batches and respects maxCallsPerBatch', async () => {
    let deployed = false;
    const seen = [];
    const queue = new queueMod.StarknetTxQueue({
      debounceMs: 20,
      maxCallsPerBatch: 2,
      getExecContext: () => ({
        starknetAddress: TEST_SESSION_ADDR,
        sessionPrivateKey: TEST_SESSION_PRIV,
        execOpts: { usePaymaster: true, isSessionDeployed: deployed },
      }),
      executor: async ({ calls, execOpts }) => {
        seen.push({ count: calls.length, isSessionDeployed: execOpts.isSessionDeployed });
        await sleep(15);
        return {
          txHash: `0xseq_${seen.length}`,
          deployedInTx: !deployed,
          receipt: {},
          contract: {},
          provider: {},
        };
      },
      onBatchConfirmed: (meta) => {
        if (meta.deployedInTx) deployed = true;
      },
    });

    await Promise.all([
      queue.enqueue({ id: 'a', label: 'A', calls: [{ method: 'a', args: [] }], coalesce: true }),
      queue.enqueue({ id: 'b', label: 'B', calls: [{ method: 'b', args: [] }], coalesce: true }),
      queue.enqueue({ id: 'c', label: 'C', calls: [{ method: 'c', args: [] }], coalesce: true }),
    ]);

    assert.deepEqual(seen, [
      { count: 2, isSessionDeployed: false },
      { count: 1, isSessionDeployed: true },
    ]);
  });

  it('cancels downstream pending entries and triggers onBatchError once on failure', async () => {
    let batchErrors = 0;
    let execCount = 0;
    const queue = new queueMod.StarknetTxQueue({
      debounceMs: 20,
      maxCallsPerBatch: 1,
      getExecContext: () => ({
        starknetAddress: TEST_SESSION_ADDR,
        sessionPrivateKey: TEST_SESSION_PRIV,
        execOpts: { usePaymaster: true, isSessionDeployed: true },
      }),
      executor: async () => {
        execCount += 1;
        throw new Error('Boom revert');
      },
      onBatchError: () => {
        batchErrors += 1;
      },
    });

    const p1 = queue.enqueue({
      id: '1',
      label: 'First',
      calls: [{ method: 'buy_packs', args: [0, 1] }],
      coalesce: true,
    });
    const p2 = queue.enqueue({
      id: '2',
      label: 'Second',
      calls: [{ method: 'inscribe_slot', args: [1, 0] }],
      coalesce: true,
    });

    await assert.rejects(() => p1, /Boom revert/);
    await assert.rejects(() => p2, /Cancelled/);
    assert.equal(execCount, 1);
    assert.equal(batchErrors, 1);
  });

  it('suppresses onBatchError if queue.reset() happens while batch is in-flight', async () => {
    let batchErrors = 0;
    let rejectInFlight;
    const queue = new queueMod.StarknetTxQueue({
      debounceMs: 5,
      getExecContext: () => ({
        starknetAddress: TEST_SESSION_ADDR,
        sessionPrivateKey: TEST_SESSION_PRIV,
        execOpts: { usePaymaster: true, isSessionDeployed: true },
      }),
      executor: () =>
        new Promise((_, reject) => {
          rejectInFlight = reject;
        }),
      onBatchError: () => {
        batchErrors += 1;
      },
    });

    const p = queue.enqueue({
      id: 'orphan',
      label: 'Orphan',
      calls: [{ method: 'claim_daily_faucet', args: [] }],
      coalesce: false,
    });
    queue.reset();
    rejectInFlight(new Error('Network dropped after disconnect'));
    await assert.rejects(() => p);
    assert.equal(batchErrors, 0);
  });
});

describe('3. Cairo-exact optimistic helpers (zero Sandbox tutorial leakage)', () => {
  it('computes daily faucet payout using BigInt Cairo math (S_300_trad + warmup_bounded)', () => {
    const out = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 100,
      currentStreak: 0,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0.15,
      holderMultBps: 20000,
      slots: {
        1: { id: 's1', tier: 5, projectId: 'realms', shape: 'circle' },
        2: { id: 's2', tier: 5, projectId: 'realms', shape: 'square' },
        3: null,
        4: null,
        5: null,
        6: null,
        7: null,
        8: null,
      },
    });
    // totalMultBps = 20000 + 1000 + 1500 = 22500 -> floor(300 * 22500 / 10000) = 675
    // showcase yield: 2 * 1.25 + 2 * 1.25 = 5.0 -> claimable = 5
    assert.equal(out.inkBalance, 100 + 675 + 5);
    assert.equal(out.currentStreak, 1);
    assert.equal(out.totalCheckins, 1);
    assert.equal(out.firstClaimDay, 1);
    assert.equal(out.isDailyFaucetClaimed, true);

    const wrapped = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 0,
      currentStreak: 7,
      lastClaimDay: 7,
      currentDay: 8,
      firstClaimDay: 1,
      totalCheckins: 7,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0,
      holderMultBps: 10000,
      slots: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: null },
    });
    assert.equal(wrapped.currentStreak, 1);
    assert.equal(wrapped.lastClaimDay, 8);
    assert.equal(wrapped.inkBalance, 330);

    // Late joiner Day 15 (+7000 bps): #1 warmup=1.00x, #2 active=1.70x, #11 active=1.70x, #12 expired=1.00x
    const emptySlots = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: null };
    const lj1 = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 0,
      currentStreak: 0,
      lastClaimDay: 0,
      currentDay: 15,
      firstClaimDay: 0,
      totalCheckins: 0,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0,
      holderMultBps: 10000,
      slots: emptySlots,
    });
    assert.equal(lj1.inkBalance, 330); // (1.00 + 0.10) * 300
    assert.equal(lj1.firstClaimDay, 15);
    assert.equal(lj1.totalCheckins, 1);

    const lj2 = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 0,
      currentStreak: 1,
      lastClaimDay: 15,
      currentDay: 16,
      firstClaimDay: 15,
      totalCheckins: 1,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0,
      holderMultBps: 10000,
      slots: emptySlots,
    });
    assert.equal(lj2.inkBalance, 570); // (1.70 + 0.20) * 300

    const lj11 = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 0,
      currentStreak: 1,
      lastClaimDay: 24,
      currentDay: 25,
      firstClaimDay: 15,
      totalCheckins: 10,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0,
      holderMultBps: 10000,
      slots: emptySlots,
    });
    assert.equal(lj11.inkBalance, 570); // #11 still gets +0.70x

    const lj12 = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 0,
      currentStreak: 2,
      lastClaimDay: 25,
      currentDay: 26,
      firstClaimDay: 15,
      totalCheckins: 11,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0,
      holderMultBps: 10000,
      slots: emptySlots,
    });
    assert.equal(lj12.inkBalance, 390); // #12 back to (1.00 + 0.30) * 300

    const ljCapped = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 0,
      currentStreak: 0,
      lastClaimDay: 24,
      currentDay: 25,
      firstClaimDay: 25,
      totalCheckins: 1,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0,
      holderMultBps: 16000,
      slots: emptySlots,
    });
    assert.equal(ljCapped.inkBalance, 630); // min(20000, 16000+10000)=20000 + 10% = 21000 -> 630

    const sameWeek = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 0,
      currentStreak: 1,
      lastClaimDay: 1,
      currentDay: 5,
      firstClaimDay: 1,
      totalCheckins: 1,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0,
      holderMultBps: 10000,
      slots: emptySlots,
    });
    assert.equal(sameWeek.currentStreak, 2);
    assert.equal(sameWeek.lastClaimDay, 5);

    const crossWeek = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 0,
      currentStreak: 2,
      lastClaimDay: 5,
      currentDay: 8,
      firstClaimDay: 1,
      totalCheckins: 2,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0,
      holderMultBps: 10000,
      slots: emptySlots,
    });
    assert.equal(crossWeek.currentStreak, 1);
    assert.equal(crossWeek.lastClaimDay, 8);

    const longGap = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 0,
      currentStreak: 3,
      lastClaimDay: 1,
      currentDay: 30,
      firstClaimDay: 1,
      totalCheckins: 3,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0,
      holderMultBps: 10000,
      slots: emptySlots,
    });
    assert.equal(longGap.currentStreak, 1);
    assert.equal(longGap.lastClaimDay, 30);
  });

  it('computes calendar (M-01 sequential + early_ramp), buy, inscribe, forge, open, adv & HyperLoot bias', () => {
    const lockedCal = chainStoreMod.computeOptimisticCalendarState(
      {
        inkBalance: 0,
        currentDay: 20,
        totalCheckins: 1,
        claimedCalendarDays: [],
        claimMultiplierBonus: 0,
        unopenedPacks: { explorer: 0, adventurer: 0, degen: 0 },
        traits: {},
        badges: {},
      },
      [1, 2]
    );
    assert.equal(lockedCal.inkBalance, 150); // day 1 unlocked; day 2 locked behind totalCheckins=1
    assert.deepEqual(lockedCal.claimedCalendarDays, [1]);

    const cal = chainStoreMod.computeOptimisticCalendarState(
      {
        inkBalance: 0,
        currentDay: 40,
        totalCheckins: 40,
        claimedCalendarDays: [1],
        claimMultiplierBonus: 0,
        unopenedPacks: { explorer: 0, adventurer: 0, degen: 0 },
        traits: {},
        badges: {},
      },
      [1, 2, 3, 4, 6, 8, 12, 15, 18, 40, 41]
    );
    assert.equal(cal.inkBalance, 150); // day 4 only
    assert.equal(cal.claimMultiplierBonus, 0.05); // day 2
    assert.equal(cal.unopenedPacks.adventurer, 1); // day 3
    assert.equal(cal.unopenedPacks.explorer, 2); // day 8
    assert.equal(cal.unopenedPacks.degen, 1); // day 15
    assert.equal(cal.traits.shiny, true); // day 40
    assert.equal(Object.keys(cal.badges).length, 3); // days 6, 12, 18 wildcards

    const buy = chainStoreMod.computeOptimisticBuyPacksState(
      { inkBalance: 500, unopenedPacks: { explorer: 1, adventurer: 0, degen: 0 } },
      'explorer',
      2
    );
    assert.equal(buy.inkBalance, 100); // 2 * 200
    assert.equal(buy.unopenedPacks.explorer, 3);

    assert.equal(codecMod.encodeBadgeId(5, 'hyperloot', 'circle'), 304);
    assert.equal(codecMod.biasToUint8('adventurer', { projectId: 'hyperloot' }), 12);
    assert.equal(codecMod.biasToUint8('degen', { projectId: 'hyperloot' }), 12);

    const badge = { id: 'b1', tier: 5, projectId: 'realms', shape: 'circle' };
    const insc = chainStoreMod.computeOptimisticInscribeState(
      { inkBalance: 50, badges: { b1: badge }, slots: { 1: null }, unseenBadgeIds: ['b1'] },
      1,
      badge
    );
    assert.equal(insc.inkBalance, 40);
    assert.equal(insc.slots[1].id, 'b1');
    assert.equal(insc.badges.b1, undefined);
    assert.equal(insc.stagedSlotId, null);

    const b2 = { id: 'b2', tier: 4, projectId: 'realms', shape: 'circle' };
    const b3 = { id: 'b3', tier: 4, projectId: 'realms', shape: 'circle' };
    const b4 = { id: 'b4', tier: 4, projectId: 'realms', shape: 'circle' };
    const forgedOut = { id: 'out1', tier: 3, projectId: 'realms', shape: 'circle' };
    const forge = chainStoreMod.computeOptimisticForgeState(
      { inkBalance: 200, badges: { b2, b3, b4 } },
      [[b2, b3, b4]],
      [forgedOut]
    );
    assert.equal(forge.inkBalance, 90); // T4->T3 costs 110
    assert.deepEqual(Object.keys(forge.badges), ['out1']);

    const adv = chainStoreMod.computeOptimisticAdvanceDaysState({ currentDay: 48 }, 5);
    assert.equal(adv.currentDay, 50);
    assert.equal(adv.isDailyFaucetClaimed, false);
  });

  it('hydrateFromChain preserves staged selection and stable badge references on matching multiset', () => {
    const bA = { id: 'local-a', tier: 5, projectId: 'realms', shape: 'circle' };
    showcaseStoreMod.useShowcaseStore.setState({
      badges: { 'local-a': bA },
      stagedSlotId: 2,
      stagedBadgeId: 'local-a',
    });

    showcaseStoreMod.useShowcaseStore.getState().hydrateFromChain(
      {
        inkBalance: 300,
        badges: { 'onchain-0-0': { id: 'onchain-0-0', tier: 5, projectId: 'realms', shape: 'circle' } },
      },
      { preserveSelection: true, preserveStableBadges: true }
    );

    const after = showcaseStoreMod.useShowcaseStore.getState();
    assert.equal(after.inkBalance, 300);
    assert.equal(after.stagedSlotId, 2);
    assert.equal(after.stagedBadgeId, 'local-a');
    assert.ok(after.badges['local-a']);
  });
});

describe('4. Live read-only AVNU Sepolia Paymaster multicall policy probe', () => {
  it('checks AVNU accepts LootShowcase 2-call multicall (no tx broadcast, ephemeral key)', async () => {
    const liveApiKey = readEnvLocalKey('VITE_AVNU_PAYMASTER_API_KEY');
    if (!liveApiKey) {
      console.log('Skipping live AVNU probe: VITE_AVNU_PAYMASTER_API_KEY not set in .env.local');
      return;
    }

    const paymaster = new PaymasterRpc({
      nodeUrl: cfgMod.STARKNET_CONFIG.paymasterUrl,
      headers: { 'x-paymaster-api-key': liveApiKey },
    });

    const available = await paymaster.isAvailable();
    assert.equal(available, true);

    const privKeyBytes = ec.starkCurve.utils.randomPrivateKey();
    const privKey = '0x' + Buffer.from(privKeyBytes).toString('hex');
    const pubKey = ec.starkCurve.getStarkKey(privKey);
    const addr = hash.calculateContractAddressFromHash(
      pubKey,
      cfgMod.STARKNET_CONFIG.ozAccountClassHash,
      CallData.compile({ publicKey: pubKey }),
      0
    );

    const contractAddr = cfgMod.STARKNET_CONFIG.contractAddress;
    const deploymentData = {
      address: addr,
      class_hash: cfgMod.STARKNET_CONFIG.ozAccountClassHash,
      salt: pubKey,
      calldata: [pubKey],
      version: 1,
    };

    const probeMulticall = async (label, calls) => {
      try {
        const res = await paymaster.buildTransaction(
          {
            type: 'deploy_and_invoke',
            invoke: { userAddress: addr, calls },
            deployment: deploymentData,
          },
          { version: '0x1', feeMode: { mode: 'sponsored' } }
        );
        console.log(`AVNU live probe [${label}]: BUILD OK (${res.type})`);
        return { ok: true, status: 'built' };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isContractRevert = /insufficient ink|already claimed|calendar day locked|transaction execution error/i.test(msg);
        const isPolicyReject = /not allowed|policy|unauthorized|forbidden|quota|rate.?limit|invalid api/i.test(msg);
        console.log(`AVNU live probe [${label}]: ${isContractRevert ? 'SIMULATED CONTRACT REVERT (POLICY OK)' : 'ERR'} -> ${msg.slice(0, 140)}`);
        if (isPolicyReject && !isContractRevert) {
          throw err;
        }
        return { ok: isContractRevert, status: isContractRevert ? 'reverted' : 'other' };
      }
    };

    // 1. Deterministic 2-call multicall: claim_daily_faucet + claim_calendar_day(1)
    const r1 = await probeMulticall('faucet+cal1', [
      { contractAddress: contractAddr, entrypoint: 'claim_daily_faucet', calldata: [] },
      { contractAddress: contractAddr, entrypoint: 'claim_calendar_day', calldata: ['1'] },
    ]);
    assert.equal(r1.ok, true, 'Expected AVNU to allow [claim_daily_faucet, claim_calendar_day]');

    // 2. Quick Buy & Open 2-call multicall (detect pre- vs post-Chunk-2 live deployment)
    const openEntrypoint = cfgMod.STARKNET_CONFIG.vrfPublicKeyX
      ? 'commit_open_packs'
      : 'open_packs_batch';
    const r2 = await probeMulticall(`buy+${openEntrypoint}`, [
      { contractAddress: contractAddr, entrypoint: 'buy_packs', calldata: ['0', '1'] },
      { contractAddress: contractAddr, entrypoint: openEntrypoint, calldata: ['0', '1', '255'] },
    ]);
    assert.equal(r2.ok, true, `Expected AVNU policy to allow [buy_packs, ${openEntrypoint}]`);

    // 3. Full 4-call atomic onboarding burst
    const r3 = await probeMulticall(`faucet+cal1+buy+${openEntrypoint}`, [
      { contractAddress: contractAddr, entrypoint: 'claim_daily_faucet', calldata: [] },
      { contractAddress: contractAddr, entrypoint: 'claim_calendar_day', calldata: ['1'] },
      { contractAddress: contractAddr, entrypoint: 'buy_packs', calldata: ['0', '1'] },
      { contractAddress: contractAddr, entrypoint: openEntrypoint, calldata: ['0', '1', '255'] },
    ]);
    assert.equal(r3.ok, true, `Expected AVNU policy to allow 4-call [faucet, cal1, buy, ${openEntrypoint}]`);
  });
});

describe('5. ECVRF parity (TS <-> Server <-> Cairo pinned vector) & reveal handler', () => {
  const VEC = {
    sk: '0x123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdf0',
    pk_x: '0x55250c2e64771e60858b018ae0d8b98a324e2206bf597c9b3bc98cc0197dfbe',
    pk_y: '0x64ba606acd0aea10780508b5890d561ec8269498ae667a11d6358cf77d9406d',
    contract: '0x045f60fab9d6885422ea8944eeca5ece4f13e56394cb168ce8e7001bf29920b9',
    player: '0x123456',
    chainId: 'SN_SEPOLIA',
    payloadHash: '0x5618508bb1f454d857672e72253852e93ca64c0a2d45084c9650b970f76ed80',
    msgHash: '0x6f6997dd90005f647811ce9a7ac085c568dda132d5b77e71de29d1a67fbab25',
    h2cCounter: 1,
    h_x: '0x3577a0f6ec33f5094ab0d07010941c4d500f9cec4aa4183f0d5ac7ba5d99b33',
    h_y: '0x1f7ded5489a914b4ba51df64052f942af37d4cc246119458de18b1dac3626ae',
    gamma_x: '0x2e9a530b933c6f4c82e4dbdb8bdd3aeed81e89f1e4f3bedd6a30ac5da67086c',
    gamma_y: '0x35d9aa4f65441fbb8fa25ae0f382e4aade640f286ceff4c8c788beb04fde4af',
    c: '0x562abba7f9c1eb04576f49df84e1b107615220feba8a65ff0aa8f43664c7e5e',
    s: '0x1833bfee35643d41df237c13c19985a29fc8a2209cec1ebd9c3848f7772ec9b',
    output: '0x107d3df50208a0d4c307df50c2ba76cef35416de441948e97e0393f88c499e8',
  };

  it('matches pinned Cairo vector bit-for-bit across vrf.ts and server/vrfSigner.mjs', () => {
    const pkClient = vrfMod.getVrfPublicKey(VEC.sk);
    const pkServer = vrfServer.getVrfPublicKey(VEC.sk);
    assert.equal(pkClient.xHex, VEC.pk_x);
    assert.equal(pkClient.yHex, VEC.pk_y);
    assert.equal(pkServer.xHex, VEC.pk_x);
    assert.equal(pkServer.yHex, VEC.pk_y);

    const payloadClient = vrfMod.computePackPayloadHash({ packType: 2, count: 1, bias: 7, baseNonce: 0 });
    const payloadServer = vrfServer.computePackPayloadHash({ packType: 2, count: 1, bias: 7, baseNonce: 0 });
    assert.equal('0x' + payloadClient.toString(16), VEC.payloadHash);
    assert.equal('0x' + payloadServer.toString(16), VEC.payloadHash);

    const msgClient = vrfMod.computeVrfInputHash({
      contractAddress: VEC.contract,
      chainId: VEC.chainId,
      player: VEC.player,
      kind: 'pack',
      commitId: 1,
      commitBlock: 42000,
      payloadHash: payloadClient,
    });
    const msgServer = vrfServer.computeVrfInputHash({
      contractAddress: VEC.contract,
      chainId: VEC.chainId,
      player: VEC.player,
      kind: 'pack',
      commitId: 1,
      commitBlock: 42000,
      payloadHash: payloadServer,
    });
    assert.equal('0x' + msgClient.toString(16), VEC.msgHash);
    assert.equal('0x' + msgServer.toString(16), VEC.msgHash);

    const hClient = vrfMod.hashToCurve(msgClient);
    const hServer = vrfServer.hashToCurve(msgServer);
    assert.equal(hClient.counter, VEC.h2cCounter);
    assert.equal(hServer.counter, VEC.h2cCounter);
    assert.equal('0x' + hClient.x.toString(16), VEC.h_x);
    assert.equal('0x' + hClient.y.toString(16), VEC.h_y);
    assert.equal('0x' + hServer.x.toString(16), VEC.h_x);
    assert.equal('0x' + hServer.y.toString(16), VEC.h_y);

    const resClient = vrfMod.proveEcvrf(VEC.sk, msgClient);
    const resServer = vrfServer.proveEcvrf(VEC.sk, msgServer);
    assert.deepEqual(resClient.proof, {
      gamma_x: VEC.gamma_x,
      gamma_y: VEC.gamma_y,
      c: VEC.c,
      s: VEC.s,
    });
    assert.deepEqual(resServer.proof, resClient.proof);
    assert.equal(resClient.output, VEC.output);
    assert.equal(resServer.output, VEC.output);

    assert.deepEqual(
      vrfMod.verifyEcvrfProof({ pkX: VEC.pk_x, pkY: VEC.pk_y, msgHash: msgClient, proof: resClient.proof }),
      { valid: true, output: VEC.output }
    );
    assert.deepEqual(
      vrfServer.verifyEcvrfProof({ pkX: VEC.pk_x, pkY: VEC.pk_y, msgHash: msgServer, proof: resServer.proof }),
      { valid: true, output: VEC.output }
    );

    // Tamper checks
    assert.equal(
      vrfMod.verifyEcvrfProof({
        pkX: VEC.pk_x,
        pkY: VEC.pk_y,
        msgHash: msgClient,
        proof: { ...resClient.proof, c: '0x1' },
      }).valid,
      false
    );
    assert.equal(
      vrfMod.verifyEcvrfProof({
        pkX: VEC.pk_x,
        pkY: VEC.pk_y,
        msgHash: msgClient,
        proof: { ...resClient.proof, s: '0x1' },
      }).valid,
      false
    );
    assert.equal(
      vrfMod.verifyEcvrfProof({
        pkX: VEC.pk_x,
        pkY: VEC.pk_y,
        msgHash: msgClient,
        proof: { ...resClient.proof, gamma_x: '0x1', gamma_y: '0x1' },
      }).valid,
      false
    );
    assert.equal(
      vrfMod.verifyEcvrfProof({
        pkX: VEC.pk_x,
        pkY: VEC.pk_y,
        msgHash: '0x1234',
        proof: resClient.proof,
      }).valid,
      false
    );

    // Forge payload hash parity
    const recipes = [
      [256, 256, 257],
      [192, 192, 323],
    ];
    assert.equal(
      vrfMod.computeForgePayloadHash({ baseNonce: '42', recipes }),
      vrfServer.computeForgePayloadHash({ baseNonce: '42', recipes })
    );
  });

  it('handleVrfRevealRequest enforces secret presence, input validation, and active commit check', async () => {
    const missingKey = await vrfServer.handleVrfRevealRequest({
      player: VEC.player,
      kind: 'pack',
      contractAddress: VEC.contract,
      rpcUrl: 'https://unused.invalid',
      secretKey: '',
    });
    assert.equal(missingKey.status, 503);

    const badKind = await vrfServer.handleVrfRevealRequest({
      player: VEC.player,
      kind: 'lottery',
      contractAddress: VEC.contract,
      rpcUrl: 'https://unused.invalid',
      secretKey: VEC.sk,
    });
    assert.equal(badKind.status, 400);

    const mismatch = await vrfServer.handleVrfRevealRequest({
      player: VEC.player,
      kind: 'pack',
      contractAddress: '0x9999',
      allowedContractAddress: VEC.contract,
      rpcUrl: 'https://unused.invalid',
      secretKey: VEC.sk,
    });
    assert.equal(mismatch.status, 400);

    const noCommit = await vrfServer.handleVrfRevealRequest({
      player: VEC.player,
      kind: 'pack',
      contractAddress: VEC.contract,
      allowedContractAddress: VEC.contract,
      rpcUrl: 'https://unused.invalid',
      secretKey: VEC.sk,
      fetchCommit: async () => null,
    });
    assert.equal(noCommit.status, 404);

    const packOk = await vrfServer.handleVrfRevealRequest({
      player: VEC.player,
      kind: 'pack',
      contractAddress: VEC.contract,
      allowedContractAddress: VEC.contract,
      rpcUrl: 'https://unused.invalid',
      chainId: VEC.chainId,
      secretKey: VEC.sk,
      fetchCommit: async () => ({
        kind: 'pack',
        commitId: '1',
        commitBlock: 42000,
        packType: 2,
        count: 1,
        bias: 7,
        baseNonce: 0,
      }),
    });
    assert.equal(packOk.status, 200);
    assert.equal(packOk.body.msgHash, VEC.msgHash);
    assert.deepEqual(packOk.body.proof, {
      gamma_x: VEC.gamma_x,
      gamma_y: VEC.gamma_y,
      c: VEC.c,
      s: VEC.s,
    });
    assert.equal(packOk.body.output, VEC.output);
  });
});

describe('6. BadgeSwap multi-contract routing & WantRule parity', () => {
  it('routes [LootShowcase.set_approval_for_all, BadgeSwap.create_order] to distinct contract addresses', async () => {
    const populatedTargets = [];
    const executedCalls = [];
    await withPatchedPrototypes(
      [
        [
          Contract.prototype,
          'populate',
          function (entrypoint, calldata) {
            const addr = this.address;
            populatedTargets.push({ address: addr, entrypoint, calldata });
            return { contractAddress: addr, entrypoint, calldata: Array.isArray(calldata) ? calldata : [] };
          },
        ],
        [
          Account.prototype,
          'executePaymasterTransaction',
          async (calls) => {
            executedCalls.push(...calls);
            return { transaction_hash: '0xswap_multi_tx' };
          },
        ],
        [
          RpcProvider.prototype,
          'waitForTransaction',
          async () => ({ execution_status: 'SUCCEEDED', finality_status: 'PRE_CONFIRMED' }),
        ],
      ],
      async () => {
        const calls = [
          adapter.buildSetApprovalForAllCall(cfgMod.STARKNET_CONFIG.badgeSwapAddress, true),
          adapter.buildCreateSwapOrderCall({
            taker: '0x0',
            offerBadgeId: 256,
            offerQty: 1,
            wantQty: 1,
            wantRules: [{ tier: 5, project: 0, shape: swapMod.ANY_FILTER }],
            durationSecs: 3600,
          }),
        ];
        const res = await adapter.executeContractCalls({
          starknetAddress: TEST_SESSION_ADDR,
          sessionPrivateKey: TEST_SESSION_PRIV,
          calls,
          execOpts: { usePaymaster: true, isSessionDeployed: true },
        });
        assert.equal(res.txHash, '0xswap_multi_tx');
        assert.equal(executedCalls.length, 2);
        assert.equal(
          BigInt(executedCalls[0].contractAddress),
          BigInt(cfgMod.STARKNET_CONFIG.contractAddress)
        );
        assert.equal(executedCalls[0].entrypoint, 'set_approval_for_all');
        assert.equal(
          BigInt(executedCalls[1].contractAddress),
          BigInt(cfgMod.STARKNET_CONFIG.badgeSwapAddress)
        );
        assert.equal(executedCalls[1].entrypoint, 'create_order');
      }
    );
  });

  it('matches Cairo WantRule wildcard & synergy semantics exactly', () => {
    const t3RealmsCircle = codecMod.encodeBadgeId(3, 'realms', 'circle');
    const t3RealmsSquare = codecMod.encodeBadgeId(3, 'realms', 'square');
    const t3TreasureCircle = codecMod.encodeBadgeId(3, 'treasure', 'circle');
    const t3Wildcard = codecMod.encodeBadgeId(3, 'wildcard', 'wildcard');
    const t4Wildcard = codecMod.encodeBadgeId(4, 'wildcard', 'wildcard');

    assert.equal(
      swapMod.validateWantRule({ tier: 3, project: 16, shape: 0 }).valid,
      false
    );
    assert.equal(
      swapMod.validateWantRule({ tier: 3, project: 0, shape: 4 }).valid,
      false
    );
    assert.equal(
      swapMod.validateWantRule({ tier: 3, project: 16, shape: 4 }).valid,
      true
    );

    const projRule = { tier: 3, project: 0, shape: 255 };
    assert.equal(swapMod.badgeMatchesWantRule(t3RealmsCircle, projRule), true);
    assert.equal(swapMod.badgeMatchesWantRule(t3RealmsSquare, projRule), true);
    assert.equal(swapMod.badgeMatchesWantRule(t3TreasureCircle, projRule), false);
    assert.equal(swapMod.badgeMatchesWantRule(t3Wildcard, projRule), false);

    const shapeRule = { tier: 3, project: 255, shape: 0 };
    assert.equal(swapMod.badgeMatchesWantRule(t3RealmsCircle, shapeRule), true);
    assert.equal(swapMod.badgeMatchesWantRule(t3TreasureCircle, shapeRule), true);
    assert.equal(swapMod.badgeMatchesWantRule(t3Wildcard, shapeRule), false);

    const tierWcRule = { tier: 3, project: 16, shape: 4 };
    assert.equal(swapMod.badgeMatchesWantRule(t3Wildcard, tierWcRule), true);
    assert.equal(swapMod.badgeMatchesWantRule(t4Wildcard, tierWcRule), false);
    assert.equal(swapMod.badgeMatchesWantRule(t3RealmsCircle, tierWcRule), false);

    const tierOnly = { tier: 3, project: 255, shape: 255 };
    assert.equal(swapMod.badgeMatchesWantRule(t3RealmsCircle, tierOnly), true);
    assert.equal(swapMod.badgeMatchesWantRule(t3Wildcard, tierOnly), true);
  });
});
