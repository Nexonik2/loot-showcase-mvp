// src/lib/starknet/starknetWallet.ts

import { CallData, ec, hash, typedData, type TypedData } from 'starknet';
import starknetEligibilityJson from '@/data/starknetEligibilityMerkle.json';
import { STARKNET_CONFIG } from './config';
import type { AlignmentTier, EligibilityManifest } from './evmSessionWallet';

const TIER_NAMES: ReadonlyArray<AlignmentTier> = ['Initiate', 'Explorer', 'Veteran', 'Whale'];

export interface StarknetEligibilityEntry {
  label: string;
  tier: AlignmentTier;
  starknetAddress: string;
  multBps: number;
  starterInk: number;
  starterExp: number;
  starterAdv: number;
  starterDeg: number;
  score: number;
  percentileBps: number;
  proof: string[];
}

export interface StarknetQaWallet {
  index: number;
  label: string;
  privateKey: string;
  publicKey: string;
  starknetAddress: string;
  multBps: number;
  starterInk: number;
}

type CompactEligibilityTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  string[],
  string?,
];

export function normalizeStarknetAddress(addr: string): string {
  return '0x' + BigInt(addr.trim()).toString(16).padStart(64, '0');
}

export function previewCombinedMultBps(currentBps: number, incomingBps: number): number {
  const base = Math.max(10000, currentBps || 10000);
  const bonus = Math.max(0, incomingBps - 10000);
  return Math.min(25000, base + bonus);
}

export function formatMultiplierBps(bps: number): string {
  return `${(bps / 10000).toFixed(2).replace(/\.00$/, '.0')}x`;
}

// Matches `scripts/starknet-eligibility-input.json` and `scripts/deploy-qa-starknet-wallets.mjs`
const QA_STARKNET_SPECS = [
  {
    index: 0,
    label: 'SN Whale (2.5x)',
    seed: '0x0523456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    multBps: 25000,
    starterInk: 600,
  },
  {
    index: 1,
    label: 'SN Veteran (2.0x)',
    seed: '0x0623456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    multBps: 20000,
    starterInk: 400,
  },
  {
    index: 2,
    label: 'SN Explorer (1.5x)',
    seed: '0x0723456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    multBps: 15000,
    starterInk: 250,
  },
  {
    index: 3,
    label: 'SN Initiate (1.2x)',
    seed: '0x0823456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    multBps: 12000,
    starterInk: 150,
  },
] as const;

export const STARKNET_QA_WALLETS: ReadonlyArray<StarknetQaWallet> = QA_STARKNET_SPECS.map((spec) => {
  const rawPriv = ec.starkCurve.grindKey(spec.seed);
  const privateKey = rawPriv.startsWith('0x') ? rawPriv : `0x${rawPriv}`;
  const publicKey = ec.starkCurve.getStarkKey(privateKey);
  const rawAddr = hash.calculateContractAddressFromHash(
    publicKey,
    STARKNET_CONFIG.ozAccountClassHash,
    CallData.compile({ publicKey }),
    0
  );
  return {
    index: spec.index,
    label: spec.label,
    privateKey,
    publicKey,
    starknetAddress: normalizeStarknetAddress(rawAddr),
    multBps: spec.multBps,
    starterInk: spec.starterInk,
  };
});

// ============================================================================
// Injected Starknet Wallet Detection (Argent X / Braavos / Standard)
// ============================================================================
interface InjectedStarknetWallet {
  name?: string;
  id?: string;
  selectedAddress?: string;
  request?: (args: { type: string; params?: unknown }) => Promise<unknown>;
  enable?: () => Promise<string[]>;
  account?: {
    address?: string;
    signMessage?: (data: TypedData) => Promise<string[] | { r: bigint | string; s: bigint | string }>;
  };
}

let activeInjectedStarknet: InjectedStarknetWallet | null = null;

function detectInjectedStarknetWallets(): Array<{ name: string; wallet: InjectedStarknetWallet }> {
  if (typeof window === 'undefined') return [];
  const win = window as unknown as Record<string, InjectedStarknetWallet | undefined>;
  const found: Array<{ name: string; wallet: InjectedStarknetWallet }> = [];

  if (win.starknet_argentX) found.push({ name: 'Argent X', wallet: win.starknet_argentX });
  if (win.starknet_braavos) found.push({ name: 'Braavos', wallet: win.starknet_braavos });
  if (win.starknet && !found.some((f) => f.wallet === win.starknet)) {
    found.push({ name: win.starknet.name || 'Starknet Wallet', wallet: win.starknet });
  }
  return found;
}

export function hasInjectedStarknetWallet(): boolean {
  return detectInjectedStarknetWallets().length > 0;
}

export async function connectInjectedStarknetWallet(): Promise<{
  starknetAddress: string;
  walletName: string;
}> {
  const candidates = detectInjectedStarknetWallets();
  if (candidates.length === 0) {
    throw new Error('No Starknet wallet extension found (install Argent X or Braavos, or use an SN QA Wallet).');
  }

  const picked = candidates[0];
  let address: string | undefined;

  if (picked.wallet.request) {
    try {
      const accounts = (await picked.wallet.request({ type: 'wallet_requestAccounts' })) as string[];
      address = accounts?.[0];
    } catch {
      // Fallback to legacy enable()
    }
  }
  if (!address && picked.wallet.enable) {
    const accounts = await picked.wallet.enable();
    address = accounts?.[0] || picked.wallet.selectedAddress || picked.wallet.account?.address;
  }
  if (!address) {
    throw new Error('No Starknet account returned by wallet extension.');
  }

  activeInjectedStarknet = picked.wallet;
  return {
    starknetAddress: normalizeStarknetAddress(address),
    walletName: picked.name,
  };
}

export function disconnectInjectedStarknetWallet(): void {
  activeInjectedStarknet = null;
}

// ============================================================================
// SNIP-12 Revision 1 Typed Data (bit-for-bit parity with alignment.cairo)
// ============================================================================
export function buildStarknetAlignmentTypedData(
  playerAddress: string,
  contractAddress: string = STARKNET_CONFIG.contractAddress,
  chainId: string = STARKNET_CONFIG.network
): TypedData {
  return {
    types: {
      StarknetDomain: [
        { name: 'name', type: 'shortstring' },
        { name: 'version', type: 'shortstring' },
        { name: 'chainId', type: 'shortstring' },
        { name: 'revision', type: 'shortstring' },
      ],
      StarknetAlignment: [
        { name: 'player', type: 'ContractAddress' },
        { name: 'contract', type: 'ContractAddress' },
      ],
    },
    primaryType: 'StarknetAlignment',
    domain: {
      name: 'Loot Showcase',
      version: 'v1',
      chainId,
      revision: '1',
    },
    message: {
      player: normalizeStarknetAddress(playerAddress),
      contract: normalizeStarknetAddress(contractAddress),
    },
  };
}

function normalizeSignatureArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => '0x' + BigInt(String(v)).toString(16));
  }
  if (raw && typeof raw === 'object' && 'r' in raw && 's' in raw) {
    const obj = raw as { r: bigint | string; s: bigint | string };
    return ['0x' + BigInt(obj.r).toString(16), '0x' + BigInt(obj.s).toString(16)];
  }
  throw new Error('Unexpected Starknet wallet signature response format.');
}

export async function signStarknetAlignmentMessage(params: {
  linkedStarknetWallet: string;
  playerAddress: string;
  qaPrivateKey?: string | null;
}): Promise<string[]> {
  const normLinked = normalizeStarknetAddress(params.linkedStarknetWallet);
  const normPlayer = normalizeStarknetAddress(params.playerAddress);

  // Direct self-alignment requires no signature onchain
  if (normLinked === normPlayer) {
    return [];
  }

  const td = buildStarknetAlignmentTypedData(normPlayer);

  if (params.qaPrivateKey) {
    const msgHash = typedData.getMessageHash(td, normLinked);
    const sig = ec.starkCurve.sign(msgHash, params.qaPrivateKey);
    return ['0x' + sig.r.toString(16), '0x' + sig.s.toString(16)];
  }

  const wallet = activeInjectedStarknet ?? detectInjectedStarknetWallets()[0]?.wallet;
  if (!wallet) {
    throw new Error('Starknet wallet extension disconnected.');
  }

  if (wallet.request) {
    try {
      const res = await wallet.request({ type: 'wallet_signTypedData', params: td });
      return normalizeSignatureArray(res);
    } catch {
      // Fallback to account.signMessage below
    }
  }
  if (wallet.account?.signMessage) {
    const res = await wallet.account.signMessage(td);
    return normalizeSignatureArray(res);
  }
  throw new Error('Connected Starknet wallet does not support typed-data signing.');
}

// ============================================================================
// Sharded Starknet Proof Lookup (`suffix2` buckets for uniform distribution)
// ============================================================================
const snShardCache = new Map<string, Promise<Record<string, CompactEligibilityTuple>>>();

function loadStarknetShard(suffix: string): Promise<Record<string, CompactEligibilityTuple>> {
  const existing = snShardCache.get(suffix);
  if (existing) return existing;

  const baseUrl =
    typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
      ? String(import.meta.env.BASE_URL)
      : '/';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const url = `${normalizedBase}starknet-eligibility-proofs/${suffix}.json`;

  const promise = fetch(url)
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`Failed to load Starknet eligibility shard ${suffix}.json (HTTP ${res.status})`);
      }
      return (await res.json()) as Record<string, CompactEligibilityTuple>;
    })
    .catch((err) => {
      snShardCache.delete(suffix);
      throw err;
    });

  snShardCache.set(suffix, promise);
  return promise;
}

export async function fetchStarknetEligibilityEntry(
  starknetAddress: string | null | undefined
): Promise<StarknetEligibilityEntry | null> {
  if (!starknetAddress) return null;
  let norm: string;
  try {
    norm = normalizeStarknetAddress(starknetAddress);
  } catch {
    return null;
  }

  const suffix = norm.slice(-2);
  const shard = await loadStarknetShard(suffix);
  const tuple = shard[norm];
  if (!tuple) return null;

  const [
    multBps,
    starterInk,
    starterExp,
    starterAdv,
    starterDeg,
    tierCode,
    score,
    percentileBps,
    proof,
    customLabel,
  ] = tuple;
  const tier = TIER_NAMES[tierCode] ?? 'Initiate';

  return {
    label: customLabel || tier,
    tier,
    starknetAddress: norm,
    multBps,
    starterInk,
    starterExp,
    starterAdv,
    starterDeg,
    score,
    percentileBps,
    proof,
  };
}

export function getStarknetEligibilityManifest(): EligibilityManifest {
  const raw = starknetEligibilityJson as Partial<EligibilityManifest>;
  return {
    version: raw.version,
    root: raw.root ?? '0x0',
    generatedAt: raw.generatedAt ?? '',
    totalWallets: raw.totalWallets ?? 0,
    treeDepth: raw.treeDepth,
    shardPrefixLength: raw.shardPrefixLength,
    tierCounts: raw.tierCounts ?? {
      Whale: 0,
      Veteran: 0,
      Explorer: 0,
      Initiate: 0,
    },
  };
}
