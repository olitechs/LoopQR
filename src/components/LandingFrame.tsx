import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/lib/utils";

interface LandingFrameProps {
  children: ReactNode;
  backgroundImage: string;
  className?: string;
  style?: CSSProperties;
}

export function LandingFrame({
  children,
  backgroundImage,
  className,
  style,
}: LandingFrameProps) {
  return (
    <div className="flex min-h-[100svh] items-center justify-center bg-[#ece9e3] sm:p-6">
      <main
        className={cn(
          "relative flex h-[100svh] w-full max-w-[390px] flex-col overflow-hidden bg-[#fafaf9] px-6 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-9 sm:h-[min(800px,calc(100svh-3rem))] sm:rounded-[2.25rem] sm:border sm:border-white/80 sm:px-8 sm:pb-1 sm:pt-10 sm:shadow-phone",
          className,
        )}
        style={{ ...style, backgroundImage }}
      >
        {children}
      </main>
    </div>
  );
}
