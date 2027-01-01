// src/components/starknet/StarknetWalletModal.tsx

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Unplug,
  Wallet,
  X,
  AlertCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CONTROL_THEMES, SURFACE_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';
import { useChainStore } from '@/store/useChainStore';
import { STARKNET_CONFIG, isBadgeSwapConfigured, isContractConfigured, isPaymasterConfigured } from '@/lib/starknet/config';
import {
  QA_TEST_WALLETS,
  formatStrkBalance,
  fetchEligibilityEntry,
  hasInjectedEvmWallet,
  truncateAddress,
  type EligibilityEntry,
} from '@/lib/starknet/evmSessionWallet';
import {
  STARKNET_QA_WALLETS,
  fetchStarknetEligibilityEntry,
  formatMultiplierBps,
  hasInjectedStarknetWallet,
  previewCombinedMultBps,
  type StarknetEligibilityEntry,
} from '@/lib/starknet/starknetWallet';

interface StarknetWalletModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function StarknetWalletModal({ isOpen, onClose }: StarknetWalletModalProps) {
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [eligibility, setEligibility] = useState<EligibilityEntry | null>(null);
  const [isCheckingEligibility, setIsCheckingEligibility] = useState(false);
  const [snEligibility, setSnEligibility] = useState<StarknetEligibilityEntry | null>(null);
  const [isCheckingSnEligibility, setIsCheckingSnEligibility] = useState(false);

  const mode = useChainStore((s) => s.mode);
  const evmAddress = useChainStore((s) => s.evmAddress);
  const starknetAddress = useChainStore((s) => s.starknetAddress);
  const walletKind = useChainStore((s) => s.walletKind);
  const qaWalletIndex = useChainStore((s) => s.qaWalletIndex);
  const isSessionDeployed = useChainStore((s) => s.isSessionDeployed);
  const strkBalanceWei = useChainStore((s) => s.strkBalanceWei);
  const isEvmAligned = useChainStore((s) => s.isEvmAligned);
  const isStarknetAligned = useChainStore((s) => s.isStarknetAligned);
  const linkedStarknetWallet = useChainStore((s) => s.linkedStarknetWallet);
  const linkedStarknetWalletKind = useChainStore((s) => s.linkedStarknetWalletKind);
  const linkedStarknetWalletName = useChainStore((s) => s.linkedStarknetWalletName);
  const qaStarknetWalletIndex = useChainStore((s) => s.qaStarknetWalletIndex);
  const holderMultBps = useChainStore((s) => s.holderMultBps);
  const paymasterEnabled = useChainStore((s) => s.paymasterEnabled);
  const txStatus = useChainStore((s) => s.txStatus);
  const txMessage = useChainStore((s) => s.txMessage);
  const lastTxHash = useChainStore((s) => s.lastTxHash);
  const lastError = useChainStore((s) => s.lastError);

  const setMode = useChainStore((s) => s.setMode);
  const setPaymasterEnabled = useChainStore((s) => s.setPaymasterEnabled);
  const connectEvm = useChainStore((s) => s.connectEvm);
  const connectQaWallet = useChainStore((s) => s.connectQaWallet);
  const disconnectWallet = useChainStore((s) => s.disconnectWallet);
  const connectLinkedStarknetWallet = useChainStore((s) => s.connectLinkedStarknetWallet);
  const connectQaStarknetWallet = useChainStore((s) => s.connectQaStarknetWallet);
  const disconnectLinkedStarknetWallet = useChainStore((s) => s.disconnectLinkedStarknetWallet);
  const refreshAccountAndState = useChainStore((s) => s.refreshAccountAndState);
  const deploySessionAccount = useChainStore((s) => s.deploySessionAccount);
  const alignEvmWallet = useChainStore((s) => s.alignEvmWallet);
  const alignStarknetWallet = useChainStore((s) => s.alignStarknetWallet);
  const clearError = useChainStore((s) => s.clearError);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !evmAddress) {
      setEligibility(null);
      setIsCheckingEligibility(false);
      return;
    }

    let cancelled = false;
    setIsCheckingEligibility(true);
    fetchEligibilityEntry(evmAddress)
      .then((entry) => {
        if (!cancelled) setEligibility(entry);
      })
      .catch(() => {
        if (!cancelled) setEligibility(null);
      })
      .finally(() => {
        if (!cancelled) setIsCheckingEligibility(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, evmAddress]);

  useEffect(() => {
    if (!isOpen || !linkedStarknetWallet) {
      setSnEligibility(null);
      setIsCheckingSnEligibility(false);
      return;
    }

    let cancelled = false;
    setIsCheckingSnEligibility(true);
    fetchStarknetEligibilityEntry(linkedStarknetWallet)
      .then((entry) => {
        if (!cancelled) setSnEligibility(entry);
      })
      .catch(() => {
        if (!cancelled) setSnEligibility(null);
      })
      .finally(() => {
        if (!cancelled) setIsCheckingSnEligibility(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, linkedStarknetWallet]);

  const isBusy = txStatus === 'signing' || txStatus === 'submitting';
  const contractReady = isContractConfigured();
  const paymasterConfigured = isPaymasterConfigured();
  const sponsoredActive = paymasterConfigured && paymasterEnabled;
  const strkWei = BigInt(strkBalanceWei || '0');
  const isLowGas = !sponsoredActive && strkWei < STARKNET_CONFIG.LOW_GAS_THRESHOLD_WEI;
  const shouldPollGas =
    isOpen && Boolean(starknetAddress) && !sponsoredActive && (!isSessionDeployed || isLowGas);

  const isPollingRef = useRef(false);

  useEffect(() => {
    if (!shouldPollGas) return;

    const timer = setInterval(() => {
      const currentTxStatus = useChainStore.getState().txStatus;
      if (
        currentTxStatus === 'signing' ||
        currentTxStatus === 'submitting' ||
        isPollingRef.current
      ) {
        return;
      }
      isPollingRef.current = true;
      void refreshAccountAndState({ silent: true }).finally(() => {
        isPollingRef.current = false;
      });
    }, 4000);

    return () => clearInterval(timer);
  }, [shouldPollGas, refreshAccountAndState]);

  if (!isOpen || typeof document === 'undefined') return null;

  const hasEvmExt = hasInjectedEvmWallet();
  const hasSnExt = hasInjectedStarknetWallet();
  const evmPreviewBps = eligibility ? previewCombinedMultBps(holderMultBps, eligibility.multBps) : holderMultBps;
  const snPreviewBps = snEligibility ? previewCombinedMultBps(holderMultBps, snEligibility.multBps) : holderMultBps;

  const handleCopy = (label: string, value: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(value);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 1500);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Starknet Sepolia & Wallet Alignment"
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-5 bg-[#050507]/85 backdrop-blur-md animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden ${SURFACE_THEMES.modalShell}`}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-bronze-bright/15 bg-obsidian-950/60 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Link2 size={15} className="text-emerald-400 shrink-0" />
            <h2 className={`${TYPOGRAPHY_THEMES.sectionTitle} text-sm sm:text-base truncate`}>
              Starknet Sepolia &amp; Session Wallet
            </h2>
          </div>

          <button
            type="button"
            aria-label="Close Wallet Modal"
            onClick={onClose}
            className={CONTROL_THEMES.dismissBtn}
          >
            <X size={14} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto custom-scrollbar flex flex-col gap-3.5 text-xs">
          {/* 1. Network Mode Switcher */}
          <div className={`p-3 flex flex-col gap-2 ${SURFACE_THEMES.well}`}>
            <div className="flex items-center justify-between">
              <span className={TYPOGRAPHY_THEMES.microLabel}>Execution Mode</span>
              <span className="text-[11px] font-medium text-neutral-400">
                {mode === 'sepolia' ? 'Live Starknet Sepolia' : 'Instant Local Browser'}
              </span>
            </div>

            <div className={`grid grid-cols-2 text-xs ${CONTROL_THEMES.tabRail}`}>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void setMode('sandbox')}
                className={`h-8 rounded-lg font-medium transition-all cursor-pointer ${
                  mode === 'sandbox' ? CONTROL_THEMES.tabActive : CONTROL_THEMES.tabInactive
                }`}
              >
                Local Sandbox
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void setMode('sepolia')}
                className={`h-8 rounded-lg font-medium transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  mode === 'sepolia' ? CONTROL_THEMES.tabActive : CONTROL_THEMES.tabInactive
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span>Starknet Sepolia</span>
              </button>
            </div>
          </div>

          {/* Error Banner */}
          {lastError && (
            <div className="flex items-start justify-between gap-2 rounded-xl border border-red-800/60 bg-red-950/40 px-3 py-2.5 text-red-200">
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle size={14} className="text-red-400 shrink-0 mt-0.5" />
                <span className="text-[11px] leading-relaxed break-words">{lastError}</span>
              </div>
              <button
                type="button"
                onClick={clearError}
                className="text-red-300/70 hover:text-white shrink-0 cursor-pointer"
                aria-label="Dismiss error"
              >
                <X size={13} />
              </button>
            </div>
          )}

          {/* 2. EVM Sign-In & QA Test Wallets */}
          <div className={`p-3 flex flex-col gap-2.5 ${SURFACE_THEMES.well}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={TYPOGRAPHY_THEMES.microLabel}>1. EVM Sign-In (Session Seed)</span>
              {evmAddress && (
                <button
                  type="button"
                  onClick={disconnectWallet}
                  className="inline-flex items-center gap-1 text-[11px] text-red-400/90 hover:text-red-300 cursor-pointer"
                >
                  <Unplug size={11} />
                  <span>Disconnect</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={isBusy}
                onClick={() => void connectEvm()}
                className={`h-8 px-3 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer ${
                  hasEvmExt ? CONTROL_THEMES.ctaGlossyEmerald : CONTROL_THEMES.ctaSecondary
                }`}
              >
                <Wallet size={13} />
                <span>
                  {walletKind === 'injected' && evmAddress
                    ? `EVM: ${truncateAddress(evmAddress)}`
                    : hasEvmExt
                      ? 'Connect EVM Wallet'
                      : 'No EVM Extension Detected'}
                </span>
              </Button>
            </div>

            <div className="flex flex-col gap-1.5 pt-1 border-t border-bronze-bright/10">
              <span className="text-[10px] text-neutral-400">
                Or select a pre-seeded QA Testnet Wallet (deterministic secp256k1 + Merkle proof):
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {QA_TEST_WALLETS.map((w) => {
                  const active = walletKind === 'qa' && qaWalletIndex === w.index;
                  return (
                    <button
                      key={w.index}
                      type="button"
                      disabled={isBusy}
                      onClick={() => void connectQaWallet(w.index)}
                      className={`px-2.5 py-2 rounded-lg text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                        active ? CONTROL_THEMES.chipActive : CONTROL_THEMES.chipIdle
                      }`}
                    >
                      <div className="flex flex-col min-w-0">
                        <span className="text-[11px] font-semibold text-ivory truncate">{w.label}</span>
                        <span className={`text-[10px] text-neutral-400 truncate ${TYPOGRAPHY_THEMES.numericValue}`}>
                          {truncateAddress(w.evmAddress)}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-emerald-400 shrink-0">
                        +{w.starterInk}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3. Derived Starknet Session Account */}
          {starknetAddress && (
            <div className={`p-3 flex flex-col gap-2.5 ${SURFACE_THEMES.well}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={TYPOGRAPHY_THEMES.microLabel}>2. Starknet Sepolia Session</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${
                      sponsoredActive
                        ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                        : 'border-amber-700/60 bg-amber-950/40 text-amber-300'
                    }`}
                  >
                    {sponsoredActive && <Sparkles size={10} className="shrink-0" />}
                    <span>{sponsoredActive ? 'Gasless via AVNU' : 'Self-Funded STRK'}</span>
                  </span>
                  {paymasterConfigured && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setPaymasterEnabled(!paymasterEnabled)}
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${CONTROL_THEMES.chipIdle}`}
                    >
                      {sponsoredActive ? 'Switch to Self-Funded STRK' : 'Switch to Gasless via AVNU'}
                    </button>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${
                      isSessionDeployed
                        ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                        : 'border-amber-700/60 bg-amber-950/50 text-amber-300'
                    }`}
                  >
                    {isSessionDeployed ? 'Account Deployed' : 'Counterfactual (Undeployed)'}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-bronze-bright/15 bg-obsidian-950/70 px-2.5 py-1.5">
                <span className={`text-[11px] text-ivory truncate ${TYPOGRAPHY_THEMES.numericValue}`}>
                  {starknetAddress}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy('sn', starknetAddress)}
                  className="text-neutral-400 hover:text-ivory shrink-0 cursor-pointer"
                  aria-label="Copy Starknet address"
                >
                  {copiedField === 'sn' ? (
                    <Check size={13} className="text-emerald-400" />
                  ) : (
                    <Copy size={13} />
                  )}
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-neutral-400">Gas Balance:</span>
                  <span className={`${TYPOGRAPHY_THEMES.numericValue} font-bold text-ivory`}>
                    {formatStrkBalance(strkWei)} STRK
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <a
                    href={STARKNET_CONFIG.SEPOLIA_FAUCET_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300 underline-offset-2 hover:underline"
                  >
                    <span>Get Sepolia STRK</span>
                    <ExternalLink size={11} />
                  </a>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void refreshAccountAndState()}
                    className="inline-flex items-center gap-1 text-[11px] text-neutral-300 hover:text-ivory cursor-pointer"
                  >
                    <RefreshCw size={11} className={isBusy ? 'animate-spin' : ''} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {isLowGas && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-700/55 bg-amber-950/35 px-2.5 py-2 text-[11px] text-amber-200">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle size={13} className="text-amber-400 shrink-0 mt-0.5" />
                    <span className="leading-snug">
                      Balance is below <strong className="font-mono">0.15 STRK</strong> for Self-Funded STRK mode. Auto-polling every 4s while open.
                    </span>
                  </div>
                  <a
                    href={STARKNET_CONFIG.SEPOLIA_FAUCET_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-amber-300 hover:text-white underline underline-offset-2 shrink-0"
                  >
                    <span>Sepolia Faucet</span>
                    <ExternalLink size={11} />
                  </a>
                </div>
              )}

              {!isSessionDeployed && sponsoredActive && (
                <span className="text-[10px] text-emerald-300/90 leading-snug">
                  AVNU sponsorship active: your first alignment or gameplay action automatically deploys this account gaslessly in one tx, or deploy now below.
                </span>
              )}

              {!isSessionDeployed && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isBusy || (!sponsoredActive && strkWei === 0n)}
                  onClick={() => void deploySessionAccount()}
                  className={`h-8 text-xs font-bold rounded-lg ${
                    !isBusy && (sponsoredActive || strkWei > 0n)
                      ? CONTROL_THEMES.ctaGlossyEmerald
                      : CONTROL_THEMES.ctaDisabled
                  }`}
                >
                  {isBusy
                    ? 'Deploying Account...'
                    : sponsoredActive
                      ? 'Deploy Starknet Session Account (Gasless)'
                      : strkWei === 0n
                        ? 'Fund Session Address with STRK to Deploy'
                        : 'Deploy Starknet Session Account'}
                </Button>
              )}
            </div>
          )}

          {/* 4. Dual-Lane Cross-Chain Holder Alignment (1x EVM + 1x Starknet, capped at 2.5x) */}
          {starknetAddress && evmAddress && (
            <div className={`p-3 flex flex-col gap-3 ${SURFACE_THEMES.well}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={TYPOGRAPHY_THEMES.microLabel}>
                  3. Cross-Chain Holder Alignment (1&times; EVM + 1&times; Starknet &middot; Cap 2.5x)
                </span>
                <div className="flex items-center gap-1.5 text-[10px] font-semibold">
                  <span
                    className={`px-1.5 py-0.5 rounded border ${
                      isEvmAligned
                        ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                        : 'border-white/10 bg-white/5 text-neutral-400'
                    }`}
                  >
                    EVM {isEvmAligned ? '✓' : '—'}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded border ${
                      isStarknetAligned
                        ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                        : 'border-white/10 bg-white/5 text-neutral-400'
                    }`}
                  >
                    Starknet {isStarknetAligned ? '✓' : '—'}
                  </span>
                  <span className="px-2 py-0.5 rounded-full border border-purple-500/40 bg-purple-950/50 text-purple-200 font-mono">
                    {formatMultiplierBps(holderMultBps)}
                  </span>
                </div>
              </div>

              {/* Lane A: Ethereum Mainnet */}
              <div className="rounded-lg border border-bronze-bright/15 bg-obsidian-950/60 p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-ivory">
                    Ethereum Lane <span className="font-normal text-neutral-400">(Loot, Realms L1, GA, Treasure, mLoot…)</span>
                  </span>
                  {isEvmAligned ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                      <ShieldCheck size={12} />
                      <span>Aligned</span>
                    </span>
                  ) : isCheckingEligibility ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-neutral-400">
                      <Loader2 size={11} className="animate-spin" />
                      <span>Checking…</span>
                    </span>
                  ) : eligibility ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-300">
                      <Sparkles size={11} />
                      <span>
                        {eligibility.label} &middot; {formatMultiplierBps(eligibility.multBps)}
                      </span>
                    </span>
                  ) : (
                    <span className="text-[10px] text-neutral-400">Not listed (1.0x)</span>
                  )}
                </div>

                {!isEvmAligned && !isCheckingEligibility && !eligibility && (
                  <span className="text-[10px] text-neutral-400">
                    Unlisted EVM wallets still play immediately at 1.0x (and can still align a Starknet wallet below).
                  </span>
                )}

                {eligibility && !isEvmAligned && (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[10px] text-neutral-400">
                      {eligibility.score > 0 && (
                        <>
                          Score <span className="font-mono text-ivory">{eligibility.score.toLocaleString()}</span>
                          {eligibility.percentileBps > 0 && (
                            <>
                              {' '}&middot; Top{' '}
                              <span className="font-mono text-purple-300">
                                {(eligibility.percentileBps / 100).toFixed(eligibility.percentileBps < 100 ? 2 : 1)}%
                              </span>
                            </>
                          )}
                          {' '}&middot;{' '}
                        </>
                      )}
                      +{eligibility.starterInk} INK ({eligibility.starterExp}E/{eligibility.starterAdv}A/{eligibility.starterDeg}D) &middot;{' '}
                      <span className="text-emerald-300 font-mono">
                        {formatMultiplierBps(holderMultBps)} &rarr; {formatMultiplierBps(evmPreviewBps)}
                        {evmPreviewBps === 20000 ? ' (cap)' : ''}
                      </span>
                      {eligibility.score >= 1400 && (
                        <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-300 font-semibold">
                          {eligibility.score >= 3000 ? 'Overflow II' : 'Overflow I'} Bonus Packs
                        </span>
                      )}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      disabled={isBusy || (!sponsoredActive && !isSessionDeployed) || !contractReady}
                      onClick={() => void alignEvmWallet()}
                      className={`h-7 text-[11px] font-bold rounded-lg ${
                        !isBusy && (sponsoredActive || isSessionDeployed) && contractReady
                          ? CONTROL_THEMES.ctaGlossyPurple
                          : CONTROL_THEMES.ctaDisabled
                      }`}
                    >
                      {!contractReady
                        ? 'Contract Awaiting Sepolia Deployment'
                        : !sponsoredActive && !isSessionDeployed
                          ? 'Deploy Session Account First'
                          : isBusy
                            ? 'Aligning EVM Wallet...'
                            : 'Sign & Align EVM Wallet'}
                    </Button>
                    {sponsoredActive && !isSessionDeployed && contractReady && (
                      <span className="text-[10px] text-emerald-300/80">
                        First action auto-deploys your session account gaslessly in one tx.
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Lane B: Starknet Mainnet */}
              <div className="rounded-lg border border-bronze-bright/15 bg-obsidian-950/60 p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-ivory">
                    Starknet Lane <span className="font-normal text-neutral-400">(Realms L2, Golden Token, Beasts, Blobert, Loot Survivor)</span>
                  </span>
                  {isStarknetAligned ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                      <ShieldCheck size={12} />
                      <span>Aligned</span>
                    </span>
                  ) : isCheckingSnEligibility ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-neutral-400">
                      <Loader2 size={11} className="animate-spin" />
                      <span>Checking…</span>
                    </span>
                  ) : snEligibility ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-300">
                      <Sparkles size={11} />
                      <span>
                        {snEligibility.label} &middot; {formatMultiplierBps(snEligibility.multBps)}
                      </span>
                    </span>
                  ) : linkedStarknetWallet ? (
                    <span className="text-[10px] text-neutral-400">Not listed (1.0x)</span>
                  ) : (
                    <span className="text-[10px] text-neutral-500">Optional</span>
                  )}
                </div>

                {!isStarknetAligned && (
                  <>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void connectLinkedStarknetWallet()}
                        className={`h-7 px-2.5 text-[11px] font-semibold rounded-lg cursor-pointer ${
                          hasSnExt ? CONTROL_THEMES.ctaGlossyEmerald : CONTROL_THEMES.ctaSecondary
                        }`}
                      >
                        <Wallet size={12} className="mr-1" />
                        <span>
                          {linkedStarknetWalletKind === 'injected' && linkedStarknetWallet
                            ? `${linkedStarknetWalletName}: ${truncateAddress(linkedStarknetWallet)}`
                            : hasSnExt
                              ? 'Connect Argent X / Braavos'
                              : 'No Starknet Extension'}
                        </span>
                      </Button>
                      {linkedStarknetWallet && (
                        <button
                          type="button"
                          onClick={disconnectLinkedStarknetWallet}
                          className="text-[10px] text-red-400/90 hover:text-red-300 cursor-pointer ml-1"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-1">
                      {STARKNET_QA_WALLETS.map((w) => {
                        const active =
                          linkedStarknetWalletKind === 'qa' && qaStarknetWalletIndex === w.index;
                        return (
                          <button
                            key={w.index}
                            type="button"
                            disabled={isBusy}
                            onClick={() => connectQaStarknetWallet(w.index)}
                            className={`px-2 py-1.5 rounded-lg text-left transition-all cursor-pointer flex items-center justify-between gap-1.5 ${
                              active ? CONTROL_THEMES.chipActive : CONTROL_THEMES.chipIdle
                            }`}
                          >
                            <span className="text-[10px] font-semibold text-ivory truncate">{w.label}</span>
                            <span className="text-[10px] font-mono text-emerald-400 shrink-0">
                              +{w.starterInk}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {snEligibility && (
                      <div className="flex flex-col gap-1.5">
                        <span className="text-[10px] text-neutral-400">
                          {snEligibility.score > 0 && (
                            <>
                              Score <span className="font-mono text-ivory">{snEligibility.score.toLocaleString()}</span>
                              {snEligibility.percentileBps > 0 && (
                                <>
                                  {' '}&middot; Top{' '}
                                  <span className="font-mono text-purple-300">
                                    {(snEligibility.percentileBps / 100).toFixed(snEligibility.percentileBps < 100 ? 2 : 1)}%
                                  </span>
                                </>
                              )}
                              {' '}&middot;{' '}
                            </>
                          )}
                          +{snEligibility.starterInk} INK ({snEligibility.starterExp}E/{snEligibility.starterAdv}A/{snEligibility.starterDeg}D) &middot;{' '}
                          <span className="text-emerald-300 font-mono">
                            {formatMultiplierBps(holderMultBps)} &rarr; {formatMultiplierBps(snPreviewBps)}
                            {snPreviewBps === 20000 ? ' (cap)' : ''}
                          </span>
                          {snEligibility.score >= 1400 && (
                            <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-300 font-semibold">
                              {snEligibility.score >= 3000 ? 'Overflow II' : 'Overflow I'} Bonus Packs
                            </span>
                          )}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isBusy || (!sponsoredActive && !isSessionDeployed) || !contractReady}
                          onClick={() => void alignStarknetWallet()}
                          className={`h-7 text-[11px] font-bold rounded-lg ${
                            !isBusy && (sponsoredActive || isSessionDeployed) && contractReady
                              ? CONTROL_THEMES.ctaGlossyPurple
                              : CONTROL_THEMES.ctaDisabled
                          }`}
                        >
                          {!contractReady
                            ? 'Contract Awaiting Sepolia Deployment'
                            : !sponsoredActive && !isSessionDeployed
                              ? 'Deploy Session Account First'
                              : isBusy
                                ? 'Aligning Starknet Wallet...'
                                : 'Sign & Align Starknet Wallet (SNIP-12)'}
                        </Button>
                        {sponsoredActive && !isSessionDeployed && contractReady && (
                          <span className="text-[10px] text-emerald-300/80">
                            First action auto-deploys your session account gaslessly in one tx.
                          </span>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* 5. Deployment Status & Latest Transaction */}
          <div className={`p-3 flex flex-col gap-1.5 ${SURFACE_THEMES.well}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={TYPOGRAPHY_THEMES.microLabel}>LootShowcase Contract</span>
              {contractReady ? (
                <a
                  href={`${STARKNET_CONFIG.VOYAGER_BASE_URL}/contract/${STARKNET_CONFIG.contractAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-400 hover:underline"
                >
                  <span>{truncateAddress(STARKNET_CONFIG.contractAddress)}</span>
                  <ExternalLink size={11} />
                </a>
              ) : (
                <span className="text-[11px] text-amber-300 font-medium">Awaiting Sepolia Deploy</span>
              )}
            </div>

            {isBadgeSwapConfigured() && (
              <div className="flex items-center justify-between gap-2">
                <span className={TYPOGRAPHY_THEMES.microLabel}>BadgeSwap Trade Hub</span>
                <a
                  href={`${STARKNET_CONFIG.VOYAGER_BASE_URL}/contract/${STARKNET_CONFIG.badgeSwapAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-sky-400 hover:underline"
                >
                  <span>{truncateAddress(STARKNET_CONFIG.badgeSwapAddress)}</span>
                  <ExternalLink size={11} />
                </a>
              </div>
            )}

            {!contractReady && STARKNET_CONFIG.deployerAddress && (
              <div className="text-[10px] text-neutral-400 leading-relaxed">
                Deployer <span className="font-mono text-neutral-300">{truncateAddress(STARKNET_CONFIG.deployerAddress)}</span> is ready. Run <code className="font-mono text-ivory">npm run deploy:sepolia</code> once funded with STRK.
              </div>
            )}

            {(txMessage || lastTxHash) && (
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-bronze-bright/10 text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-neutral-300">
                  {isBusy && <Loader2 size={12} className="animate-spin text-emerald-400" />}
                  <span>{txMessage ?? 'Last Transaction'}</span>
                </span>
                {lastTxHash && (
                  <a
                    href={`${STARKNET_CONFIG.VOYAGER_BASE_URL}/tx/${lastTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-blue-400 hover:underline shrink-0"
                  >
                    <span>{truncateAddress(lastTxHash)}</span>
                    <ExternalLink size={11} />
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
