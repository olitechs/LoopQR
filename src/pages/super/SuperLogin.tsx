import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Loader2, ShieldCheck } from "lucide-react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth/AuthProvider";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";

function friendly(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login")) return "That email and password don't match.";
  if (lower.includes("email not confirmed")) return "Confirm your email first, then sign in.";
  if (lower.includes("rate limit")) return "Too many attempts. Wait a minute and try again.";
  return message;
}

export default function SuperLogin() {
  const { loading, session, isPlatformAdmin, signOut, refresh } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/super";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Super admin · LoopQR";
  }, []);

  if (!loading && session && isPlatformAdmin) {
    return <Navigate to={from} replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authError) throw authError;

      // Refresh the shared auth context before leaving the login route. This
      // prevents the protected /super route from briefly seeing a stale
      // non-admin profile while AuthProvider is still loading the new session.
      await refresh();

      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Could not verify this session.");

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("is_platform_admin")
        .eq("id", userData.user.id)
        .maybeSingle<{ is_platform_admin: boolean }>();
      if (profileError) throw profileError;

      if (!profile?.is_platform_admin) {
        await signOut();
        setError("This account is not a super admin.");
        return;
      }
      navigate(from, { replace: true });
    } catch (caught) {
      setError(friendly(caught instanceof Error ? caught.message : "Could not sign you in."));
    } finally {
      setBusy(false);
    }
  }

  const signedInWithoutAccess = Boolean(session && !loading && !isPlatformAdmin);

  return (
    <div className="flex min-h-[100svh] items-center justify-center bg-stone-100 px-4 py-10">
      <main className="w-full max-w-[400px]">
        <div className="mb-5 flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-stone-900 text-xs font-bold text-white">
            LQ
          </span>
          <span className="text-sm font-semibold tracking-tight text-stone-950">LoopQR</span>
          <span className="ml-auto inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-amber-700">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            Super admin
          </span>
        </div>

        <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
          <h1 className="text-2xl font-semibold tracking-tight text-stone-950">Platform sign in</h1>
          <p className="mt-1.5 text-sm leading-6 text-stone-500">
            This area is limited to accounts with the platform-admin flag.
          </p>

          {!isSupabaseConfigured ? (
            <p role="alert" className="mt-4 rounded-lg bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-800">
              Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
            </p>
          ) : null}

          {signedInWithoutAccess ? (
            <div className="mt-4 rounded-lg bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-800">
              You are signed in, but this account is not a super admin.
              <button
                type="button"
                className="ml-1 font-semibold underline"
                onClick={() => void signOut()}
              >
                Sign out
              </button>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="super-email" className="block text-sm font-medium text-stone-800">
                Email
              </label>
              <Input
                id="super-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setError(null);
                }}
                placeholder="admin@loopqr.app"
                className="mt-1.5"
                required
              />
            </div>

            <div>
              <label htmlFor="super-password" className="block text-sm font-medium text-stone-800">
                Password
              </label>
              <Input
                id="super-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setError(null);
                }}
                placeholder="••••••••"
                className="mt-1.5"
                required
              />
            </div>

            <div aria-live="polite">
              {error ? (
                <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2.5 text-xs leading-5 text-rose-700">
                  {error}
                </p>
              ) : null}
            </div>

            <Button
              type="submit"
              size="lg"
              disabled={busy || !isSupabaseConfigured}
              className="h-12 w-full rounded-xl text-sm font-semibold"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="h-4 w-4" aria-hidden="true" />}
              {busy ? "Signing in…" : "Sign in"}
            </Button>
          </form>
        </div>

        <p className="mt-5 text-center text-xs text-stone-400">
          Business owners should use the{" "}
          <a href="/login" className="font-semibold text-stone-600 underline-offset-4 hover:underline">
            normal sign-in
          </a>
          .
        </p>
      </main>
    </div>
  );
}
