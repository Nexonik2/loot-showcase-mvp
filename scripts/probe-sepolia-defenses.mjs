#!/usr/bin/env node
/**
 * probe-sepolia-defenses.mjs — READ-ONLY black-box calldata probe of the live 3-contract
 * Loot Showcase deployment on Starknet Sepolia (src/lib/starknet/deployment.json).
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
// for traces (chain id + class hashes are re-verified on it before use). Override with --sim-rpc.
const SIM_FALLBACKS = ['https://starknet-sepolia-rpc.publicnode.com'];
const SIM_OVERRIDE = ARGS.includes('--sim-rpc') ? ARGS[ARGS.indexOf('--sim-rpc') + 1] : null;
let SIM_URL = RPC_URL;
const CONTRACT = deployment.contractAddress;
const SHOWCASE_NFT = deployment.showcaseNftAddress;
const SVG_RENDERER = deployment.svgRendererAddress;
const BADGE_SWAP = deployment.badgeSwapAddress;
const OZ_CLASS = deployment.ozAccountClassHash;

if (!CONTRACT || !SHOWCASE_NFT || !SVG_RENDERER || !BADGE_SWAP) {
  throw new Error('deployment.json is missing contractAddress, showcaseNftAddress, svgRendererAddress, or badgeSwapAddress');
}

// Canonical OpenZeppelin Cairo v4.0.1 SRC-5 interface IDs
const ISRC5_ID = 0x3f918d17e5ee77373b56385708f855659a07f75997f365cf87748628532a055n;
const IERC1155_ID = 0x6114a8f75559e1b39fcba08ce02961a1aa082d9256a158dd3e64964e4b1b52n;
const IERC1155_METADATA_URI_ID = 0xcabe2400d5fe509e1735ba9bad205ba5f3ca6e062da406f72f113feb889ef7n;
const IERC721_ID = 0x33eb2f84c309543403fd69f0d0f363781ef06ef6faeb0131ff16ea3175bd943n;
const IERC721_METADATA_ID = 0xabbcd595a567dce909050a1038e055daccb3c42af06f0add544fa90ee91f25n;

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
// Encoding / decoding helpers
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
const hex64 = (v) => '0x' + BigInt(v).toString(16).padStart(64, '0');
const sel = (name) => hash.getSelectorFromName(name);
const u256 = (v) => [BigInt(v) & ((1n << 128n) - 1n), BigInt(v) >> 128n];
const arr = (xs) => [BigInt(xs.length), ...xs.map(BigInt)];
const U128_MAX = (1n << 128n) - 1n;

function decodeCairoByteArray(felts) {
  if (!Array.isArray(felts) || felts.length < 3) {
    throw new Error(`Invalid ByteArray response length: ${felts?.length}`);
  }
  const nWords = Number(BigInt(felts[0]));
  const chunks = [];
  for (let i = 0; i < nWords; i += 1) {
    chunks.push(Buffer.from(BigInt(felts[1 + i]).toString(16).padStart(62, '0'), 'hex'));
  }
  const pendingWord = BigInt(felts[1 + nWords]);
  const pendingLen = Number(BigInt(felts[2 + nWords]));
  if (pendingLen > 0) {
    chunks.push(Buffer.from(pendingWord.toString(16).padStart(pendingLen * 2, '0'), 'hex'));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseMetadataDataUri(uri) {
  let jsonText = '';
  if (uri.startsWith('data:application/json;utf8,')) {
    jsonText = uri.slice('data:application/json;utf8,'.length);
  } else if (uri.startsWith('data:application/json;base64,')) {
    jsonText = Buffer.from(uri.slice('data:application/json;base64,'.length), 'base64').toString('utf8');
  } else {
    throw new Error(`Unexpected metadata prefix: ${uri.slice(0, 48)}`);
  }
  const metadata = JSON.parse(jsonText);
  if (typeof metadata.image !== 'string' || !metadata.image.startsWith('data:image/svg+xml;base64,')) {
    throw new Error('Metadata missing data:image/svg+xml;base64, image field');
  }
  const svg = Buffer.from(metadata.image.slice('data:image/svg+xml;base64,'.length), 'base64').toString('utf8');
  if (!svg.startsWith('<svg') || !svg.endsWith('</svg>')) {
    throw new Error('Decoded image is not valid <svg>...</svg>');
  }
  return { metadata, svg };
}

function executeCalldata(calls) {
  const out = [BigInt(calls.length)];
  for (const c of calls) {
    out.push(BigInt(c.to ?? CONTRACT), BigInt(sel(c.entry)), BigInt(c.calldata.length), ...c.calldata.map(BigInt));
  }
  return out;
}

function decodeReason(text) {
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
// EIP-191 v2 domain-bound digest (matches src/lib/starknet/evmSessionWallet.ts & alignment.cairo)
function evmAlignmentDigest(starknetPlayer, contractAddr = CONTRACT, chainIdShort = 'SN_SEPOLIA') {
  const chainFelt = shortString.encodeShortString(chainIdShort);
  const body = [
    'Loot Showcase Alignment v2',
    `Player:${hex64(starknetPlayer)}`,
    `Contract:${hex64(contractAddr)}`,
    `Chain:${hex64(chainFelt)}`,
  ].join('\n');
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
let header;
let pinnedBlock;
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

async function callContractView(address, entry, calldata = []) {
  assertNoDenylisted(calldata, `call ${entry}`);
  const res = await rpc('starknet_call', {
    request: { contract_address: address, entry_point_selector: sel(entry), calldata: calldata.map(hex) },
    block_id: 'latest',
  });
  if (res.error) return { ...classifyRpcError(res.error), result: null };
  return { reverted: false, text: '', result: res.result };
}
const callView = (entry, calldata = []) => callContractView(CONTRACT, entry, calldata);
const callNftView = (entry, calldata = []) => callContractView(SHOWCASE_NFT, entry, calldata);
const callRendererView = (entry, calldata = []) => callContractView(SVG_RENDERER, entry, calldata);
const callSwapView = (entry, calldata = []) => callContractView(BADGE_SWAP, entry, calldata);

function classifyRpcError(err) {
  const text = JSON.stringify(err);
  if (err.code === 21 || err.code === 40 || err.code === 41) return { reverted: true, text };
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
  let pass;
  if (outcome.harnessError) pass = false;
  else if (expect.ok) pass = !outcome.reverted;
  else pass = outcome.reverted && matches(outcome.text, expect.revert);
  const reason = outcome.text ? decodeReason(outcome.text) : '';
  const short = (reason.match(/'[^']{3,31}'/g) || []).slice(-2).join(' | ') ||
    (reason.match(/Failed to deserialize[^"\\]*|Input too long[^"\\]*|not deployed|ENTRYPOINT_NOT_FOUND|Invalid params|Entry point[^"\\]*/i) || [''])[0];
  results.push({ group, name, pass, expected: expect.ok ? 'success' : `revert ${expect.revert ?? '(any)'}`, observed: outcome.harnessError ? 'HARNESS ERROR' : outcome.reverted ? `revert ${short}`.trim() : 'success', note });
  const tag = pass ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m';
  console.log(`  [${tag}] ${name}${note ? `  — ${note}` : ''}`);
  if (!pass) console.log(`         expected ${expect.ok ? 'success' : `revert '${expect.revert ?? 'any'}'`}; observed: ${reason.slice(0, 400)}`);
}

// ---------------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------------
async function main() {
  console.log('LootShowcase Sepolia READ-ONLY defense probe (4-contract stack)');
  console.log(`  LootShowcase        ${CONTRACT}`);
  console.log(`  ShowcaseNFT         ${SHOWCASE_NFT}`);
  console.log(`  ShowcaseSvgRenderer ${SVG_RENDERER}`);
  console.log(`  BadgeSwap           ${BADGE_SWAP}`);
  console.log(`  rpc                 ${RPC_URL}\n`);

  // ---- Preflight --------------------------------------------------------------------------
  const chain = (await rpc('starknet_chainId', [])).result;
  if (chain !== shortString.encodeShortString('SN_SEPOLIA')) throw new Error(`Not Sepolia: ${chain}`);
  const spec = (await rpc('starknet_specVersion', [])).result;
  const clsGame = (await rpc('starknet_getClassHashAt', { block_id: 'latest', contract_address: CONTRACT })).result;
  const clsNft = (await rpc('starknet_getClassHashAt', { block_id: 'latest', contract_address: SHOWCASE_NFT })).result;
  const clsRen = (await rpc('starknet_getClassHashAt', { block_id: 'latest', contract_address: SVG_RENDERER })).result;
  const clsSwap = (await rpc('starknet_getClassHashAt', { block_id: 'latest', contract_address: BADGE_SWAP })).result;
  if (BigInt(clsGame) !== BigInt(deployment.classHash)) throw new Error(`LootShowcase class hash drift: ${clsGame}`);
  if (BigInt(clsNft) !== BigInt(deployment.showcaseNftClassHash)) throw new Error(`ShowcaseNFT class hash drift: ${clsNft}`);
  if (BigInt(clsRen) !== BigInt(deployment.svgRendererClassHash)) throw new Error(`ShowcaseSvgRenderer class hash drift: ${clsRen}`);
  if (BigInt(clsSwap) !== BigInt(deployment.badgeSwapClassHash)) throw new Error(`BadgeSwap class hash drift: ${clsSwap}`);
  const blk = (await rpc('starknet_getBlockWithTxHashes', { block_id: 'latest' })).result;
  const { transactions: _t, ...hdr } = blk;
  header = hdr;
  pinnedBlock = { block_number: hdr.block_number };
  console.log(`  chain SN_SEPOLIA · spec ${spec} · block ${hdr.block_number} · all 4 class hashes match deployment ✔`);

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
  const C = (entry, calldata = [], to = CONTRACT) => ({ entry, calldata, to });

  // ---- 0. Harness controls ----------------------------------------------------------------
  console.log('0. Harness controls (prove the simulator can succeed, so reverts below are meaningful)');
  record('control', 'get_season_info view', season, { ok: true });
  record('control', 'roots & VRF pk match deployment.json', {
    reverted: !(
      BigInt(season.result[3]) === BigInt(deployment.eligibilityMerkleRoot) &&
      BigInt((await callView('get_starknet_merkle_root')).result[0]) === BigInt(deployment.starknetEligibilityMerkleRoot) &&
      BigInt((await callView('get_vrf_public_key')).result[0]) === BigInt(deployment.vrfPublicKeyX) &&
      BigInt((await callView('get_vrf_public_key')).result[1]) === BigInt(deployment.vrfPublicKeyY) &&
      BigInt((await callView('get_showcase_nft')).result[0]) === BigInt(SHOWCASE_NFT) &&
      BigInt((await callView('get_svg_renderer')).result[0]) === BigInt(SVG_RENDERER)
    ),
    text: 'deployment config mismatch',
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
  record('decode', 'commit_open_packs bias = 256', await sim([C('commit_open_packs', [0n, 1n, 256n])]), { revert: 'Failed to deserialize' });
  record('decode', 'commit_forge truncated (len=3, 1 tuple)', await sim([C('commit_forge', [3n, 256n, 256n, 256n])]), { revert: 'Failed to deserialize' });
  record('decode', 'inscribe_slot slot_id = 256', await sim([C('inscribe_slot', [256n, 256n])]), { revert: 'Failed to deserialize' });
  record('decode', 'claim_calendar_day day = 256', await sim([C('claim_calendar_day', [256n])]), { revert: 'Failed to deserialize' });
  record('decode', 'forge_badges id = 65536 (u16 overflow)', await sim([C('forge_badges', [65536n, 256n, 256n])]), { revert: 'Failed to deserialize' });
  record('decode', 'forge_batch truncated (len=3, 1 tuple)', await sim([C('forge_batch', [3n, 256n, 256n, 256n])]), { revert: 'Failed to deserialize' });
  record('decode', 'forge_batch len = 2^32 (huge length)', await sim([C('forge_batch', [(1n << 32n) - 1n, 256n, 256n, 256n])]), { revert: 'Failed to deserialize' });
  record('decode', 'safe_transfer_from data span truncated', await sim([C('safe_transfer_from', [me.address, other.address, ...u256(0), ...u256(1), 5n, 1n])]), { revert: 'Failed to deserialize' });
  record('decode', 'safe_batch_transfer_from ids span truncated', await sim([C('safe_batch_transfer_from', [me.address, other.address, 2n, ...u256(0)])]), { revert: 'Failed to deserialize' });
  record('decode', 'align_starknet_wallet signature truncated', await sim([C('align_starknet_wallet', [me.address, 4n, 1n])]), { revert: 'Failed to deserialize' });
  record('decode', 'align_evm_wallet y_parity missing', await sim([C('align_evm_wallet', [evm.address, ...u256(1), ...u256(1)])]), { revert: 'Failed to deserialize' });
  record('decode', 'align_evm_wallet mult_bps = 65536 (u16 overflow)', await sim([C('align_evm_wallet', [evm.address, ...u256(1), ...u256(1), 0n, 65536n, 0n, 0n, 0n, 0n, 0n])]), { revert: 'Failed to deserialize' });
  record('decode', 'testnet_advance_days days = 256', await sim([C('testnet_advance_days', [256n])]), { revert: 'Failed to deserialize' });

  // ---- 2. ERC-1155 & SRC-5 on LootShowcase -----------------------------------------------
  console.log('\n2. ERC-1155 id/value truncation, batch transfers & SRC-5 (LootShowcase)');
  const checkBool = async (fn, addr, id, want) => {
    const r = await callContractView(addr, fn, [id]);
    return { reverted: r.reverted || BigInt(r.result?.[0] ?? 99) !== (want ? 1n : 0n), text: r.text || `got ${r.result?.[0]}` };
  };
  record('src5', 'LootShowcase supports ISRC5', await checkBool('supports_interface', CONTRACT, ISRC5_ID, true), { ok: true });
  record('src5', 'LootShowcase supports IERC1155', await checkBool('supports_interface', CONTRACT, IERC1155_ID, true), { ok: true });
  record('src5', 'LootShowcase supports IERC1155MetadataURI', await checkBool('supports_interface', CONTRACT, IERC1155_METADATA_URI_ID, true), { ok: true });
  record('src5', 'LootShowcase rejects IERC721', await checkBool('supports_interface', CONTRACT, IERC721_ID, false), { ok: true });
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
  record('erc1155', 'safe_batch_transfer_from length mismatch', await sim([C('safe_batch_transfer_from', [me.address, other.address, 1n, ...u256(0), 0n, 0n])]), { revert: 'Length mismatch' });
  record('erc1155', 'safe_batch_transfer_from value = 2^32', await sim([C('safe_batch_transfer_from', [me.address, other.address, 1n, ...u256(0), 1n, ...u256(1n << 32n), 0n])]), { revert: 'Amount overflow' });
  record('erc1155', 'safe_batch_transfer_from overdraw', await sim([C('safe_batch_transfer_from', [me.address, other.address, 1n, ...u256(256), 1n, ...u256(1), 0n])]), { revert: 'Insufficient badge balance' });
  record('erc1155', 'safe_batch_transfer_from unauthorized', await sim([C('safe_batch_transfer_from', [other.address, me.address, 1n, ...u256(0), 1n, ...u256(1), 0n])]), { revert: 'Not authorized' });
  record('erc1155', 'set_approval_for_all(self)', await sim([C('set_approval_for_all', [me.address, 1n])]), { revert: 'Cannot approve self' });

  // ---- 3. Dedicated ERC-721 ShowcaseNFT & 3-phase Post-Season lifecycle ------------------
  console.log('\n3. Dedicated ERC-721 ShowcaseNFT, SRC-5 & Day-50 Post-Season lifecycle');
  record('erc721', 'ShowcaseNFT supports ISRC5', await checkBool('supports_interface', SHOWCASE_NFT, ISRC5_ID, true), { ok: true });
  record('erc721', 'ShowcaseNFT supports IERC721', await checkBool('supports_interface', SHOWCASE_NFT, IERC721_ID, true), { ok: true });
  record('erc721', 'ShowcaseNFT supports IERC721Metadata', await checkBool('supports_interface', SHOWCASE_NFT, IERC721_METADATA_ID, true), { ok: true });
  record('erc721', 'ShowcaseNFT rejects IERC1155', await checkBool('supports_interface', SHOWCASE_NFT, IERC1155_ID, false), { ok: true });
  const nftName = await callNftView('name');
  const nftSym = await callNftView('symbol');
  const gotGame = await callNftView('get_game_contract');
  record('erc721', 'ShowcaseNFT name/symbol/game_contract match', {
    reverted: !(decodeCairoByteArray(nftName.result) === 'Loot Showcase' && decodeCairoByteArray(nftSym.result) === 'LOOTSC' && BigInt(gotGame.result[0]) === BigInt(CONTRACT)),
    text: 'nft metadata mismatch',
  }, { ok: true });
  record('erc721', 'old LootShowcase.transfer_showcase removed', await callView('transfer_showcase', [other.address, ...u256(me.address)]), { revert: 'entry point does not exist' });
  record('erc721', 'owner_of_showcase u256::MAX', await callView('owner_of_showcase', [U128_MAX, U128_MAX]), { revert: 'Invalid showcase token id' });
  record('erc721', 'owner_of_showcase 2^251 (not an address)', await callView('owner_of_showcase', u256(1n << 251n)), { revert: 'Invalid creator' });
  record('erc721', 'ShowcaseNFT.mint_from_game locked to game contract', await sim([C('mint_from_game', [me.address, ...u256(me.address)], SHOWCASE_NFT)]), { revert: 'Only game contract' });
  record('erc721', 'ShowcaseNFT.owner_of unminted reverts', await callNftView('owner_of', u256(me.address)), { revert: 'ERC721: invalid token ID' });
  record('erc721', 'ShowcaseNFT.approve unminted reverts', await sim([C('approve', [other.address, ...u256(me.address)], SHOWCASE_NFT)]), { revert: 'ERC721: invalid token ID' });
  record('erc721', 'ShowcaseNFT.transfer_from unminted reverts', await sim([C('transfer_from', [me.address, other.address, ...u256(me.address)], SHOWCASE_NFT)]), { revert: 'ERC721: invalid token ID' });
  record('erc721', 'mint_showcase before Day 50', await sim([C('claim_daily_faucet'), C('mint_showcase')]), { revert: 'Mint locked until Day 50' });
  record('erc721', 'swap_showcase_slots before Day 50', await sim([C('swap_showcase_slots', [1n, 2n])]), { revert: 'Only available in post-season' });
  record('erc721', 'swap_showcase_slots slot 0 on Day 50', await sim([C('testnet_advance_days', [50n]), C('swap_showcase_slots', [0n, 2n])]), { revert: 'Invalid showcase slot id' });
  record('erc721', 'swap_showcase_slots slot 9 on Day 50', await sim([C('testnet_advance_days', [50n]), C('swap_showcase_slots', [1n, 9n])]), { revert: 'Invalid showcase slot id' });
  record('erc721', 'swap_showcase_slots identical slots', await sim([C('testnet_advance_days', [50n]), C('swap_showcase_slots', [2n, 2n])]), { revert: 'Cannot swap identical slots' });
  record('erc721', '[INFO testnet-only] offset allows Day-50 mint & ERC-721 transfer', await sim([
    C('claim_daily_faucet'),
    C('testnet_advance_days', [50n]),
    C('mint_showcase'),
    C('transfer_from', [me.address, other.address, ...u256(me.address)], SHOWCASE_NFT),
  ]), { ok: true }, 'known finding: remove testnet_advance_days before mainnet');

  // ---- 4. Admin access control ------------------------------------------------------------
  console.log('\n4. Admin access control (non-owner)');
  record('admin', 'set_eligibility_merkle_root via starknet_call', await callView('set_eligibility_merkle_root', [1n]), { revert: 'Only owner' });
  record('admin', 'set_starknet_eligibility_merkle_root via starknet_call', await callView('set_starknet_eligibility_merkle_root', [1n]), { revert: 'Only owner' });
  record('admin', 'set_eligibility_merkle_root (ephemeral sim)', await sim([C('set_eligibility_merkle_root', [0x1234n])]), { revert: 'Only owner' });
  record('admin', 'set_starknet_eligibility_merkle_root (ephemeral sim)', await sim([C('set_starknet_eligibility_merkle_root', [0x1234n])]), { revert: 'Only owner' });
  record('admin', 'set_vrf_public_key (non-owner)', await sim([C('set_vrf_public_key', [1n, 2n])]), { revert: 'Only owner' });
  record('admin', 'set_showcase_nft (non-owner)', await sim([C('set_showcase_nft', [other.address])]), { revert: 'Only owner' });
  record('admin', 'set_svg_renderer (non-owner)', await sim([C('set_svg_renderer', [other.address])]), { revert: 'Only owner' });
  record('admin', 'freeze_svg_renderer (non-owner)', await sim([C('freeze_svg_renderer')]), { revert: 'Only owner' });
  record('admin', 'transfer_ownership (non-owner)', await sim([C('transfer_ownership', [me.address])]), { revert: 'Only owner' });
  record('admin', 'accept_ownership (not pending owner)', await sim([C('accept_ownership')]), { revert: 'Only pending owner' });
  record('admin', 'testnet_advance_days(0)', await sim([C('testnet_advance_days', [0n])]), { revert: 'Invalid day advance' });
  record('admin', 'testnet_advance_days(51)', await sim([C('testnet_advance_days', [51n])]), { revert: 'Invalid day advance' });

  // ---- 5. Gameplay bounds -----------------------------------------------------------------
  console.log('\n5. Gameplay bounds: pack_type / count / bias / calendar / forge / slot / freeze');
  record('gameplay', 'buy_packs pack_type = 3', await sim([C('buy_packs', [3n, 1n])]), { revert: 'Invalid pack type' });
  record('gameplay', 'buy_packs count = 0', await sim([C('buy_packs', [0n, 0n])]), { revert: 'Invalid pack count' });
  record('gameplay', 'buy_packs count = 21', await sim([C('buy_packs', [0n, 21n])]), { revert: 'Invalid pack count' });
  record('gameplay', 'buy_packs without INK', await sim([C('buy_packs', [2n, 1n])]), { revert: 'Insufficient INK' });
  record('gameplay', 'commit_open_packs count = 0', await sim([C('commit_open_packs', [0n, 0n, 255n])]), { revert: 'Invalid batch size' });
  record('gameplay', 'commit_open_packs count = 21', await sim([C('commit_open_packs', [0n, 21n, 255n])]), { revert: 'Invalid batch size' });
  record('gameplay', 'commit_open_packs pack_type = 9', await sim([C('commit_open_packs', [9n, 1n, 255n])]), { revert: 'Invalid pack type' });
  record('gameplay', 'commit_open_packs Explorer bias = 4', await sim([C('commit_open_packs', [0n, 1n, 4n])]), { revert: 'Invalid shape bias' });
  record('gameplay', 'commit_open_packs Degen bias = 16', await sim([C('commit_open_packs', [2n, 1n, 16n])]), { revert: 'Invalid project bias' });
  record('gameplay', 'commit_open_packs Adventurer bias = 16', await sim([C('commit_open_packs', [1n, 1n, 16n])]), { revert: 'Invalid project bias' });
  record('gameplay', 'commit_open_packs with no packs', await sim([C('commit_open_packs', [2n, 1n, 255n])]), { revert: 'Insufficient Degen packs' });
  record('gameplay', 'claim_calendar_day(0)', await sim([C('claim_calendar_day', [0n])]), { revert: 'Invalid calendar day' });
  record('gameplay', 'claim_calendar_day(41)', await sim([C('claim_calendar_day', [41n])]), { revert: 'Invalid calendar day' });
  record('gameplay', 'claim_calendar_day(40) (future)', await sim([C('claim_calendar_day', [40n])]), { revert: day >= 40n ? undefined : 'Calendar day locked' });
  record('gameplay', 'claim_calendar_day twice', await sim([C('claim_daily_faucet'), C('claim_calendar_day', [1n]), C('claim_calendar_day', [1n])]), { revert: 'Already claimed calendar day' });
  record('gameplay', 'claim_daily_faucet twice same day', await sim([C('claim_daily_faucet'), C('claim_daily_faucet')]), { revert: 'Already claimed today' });
  record('gameplay', 'forge_badges id 325', await sim([C('forge_badges', [325n, 256n, 256n])]), { revert: 'Invalid badge id' });
  record('gameplay', 'forge_badges T1 inputs', await sim([C('forge_badges', [0n, 0n, 0n])]), { revert: 'T1 cannot be forged' });
  record('gameplay', 'forge_badges 2 wildcards', await sim([C('forge_badges', [324n, 324n, 256n])]), { revert: 'Max 1 wildcard per forge' });
  record('gameplay', 'forge_badges unowned duplicates', await sim([C('forge_badges', [256n, 256n, 256n])]), { revert: 'Insufficient badge balance' });
  // Mixed-project same-shape (T5 P0 S0 + T5 P0 S0 + T5 P1 S0 -> 256, 256, 260) is random -> must use commit_forge
  record('gameplay', 'forge_badges rejects random recipe', await sim([C('forge_badges', [256n, 256n, 260n])]), { revert: 'Random forge requires commit' });
  record('gameplay', 'forge_batch empty', await sim([C('forge_batch', [0n])]), { revert: 'Invalid batch size' });
  record('gameplay', 'forge_batch 21 recipes', await sim([C('forge_batch', [21n, ...Array(63).fill(256n)])]), { revert: 'Invalid batch size' });
  record('gameplay', 'forge_batch with an invalid id mid-batch', await sim([C('forge_batch', [2n, 256n, 257n, 999n, 256n, 256n, 256n])]), { revert: 'Invalid badge id' });
  record('gameplay', 'commit_forge empty', await sim([C('commit_forge', [0n])]), { revert: 'Invalid batch size' });
  record('gameplay', 'commit_forge 21 recipes', await sim([C('commit_forge', [21n, ...Array(63).fill(256n)])]), { revert: 'Invalid batch size' });
  record('gameplay', 'inscribe_slot wildcard', await sim([C('inscribe_slot', [1n, 324n])]), { revert: 'Wildcards cannot inscribe' });
  record('gameplay', 'inscribe_slot id 325', await sim([C('inscribe_slot', [1n, 325n])]), { revert: 'Invalid badge id' });
  record('gameplay', 'Day-50 freeze (via own offset)', await sim([C('testnet_advance_days', [50n]), C('claim_daily_faucet')]), { revert: 'Season frozen at Day 50' });

  // ---- 6. Alignment cryptography (EIP-191 v2 domain-bound) --------------------------------
  console.log('\n6. Alignment cryptography (EIP-191 v2 domain-bound EVM & Starknet lanes)');
  const digest = evmAlignmentDigest(me.address);
  const good = evmSign(evm.sk, digest);
  const alignEvm = (r, s, y, mult = 10000n, evmAddr = evm.address, proof = []) =>
    C('align_evm_wallet', [evmAddr, ...u256(r), ...u256(s), BigInt(y), mult, 0n, 0n, 0n, 0n, ...arr(proof)]);
  record('crypto', 'EVM v2 valid sig, not in Merkle tree', await sim([alignEvm(good.r, good.s, good.y)]), { revert: 'Invalid Merkle proof' }, 'v2 domain-bound sig accepted; allow-list enforced');
  const legacyBody = `Loot Showcase Alignment:${hex64(me.address)}`;
  const legacyDigest = keccak_256(new TextEncoder().encode(`\x19Ethereum Signed Message:\n${legacyBody.length}${legacyBody}`));
  const legacySig = evmSign(evm.sk, legacyDigest);
  record('crypto', 'EVM legacy v1 sig rejected (L-01 fixed)', await sim([alignEvm(legacySig.r, legacySig.s, legacySig.y)]), { revert: 'Invalid signature' });
  const wrongContractDigest = evmAlignmentDigest(me.address, SHOWCASE_NFT);
  const wrongContractSig = evmSign(evm.sk, wrongContractDigest);
  record('crypto', 'EVM cross-contract sig rejected (L-01 fixed)', await sim([alignEvm(wrongContractSig.r, wrongContractSig.s, wrongContractSig.y)]), { revert: 'Invalid signature' });
  record('crypto', 'EVM high-s malleated twin', await sim([alignEvm(good.r, SECP_N - good.s, 1 - good.y)]), { revert: 'Signature out of range' });
  record('crypto', 'EVM wrong y_parity', await sim([alignEvm(good.r, good.s, 1 - good.y)]), { revertAny: true });
  record('crypto', 'EVM r = 0', await sim([alignEvm(0n, good.s, good.y)]), { revert: 'Signature out of range' });
  record('crypto', 'EVM s = 0', await sim([alignEvm(good.r, 0n, good.y)]), { revert: 'Signature out of range' });
  record('crypto', 'EVM r = N', await sim([alignEvm(SECP_N, good.s, good.y)]), { revert: 'Signature out of range' });
  record('crypto', 'EVM zero EthAddress', await sim([alignEvm(good.r, good.s, good.y, 10000n, 0n)]), { revert: 'Invalid signature' });
  record('crypto', 'EVM sig bound to another player', await simulate(other, [alignEvm(good.r, good.s, good.y)]), { revert: 'Invalid signature' });
  record('crypto', 'EVM mult_bps = 20001', await sim([alignEvm(good.r, good.s, good.y, 20001n)]), { revert: 'Invalid holder multiplier' });
  record('crypto', 'EVM mult_bps = 25000 (old cap)', await sim([alignEvm(good.r, good.s, good.y, 25000n)]), { revert: 'Invalid holder multiplier' });
  record('crypto', 'EVM mult_bps = 9999', await sim([alignEvm(good.r, good.s, good.y, 9999n)]), { revert: 'Invalid holder multiplier' });
  record('crypto', 'EVM forged Merkle proof', await sim([alignEvm(good.r, good.s, good.y, 20000n, evm.address, [0x1234n, 0x5678n])]), { revert: 'Invalid Merkle proof' });

  const alignSn = (wallet, sig = [], mult = 10000n, proof = []) =>
    C('align_starknet_wallet', [wallet, ...arr(sig), mult, 0n, 0n, 0n, 0n, ...arr(proof)]);
  record('crypto', 'SN wallet = 0', await sim([alignSn(0n)]), { revert: 'Invalid Starknet wallet' });
  record('crypto', 'SN self-wallet shortcut, not in tree', await sim([alignSn(me.address)]), { revert: 'Invalid Merkle proof' });
  record('crypto', 'SN mult_bps = 20001', await sim([alignSn(me.address, [], 20001n)]), { revert: 'Invalid holder multiplier' });
  record('crypto', 'SN mult_bps = 25000 (old cap)', await sim([alignSn(me.address, [], 25000n)]), { revert: 'Invalid holder multiplier' });
  record('crypto', 'SN undeployed SRC6 wallet', await sim([alignSn(other.address, [1n, 2n])]), { revertAny: true });
  record('crypto', 'SN wallet without is_valid_signature', await sim([alignSn(CONTRACT, [1n])]), { revertAny: true });
  record('crypto', 'SN forged Merkle proof via self-shortcut', await sim([alignSn(me.address, [], 20000n, [0xabcn])]), { revert: 'Invalid Merkle proof' });
  record('calendar', 'M-01 sequential gate locks Day 1 before check-in', await sim([C('claim_calendar_day', [1n])]), { revert: 'Calendar day locked' });

  // ---- 7. H-02 RNG Hardening Fixed (ECVRF Commit–Reveal) ----------------------------------
  console.log('\n7. H-02 RNG hardening verification (open_packs_batch removed, ECVRF commit-reveal active)');
  record('rng', 'old open_packs_batch removed (H-02 fixed)', await callView('open_packs_batch', [0n, 1n, 255n]), { revert: 'entry point does not exist' });
  {
    const commitCalls = [C('claim_daily_faucet'), C('buy_packs', [0n, 1n]), C('commit_open_packs', [0n, 1n, 255n])];
    const commitOut = await sim(commitCalls, { block: pinnedBlock });
    const target = BigInt(sel('commit_open_packs'));
    const walk = (node) => {
      if (!node || typeof node !== 'object') return null;
      if (node.entry_point_selector && BigInt(node.entry_point_selector) === target) return node;
      for (const child of node.calls ?? []) {
        const hit = walk(child);
        if (hit) return hit;
      }
      return null;
    };
    const commitNode = walk(commitOut.trace?.execute_invocation);
    const leaksZeroPulls = commitNode && commitNode.result.length === 1 && BigInt(commitNode.result[0]) === 1n;
    record('rng', 'commit_open_packs returns commit_id only (zero pull leak)', {
      reverted: commitOut.reverted || !leaksZeroPulls,
      text: commitOut.text || `unexpected result=${JSON.stringify(commitNode?.result)}`,
    }, { ok: true }, `commit_id=${commitNode?.result?.[0]}`);
    record('rng', 'reveal_open_packs rejects bogus VRF proof', await sim([...commitCalls, C('reveal_open_packs', [me.address, 1n, 2n, 3n, 4n])]), { revertAny: true });
    record('rng', 'reveal_open_packs_fallback blocked before 100 blocks', await sim([...commitCalls, C('reveal_open_packs_fallback', [me.address])]), { revert: 'Fallback delay not elapsed' });
  }

  // ---- 7b. Cross-check on primary RPC via starknet_estimateFee ----------------------------
  console.log(`\n7b. Cross-check on primary RPC (${RPC_URL}) via starknet_estimateFee`);
  const fee = (calls) => estimateFee(me, calls);
  record('estimateFee', 'buy_packs pack_type = 3', await fee([C('buy_packs', [3n, 1n])]), { revert: 'Invalid pack type' });
  record('estimateFee', 'commit_open_packs Adventurer bias = 16', await fee([C('commit_open_packs', [1n, 1n, 16n])]), { revert: 'Invalid project bias' });
  record('estimateFee', 'safe_transfer_from id = 65536', await fee([C('safe_transfer_from', [me.address, other.address, ...u256(65536), ...u256(0), 0n])]), { revert: 'Invalid badge id' });
  record('estimateFee', 'forge_batch truncated array', await fee([C('forge_batch', [3n, 256n, 256n, 256n])]), { revert: 'Failed to deserialize' });
  record('estimateFee', 'set_starknet_eligibility_merkle_root (non-owner)', await fee([C('set_starknet_eligibility_merkle_root', [1n])]), { revert: 'Only owner' });
  record('estimateFee', 'claim_calendar_day(41)', await fee([C('claim_calendar_day', [41n])]), { revert: 'Invalid calendar day' });
  record('estimateFee', 'inscribe_slot wildcard', await fee([C('inscribe_slot', [1n, 324n])]), { revert: 'Wildcards cannot inscribe' });
  record('estimateFee', 'align_evm_wallet high-s twin', await fee([alignEvm(good.r, SECP_N - good.s, 1 - good.y)]), { revert: 'Signature out of range' });

  // ---- 8. Optional AVNU build-only probes -------------------------------------------------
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
          invoke: { user_address: me.address, calls: calls.map((c) => ({ to: c.to ?? CONTRACT, selector: sel(c.entry), calldata: c.calldata.map(hex) })) },
        },
        parameters: { version: '0x1', fee_mode: { mode: 'sponsored' } },
      });
      return res.error ? { reverted: true, text: JSON.stringify(res.error) } : { reverted: false, text: '' };
    };
    if (!key) console.log('  (no VITE_AVNU_PAYMASTER_API_KEY — sponsored build calls will be rejected by AVNU auth)');
    record('avnu', 'build claim_daily_faucet (control)', await build([C('claim_daily_faucet')]), { ok: true });
    record('avnu', 'build set_approval_for_all(BadgeSwap, true)', await build([C('set_approval_for_all', [BADGE_SWAP, 1n])]), { ok: true });
    record('avnu', 'build buy_packs pack_type = 3', await build([C('buy_packs', [3n, 1n])]), { revertAny: true });
    record('avnu', 'build set_eligibility_merkle_root (non-owner)', await build([C('set_eligibility_merkle_root', [1n])]), { revertAny: true });
    record('avnu', 'build forge_batch truncated array', await build([C('forge_batch', [3n, 256n])]), { revertAny: true });
    record('avnu', 'build BadgeSwap.create_order invalid qty', await build([C('create_order', [0n, 256n, 0n, 1n, 1n, 5n, 255n, 255n, 3600n], BADGE_SWAP)]), { revertAny: true });
    record('avnu', 'build BadgeSwap.fill_order non-existent', await build([C('fill_order', [999999n, 256n, 1n, 1n, 256n], BADGE_SWAP)]), { revertAny: true });
  }

  // ---- 9. Live Onchain SVG & Metadata Renderer --------------------------------------------
  console.log('\n9. Live onchain SVG & metadata renderer verification');
  for (const [label, bid] of [['uri(0) T1 Realms Circle', 0], ['uri(324) T5 Wildcard', 324]]) {
    const r = await callView('uri', u256(bid));
    let parseErr = '';
    let note = '';
    if (!r.reverted && r.result) {
      try {
        const uriStr = decodeCairoByteArray(r.result);
        const { metadata, svg } = parseMetadataDataUri(uriStr);
        note = `"${metadata.name}" · SVG ${svg.length}B · URI ${uriStr.length}B`;
      } catch (e) {
        parseErr = e.message;
      }
    }
    record('svg', label, parseErr ? { reverted: true, text: parseErr } : r, { ok: true }, note);
  }
  {
    const fullGrid = [
      1n, 0n, 0n, // Slot 1: T1 Realms Circle
      2n, 0n, 0n, // Slot 2: T2 Realms Circle (Dual synergy with 1)
      3n, 0n, 1n, // Slot 3: T3 Realms Square (Project synergy with 2)
      4n, 3n, 1n, // Slot 4: T4 Adventure Gold Square (Shape synergy with 3)
      2n, 1n, 0n, // Slot 5: T2 Treasure Circle (Shape synergy with 1)
      3n, 1n, 2n, // Slot 6: T3 Treasure Triangle (Project synergy with 5)
      4n, 7n, 2n, // Slot 7: T4 Loot Dungeon Triangle (Shape synergy with 6)
      5n, 15n, 3n, // Slot 8: T5 LootWatcher Hexagon
    ];
    const r = await callRendererView('render_showcase_token_uri', [...u256(me.address), ...fullGrid, 145n, 1n]);
    let parseErr = '';
    let note = '';
    if (!r.reverted && r.result) {
      try {
        const uriStr = decodeCairoByteArray(r.result);
        const { metadata, svg } = parseMetadataDataUri(uriStr);
        note = `"${metadata.name}" · SVG ${svg.length}B · URI ${uriStr.length}B`;
      } catch (e) {
        parseErr = e.message;
      }
    }
    record('svg', 'render_showcase_token_uri (full 8-badge Shiny)', parseErr ? { reverted: true, text: parseErr } : r, { ok: true }, note);
  }

  // ---- 10. BadgeSwap P2P Trade Hub defenses -----------------------------------------------
  console.log('\n10. BadgeSwap P2P Trade Hub defenses (read-only)');
  const swapCfg = await callSwapView('get_config', []);
  record('swap', 'BadgeSwap get_config matches LootShowcase & season bounds', {
    reverted: swapCfg.reverted || !(
      BigInt(swapCfg.result[0]) === BigInt(CONTRACT) &&
      BigInt(swapCfg.result[1]) === startTs &&
      BigInt(swapCfg.result[2]) === endTs &&
      BigInt(swapCfg.result[3]) === 20n
    ),
    text: swapCfg.text || 'swap config mismatch',
  }, { ok: true });
  const missingOrder = await callSwapView('get_order', [999999n]);
  record('swap', 'get_order(999999) returns STATUS_NONE', {
    reverted: missingOrder.reverted || BigInt(missingOrder.result?.[missingOrder.result.length - 2] ?? 99) !== 0n,
    text: missingOrder.text || 'expected STATUS_NONE',
  }, { ok: true });
  record('swap', 'get_active_orders(0, 10) view', await callSwapView('get_active_orders', [0n, 10n]), { ok: true });
  record('swap', 'get_order truncated calldata', await callSwapView('get_order', []), { revert: 'Failed to deserialize' });
  record('swap', 'create_order invalid badge id (325)', await sim([C('create_order', [0n, 325n, 1n, 1n, 1n, 5n, 255n, 255n, 3600n], BADGE_SWAP)]), { revert: 'Invalid badge id' });
  record('swap', 'create_order zero offer qty', await sim([C('create_order', [0n, 256n, 0n, 1n, 1n, 5n, 255n, 255n, 3600n], BADGE_SWAP)]), { revert: 'Invalid offer quantity' });
  record('swap', 'create_order over max offer qty', await sim([C('create_order', [0n, 256n, 1001n, 1n, 1n, 5n, 255n, 255n, 3600n], BADGE_SWAP)]), { revert: 'Invalid offer quantity' });
  record('swap', 'create_order zero want qty', await sim([C('create_order', [0n, 256n, 1n, 0n, 1n, 5n, 255n, 255n, 3600n], BADGE_SWAP)]), { revert: 'Invalid want quantity' });
  record('swap', 'create_order 0 want rules', await sim([C('create_order', [0n, 256n, 1n, 1n, 0n, 3600n], BADGE_SWAP)]), { revert: 'Invalid want rules count' });
  record('swap', 'create_order 5 want rules', await sim([C('create_order', [0n, 256n, 1n, 1n, 5n, 5n, 255n, 255n, 5n, 255n, 255n, 5n, 255n, 255n, 5n, 255n, 255n, 5n, 255n, 255n, 3600n], BADGE_SWAP)]), { revert: 'Invalid want rules count' });
  record('swap', 'create_order mismatched wildcard (proj=16, shape=0)', await sim([C('create_order', [0n, 256n, 1n, 1n, 1n, 5n, 16n, 0n, 3600n], BADGE_SWAP)]), { revert: 'Invalid want rule' });
  record('swap', 'create_order invalid tier (6)', await sim([C('create_order', [0n, 256n, 1n, 1n, 1n, 6n, 255n, 255n, 3600n], BADGE_SWAP)]), { revert: 'Invalid want rule' });
  record('swap', 'create_order self-targeted OTC', await sim([C('create_order', [me.address, 256n, 1n, 1n, 1n, 5n, 255n, 255n, 3600n], BADGE_SWAP)]), { revert: 'Cannot target self' });
  record('swap', 'create_order duration = 0', await sim([C('create_order', [0n, 256n, 1n, 1n, 1n, 5n, 255n, 255n, 0n], BADGE_SWAP)]), { revert: 'Invalid duration' });
  record('swap', 'create_order unapproved maker', await sim([C('create_order', [0n, 256n, 1n, 1n, 1n, 5n, 255n, 255n, 3600n], BADGE_SWAP)]), { revert: 'Swap contract not approved' });
  record('swap', 'create_order approved but 0 balance', await sim([C('set_approval_for_all', [BADGE_SWAP, 1n]), C('create_order', [0n, 256n, 1n, 1n, 1n, 5n, 255n, 255n, 3600n], BADGE_SWAP)]), { revert: 'Insufficient badge balance' });
  record('swap', 'fill_order non-existent order', await sim([C('fill_order', [999999n, 256n, 1n, 1n, 256n], BADGE_SWAP)]), { revert: 'Order not open' });
  record('swap', 'cancel_order non-existent order', await sim([C('cancel_order', [999999n], BADGE_SWAP)]), { revert: 'Order not open' });
  record('swap', 'prune_stale_order non-existent order', await sim([C('prune_stale_order', [999999n], BADGE_SWAP)]), { revert: 'Order not open' });

  // ---- Summary ----------------------------------------------------------------------------
  const failed = results.filter((r) => !r.pass);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} probes behaved as expected · broadcasts: 0 · STRK spent: 0`);
  if (JSON_OUT) {
    fs.writeFileSync(JSON_OUT, JSON.stringify({ block: header.block_number, contract: CONTRACT, showcaseNft: SHOWCASE_NFT, svgRenderer: SVG_RENDERER, badgeSwap: BADGE_SWAP, results }, null, 2));
    console.log(`  results written to ${JSON_OUT}`);
  }
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((e) => {
  console.error(`\nProbe aborted: ${e.message}`);
  process.exitCode = 2;
});
