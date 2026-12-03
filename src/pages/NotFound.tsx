import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <div className="flex min-h-[100svh] items-center justify-center bg-stone-50 px-5">
      <div className="w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-400">
          LoopQR
        </p>
        <h1 className="mt-3 text-xl font-semibold tracking-tight text-stone-950">
          Page not found
        </h1>
        <p className="mt-2 text-sm leading-6 text-stone-500">
          The page you&apos;re looking for doesn&apos;t exist.
        </p>
        <Link
          to="/dashboard"
          className="mt-5 inline-flex h-11 items-center justify-center rounded-xl border border-stone-200 px-4 text-sm font-medium text-stone-700 hover:bg-stone-50"
        >
          Go to dashboard
        </Link>
      </div>
    </div>
  );
}
