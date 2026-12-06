import { useState, type FormEvent } from "react";
import {
  AlarmClock,
  CalendarClock,
  ConciergeBell,
  Loader2,
  Sparkles,
  SprayCan,
  UtensilsCrossed,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import type { GuestEngagement } from "@/lib/guestEngagement";
import { formatGuestDate } from "@/lib/guest";
import { normalizeHexColor, readableTextColor } from "@/lib/color";

type ActionFn = (
  action: string,
  payload?: Record<string, unknown>,
) => Promise<unknown>;

const BOOKING_KINDS = [
  { id: "table", label: "Table" },
  { id: "room", label: "Room" },
  { id: "spa", label: "Spa" },
  { id: "gym", label: "Gym" },
  { id: "experience", label: "Experience" },
  { id: "service", label: "Service" },
] as const;

const STATUS_LABEL: Record<string, string> = {
  new: "Pending",
  contacted: "We're on it",
  confirmed: "Confirmed",
  declined: "Declined",
  cancelled: "Cancelled",
  completed: "Completed",
  waitlisted: "Waitlisted",
};

const SERVICES: Array<{ id: string; label: string; icon: LucideIcon }> = [
  { id: "wake_up", label: "Wake-up call", icon: AlarmClock },
  { id: "housekeeping", label: "Housekeeping", icon: SprayCan },
  { id: "concierge", label: "Concierge", icon: ConciergeBell },
  { id: "late_checkout", label: "Late checkout", icon: CalendarClock },
  { id: "room_service", label: "Room service", icon: UtensilsCrossed },
];

const inputCls =
  "mt-1.5 h-11 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900 placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function GuestBookings({
  engagement,
  brandColor,
  runAction,
}: {
  engagement: GuestEngagement;
  brandColor: string;
  runAction: ActionFn;
}) {
  const color = normalizeHexColor(brandColor);
  const text = readableTextColor(color);
  const [kind, setKind] = useState<(typeof BOOKING_KINDS)[number]["id"]>("table");
  const [date, setDate] = useState(todayIso());
  const [time, setTime] = useState("");
  const [partySize, setPartySize] = useState("2");
  const [seatingArea, setSeatingArea] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const [waitTime, setWaitTime] = useState("");
  const [serviceType, setServiceType] = useState("housekeeping");
  const [roomNumber, setRoomNumber] = useState(engagement.profile.favoriteTableOrRoom ?? "");
  const [serviceNote, setServiceNote] = useState("");

  const cancellable = new Set(["new", "contacted", "confirmed"]);
  const upcoming = engagement.bookings.filter(
    (b) => !["cancelled", "declined", "completed"].includes(b.status),
  );
  const past = engagement.bookings.filter((b) =>
    ["cancelled", "declined", "completed"].includes(b.status),
  );
  const showServices = engagement.businessType !== "boutique";

  async function submitReservation(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await runAction("create_reservation", {
        kind,
        date: date || null,
        time: time || null,
        partySize: partySize ? Number(partySize) : null,
        seatingArea: seatingArea || null,
        notes: notes || null,
      });
      toast.success("Booking requested — we'll confirm shortly");
      setTime("");
      setNotes("");
    } catch {
      toast.error("Couldn't send your booking. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function joinWaitlist() {
    try {
      await runAction("join_waitlist", {
        date: date || null,
        time: waitTime || time || null,
        partySize: partySize ? Number(partySize) : null,
      });
      toast.success("You're on the waitlist");
    } catch {
      toast.error("Couldn't join the waitlist.");
    }
  }

  async function sendServiceRequest(e: FormEvent) {
    e.preventDefault();
    try {
      await runAction("create_service_request", {
        type: serviceType,
        roomNumber: roomNumber || null,
        notes: serviceNote || null,
      });
      toast.success("Request sent to the team");
      setServiceNote("");
    } catch {
      toast.error("Couldn't send your request.");
    }
  }

  async function cancelBooking(id: string) {
    try {
      await runAction("cancel_reservation", { id });
      toast.success("Reservation cancelled");
    } catch {
      toast.error("Please contact the team to cancel this one.");
    }
  }

  return (
    <div className="space-y-3.5">
      <form
        onSubmit={(e) => void submitReservation(e)}
        className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card"
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
          Book something
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Booking type">
          {BOOKING_KINDS.map((k) => {
            const active = kind === k.id;
            return (
              <button
                key={k.id}
                type="button"
                aria-pressed={active}
                onClick={() => setKind(k.id)}
                className={
                  "h-9 rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 " +
                  (active
                    ? "border-transparent shadow-sm"
                    : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50")
                }
                style={active ? { backgroundColor: color, color: text } : undefined}
              >
                {k.label}
              </button>
            );
          })}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="book-date" className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">Date</label>
            <input id="book-date" type="date" value={date} min={todayIso()} onChange={(e) => setDate(e.target.value)} className={inputCls} required />
          </div>
          <div>
            <label htmlFor="book-time" className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">Time</label>
            <input id="book-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label htmlFor="book-party" className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">Guests</label>
            <input id="book-party" type="number" min={1} max={50} inputMode="numeric" value={partySize} onChange={(e) => setPartySize(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label htmlFor="book-seating" className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">Seating</label>
            <select id="book-seating" value={seatingArea} onChange={(e) => setSeatingArea(e.target.value)} className={inputCls}>
              <option value="">No preference</option>
              <option value="Indoor">Indoor</option>
              <option value="Outdoor">Outdoor</option>
              <option value="Terrace">Terrace</option>
              <option value="Bar">Bar</option>
              <option value="Window">By the window</option>
            </select>
          </div>
        </div>

        <label htmlFor="book-notes" className="mt-3 block text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
          Special requests
        </label>
        <textarea
          id="book-notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value.slice(0, 500))}
          rows={2}
          placeholder="Occasion, allergies, anything we should know…"
          className="mt-1.5 w-full resize-none rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
        />

        <button
          type="submit"
          disabled={busy}
          className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
          style={{ backgroundColor: color, color: text }}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          Request booking
        </button>
        <p className="mt-2 text-center text-[11px] leading-5 text-stone-400">
          No payment now — the team confirms availability.
        </p>
      </form>

      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card" aria-label="Waitlist">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-stone-950">
          <CalendarClock className="h-4 w-4 text-stone-400" aria-hidden="true" />
          Fully booked at that time?
        </p>
        <p className="mt-0.5 text-xs leading-5 text-stone-500">
          Join the waitlist for {formatGuestDate(date) || "your date"} and we'll let you know if a table opens up.
        </p>
        <div className="mt-2 flex gap-2">
          <input
            type="time"
            value={waitTime}
            onChange={(e) => setWaitTime(e.target.value)}
            aria-label="Waitlist time"
            className="h-10 flex-1 rounded-xl border border-stone-200 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
          />
          <button
            type="button"
            onClick={() => void joinWaitlist()}
            className="h-10 shrink-0 rounded-xl border border-stone-200 bg-white px-4 text-xs font-semibold text-stone-800 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
          >
            Join waitlist
          </button>
        </div>
      </section>

      {showServices ? (
        <form
          onSubmit={(e) => void sendServiceRequest(e)}
          className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card"
        >
          <p className="flex items-center gap-1.5 text-sm font-semibold text-stone-950">
            <Sparkles className="h-4 w-4 text-stone-400" aria-hidden="true" />
            Hotel services
          </p>
          <div className="mt-2 grid grid-cols-3 gap-1.5" role="group" aria-label="Service type">
            {SERVICES.map((s) => {
              const Icon = s.icon;
              const active = serviceType === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setServiceType(s.id)}
                  className={
                    "flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl border px-1 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 " +
                    (active
                      ? "border-transparent shadow-sm"
                      : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50")
                  }
                  style={active ? { backgroundColor: color, color: text } : undefined}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {s.label}
                </button>
              );
            })}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <input
              value={roomNumber}
              onChange={(e) => setRoomNumber(e.target.value.slice(0, 40))}
              placeholder="Room / table no."
              aria-label="Room or table number"
              className="h-10 rounded-xl border border-stone-200 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
            />
            <input
              value={serviceNote}
              onChange={(e) => setServiceNote(e.target.value.slice(0, 500))}
              placeholder="Anything else?"
              aria-label="Service request notes"
              className="h-10 rounded-xl border border-stone-200 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
            />
          </div>
          <button
            type="submit"
            className="mt-2 h-10 w-full rounded-xl border text-xs font-semibold shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
            style={{ backgroundColor: color, color: text, borderColor: "transparent" }}
          >
            Send request
          </button>
        </form>
      ) : null}

      <section aria-label="Your bookings">
        <p className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
          Your bookings
        </p>
        {engagement.bookings.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-5 text-center text-sm text-stone-500 shadow-card">
            No bookings yet — request your first above.
          </div>
        ) : (
          <ul className="space-y-2">
            {[...upcoming, ...past].map((b) => (
              <li key={b.id} className="rounded-2xl border border-stone-200 bg-white p-3 shadow-card">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold capitalize text-stone-950">
                    {b.kind}
                    <span className="ml-2 font-normal text-stone-400">
                      {formatGuestDate(b.date)}{b.time ? ` · ${b.time}` : ""}
                    </span>
                  </p>
                  <span className="shrink-0 rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-bold text-stone-700">
                    {STATUS_LABEL[b.status] ?? b.status}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-stone-500">
                  {[b.partySize ? `${b.partySize} guests` : null, b.seatingArea, b.notes]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </p>
                {cancellable.has(b.status) ? (
                  <button
                    type="button"
                    onClick={() => void cancelBooking(b.id)}
                    className="mt-2 inline-flex h-8 items-center gap-1 rounded-lg border border-stone-200 px-2.5 text-[11px] font-semibold text-stone-600 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Cancel booking
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
