// src/lib/starknet/onchainAdapter.ts

import {
  Account,
  BlockTag,
  CallData,
  Contract,
  OutsideExecutionVersion,
  RpcError,
  TransactionExecutionStatus,
  TransactionFinalityStatus,
  cairo,
  ec,
  type Abi,
  type Call,
  type GetTransactionReceiptResponse,
  type PaymasterDetails,
  type RawArgsArray,
  type RpcProvider,
  type waitForTransactionOptions,
} from 'starknet';
import type { Badge, BadgeShape, PackType } from '@/store/useShowcaseStore';
import abiJson from './abi.json';
import badgeSwapAbiJson from './badgeSwapAbi.json';
import {
  STARKNET_CONFIG,
  getPaymasterRpc,
  getRpcProvider,
  isBadgeSwapConfigured,
  isContractConfigured,
} from './config';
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
import type { StarknetEligibilityEntry } from './starknetWallet';
import type { SwapOrder, WantRule } from './badgeSwap';
import type { PendingForgeCommit, PendingPackCommit, VrfProof } from './vrf';

export interface OnchainHydrationPayload {
  inkBalance: number;
  currentDay: number;
  lastClaimDay: number;
  firstClaimDay: number;
  totalCheckins: number;
  calendarProgress: number;
  claimedCalendarDays: number[];
  currentStreak: number;
  isDailyFaucetClaimed: boolean;
  claimMultiplierBonus: number;
  holderMultBps: number;
  aligned: boolean;
  evmAligned: boolean;
  starknetAligned: boolean;
  showcaseMinted: boolean;
  unopenedPacks: Record<PackType, number>;
  traits: { shiny?: boolean };
  slots: Record<number, Badge | null>;
  badges: Record<string, Badge>;
  pendingPackCommit: PendingPackCommit | null;
  pendingForgeCommit: PendingForgeCommit | null;
}

export interface SessionAccountStatus {
  isDeployed: boolean;
  deployCheckOk: boolean;
  strkBalanceWei: bigint;
}

export interface ExecutionModeOptions {
  usePaymaster?: boolean;
  isSessionDeployed?: boolean;
}

export interface TxExecutionResult {
  txHash: string;
  deployedInTx?: boolean;
  fallbackReason?: string;
}

export type ContractTarget = 'game' | 'swap';

export interface ContractCallSpec {
  target?: ContractTarget;
  method: string;
  args: RawArgsArray;
}

export interface ExecutedBatchResult extends TxExecutionResult {
  receipt: GetTransactionReceiptResponse;
  contract: Contract;
  provider: RpcProvider;
}

export const FAST_WAIT_OPTIONS: waitForTransactionOptions = {
  retryInterval: 350,
  successStates: [
    TransactionFinalityStatus.PRE_CONFIRMED,
    TransactionFinalityStatus.ACCEPTED_ON_L2,
    TransactionFinalityStatus.ACCEPTED_ON_L1,
  ],
  errorStates: [TransactionExecutionStatus.REVERTED],
};

const EVENT_RETRY_ATTEMPTS = 6;
const EVENT_RETRY_DELAY_MS = 350;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForFastReceipt(
  provider: RpcProvider,
  txHash: string
): Promise<GetTransactionReceiptResponse> {
  const receipt = await provider.waitForTransaction(txHash, FAST_WAIT_OPTIONS);
  const statusRec = receipt as { execution_status?: string; revert_reason?: string } | null;
  if (statusRec?.execution_status === 'REVERTED') {
    throw new OnchainExecutionError(
      statusRec.revert_reason || 'Transaction reverted onchain'
    );
  }
  return receipt;
}

export class OnchainExecutionError extends Error {
  readonly deployedInTx?: boolean;

  constructor(message: string, opts?: { deployedInTx?: boolean; cause?: unknown }) {
    super(message, opts?.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = 'OnchainExecutionError';
    this.deployedInTx = opts?.deployedInTx;
  }
}

const CONTRACT_REVERT_RE =
  /transaction execution error|execution reverted|contract error|entrypoint|panic|execute_from_outside|already claimed|already aligned|insufficient ink|season ended|not in merkle|invalid signature|invalid proof/i;

const PAYMASTER_FALLBACK_RE =
  /quota|policy|sponsor|rate.?limit|api.?key|unauthorized|forbidden|unavailable|429|401|403|exceeded|not allowed|failed to fetch|network|too many requests/i;

const ALREADY_DEPLOYED_RE =
  /already deployed|unavailable for deployment|contract.?address.?already.?exists|contract_address_already_exists/i;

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

function getSwapReadContract(): Contract {
  if (!isBadgeSwapConfigured()) {
    throw new Error('BadgeSwap contract is not deployed yet.');
  }
  return new Contract({
    abi: badgeSwapAbiJson as Abi,
    address: STARKNET_CONFIG.badgeSwapAddress,
    providerOrAccount: getRpcProvider(),
  });
}

function getReadContractForTarget(target: ContractTarget = 'game'): Contract {
  return target === 'swap' ? getSwapReadContract() : getReadContract();
}

function createAccount(address: string, privateKey: string, withPaymaster = false): Account {
  const paymaster = withPaymaster ? getPaymasterRpc() : null;
  const account = new Account({
    provider: getRpcProvider(),
    address,
    signer: privateKey,
    cairoVersion: '1',
    ...(paymaster ? { paymaster } : {}),
  });
  if (withPaymaster) {
    // OZ session accounts (STARKNET_CONFIG.ozAccountClassHash) are always SNIP-9 V2;
    // cache the version to skip an extra supports_interface RPC roundtrip per sponsored tx.
    account.getSnip9Version = () => Promise.resolve(OutsideExecutionVersion.V2);
  }
  return account;
}

function getWriteContract(
  address: string,
  privateKey: string,
  target: ContractTarget = 'game'
): Contract {
  if (target === 'swap' && !isBadgeSwapConfigured()) {
    throw new Error('BadgeSwap contract is not deployed yet.');
  }
  if (target === 'game' && !isContractConfigured()) {
    throw new Error('LootShowcase contract is not deployed yet.');
  }
  const account = createAccount(address, privateKey, false);
  return new Contract({
    abi: (target === 'swap' ? badgeSwapAbiJson : abiJson) as Abi,
    address: target === 'swap' ? STARKNET_CONFIG.badgeSwapAddress : STARKNET_CONFIG.contractAddress,
    providerOrAccount: account,
  });
}

export function buildSessionDeploymentData(
  starknetAddress: string,
  sessionPrivateKey: string
): NonNullable<PaymasterDetails['deploymentData']> {
  const publicKey = ec.starkCurve.getStarkKey(sessionPrivateKey);
  return {
    address: starknetAddress,
    class_hash: STARKNET_CONFIG.ozAccountClassHash,
    salt: publicKey,
    calldata: [publicKey],
    version: 1,
  };
}

export function buildPaymasterDetails(params: {
  starknetAddress: string;
  sessionPrivateKey: string;
  isSessionDeployed: boolean;
}): PaymasterDetails {
  return {
    feeMode: { mode: 'sponsored' },
    ...(!params.isSessionDeployed
      ? {
          deploymentData: buildSessionDeploymentData(
            params.starknetAddress,
            params.sessionPrivateKey
          ),
        }
      : {}),
  };
}

interface InspectedError {
  hasBaseError: boolean;
  baseCode?: number;
  baseMessage: string;
  baseDataText: string;
  rawMessage: string;
  primaryText: string;
}

function inspectRpcOrTransportError(err: unknown): InspectedError {
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const baseError =
    err instanceof RpcError
      ? err.baseError
      : typeof err === 'object' && err !== null && 'baseError' in err
        ? (err as { baseError?: unknown }).baseError
        : undefined;

  if (baseError && typeof baseError === 'object') {
    const rec = baseError as { code?: unknown; message?: unknown; data?: unknown };
    const baseCode = typeof rec.code === 'number' ? rec.code : undefined;
    const baseMessage = typeof rec.message === 'string' ? rec.message : '';
    let baseDataText = '';

    if (typeof rec.data === 'string') {
      baseDataText = rec.data;
    } else if (rec.data && typeof rec.data === 'object') {
      const dataRec = rec.data as { execution_error?: unknown; revert_error?: unknown };
      if (typeof dataRec.execution_error === 'string') {
        baseDataText = dataRec.execution_error;
      } else if (typeof dataRec.revert_error === 'string') {
        baseDataText = dataRec.revert_error;
      } else {
        try {
          baseDataText = JSON.stringify(rec.data);
        } catch {
          baseDataText = '';
        }
      }
    }

    const primaryText =
      baseDataText && baseMessage && !baseDataText.includes(baseMessage)
        ? `${baseMessage}: ${baseDataText}`
        : baseDataText || baseMessage || rawMessage;

    return {
      hasBaseError: true,
      baseCode,
      baseMessage,
      baseDataText,
      rawMessage,
      primaryText,
    };
  }

  return {
    hasBaseError: false,
    baseMessage: '',
    baseDataText: '',
    rawMessage,
    primaryText: rawMessage,
  };
}

export function extractPaymasterErrorReason(err: unknown): string {
  const info = inspectRpcOrTransportError(err);
  let text = info.primaryText;
  if (!info.hasBaseError && /^RPC:\s*\S+\s+with params/i.test(text)) {
    const msgMatch = text.match(/\bMessage:\s*(.+)$/is);
    if (msgMatch?.[1]) {
      text = msgMatch[1];
    }
  }
  const normalized = text.replace(/\s+/g, ' ').trim() || 'Transaction execution failed';
  if (normalized.length > 160) {
    return `${normalized.slice(0, 157)}...`;
  }
  return normalized;
}

export function isPaymasterFallbackEligibleError(err: unknown): boolean {
  const info = inspectRpcOrTransportError(err);

  if (info.hasBaseError) {
    if (info.baseCode === 151 || info.baseCode === 40) {
      return false;
    }
    if (CONTRACT_REVERT_RE.test(info.primaryText)) {
      return false;
    }
    return PAYMASTER_FALLBACK_RE.test(info.primaryText);
  }

  if (CONTRACT_REVERT_RE.test(info.rawMessage)) {
    return false;
  }
  return PAYMASTER_FALLBACK_RE.test(info.rawMessage);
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

async function findParsedEventsWithRetry(
  provider: RpcProvider,
  contract: Contract,
  txHash: string,
  initialReceipt: GetTransactionReceiptResponse,
  suffix: string
): Promise<Array<Record<string, unknown>>> {
  let events = findParsedEvents(contract, initialReceipt, suffix);
  if (events.length > 0) return events;

  for (let attempt = 0; attempt < EVENT_RETRY_ATTEMPTS; attempt += 1) {
    await sleep(EVENT_RETRY_DELAY_MS);
    try {
      const freshReceipt = await provider.getTransactionReceipt(txHash);
      events = findParsedEvents(contract, freshReceipt, suffix);
      if (events.length > 0) return events;
    } catch {
      // Keep polling until attempts are exhausted
    }
  }

  return events;
}

export function parseOpenedBadgesFromEvents(
  events: ReadonlyArray<Record<string, unknown>>,
  txHash: string
): Badge[] {
  const pulledBadges: Badge[] = [];
  for (const evt of events) {
    const rawIds = evt.badge_ids;
    if (Array.isArray(rawIds)) {
      rawIds.forEach((rawId, idx) => {
        const badgeId = Number(rawId);
        const decoded = decodeBadgeId(badgeId);
        pulledBadges.push({
          id: `pull-${txHash.slice(-6)}-${idx}-${badgeId}`,
          tier: decoded.tier,
          projectId: decoded.projectId,
          shape: decoded.shape,
        });
      });
    }
  }
  return pulledBadges;
}

export async function parseOpenedBadgesFromReceipt(
  provider: RpcProvider,
  contract: Contract,
  receipt: GetTransactionReceiptResponse,
  txHash: string
): Promise<Badge[]> {
  const events = await findParsedEventsWithRetry(
    provider,
    contract,
    txHash,
    receipt,
    'PacksOpened'
  );
  return parseOpenedBadgesFromEvents(events, txHash);
}

export function parseForgedBadgesFromEvents(
  events: ReadonlyArray<Record<string, unknown>>,
  txHash: string
): Badge[] {
  return events.map((evt, idx) => {
    const outId = Number(evt.output_badge_id ?? 0);
    const decoded = decodeBadgeId(outId);
    return {
      id: `forged-${txHash.slice(-6)}-${idx}-${outId}`,
      tier: decoded.tier,
      projectId: decoded.projectId,
      shape: decoded.shape,
    };
  });
}

export async function parseForgedBadgesFromReceipt(
  provider: RpcProvider,
  contract: Contract,
  receipt: GetTransactionReceiptResponse,
  txHash: string
): Promise<Badge[]> {
  const events = await findParsedEventsWithRetry(
    provider,
    contract,
    txHash,
    receipt,
    'BadgeForged'
  );
  return parseForgedBadgesFromEvents(events, txHash);
}

export async function parsePackCommitFromReceipt(
  provider: RpcProvider,
  contract: Contract,
  receipt: GetTransactionReceiptResponse,
  txHash: string
): Promise<PendingPackCommit | null> {
  const events = await findParsedEventsWithRetry(
    provider,
    contract,
    txHash,
    receipt,
    'PackOpenCommitted'
  );
  const evt = events[0];
  if (!evt) return null;
  const commitId = String(BigInt(String(evt.commit_id ?? 0)));
  if (commitId === '0') return null;
  return {
    commitId,
    commitBlock: Number(evt.commit_block ?? 0),
    packType: Number(evt.pack_type ?? 0),
    count: Number(evt.count ?? 0),
    bias: Number(evt.bias ?? 255),
    baseNonce: Number(evt.base_nonce ?? 0),
  };
}

export async function parseForgeCommitFromReceipt(
  provider: RpcProvider,
  contract: Contract,
  receipt: GetTransactionReceiptResponse,
  txHash: string,
  recipes: ReadonlyArray<readonly [number, number, number]>
): Promise<PendingForgeCommit | null> {
  const events = await findParsedEventsWithRetry(
    provider,
    contract,
    txHash,
    receipt,
    'ForgeCommitted'
  );
  const evt = events[0];
  if (!evt) return null;
  const commitId = String(BigInt(String(evt.commit_id ?? 0)));
  if (commitId === '0') return null;
  return {
    commitId,
    commitBlock: Number(evt.commit_block ?? 0),
    recipeCount: Number(evt.recipe_count ?? recipes.length),
    baseNonce: String(BigInt(String(evt.base_nonce ?? 0))),
    recipes: recipes.map(([b1, b2, b3]) => [b1, b2, b3]),
  };
}

export async function fetchCurrentBlockNumber(): Promise<number> {
  const provider = getRpcProvider();
  return provider.getBlockNumber();
}

function isContractNotFoundError(err: unknown): boolean {
  if (err instanceof RpcError && err.code === 20) return true;
  const info = inspectRpcOrTransportError(err);
  if (info.baseCode === 20) return true;
  return /contract not found|contract_not_found/i.test(info.primaryText);
}

export async function fetchSessionAccountStatus(
  starknetAddress: string
): Promise<SessionAccountStatus> {
  const provider = getRpcProvider();
  let isDeployed: boolean;
  let deployCheckOk: boolean;

  try {
    const classHash = await provider.getClassHashAt(starknetAddress, BlockTag.PRE_CONFIRMED);
    isDeployed = Boolean(classHash && BigInt(classHash) !== 0n);
    deployCheckOk = true;
  } catch (err) {
    if (isContractNotFoundError(err)) {
      isDeployed = false;
      deployCheckOk = true;
    } else {
      try {
        const classHash = await provider.getClassHashAt(starknetAddress, BlockTag.LATEST);
        isDeployed = Boolean(classHash && BigInt(classHash) !== 0n);
        deployCheckOk = true;
      } catch (fallbackErr) {
        if (isContractNotFoundError(fallbackErr)) {
          isDeployed = false;
          deployCheckOk = true;
        } else {
          isDeployed = false;
          deployCheckOk = false;
        }
      }
    }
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

  return { isDeployed, deployCheckOk, strkBalanceWei };
}

async function deploySelfFunded(
  starknetAddress: string,
  sessionPrivateKey: string
): Promise<string> {
  const provider = getRpcProvider();
  const publicKey = ec.starkCurve.getStarkKey(sessionPrivateKey);
  const account = createAccount(starknetAddress, sessionPrivateKey, false);
  const { transaction_hash } = await account.deployAccount({
    classHash: STARKNET_CONFIG.ozAccountClassHash,
    constructorCalldata: CallData.compile({ publicKey }),
    addressSalt: publicKey,
  });
  await waitForFastReceipt(provider, transaction_hash);
  return transaction_hash;
}

async function executeSelfFundedContractCalls(params: {
  starknetAddress: string;
  sessionPrivateKey: string;
  calls: ReadonlyArray<ContractCallSpec>;
}): Promise<ExecutedBatchResult> {
  const provider = getRpcProvider();
  if (params.calls.length === 1) {
    const spec = params.calls[0];
    const target = spec.target ?? 'game';
    const contract = getWriteContract(params.starknetAddress, params.sessionPrivateKey, target);
    const { transaction_hash } = await contract.invoke(spec.method, spec.args);
    const receipt = await waitForFastReceipt(provider, transaction_hash);
    return { txHash: transaction_hash, receipt, contract, provider };
  }

  const readContract = getReadContract();
  const populatedCalls: Call[] = params.calls.map((spec) =>
    getReadContractForTarget(spec.target ?? 'game').populate(spec.method, spec.args)
  );
  const account = createAccount(params.starknetAddress, params.sessionPrivateKey, false);
  const { transaction_hash } = await account.execute(populatedCalls);
  const receipt = await waitForFastReceipt(provider, transaction_hash);
  return { txHash: transaction_hash, receipt, contract: readContract, provider };
}

export async function executeContractCalls(params: {
  starknetAddress: string;
  sessionPrivateKey: string;
  calls: ReadonlyArray<ContractCallSpec>;
  execOpts?: ExecutionModeOptions;
}): Promise<ExecutedBatchResult> {
  if (!isContractConfigured()) {
    throw new Error('LootShowcase contract is not deployed yet.');
  }
  if (params.calls.length === 0) {
    throw new Error('executeContractCalls requires at least one call.');
  }

  const provider = getRpcProvider();
  const paymaster = getPaymasterRpc();
  const shouldUsePaymaster = params.execOpts?.usePaymaster !== false && paymaster !== null;

  if (!shouldUsePaymaster) {
    return executeSelfFundedContractCalls(params);
  }

  const isSessionDeployed = Boolean(params.execOpts?.isSessionDeployed);
  const account = createAccount(params.starknetAddress, params.sessionPrivateKey, true);
  const readContract = getReadContract();
  const populatedCalls: Call[] = params.calls.map((spec) =>
    getReadContractForTarget(spec.target ?? 'game').populate(spec.method, spec.args)
  );

  const runSponsored = async (deployedFlag: boolean): Promise<ExecutedBatchResult> => {
    const details = buildPaymasterDetails({
      starknetAddress: params.starknetAddress,
      sessionPrivateKey: params.sessionPrivateKey,
      isSessionDeployed: deployedFlag,
    });
    const { transaction_hash } = await account.executePaymasterTransaction(populatedCalls, details);
    const receipt = await waitForFastReceipt(provider, transaction_hash);
    return {
      txHash: transaction_hash,
      receipt,
      contract: readContract,
      provider,
      deployedInTx: !deployedFlag,
    };
  };

  try {
    return await runSponsored(isSessionDeployed);
  } catch (err) {
    const info = inspectRpcOrTransportError(err);
    const reason = extractPaymasterErrorReason(err);
    const fallbackEligible = isPaymasterFallbackEligibleError(err);
    const maybeAlreadyDeployed =
      !isSessionDeployed &&
      (ALREADY_DEPLOYED_RE.test(info.primaryText) || ALREADY_DEPLOYED_RE.test(reason));

    if (!fallbackEligible && !maybeAlreadyDeployed) {
      throw new OnchainExecutionError(reason, { cause: err });
    }

    const acct = await fetchSessionAccountStatus(params.starknetAddress);

    if (acct.deployCheckOk && acct.isDeployed && !isSessionDeployed) {
      try {
        const retried = await runSponsored(true);
        return { ...retried, deployedInTx: true };
      } catch (retryErr) {
        const retryReason = extractPaymasterErrorReason(retryErr);
        if (!isPaymasterFallbackEligibleError(retryErr)) {
          throw new OnchainExecutionError(retryReason, {
            deployedInTx: true,
            cause: retryErr,
          });
        }
        if (acct.strkBalanceWei > 0n) {
          try {
            const selfRes = await executeSelfFundedContractCalls(params);
            return {
              ...selfRes,
              deployedInTx: true,
              fallbackReason: retryReason,
            };
          } catch (invokeErr) {
            throw new OnchainExecutionError(extractPaymasterErrorReason(invokeErr), {
              deployedInTx: true,
              cause: invokeErr,
            });
          }
        }
        throw new OnchainExecutionError(
          `AVNU Paymaster rejected sponsorship (${retryReason}). Switch to Self-Funded STRK Mode in Wallet and fund Sepolia STRK to continue.`,
          { deployedInTx: true, cause: retryErr }
        );
      }
    }

    if (!fallbackEligible) {
      throw new OnchainExecutionError(reason, {
        deployedInTx: acct.deployCheckOk ? acct.isDeployed : undefined,
        cause: err,
      });
    }

    if (acct.strkBalanceWei > 0n) {
      let deployedHere = false;
      if (!acct.isDeployed) {
        await deploySelfFunded(params.starknetAddress, params.sessionPrivateKey);
        deployedHere = true;
      }
      try {
        const selfRes = await executeSelfFundedContractCalls(params);
        return {
          ...selfRes,
          deployedInTx: deployedHere,
          fallbackReason: reason,
        };
      } catch (invokeErr) {
        throw new OnchainExecutionError(extractPaymasterErrorReason(invokeErr), {
          deployedInTx: deployedHere || (acct.deployCheckOk && acct.isDeployed) || undefined,
          cause: invokeErr,
        });
      }
    }

    throw new OnchainExecutionError(
      `AVNU Paymaster rejected sponsorship (${reason}). Switch to Self-Funded STRK Mode in Wallet and fund Sepolia STRK to continue.`,
      {
        deployedInTx: acct.deployCheckOk ? acct.isDeployed : undefined,
        cause: err,
      }
    );
  }
}

async function executeContractWrite(params: {
  starknetAddress: string;
  sessionPrivateKey: string;
  method: string;
  args: RawArgsArray;
  execOpts?: ExecutionModeOptions;
}): Promise<ExecutedBatchResult> {
  return executeContractCalls({
    starknetAddress: params.starknetAddress,
    sessionPrivateKey: params.sessionPrivateKey,
    calls: [{ method: params.method, args: params.args }],
    execOpts: params.execOpts,
  });
}

export async function deployStarknetSessionAccount(
  sessionPrivateKey: string,
  starknetAddress: string,
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult> {
  const provider = getRpcProvider();
  const paymaster = getPaymasterRpc();
  const shouldUsePaymaster = execOpts?.usePaymaster !== false && paymaster !== null;

  if (!shouldUsePaymaster) {
    const txHash = await deploySelfFunded(starknetAddress, sessionPrivateKey);
    return { txHash, deployedInTx: true };
  }

  const account = createAccount(starknetAddress, sessionPrivateKey, true);
  const details = buildPaymasterDetails({
    starknetAddress,
    sessionPrivateKey,
    isSessionDeployed: false,
  });

  try {
    const { transaction_hash } = await account.executePaymasterTransaction([], details);
    await waitForFastReceipt(provider, transaction_hash);
    return { txHash: transaction_hash, deployedInTx: true };
  } catch (err) {
    const info = inspectRpcOrTransportError(err);
    const reason = extractPaymasterErrorReason(err);
    const fallbackEligible = isPaymasterFallbackEligibleError(err);
    const maybeAlreadyDeployed =
      ALREADY_DEPLOYED_RE.test(info.primaryText) || ALREADY_DEPLOYED_RE.test(reason);

    if (!fallbackEligible && !maybeAlreadyDeployed) {
      throw new OnchainExecutionError(reason, { cause: err });
    }

    const acct = await fetchSessionAccountStatus(starknetAddress);
    if (acct.deployCheckOk && acct.isDeployed) {
      return { txHash: '', deployedInTx: true };
    }

    if (!fallbackEligible) {
      throw new OnchainExecutionError(reason, { cause: err });
    }

    if (acct.strkBalanceWei > 0n) {
      const txHash = await deploySelfFunded(starknetAddress, sessionPrivateKey);
      return { txHash, deployedInTx: true, fallbackReason: reason };
    }

    throw new OnchainExecutionError(
      `AVNU Paymaster rejected sponsorship (${reason}). Switch to Self-Funded STRK Mode in Wallet and fund Sepolia STRK to continue.`,
      { deployedInTx: acct.deployCheckOk ? acct.isDeployed : undefined, cause: err }
    );
  }
}

export async function fetchOnchainPlayerData(
  starknetAddress: string
): Promise<OnchainHydrationPayload> {
  const contract = getReadContract();
  let snapshotRaw: unknown;
  let balancesRaw: unknown;
  try {
    [snapshotRaw, balancesRaw] = await Promise.all([
      contract.call('get_player_snapshot', [starknetAddress], {
        blockIdentifier: BlockTag.PRE_CONFIRMED,
      }),
      contract.call('get_badge_balances', [starknetAddress], {
        blockIdentifier: BlockTag.PRE_CONFIRMED,
      }),
    ]);
  } catch {
    [snapshotRaw, balancesRaw] = await Promise.all([
      contract.call('get_player_snapshot', [starknetAddress], {
        blockIdentifier: BlockTag.LATEST,
      }),
      contract.call('get_badge_balances', [starknetAddress], {
        blockIdentifier: BlockTag.LATEST,
      }),
    ]);
  }

  const snap = snapshotRaw as unknown as {
    state: {
      ink_balance: bigint | number;
      last_claim_day: bigint | number;
      current_streak: bigint | number;
      holder_mult_bps: bigint | number;
      calendar_boost_pct: bigint | number;
      first_claim_day?: bigint | number;
      total_checkins?: bigint | number;
      calendar_claimed_mask: bigint | number;
      shiny: boolean;
      aligned: boolean;
      showcase_minted?: boolean;
      starknet_aligned?: boolean;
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

  const evmAligned = Boolean(snap.state.aligned);
  const starknetAligned = Boolean(snap.state.starknet_aligned);

  let pendingPackCommit: PendingPackCommit | null = null;
  let pendingForgeCommit: PendingForgeCommit | null = null;
  try {
    const [rawPack, rawForge] = await Promise.all([
      contract.call('get_pending_pack_commit', [starknetAddress], {
        blockIdentifier: BlockTag.PRE_CONFIRMED,
      }),
      contract.call('get_pending_forge_commit', [starknetAddress], {
        blockIdentifier: BlockTag.PRE_CONFIRMED,
      }),
    ]);
    const pObj = rawPack as unknown as {
      commit_id?: bigint | number;
      commit_block?: bigint | number;
      pack_type?: bigint | number;
      count?: bigint | number;
      bias?: bigint | number;
      base_nonce?: bigint | number;
    };
    if (pObj && BigInt(pObj.commit_id ?? 0) > 0n) {
      pendingPackCommit = {
        commitId: String(BigInt(pObj.commit_id ?? 0)),
        commitBlock: Number(pObj.commit_block ?? 0),
        packType: Number(pObj.pack_type ?? 0),
        count: Number(pObj.count ?? 0),
        bias: Number(pObj.bias ?? 255),
        baseNonce: Number(pObj.base_nonce ?? 0),
      };
    }

    const fTuple = rawForge as unknown as
      | [
          {
            commit_id?: bigint | number;
            commit_block?: bigint | number;
            recipe_count?: bigint | number;
            base_nonce?: bigint | number;
          },
          Array<unknown>,
        ]
      | {
          0?: {
            commit_id?: bigint | number;
            commit_block?: bigint | number;
            recipe_count?: bigint | number;
            base_nonce?: bigint | number;
          };
          1?: Array<unknown>;
        };
    const fObj = Array.isArray(fTuple) ? fTuple[0] : fTuple?.[0];
    const fRecipesRaw = Array.isArray(fTuple) ? fTuple[1] : fTuple?.[1];
    if (fObj && BigInt(fObj.commit_id ?? 0) > 0n) {
      const recipes: Array<[number, number, number]> = [];
      if (Array.isArray(fRecipesRaw)) {
        for (const r of fRecipesRaw) {
          if (Array.isArray(r)) {
            recipes.push([Number(r[0]), Number(r[1]), Number(r[2])]);
          } else if (r && typeof r === 'object') {
            const rec = r as Record<string, unknown>;
            recipes.push([
              Number(rec['0'] ?? 0),
              Number(rec['1'] ?? 0),
              Number(rec['2'] ?? 0),
            ]);
          }
        }
      }
      pendingForgeCommit = {
        commitId: String(BigInt(fObj.commit_id ?? 0)),
        commitBlock: Number(fObj.commit_block ?? 0),
        recipeCount: Number(fObj.recipe_count ?? recipes.length),
        baseNonce: String(BigInt(fObj.base_nonce ?? 0)),
        recipes,
      };
    }
  } catch {
    // Contract predates Chunk 2 commit-reveal endpoints; keep null until redeployed.
  }

  const firstClaimDay = Number(snap.state.first_claim_day ?? 0);
  const totalCheckins = Number(snap.state.total_checkins ?? 0);

  return {
    inkBalance: Number(snap.state.ink_balance ?? 0),
    currentDay,
    lastClaimDay,
    firstClaimDay,
    totalCheckins,
    calendarProgress: Math.min(40, totalCheckins),
    claimedCalendarDays: unpackClaimedCalendarDays(BigInt(snap.state.calendar_claimed_mask ?? 0)),
    currentStreak: Number(snap.state.current_streak ?? 0),
    isDailyFaucetClaimed: lastClaimDay >= currentDay && currentDay > 0,
    claimMultiplierBonus: Number(snap.state.calendar_boost_pct ?? 0) / 100,
    holderMultBps: holderMultBps === 0 ? 10000 : holderMultBps,
    aligned: evmAligned || starknetAligned,
    evmAligned,
    starknetAligned,
    showcaseMinted: Boolean(snap.state.showcase_minted),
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
    pendingPackCommit,
    pendingForgeCommit,
  };
}

export async function executeAlignEvmWallet(params: {
  starknetAddress: string;
  sessionPrivateKey: string;
  evmAddress: string;
  signature: ParsedEvmSignature;
  eligibility: EligibilityEntry;
  execOpts?: ExecutionModeOptions;
}): Promise<TxExecutionResult> {
  const { txHash, deployedInTx, fallbackReason } = await executeContractWrite({
    starknetAddress: params.starknetAddress,
    sessionPrivateKey: params.sessionPrivateKey,
    method: 'align_evm_wallet',
    args: [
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
    ],
    execOpts: params.execOpts,
  });
  return { txHash, deployedInTx, fallbackReason };
}

export async function executeAlignStarknetWallet(params: {
  starknetAddress: string;
  sessionPrivateKey: string;
  linkedStarknetWallet: string;
  signature: string[];
  eligibility: StarknetEligibilityEntry;
  execOpts?: ExecutionModeOptions;
}): Promise<TxExecutionResult> {
  const { txHash, deployedInTx, fallbackReason } = await executeContractWrite({
    starknetAddress: params.starknetAddress,
    sessionPrivateKey: params.sessionPrivateKey,
    method: 'align_starknet_wallet',
    args: [
      params.linkedStarknetWallet,
      params.signature,
      params.eligibility.multBps,
      params.eligibility.starterInk,
      params.eligibility.starterExp,
      params.eligibility.starterAdv,
      params.eligibility.starterDeg,
      params.eligibility.proof,
    ],
    execOpts: params.execOpts,
  });
  return { txHash, deployedInTx, fallbackReason };
}

// Pure call-spec builders for single writes and multicall batching
export function buildClaimDailyFaucetCall(): ContractCallSpec {
  return { method: 'claim_daily_faucet', args: [] };
}

export function buildClaimCalendarDayCall(day: number): ContractCallSpec {
  return { method: 'claim_calendar_day', args: [day] };
}

export function buildBuyPacksCall(packType: PackType, count: number): ContractCallSpec {
  return { method: 'buy_packs', args: [packTypeToUint8(packType), count] };
}

export function buildCommitOpenPacksCall(
  packType: PackType,
  count: number,
  affiliation?: { shape?: BadgeShape; projectId?: string }
): ContractCallSpec {
  return {
    method: 'commit_open_packs',
    args: [packTypeToUint8(packType), count, biasToUint8(packType, affiliation)],
  };
}

export function buildRevealOpenPacksCall(player: string, proof: VrfProof): ContractCallSpec {
  return {
    method: 'reveal_open_packs',
    args: [player, proof],
  };
}

export function buildRevealOpenPacksFallbackCall(player: string): ContractCallSpec {
  return {
    method: 'reveal_open_packs_fallback',
    args: [player],
  };
}

export function encodeForgeTrios(
  trios: ReadonlyArray<ReadonlyArray<Badge>>
): Array<[number, number, number]> {
  return trios.map((trio) => {
    if (trio.length !== 3) {
      throw new Error('Forge trio must contain exactly 3 badges');
    }
    return [
      encodeBadgeId(trio[0].tier, trio[0].projectId, trio[0].shape),
      encodeBadgeId(trio[1].tier, trio[1].projectId, trio[1].shape),
      encodeBadgeId(trio[2].tier, trio[2].projectId, trio[2].shape),
    ];
  });
}

export function buildForgeBatchCall(trios: ReadonlyArray<ReadonlyArray<Badge>>): ContractCallSpec {
  const encodedTrios = encodeForgeTrios(trios);

  if (encodedTrios.length === 1) {
    return {
      method: 'forge_badges',
      args: [encodedTrios[0][0], encodedTrios[0][1], encodedTrios[0][2]],
    };
  }

  return {
    method: 'forge_batch',
    args: [encodedTrios.map(([b1, b2, b3]) => ({ 0: b1, 1: b2, 2: b3 }))],
  };
}

export function buildCommitForgeCall(trios: ReadonlyArray<ReadonlyArray<Badge>>): ContractCallSpec {
  const encodedTrios = encodeForgeTrios(trios);
  return {
    method: 'commit_forge',
    args: [encodedTrios.map(([b1, b2, b3]) => ({ 0: b1, 1: b2, 2: b3 }))],
  };
}

export function buildRevealForgeCall(player: string, proof: VrfProof): ContractCallSpec {
  return {
    method: 'reveal_forge',
    args: [player, proof],
  };
}

export function buildRevealForgeFallbackCall(player: string): ContractCallSpec {
  return {
    method: 'reveal_forge_fallback',
    args: [player],
  };
}

export function buildInscribeSlotCall(slotId: number, badge: Badge): ContractCallSpec {
  const badgeId = encodeBadgeId(badge.tier, badge.projectId, badge.shape);
  return { method: 'inscribe_slot', args: [slotId, badgeId] };
}

export function buildSwapShowcaseSlotsCall(slotA: number, slotB: number): ContractCallSpec {
  return { method: 'swap_showcase_slots', args: [slotA, slotB] };
}

export function buildMintShowcaseCall(): ContractCallSpec {
  return { method: 'mint_showcase', args: [] };
}

export function buildTestnetAdvanceDaysCall(days: number): ContractCallSpec {
  return { method: 'testnet_advance_days', args: [days] };
}

// =============================================================================
// BadgeSwap P2P Trade Hub Call Builders & Read Helpers
// =============================================================================

export function buildSetApprovalForAllCall(
  operator: string,
  approved: boolean
): ContractCallSpec {
  return { target: 'game', method: 'set_approval_for_all', args: [operator, approved] };
}

export function buildCreateSwapOrderCall(params: {
  taker: string;
  offerBadgeId: number;
  offerQty: number;
  wantQty: number;
  wantRules: ReadonlyArray<WantRule>;
  durationSecs: number;
}): ContractCallSpec {
  return {
    target: 'swap',
    method: 'create_order',
    args: [
      params.taker,
      params.offerBadgeId,
      params.offerQty,
      params.wantQty,
      params.wantRules.map((r) => ({
        tier: r.tier,
        project: r.project,
        shape: r.shape,
      })),
      params.durationSecs,
    ],
  };
}

export function buildFillSwapOrderCall(params: {
  orderId: number;
  expectedOfferId: number;
  expectedOfferQty: number;
  expectedWantQty: number;
  takerBadgeId: number;
}): ContractCallSpec {
  return {
    target: 'swap',
    method: 'fill_order',
    args: [
      params.orderId,
      params.expectedOfferId,
      params.expectedOfferQty,
      params.expectedWantQty,
      params.takerBadgeId,
    ],
  };
}

export function buildCancelSwapOrderCall(orderId: number): ContractCallSpec {
  return { target: 'swap', method: 'cancel_order', args: [orderId] };
}

export function buildPruneStaleOrderCall(orderId: number): ContractCallSpec {
  return { target: 'swap', method: 'prune_stale_order', args: [orderId] };
}

function toHexAddress(raw: unknown): string {
  if (raw === undefined || raw === null) return '0x0';
  try {
    return `0x${BigInt(raw as bigint | number | string).toString(16)}`;
  } catch {
    return String(raw);
  }
}

function normalizeRawOrderView(raw: unknown): SwapOrder {
  const o = raw as Record<string, unknown>;
  const rawRules = Array.isArray(o.want_rules) ? (o.want_rules as Array<Record<string, unknown>>) : [];
  return {
    orderId: Number(o.order_id ?? 0),
    maker: toHexAddress(o.maker),
    taker: toHexAddress(o.taker),
    offerBadgeId: Number(o.offer_badge_id ?? 0),
    offerQty: Number(o.offer_qty ?? 0),
    wantQty: Number(o.want_qty ?? 0),
    wantRules: rawRules.map((r) => ({
      tier: Number(r.tier ?? 255),
      project: Number(r.project ?? 255),
      shape: Number(r.shape ?? 255),
    })),
    expiry: Number(o.expiry ?? 0),
    status: Number(o.status ?? 0),
    isFillable: Boolean(o.is_fillable),
    source: 'sepolia',
  };
}

export async function fetchIsSwapApproved(ownerAddress: string): Promise<boolean> {
  if (!isContractConfigured() || !isBadgeSwapConfigured()) return false;
  const game = getReadContract();
  const res = await game.call('is_approved_for_all', [
    ownerAddress,
    STARKNET_CONFIG.badgeSwapAddress,
  ], {
    blockIdentifier: BlockTag.PRE_CONFIRMED,
  });
  return Boolean(res);
}

export async function fetchSwapOrderById(orderId: number): Promise<SwapOrder | null> {
  if (!isBadgeSwapConfigured()) return null;
  const swap = getSwapReadContract();
  let raw: unknown;
  try {
    raw = await swap.call('get_order', [orderId], { blockIdentifier: BlockTag.PRE_CONFIRMED });
  } catch {
    raw = await swap.call('get_order', [orderId], { blockIdentifier: BlockTag.LATEST });
  }
  const order = normalizeRawOrderView(raw);
  return order.status === 0 ? null : order;
}

export async function fetchActiveSwapOrders(
  offset = 0,
  limit = 50
): Promise<{ orders: SwapOrder[]; total: number }> {
  if (!isBadgeSwapConfigured()) return { orders: [], total: 0 };
  const swap = getSwapReadContract();
  let raw: unknown;
  try {
    raw = await swap.call('get_active_orders', [offset, limit], {
      blockIdentifier: BlockTag.PRE_CONFIRMED,
    });
  } catch {
    raw = await swap.call('get_active_orders', [offset, limit], {
      blockIdentifier: BlockTag.LATEST,
    });
  }
  const tuple = raw as [unknown[], bigint | number] | { 0?: unknown[]; 1?: bigint | number };
  const list = Array.isArray(tuple) ? tuple[0] : tuple?.[0] ?? [];
  const total = Number(Array.isArray(tuple) ? tuple[1] : tuple?.[1] ?? 0);
  return {
    orders: (Array.isArray(list) ? list : []).map(normalizeRawOrderView),
    total,
  };
}

export async function fetchUserSwapOrders(userAddress: string): Promise<SwapOrder[]> {
  if (!isBadgeSwapConfigured()) return [];
  const swap = getSwapReadContract();
  let raw: unknown;
  try {
    raw = await swap.call('get_user_orders', [userAddress], {
      blockIdentifier: BlockTag.PRE_CONFIRMED,
    });
  } catch {
    raw = await swap.call('get_user_orders', [userAddress], {
      blockIdentifier: BlockTag.LATEST,
    });
  }
  return (Array.isArray(raw) ? raw : []).map(normalizeRawOrderView);
}

export async function fetchIncomingSwapOffers(
  takerAddress: string,
  offset = 0,
  limit = 50
): Promise<{ orders: SwapOrder[]; total: number }> {
  if (!isBadgeSwapConfigured()) return { orders: [], total: 0 };
  const swap = getSwapReadContract();
  let raw: unknown;
  try {
    raw = await swap.call('get_incoming_offers', [takerAddress, offset, limit], {
      blockIdentifier: BlockTag.PRE_CONFIRMED,
    });
  } catch {
    raw = await swap.call('get_incoming_offers', [takerAddress, offset, limit], {
      blockIdentifier: BlockTag.LATEST,
    });
  }
  const tuple = raw as [unknown[], bigint | number] | { 0?: unknown[]; 1?: bigint | number };
  const list = Array.isArray(tuple) ? tuple[0] : tuple?.[0] ?? [];
  const total = Number(Array.isArray(tuple) ? tuple[1] : tuple?.[1] ?? 0);
  return {
    orders: (Array.isArray(list) ? list : []).map(normalizeRawOrderView),
    total,
  };
}

export async function parseOrderCreatedFromReceipt(
  provider: RpcProvider,
  receipt: GetTransactionReceiptResponse,
  txHash: string
): Promise<number | null> {
  if (!isBadgeSwapConfigured()) return null;
  const swap = getSwapReadContract();
  const events = await findParsedEventsWithRetry(
    provider,
    swap,
    txHash,
    receipt,
    'OrderCreated'
  );
  const evt = events[0];
  if (!evt) return null;
  const orderId = Number(evt.order_id ?? 0);
  return orderId > 0 ? orderId : null;
}

export async function executeClaimDailyFaucet(
  starknetAddress: string,
  sessionPrivateKey: string,
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult> {
  const spec = buildClaimDailyFaucetCall();
  const { txHash, deployedInTx, fallbackReason } = await executeContractWrite({
    starknetAddress,
    sessionPrivateKey,
    method: spec.method,
    args: spec.args,
    execOpts,
  });
  return { txHash, deployedInTx, fallbackReason };
}

export async function executeClaimCalendarDay(
  starknetAddress: string,
  sessionPrivateKey: string,
  day: number,
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult> {
  const spec = buildClaimCalendarDayCall(day);
  const { txHash, deployedInTx, fallbackReason } = await executeContractWrite({
    starknetAddress,
    sessionPrivateKey,
    method: spec.method,
    args: spec.args,
    execOpts,
  });
  return { txHash, deployedInTx, fallbackReason };
}

export async function executeClaimCalendarDaysBatch(
  starknetAddress: string,
  sessionPrivateKey: string,
  days: ReadonlyArray<number>,
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult> {
  const calls = days.map((day) => buildClaimCalendarDayCall(day));
  const { txHash, deployedInTx, fallbackReason } = await executeContractCalls({
    starknetAddress,
    sessionPrivateKey,
    calls,
    execOpts,
  });
  return { txHash, deployedInTx, fallbackReason };
}

export async function executeBuyPacks(
  starknetAddress: string,
  sessionPrivateKey: string,
  packType: PackType,
  count: number,
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult> {
  const spec = buildBuyPacksCall(packType, count);
  const { txHash, deployedInTx, fallbackReason } = await executeContractWrite({
    starknetAddress,
    sessionPrivateKey,
    method: spec.method,
    args: spec.args,
    execOpts,
  });
  return { txHash, deployedInTx, fallbackReason };
}

export async function executeCommitOpenPacks(
  starknetAddress: string,
  sessionPrivateKey: string,
  packType: PackType,
  count: number,
  affiliation?: { shape?: BadgeShape; projectId?: string },
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult & { commit: PendingPackCommit | null }> {
  const spec = buildCommitOpenPacksCall(packType, count, affiliation);
  const { txHash, receipt, contract, provider, deployedInTx, fallbackReason } =
    await executeContractWrite({
      starknetAddress,
      sessionPrivateKey,
      method: spec.method,
      args: spec.args,
      execOpts,
    });
  const commit = await parsePackCommitFromReceipt(provider, contract, receipt, txHash);
  return { txHash, commit, deployedInTx, fallbackReason };
}

export async function executeRevealOpenPacks(
  starknetAddress: string,
  sessionPrivateKey: string,
  player: string,
  proof: VrfProof,
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult & { badges: Badge[] }> {
  const spec = buildRevealOpenPacksCall(player, proof);
  const { txHash, receipt, contract, provider, deployedInTx, fallbackReason } =
    await executeContractWrite({
      starknetAddress,
      sessionPrivateKey,
      method: spec.method,
      args: spec.args,
      execOpts,
    });
  const pulledBadges = await parseOpenedBadgesFromReceipt(provider, contract, receipt, txHash);
  return { txHash, badges: pulledBadges, deployedInTx, fallbackReason };
}

export async function executeRevealOpenPacksFallback(
  starknetAddress: string,
  sessionPrivateKey: string,
  player: string,
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult & { badges: Badge[] }> {
  const spec = buildRevealOpenPacksFallbackCall(player);
  const { txHash, receipt, contract, provider, deployedInTx, fallbackReason } =
    await executeContractWrite({
      starknetAddress,
      sessionPrivateKey,
      method: spec.method,
      args: spec.args,
      execOpts,
    });
  const pulledBadges = await parseOpenedBadgesFromReceipt(provider, contract, receipt, txHash);
  return { txHash, badges: pulledBadges, deployedInTx, fallbackReason };
}

export async function executeQuickBuyAndCommit(
  starknetAddress: string,
  sessionPrivateKey: string,
  packType: PackType,
  count: number,
  affiliation?: { shape?: BadgeShape; projectId?: string },
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult & { commit: PendingPackCommit | null }> {
  const calls = [
    buildBuyPacksCall(packType, count),
    buildCommitOpenPacksCall(packType, count, affiliation),
  ];
  const { txHash, receipt, contract, provider, deployedInTx, fallbackReason } =
    await executeContractCalls({
      starknetAddress,
      sessionPrivateKey,
      calls,
      execOpts,
    });
  const commit = await parsePackCommitFromReceipt(provider, contract, receipt, txHash);
  return { txHash, commit, deployedInTx, fallbackReason };
}

export async function executeCommitForge(
  starknetAddress: string,
  sessionPrivateKey: string,
  trios: ReadonlyArray<ReadonlyArray<Badge>>,
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult & { commit: PendingForgeCommit | null }> {
  const encodedTrios = encodeForgeTrios(trios);
  const spec = buildCommitForgeCall(trios);
  const { txHash, receipt, contract, provider, deployedInTx, fallbackReason } =
    await executeContractWrite({
      starknetAddress,
      sessionPrivateKey,
      method: spec.method,
      args: spec.args,
      execOpts,
    });
  const commit = await parseForgeCommitFromReceipt(provider, contract, receipt, txHash, encodedTrios);
  return { txHash, commit, deployedInTx, fallbackReason };
}

export async function executeRevealForge(
  starknetAddress: string,
  sessionPrivateKey: string,
  player: string,
  proof: VrfProof,
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult & { badges: Badge[] }> {
  const spec = buildRevealForgeCall(player, proof);
  const { txHash, receipt, contract, provider, deployedInTx, fallbackReason } =
    await executeContractWrite({
      starknetAddress,
      sessionPrivateKey,
      method: spec.method,
      args: spec.args,
      execOpts,
    });
  const mintedBadges = await parseForgedBadgesFromReceipt(provider, contract, receipt, txHash);
  return { txHash, badges: mintedBadges, deployedInTx, fallbackReason };
}

export async function executeRevealForgeFallback(
  starknetAddress: string,
  sessionPrivateKey: string,
  player: string,
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult & { badges: Badge[] }> {
  const spec = buildRevealForgeFallbackCall(player);
  const { txHash, receipt, contract, provider, deployedInTx, fallbackReason } =
    await executeContractWrite({
      starknetAddress,
      sessionPrivateKey,
      method: spec.method,
      args: spec.args,
      execOpts,
    });
  const mintedBadges = await parseForgedBadgesFromReceipt(provider, contract, receipt, txHash);
  return { txHash, badges: mintedBadges, deployedInTx, fallbackReason };
}

export async function executeForgeBatch(
  starknetAddress: string,
  sessionPrivateKey: string,
  trios: ReadonlyArray<ReadonlyArray<Badge>>,
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult & { badges: Badge[] }> {
  const spec = buildForgeBatchCall(trios);
  const { txHash, receipt, contract, provider, deployedInTx, fallbackReason } =
    await executeContractWrite({
      starknetAddress,
      sessionPrivateKey,
      method: spec.method,
      args: spec.args,
      execOpts,
    });

  const mintedBadges = await parseForgedBadgesFromReceipt(provider, contract, receipt, txHash);
  return { txHash, badges: mintedBadges, deployedInTx, fallbackReason };
}

export async function executeInscribeSlot(
  starknetAddress: string,
  sessionPrivateKey: string,
  slotId: number,
  badge: Badge,
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult> {
  const spec = buildInscribeSlotCall(slotId, badge);
  const { txHash, deployedInTx, fallbackReason } = await executeContractWrite({
    starknetAddress,
    sessionPrivateKey,
    method: spec.method,
    args: spec.args,
    execOpts,
  });
  return { txHash, deployedInTx, fallbackReason };
}

export async function executeTestnetAdvanceDays(
  starknetAddress: string,
  sessionPrivateKey: string,
  days: number,
  execOpts?: ExecutionModeOptions
): Promise<TxExecutionResult> {
  const spec = buildTestnetAdvanceDaysCall(days);
  const { txHash, deployedInTx, fallbackReason } = await executeContractWrite({
    starknetAddress,
    sessionPrivateKey,
    method: spec.method,
    args: spec.args,
    execOpts,
  });
  return { txHash, deployedInTx, fallbackReason };
}
