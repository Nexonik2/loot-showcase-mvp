// src/components/starknet/StarknetTxToast.tsx

import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { isSponsoredPaymasterActive, useChainStore } from '@/store/useChainStore';
import { STARKNET_CONFIG } from '@/lib/starknet/config';
import { truncateAddress } from '@/lib/starknet/evmSessionWallet';
import { CONTROL_THEMES, SURFACE_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

const CONFIRMED_AUTO_DISMISS_MS = 3500;

export default function StarknetTxToast() {
  const mode = useChainStore((s) => s.mode);
  const txStatus = useChainStore((s) => s.txStatus);
  const txMessage = useChainStore((s) => s.txMessage);
  const pendingTxCount = useChainStore((s) => s.pendingTxCount);
  const isPackStageActive = useChainStore((s) => s.isPackStageActive);
  const vrfStage = useChainStore((s) => s.vrfStage);
  const pendingPackCommit = useChainStore((s) => s.pendingPackCommit);
  const pendingForgeCommit = useChainStore((s) => s.pendingForgeCommit);
  const recoverPendingCommit = useChainStore((s) => s.recoverPendingCommit);
  const lastTxHash = useChainStore((s) => s.lastTxHash);
  const lastError = useChainStore((s) => s.lastError);
  const paymasterEnabled = useChainStore((s) => s.paymasterEnabled);
  const strkBalanceWei = useChainStore((s) => s.strkBalanceWei);
  const isWalletModalOpen = useChainStore((s) => s.isWalletModalOpen);
  const clearTxStatus = useChainStore((s) => s.clearTxStatus);
  const setWalletModalOpen = useChainStore((s) => s.setWalletModalOpen);

  useEffect(() => {
    if (mode !== 'sepolia' || txStatus !== 'confirmed' || isWalletModalOpen) {
      return;
    }

    const timer = setTimeout(() => {
      clearTxStatus();
    }, CONFIRMED_AUTO_DISMISS_MS);

    return () => clearTimeout(timer);
  }, [mode, txStatus, lastTxHash, txMessage, isWalletModalOpen, clearTxStatus]);

  const pendingCommitKind =
    vrfStage === 'idle'
      ? pendingPackCommit
        ? 'pack'
        : pendingForgeCommit
          ? 'forge'
          : null
      : null;

  if (mode !== 'sepolia' || isWalletModalOpen) {
    return null;
  }

  if (txStatus === 'idle' && !pendingCommitKind) {
    return null;
  }

  // Let fullscreen PackOpeningStage own the visuals unless a Starknet error occurs.
  if (isPackStageActive && txStatus !== 'error') {
    return null;
  }

  const sponsoredActive = isSponsoredPaymasterActive(paymasterEnabled);
  const strkWei = BigInt(strkBalanceWei || '0');
  const isLowGas = !sponsoredActive && strkWei < STARKNET_CONFIG.LOW_GAS_THRESHOLD_WEI;
  const isPending = txStatus === 'signing' || txStatus === 'submitting';

  const borderAccentClass =
    txStatus === 'confirmed'
      ? 'border-emerald-500/65 shadow-[0_10px_30px_rgba(16,185,129,0.22)]'
      : txStatus === 'error'
        ? 'border-red-500/70 shadow-[0_10px_30px_rgba(239,68,68,0.22)]'
        : 'border-bronze-bright/35 shadow-[0_10px_30px_rgba(0,0,0,0.75)]';

  const pendingTitle =
    pendingTxCount > 1
      ? `Syncing ${pendingTxCount} actions on Starknet...`
      : txMessage ??
        (txStatus === 'signing'
          ? 'Awaiting wallet signature...'
          : 'Submitting to Starknet Sepolia...');

  return (
    <div
      role="status"
      aria-live={txStatus === 'error' ? 'assertive' : 'polite'}
      className="fixed bottom-[8.25rem] right-3.5 lg:bottom-20 lg:right-6 z-[59] w-[calc(100vw-1.75rem)] max-w-sm pointer-events-auto"
    >
      <AnimatePresence mode="wait">
        <motion.div
          key={`${txStatus}-${lastTxHash ?? ''}-${lastError ?? ''}`}
          initial={{ opacity: 0, y: 12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.97 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className={`relative overflow-hidden p-3.5 flex flex-col gap-2 backdrop-blur-md ${SURFACE_THEMES.hudBar} ${borderAccentClass}`}
        >
          {/* Confirmed 6s Countdown Bar */}
          {txStatus === 'confirmed' && (
            <div className="absolute top-0 left-0 right-0 h-[2px] bg-obsidian-800/80 overflow-hidden">
              <motion.div
                key={`confirm-timer-${lastTxHash ?? txMessage ?? 'ok'}`}
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: CONFIRMED_AUTO_DISMISS_MS / 1000, ease: 'linear' }}
                style={{ transformOrigin: 'left center' }}
                className="h-full w-full bg-gradient-to-r from-emerald-400 via-teal-300 to-emerald-400"
              />
            </div>
          )}

          {/* Header Row */}
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2 min-w-0">
              {isPending && (
                <Loader2 size={16} className="animate-spin text-emerald-400 shrink-0 mt-0.5" />
              )}
              {txStatus === 'confirmed' && (
                <CheckCircle2 size={16} className="text-emerald-400 shrink-0 mt-0.5" />
              )}
              {txStatus === 'error' && (
                <AlertCircle size={16} className="text-red-400 shrink-0 mt-0.5" />
              )}
              {txStatus === 'idle' && pendingCommitKind && (
                <AlertTriangle size={16} className="text-amber-400 shrink-0 mt-0.5" />
              )}

              <div className="flex flex-col gap-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className={`${TYPOGRAPHY_THEMES.uiLabel} text-xs font-semibold text-ivory leading-snug break-words`}>
                    {isPending && pendingTitle}
                    {txStatus === 'confirmed' && (txMessage ?? 'Transaction confirmed')}
                    {txStatus === 'error' && (lastError ?? 'Transaction failed')}
                    {txStatus === 'idle' &&
                      pendingCommitKind &&
                      (pendingCommitKind === 'pack'
                        ? 'Unrevealed pack roll ready'
                        : 'Unrevealed Forge roll ready')}
                  </span>
                </div>

                {isPending && (
                  <span
                    className={`inline-flex items-center gap-1 w-fit px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                      sponsoredActive
                        ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                        : 'border-amber-700/60 bg-amber-950/40 text-amber-300'
                    }`}
                  >
                    {sponsoredActive && <Sparkles size={10} className="shrink-0" />}
                    <span>{sponsoredActive ? 'AVNU Gasless' : 'Self-Funded STRK'}</span>
                  </span>
                )}
              </div>
            </div>

            {!isPending && (
              <button
                type="button"
                aria-label="Dismiss transaction notification"
                onClick={clearTxStatus}
                className={`${CONTROL_THEMES.dismissBtn} w-6 h-6 sm:w-6 sm:h-6`}
              >
                <X size={12} />
              </button>
            )}
          </div>

          {/* Voyager Link for Confirmed State */}
          {txStatus === 'confirmed' && lastTxHash && (
            <div className="flex items-center justify-between gap-2 pl-6 text-[11px]">
              <span className="text-neutral-400">Voyager Receipt</span>
              <a
                href={`${STARKNET_CONFIG.VOYAGER_BASE_URL}/tx/${lastTxHash}`}
                target="_blank"
                rel="noreferrer"
                className={`inline-flex items-center gap-1 text-blue-400 hover:text-blue-300 hover:underline ${TYPOGRAPHY_THEMES.numericValue}`}
              >
                <span>{truncateAddress(lastTxHash)}</span>
                <ExternalLink size={11} />
              </a>
            </div>
          )}

          {/* Compact Low-Gas Hint in Self-Funded STRK Mode */}
          {(txStatus === 'confirmed' || txStatus === 'error') && isLowGas && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-700/50 bg-amber-950/40 px-2.5 py-1.5 text-[11px] text-amber-200">
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <AlertTriangle size={12} className="text-amber-400 shrink-0" />
                <span className="truncate">Low gas (&lt; 0.15 STRK)</span>
              </span>
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                className="inline-flex items-center gap-1 font-semibold text-amber-300 hover:text-white underline-offset-2 hover:underline shrink-0 cursor-pointer"
              >
                <Wallet size={11} />
                <span>Open Wallet</span>
              </button>
            </div>
          )}

          {/* Quick Open Wallet / Recover Pending Commit CTAs */}
          {pendingCommitKind && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-700/50 bg-amber-950/40 px-2.5 py-1.5 text-[11px] text-amber-200">
              <span className="truncate">
                {pendingCommitKind === 'pack'
                  ? 'Pending sealed pack roll'
                  : 'Pending sealed Forge roll'}
              </span>
              <button
                type="button"
                onClick={() => void recoverPendingCommit(pendingCommitKind)}
                className="font-semibold text-amber-300 hover:text-white underline-offset-2 hover:underline shrink-0 cursor-pointer"
              >
                {pendingCommitKind === 'pack' ? 'Reveal Pending Roll' : 'Reveal Pending Forge'}
              </button>
            </div>
          )}

          {txStatus === 'error' && !isLowGas && (
            <div className="flex items-center justify-end pl-6">
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${CONTROL_THEMES.ctaSecondary}`}
              >
                <Wallet size={11} />
                <span>Open Wallet</span>
              </button>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
