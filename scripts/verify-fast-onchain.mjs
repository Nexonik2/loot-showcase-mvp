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
          () => [{ PacksOpened: { badge_ids: [0, 1, 2, 3, 4] } }],
        ],
      ],
      async () => {
        const quickRes = await adapter.executeQuickBuyAndOpen(
          TEST_SESSION_ADDR,
          TEST_SESSION_PRIV,
          'explorer',
          1,
          undefined,
          { usePaymaster: true, isSessionDeployed: true }
        );
        assert.equal(quickRes.badges.length, 5);
        assert.equal(sent[0].calls.length, 2);
        assert.equal(sent[0].calls[0].entrypoint, 'buy_packs');
        assert.equal(sent[0].calls[1].entrypoint, 'open_packs_batch');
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

  it('fuses queued buy_packs + open_packs_batch barrier into 1 immediate atomic multicall', async () => {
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
      id: 'open',
      label: 'Open 1x',
      calls: [{ method: 'open_packs_batch', args: [0, 1, 255] }],
      coalesce: false,
    });
    await Promise.all([p1, p2]);
    const elapsed = Date.now() - t0;

    assert.deepEqual(batches, [['buy_packs', 'open_packs_batch']]);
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
  it('computes daily faucet payout using BigInt Cairo math', () => {
    const out = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 100,
      currentStreak: 0,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0.15,
      holderMultBps: 25000,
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
    // totalMultBps = 25000 + 1000 + 1500 = 27500 -> floor(150 * 27500 / 10000) = 412
    // showcase yield: 2 * 1.25 + 2 * 1.25 = 5.0 -> claimable = 5
    assert.equal(out.inkBalance, 100 + 412 + 5);
    assert.equal(out.currentStreak, 1);
    assert.equal(out.isDailyFaucetClaimed, true);

    const wrapped = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 0,
      currentStreak: 7,
      lastClaimDay: 7,
      currentDay: 8,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0,
      holderMultBps: 10000,
      slots: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: null },
    });
    assert.equal(wrapped.currentStreak, 1);
    assert.equal(wrapped.lastClaimDay, 8);
    assert.equal(wrapped.inkBalance, 165);

    const sameWeek = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 0,
      currentStreak: 1,
      lastClaimDay: 1,
      currentDay: 5,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0,
      holderMultBps: 10000,
      slots: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: null },
    });
    assert.equal(sameWeek.currentStreak, 2);
    assert.equal(sameWeek.lastClaimDay, 5);

    const crossWeek = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 0,
      currentStreak: 2,
      lastClaimDay: 5,
      currentDay: 8,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0,
      holderMultBps: 10000,
      slots: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: null },
    });
    assert.equal(crossWeek.currentStreak, 1);
    assert.equal(crossWeek.lastClaimDay, 8);

    const longGap = chainStoreMod.computeOptimisticFaucetState({
      inkBalance: 0,
      currentStreak: 3,
      lastClaimDay: 1,
      currentDay: 30,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0,
      holderMultBps: 10000,
      slots: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: null },
    });
    assert.equal(longGap.currentStreak, 1);
    assert.equal(longGap.lastClaimDay, 30);
  });

  it('computes calendar, buy, inscribe, forge, open, and advance states without tutorial bonuses', () => {
    const cal = chainStoreMod.computeOptimisticCalendarState(
      {
        inkBalance: 0,
        currentDay: 40,
        claimedCalendarDays: [1],
        claimMultiplierBonus: 0,
        unopenedPacks: { explorer: 0, adventurer: 0, degen: 0 },
        traits: {},
        badges: {},
      },
      [1, 2, 3, 6, 12, 18, 30, 33, 36, 40, 41]
    );
    assert.equal(cal.inkBalance, 150); // day 2 only
    assert.equal(cal.claimMultiplierBonus, 0.05); // day 3
    assert.equal(cal.unopenedPacks.adventurer, 1); // day 6
    assert.equal(cal.unopenedPacks.explorer, 2); // day 18
    assert.equal(cal.unopenedPacks.degen, 1); // day 33
    assert.equal(cal.traits.shiny, true); // day 40
    assert.equal(Object.keys(cal.badges).length, 3); // days 12, 30, 36 wildcards

    const buy = chainStoreMod.computeOptimisticBuyPacksState(
      { inkBalance: 500, unopenedPacks: { explorer: 1, adventurer: 0, degen: 0 } },
      'explorer',
      2
    );
    assert.equal(buy.inkBalance, 200);
    assert.equal(buy.unopenedPacks.explorer, 3);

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

    // 2. Quick Buy & Open 2-call multicall: buy_packs(0, 1) + open_packs_batch(0, 1, 255)
    // On a fresh 0-INK ephemeral account, simulation reverts at contract level with "Insufficient INK" (policy allowed).
    const r2 = await probeMulticall('buy+open', [
      { contractAddress: contractAddr, entrypoint: 'buy_packs', calldata: ['0', '1'] },
      { contractAddress: contractAddr, entrypoint: 'open_packs_batch', calldata: ['0', '1', '255'] },
    ]);
    assert.equal(r2.ok, true, 'Expected AVNU policy to allow [buy_packs, open_packs_batch]');

    // 3. Full 4-call atomic onboarding burst: faucet + cal1 + buy_packs + open_packs_batch
    const r3 = await probeMulticall('faucet+cal1+buy+open', [
      { contractAddress: contractAddr, entrypoint: 'claim_daily_faucet', calldata: [] },
      { contractAddress: contractAddr, entrypoint: 'claim_calendar_day', calldata: ['1'] },
      { contractAddress: contractAddr, entrypoint: 'buy_packs', calldata: ['0', '1'] },
      { contractAddress: contractAddr, entrypoint: 'open_packs_batch', calldata: ['0', '1', '255'] },
    ]);
    assert.equal(r3.ok, true, 'Expected AVNU policy to allow 4-call [faucet, cal1, buy, open]');
  });
});
