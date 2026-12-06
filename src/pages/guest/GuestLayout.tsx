import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import {
  Outlet,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import { toast } from "sonner";

import { GuestBottomNav } from "@/components/guest/GuestBottomNav";
import { GuestHeader } from "@/components/guest/GuestHeader";
import { normalizeHexColor } from "@/lib/color";
import {
  GuestApiError,
  buildOrderNote,
  buildWhatsAppHref,
  buildWhatsAppOrderText,
  createGuestSessionId,
  fetchGuestCatalog,
  fetchGuestDashboard,
  formatMemberSince,
  guestTabPath,
  orderTotal,
  submitGuestOrder,
  type GuestCatalog,
  type GuestCatalogItem,
  type GuestDashboardData,
  type GuestOrderLine,
  type GuestOrderReceipt,
  type GuestOrderType,
  type GuestTab,
} from "@/lib/guest";
import {
  fetchGuestEngagement,
  postGuestAction,
  trackedOrderToCartLines,
  type GuestActionResult,
  type GuestEngagement,
  type GuestFavorite,
  type GuestTrackedOrder,
} from "@/lib/guestEngagement";
import { useSound } from "@/lib/sound";

export type GuestContextValue = {
  token: string;
  data: GuestDashboardData;
  brandColor: string;
  catalog: GuestCatalog | null;
  catalogLoading: boolean;
  catalogError: string | null;
  reloadCatalog: () => void;
  cart: GuestOrderLine[];
  cartQtyById: Record<string, number>;
  cartCount: number;
  addItem: (item: GuestCatalogItem) => void;
  setQty: (itemId: string, qty: number) => void;
  orderType: GuestOrderType;
  setOrderType: (value: GuestOrderType) => void;
  name: string;
  setName: (value: string) => void;
  note: string;
  setNote: (value: string) => void;
  submitting: boolean;
  orderError: string | null;
  receipt: GuestOrderReceipt | null;
  submitOrder: () => void;
  shareWhatsApp: () => void;
  dismissReceipt: () => void;
  sessionId: string;
  navigateTab: (tab: GuestTab) => void;
  engagement: GuestEngagement | null;
  engagementLoading: boolean;
  reloadEngagement: () => void;
  runEngagementAction: (
    action: string,
    payload?: Record<string, unknown>,
  ) => Promise<GuestActionResult>;
  favoritesById: Record<string, GuestFavorite>;
  toggleFavorite: (item: GuestCatalogItem) => void;
  reorderOrder: (order: GuestTrackedOrder) => void;
  unreadCount: number;
};

const GuestContext = createContext<GuestContextValue | null>(null);

export function useGuest(): GuestContextValue {
  const value = useContext(GuestContext);
  if (!value) {
    throw new Error("useGuest must be used inside GuestLayout");
  }
  return value;
}

function tabFromPath(pathname: string): GuestTab {
  if (/\/menu\/?$/.test(pathname)) return "menu";
  if (/\/order\/?$/.test(pathname)) return "order";
  if (/\/concierge\/?$/.test(pathname)) return "ai";
  if (/\/card\/?$/.test(pathname)) return "card";
  if (/\/book\/?$/.test(pathname)) return "book";
  if (/\/offers\/?$/.test(pathname)) return "offers";
  if (/\/profile\/?$/.test(pathname)) return "profile";
  if (/\/notifications\/?$/.test(pathname)) return "notifications";
  return "home";
}

export default function GuestLayout() {
  const { token = "" } = useParams<{ token: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { play } = useSound();

  const [data, setData] = useState<GuestDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);

  const [catalog, setCatalog] = useState<GuestCatalog | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [cart, setCart] = useState<GuestOrderLine[]>([]);
  const [orderType, setOrderType] = useState<GuestOrderType>("takeaway");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<GuestOrderReceipt | null>(null);
  const [sessionId] = useState(createGuestSessionId);
  const [engagement, setEngagement] = useState<GuestEngagement | null>(null);
  const [engagementLoading, setEngagementLoading] = useState(false);

  const activeTab = tabFromPath(location.pathname);

  useEffect(() => {
    if (!token) {
      setError("This loyalty card link is missing its token.");
      setErrorStatus(400);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setData(null);
    setError(null);
    setErrorStatus(null);

    fetchGuestDashboard(token, controller.signal)
      .then((dashboard) => {
        if (controller.signal.aborted) return;
        setData(dashboard);
        setName(dashboard.customer.firstName);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        const apiError = caught instanceof GuestApiError ? caught : null;
        setErrorStatus(apiError?.status ?? null);
        setError(
          apiError?.message ??
            "Could not load your loyalty card. Please try again.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [token]);

  const loadCatalog = useCallback(
    async (businessSlug: string, signal?: AbortSignal) => {
      setCatalogLoading(true);
      setCatalogError(null);
      try {
        const next = await fetchGuestCatalog(businessSlug, signal);
        if (signal?.aborted) return;
        setCatalog(next);
      } catch (caught) {
        if (signal?.aborted) return;
        setCatalog(null);
        setCatalogError(
          caught instanceof Error
            ? caught.message
            : "Could not load the menu right now.",
        );
      } finally {
        if (!signal?.aborted) setCatalogLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    const businessSlug = data?.business.slug;
    if (!businessSlug) return;
    const controller = new AbortController();
    void loadCatalog(businessSlug, controller.signal);
    return () => controller.abort();
  }, [data?.business.slug, loadCatalog]);

  const loadEngagement = useCallback(async () => {
    if (!token) return;
    setEngagementLoading(true);
    try {
      const next = await fetchGuestEngagement(token);
      setEngagement(next);
    } catch {
      // Engagement extras are optional: screens degrade to empty states.
      setEngagement(null);
    } finally {
      setEngagementLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadEngagement();
  }, [loadEngagement]);

  // While an order is in flight, poll so its status card stays live.
  const hasActiveOrder = Boolean(engagement?.activeOrder);
  useEffect(() => {
    if (!hasActiveOrder) return;
    const id = window.setInterval(() => {
      void loadEngagement();
    }, 20000);
    return () => window.clearInterval(id);
  }, [hasActiveOrder, loadEngagement]);

  const runEngagementAction = useCallback(
    async (action: string, payload: Record<string, unknown> = {}) => {
      const result = await postGuestAction(token, action, payload);
      void loadEngagement();
      return result;
    },
    [loadEngagement, token],
  );

  const favoritesById = useMemo<Record<string, GuestFavorite>>(
    () =>
      Object.fromEntries(
        (engagement?.favorites ?? []).map((f) => [f.itemId, f]),
      ) as Record<string, GuestFavorite>,
    [engagement],
  );

  function toggleFavorite(item: GuestCatalogItem) {
    const isFav = Boolean(favoritesById[item.id]);
    setEngagement((prev) =>
      prev
        ? {
            ...prev,
            favorites: isFav
              ? prev.favorites.filter((f) => f.itemId !== item.id)
              : [
                  ...prev.favorites,
                  {
                    itemId: item.id,
                    alertRestock: false,
                    alertPriceDrop: false,
                    priceAtSaveCents: item.price_cents,
                  },
                ],
          }
        : prev,
    );
    void runEngagementAction("toggle_favorite", {
      itemId: item.id,
      favorite: !isFav,
    }).catch(() => {
      toast.error("Couldn't update your favorites.");
      void loadEngagement();
    });
  }

  function reorderOrder(order: GuestTrackedOrder) {
    const lines = trackedOrderToCartLines(order);
    if (lines.length === 0) {
      toast.error("That order has no items left to reorder.");
      return;
    }
    const catalogById = new Map((catalog?.items ?? []).map((i) => [i.id, i]));
    const merged = new Map<string, GuestOrderLine>();
    for (const line of lines) {
      const fresh = catalogById.get(line.item_id);
      const base: GuestOrderLine = fresh
        ? {
            item_id: fresh.id,
            name: fresh.name,
            qty: line.qty,
            price_cents: fresh.price_cents,
            currency: fresh.currency,
          }
        : line;
      const existing = merged.get(base.item_id);
      merged.set(
        base.item_id,
        existing
          ? { ...existing, qty: Math.min(99, existing.qty + base.qty) }
          : base,
      );
    }
    setReceipt(null);
    setOrderError(null);
    setCart([...merged.values()]);
    play("tap");
    toast.success("Order added to your basket");
    navigateTab("order");
  }

  useEffect(() => {
    if (!data) return;
    const previousTitle = document.title;
    document.title = `${data.customer.firstName}'s card - ${data.business.name}`;

    let meta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "robots";
      document.head.appendChild(meta);
    }
    meta.content = "noindex, nofollow";

    return () => {
      document.title = previousTitle;
    };
  }, [data]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [location.pathname]);

  const cartQtyById = useMemo<Record<string, number>>(
    () =>
      Object.fromEntries(
        cart.map((line) => [line.item_id, line.qty]),
      ) as Record<string, number>,
    [cart],
  );
  const cartCount = useMemo(
    () => cart.reduce((total, line) => total + line.qty, 0),
    [cart],
  );

  const navigateTab = useCallback(
    (tab: GuestTab) => {
      navigate(guestTabPath(token, tab));
    },
    [navigate, token],
  );

  function addItem(item: GuestCatalogItem) {
    if (catalog && catalog.allow_ordering === false) {
      toast.error("Online ordering is turned off for this business.");
      return;
    }
    play("tap");
    setReceipt(null);
    setOrderError(null);
    setCart((current) => {
      const existing = current.find((line) => line.item_id === item.id);
      if (existing) {
        return current.map((line) =>
          line.item_id === item.id
            ? { ...line, qty: Math.min(99, line.qty + 1) }
            : line,
        );
      }
      return [
        ...current,
        {
          item_id: item.id,
          name: item.name,
          qty: 1,
          price_cents: item.price_cents,
          currency: item.currency,
        },
      ];
    });
    toast.success(`${item.name} added`, { duration: 1500 });
  }

  function setQty(itemId: string, qty: number) {
    setCart((current) =>
      current.flatMap((line) =>
        line.item_id === itemId
          ? qty <= 0
            ? []
            : [{ ...line, qty: Math.min(99, qty) }]
          : [line],
      ),
    );
  }

  async function handleSubmit() {
    if (!data || cart.length === 0 || submitting) return;
    setSubmitting(true);
    setOrderError(null);

    const orderNote = buildOrderNote({ name, orderType, note });
    try {
      const result = await submitGuestOrder({
        businessSlug: data.business.slug,
        sessionId,
        lines: cart,
        note: orderNote,
        customerName: name,
        orderType,
        customerToken: token,
      });
      const fallbackTotal = orderTotal(cart);
      setReceipt({
        businessName: data.business.name,
        orderType,
        name: name.trim(),
        lines: cart,
        totalCents:
          typeof result.total_cents === "number"
            ? result.total_cents
            : fallbackTotal.totalCents,
        currency: result.currency || fallbackTotal.currency,
        note: note.trim(),
        whatsappUrl: result.whatsapp_url ?? null,
        pointsAwarded:
          typeof result.points_awarded === "number" ? result.points_awarded : undefined,
      });
      setCart([]);
      window.setTimeout(() => void loadEngagement(), 600);
      setNote("");
      play("success");
      toast.success("Order sent to the team");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (caught) {
      setOrderError(
        caught instanceof Error
          ? caught.message
          : "Couldn't send your order. Please try again.",
      );
      play("error");
    } finally {
      setSubmitting(false);
    }
  }

  function handleShareWhatsApp() {
    if (!receipt) return;
    const text = buildWhatsAppOrderText(receipt);
    const href =
      receipt.whatsappUrl ||
      buildWhatsAppHref(catalog?.whatsapp_number, text);
    window.open(href, "_blank", "noopener,noreferrer");
  }

  if (loading) {
    return (
      <div className="flex min-h-[100svh] items-center justify-center bg-stone-50">
        <div className="text-center">
          <div
            className="mx-auto h-8 w-8 rounded-full border-2 border-stone-300 border-t-stone-800"
            role="status"
            aria-label="Loading your card"
          />
          <p className="mt-3 text-sm text-stone-500">Loading your card…</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    const isMissingCard =
      errorStatus === 404 || errorStatus === 401 || errorStatus === 400;
    return (
      <div className="flex min-h-[100svh] flex-col items-center justify-center gap-3 bg-stone-50 px-6 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-500">
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
        </span>
        <p className="text-base font-semibold text-stone-950">
          {isMissingCard ? "Card not found" : "We couldn't load your card"}
        </p>
        <p className="max-w-xs text-sm leading-6 text-stone-500">
          {isMissingCard
            ? "This loyalty card link has expired or is invalid. Scan the QR code at the venue to get a new one."
            : error ?? "Please check your connection and try again."}
        </p>
        {!isMissingCard ? (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-2 inline-flex h-11 items-center gap-2 rounded-xl bg-stone-900 px-4 text-sm font-semibold text-white hover:bg-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Try again
          </button>
        ) : null}
      </div>
    );
  }

  const { customer, business } = data;
  const brandColor = normalizeHexColor(business.brand_color);

  const header = (() => {
    switch (activeTab) {
      case "menu":
        return {
          title: "Menu",
          subtitle: "Browse what's available today.",
          eyebrow: business.name,
        };
      case "order":
        return {
          title: orderType === "dine-in" ? "Dine-in order" : "Takeaway order",
          subtitle: "Send your order straight to the team.",
          eyebrow: business.name,
        };
      case "ai":
        return {
          title: "AI concierge",
          subtitle: "Ask about the menu, ingredients, or what's popular.",
          eyebrow: business.name,
        };
      case "card":
        return {
          title: `${customer.firstName}'s card`,
          subtitle: `Your loyalty card at ${business.name}.`,
          eyebrow: "Your loyalty card",
        };
      case "book":
        return {
          title: "Bookings",
          subtitle: "Reserve a table or request a service.",
          eyebrow: business.name,
        };
      case "offers":
        return {
          title: "Offers",
          subtitle: "Rewards and treats picked for you.",
          eyebrow: business.name,
        };
      case "profile":
        return {
          title: "Your profile",
          subtitle: "Preferences that speed up every visit.",
          eyebrow: business.name,
        };
      case "notifications":
        return {
          title: "Notifications",
          subtitle: "Order, booking and loyalty updates.",
          eyebrow: business.name,
        };
      case "home":
      default:
        return {
          title: `Welcome back, ${customer.firstName}`,
          subtitle: `Visit ${customer.visitCount} · member since ${formatMemberSince(
            customer.memberSince,
          )}`,
          eyebrow: business.name,
        };
    }
  })();

  const context: GuestContextValue = {
    token,
    data,
    brandColor,
    catalog,
    catalogLoading,
    catalogError,
    reloadCatalog: () => {
      if (data) void loadCatalog(data.business.slug);
    },
    cart,
    cartQtyById,
    cartCount,
    addItem,
    setQty,
    orderType,
    setOrderType,
    name,
    setName,
    note,
    setNote,
    submitting,
    orderError,
    receipt,
    submitOrder: () => void handleSubmit(),
    shareWhatsApp: handleShareWhatsApp,
    dismissReceipt: () => {
      setReceipt(null);
      setOrderError(null);
      navigateTab("menu");
    },
    sessionId,
    navigateTab,
    engagement,
    engagementLoading,
    reloadEngagement: () => void loadEngagement(),
    runEngagementAction,
    favoritesById,
    toggleFavorite,
    reorderOrder,
    unreadCount: engagement?.unreadCount ?? 0,
  };

  return (
    <GuestContext.Provider value={context}>
      <div className="min-h-[100svh] bg-stone-100">
        <div className="mx-auto flex min-h-[100svh] w-full max-w-md flex-col bg-stone-50 sm:shadow-phone">
          <GuestHeader
            business={business}
            title={header.title}
            subtitle={header.subtitle}
            eyebrow={header.eyebrow}
            unreadCount={engagement?.unreadCount ?? 0}
            onNotifications={() => navigate(guestTabPath(token, "notifications"))}
            onProfile={() => navigate(guestTabPath(token, "profile"))}
            profileFirstName={engagement?.profile.firstName ?? customer.firstName}
            profilePhotoUrl={engagement?.profile.photoUrl ?? null}
          />

          <main className="flex-1 px-4 pb-28 pt-4">
            <Outlet />
          </main>

          <GuestBottomNav
            token={token}
            active={activeTab}
            brandColor={business.brand_color}
            cartCount={cartCount}
          />
        </div>
      </div>
    </GuestContext.Provider>
  );
}
