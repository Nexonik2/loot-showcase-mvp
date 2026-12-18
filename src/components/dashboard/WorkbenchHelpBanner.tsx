// src/components/dashboard/WorkbenchHelpBanner.tsx

import React, { useState } from 'react';
import { HelpCircle, X } from 'lucide-react';
import { useShowcaseStore, type HelpTipId } from '@/store/useShowcaseStore';
import { SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';

interface WorkbenchHelpBannerProps {
  tipId: HelpTipId;
  title: string;
  bullets: React.ReactNode[];
}

export default function WorkbenchHelpBanner({
  tipId,
  title,
  bullets,
}: WorkbenchHelpBannerProps) {
  const isDismissed = useShowcaseStore((state) => Boolean(state.dismissedTips?.[tipId]));
  const tutorialDismissed = useShowcaseStore((state) => state.tutorialDismissed);
  const dismissTip = useShowcaseStore((state) => state.dismissTip);
  const [isManuallyOpen, setIsManuallyOpen] = useState<boolean>(false);

  const isExpanded = (!isDismissed && tutorialDismissed) || isManuallyOpen;

  const handleClose = () => {
    if (!isDismissed) {
      dismissTip(tipId);
    }
    setIsManuallyOpen(false);
  };

  if (!isExpanded) {
    return (
      <div className="w-full max-w-xl mx-auto flex justify-end shrink-0 -mb-1">
        <button
          type="button"
          onClick={() => setIsManuallyOpen(true)}
          aria-label={`Open ${title}`}
          className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-semibold tracking-normal border-bronze-bright/35 text-bronze-bright hover:border-bronze-bright/60 hover:text-ivory shadow-sm transition-all active:scale-95 cursor-pointer ${CONTROL_THEMES.chipIdle}`}
        >
          <HelpCircle size={15} className="text-bronze-bright shrink-0" />
          <span>Guide</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className={`w-full max-w-xl mx-auto p-3 sm:p-3.5 border-bronze-bright/30 flex flex-col gap-2 animate-in fade-in duration-150 shrink-0 ${SURFACE_THEMES.panelCompact}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className={`flex items-center gap-1.5 text-xs sm:text-sm text-bronze-bright ${TYPOGRAPHY_THEMES.cardTitle}`}>
          <HelpCircle size={15} className="text-bronze-bright shrink-0" />
          <span>{title}</span>
        </div>

        <button
          type="button"
          onClick={handleClose}
          aria-label="Close guide"
          className={`${CONTROL_THEMES.dismissBtn} w-7 h-7 sm:w-7 sm:h-7 active:scale-95`}
        >
          <X size={14} />
        </button>
      </div>

      <ul className="flex flex-col gap-1.5 text-[11px] sm:text-xs text-neutral-300 leading-relaxed pl-1">
        {bullets.map((item, idx) => (
          <li key={idx} className="flex items-start gap-2">
            <span className="text-bronze-bright font-bold leading-tight mt-0.5">•</span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}