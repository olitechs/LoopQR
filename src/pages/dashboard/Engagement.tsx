import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgePercent, CalendarClock, Gift, Inbox, Star, Ticket, TrendingUp } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DashboardCard,
  EmptyState,
  ErrorState,
  LoadingBlock,
  PageHeader,
  SectionHeading,
  formatDateTime,
} from "@/components/dashboard/ui";
import { useAuth } from "@/lib/auth/AuthProvider";
import { listRewardTemplates } from "@/lib/dashboard/api";
import {
  createOffer,
  createRewardCatalog,
  getLoyaltySettings,
  listBookings,
  listGuestReviews,
  listLoyaltyTransactions,
  listOffers,
  listRewardCatalog,
  listServiceRequests,
  listVouchers,
  listWaitlist,
  setOfferActive,
  setRewardCatalogActive,
  updateBookingStatus,
  updateGuestReview,
  updateServiceRequestStatus,
  updateVoucherStatus,
  updateWaitlistStatus,
  upsertLoyaltySettings,
  type LoyaltySettingsRow,
} from "@/lib/dashboard/engagementApi";

const inputCls =
  "h-10 w-full rounded-lg border border-stone-200 bg-white px-3 text-sm text-stone-900 placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400";
const labelCls = "text-xs font-semibold text-stone-600";

const OFFER_KINDS = [
  "welcome", "birthday", "happy_hour", "seasonal", "referral",
  "boutique_discount", "room_upgrade", "free_item", "other",
];

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className={labelCls}>{label}</span>
      <span className="mt-1 block">{children}</span>
    </label>
  );
}

export default function Engagement() {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;
  const queryClient = useQueryClient();

  const settingsQuery = useQuery({
    queryKey: ["engagement", "loyalty-settings", businessId],
    queryFn: () => getLoyaltySettings(businessId as string),
    enabled: Boolean(businessId),
  });
  const catalogQuery = useQuery({
    queryKey: ["engagement", "reward-catalog", businessId],
    queryFn: () => listRewardCatalog(businessId as string),
    enabled: Boolean(businessId),
  });
  const offersQuery = useQuery({
    queryKey: ["engagement", "offers", businessId],
    queryFn: () => listOffers(businessId as string),
    enabled: Boolean(businessId),
  });
  const bookingsQuery = useQuery({
    queryKey: ["engagement", "bookings", businessId],
    queryFn: () => listBookings(businessId as string),
    enabled: Boolean(businessId),
  });
  const waitlistQuery = useQuery({
    queryKey: ["engagement", "waitlist", businessId],
    queryFn: () => listWaitlist(businessId as string),
    enabled: Boolean(businessId),
  });
  const servicesQuery = useQuery({
    queryKey: ["engagement", "services", businessId],
    queryFn: () => listServiceRequests(businessId as string),
    enabled: Boolean(businessId),
  });
  const reviewsQuery = useQuery({
    queryKey: ["engagement", "guest-reviews", businessId],
    queryFn: () => listGuestReviews(businessId as string),
    enabled: Boolean(businessId),
  });
  const vouchersQuery = useQuery({
    queryKey: ["engagement", "vouchers", businessId],
    queryFn: () => listVouchers(businessId as string),
    enabled: Boolean(businessId),
  });
  const transactionsQuery = useQuery({
    queryKey: ["engagement", "transactions", businessId],
    queryFn: () => listLoyaltyTransactions(businessId as string),
    enabled: Boolean(businessId),
  });
  const templatesQuery = useQuery({
    queryKey: ["engagement", "templates", businessId],
    queryFn: () => listRewardTemplates(businessId as string),
    enabled: Boolean(businessId),
  });

  async function run(promise: Promise<unknown>, success: string) {
    try {
      await promise;
      toast.success(success);
      void queryClient.invalidateQueries({ queryKey: ["engagement"] });
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Something went wrong");
    }
  }

  if (!businessId) {
    return (
      <div className="space-y-4">
        <PageHeader title="Engagement" description="Loyalty, offers, bookings and reviews." />
        <DashboardCard>
          <EmptyState icon={Inbox} title="No business selected" description="Choose a business to manage engagement." />
        </DashboardCard>
      </div>
    );
  }

  const isLoading =
    settingsQuery.isLoading || catalogQuery.isLoading || offersQuery.isLoading;
  const loadError = settingsQuery.error ?? catalogQuery.error ?? offersQuery.error;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Engagement"
        description="Loyalty points, offers, reservations, waitlist, hotel services and guest reviews — the tools that bring guests back."
      />

      {isLoading ? <LoadingBlock rows={4} /> : null}
      {!isLoading && loadError ? (
        <DashboardCard>
          <ErrorState
            title="Couldn't load engagement settings"
            description="Make sure the retention migration has been applied, then try again."
            onRetry={() => void queryClient.invalidateQueries({ queryKey: ["engagement"] })}
          />
        </DashboardCard>
      ) : null}

      {!isLoading && !loadError ? (
        <>
          <LoyaltyRulesCard
            businessId={businessId}
            settings={settingsQuery.data ?? null}
            onSave={(input) =>
              run(upsertLoyaltySettings(businessId, input), "Loyalty rules saved")
            }
          />

          <DashboardCard>
            <SectionHeading title="Points rewards" description="What guests can buy with points. Optionally issue a reward template voucher too." />
            <div className="mt-4 space-y-4">
              <RewardCatalogForm
                businessId={businessId}
                templates={(templatesQuery.data ?? []).map((t) => ({ id: t.id, title: t.title }))}
                onCreate={(input) => run(createRewardCatalog(input), "Reward added")}
              />
              {catalogQuery.data?.length ? (
                <ul className="divide-y divide-stone-100">
                  {catalogQuery.data.map((row) => (
                    <li key={row.id} className="flex items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-stone-900">{row.title}</p>
                        <p className="text-xs text-stone-400">{row.points_cost.toLocaleString()} pts{row.active ? "" : " · inactive"}</p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void run(setRewardCatalogActive(row.id, !row.active), row.active ? "Reward deactivated" : "Reward activated")}
                      >
                        {row.active ? "Deactivate" : "Activate"}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={Gift} title="No point rewards yet" description="Add your first reward above." />
              )}
            </div>
          </DashboardCard>

          <DashboardCard>
            <SectionHeading title="Offers" description="Shown in the guest app's offers center. Guests claim once each." />
            <div className="mt-4 space-y-4">
              <OfferForm
                businessId={businessId}
                templates={(templatesQuery.data ?? []).map((t) => ({ id: t.id, title: t.title }))}
                onCreate={(input) => run(createOffer(input), "Offer created")}
              />
              {offersQuery.data?.length ? (
                <ul className="divide-y divide-stone-100">
                  {offersQuery.data.map((offer) => (
                    <li key={offer.id} className="flex items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-stone-900">{offer.title}</p>
                        <p className="text-xs capitalize text-stone-400">
                          {offer.kind.replace(/_/g, " ")}
                          {offer.points_bonus > 0 ? ` · +${offer.points_bonus} pts on claim` : ""}
                          {offer.active ? "" : " · inactive"}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void run(setOfferActive(offer.id, !offer.active), offer.active ? "Offer deactivated" : "Offer activated")}
                      >
                        {offer.active ? "Deactivate" : "Activate"}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={BadgePercent} title="No offers yet" description="Create a welcome or seasonal offer above." />
              )}
            </div>
          </DashboardCard>

          <div className="grid gap-4 xl:grid-cols-2">
            <DashboardCard>
              <SectionHeading title="Reservations" description="Guest table, room and experience bookings." />
              <div className="mt-3">
                {bookingsQuery.isLoading ? (
                  <LoadingBlock rows={2} />
                ) : bookingsQuery.data?.length ? (
                  <ul className="space-y-3">
                    {bookingsQuery.data.slice(0, 15).map((b) => (
                      <li key={b.id} className="rounded-lg border border-stone-100 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-medium capitalize text-stone-900">
                            {b.kind ?? "Booking"} · {b.reservation_date ?? "—"}
                            {b.reservation_time ? ` ${b.reservation_time}` : ""}
                          </p>
                          <select
                            aria-label={`Status for booking ${b.id}`}
                            value={b.status}
                            onChange={(e) => void run(updateBookingStatus(b.id, e.target.value), "Booking updated")}
                            className="h-8 rounded-md border border-stone-200 bg-white px-2 text-xs"
                          >
                            {["new", "contacted", "confirmed", "declined", "cancelled", "completed", "waitlisted"].map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        </div>
                        <p className="mt-1 text-xs text-stone-500">
                          {[b.contact_name, b.party_size ? `${b.party_size} guests` : null, b.seating_area, formatDateTime(b.created_at)].filter(Boolean).join(" · ")}
                        </p>
                        {b.note ? <p className="mt-1 text-xs text-stone-500">“{b.note}”</p> : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState icon={CalendarClock} title="No reservations yet" description="Guest bookings will appear here." />
                )}
              </div>
            </DashboardCard>

            <DashboardCard>
              <SectionHeading title="Waitlist & services" description="Guests waiting for a table, plus hotel service requests." />
              <div className="mt-3 space-y-4">
                {waitlistQuery.data?.length ? (
                  <ul className="space-y-2">
                    {waitlistQuery.data.slice(0, 8).map((w) => (
                      <li key={w.id} className="flex items-center gap-2 rounded-lg border border-stone-100 p-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-stone-900">{w.name} · {w.reservation_date ?? "—"} {w.reservation_time ?? ""}</p>
                          <p className="text-xs text-stone-400">{w.party_size ? `${w.party_size} guests · ` : ""}{w.status}</p>
                        </div>
                        <select
                          aria-label={`Waitlist status for ${w.name}`}
                          value={w.status}
                          onChange={(e) => void run(updateWaitlistStatus(w.id, e.target.value), "Waitlist updated")}
                          className="h-8 rounded-md border border-stone-200 bg-white px-2 text-xs"
                        >
                          {["waiting", "notified", "seated", "cancelled"].map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-stone-500">No waitlist entries.</p>
                )}

                {servicesQuery.data?.length ? (
                  <ul className="space-y-2">
                    {servicesQuery.data.slice(0, 8).map((s) => (
                      <li key={s.id} className="flex items-center gap-2 rounded-lg border border-stone-100 p-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium capitalize text-stone-900">
                            {s.type.replace(/_/g, " ")}
                            {s.room_number ? <span className="text-stone-400"> · {s.room_number}</span> : null}
                          </p>
                          <p className="truncate text-xs text-stone-400">{s.note ?? formatDateTime(s.created_at)}</p>
                        </div>
                        <select
                          aria-label={`Status for service request ${s.type}`}
                          value={s.status}
                          onChange={(e) => void run(updateServiceRequestStatus(s.id, e.target.value), "Request updated")}
                          className="h-8 rounded-md border border-stone-200 bg-white px-2 text-xs"
                        >
                          {["new", "in_progress", "done", "cancelled"].map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-stone-500">No service requests.</p>
                )}
              </div>
            </DashboardCard>
          </div>

          <DashboardCard>
            <SectionHeading title="Guest reviews" description="Respond to reviews — guests see your reply in the app." />
            <div className="mt-3">
              {reviewsQuery.isLoading ? (
                <LoadingBlock rows={2} />
              ) : reviewsQuery.data?.length ? (
                <ul className="space-y-3">
                  {reviewsQuery.data.slice(0, 10).map((review) => {
                    const author = Array.isArray(review.customers)
                      ? review.customers[0]?.first_name
                      : review.customers?.first_name;
                    return (
                      <ReviewRow
                        key={review.id}
                        id={review.id}
                        rating={review.rating}
                        comment={review.comment}
                        author={author ?? "Guest"}
                        status={review.status}
                        response={review.management_response}
                        onSave={(patch) => run(updateGuestReview(review.id, patch), "Review updated")}
                      />
                    );
                  })}
                </ul>
              ) : (
                <EmptyState icon={Star} title="No guest reviews yet" description="Reviews from the guest app will appear here." />
              )}
            </div>
          </DashboardCard>

          <div className="grid gap-4 xl:grid-cols-2">
            <DashboardCard>
              <SectionHeading title="Vouchers" description="Points-redemption vouchers guests show at the counter." />
              <div className="mt-3">
                {vouchersQuery.data?.length ? (
                  <ul className="divide-y divide-stone-100">
                    {vouchersQuery.data.slice(0, 12).map((v) => (
                      <li key={v.id} className="flex items-center gap-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-stone-900">{v.title}</p>
                          <p className="text-xs font-semibold tracking-wide text-stone-500">{v.code} · {v.status}</p>
                        </div>
                        {v.status === "active" ? (
                          <Button size="sm" variant="outline" onClick={() => void run(updateVoucherStatus(v.id, "redeemed"), "Voucher marked redeemed")}>
                            Mark redeemed
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState icon={Ticket} title="No vouchers yet" description="Redeemed points vouchers will appear here." />
                )}
              </div>
            </DashboardCard>

            <DashboardCard>
              <SectionHeading title="Recent points activity" description="Latest earns and redemptions across guests." />
              <div className="mt-3">
                {transactionsQuery.data?.length ? (
                  <ul className="divide-y divide-stone-100">
                    {transactionsQuery.data.slice(0, 12).map((tx) => (
                      <li key={tx.id} className="flex items-center gap-3 py-2">
                        <p className="min-w-0 flex-1 truncate text-sm text-stone-700">
                          {tx.reason.replace(/_/g, " ")}
                          {tx.note ? <span className="text-stone-400"> · {tx.note}</span> : null}
                          <span className="block text-[11px] text-stone-400">{formatDateTime(tx.created_at)}</span>
                        </p>
                        <span className={tx.delta >= 0 ? "font-bold text-emerald-600" : "font-bold text-stone-500"}>
                          {tx.delta >= 0 ? `+${tx.delta}` : tx.delta}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState icon={TrendingUp} title="No points activity yet" description="Order points will appear here once loyalty is on." />
                )}
              </div>
            </DashboardCard>
          </div>
        </>
      ) : null}
    </div>
  );
}

function LoyaltyRulesCard({
  settings,
  onSave,
}: {
  businessId: string;
  settings: LoyaltySettingsRow | null;
  onSave: (input: Omit<LoyaltySettingsRow, "business_id">) => void;
}) {
  const [enabled, setEnabled] = useState(settings?.enabled ?? false);
  const [centsPerPoint, setCentsPerPoint] = useState(String(settings?.cents_per_point ?? 100));
  const [reviewPoints, setReviewPoints] = useState(String(settings?.review_points ?? 0));
  const [birthdayPoints, setBirthdayPoints] = useState(String(settings?.birthday_points ?? 0));
  const [tiers, setTiers] = useState(
    () =>
      settings?.tiers?.length
        ? settings.tiers.map((t) => ({ name: t.name, min: String(t.min_lifetime_points) }))
        : [
            { name: "Bronze", min: "0" },
            { name: "Silver", min: "500" },
            { name: "Gold", min: "2000" },
            { name: "Platinum", min: "5000" },
          ],
  );

  useEffect(() => {
    if (!settings) return;
    setEnabled(settings.enabled);
    setCentsPerPoint(String(settings.cents_per_point));
    setReviewPoints(String(settings.review_points));
    setBirthdayPoints(String(settings.birthday_points));
    if (settings.tiers?.length) {
      setTiers(settings.tiers.map((t) => ({ name: t.name, min: String(t.min_lifetime_points) })));
    }
    // Only sync when a fresh settings row arrives from the server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.business_id, settings?.enabled]);

  function submit(e: FormEvent) {
    e.preventDefault();
    onSave({
      enabled,
      cents_per_point: Math.max(1, Number(centsPerPoint) || 100),
      review_points: Math.max(0, Number(reviewPoints) || 0),
      birthday_points: Math.max(0, Number(birthdayPoints) || 0),
      tiers: tiers
        .filter((t) => t.name.trim())
        .map((t) => ({ name: t.name.trim(), min_lifetime_points: Math.max(0, Number(t.min) || 0) }))
        .sort((a, b) => a.min_lifetime_points - b.min_lifetime_points),
    });
  }

  return (
    <DashboardCard>
      <SectionHeading title="Loyalty rules" description="Points per spend, review bonuses and tier thresholds (by lifetime points earned)." />
      <form onSubmit={submit} className="mt-4 space-y-4">
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-4 w-4 rounded border-stone-300"
            aria-label="Enable loyalty points"
          />
          <span className="text-sm font-medium text-stone-900">Enable points for this business</span>
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Spend per 1 point (minor units)">
            <input type="number" min={1} value={centsPerPoint} onChange={(e) => setCentsPerPoint(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Points per review">
            <input type="number" min={0} value={reviewPoints} onChange={(e) => setReviewPoints(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Birthday points">
            <input type="number" min={0} value={birthdayPoints} onChange={(e) => setBirthdayPoints(e.target.value)} className={inputCls} />
          </Field>
        </div>
        <fieldset>
          <legend className={labelCls}>Tiers (lifetime points)</legend>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-4">
            {tiers.map((tier, i) => (
              <div key={i} className="grid grid-cols-2 gap-2">
                <input
                  aria-label={`Tier ${i + 1} name`}
                  value={tier.name}
                  onChange={(e) => setTiers(tiers.map((t, j) => (j === i ? { ...t, name: e.target.value } : t)))}
                  className={inputCls}
                  placeholder="Name"
                />
                <input
                  aria-label={`Tier ${i + 1} minimum points`}
                  type="number"
                  min={0}
                  value={tier.min}
                  onChange={(e) => setTiers(tiers.map((t, j) => (j === i ? { ...t, min: e.target.value } : t)))}
                  className={inputCls}
                  placeholder="Min pts"
                />
              </div>
            ))}
          </div>
        </fieldset>
        <Button type="submit" size="sm">Save loyalty rules</Button>
      </form>
    </DashboardCard>
  );
}

function RewardCatalogForm({
  businessId,
  templates,
  onCreate,
}: {
  businessId: string;
  templates: Array<{ id: string; title: string }>;
  onCreate: (input: {
    businessId: string;
    title: string;
    description: string | null;
    pointsCost: number;
    templateId: string | null;
  }) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [pointsCost, setPointsCost] = useState("500");
  const [templateId, setTemplateId] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    onCreate({
      businessId,
      title: title.trim(),
      description: description.trim() || null,
      pointsCost: Math.max(1, Number(pointsCost) || 1),
      templateId: templateId || null,
    });
    setTitle("");
    setDescription("");
  }

  return (
    <form onSubmit={submit} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
      <Field label="Reward title">
        <input required value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="Free dessert" />
      </Field>
      <Field label="Description">
        <input value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} placeholder="Optional" />
      </Field>
      <Field label="Points cost">
        <input required type="number" min={1} value={pointsCost} onChange={(e) => setPointsCost(e.target.value)} className={inputCls} />
      </Field>
      <Field label="Reward template (optional)">
        <select value={templateId} onChange={(e) => setTemplateId(e.target.value)} className={inputCls}>
          <option value="">Voucher only</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>{t.title}</option>
          ))}
        </select>
      </Field>
      <div className="flex items-end">
        <Button type="submit" size="sm" className="w-full">Add reward</Button>
      </div>
    </form>
  );
}

function OfferForm({
  businessId,
  templates,
  onCreate,
}: {
  businessId: string;
  templates: Array<{ id: string; title: string }>;
  onCreate: (input: {
    businessId: string;
    kind: string;
    title: string;
    description: string | null;
    pointsBonus: number;
    endsAt: string | null;
    templateId: string | null;
  }) => void;
}) {
  const [kind, setKind] = useState("seasonal");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [pointsBonus, setPointsBonus] = useState("0");
  const [endsAt, setEndsAt] = useState("");
  const [templateId, setTemplateId] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    onCreate({
      businessId,
      kind,
      title: title.trim(),
      description: description.trim() || null,
      pointsBonus: Math.max(0, Number(pointsBonus) || 0),
      endsAt: endsAt ? new Date(endsAt).toISOString() : null,
      templateId: templateId || null,
    });
    setTitle("");
    setDescription("");
  }

  return (
    <form onSubmit={submit} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      <Field label="Kind">
        <select value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls}>
          {OFFER_KINDS.map((k) => (
            <option key={k} value={k}>{k.replace(/_/g, " ")}</option>
          ))}
        </select>
      </Field>
      <Field label="Title">
        <input required value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="Weekend treat" />
      </Field>
      <Field label="Description">
        <input value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} placeholder="Optional" />
      </Field>
      <Field label="Bonus points on claim">
        <input type="number" min={0} value={pointsBonus} onChange={(e) => setPointsBonus(e.target.value)} className={inputCls} />
      </Field>
      <Field label="Ends (optional)">
        <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className={inputCls} />
      </Field>
      <Field label="Reward template (optional)">
        <select value={templateId} onChange={(e) => setTemplateId(e.target.value)} className={inputCls}>
          <option value="">Points / none</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>{t.title}</option>
          ))}
        </select>
      </Field>
      <div className="flex items-end">
        <Button type="submit" size="sm">Create offer</Button>
      </div>
    </form>
  );
}

function ReviewRow({
  rating,
  comment,
  author,
  status,
  response,
  onSave,
}: {
  id: string;
  rating: number;
  comment: string | null;
  author: string;
  status: string;
  response: string | null;
  onSave: (patch: { status?: string; management_response?: string | null }) => void;
}) {
  const [reply, setReply] = useState(response ?? "");
  return (
    <li className="rounded-lg border border-stone-100 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-stone-900">
          {author} · {"★".repeat(rating)}{"☆".repeat(5 - rating)}
        </p>
        <select
          aria-label="Review visibility"
          value={status}
          onChange={(e) => onSave({ status: e.target.value })}
          className="h-8 rounded-md border border-stone-200 bg-white px-2 text-xs"
        >
          <option value="published">published</option>
          <option value="hidden">hidden</option>
        </select>
      </div>
      {comment ? <p className="mt-1 text-sm text-stone-600">“{comment}”</p> : null}
      <div className="mt-2 flex gap-2">
        <input
          value={reply}
          onChange={(e) => setReply(e.target.value.slice(0, 1000))}
          placeholder="Write a response…"
          aria-label="Management response"
          className={inputCls}
        />
        <Button size="sm" variant="outline" onClick={() => onSave({ management_response: reply.trim() || null })}>
          Respond
        </Button>
      </div>
    </li>
  );
}
