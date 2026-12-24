// src/lib/starknet/txQueue.ts

import type { Contract, GetTransactionReceiptResponse, RpcProvider } from 'starknet';
import {
  executeContractCalls,
  type ContractCallSpec,
  type ExecutedBatchResult,
  type ExecutionModeOptions,
  type TxExecutionResult,
} from './onchainAdapter';

export interface ReceiptParseContext {
  contract: Contract;
  receipt: GetTransactionReceiptResponse;
  txHash: string;
  provider: RpcProvider;
}

export interface QueuedAction<T = TxExecutionResult> {
  id: string;
  label: string;
  calls: ContractCallSpec[];
  coalesce: boolean;
  parseReceipt?: (ctx: ReceiptParseContext) => Promise<T> | T;
  onSettled?: (result: T, meta: TxExecutionResult) => void;
}

export interface TxQueueExecContext {
  starknetAddress: string;
  sessionPrivateKey: string;
  execOpts: ExecutionModeOptions;
}

export interface TxQueueStateSnapshot {
  pendingCount: number;
  inFlightLabel: string | null;
  activeBatchCount: number;
}

export interface StarknetTxQueueOptions {
  getExecContext: () => TxQueueExecContext | null;
  executor?: (params: {
    starknetAddress: string;
    sessionPrivateKey: string;
    calls: ReadonlyArray<ContractCallSpec>;
    execOpts?: ExecutionModeOptions;
  }) => Promise<ExecutedBatchResult>;
  debounceMs?: number;
  maxCallsPerBatch?: number;
  onStateChange?: (snapshot: TxQueueStateSnapshot) => void;
  onBatchConfirmed?: (meta: TxExecutionResult, labels: string[]) => void;
  onBatchError?: (error: unknown, labels: string[]) => void;
  onDrain?: (generation: number) => void;
}

interface InternalQueueEntry {
  action: QueuedAction<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}

const DEFAULT_DEBOUNCE_MS = 220;
const DEFAULT_MAX_CALLS_PER_BATCH = 20;

export class StarknetTxQueue {
  private readonly getExecContext: StarknetTxQueueOptions['getExecContext'];
  private readonly executor: NonNullable<StarknetTxQueueOptions['executor']>;
  private readonly debounceMs: number;
  private readonly maxCallsPerBatch: number;
  private readonly onStateChange?: StarknetTxQueueOptions['onStateChange'];
  private readonly onBatchConfirmed?: StarknetTxQueueOptions['onBatchConfirmed'];
  private readonly onBatchError?: StarknetTxQueueOptions['onBatchError'];
  private readonly onDrain?: StarknetTxQueueOptions['onDrain'];

  private pending: InternalQueueEntry[] = [];
  private inFlight = false;
  private inFlightCount = 0;
  private inFlightLabel: string | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private resetCount = 0;
  private idleWaiters: Array<() => void> = [];

  constructor(options: StarknetTxQueueOptions) {
    this.getExecContext = options.getExecContext;
    this.executor = options.executor ?? executeContractCalls;
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    this.maxCallsPerBatch = options.maxCallsPerBatch ?? DEFAULT_MAX_CALLS_PER_BATCH;
    this.onStateChange = options.onStateChange;
    this.onBatchConfirmed = options.onBatchConfirmed;
    this.onBatchError = options.onBatchError;
    this.onDrain = options.onDrain;
  }

  getGeneration(): number {
    return this.generation;
  }

  getPendingCount(): number {
    return this.pending.length + this.inFlightCount;
  }

  isIdle(): boolean {
    return !this.inFlight && this.pending.length === 0;
  }

  waitForIdle(): Promise<void> {
    if (this.isIdle()) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.idleWaiters.push(resolve);
    });
  }

  enqueue<T = TxExecutionResult>(action: QueuedAction<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.pending.push({
        action: action as QueuedAction<unknown>,
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.generation += 1;
      this.emitState();

      if (!this.inFlight) {
        if (!action.coalesce) {
          this.clearFlushTimer();
          void this.flushNextBatch();
        } else if (!this.flushTimer) {
          // Do not reset an existing timer so rapid bursts always flush within debounceMs.
          this.flushTimer = setTimeout(() => {
            this.flushTimer = null;
            void this.flushNextBatch();
          }, this.debounceMs);
        }
      }
    });
  }

  reset(): void {
    this.generation += 1;
    this.resetCount += 1;
    this.clearFlushTimer();
    const cancelledError = new Error('Transaction queue reset');
    const dropped = this.pending;
    this.pending = [];
    for (const entry of dropped) {
      entry.reject(cancelledError);
    }
    this.emitState();
    if (!this.inFlight) {
      this.resolveIdleWaiters();
    }
  }

  private clearFlushTimer(): void {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }

  private emitState(): void {
    this.onStateChange?.({
      pendingCount: this.getPendingCount(),
      inFlightLabel: this.inFlightLabel,
      activeBatchCount: this.inFlightCount,
    });
  }

  private resolveIdleWaiters(): void {
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const resolve of waiters) {
      resolve();
    }
  }

  private takeNextBatch(): InternalQueueEntry[] {
    if (this.pending.length === 0) return [];

    const batch: InternalQueueEntry[] = [];
    let callCount = 0;

    const first = this.pending[0];
    if (!first.action.coalesce) {
      this.pending.shift();
      return [first];
    }

    while (this.pending.length > 0) {
      const next = this.pending[0];
      const nextCalls = next.action.calls.length;

      if (batch.length > 0 && callCount + nextCalls > this.maxCallsPerBatch) {
        break;
      }

      this.pending.shift();
      batch.push(next);
      callCount += nextCalls;

      // Fuse at most one trailing non-coalescing barrier (e.g. buy_packs + open_packs_batch)
      // into the same atomic multicall, then stop so subsequent actions wait for the barrier.
      if (!next.action.coalesce) {
        break;
      }
    }

    return batch;
  }

  private async flushNextBatch(): Promise<void> {
    if (this.inFlight || this.pending.length === 0) {
      if (!this.inFlight && this.pending.length === 0) {
        this.resolveIdleWaiters();
      }
      return;
    }

    const batch = this.takeNextBatch();
    if (batch.length === 0) return;

    const batchGen = this.generation;
    const batchResetCount = this.resetCount;
    const combinedCalls = batch.flatMap((entry) => entry.action.calls);
    const labels = batch.map((entry) => entry.action.label);

    this.inFlight = true;
    this.inFlightCount = batch.length;
    this.inFlightLabel =
      batch.length === 1
        ? labels[0]
        : `${labels[labels.length - 1]} (+${batch.length - 1})`;
    this.emitState();

    const execCtx = this.getExecContext();
    if (!execCtx) {
      const err = new Error('Connect your wallet in the Wallet panel first.');
      this.handleBatchFailure(batch, err, labels, batchResetCount);
      return;
    }

    try {
      const result = await this.executor({
        starknetAddress: execCtx.starknetAddress,
        sessionPrivateKey: execCtx.sessionPrivateKey,
        calls: combinedCalls,
        execOpts: execCtx.execOpts,
      });

      const meta: TxExecutionResult = {
        txHash: result.txHash,
        deployedInTx: result.deployedInTx,
        fallbackReason: result.fallbackReason,
      };

      if (this.resetCount !== batchResetCount) {
        this.inFlight = false;
        this.inFlightCount = 0;
        this.inFlightLabel = null;
        this.emitState();
        this.resolveIdleWaiters();
        for (const entry of batch) {
          entry.reject(new Error('Transaction queue reset'));
        }
        return;
      }

      // Surface deployment / confirmed status before awaiting optional event retries.
      this.onBatchConfirmed?.(meta, labels);

      await Promise.all(
        batch.map(async (entry) => {
          try {
            const parsed = entry.action.parseReceipt
              ? await entry.action.parseReceipt({
                  contract: result.contract,
                  receipt: result.receipt,
                  txHash: result.txHash,
                  provider: result.provider,
                })
              : meta;
            if (this.resetCount === batchResetCount) {
              entry.action.onSettled?.(parsed, meta);
            }
            entry.resolve(parsed);
          } catch (parseErr) {
            entry.reject(parseErr);
          }
        })
      );

      this.inFlight = false;
      this.inFlightCount = 0;
      this.inFlightLabel = null;
      this.emitState();

      if (this.resetCount !== batchResetCount) {
        this.resolveIdleWaiters();
        return;
      }

      if (this.pending.length > 0) {
        this.clearFlushTimer();
        void this.flushNextBatch();
      } else {
        if (this.generation === batchGen) {
          this.onDrain?.(this.generation);
        }
        this.resolveIdleWaiters();
      }
    } catch (err) {
      this.handleBatchFailure(batch, err, labels, batchResetCount);
    }
  }

  private handleBatchFailure(
    batch: InternalQueueEntry[],
    err: unknown,
    labels: string[],
    batchResetCount: number
  ): void {
    this.clearFlushTimer();
    const downstream = this.pending;
    this.pending = [];

    for (const entry of batch) {
      entry.reject(err);
    }
    const abortErr = new Error('Cancelled because an earlier Starknet transaction failed.');
    for (const entry of downstream) {
      entry.reject(abortErr);
    }

    this.inFlight = false;
    this.inFlightCount = 0;
    this.inFlightLabel = null;
    this.emitState();
    this.resolveIdleWaiters();

    // Only notify rollback/error UI if the queue wasn't reset during flight.
    if (this.resetCount === batchResetCount) {
      this.onBatchError?.(err, labels);
    }
  }
}
