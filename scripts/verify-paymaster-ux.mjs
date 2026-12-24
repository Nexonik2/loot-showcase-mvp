#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Account, Contract, RpcError, RpcProvider, ec } from 'starknet';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const TEST_SESSION_PRIV = '0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_SESSION_ADDR = '0x045f60fab9d6885422ea8944eeca5ece4f13e56394cb168ce8e7001bf29920b9';
const DETERMINISTIC_EOA_RE = /Non-EOA or smart-contract wallet signature detected/i;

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

async function createViteSsrServer(envOverrides = {}) {
  const previousEnv = {};
  for (const [key, value] of Object.entries(envOverrides)) {
    previousEnv[key] = Object.prototype.hasOwnProperty.call(process.env, key)
      ? process.env[key]
      : undefined;
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  try {
    return await createServer({
      root: ROOT_DIR,
      configFile: path.join(ROOT_DIR, 'vite.config.ts'),
      envDir: false,
      server: { middlewareMode: true, hmr: false },
      appType: 'custom',
      logLevel: 'silent',
      optimizeDeps: { noDiscovery: true },
    });
  } finally {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

function makeHex65(r, s, vByte) {
  const rHex = r.toString(16).padStart(64, '0');
  const sHex = s.toString(16).padStart(64, '0');
  const vHex = vByte.toString(16).padStart(2, '0');
  return `0x${rHex}${sHex}${vHex}`;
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

  return Promise.resolve()
    .then(fn)
    .finally(restore);
}

installStoragePolyfills();

const unconfiguredServer = await createViteSsrServer({
  VITE_AVNU_PAYMASTER_API_KEY: '',
  VITE_AVNU_PAYMASTER_URL: '',
});

const configuredServer = await createViteSsrServer({
  VITE_AVNU_PAYMASTER_API_KEY: 'avnu-test-key-xyz',
  VITE_AVNU_PAYMASTER_URL: 'https://custom.paymaster.avnu.test',
});

after(async () => {
  await Promise.all([unconfiguredServer.close(), configuredServer.close()]);
});

describe('1. config.ts — Paymaster env config & pure option builders', async () => {
  const cfgUnconfigured = await unconfiguredServer.ssrLoadModule('/src/lib/starknet/config.ts');
  const cfgConfigured = await configuredServer.ssrLoadModule('/src/lib/starknet/config.ts');

  it('exposes default AVNU Sepolia URL and 0.15 STRK low-gas threshold', () => {
    assert.equal(cfgUnconfigured.STARKNET_CONFIG.paymasterUrl, 'https://sepolia.paymaster.avnu.fi');
    assert.equal(cfgUnconfigured.STARKNET_CONFIG.LOW_GAS_THRESHOLD_WEI, 150_000_000_000_000_000n);
  });

  it('evaluates isPaymasterConfigured for empty, whitespace, and valid keys', () => {
    assert.equal(cfgUnconfigured.isPaymasterConfigured(''), false);
    assert.equal(cfgUnconfigured.isPaymasterConfigured('   \t '), false);
    assert.equal(cfgUnconfigured.isPaymasterConfigured('avnu_live_key'), true);
    assert.equal(cfgUnconfigured.isPaymasterConfigured('  avnu_live_key  '), true);
  });

  it('builds PaymasterRpcOptions with x-paymaster-api-key header or returns null when unconfigured', () => {
    assert.equal(cfgUnconfigured.buildPaymasterRpcOptions(undefined, ''), null);
    assert.equal(
      cfgUnconfigured.buildPaymasterRpcOptions('https://custom.paymaster.test', '   '),
      null
    );

    assert.deepEqual(cfgUnconfigured.buildPaymasterRpcOptions(undefined, 'test-key-123'), {
      nodeUrl: 'https://sepolia.paymaster.avnu.fi',
      headers: { 'x-paymaster-api-key': 'test-key-123' },
    });

    assert.deepEqual(
      cfgUnconfigured.buildPaymasterRpcOptions('https://custom.paymaster.test', '  trimmed-key  '),
      {
        nodeUrl: 'https://custom.paymaster.test',
        headers: { 'x-paymaster-api-key': 'trimmed-key' },
      }
    );
  });

  it('returns null from getPaymasterRpc() when API key is missing and PaymasterRpc when configured', () => {
    assert.equal(cfgUnconfigured.isPaymasterConfigured(), false);
    assert.equal(cfgUnconfigured.getPaymasterRpc(), null);

    assert.equal(
      cfgConfigured.STARKNET_CONFIG.paymasterUrl,
      'https://custom.paymaster.avnu.test'
    );
    assert.equal(cfgConfigured.isPaymasterConfigured(), true);
    const rpc = cfgConfigured.getPaymasterRpc();
    assert.ok(rpc !== null && typeof rpc === 'object');
    assert.equal(typeof rpc.isAvailable, 'function');
    assert.equal(typeof rpc.executeTransaction, 'function');
  });
});

describe('2. onchainAdapter.ts — Paymaster details, error classification & execution routing', async () => {
  const cfgMod = await configuredServer.ssrLoadModule('/src/lib/starknet/config.ts');
  const adapter = await configuredServer.ssrLoadModule('/src/lib/starknet/onchainAdapter.ts');

  it('buildSessionDeploymentData returns deterministic OZ account deployment payload', () => {
    const expectedPubKey = ec.starkCurve.getStarkKey(TEST_SESSION_PRIV);
    const data = adapter.buildSessionDeploymentData(TEST_SESSION_ADDR, TEST_SESSION_PRIV);

    assert.deepEqual(data, {
      address: TEST_SESSION_ADDR,
      class_hash: cfgMod.STARKNET_CONFIG.ozAccountClassHash,
      salt: expectedPubKey,
      calldata: [expectedPubKey],
      version: 1,
    });
  });

  it('buildPaymasterDetails includes deploymentData only when !isSessionDeployed', () => {
    const undeployedDetails = adapter.buildPaymasterDetails({
      starknetAddress: TEST_SESSION_ADDR,
      sessionPrivateKey: TEST_SESSION_PRIV,
      isSessionDeployed: false,
    });
    assert.deepEqual(undeployedDetails.feeMode, { mode: 'sponsored' });
    assert.deepEqual(
      undeployedDetails.deploymentData,
      adapter.buildSessionDeploymentData(TEST_SESSION_ADDR, TEST_SESSION_PRIV)
    );

    const deployedDetails = adapter.buildPaymasterDetails({
      starknetAddress: TEST_SESSION_ADDR,
      sessionPrivateKey: TEST_SESSION_PRIV,
      isSessionDeployed: true,
    });
    assert.deepEqual(deployedDetails.feeMode, { mode: 'sponsored' });
    assert.equal(deployedDetails.deploymentData, undefined);
  });

  it('rejects fallback for RpcError 151/40 and contract/user reverts', () => {
    const hugeParams = { transaction: { calldata: ['0x1'.repeat(500)] } };

    const rpc151 = new RpcError(
      { code: 151, message: 'Transaction execution error', data: { execution_error: 'Already claimed' } },
      'paymaster_buildTransaction',
      hugeParams
    );
    const rpc40 = new RpcError(
      { code: 40, message: 'Contract error', data: { revert_error: 'Execution reverted' } },
      'paymaster_executeTransaction',
      hugeParams
    );

    assert.equal(adapter.isPaymasterFallbackEligibleError(rpc151), false);
    assert.equal(adapter.isPaymasterFallbackEligibleError(rpc40), false);

    const nonEligibleMessages = [
      'Transaction execution error in contract',
      'Already claimed daily faucet',
      'Execution reverted: Insufficient INK',
      'execute_from_outside failed',
      'Already aligned wallet',
      'Season ended',
      'Not in Merkle allowlist',
      'Invalid signature',
    ];
    for (const msg of nonEligibleMessages) {
      assert.equal(
        adapter.isPaymasterFallbackEligibleError(new Error(msg)),
        false,
        `Expected non-eligible for: ${msg}`
      );
    }
  });

  it('allows fallback for AVNU quota/policy/auth/rate-limit errors with concise reason', () => {
    const hugeParams = { calls: [{ calldata: ['0xdeadbeef'.repeat(300)] }] };
    const rpcQuota = new RpcError(
      { code: -32000, message: 'Sponsorship quota exceeded for this API key' },
      'paymaster_buildTransaction',
      hugeParams
    );

    assert.equal(adapter.isPaymasterFallbackEligibleError(rpcQuota), true);
    const reason = adapter.extractPaymasterErrorReason(rpcQuota);
    assert.match(reason, /quota/i);
    assert.ok(!reason.includes('0xdeadbeef'), 'Reason must not dump raw request params');
    assert.ok(reason.length <= 180, `Expected concise reason, got length ${reason.length}`);

    const eligibleMessages = [
      'HTTP 429 Too Many Requests: rate limit exceeded',
      'HTTP 401 Unauthorized: invalid x-paymaster-api-key',
      'HTTP 403 Forbidden: sponsorship policy rejected call',
      'Paymaster service unavailable',
      'Failed to fetch',
    ];
    for (const msg of eligibleMessages) {
      assert.equal(
        adapter.isPaymasterFallbackEligibleError(new Error(msg)),
        true,
        `Expected fallback-eligible for: ${msg}`
      );
      assert.ok(adapter.extractPaymasterErrorReason(new Error(msg)).length > 0);
    }
  });

  it('routes deployStarknetSessionAccount through PaymasterRpc when sponsored', async () => {
    const paymasterCalls = [];
    let deployAccountCalled = false;

    await withPatchedPrototypes(
      [
        [
          Account.prototype,
          'executePaymasterTransaction',
          async function mockExec(calls, details) {
            paymasterCalls.push({ calls, details });
            return { transaction_hash: '0xpaymaster_deploy' };
          },
        ],
        [
          Account.prototype,
          'deployAccount',
          async function mockDeploy() {
            deployAccountCalled = true;
            return { transaction_hash: '0xself_deploy' };
          },
        ],
        [
          RpcProvider.prototype,
          'waitForTransaction',
          async () => ({ execution_status: 'SUCCEEDED' }),
        ],
      ],
      async () => {
        const res = await adapter.deployStarknetSessionAccount(
          TEST_SESSION_PRIV,
          TEST_SESSION_ADDR,
          { usePaymaster: true }
        );
        assert.equal(res.txHash, '0xpaymaster_deploy');
        assert.equal(res.deployedInTx, true);
        assert.equal(deployAccountCalled, false);
        assert.equal(paymasterCalls.length, 1);
        assert.deepEqual(paymasterCalls[0].calls, []);
        assert.deepEqual(paymasterCalls[0].details.feeMode, { mode: 'sponsored' });
        assert.equal(paymasterCalls[0].details.deploymentData.address, TEST_SESSION_ADDR);
      }
    );
  });

  it('routes undeployed and deployed writes via deploy_and_invoke vs invoke', async () => {
    const paymasterCalls = [];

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
            paymasterCalls.push({ calls, details });
            return { transaction_hash: `0xtx_${paymasterCalls.length}` };
          },
        ],
        [
          RpcProvider.prototype,
          'waitForTransaction',
          async () => ({ execution_status: 'SUCCEEDED' }),
        ],
      ],
      async () => {
        const firstRes = await adapter.executeClaimDailyFaucet(
          TEST_SESSION_ADDR,
          TEST_SESSION_PRIV,
          { usePaymaster: true, isSessionDeployed: false }
        );
        assert.equal(firstRes.txHash, '0xtx_1');
        assert.equal(firstRes.deployedInTx, true);
        assert.equal(paymasterCalls[0].calls.length, 1);
        assert.equal(paymasterCalls[0].calls[0].entrypoint, 'claim_daily_faucet');
        assert.ok(paymasterCalls[0].details.deploymentData !== undefined);

        const secondRes = await adapter.executeClaimDailyFaucet(
          TEST_SESSION_ADDR,
          TEST_SESSION_PRIV,
          { usePaymaster: true, isSessionDeployed: true }
        );
        assert.equal(secondRes.txHash, '0xtx_2');
        assert.equal(secondRes.deployedInTx, false);
        assert.equal(paymasterCalls[1].calls.length, 1);
        assert.equal(paymasterCalls[1].details.deploymentData, undefined);
      }
    );
  });

  it('falls back to Self-Funded STRK on AVNU quota rejection and tracks partial deploy', async () => {
    let deployCalls = 0;
    let invokeCalls = 0;

    await withPatchedPrototypes(
      [
        [
          Contract.prototype,
          'populate',
          (entrypoint) => ({
            contractAddress: cfgMod.STARKNET_CONFIG.contractAddress,
            entrypoint,
            calldata: [],
          }),
        ],
        [
          Account.prototype,
          'executePaymasterTransaction',
          async () => {
            throw new RpcError(
              { code: -32000, message: 'AVNU quota exceeded' },
              'paymaster_buildTransaction',
              {}
            );
          },
        ],
        [
          RpcProvider.prototype,
          'getClassHashAt',
          async () => {
            throw new Error('ContractNotFound');
          },
        ],
        [
          RpcProvider.prototype,
          'callContract',
          async () => ['500000000000000000', '0'], // 0.5 STRK
        ],
        [
          Account.prototype,
          'deployAccount',
          async () => {
            deployCalls += 1;
            return { transaction_hash: '0xfallback_deploy' };
          },
        ],
        [
          Contract.prototype,
          'invoke',
          async () => {
            invokeCalls += 1;
            return { transaction_hash: '0xfallback_invoke' };
          },
        ],
        [
          RpcProvider.prototype,
          'waitForTransaction',
          async () => ({ execution_status: 'SUCCEEDED' }),
        ],
      ],
      async () => {
        const res = await adapter.executeClaimDailyFaucet(
          TEST_SESSION_ADDR,
          TEST_SESSION_PRIV,
          { usePaymaster: true, isSessionDeployed: false }
        );
        assert.equal(deployCalls, 1);
        assert.equal(invokeCalls, 1);
        assert.equal(res.txHash, '0xfallback_invoke');
        assert.equal(res.deployedInTx, true);
        assert.match(res.fallbackReason ?? '', /quota/i);
      }
    );

    // Partial deploy failure: deployAccount succeeds, contract.invoke fails -> OnchainExecutionError.deployedInTx === true
    await withPatchedPrototypes(
      [
        [
          Contract.prototype,
          'populate',
          (entrypoint) => ({
            contractAddress: cfgMod.STARKNET_CONFIG.contractAddress,
            entrypoint,
            calldata: [],
          }),
        ],
        [
          Account.prototype,
          'executePaymasterTransaction',
          async () => {
            throw new Error('HTTP 429 rate limit exceeded');
          },
        ],
        [
          RpcProvider.prototype,
          'getClassHashAt',
          async () => {
            throw new Error('ContractNotFound');
          },
        ],
        [
          RpcProvider.prototype,
          'callContract',
          async () => ['500000000000000000', '0'],
        ],
        [
          Account.prototype,
          'deployAccount',
          async () => ({ transaction_hash: '0xpartial_deploy' }),
        ],
        [
          Contract.prototype,
          'invoke',
          async () => {
            throw new Error('Already claimed');
          },
        ],
        [
          RpcProvider.prototype,
          'waitForTransaction',
          async () => ({ execution_status: 'SUCCEEDED' }),
        ],
      ],
      async () => {
        await assert.rejects(
          () =>
            adapter.executeClaimDailyFaucet(TEST_SESSION_ADDR, TEST_SESSION_PRIV, {
              usePaymaster: true,
              isSessionDeployed: false,
            }),
          (err) => {
            assert.equal(err instanceof adapter.OnchainExecutionError, true);
            assert.equal(err.deployedInTx, true);
            assert.match(err.message, /Already claimed/i);
            return true;
          }
        );
      }
    );
  });

  it('never burns STRK fallback when Paymaster surfaces a contract revert (RpcError 40)', async () => {
    let fallbackCalled = false;

    await withPatchedPrototypes(
      [
        [
          Contract.prototype,
          'populate',
          (entrypoint) => ({
            contractAddress: cfgMod.STARKNET_CONFIG.contractAddress,
            entrypoint,
            calldata: [],
          }),
        ],
        [
          Account.prototype,
          'executePaymasterTransaction',
          async () => {
            throw new RpcError(
              { code: 40, message: 'Contract error', data: { revert_error: 'Already claimed' } },
              'paymaster_buildTransaction',
              {}
            );
          },
        ],
        [
          Account.prototype,
          'deployAccount',
          async () => {
            fallbackCalled = true;
            return { transaction_hash: '0xshould_not_run' };
          },
        ],
        [
          Contract.prototype,
          'invoke',
          async () => {
            fallbackCalled = true;
            return { transaction_hash: '0xshould_not_run' };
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
            return true;
          }
        );
        assert.equal(fallbackCalled, false);
      }
    );
  });

  it('uses deployAccount directly when usePaymaster is false', async () => {
    let paymasterCalled = false;
    let deployCalled = false;

    await withPatchedPrototypes(
      [
        [
          Account.prototype,
          'executePaymasterTransaction',
          async () => {
            paymasterCalled = true;
            return { transaction_hash: '0xpm' };
          },
        ],
        [
          Account.prototype,
          'deployAccount',
          async () => {
            deployCalled = true;
            return { transaction_hash: '0xself_deploy_only' };
          },
        ],
        [
          RpcProvider.prototype,
          'waitForTransaction',
          async () => ({ execution_status: 'SUCCEEDED' }),
        ],
      ],
      async () => {
        const res = await adapter.deployStarknetSessionAccount(
          TEST_SESSION_PRIV,
          TEST_SESSION_ADDR,
          { usePaymaster: false }
        );
        assert.equal(res.txHash, '0xself_deploy_only');
        assert.equal(paymasterCalled, false);
        assert.equal(deployCalled, true);
      }
    );
  });

  it('recovers from ContractAddressAlreadyExists (RpcError 151) when account is already deployed', async () => {
    const attempts = [];

    await withPatchedPrototypes(
      [
        [
          Contract.prototype,
          'populate',
          (entrypoint) => ({
            contractAddress: cfgMod.STARKNET_CONFIG.contractAddress,
            entrypoint,
            calldata: [],
          }),
        ],
        [
          Account.prototype,
          'executePaymasterTransaction',
          async function mockExec(calls, details) {
            attempts.push({ calls, details });
            if (attempts.length === 1) {
              throw new RpcError(
                {
                  code: 151,
                  message: 'Transaction execution error',
                  data: { execution_error: 'ContractAddressAlreadyExists' },
                },
                'paymaster_buildTransaction',
                {}
              );
            }
            return { transaction_hash: '0xrecovered_invoke' };
          },
        ],
        [
          RpcProvider.prototype,
          'getClassHashAt',
          async () => cfgMod.STARKNET_CONFIG.ozAccountClassHash,
        ],
        [
          RpcProvider.prototype,
          'callContract',
          async () => ['0', '0'],
        ],
        [
          RpcProvider.prototype,
          'waitForTransaction',
          async () => ({ execution_status: 'SUCCEEDED' }),
        ],
      ],
      async () => {
        const res = await adapter.executeClaimDailyFaucet(
          TEST_SESSION_ADDR,
          TEST_SESSION_PRIV,
          { usePaymaster: true, isSessionDeployed: false }
        );
        assert.equal(attempts.length, 2);
        assert.ok(attempts[0].details.deploymentData !== undefined);
        assert.equal(attempts[1].details.deploymentData, undefined);
        assert.equal(res.txHash, '0xrecovered_invoke');
        assert.equal(res.deployedInTx, true);
      }
    );

    await withPatchedPrototypes(
      [
        [
          Account.prototype,
          'executePaymasterTransaction',
          async () => {
            throw new RpcError(
              {
                code: 151,
                message: 'Transaction execution error',
                data: { execution_error: 'ContractAddressAlreadyExists' },
              },
              'paymaster_buildTransaction',
              {}
            );
          },
        ],
        [
          RpcProvider.prototype,
          'getClassHashAt',
          async () => cfgMod.STARKNET_CONFIG.ozAccountClassHash,
        ],
        [
          RpcProvider.prototype,
          'callContract',
          async () => ['0', '0'],
        ],
      ],
      async () => {
        const deployRes = await adapter.deployStarknetSessionAccount(
          TEST_SESSION_PRIV,
          TEST_SESSION_ADDR,
          { usePaymaster: true }
        );
        assert.equal(deployRes.txHash, '');
        assert.equal(deployRes.deployedInTx, true);
      }
    );
  });
});

describe('3. evmSessionWallet.ts — validateEoaSignature 65-byte ECDSA guardrail', async () => {
  const walletMod = await configuredServer.ssrLoadModule('/src/lib/starknet/evmSessionWallet.ts');

  it('accepts valid 65-byte ECDSA signatures across v in {0x00, 0x01, 0x1b, 0x1c}', () => {
    for (const vByte of [0x00, 0x01, 0x1b, 0x1c]) {
      const sig = makeHex65(1n, SECP256K1_N - 1n, vByte);
      const parsed = walletMod.validateEoaSignature(sig);
      assert.deepEqual(parsed, {
        r: 1n,
        s: SECP256K1_N - 1n,
        vByte,
      });
    }

    // Also supports uppercase 0X prefix and unprefixed 130-char hex
    const rawNoPrefix = makeHex65(42n, 99n, 0x1b).slice(2).toUpperCase();
    assert.deepEqual(walletMod.validateEoaSignature(`0X${rawNoPrefix}`), {
      r: 42n,
      s: 99n,
      vByte: 0x1b,
    });
    assert.deepEqual(walletMod.validateEoaSignature(rawNoPrefix), {
      r: 42n,
      s: 99n,
      vByte: 0x1b,
    });
  });

  it('rejects empty, short, ERC-1271 >65-byte, non-hex, out-of-range r/s, and invalid v', () => {
    assert.throws(() => walletMod.validateEoaSignature(''), /Signature rejected by EVM wallet/i);
    assert.throws(() => walletMod.validateEoaSignature('   '), /Signature rejected by EVM wallet/i);

    const invalidCases = [
      // 64 bytes (short)
      '0x' + '11'.repeat(64),
      // 66 bytes / ERC-1271 smart-contract wallet signature
      '0x' + '11'.repeat(66),
      // ABI-encoded dynamic ERC-1271 payload
      '0x' + 'ab'.repeat(97),
      // Non-hex character
      '0x' + 'g'.repeat(130),
      // r = 0
      makeHex65(0n, 1n, 0x1b),
      // s = 0
      makeHex65(1n, 0n, 0x1b),
      // r >= SECP256K1_N
      makeHex65(SECP256K1_N, 1n, 0x1b),
      // s >= SECP256K1_N
      makeHex65(1n, SECP256K1_N, 0x1c),
      // Invalid v bytes
      makeHex65(1n, 1n, 0x02),
      makeHex65(1n, 1n, 0x1a),
      makeHex65(1n, 1n, 0x1d),
      makeHex65(1n, 1n, 0xff),
    ];

    for (const badSig of invalidCases) {
      assert.throws(
        () => walletMod.validateEoaSignature(badSig),
        DETERMINISTIC_EOA_RE,
        `Expected EOA rejection for signature: ${badSig.slice(0, 24)}...`
      );
    }
  });

  it('builds domain-bound EIP-191 v2 alignment message matching Cairo test vector', () => {
    const msg = walletMod.buildAlignmentMessage(
      '0x123456',
      '0x045f60fab9d6885422ea8944eeca5ece4f13e56394cb168ce8e7001bf29920b9',
      'SN_SEPOLIA'
    );
    const inner = new TextEncoder().encode(msg);
    assert.equal(inner.length, 249);
    const prefix = new TextEncoder().encode(`\x19Ethereum Signed Message:\n${inner.length}`);
    const payload = new Uint8Array(prefix.length + inner.length);
    payload.set(prefix, 0);
    payload.set(inner, prefix.length);
    assert.equal(payload.length, 278);
    const digestHex =
      '0x' +
      Array.from(walletMod.keccak256Bytes(payload), (b) => b.toString(16).padStart(2, '0')).join('');
    assert.equal(
      digestHex,
      '0x5e42fcb36c48e1b164e632b3daa00587788735a4394d2643c2ff0849bbc92cc3'
    );
  });
});

describe('4. useChainStore.ts — Paymaster state, modal toggle, error reset & validation guards', async () => {
  const unconfiguredStoreMod = await unconfiguredServer.ssrLoadModule('/src/store/useChainStore.ts');
  const configuredStoreMod = await configuredServer.ssrLoadModule('/src/store/useChainStore.ts');

  it('has expected defaults and toggles paymasterEnabled and isWalletModalOpen', () => {
    const store = configuredStoreMod.useChainStore;
    const initial = store.getState();

    assert.equal(initial.paymasterEnabled, true);
    assert.equal(initial.isWalletModalOpen, false);
    assert.equal(initial.txStatus, 'idle');

    initial.setWalletModalOpen(true);
    assert.equal(store.getState().isWalletModalOpen, true);
    initial.setWalletModalOpen(false);
    assert.equal(store.getState().isWalletModalOpen, false);

    initial.setPaymasterEnabled(false);
    assert.equal(store.getState().paymasterEnabled, false);
    initial.setPaymasterEnabled(true);
    assert.equal(store.getState().paymasterEnabled, true);
  });

  it('computes isSponsoredPaymasterActive based on key presence and paymasterEnabled', () => {
    assert.equal(unconfiguredStoreMod.isSponsoredPaymasterActive(true), false);
    assert.equal(unconfiguredStoreMod.isSponsoredPaymasterActive(false), false);

    assert.equal(configuredStoreMod.isSponsoredPaymasterActive(true), true);
    assert.equal(configuredStoreMod.isSponsoredPaymasterActive(false), false);
  });

  it('clearError resets error txStatus to idle while preserving confirmed txStatus; clearTxStatus resets all', () => {
    const store = configuredStoreMod.useChainStore;

    store.setState({
      txStatus: 'error',
      txMessage: 'Something stuck',
      lastError: 'RPC failure',
    });
    store.getState().clearError();
    assert.equal(store.getState().lastError, null);
    assert.equal(store.getState().txStatus, 'idle');
    assert.equal(store.getState().txMessage, null);

    store.setState({
      txStatus: 'confirmed',
      txMessage: 'Confirmed tx',
      lastError: 'Stale error',
    });
    store.getState().clearError();
    assert.equal(store.getState().lastError, null);
    assert.equal(store.getState().txStatus, 'confirmed');
    assert.equal(store.getState().txMessage, 'Confirmed tx');

    store.getState().clearTxStatus();
    assert.equal(store.getState().txStatus, 'idle');
    assert.equal(store.getState().txMessage, null);
    assert.equal(store.getState().lastError, null);
  });

  it('sets txStatus=error and lastError on disconnected Sepolia validation guards', async () => {
    const store = configuredStoreMod.useChainStore;
    store.setState({
      mode: 'sepolia',
      evmAddress: null,
      starknetAddress: null,
      isSessionDeployed: false,
      txStatus: 'idle',
      txMessage: null,
      lastError: null,
    });
    globalThis.sessionStorage.clear();

    const dummyBadge = { id: 'b-1', tier: 5, projectId: 'realms', shape: 'circle' };
    const booleanGuards = [
      () => store.getState().deploySessionAccount(),
      () => store.getState().alignEvmWallet(),
      () => store.getState().alignStarknetWallet(),
      () => store.getState().onchainClaimDailyFaucet(),
      () => store.getState().onchainClaimCalendarDay(1),
      () => store.getState().onchainBuyPacks('explorer', 1),
      () => store.getState().onchainInscribeSlot(1, dummyBadge),
      () => store.getState().onchainTestnetAdvanceDays(1),
    ];

    for (const invokeGuard of booleanGuards) {
      store.setState({ txStatus: 'idle', txMessage: null, lastError: null });
      const ok = await invokeGuard();
      assert.equal(ok, false);
      assert.equal(store.getState().txStatus, 'error');
      assert.equal(store.getState().txMessage, null);
      assert.ok(typeof store.getState().lastError === 'string' && store.getState().lastError.length > 0);
    }

    for (const throwingGuard of [
      () => store.getState().onchainOpenPacksBatch('explorer', 1),
      () => store.getState().onchainForgeBatch([[dummyBadge, dummyBadge, dummyBadge]]),
    ]) {
      store.setState({ txStatus: 'idle', txMessage: null, lastError: null });
      await assert.rejects(throwingGuard);
      assert.equal(store.getState().txStatus, 'error');
      assert.equal(store.getState().txMessage, null);
      assert.ok(typeof store.getState().lastError === 'string' && store.getState().lastError.length > 0);
    }
  });

  it('setMode(sepolia), connectQaStarknetWallet, and disconnectLinkedStarknetWallet clear error txStatus to idle', async () => {
    const store = configuredStoreMod.useChainStore;

    store.setState({
      mode: 'sandbox',
      starknetAddress: null,
      txStatus: 'error',
      txMessage: 'Previous failure',
      lastError: 'Previous error',
    });
    await store.getState().setMode('sepolia');
    assert.equal(store.getState().mode, 'sepolia');
    assert.equal(store.getState().txStatus, 'idle');
    assert.equal(store.getState().txMessage, null);
    assert.equal(store.getState().lastError, null);

    store.setState({
      txStatus: 'error',
      txMessage: 'Stale error banner',
      lastError: 'Failed earlier',
    });
    store.getState().connectQaStarknetWallet(0);
    assert.equal(store.getState().txStatus, 'idle');
    assert.equal(store.getState().txMessage, null);
    assert.equal(store.getState().lastError, null);

    store.setState({
      txStatus: 'error',
      txMessage: 'Stale disconnect banner',
      lastError: 'Failed earlier',
    });
    store.getState().disconnectLinkedStarknetWallet();
    assert.equal(store.getState().txStatus, 'idle');
    assert.equal(store.getState().txMessage, null);
    assert.equal(store.getState().lastError, null);

    await store.getState().setMode('sandbox');
  });
});
