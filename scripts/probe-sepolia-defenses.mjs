#!/usr/bin/env node
/**
 * probe-sepolia-defenses.mjs — READ-ONLY black-box calldata probe of the live LootShowcase
 * deployment on Starknet Sepolia (src/lib/starknet/deployment.json).
 *
 * SAFETY GUARANTEES (enforced in code, not just by convention):
 *   1. ZERO broadcasts / ZERO STRK: every JSON-RPC goes through `rpc()`, which only permits an
 *      allow-list of read-only methods (starknet_call / starknet_simulateTransactions /
 *      starknet_estimateFee / chain metadata). Any *add*Transaction / *execute* method throws.
 *      Simulations use SKIP_VALIDATE + SKIP_FEE_CHARGE with an empty signature, so nothing is ever
 *      signed by a funded key and no transaction could be replayed.
 *   2. EPHEMERAL IDENTITIES ONLY: a fresh random Stark key (counterfactual OZ account, never
 *      deployed) and a fresh random secp256k1 EVM key are generated per run.
 *   3. QA WALLET DENYLIST: every felt in every probe's calldata / sender is checked against the
 *      4 EVM + 4 Starknet QA wallets (scripts/*eligibility-input.json) and the owner/deployer.
 *      A hit aborts the whole run before any network call for that probe.
 *   4. NO SECRETS: nothing from .env.local is read unless `--avnu` is passed; even then only
 *      VITE_AVNU_PAYMASTER_API_KEY is read, sent solely as a header to the AVNU *build* endpoint
 *      (paymaster_buildTransaction — never paymaster_executeTransaction), and redacted from output.
 *
 * Usage:
 *   node scripts/probe-sepolia-defenses.mjs            # RPC probes only
 *   node scripts/probe-sepolia-defenses.mjs --avnu     # + AVNU build-only probes
 *   node scripts/probe-sepolia-defenses.mjs --json out.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ec, hash } from 'starknet';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ARGS = process.argv.slice(2);
const WITH_AVNU = ARGS.includes('--avnu');
const JSON_OUT = ARGS.includes('--json') ? ARGS[ARGS.indexOf('--json') + 1] : null;

const deployment = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src/lib/starknet/deployment.json'), 'utf8'),
);
const RPC_URL = deployment.rpcUrl;
// drpc does not expose starknet_simulateTransactions; fall back to a public read-only Sepolia node
// for traces (chain id + class hash are re-verified on it before use). Override with --sim-rpc.
const SIM_FALLBACKS = ['https://starknet-sepolia-rpc.publicnode.com'];
const SIM_OVERRIDE = ARGS.includes('--sim-rpc') ? ARGS[ARGS.indexOf('--sim-rpc') + 1] : null;
let SIM_URL = RPC_URL;
const CONTRACT = deployment.contractAddress;
const OZ_CLASS = deployment.ozAccountClassHash;

// ---------------------------------------------------------------------------------------------
// Guard 1: read-only RPC allow-list
// ---------------------------------------------------------------------------------------------
const ALLOWED_RPC = new Set([
  'starknet_specVersion',
  'starknet_chainId',
  'starknet_getBlockWithTxHashes',
  'starknet_getClassHashAt',
  'starknet_call',
  'starknet_simulateTransactions',
  'starknet_estimateFee',
]);
const ALLOWED_AVNU = new Set(['paymaster_buildTransaction', 'paymaster_isAvailable']);
const FORBIDDEN = /add[A-Za-z]*Transaction|execute/i;

let rpcId = 0;
async function rpc(method, params, url = RPC_URL) {
  if (!ALLOWED_RPC.has(method) || FORBIDDEN.test(method)) {
    throw new Error(`SAFETY: RPC method "${method}" is not on the read-only allow-list`);
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
  });
  return res.json();
}

// ---------------------------------------------------------------------------------------------
// Guard 3: QA wallet / owner denylist
// ---------------------------------------------------------------------------------------------
const DENY = new Map();
for (const row of JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/eligibility-input.json'), 'utf8'))) {
  DENY.set(BigInt(row.evmAddress), `QA EVM wallet (${row.label})`);
}
for (const row of JSON.parse(
  fs.readFileSync(path.join(ROOT, 'scripts/starknet-eligibility-input.json'), 'utf8'),
)) {
  DENY.set(BigInt(row.starknetAddress), `QA Starknet wallet (${row.label})`);
}
DENY.set(BigInt(deployment.deployerAddress), 'owner/deployer');

function assertNoDenylisted(felts, where) {
  for (const f of felts) {
    const v = BigInt(f);
    if (DENY.has(v)) {
      throw new Error(`SAFETY ABORT: ${where} references ${DENY.get(v)} — probes must never touch QA wallets`);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Encoding helpers
// ---------------------------------------------------------------------------------------------
const P = 2n ** 251n + 17n * 2n ** 192n + 1n;
const shortString = {
  encodeShortString: (s) => '0x' + Buffer.from(s, 'ascii').toString('hex'),
  decodeShortString: (h) => {
    const body = BigInt(h).toString(16);
    return Buffer.from(body.length % 2 ? '0' + body : body, 'hex').toString('latin1');
  },
};
const hex = (v) => '0x' + BigInt(v).toString(16);
const sel = (name) => hash.getSelectorFromName(name);
const u256 = (v) => [BigInt(v) & ((1n << 128n) - 1n), BigInt(v) >> 128n];
const arr = (xs) => [BigInt(xs.length), ...xs.map(BigInt)];
const U128_MAX = (1n << 128n) - 1n;

function executeCalldata(calls) {
  const out = [BigInt(calls.length)];
  for (const c of calls) {
    out.push(BigInt(c.to ?? CONTRACT), BigInt(sel(c.entry)), BigInt(c.calldata.length), ...c.calldata.map(BigInt));
  }
  return out;
}

function decodeReason(text) {
  // Decode any 0x… short strings embedded in revert traces for readable output.
  return text.replace(/0x[0-9a-fA-F]{6,62}/g, (h) => {
    try {
      const s = shortString.decodeShortString(h);
      return /^[\x20-\x7e]{3,31}$/.test(s) ? `${h} ('${s}')` : h;
    } catch {
      return h;
    }
  });
}

function matches(text, expected) {
  if (!expected) return true;
  const encoded = shortString.encodeShortString(expected).toLowerCase().replace(/^0x0*/, '');
  const lower = text.toLowerCase();
  return text.includes(expected) || lower.includes(encoded);
}

// ---------------------------------------------------------------------------------------------
// Guard 2: ephemeral identities
// ---------------------------------------------------------------------------------------------
function freshStarkAccount() {
  const priv = ec.starkCurve.utils.randomPrivateKey();
  const pub = ec.starkCurve.getStarkKey(priv);
  const address = hash.calculateContractAddressFromHash(pub, OZ_CLASS, [pub], 0);
  return { pub, address }; // private key intentionally discarded: never used to sign anything
}
function freshEvmKey() {
  const sk = secp256k1.utils.randomSecretKey();
  const pub = secp256k1.getPublicKey(sk, false);
  const addr = '0x' + Buffer.from(keccak_256(pub.slice(1)).slice(-20)).toString('hex');
  return { sk, address: addr };
}
function evmAlignmentDigest(starknetPlayer) {
  const body = `Loot Showcase Alignment:0x${BigInt(starknetPlayer).toString(16).padStart(64, '0')}`;
  const msg = `\x19Ethereum Signed Message:\n${body.length}${body}`;
  return keccak_256(new TextEncoder().encode(msg));
}
function evmSign(sk, digest) {
  const raw = secp256k1.sign(digest, sk, { prehash: false, format: 'recovered' });
  const sig = secp256k1.Signature.fromBytes(raw, 'recovered');
  return { r: sig.r, s: sig.s, y: sig.recovery };
}
const SECP_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

// ---------------------------------------------------------------------------------------------
// Probe runners
// ---------------------------------------------------------------------------------------------
let header; // latest block header
let pinnedBlock; // block id used for deterministic simulations
const results = [];

function resourceBounds() {
  const x2 = (v) => hex(BigInt(v) * 2n);
  return {
    l1_gas: { max_amount: '0x0', max_price_per_unit: x2(header.l1_gas_price.price_in_fri) },
    l1_data_gas: { max_amount: '0x4000', max_price_per_unit: x2(header.l1_data_gas_price.price_in_fri) },
    l2_gas: { max_amount: hex(1_500_000_000n), max_price_per_unit: x2(header.l2_gas_price.price_in_fri) },
  };
}

function deployAccountTx(acct) {
  return {
    type: 'DEPLOY_ACCOUNT',
    version: '0x3',
    signature: [],
    nonce: '0x0',
    contract_address_salt: acct.pub,
    constructor_calldata: [acct.pub],
    class_hash: OZ_CLASS,
    resource_bounds: resourceBounds(),
    tip: '0x0',
    paymaster_data: [],
    nonce_data_availability_mode: 'L1',
    fee_data_availability_mode: 'L1',
  };
}

function invokeTx(acct, calls, { tip = 0n } = {}) {
  return {
    type: 'INVOKE',
    version: '0x3',
    sender_address: acct.address,
    calldata: executeCalldata(calls).map(hex),
    signature: [],
    nonce: '0x1',
    resource_bounds: resourceBounds(),
    tip: hex(tip),
    paymaster_data: [],
    account_deployment_data: [],
    nonce_data_availability_mode: 'L1',
    fee_data_availability_mode: 'L1',
  };
}

/** Simulates [DEPLOY_ACCOUNT(ephemeral), INVOKE(calls)] — never signed, never broadcast. */
async function simulate(acct, calls, opts = {}) {
  assertNoDenylisted([acct.address, ...calls.flatMap((c) => c.calldata)], 'simulation');
  const res = await rpc('starknet_simulateTransactions', {
    block_id: opts.block ?? 'latest',
    transactions: [deployAccountTx(acct), invokeTx(acct, calls, opts)],
    simulation_flags: ['SKIP_VALIDATE', 'SKIP_FEE_CHARGE'],
  }, SIM_URL);
  if (res.error) return classifyRpcError(res.error);
  const trace = res.result[1].transaction_trace;
  const ex = trace.execute_invocation;
  if (ex && ex.revert_reason !== undefined) return { reverted: true, text: ex.revert_reason, trace };
  return { reverted: false, text: '', trace };
}

async function callView(entry, calldata) {
  assertNoDenylisted(calldata, `call ${entry}`);
  const res = await rpc('starknet_call', {
    request: { contract_address: CONTRACT, entry_point_selector: sel(entry), calldata: calldata.map(hex) },
    block_id: 'latest',
  });
  if (res.error) return { ...classifyRpcError(res.error), result: null };
  return { reverted: false, text: '', result: res.result };
}

// Contract / execution errors (40 CONTRACT_ERROR, 41 TRANSACTION_EXECUTION_ERROR) and invalid-felt
// rejections (-32602) count as clean reverts; anything else (method missing, transport, rate limit)
// is a harness error and can never satisfy an expectation.
function classifyRpcError(err) {
  const text = JSON.stringify(err);
  if (err.code === 40 || err.code === 41) return { reverted: true, text };
  if (err.code === -32602) return { reverted: true, invalidParams: true, text };
  return { harnessError: true, text };
}

async function estimateFee(acct, calls) {
  assertNoDenylisted([acct.address, ...calls.flatMap((c) => c.calldata)], 'estimateFee');
  const res = await rpc('starknet_estimateFee', {
    request: [deployAccountTx(acct), invokeTx(acct, calls)],
    simulation_flags: ['SKIP_VALIDATE'],
    block_id: 'latest',
  });
  if (res.error) return classifyRpcError(res.error);
  return { reverted: false, text: '', result: res.result };
}

function record(group, name, outcome, expect, note = '') {
  // expect: { revert: 'msg' } | { revertAny: true } | { ok: true }
  let pass;
  if (outcome.harnessError) pass = false;
  else if (expect.ok) pass = !outcome.reverted;
  else pass = outcome.reverted && matches(outcome.text, expect.revert);
  const reason = outcome.text ? decodeReason(outcome.text) : '';
  const short = (reason.match(/'[^']{3,31}'/g) || []).slice(-2).join(' | ') ||
    (reason.match(/Failed to deserialize[^"\\]*|Input too long[^"\\]*|not deployed|ENTRYPOINT_NOT_FOUND|Invalid params/i) || [''])[0];
  results.push({ group, name, pass, expected: expect.ok ? 'success' : `revert ${expect.revert ?? '(any)'}`, observed: outcome.harnessError ? 'HARNESS ERROR' : outcome.reverted ? `revert ${short}`.trim() : 'success', note });
  const tag = pass ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m';
  console.log(`  [${tag}] ${name}${note ? `  — ${note}` : ''}`);
  if (!pass) console.log(`         expected ${expect.ok ? 'success' : `revert '${expect.revert ?? 'any'}'`}; observed: ${reason.slice(0, 400)}`);
}

// ---------------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------------
async function main() {
  console.log('LootShowcase Sepolia READ-ONLY defense probe');
  console.log(`  contract ${CONTRACT}\n  rpc      ${RPC_URL}\n`);

  // ---- Preflight --------------------------------------------------------------------------
  const chain = (await rpc('starknet_chainId', [])).result;
  if (chain !== shortString.encodeShortString('SN_SEPOLIA')) throw new Error(`Not Sepolia: ${chain}`);
  const spec = (await rpc('starknet_specVersion', [])).result;
  const cls = (await rpc('starknet_getClassHashAt', { block_id: 'latest', contract_address: CONTRACT })).result;
  if (BigInt(cls) !== BigInt(deployment.classHash)) throw new Error(`Class hash drift: ${cls}`);
  const blk = (await rpc('starknet_getBlockWithTxHashes', { block_id: 'latest' })).result;
  const { transactions: _t, ...hdr } = blk;
  header = hdr;
  pinnedBlock = { block_number: hdr.block_number };
  console.log(`  chain SN_SEPOLIA · spec ${spec} · block ${hdr.block_number} · class hash matches deployment ✔`);

  // Pick a simulation endpoint (must be Sepolia, same contract class, and support simulate).
  for (const candidate of [SIM_OVERRIDE, RPC_URL, ...SIM_FALLBACKS].filter(Boolean)) {
    try {
      const probe = await rpc('starknet_simulateTransactions', { block_id: 'latest', transactions: [], simulation_flags: [] }, candidate);
      if (probe.error) continue;
      const cid = (await rpc('starknet_chainId', [], candidate)).result;
      const ch = (await rpc('starknet_getClassHashAt', { block_id: 'latest', contract_address: CONTRACT }, candidate)).result;
      if (cid !== chain || BigInt(ch) !== BigInt(deployment.classHash)) continue;
      SIM_URL = candidate;
      break;
    } catch {
      /* try next */
    }
  }
  console.log(`  simulation endpoint: ${SIM_URL}${SIM_URL === RPC_URL ? '' : ' (primary lacks starknet_simulateTransactions; chain + class hash re-verified)'}`);
  if (SIM_URL === RPC_URL && !(await rpc('starknet_simulateTransactions', { block_id: 'latest', transactions: [], simulation_flags: [] })).result) {
    console.log('  WARNING: no simulation-capable endpoint found; simulation probes will report HARNESS ERROR');
  }

  const me = freshStarkAccount();
  const other = freshStarkAccount();
  const evm = freshEvmKey();
  assertNoDenylisted([me.address, other.address, evm.address], 'ephemeral identities');
  console.log(`  ephemeral Starknet player ${me.address} (counterfactual, never deployed)`);
  console.log(`  ephemeral EVM key          ${evm.address}\n`);

  const season = await callView('get_season_info', []);
  const [startTs, endTs, day] = season.result.map(BigInt);
  console.log(`  season start ${startTs} end ${endTs} · global day ${day}\n`);

  const sim = (calls, o) => simulate(me, calls, o);
  const C = (entry, calldata = []) => ({ entry, calldata });

  // ---- 0. Harness controls ----------------------------------------------------------------
  console.log('0. Harness controls (prove the simulator can succeed, so reverts below are meaningful)');
  record('control', 'get_season_info view', season, { ok: true });
  record('control', 'roots match deployment.json', {
    reverted: !(BigInt(season.result[3]) === BigInt(deployment.eligibilityMerkleRoot) &&
      BigInt((await callView('get_starknet_merkle_root', [])).result[0]) === BigInt(deployment.starknetEligibilityMerkleRoot)),
    text: 'root mismatch',
  }, { ok: true });
  record('control', 'simulate claim_daily_faucet (ephemeral)', await sim([C('claim_daily_faucet')]), { ok: true });
  record('control', 'estimateFee claim_daily_faucet (ephemeral)', await estimateFee(me, [C('claim_daily_faucet')]), { ok: true });

  // ---- 1. Calldata decoding / truncation / range ------------------------------------------
  console.log('\n1. Malformed calldata: truncation, trailing data, out-of-range scalars, huge u256');
  record('decode', 'balance_of truncated (missing id)', await callView('balance_of', [me.address]), { revert: 'Failed to deserialize' });
  record('decode', 'balance_of truncated (u256 half)', await callView('balance_of', [me.address, 1n]), { revert: 'Failed to deserialize' });
  record('decode', 'balance_of trailing garbage', await callView('balance_of', [me.address, 0n, 0n, 0xdeadn]), { revert: 'Input too long' });
  record('decode', 'balance_of u256.low >= 2^128', await callView('balance_of', [me.address, 1n << 128n, 0n]), { revert: 'Failed to deserialize' });
  record('decode', 'balance_of felt >= P (invalid felt)', await callView('balance_of', [me.address, P, 0n]), { revertAny: true });
  record('decode', 'get_player_snapshot address >= 2^251', await callView('get_player_snapshot', [1n << 251n]), { revert: 'Failed to deserialize' });
  record('decode', 'is_evm_aligned EthAddress >= 2^160', await callView('is_evm_aligned', [1n << 160n]), { revert: 'Failed to deserialize' });
  record('decode', 'buy_packs pack_type = 256 (u8 overflow)', await sim([C('buy_packs', [256n, 1n])]), { revert: 'Failed to deserialize' });
  record('decode', 'buy_packs count = 2^32 (u32 overflow)', await sim([C('buy_packs', [0n, 1n << 32n])]), { revert: 'Failed to deserialize' });
  record('decode', 'open_packs_batch bias = 256', await sim([C('open_packs_batch', [0n, 1n, 256n])]), { revert: 'Failed to deserialize' });
  record('decode', 'inscribe_slot slot_id = 256', await sim([C('inscribe_slot', [256n, 256n])]), { revert: 'Failed to deserialize' });
  record('decode', 'claim_calendar_day day = 256', await sim([C('claim_calendar_day', [256n])]), { revert: 'Failed to deserialize' });
  record('decode', 'forge_badges id = 65536 (u16 overflow)', await sim([C('forge_badges', [65536n, 256n, 256n])]), { revert: 'Failed to deserialize' });
  record('decode', 'forge_batch truncated (len=3, 1 tuple)', await sim([C('forge_batch', [3n, 256n, 256n, 256n])]), { revert: 'Failed to deserialize' });
  record('decode', 'forge_batch len = 2^32 (huge length)', await sim([C('forge_batch', [(1n << 32n) - 1n, 256n, 256n, 256n])]), { revert: 'Failed to deserialize' });
  record('decode', 'safe_transfer_from data span truncated', await sim([C('safe_transfer_from', [me.address, other.address, ...u256(0), ...u256(1), 5n, 1n])]), { revert: 'Failed to deserialize' });
  record('decode', 'align_starknet_wallet signature truncated', await sim([C('align_starknet_wallet', [me.address, 4n, 1n])]), { revert: 'Failed to deserialize' });
  record('decode', 'align_evm_wallet y_parity missing', await sim([C('align_evm_wallet', [evm.address, ...u256(1), ...u256(1)])]), { revert: 'Failed to deserialize' });
  record('decode', 'align_evm_wallet mult_bps = 65536 (u16 overflow)', await sim([C('align_evm_wallet', [evm.address, ...u256(1), ...u256(1), 0n, 65536n, 0n, 0n, 0n, 0n, 0n])]), { revert: 'Failed to deserialize' });
  record('decode', 'testnet_advance_days days = 256', await sim([C('testnet_advance_days', [256n])]), { revert: 'Failed to deserialize' });

  // ---- 2. Badge-id truncation / u256 aliasing ---------------------------------------------
  console.log('\n2. ERC-1155 id/value truncation & aliasing');
  record('erc1155', 'balance_of id = 0 (control)', await callView('balance_of', [me.address, ...u256(0)]), { ok: true });
  record('erc1155', 'balance_of id = 325', await callView('balance_of', [me.address, ...u256(325)]), { revert: 'Invalid badge id' });
  record('erc1155', 'balance_of id = 65536 (no alias to 0)', await callView('balance_of', [me.address, ...u256(65536)]), { revert: 'Invalid badge id' });
  record('erc1155', 'balance_of id = 2^128 (high limb)', await callView('balance_of', [me.address, ...u256(1n << 128n)]), { revert: 'Invalid badge id' });
  record('erc1155', 'balance_of id = u256::MAX', await callView('balance_of', [me.address, U128_MAX, U128_MAX]), { revert: 'Invalid badge id' });
  record('erc1155', 'balance_of_batch length mismatch', await callView('balance_of_batch', [...arr([me.address, other.address]), 1n, ...u256(0)]), { revert: 'Length mismatch' });
  record('erc1155', 'safe_transfer_from id = 65536', await sim([C('safe_transfer_from', [me.address, other.address, ...u256(65536), ...u256(0), 0n])]), { revert: 'Invalid badge id' });
  record('erc1155', 'safe_transfer_from value = 2^32', await sim([C('safe_transfer_from', [me.address, other.address, ...u256(0), ...u256(1n << 32n), 0n])]), { revert: 'Amount overflow' });
  record('erc1155', 'safe_transfer_from value = 2^200', await sim([C('safe_transfer_from', [me.address, other.address, ...u256(0), ...u256(1n << 200n), 0n])]), { revert: 'Amount overflow' });
  record('erc1155', 'safe_transfer_from overdraw', await sim([C('safe_transfer_from', [me.address, other.address, ...u256(256), ...u256(1), 0n])]), { revert: 'Insufficient badge balance' });
  record('erc1155', 'safe_transfer_from to = 0', await sim([C('safe_transfer_from', [me.address, 0n, ...u256(0), ...u256(1), 0n])]), { revert: 'Transfer to zero address' });
  record('erc1155', 'safe_transfer_from unauthorized operator', await sim([C('safe_transfer_from', [other.address, me.address, ...u256(0), ...u256(1), 0n])]), { revert: 'Not authorized' });
  record('erc1155', 'set_approval_for_all(self)', await sim([C('set_approval_for_all', [me.address, 1n])]), { revert: 'Cannot approve self' });

  // ---- 3. ERC-721 Showcase ---------------------------------------------------------------
  console.log('\n3. Showcase ERC-721 soulbound / Day-50 rules');
  record('erc721', 'owner_of_showcase u256::MAX', await callView('owner_of_showcase', [U128_MAX, U128_MAX]), { revert: 'Invalid showcase token id' });
  record('erc721', 'owner_of_showcase 2^251 (not an address)', await callView('owner_of_showcase', u256(1n << 251n)), { revert: 'Invalid creator' });
  record('erc721', 'transfer_showcase before Day 50', await sim([C('claim_daily_faucet'), C('transfer_showcase', [other.address, ...u256(me.address)])]), { revert: 'Showcase soulbound until Day 50' });
  record('erc721', 'transfer_showcase to = 0', await sim([C('transfer_showcase', [0n, ...u256(me.address)])]), { revert: 'Transfer to zero address' });
  record('erc721', 'transfer_showcase of a never-minted token', await sim([C('testnet_advance_days', [50n]), C('transfer_showcase', [me.address, ...u256(other.address)])]), { revert: 'Showcase soulbound until Day 50' }, 'zero owner falls back to real clock');
  record('erc721', '[INFO testnet-only] offset bypasses soulbound on real day', await sim([C('claim_daily_faucet'), C('testnet_advance_days', [50n]), C('transfer_showcase', [other.address, ...u256(me.address)])]), { ok: true }, 'known finding: remove testnet_advance_days before mainnet');

  // ---- 4. Admin access control ------------------------------------------------------------
  console.log('\n4. Admin access control (non-owner)');
  record('admin', 'set_eligibility_merkle_root via starknet_call (caller 0)', await callView('set_eligibility_merkle_root', [1n]), { revert: 'Only owner' });
  record('admin', 'set_starknet_eligibility_merkle_root via starknet_call', await callView('set_starknet_eligibility_merkle_root', [1n]), { revert: 'Only owner' });
  record('admin', 'set_eligibility_merkle_root (ephemeral sim)', await sim([C('set_eligibility_merkle_root', [0x1234n])]), { revert: 'Only owner' });
  record('admin', 'set_starknet_eligibility_merkle_root (ephemeral sim)', await sim([C('set_starknet_eligibility_merkle_root', [0x1234n])]), { revert: 'Only owner' });
  record('admin', 'testnet_advance_days(0)', await sim([C('testnet_advance_days', [0n])]), { revert: 'Invalid day advance' });
  record('admin', 'testnet_advance_days(51)', await sim([C('testnet_advance_days', [51n])]), { revert: 'Invalid day advance' });

  // ---- 5. Gameplay bounds -----------------------------------------------------------------
  console.log('\n5. Gameplay bounds: pack_type / count / bias / calendar / forge / slot / freeze');
  record('gameplay', 'buy_packs pack_type = 3', await sim([C('buy_packs', [3n, 1n])]), { revert: 'Invalid pack type' });
  record('gameplay', 'buy_packs count = 0', await sim([C('buy_packs', [0n, 0n])]), { revert: 'Invalid pack count' });
  record('gameplay', 'buy_packs count = 21', await sim([C('buy_packs', [0n, 21n])]), { revert: 'Invalid pack count' });
  record('gameplay', 'buy_packs without INK', await sim([C('buy_packs', [2n, 1n])]), { revert: 'Insufficient INK' });
  record('gameplay', 'open_packs_batch count = 0', await sim([C('open_packs_batch', [0n, 0n, 255n])]), { revert: 'Invalid batch size' });
  record('gameplay', 'open_packs_batch count = 21', await sim([C('open_packs_batch', [0n, 21n, 255n])]), { revert: 'Invalid batch size' });
  record('gameplay', 'open_packs_batch pack_type = 9', await sim([C('open_packs_batch', [9n, 1n, 255n])]), { revert: 'Invalid pack type' });
  record('gameplay', 'open_packs_batch Explorer bias = 4', await sim([C('open_packs_batch', [0n, 1n, 4n])]), { revert: 'Invalid shape bias' });
  record('gameplay', 'open_packs_batch Degen bias = 16', await sim([C('open_packs_batch', [2n, 1n, 16n])]), { revert: 'Invalid project bias' });
  record('gameplay', 'open_packs_batch Adventurer bias = 0', await sim([C('open_packs_batch', [1n, 1n, 0n])]), { revert: 'Adventurer pack is unbiased' });
  record('gameplay', 'open_packs_batch with no packs', await sim([C('open_packs_batch', [2n, 1n, 255n])]), { revert: 'Insufficient Degen packs' });
  record('gameplay', 'claim_calendar_day(0)', await sim([C('claim_calendar_day', [0n])]), { revert: 'Invalid calendar day' });
  record('gameplay', 'claim_calendar_day(41)', await sim([C('claim_calendar_day', [41n])]), { revert: 'Invalid calendar day' });
  record('gameplay', 'claim_calendar_day(40) (future)', await sim([C('claim_calendar_day', [40n])]), { revert: day >= 40n ? undefined : 'Calendar day locked' });
  record('gameplay', 'claim_calendar_day twice', await sim([C('claim_calendar_day', [1n]), C('claim_calendar_day', [1n])]), { revert: 'Already claimed calendar day' });
  record('gameplay', 'claim_daily_faucet twice same day', await sim([C('claim_daily_faucet'), C('claim_daily_faucet')]), { revert: 'Already claimed today' });
  record('gameplay', 'forge_badges id 325', await sim([C('forge_badges', [325n, 256n, 256n])]), { revert: 'Invalid badge id' });
  record('gameplay', 'forge_badges T1 inputs', await sim([C('forge_badges', [0n, 0n, 0n])]), { revert: 'T1 cannot be forged' });
  record('gameplay', 'forge_badges 2 wildcards', await sim([C('forge_badges', [324n, 324n, 256n])]), { revert: 'Max 1 wildcard per forge' });
  record('gameplay', 'forge_badges unowned duplicates', await sim([C('forge_badges', [256n, 256n, 256n])]), { revert: 'Insufficient badge balance' });
  record('gameplay', 'forge_batch empty', await sim([C('forge_batch', [0n])]), { revert: 'Invalid batch size' });
  record('gameplay', 'forge_batch 21 recipes', await sim([C('forge_batch', [21n, ...Array(63).fill(256n)])]), { revert: 'Invalid batch size' });
  record('gameplay', 'forge_batch with an invalid id mid-batch', await sim([C('forge_batch', [2n, 256n, 257n, 999n, 256n, 256n, 256n])]), { revert: 'Invalid badge id' }, 'atomicity itself is proven in snforge');
  record('gameplay', 'inscribe_slot wildcard', await sim([C('inscribe_slot', [1n, 324n])]), { revert: 'Wildcards cannot inscribe' });
  record('gameplay', 'inscribe_slot id 325', await sim([C('inscribe_slot', [1n, 325n])]), { revert: 'Invalid badge id' });
  record('gameplay', 'Day-50 freeze (via own offset)', await sim([C('testnet_advance_days', [50n]), C('claim_daily_faucet')]), { revert: 'Season frozen at Day 50' });

  // inscribe_slot(slot 0 / 9): the slot check runs last, so the ephemeral player must own the badge.
  // Pulls depend on tx_hash (which depends on calldata), so search for a fixed point.
  {
    const dayN = Number(day);
    const calDays = [1, 2].filter((d) => d <= dayN);
    const ink = 165 + 150 * calDays.length;
    const packs = Math.max(1, Math.min(20, Math.floor((ink - 10) / 150)));
    const base = [C('claim_daily_faucet'), ...calDays.map((d) => C('claim_calendar_day', [BigInt(d)])), C('buy_packs', [0n, BigInt(packs)]), C('open_packs_batch', [0n, BigInt(packs), 255n])];
    for (const badSlot of [0n, 9n]) {
      let hit = null;
      for (let i = 0; i < 48 && !hit; i++) {
        const guess = 256n + BigInt(Math.floor(Math.random() * 64));
        const out = await sim([...base, C('inscribe_slot', [badSlot, guess])]);
        if (out.reverted && matches(out.text, 'Invalid showcase slot id')) hit = { out, tries: i + 1 };
        else if (!(out.reverted && matches(out.text, 'Insufficient badge balance'))) hit = { out, tries: i + 1 };
      }
      record('gameplay', `inscribe_slot slot_id = ${badSlot} (owned badge)`, hit ? hit.out : { reverted: false, text: '' }, { revert: 'Invalid showcase slot id' }, hit ? `fixed-point search: ${hit.tries} simulation(s)` : 'no fixed point found');
    }
  }

  // ---- 6. Alignment cryptography ----------------------------------------------------------
  console.log('\n6. Alignment cryptography (ephemeral EVM key / ephemeral Starknet wallets)');
  const digest = evmAlignmentDigest(me.address);
  const good = evmSign(evm.sk, digest);
  const alignEvm = (r, s, y, mult = 10000n, evmAddr = evm.address, proof = []) =>
    C('align_evm_wallet', [evmAddr, ...u256(r), ...u256(s), BigInt(y), mult, 0n, 0n, 0n, 0n, ...arr(proof)]);
  record('crypto', 'EVM valid sig, not in Merkle tree', await sim([alignEvm(good.r, good.s, good.y)]), { revert: 'Invalid Merkle proof' }, 'signature path accepted; allow-list enforced');
  record('crypto', 'EVM high-s malleated twin', await sim([alignEvm(good.r, SECP_N - good.s, 1 - good.y)]), { revert: 'Signature out of range' });
  record('crypto', 'EVM wrong y_parity', await sim([alignEvm(good.r, good.s, 1 - good.y)]), { revertAny: true });
  record('crypto', 'EVM r = 0', await sim([alignEvm(0n, good.s, good.y)]), { revert: 'Signature out of range' });
  record('crypto', 'EVM s = 0', await sim([alignEvm(good.r, 0n, good.y)]), { revert: 'Signature out of range' });
  record('crypto', 'EVM r = N', await sim([alignEvm(SECP_N, good.s, good.y)]), { revert: 'Signature out of range' });
  record('crypto', 'EVM zero EthAddress', await sim([alignEvm(good.r, good.s, good.y, 10000n, 0n)]), { revert: 'Invalid signature' });
  record('crypto', 'EVM sig bound to another player', await simulate(other, [alignEvm(good.r, good.s, good.y)]), { revert: 'Invalid signature' });
  record('crypto', 'EVM mult_bps = 25001', await sim([alignEvm(good.r, good.s, good.y, 25001n)]), { revert: 'Invalid holder multiplier' });
  record('crypto', 'EVM mult_bps = 9999', await sim([alignEvm(good.r, good.s, good.y, 9999n)]), { revert: 'Invalid holder multiplier' });
  record('crypto', 'EVM forged Merkle proof (random siblings)', await sim([alignEvm(good.r, good.s, good.y, 25000n, evm.address, [0x1234n, 0x5678n])]), { revert: 'Invalid Merkle proof' });

  const alignSn = (wallet, sig = [], mult = 10000n, proof = []) =>
    C('align_starknet_wallet', [wallet, ...arr(sig), mult, 0n, 0n, 0n, 0n, ...arr(proof)]);
  record('crypto', 'SN wallet = 0', await sim([alignSn(0n)]), { revert: 'Invalid Starknet wallet' });
  record('crypto', 'SN self-wallet shortcut, not in tree', await sim([alignSn(me.address)]), { revert: 'Invalid Merkle proof' });
  record('crypto', 'SN mult_bps = 25001', await sim([alignSn(me.address, [], 25001n)]), { revert: 'Invalid holder multiplier' });
  record('crypto', 'SN undeployed SRC6 wallet', await sim([alignSn(other.address, [1n, 2n])]), { revertAny: true });
  record('crypto', 'SN wallet without is_valid_signature (the game contract)', await sim([alignSn(CONTRACT, [1n])]), { revertAny: true });
  record('crypto', 'SN forged Merkle proof via self-shortcut', await sim([alignSn(me.address, [], 25000n, [0xabcn])]), { revert: 'Invalid Merkle proof' });

  // ---- 7. RNG determinism (simulate-before-sign grinding) ---------------------------------
  console.log('\n7. Gacha RNG predictability (simulation == future execution for the same tx)');
  {
    const calls = [C('claim_daily_faucet'), C('buy_packs', [0n, 1n]), C('open_packs_batch', [0n, 1n, 255n])];
    const pulls = (out) => {
      const target = BigInt(sel('open_packs_batch'));
      const walk = (node) => {
        if (!node || typeof node !== 'object') return null;
        if (node.entry_point_selector && BigInt(node.entry_point_selector) === target) return node;
        for (const child of node.calls ?? []) {
          const hit = walk(child);
          if (hit) return hit;
        }
        return null;
      };
      const open = walk(out.trace?.execute_invocation);
      return open ? open.result.slice(1).map((x) => Number(BigInt(x))) : null;
    };
    const [a, b] = await Promise.all([sim(calls, { block: pinnedBlock }), sim(calls, { block: pinnedBlock })]);
    const c = await sim(calls, { block: pinnedBlock, tip: 1n });
    const pa = pulls(a), pb = pulls(b), pc = pulls(c);
    const deterministic = pa && pb && JSON.stringify(pa) === JSON.stringify(pb);
    const tipChanges = pa && pc && JSON.stringify(pa) !== JSON.stringify(pc);
    record('rng', '[EXPLOIT-CONFIRM] identical tx ⇒ identical pulls (pre-sign preview)', { reverted: !deterministic, text: `a=${pa} b=${pb}` }, { ok: true }, `pulls ${JSON.stringify(pa)}`);
    record('rng', '[EXPLOIT-CONFIRM] tip/nonce tweak ⇒ new tx_hash ⇒ free reroll', { reverted: !tipChanges, text: `a=${pa} c=${pc}` }, { ok: true }, `reroll ${JSON.stringify(pc)}`);
  }

  // ---- 7b. Cross-check on the primary RPC via starknet_estimateFee -------------------------
  console.log(`\n7b. Cross-check on primary RPC (${RPC_URL}) via starknet_estimateFee`);
  const fee = (calls) => estimateFee(me, calls);
  record('estimateFee', 'buy_packs pack_type = 3', await fee([C('buy_packs', [3n, 1n])]), { revert: 'Invalid pack type' });
  record('estimateFee', 'open_packs_batch Adventurer bias = 0', await fee([C('open_packs_batch', [1n, 1n, 0n])]), { revert: 'Adventurer pack is unbiased' });
  record('estimateFee', 'safe_transfer_from id = 65536', await fee([C('safe_transfer_from', [me.address, other.address, ...u256(65536), ...u256(0), 0n])]), { revert: 'Invalid badge id' });
  record('estimateFee', 'forge_batch truncated array', await fee([C('forge_batch', [3n, 256n, 256n, 256n])]), { revert: 'Failed to deserialize' });
  record('estimateFee', 'set_starknet_eligibility_merkle_root (non-owner)', await fee([C('set_starknet_eligibility_merkle_root', [1n])]), { revert: 'Only owner' });
  record('estimateFee', 'claim_calendar_day(41)', await fee([C('claim_calendar_day', [41n])]), { revert: 'Invalid calendar day' });
  record('estimateFee', 'inscribe_slot wildcard', await fee([C('inscribe_slot', [1n, 324n])]), { revert: 'Wildcards cannot inscribe' });
  record('estimateFee', 'align_evm_wallet high-s twin', await fee([C('align_evm_wallet', [evm.address, ...u256(good.r), ...u256(SECP_N - good.s), BigInt(1 - good.y), 10000n, 0n, 0n, 0n, 0n, 0n])]), { revert: 'Signature out of range' });

  // ---- 8. Optional AVNU build-only probes --------------------------------------------------
  if (WITH_AVNU) {
    console.log('\n8. AVNU paymaster build-only probes (paymaster_buildTransaction; never executed)');
    const envText = fs.existsSync(path.join(ROOT, '.env.local')) ? fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8') : '';
    const key = (envText.match(/^\s*VITE_AVNU_PAYMASTER_API_KEY\s*=\s*"?([^"\n\r]*)"?/m)?.[1] ?? '').trim();
    const redact = (s) => (key ? s.split(key).join('[REDACTED]') : s);
    const avnu = async (method, params) => {
      if (!ALLOWED_AVNU.has(method) || FORBIDDEN.test(method)) throw new Error(`SAFETY: AVNU method ${method} not allowed`);
      const res = await fetch('https://sepolia.paymaster.avnu.fi', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(key ? { 'x-paymaster-api-key': key } : {}) },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
      });
      return JSON.parse(redact(await res.text()));
    };
    const build = async (calls) => {
      assertNoDenylisted([me.address, ...calls.flatMap((c) => c.calldata)], 'AVNU build');
      const res = await avnu('paymaster_buildTransaction', {
        transaction: {
          type: 'deploy_and_invoke',
          deployment: { address: me.address, class_hash: OZ_CLASS, salt: me.pub, calldata: [me.pub], version: 1 },
          invoke: { user_address: me.address, calls: calls.map((c) => ({ to: CONTRACT, selector: sel(c.entry), calldata: c.calldata.map(hex) })) },
        },
        parameters: { version: '0x1', fee_mode: { mode: 'sponsored' } },
      });
      return res.error ? { reverted: true, text: JSON.stringify(res.error) } : { reverted: false, text: '' };
    };
    if (!key) console.log('  (no VITE_AVNU_PAYMASTER_API_KEY — sponsored build calls will be rejected by AVNU auth)');
    record('avnu', 'build claim_daily_faucet (control)', await build([C('claim_daily_faucet')]), { ok: true });
    record('avnu', 'build buy_packs pack_type = 3', await build([C('buy_packs', [3n, 1n])]), { revertAny: true });
    record('avnu', 'build set_eligibility_merkle_root (non-owner)', await build([C('set_eligibility_merkle_root', [1n])]), { revertAny: true });
    record('avnu', 'build forge_batch truncated array', await build([C('forge_batch', [3n, 256n])]), { revertAny: true });
  }

  // ---- Summary ------------------------------------------------------------------------------
  const failed = results.filter((r) => !r.pass);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} probes behaved as expected · broadcasts: 0 · STRK spent: 0`);
  if (JSON_OUT) {
    fs.writeFileSync(JSON_OUT, JSON.stringify({ block: header.block_number, contract: CONTRACT, results }, null, 2));
    console.log(`  results written to ${JSON_OUT}`);
  }
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((e) => {
  console.error(`\nProbe aborted: ${e.message}`);
  process.exitCode = 2;
});
