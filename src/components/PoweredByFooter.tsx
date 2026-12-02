import { Link } from "react-router-dom";

export function PoweredByFooter() {
  return (
    <footer className="flex h-11 shrink-0 items-center justify-center gap-1 text-[11px] text-stone-500">
      <span className="inline-flex h-11 items-center">
        Powered by <span className="ml-1 font-semibold text-stone-700">LoopQR</span>
      </span>
      <span aria-hidden="true" className="px-1 text-stone-300">
        ·
      </span>
      <Link
        to="/privacy"
        className="inline-flex h-11 items-center rounded-md px-1 underline-offset-4 hover:text-stone-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
      >
        Privacy
      </Link>
    </footer>
  );
}
