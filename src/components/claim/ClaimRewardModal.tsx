import { forwardRef, type ButtonHTMLAttributes } from "react";
import { X } from "lucide-react";

import { ClaimRewardForm } from "@/components/claim/ClaimRewardForm";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useMediaQuery } from "@/hooks/use-media-query";

interface ClaimRewardModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessName: string;
  businessSlug: string;
  brandColor: string;
  qrCode: string | null;
  referralRef?: string | null;
}

const CloseButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement>
>(({ className, ...props }, ref) => (
  <button
    ref={ref}
    type="button"
    aria-label="Close"
    className={`flex h-11 w-11 items-center justify-center rounded-full text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2 ${className ?? ""}`}
    {...props}
  >
    <X className="h-5 w-5" aria-hidden="true" />
  </button>
));
CloseButton.displayName = "CloseButton";

function focusFirstName() {
  document.getElementById("first-name")?.focus();
}

export function ClaimRewardModal({
  open,
  onOpenChange,
  businessName,
  businessSlug,
  brandColor,
  qrCode,
  referralRef,
}: ClaimRewardModalProps) {
  const isMobile = useMediaQuery("(max-width: 639px)");

  const form = (
    <ClaimRewardForm
      businessName={businessName}
      businessSlug={businessSlug}
      brandColor={brandColor}
      qrCode={qrCode}
      referralRef={referralRef ?? null}
      onClose={() => onOpenChange(false)}
    />
  );

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent
          className="max-h-[92dvh]"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            focusFirstName();
          }}
        >
          <DrawerTitle className="sr-only">Claim your reward</DrawerTitle>
          <DrawerDescription className="sr-only">
            Tell us a little about you.
          </DrawerDescription>
          <DrawerClose asChild>
            <CloseButton className="absolute right-2 top-4 z-10" />
          </DrawerClose>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5">
            {form}
          </div>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[min(88svh,780px)] w-[calc(100%-2rem)] max-w-[440px] flex-col gap-0 overflow-hidden rounded-[24px] p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          focusFirstName();
        }}
      >
        <DialogTitle className="sr-only">Claim your reward</DialogTitle>
        <DialogDescription className="sr-only">
          Tell us a little about you.
        </DialogDescription>
        <DialogClose asChild>
          <CloseButton className="absolute right-4 top-4 z-10" />
        </DialogClose>
        <div className="min-h-0 flex-1 overflow-y-auto p-6 sm:p-7">
          {form}
        </div>
      </DialogContent>
    </Dialog>
  );
}
