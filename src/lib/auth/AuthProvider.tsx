import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";

import type { BusinessSummary, Membership, Profile } from "@/lib/auth/types";
import { supabase, supabaseConfigError } from "@/lib/supabase";

const ACTIVE_BUSINESS_KEY = "loopqr_active_business";

const BUSINESS_COLUMNS =
  "id, slug, name, logo_url, brand_color, business_type, headline, created_at, timezone, sms_enabled, email_enabled, quiet_start, quiet_end, google_place_id, tripadvisor_url, yelp_url, review_platforms, owner_email, owner_notify_low_ratings, staff_pin_changed_at";

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  memberships: Membership[];
  activeMembership: Membership | null;
  loading: boolean;
  isPlatformAdmin: boolean;
  setActiveBusiness: (businessId: string) => void;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function firstBusiness(
  value: BusinessSummary | BusinessSummary[] | null,
): BusinessSummary | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value;
}

function readSavedBusiness(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_BUSINESS_KEY);
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [activeBusinessId, setActiveBusinessId] = useState<string | null>(
    readSavedBusiness,
  );
  const [loading, setLoading] = useState(true);
  const mounted = useRef(true);

  const loadAccount = useCallback(async (nextSession: Session | null) => {
    if (!supabase) {
      setProfile(null);
      setMemberships([]);
      setLoading(false);
      return;
    }

    if (!nextSession?.user) {
      setProfile(null);
      setMemberships([]);
      setLoading(false);
      return;
    }

    const userId = nextSession.user.id;

    const profileResult = await supabase
      .from("profiles")
      .select("id, display_name, is_platform_admin")
      .eq("id", userId)
      .maybeSingle<Profile>();

    const nextProfile: Profile =
      profileResult.data ??
      ({
        id: userId,
        display_name: nextSession.user.email?.split("@")[0] ?? null,
        is_platform_admin: false,
      } satisfies Profile);

    const membershipResult = await supabase
      .from("business_members")
      .select(`id, business_id, role, businesses (${BUSINESS_COLUMNS})`)
      .order("created_at", { ascending: true });

    const nextMemberships: Membership[] = (membershipResult.data ?? [])
      .map((row) => {
        const business = firstBusiness(
          row.businesses as unknown as BusinessSummary | BusinessSummary[] | null,
        );
        if (!business) {
          return null;
        }
        return {
          id: row.id as string,
          business_id: row.business_id as string,
          role: row.role as Membership["role"],
          business,
        };
      })
      .filter((item): item is Membership => item !== null);

    if (nextProfile.is_platform_admin) {
      const allBusinesses = await supabase
        .from("businesses")
        .select(BUSINESS_COLUMNS)
        .order("name", { ascending: true });

      const known = new Set(nextMemberships.map((item) => item.business_id));
      for (const business of (allBusinesses.data ?? []) as BusinessSummary[]) {
        if (!known.has(business.id)) {
          nextMemberships.push({
            id: `platform-${business.id}`,
            business_id: business.id,
            role: "owner",
            business,
            viaPlatformAdmin: true,
          });
        }
      }
    }

    if (!mounted.current) {
      return;
    }

    setProfile(nextProfile);
    setMemberships(nextMemberships);
    setActiveBusinessId((current) => {
      if (current && nextMemberships.some((item) => item.business_id === current)) {
        return current;
      }
      return nextMemberships[0]?.business_id ?? null;
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    mounted.current = true;

    if (!supabase) {
      setLoading(false);
      return () => {
        mounted.current = false;
      };
    }

    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted.current) {
        return;
      }
      setSession(data.session);
      void loadAccount(data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        setSession(nextSession);
        if (
          event === "SIGNED_IN" ||
          event === "SIGNED_OUT" ||
          event === "USER_UPDATED"
        ) {
          void loadAccount(nextSession);
        }
      },
    );

    return () => {
      mounted.current = false;
      listener.subscription.unsubscribe();
    };
  }, [loadAccount]);

  const setActiveBusiness = useCallback((businessId: string) => {
    setActiveBusinessId(businessId);
    try {
      window.localStorage.setItem(ACTIVE_BUSINESS_KEY, businessId);
    } catch {
      // Storage can be blocked in private mode; the in-memory value still works.
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!supabase) {
      return;
    }
    const { data } = await supabase.auth.getSession();
    setSession(data.session);
    await loadAccount(data.session);
  }, [loadAccount]);

  const signOut = useCallback(async () => {
    if (!supabase) {
      return;
    }
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setMemberships([]);
    setActiveBusinessId(null);
  }, []);

  const activeMembership = useMemo(
    () =>
      memberships.find((item) => item.business_id === activeBusinessId) ??
      memberships[0] ??
      null,
    [activeBusinessId, memberships],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      memberships,
      activeMembership,
      loading,
      isPlatformAdmin: profile?.is_platform_admin === true,
      setActiveBusiness,
      refresh,
      signOut,
    }),
    [
      activeMembership,
      loading,
      memberships,
      profile,
      refresh,
      session,
      setActiveBusiness,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }
  return context;
}

export function useRequiredBusiness(): Membership {
  const { activeMembership } = useAuth();
  if (!activeMembership) {
    throw new Error("No active business. Sign in with a business membership.");
  }
  return activeMembership;
}

export { supabaseConfigError };
