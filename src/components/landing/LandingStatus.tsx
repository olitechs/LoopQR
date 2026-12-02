import type { ReactNode } from "react";

import { LandingFrame } from "@/components/LandingFrame";
import { PoweredByFooter } from "@/components/PoweredByFooter";
import { neutralGradient } from "@/lib/color";

interface LandingStatusProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

export function LandingStatus({
  icon,
  title,
  description,
  action,
}: LandingStatusProps) {
  return (
    <LandingFrame backgroundImage={neutralGradient}>
      <div className="flex flex-1 flex-col items-center justify-center pb-2 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full border border-stone-200 bg-white/80 text-stone-500 shadow-sm">
          {icon}
        </div>
        <h1 className="mt-6 max-w-[17rem] text-balance text-[1.75rem] font-semibold leading-tight tracking-[-0.03em] text-stone-950">
          {title}
        </h1>
        <p className="mt-3 max-w-[18rem] text-[15px] leading-6 text-stone-500">
          {description}
        </p>
        {action ? <div className="mt-8 w-full max-w-[16rem]">{action}</div> : null}
      </div>
      <PoweredByFooter />
    </LandingFrame>
  );
}
