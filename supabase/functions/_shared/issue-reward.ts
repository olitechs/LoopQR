// Issue a reward for a customer from a template. Used for referral rewards.
const DAY_MS = 24 * 60 * 60 * 1000;
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0,O,1,I,L

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  let raw = words.length >= 2 ? `${words[0][0]}${words[1][0]}` : words.length === 1 ? words[0].slice(0, 2) : "";
  const letters = raw.toUpperCase().replace(/[^A-Z]/g, "");
  return letters.length === 2 ? letters : "LQ";
}

function suffix(length = 4): string {
  const out: string[] = [];
  const buf = new Uint8Array(length * 2);
  while (out.length < length) {
    crypto.getRandomValues(buf);
    for (const b of buf) {
      if (b >= Math.floor(256 / ALPHABET.length) * ALPHABET.length) continue;
      out.push(ALPHABET[b % ALPHABET.length]);
      if (out.length === length) break;
    }
  }
  return out.join("");
}

// deno-lint-ignore no-explicit-any
export async function issueRewardFor(db: any, businessId: string, customerId: string, templateId: string | null, firstName: string): Promise<string | null> {
  if (!templateId) return null;
  const { data: template } = await db.from("reward_templates").select("id, valid_days, title").eq("id", templateId).eq("active", true).maybeSingle();
  if (!template) return null;
  const expiresAt = new Date(Date.now() + (template.valid_days ?? 30) * DAY_MS).toISOString();
  for (let attempt = 0; attempt < 6; attempt++) {
    const { data, error } = await db.from("rewards").insert({
      business_id: businessId,
      customer_id: customerId,
      template_id: template.id,
      code: `${initials(firstName)}-${suffix()}`,
      status: "active",
      issued_at: new Date().toISOString(),
      expires_at: expiresAt,
    }).select("id, code").maybeSingle();
    if (!error && data) return data.id;
    if (error?.code === "23505") continue;
    return null;
  }
  return null;
}
