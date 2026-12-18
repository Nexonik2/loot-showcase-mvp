// src/components/starknet/StarknetWalletModal.tsx

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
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
import { STARKNET_CONFIG, isContractConfigured } from '@/lib/starknet/config';
import {
  QA_TEST_WALLETS,
  formatStrkBalance,
  getEligibilityEntry,
  hasInjectedEvmWallet,
  truncateAddress,
} from '@/lib/starknet/evmSessionWallet';

interface StarknetWalletModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function StarknetWalletModal({ isOpen, onClose }: StarknetWalletModalProps) {
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const mode = useChainStore((s) => s.mode);
  const evmAddress = useChainStore((s) => s.evmAddress);
  const starknetAddress = useChainStore((s) => s.starknetAddress);
  const walletKind = useChainStore((s) => s.walletKind);
  const qaWalletIndex = useChainStore((s) => s.qaWalletIndex);
  const isSessionDeployed = useChainStore((s) => s.isSessionDeployed);
  const strkBalanceWei = useChainStore((s) => s.strkBalanceWei);
  const isAligned = useChainStore((s) => s.isAligned);
  const holderMultBps = useChainStore((s) => s.holderMultBps);
  const txStatus = useChainStore((s) => s.txStatus);
  const txMessage = useChainStore((s) => s.txMessage);
  const lastTxHash = useChainStore((s) => s.lastTxHash);
  const lastError = useChainStore((s) => s.lastError);

  const setMode = useChainStore((s) => s.setMode);
  const connectEvm = useChainStore((s) => s.connectEvm);
  const connectQaWallet = useChainStore((s) => s.connectQaWallet);
  const disconnectWallet = useChainStore((s) => s.disconnectWallet);
  const refreshAccountAndState = useChainStore((s) => s.refreshAccountAndState);
  const deploySessionAccount = useChainStore((s) => s.deploySessionAccount);
  const alignEvmWallet = useChainStore((s) => s.alignEvmWallet);
  const clearError = useChainStore((s) => s.clearError);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const isBusy = txStatus === 'signing' || txStatus === 'submitting';
  const contractReady = isContractConfigured();
  const strkWei = BigInt(strkBalanceWei || '0');
  const eligibility = getEligibilityEntry(evmAddress);
  const hasEvmExt = hasInjectedEvmWallet();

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
        className={`w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden ${SURFACE_THEMES.modalShell}`}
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
              <div className="flex items-center justify-between gap-2">
                <span className={TYPOGRAPHY_THEMES.microLabel}>2. Starknet Sepolia Session</span>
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

              {!isSessionDeployed && (
                <Button
                  type="button"
                  size="sm"
                  disabled={isBusy || strkWei === 0n}
                  onClick={() => void deploySessionAccount()}
                  className={`h-8 text-xs font-bold rounded-lg ${
                    strkWei > 0n && !isBusy
                      ? CONTROL_THEMES.ctaGlossyEmerald
                      : CONTROL_THEMES.ctaDisabled
                  }`}
                >
                  {strkWei === 0n
                    ? 'Fund Session Address with STRK to Deploy'
                    : isBusy
                      ? 'Deploying Account...'
                      : 'Deploy Starknet Session Account'}
                </Button>
              )}
            </div>
          )}

          {/* 4. One-Time EVM Holder Alignment */}
          {starknetAddress && evmAddress && (
            <div className={`p-3 flex flex-col gap-2 ${SURFACE_THEMES.well}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={TYPOGRAPHY_THEMES.microLabel}>3. Holder Alignment &amp; Multiplier</span>
                {isAligned ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                    <ShieldCheck size={13} />
                    <span>Aligned ({(holderMultBps / 10000).toFixed(2).replace(/\.00$/, '.0')}x)</span>
                  </span>
                ) : eligibility ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-300">
                    <Sparkles size={12} />
                    <span>{eligibility.label} Eligible</span>
                  </span>
                ) : (
                  <span className="text-[11px] text-neutral-400">Standard Tier (1.0x)</span>
                )}
              </div>

              {eligibility && !isAligned && (
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] text-neutral-300">
                    Verifiable bonus: +{eligibility.starterInk} INK &amp; starter packs (
                    {eligibility.starterExp}E / {eligibility.starterAdv}A / {eligibility.starterDeg}D) via onchain{' '}
                    <code className="font-mono text-ivory">secp256k1</code> + Poseidon Merkle proof.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isBusy || !isSessionDeployed || !contractReady}
                    onClick={() => void alignEvmWallet()}
                    className={`h-8 text-xs font-bold rounded-lg ${
                      !isBusy && isSessionDeployed && contractReady
                        ? CONTROL_THEMES.ctaGlossyPurple
                        : CONTROL_THEMES.ctaDisabled
                    }`}
                  >
                    {!contractReady
                      ? 'Contract Awaiting Sepolia Deployment'
                      : !isSessionDeployed
                        ? 'Deploy Session Account First'
                        : isBusy
                          ? 'Aligning EVM Wallet...'
                          : 'Sign & Align EVM Wallet Onchain'}
                  </Button>
                </div>
              )}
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
