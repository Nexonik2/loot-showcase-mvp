// src/lib/starknet/evmSessionWallet.ts

import { CallData, ec, hash } from 'starknet';
import eligibilityJson from '@/data/eligibilityMerkle.json';
import { STARKNET_CONFIG } from './config';

export interface EligibilityEntry {
  label: string;
  evmAddress: string;
  multBps: number;
  starterInk: number;
  starterExp: number;
  starterAdv: number;
  starterDeg: number;
  leaf: string;
  proof: string[];
}

export interface QaTestWallet {
  index: number;
  label: string;
  privKeyHex: string;
  evmAddress: string;
  multBps: number;
  starterInk: number;
}

export interface DerivedStarknetSession {
  privateKey: string;
  publicKey: string;
  address: string;
}

export interface ParsedEvmSignature {
  sigR: bigint;
  sigS: bigint;
  yParity: boolean;
}

export const QA_TEST_WALLETS: ReadonlyArray<QaTestWallet> = [
  {
    index: 0,
    label: 'Whale (2.5x)',
    privKeyHex: '0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    evmAddress: '0xfcad0b19bb29d4674531d6f115237e16afce377c',
    multBps: 25000,
    starterInk: 600,
  },
  {
    index: 1,
    label: 'Veteran (2.0x)',
    privKeyHex: '0x0223456789abcdef0223456789abcdef0223456789abcdef0223456789abcdef',
    evmAddress: '0x4378b19baef554f4042972e5b9db042def17c424',
    multBps: 20000,
    starterInk: 400,
  },
  {
    index: 2,
    label: 'Explorer (1.5x)',
    privKeyHex: '0x0323456789abcdef0323456789abcdef0323456789abcdef0323456789abcdef',
    evmAddress: '0xb30a59a7340c178ae5b0674505d43da38a9807bd',
    multBps: 15000,
    starterInk: 250,
  },
  {
    index: 3,
    label: 'Initiate (1.2x)',
    privKeyHex: '0x0423456789abcdef0423456789abcdef0423456789abcdef0423456789abcdef',
    evmAddress: '0xd9e745c5dc302d6429c36efa0cfffa61b7c246d3',
    multBps: 12000,
    starterInk: 150,
  },
];

// ============================================================================
// Pure BigInt Keccak-256 & secp256k1 Signer (matches Ethereum EIP-191 / Cairo)
// ============================================================================
const MASK_64 = 0xffffffffffffffffn;
const KECCAK_RC: ReadonlyArray<bigint> = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const KECCAK_RHO: ReadonlyArray<ReadonlyArray<bigint>> = [
  [0n, 36n, 3n, 41n, 18n],
  [1n, 44n, 10n, 45n, 2n],
  [62n, 6n, 43n, 15n, 61n],
  [28n, 55n, 25n, 21n, 56n],
  [27n, 20n, 39n, 8n, 14n],
];

function rotl64(x: bigint, n: bigint): bigint {
  if (n === 0n) return x & MASK_64;
  return ((x << n) | ((x & MASK_64) >> (64n - n))) & MASK_64;
}

export function keccak256Bytes(data: Uint8Array): Uint8Array {
  const rate = 136;
  const rem = data.length % rate;
  const padLen = rem === 0 ? rate : rate - rem;
  const padded = new Uint8Array(data.length + padLen);
  padded.set(data);
  padded[data.length] = 0x01;
  padded[padded.length - 1] ^= 0x80;

  const S: bigint[][] = Array.from({ length: 5 }, () => Array(5).fill(0n) as bigint[]);
  const C = new Array<bigint>(5).fill(0n);
  const D = new Array<bigint>(5).fill(0n);
  const B: bigint[][] = Array.from({ length: 5 }, () => Array(5).fill(0n) as bigint[]);

  for (let offset = 0; offset < padded.length; offset += rate) {
    for (let j = 0; j < rate / 8; j += 1) {
      let lane = 0n;
      const base = offset + j * 8;
      for (let b = 0; b < 8; b += 1) {
        lane |= BigInt(padded[base + b]) << BigInt(b * 8);
      }
      S[j % 5][Math.floor(j / 5)] ^= lane;
    }

    for (const rc of KECCAK_RC) {
      for (let x = 0; x < 5; x += 1) {
        C[x] = S[x][0] ^ S[x][1] ^ S[x][2] ^ S[x][3] ^ S[x][4];
      }
      for (let x = 0; x < 5; x += 1) {
        D[x] = C[(x + 4) % 5] ^ rotl64(C[(x + 1) % 5], 1n);
      }
      for (let x = 0; x < 5; x += 1) {
        for (let y = 0; y < 5; y += 1) {
          S[x][y] ^= D[x];
        }
      }
      for (let x = 0; x < 5; x += 1) {
        for (let y = 0; y < 5; y += 1) {
          B[y][(2 * x + 3 * y) % 5] = rotl64(S[x][y], KECCAK_RHO[x][y]);
        }
      }
      for (let x = 0; x < 5; x += 1) {
        for (let y = 0; y < 5; y += 1) {
          S[x][y] = B[x][y] ^ ((~B[(x + 1) % 5][y] & MASK_64) & B[(x + 2) % 5][y]);
        }
      }
      S[0][0] ^= rc;
    }
  }

  const out = new Uint8Array(32);
  for (let j = 0; j < 4; j += 1) {
    const lane = S[j % 5][Math.floor(j / 5)];
    for (let b = 0; b < 8; b += 1) {
      out[j * 8 + b] = Number((lane >> BigInt(b * 8)) & 0xffn);
    }
  }
  return out;
}

const SECP256K1_P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const SECP256K1_GX = 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n;
const SECP256K1_GY = 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n;

type EcPoint = readonly [bigint, bigint] | null;

function mod(a: bigint, m: bigint): bigint {
  const r = a % m;
  return r >= 0n ? r : r + m;
}

function modPow(base: bigint, exp: bigint, m: bigint): bigint {
  let result = 1n;
  let b = mod(base, m);
  let e = exp;
  while (e > 0n) {
    if ((e & 1n) === 1n) result = (result * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return result;
}

function modInv(a: bigint, m: bigint): bigint {
  return modPow(a, m - 2n, m);
}

function ecAdd(p1: EcPoint, p2: EcPoint): EcPoint {
  if (p1 === null) return p2;
  if (p2 === null) return p1;
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  if (x1 === x2 && y1 !== y2) return null;
  const lambda =
    p1 === p2 || (x1 === x2 && y1 === y2)
      ? mod(3n * x1 * x1 * modInv(mod(2n * y1, SECP256K1_P), SECP256K1_P), SECP256K1_P)
      : mod((y2 - y1) * modInv(mod(x2 - x1, SECP256K1_P), SECP256K1_P), SECP256K1_P);
  const x3 = mod(lambda * lambda - x1 - x2, SECP256K1_P);
  const y3 = mod(lambda * (x1 - x3) - y1, SECP256K1_P);
  return [x3, y3] as const;
}

function ecMul(scalar: bigint, point: EcPoint): EcPoint {
  let r: EcPoint = null;
  let a: EcPoint = point;
  let k = mod(scalar, SECP256K1_N);
  while (k > 0n) {
    if ((k & 1n) === 1n) r = ecAdd(r, a);
    a = ecAdd(a, a);
    k >>= 1n;
  }
  return r;
}

function bytesToBigInt(bytes: Uint8Array): bigint {
  let out = 0n;
  for (const b of bytes) {
    out = (out << 8n) | BigInt(b);
  }
  return out;
}

function bigIntToBytes32(val: bigint): Uint8Array {
  const hex = mod(val, 1n << 256n).toString(16).padStart(64, '0');
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function signEip191Locally(privKeyHex: string, message: string): ParsedEvmSignature {
  const encoder = new TextEncoder();
  const innerBytes = encoder.encode(message);
  const prefixBytes = encoder.encode(`\x19Ethereum Signed Message:\n${innerBytes.length}`);
  const payload = new Uint8Array(prefixBytes.length + innerBytes.length);
  payload.set(prefixBytes, 0);
  payload.set(innerBytes, prefixBytes.length);

  const z = bytesToBigInt(keccak256Bytes(payload));
  const priv = BigInt(privKeyHex);

  // Deterministic nonce derived cleanly from keccak256(priv || msgHash)
  const seed = new Uint8Array(64);
  seed.set(bigIntToBytes32(priv), 0);
  seed.set(bigIntToBytes32(z), 32);
  let k = mod(bytesToBigInt(keccak256Bytes(seed)), SECP256K1_N - 1n) + 1n;

  for (let attempt = 0; attempt < 16; attempt += 1) {
    const R = ecMul(k, [SECP256K1_GX, SECP256K1_GY]);
    if (R) {
      const r = R[0] % SECP256K1_N;
      let s = mod(modInv(k, SECP256K1_N) * (z + r * priv), SECP256K1_N);
      let yParity = (R[1] & 1n) === 1n;
      if (r !== 0n && s !== 0n) {
        if (s > SECP256K1_N / 2n) {
          s = SECP256K1_N - s;
          yParity = !yParity;
        }
        return { sigR: r, sigS: s, yParity };
      }
    }
    k = mod(k + 1n, SECP256K1_N - 1n) + 1n;
  }

  throw new Error('Failed to sign EIP-191 alignment payload locally');
}

// ============================================================================
// EVM Wallet Connection, Deterministic Starknet Session Key & Alignment Sign
// ============================================================================
interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

function getInjectedEthereum(): Eip1193Provider | null {
  if (typeof window === 'undefined') return null;
  const eth = (window as unknown as { ethereum?: Eip1193Provider }).ethereum;
  return eth ?? null;
}

export function hasInjectedEvmWallet(): boolean {
  return getInjectedEthereum() !== null;
}

export function deriveStarknetSessionFromSeed(seedHexOrText: string): DerivedStarknetSession {
  const bytes = new TextEncoder().encode(seedHexOrText);
  const digestHex = '0x' + Array.from(keccak256Bytes(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
  const privateKey = ec.starkCurve.grindKey(digestHex);
  const publicKey = ec.starkCurve.getStarkKey(privateKey);
  const address = hash.calculateContractAddressFromHash(
    publicKey,
    STARKNET_CONFIG.ozAccountClassHash,
    CallData.compile({ publicKey }),
    publicKey
  );
  return {
    privateKey,
    publicKey,
    address,
  };
}

export async function connectInjectedEvmWallet(): Promise<{
  evmAddress: string;
  session: DerivedStarknetSession;
}> {
  const eth = getInjectedEthereum();
  if (!eth) {
    throw new Error('No injected EVM wallet found (install MetaMask or Rabby, or use a QA Test Wallet).');
  }

  const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as string[];
  const evmAddress = accounts?.[0]?.toLowerCase();
  if (!evmAddress) {
    throw new Error('No EVM account selected.');
  }

  const sessionPrompt = [
    'Loot Showcase Starknet Session Key v1',
    `Chain: ${STARKNET_CONFIG.network}`,
    `Wallet: ${evmAddress}`,
  ].join('\n');
  const hexMessage =
    '0x' +
    Array.from(new TextEncoder().encode(sessionPrompt), (b) => b.toString(16).padStart(2, '0')).join('');

  const sigHex = (await eth.request({
    method: 'personal_sign',
    params: [hexMessage, evmAddress],
  })) as string;

  if (!sigHex) {
    throw new Error('Signature rejected by EVM wallet.');
  }

  const session = deriveStarknetSessionFromSeed(sigHex);
  return { evmAddress, session };
}

export function connectQaTestWallet(qaIndex: number): {
  qaWallet: QaTestWallet;
  evmAddress: string;
  session: DerivedStarknetSession;
} {
  const qaWallet = QA_TEST_WALLETS[qaIndex] ?? QA_TEST_WALLETS[0];
  const session = deriveStarknetSessionFromSeed(
    `Loot Showcase QA Session v1:${STARKNET_CONFIG.network}:${qaWallet.privKeyHex}`
  );
  return {
    qaWallet,
    evmAddress: qaWallet.evmAddress.toLowerCase(),
    session,
  };
}

export function buildAlignmentMessage(starknetAddress: string): string {
  const normalized = '0x' + starknetAddress.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  return `Loot Showcase Alignment:${normalized}`;
}

export async function signAlignmentMessage(
  evmAddress: string,
  starknetAddress: string,
  qaPrivateKeyHex?: string | null
): Promise<ParsedEvmSignature> {
  const message = buildAlignmentMessage(starknetAddress);

  if (qaPrivateKeyHex) {
    return signEip191Locally(qaPrivateKeyHex, message);
  }

  const eth = getInjectedEthereum();
  if (!eth) {
    throw new Error('EVM wallet provider disconnected.');
  }

  const hexMessage =
    '0x' +
    Array.from(new TextEncoder().encode(message), (b) => b.toString(16).padStart(2, '0')).join('');

  const rawSig = (await eth.request({
    method: 'personal_sign',
    params: [hexMessage, evmAddress],
  })) as string;

  const clean = rawSig.replace(/^0x/, '');
  if (clean.length < 130) {
    throw new Error('Unexpected EVM signature length.');
  }

  const sigR = BigInt('0x' + clean.slice(0, 64));
  let sigS = BigInt('0x' + clean.slice(64, 128));
  const vByte = parseInt(clean.slice(128, 130), 16);
  let yParity = (vByte >= 27 ? vByte - 27 : vByte) % 2 === 1;

  if (sigS > SECP256K1_N / 2n) {
    sigS = SECP256K1_N - sigS;
    yParity = !yParity;
  }

  return { sigR, sigS, yParity };
}

export function getEligibilityEntry(evmAddress: string | null | undefined): EligibilityEntry | null {
  if (!evmAddress) return null;
  const entries = (eligibilityJson as { entries?: Record<string, EligibilityEntry> }).entries ?? {};
  return entries[evmAddress.toLowerCase()] ?? null;
}

export function formatStrkBalance(rawWei: bigint): string {
  const whole = rawWei / 10n ** 18n;
  const frac = ((rawWei % 10n ** 18n) / 10n ** 14n).toString().padStart(4, '0');
  return `${whole.toString()}.${frac}`;
}

export function truncateAddress(addr: string | null | undefined): string {
  if (!addr) return '';
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}
