import { LandingFrame } from "@/components/LandingFrame";
import { PoweredByFooter } from "@/components/PoweredByFooter";
import { Skeleton } from "@/components/ui/skeleton";
import { neutralGradient } from "@/lib/color";

export function LandingSkeleton() {
  return (
    <LandingFrame backgroundImage={neutralGradient}>
      <div
        className="flex flex-1 flex-col items-center justify-center pb-2"
        aria-label="Loading business page"
        role="status"
      >
        <Skeleton className="h-20 w-20 rounded-[1.75rem]" />
        <Skeleton className="mt-5 h-4 w-28" />
        <div className="mt-9 flex w-full flex-col items-center gap-3">
          <Skeleton className="h-8 w-[88%] rounded-lg" />
          <Skeleton className="h-8 w-[72%] rounded-lg" />
        </div>
        <Skeleton className="mt-3 h-4 w-[62%]" />
        <Skeleton className="mt-10 h-14 w-full rounded-2xl" />
      </div>
      <PoweredByFooter />
    </LandingFrame>
  );
}
