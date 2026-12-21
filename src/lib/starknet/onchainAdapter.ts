// src/lib/starknet/onchainAdapter.ts

import {
  Account,
  CallData,
  Contract,
  cairo,
  ec,
  type Abi,
  type GetTransactionReceiptResponse,
} from 'starknet';
import type { Badge, BadgeShape, PackType } from '@/store/useShowcaseStore';
import abiJson from './abi.json';
import { STARKNET_CONFIG, getRpcProvider, isContractConfigured } from './config';
import {
  biasToUint8,
  decodeBadgeId,
  encodeBadgeId,
  expandBalancesToBadgeRecord,
  packTypeToUint8,
  unpackClaimedCalendarDays,
  unpackShowcaseSlots,
  type RawShowcaseGrid,
} from './badgeCodec';
import type { EligibilityEntry, ParsedEvmSignature } from './evmSessionWallet';

export interface OnchainHydrationPayload {
  inkBalance: number;
  currentDay: number;
  calendarProgress: number;
  claimedCalendarDays: number[];
  currentStreak: number;
  isDailyFaucetClaimed: boolean;
  claimMultiplierBonus: number;
  holderMultBps: number;
  aligned: boolean;
  unopenedPacks: Record<PackType, number>;
  traits: { shiny?: boolean };
  slots: Record<number, Badge | null>;
  badges: Record<string, Badge>;
}

export interface SessionAccountStatus {
  isDeployed: boolean;
  strkBalanceWei: bigint;
}

function getReadContract(): Contract {
  if (!isContractConfigured()) {
    throw new Error('LootShowcase contract is not deployed yet.');
  }
  return new Contract({
    abi: abiJson as Abi,
    address: STARKNET_CONFIG.contractAddress,
    providerOrAccount: getRpcProvider(),
  });
}

function createAccount(address: string, privateKey: string): Account {
  return new Account({
    provider: getRpcProvider(),
    address,
    signer: privateKey,
    cairoVersion: '1',
  });
}

function getWriteContract(address: string, privateKey: string): Contract {
  if (!isContractConfigured()) {
    throw new Error('LootShowcase contract is not deployed yet.');
  }
  const account = createAccount(address, privateKey);
  return new Contract({
    abi: abiJson as Abi,
    address: STARKNET_CONFIG.contractAddress,
    providerOrAccount: account,
  });
}

function findParsedEvents(
  contract: Contract,
  receipt: GetTransactionReceiptResponse,
  suffix: string
): Array<Record<string, unknown>> {
  const parsed = contract.parseEvents(receipt) as Array<Record<string, Record<string, unknown>>>;
  const matches: Array<Record<string, unknown>> = [];
  for (const evt of parsed) {
    for (const [key, payload] of Object.entries(evt)) {
      if (key === suffix || key.endsWith(`::${suffix}`)) {
        matches.push(payload);
      }
    }
  }
  return matches;
}

export async function fetchSessionAccountStatus(
  starknetAddress: string
): Promise<SessionAccountStatus> {
  const provider = getRpcProvider();
  let isDeployed: boolean;
  try {
    const classHash = await provider.getClassHashAt(starknetAddress);
    isDeployed = Boolean(classHash && BigInt(classHash) !== 0n);
  } catch {
    isDeployed = false;
  }

  let strkBalanceWei: bigint;
  try {
    const res = await provider.callContract({
      contractAddress: STARKNET_CONFIG.STRK_TOKEN_ADDRESS,
      entrypoint: 'balanceOf',
      calldata: [starknetAddress],
    });
    const low = BigInt(res[0] ?? '0');
    const high = BigInt(res[1] ?? '0');
    strkBalanceWei = low + (high << 128n);
  } catch {
    strkBalanceWei = 0n;
  }

  return { isDeployed, strkBalanceWei };
}

export async function deployStarknetSessionAccount(
  sessionPrivateKey: string,
  starknetAddress: string
): Promise<{ txHash: string }> {
  const provider = getRpcProvider();
  const publicKey = ec.starkCurve.getStarkKey(sessionPrivateKey);
  const account = createAccount(starknetAddress, sessionPrivateKey);
  const { transaction_hash } = await account.deployAccount({
    classHash: STARKNET_CONFIG.ozAccountClassHash,
    constructorCalldata: CallData.compile({ publicKey }),
    addressSalt: publicKey,
  });
  await provider.waitForTransaction(transaction_hash);
  return { txHash: transaction_hash };
}

export async function fetchOnchainPlayerData(
  starknetAddress: string
): Promise<OnchainHydrationPayload> {
  const contract = getReadContract();
  const [snapshotRaw, balancesRaw] = await Promise.all([
    contract.call('get_player_snapshot', [starknetAddress]),
    contract.call('get_badge_balances', [starknetAddress]),
  ]);

  const snap = snapshotRaw as unknown as {
    state: {
      ink_balance: bigint | number;
      last_claim_day: bigint | number;
      current_streak: bigint | number;
      holder_mult_bps: bigint | number;
      calendar_boost_pct: bigint | number;
      calendar_claimed_mask: bigint | number;
      shiny: boolean;
      aligned: boolean;
    };
    showcase: RawShowcaseGrid;
    pack_stash: {
      explorer_packs: bigint | number;
      adventurer_packs: bigint | number;
      degen_packs: bigint | number;
    };
    current_season_day: bigint | number;
  };

  const currentDay = Math.max(1, Number(snap.current_season_day ?? 1));
  const lastClaimDay = Number(snap.state.last_claim_day ?? 0);
  const holderMultBps = Number(snap.state.holder_mult_bps ?? 10000);

  const normalizedBalances: Array<{ id: number; count: number }> = [];
  if (Array.isArray(balancesRaw)) {
    for (const item of balancesRaw as Array<unknown>) {
      if (Array.isArray(item)) {
        normalizedBalances.push({ id: Number(item[0]), count: Number(item[1]) });
      } else if (item && typeof item === 'object') {
        const tupleObj = item as Record<string, unknown>;
        normalizedBalances.push({
          id: Number(tupleObj['0'] ?? 0),
          count: Number(tupleObj['1'] ?? 0),
        });
      }
    }
  }

  return {
    inkBalance: Number(snap.state.ink_balance ?? 0),
    currentDay,
    calendarProgress: Math.min(40, currentDay),
    claimedCalendarDays: unpackClaimedCalendarDays(BigInt(snap.state.calendar_claimed_mask ?? 0)),
    currentStreak: Number(snap.state.current_streak ?? 0),
    isDailyFaucetClaimed: lastClaimDay >= currentDay && currentDay > 0,
    claimMultiplierBonus: Number(snap.state.calendar_boost_pct ?? 0) / 100,
    holderMultBps: holderMultBps === 0 ? 10000 : holderMultBps,
    aligned: Boolean(snap.state.aligned),
    unopenedPacks: {
      explorer: Number(snap.pack_stash.explorer_packs ?? 0),
      adventurer: Number(snap.pack_stash.adventurer_packs ?? 0),
      degen: Number(snap.pack_stash.degen_packs ?? 0),
    },
    traits: {
      shiny: Boolean(snap.state.shiny),
    },
    slots: unpackShowcaseSlots(snap.showcase),
    badges: expandBalancesToBadgeRecord(normalizedBalances),
  };
}

export async function executeAlignEvmWallet(params: {
  starknetAddress: string;
  sessionPrivateKey: string;
  evmAddress: string;
  signature: ParsedEvmSignature;
  eligibility: EligibilityEntry;
}): Promise<{ txHash: string }> {
  const provider = getRpcProvider();
  const contract = getWriteContract(params.starknetAddress, params.sessionPrivateKey);
  const { transaction_hash } = await contract.invoke('align_evm_wallet', [
    params.evmAddress,
    cairo.uint256(params.signature.sigR),
    cairo.uint256(params.signature.sigS),
    params.signature.yParity,
    params.eligibility.multBps,
    params.eligibility.starterInk,
    params.eligibility.starterExp,
    params.eligibility.starterAdv,
    params.eligibility.starterDeg,
    params.eligibility.proof,
  ]);
  await provider.waitForTransaction(transaction_hash);
  return { txHash: transaction_hash };
}

export async function executeClaimDailyFaucet(
  starknetAddress: string,
  sessionPrivateKey: string
): Promise<{ txHash: string }> {
  const provider = getRpcProvider();
  const contract = getWriteContract(starknetAddress, sessionPrivateKey);
  const { transaction_hash } = await contract.invoke('claim_daily_faucet', []);
  await provider.waitForTransaction(transaction_hash);
  return { txHash: transaction_hash };
}

export async function executeClaimCalendarDay(
  starknetAddress: string,
  sessionPrivateKey: string,
  day: number
): Promise<{ txHash: string }> {
  const provider = getRpcProvider();
  const contract = getWriteContract(starknetAddress, sessionPrivateKey);
  const { transaction_hash } = await contract.invoke('claim_calendar_day', [day]);
  await provider.waitForTransaction(transaction_hash);
  return { txHash: transaction_hash };
}

export async function executeBuyPacks(
  starknetAddress: string,
  sessionPrivateKey: string,
  packType: PackType,
  count: number
): Promise<{ txHash: string }> {
  const provider = getRpcProvider();
  const contract = getWriteContract(starknetAddress, sessionPrivateKey);
  const { transaction_hash } = await contract.invoke('buy_packs', [
    packTypeToUint8(packType),
    count,
  ]);
  await provider.waitForTransaction(transaction_hash);
  return { txHash: transaction_hash };
}

export async function executeOpenPacksBatch(
  starknetAddress: string,
  sessionPrivateKey: string,
  packType: PackType,
  count: number,
  affiliation?: { shape?: BadgeShape; projectId?: string }
): Promise<{ txHash: string; badges: Badge[] }> {
  const provider = getRpcProvider();
  const contract = getWriteContract(starknetAddress, sessionPrivateKey);
  const { transaction_hash } = await contract.invoke('open_packs_batch', [
    packTypeToUint8(packType),
    count,
    biasToUint8(packType, affiliation),
  ]);
  const receipt = await provider.waitForTransaction(transaction_hash);
  const events = findParsedEvents(contract, receipt, 'PacksOpened');

  const pulledBadges: Badge[] = [];
  for (const evt of events) {
    const rawIds = evt.badge_ids;
    if (Array.isArray(rawIds)) {
      rawIds.forEach((rawId, idx) => {
        const badgeId = Number(rawId);
        const decoded = decodeBadgeId(badgeId);
        pulledBadges.push({
          id: `pull-${transaction_hash.slice(-6)}-${idx}-${badgeId}`,
          tier: decoded.tier,
          projectId: decoded.projectId,
          shape: decoded.shape,
        });
      });
    }
  }

  return { txHash: transaction_hash, badges: pulledBadges };
}

export async function executeForgeBatch(
  starknetAddress: string,
  sessionPrivateKey: string,
  trios: ReadonlyArray<ReadonlyArray<Badge>>
): Promise<{ txHash: string; badges: Badge[] }> {
  const provider = getRpcProvider();
  const contract = getWriteContract(starknetAddress, sessionPrivateKey);

  const encodedTrios = trios.map((trio) => {
    if (trio.length !== 3) {
      throw new Error('Forge trio must contain exactly 3 badges');
    }
    return [
      encodeBadgeId(trio[0].tier, trio[0].projectId, trio[0].shape),
      encodeBadgeId(trio[1].tier, trio[1].projectId, trio[1].shape),
      encodeBadgeId(trio[2].tier, trio[2].projectId, trio[2].shape),
    ] as const;
  });

  const invokeRes =
    encodedTrios.length === 1
      ? await contract.invoke('forge_badges', [
          encodedTrios[0][0],
          encodedTrios[0][1],
          encodedTrios[0][2],
        ])
      : await contract.invoke('forge_batch', [
          encodedTrios.map(([b1, b2, b3]) => ({ 0: b1, 1: b2, 2: b3 })),
        ]);

  const receipt = await provider.waitForTransaction(invokeRes.transaction_hash);
  const events = findParsedEvents(contract, receipt, 'BadgeForged');
  const mintedBadges: Badge[] = events.map((evt, idx) => {
    const outId = Number(evt.output_badge_id ?? 0);
    const decoded = decodeBadgeId(outId);
    return {
      id: `forged-${invokeRes.transaction_hash.slice(-6)}-${idx}-${outId}`,
      tier: decoded.tier,
      projectId: decoded.projectId,
      shape: decoded.shape,
    };
  });

  return { txHash: invokeRes.transaction_hash, badges: mintedBadges };
}

export async function executeInscribeSlot(
  starknetAddress: string,
  sessionPrivateKey: string,
  slotId: number,
  badge: Badge
): Promise<{ txHash: string }> {
  const provider = getRpcProvider();
  const contract = getWriteContract(starknetAddress, sessionPrivateKey);
  const badgeId = encodeBadgeId(badge.tier, badge.projectId, badge.shape);
  const { transaction_hash } = await contract.invoke('inscribe_slot', [slotId, badgeId]);
  await provider.waitForTransaction(transaction_hash);
  return { txHash: transaction_hash };
}

export async function executeTestnetAdvanceDays(
  starknetAddress: string,
  sessionPrivateKey: string,
  days: number
): Promise<{ txHash: string }> {
  const provider = getRpcProvider();
  const contract = getWriteContract(starknetAddress, sessionPrivateKey);
  const { transaction_hash } = await contract.invoke('testnet_advance_days', [days]);
  await provider.waitForTransaction(transaction_hash);
  return { txHash: transaction_hash };
}
