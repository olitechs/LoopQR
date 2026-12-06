import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Camera, Loader2 } from "lucide-react";
import { toast } from "sonner";

import type { GuestEngagement, GuestNotificationPrefs } from "@/lib/guestEngagement";
import { normalizeHexColor, readableTextColor } from "@/lib/color";

type ActionFn = (
  action: string,
  payload?: Record<string, unknown>,
) => Promise<{ photoUrl?: string }>;

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const LANGUAGES = ["English", "Français", "Deutsch", "Español", "Italiano", "Português", "العربية"];

const inputCls =
  "mt-1.5 h-11 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900 placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400";

function MonthDay({
  idPrefix,
  month,
  day,
  onMonth,
  onDay,
  label,
}: {
  idPrefix: string;
  month: number | null;
  day: number | null;
  onMonth: (v: number | null) => void;
  onDay: (v: number | null) => void;
  label: string;
}) {
  return (
    <fieldset>
      <legend className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
        {label}
      </legend>
      <div className="mt-0 grid grid-cols-2 gap-2">
        <select
          id={`${idPrefix}-month`}
          aria-label={`${label} month`}
          value={month ?? ""}
          onChange={(e) => onMonth(e.target.value ? Number(e.target.value) : null)}
          className={inputCls}
        >
          <option value="">Month</option>
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>{m}</option>
          ))}
        </select>
        <select
          id={`${idPrefix}-day`}
          aria-label={`${label} day`}
          value={day ?? ""}
          onChange={(e) => onDay(e.target.value ? Number(e.target.value) : null)}
          className={inputCls}
        >
          <option value="">Day</option>
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      </div>
    </fieldset>
  );
}

function PrefToggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 rounded-lg"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-stone-900">{label}</span>
        <span className="block text-xs text-stone-400">{hint}</span>
      </span>
      <span
        aria-hidden="true"
        className={
          "relative h-6 w-11 shrink-0 rounded-full transition-colors " +
          (checked ? "bg-stone-900" : "bg-stone-300")
        }
      >
        <span
          className={
            "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all " +
            (checked ? "left-[1.375rem]" : "left-0.5")
          }
        />
      </span>
    </button>
  );
}

export function GuestProfile({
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
  const p = engagement.profile;
  const fileRef = useRef<HTMLInputElement>(null);

  const [firstName, setFirstName] = useState(p.firstName);
  const [email, setEmail] = useState(p.email ?? "");
  const [phone, setPhone] = useState(p.phone ?? "");
  const [language, setLanguage] = useState(p.preferredLanguage ?? "");
  const [dietary, setDietary] = useState(p.dietaryPreferences.join(", "));
  const [allergyNotes, setAllergyNotes] = useState(p.allergyNotes ?? "");
  const [favPlace, setFavPlace] = useState(p.favoriteTableOrRoom ?? "");
  const [orderType, setOrderType] = useState(p.preferredOrderType ?? "");
  const [bMonth, setBMonth] = useState<number | null>(p.birthdayMonth);
  const [bDay, setBDay] = useState<number | null>(p.birthdayDay);
  const [aMonth, setAMonth] = useState<number | null>(p.anniversaryMonth);
  const [aDay, setADay] = useState<number | null>(p.anniversaryDay);
  const [photoUrl, setPhotoUrl] = useState(p.photoUrl);
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [prefs, setPrefs] = useState<GuestNotificationPrefs>(engagement.notificationPrefs);

  async function save(e: FormEvent) {
    e.preventDefault();
    if ((bMonth === null) !== (bDay === null)) {
      toast.error("Birthday needs both month and day.");
      return;
    }
    if ((aMonth === null) !== (aDay === null)) {
      toast.error("Anniversary needs both month and day.");
      return;
    }
    setBusy(true);
    try {
      await runAction("update_profile", {
        firstName: firstName.trim() || undefined,
        email: email.trim() || null,
        phone: phone.trim() || undefined,
        preferredLanguage: language || null,
        dietaryPreferences: dietary.split(",").map((s) => s.trim()).filter(Boolean),
        allergyNotes: allergyNotes.trim() || null,
        favoriteTableOrRoom: favPlace.trim() || null,
        preferredOrderType: orderType || null,
        birthdayMonth: bMonth,
        birthdayDay: bDay,
        anniversaryMonth: aMonth,
        anniversaryDay: aDay,
      });
      toast.success("Profile saved");
    } catch {
      toast.error("Couldn't save your profile. Check the phone format (+2547…).");
    } finally {
      setBusy(false);
    }
  }

  async function onPhotoChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Please choose a JPG, PNG or WebP photo.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error("Photo must be 2 MB or smaller.");
      return;
    }
    setPhotoBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const result = await runAction("upload_photo", { dataUrl });
      if (result.photoUrl) setPhotoUrl(result.photoUrl);
      toast.success("Photo updated");
    } catch {
      toast.error("Couldn't upload your photo.");
    } finally {
      setPhotoBusy(false);
      e.target.value = "";
    }
  }

  async function togglePref(key: keyof GuestNotificationPrefs, value: boolean) {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    try {
      await runAction("update_notification_prefs", {
        orderUpdates: next.orderUpdates,
        offers: next.offers,
        reservationReminders: next.reservationReminders,
        pointsActivity: next.pointsActivity,
        reviewReplies: next.reviewReplies,
      });
    } catch {
      setPrefs(prefs);
      toast.error("Couldn't save that preference.");
    }
  }

  return (
    <div className="space-y-3.5">
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label="Change profile photo"
            className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-stone-100 text-lg font-bold text-stone-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
          >
            {photoUrl ? (
              <img src={photoUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              (firstName.trim()[0] ?? "G").toUpperCase()
            )}
            <span className="absolute bottom-0 right-0 flex h-5 w-5 items-center justify-center rounded-full bg-stone-900 text-white">
              {photoBusy ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <Camera className="h-3 w-3" aria-hidden="true" />
              )}
            </span>
          </button>
          <div>
            <p className="text-sm font-semibold text-stone-950">{firstName || "Guest"}</p>
            <p className="text-xs text-stone-400">Tap the photo to change it</p>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(e) => void onPhotoChange(e)}
            aria-label="Upload a profile photo"
          />
        </div>
      </section>

      <form onSubmit={(e) => void save(e)} className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card">
        <div className="space-y-3">
          <div>
            <label htmlFor="prof-name" className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">Name</label>
            <input id="prof-name" value={firstName} onChange={(e) => setFirstName(e.target.value.slice(0, 80))} className={inputCls} autoComplete="given-name" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="prof-email" className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">Email</label>
              <input id="prof-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} autoComplete="email" placeholder="you@example.com" />
            </div>
            <div>
              <label htmlFor="prof-phone" className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">Phone</label>
              <input id="prof-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} autoComplete="tel" placeholder="+2547…" />
            </div>
          </div>
          <div>
            <label htmlFor="prof-lang" className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">Preferred language</label>
            <select id="prof-lang" value={language} onChange={(e) => setLanguage(e.target.value)} className={inputCls}>
              <option value="">No preference</option>
              {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="prof-diet" className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">Dietary preferences</label>
            <input id="prof-diet" value={dietary} onChange={(e) => setDietary(e.target.value)} className={inputCls} placeholder="vegan, gluten-free, halal…" />
            <p className="mt-1 text-[11px] text-stone-400">Separate with commas — we highlight matching dishes.</p>
          </div>
          <div>
            <label htmlFor="prof-allergy" className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">Allergies</label>
            <textarea id="prof-allergy" value={allergyNotes} onChange={(e) => setAllergyNotes(e.target.value.slice(0, 500))} rows={2} className="mt-1.5 w-full resize-none rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400" placeholder="e.g. peanut allergy — severe" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="prof-place" className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">Favorite table / room</label>
              <input id="prof-place" value={favPlace} onChange={(e) => setFavPlace(e.target.value.slice(0, 80))} className={inputCls} placeholder="Table 12 / Room 204" />
            </div>
            <div>
              <label htmlFor="prof-ordertype" className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">Usual order</label>
              <select id="prof-ordertype" value={orderType} onChange={(e) => setOrderType(e.target.value)} className={inputCls}>
                <option value="">No preference</option>
                <option value="takeaway">Takeaway</option>
                <option value="dine_in">Dine in</option>
                <option value="pickup">Pickup</option>
                <option value="delivery">Delivery</option>
              </select>
            </div>
          </div>
          <MonthDay idPrefix="prof-birthday" label="Birthday" month={bMonth} day={bDay} onMonth={setBMonth} onDay={setBDay} />
          <MonthDay idPrefix="prof-anniversary" label="Anniversary" month={aMonth} day={aDay} onMonth={setAMonth} onDay={setADay} />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
          style={{ backgroundColor: color, color: text }}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          Save profile
        </button>
      </form>

      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card" aria-label="Notification preferences">
        <p className="text-sm font-semibold text-stone-950">Notifications</p>
        <div className="divide-y divide-stone-100">
          <PrefToggle label="Order updates" hint="Received, ready, collected" checked={prefs.orderUpdates} onChange={(v) => void togglePref("orderUpdates", v)} />
          <PrefToggle label="Offers" hint="Member offers and campaigns" checked={prefs.offers} onChange={(v) => void togglePref("offers", v)} />
          <PrefToggle label="Bookings" hint="Confirmations and reminders" checked={prefs.reservationReminders} onChange={(v) => void togglePref("reservationReminders", v)} />
          <PrefToggle label="Points activity" hint="Earned and redeemed points" checked={prefs.pointsActivity} onChange={(v) => void togglePref("pointsActivity", v)} />
          <PrefToggle label="Review replies" hint="When the venue responds" checked={prefs.reviewReplies} onChange={(v) => void togglePref("reviewReplies", v)} />
        </div>
      </section>
    </div>
  );
}
