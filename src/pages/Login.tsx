import { useEffect, useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Loader2, Mail } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useSound } from "@/lib/sound";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";

type Mode = "sign-in" | "sign-up";

const AUTH_REDIRECT_BASE = (
  import.meta.env.VITE_SITE_URL?.trim() || "https://loopqrs.vercel.app"
).replace(/\/+$/, "");

function friendlyAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login")) {
    return "That email and password don't match. Check them and try again.";
  }
  if (lower.includes("email not confirmed")) {
    return "Check your email and confirm your address first.";
  }
  if (lower.includes("already registered")) {
    return "An account already exists for that email. Sign in instead.";
  }
  if (lower.includes("rate limit")) {
    return "Too many attempts. Wait a minute and try again.";
  }
  return message;
}

export default function Login() {
  const { session, loading } = useAuth();
  const { play } = useSound();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo =
    (location.state as { from?: string } | null)?.from ?? "/dashboard";

  const [mode, setMode] = useState<Mode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Sign in · LoopQR";
  }, []);

  if (!loading && session) {
    return <Navigate to={redirectTo} replace />;
  }

  async function handlePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) {
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError("Enter your email and password.");
      return;
    }

    setBusy(true);
    setError(null);
    setMessage(null);
    play("tap");

    try {
      if (mode === "sign-up") {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: `${AUTH_REDIRECT_BASE}/dashboard`,
          },
        });
        if (signUpError) {
          throw signUpError;
        }
        if (data.session) {
          navigate(redirectTo, { replace: true });
        } else {
          setMessage(
            "Check your email to confirm your account, then come back and sign in.",
          );
        }
      } else {
        const { error: signInError } =
          await supabase.auth.signInWithPassword({
            email: trimmedEmail,
            password,
          });
        if (signInError) {
          throw signInError;
        }
        navigate(redirectTo, { replace: true });
      }
    } catch (caught) {
      setError(
        friendlyAuthError(
          caught instanceof Error ? caught.message : "Could not sign you in.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleMagicLink() {
    if (!supabase || busy) {
      return;
    }
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Enter your email first so we can send the link.");
      return;
    }

    setBusy(true);
    setError(null);
    setMessage(null);
    play("tap");

    try {
      const { error: linkError } = await supabase.auth.signInWithOtp({
        email: trimmedEmail,
        options: {
          emailRedirectTo: `${AUTH_REDIRECT_BASE}${redirectTo.startsWith("/") ? redirectTo : "/dashboard"}`,
          shouldCreateUser: false,
        },
      });
      if (linkError) {
        throw linkError;
      }
      setMessage("Check your inbox. The link signs you in on this device.");
    } catch (caught) {
      setError(
        friendlyAuthError(
          caught instanceof Error
            ? caught.message
            : "Could not send the sign-in link.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-[100svh] items-center justify-center bg-stone-100 px-4 py-10">
      <main className="w-full max-w-[420px]">
        <div className="mb-5 flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-stone-900 text-xs font-bold text-white">
            LQ
          </span>
          <span className="text-sm font-semibold tracking-tight text-stone-950">
            LoopQR
          </span>
        </div>

        <div className="rounded-card border border-stone-200 bg-white p-6 shadow-card sm:p-7">
          <h1 className="text-2xl font-semibold tracking-tight text-stone-950">
            {mode === "sign-in" ? "Sign in" : "Create an account"}
          </h1>
          <p className="mt-1.5 text-sm leading-6 text-stone-500">
            {mode === "sign-in"
              ? "Use your business account to open the dashboard."
              : "Create an account, then ask the owner to add you to the business."}
          </p>

          {!isSupabaseConfigured ? (
            <p
              role="alert"
              className="mt-4 rounded-control border border-warning-soft bg-warning-soft px-3 py-2.5 text-xs leading-5 text-warning"
            >
              Supabase is not configured. Add VITE_SUPABASE_URL and
              VITE_SUPABASE_ANON_KEY, then restart the dev server.
            </p>
          ) : null}

          <form onSubmit={handlePassword} className="mt-6 space-y-4" noValidate>
            <div>
              <label
                htmlFor="login-email"
                className="block text-sm font-medium text-stone-800"
              >
                Email
              </label>
              <Input
                id="login-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setError(null);
                }}
                placeholder="you@business.com"
                className="mt-1.5"
                required
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-stone-800"
              >
                Password
              </label>
              <Input
                id="login-password"
                type="password"
                autoComplete={
                  mode === "sign-in" ? "current-password" : "new-password"
                }
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setError(null);
                }}
                placeholder="At least 8 characters"
                className="mt-1.5"
                minLength={8}
                required
              />
            </div>

            <div aria-live="polite">
              {error ? (
                <p
                  role="alert"
                  className="rounded-control bg-danger-soft px-3 py-2.5 text-xs leading-5 text-danger"
                >
                  {error}
                </p>
              ) : null}
              {message ? (
                <p className="rounded-control bg-success-soft px-3 py-2.5 text-xs leading-5 text-success">
                  {message}
                </p>
              ) : null}
            </div>

            <Button
              type="submit"
              size="lg"
              disabled={busy || !isSupabaseConfigured}
              className="h-12 w-full rounded-control text-sm font-semibold"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 " aria-hidden="true" />
              ) : (
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              )}
              {mode === "sign-in" ? "Sign in" : "Create account"}
            </Button>
          </form>

          <div className="my-5 flex items-center gap-3">
            <span className="h-px flex-1 bg-stone-200" />
            <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-stone-400">
              or
            </span>
            <span className="h-px flex-1 bg-stone-200" />
          </div>

          <Button
            type="button"
            variant="outline"
            className="h-12 w-full gap-2 rounded-control bg-white text-sm"
            onClick={() => void handleMagicLink()}
            disabled={busy || !isSupabaseConfigured}
          >
            <Mail className="h-4 w-4" aria-hidden="true" />
            Email me a sign-in link
          </Button>

          <p className="mt-5 text-center text-xs text-stone-500">
            {mode === "sign-in" ? (
              <>
                New here?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setMode("sign-up");
                    setError(null);
                    setMessage(null);
                  }}
                  className="rounded px-0.5 py-1 font-semibold text-stone-800 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setMode("sign-in");
                    setError(null);
                    setMessage(null);
                  }}
                  className="rounded px-0.5 py-1 font-semibold text-stone-800 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                >
                  Sign in
                </button>
              </>
            )}
          </p>
          <p className="mt-4 text-center text-xs text-stone-500">
            Platform administrator?{" "}
            <a href="/super/login" className="font-semibold text-stone-700 underline-offset-4 hover:underline">
              Sign in to platform admin
            </a>
          </p>
        </div>

        <p className="mt-5 text-center text-xs leading-5 text-stone-400">
          Staff can open their reward scanner from the business QR page without
          a dashboard account.
        </p>
      </main>
    </div>
  );
}
