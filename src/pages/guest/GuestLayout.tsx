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
      });
      setCart([]);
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
