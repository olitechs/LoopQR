import { createServiceRoleClient, supabaseAnonKey, supabaseUrl } from "../_shared/service-role.ts";
import { getAuthUserId, isBusinessMember } from "../_shared/member-auth.ts";
import { assertEntitlement } from "../_shared/entitlements.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const userId = await getAuthUserId(req.headers.get("Authorization"), supabaseUrl(), supabaseAnonKey());
    if (!userId) return json({ error: "unauthorized" }, 401);
    const input = await req.json();
    const businessId = String(input?.business_id ?? "").trim();
    if (!businessId) return json({ error: "missing_business" }, 400);
    const db = createServiceRoleClient();
    if (!(await isBusinessMember(db, userId, businessId))) return json({ error: "forbidden" }, 403);
    const gate = await assertEntitlement(db, businessId, "ai_assistant");
    if (!gate.allowed) return json({ error: "feature_locked", message: gate.locked_label ?? "Available on Growth" }, 403);
    let source = String(input?.text ?? "");
    if (input?.file?.kind === "csv" && typeof input.file.data === "string") {
      try { source = new TextDecoder().decode(Uint8Array.from(atob(input.file.data), c => c.charCodeAt(0))); } catch { source = input.file.data; }
    }
    const rows = input?.file?.kind === "csv" ? csvRows(source) : source.split(/\r?\n/).filter((line: string) => line.trim()).map((line: string) => {
      const parts = line.split("|").map((v: string) => v.trim());
      return { name: parts[0] ?? "", description: parts[1] ?? "", price: parts[2] ?? "", category: parts[3] ?? "" };
    });
    const preview = rows.map((row: any, index: number) => normalize(row, index)).filter(Boolean).slice(0, 500);
    if (!preview.length) return json({ error: "no_items", message: "Use one item per line as Name | Description | Price | Category, or upload CSV with a name column." }, 400);
    return json({ preview, count: preview.length, saved: false });
  } catch {
    return json({ error: "parse_failed", message: "Could not read this catalog. Use plain text or a CSV file." }, 400);
  }
});
function csvRows(value: string): Record<string,string>[] {
  const lines = value.split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 2) return [];
  const split = (line: string) => { const out: string[]=[]; let cell=""; let quoted=false; for(let i=0;i<line.length;i++){const c=line[i]; if(c==='"'&&line[i+1]==='"'&&quoted){cell+='"';i++;} else if(c==='"') quoted=!quoted; else if(c===","&&!quoted){out.push(cell.trim());cell="";} else cell+=c;} out.push(cell.trim()); return out; };
  const headers=split(lines[0]).map(v=>v.toLowerCase().replace(/[^a-z0-9]+/g,"_"));
  return lines.slice(1).map(line=>Object.fromEntries(headers.map((h,i)=>[h,split(line)[i]??""])));
}
function normalize(row: Record<string,string>, index: number) {
  const name=String(row.name??row.item??row.product??row.service??"").trim();
  if(!name) return null;
  const raw=String(row.price??row.price_cents??row.amount??"").replace(/[^0-9.]/g,"");
  const amount=raw?Number(raw):NaN;
  return { category:row.category?.trim()||null, name:name.slice(0,200), description:row.description?.trim()||null, price_cents:Number.isFinite(amount)?Math.round(row.price_cents?amount:amount*100):null, currency:(row.currency?.trim()||"USD").toUpperCase(), tags:(row.tags??"").split(/[;,]/).map(v=>v.trim()).filter(Boolean), allergens:(row.allergens??"").split(/[;,]/).map(v=>v.trim()).filter(Boolean), duration_minutes:row.duration_minutes?Math.max(0,Math.round(Number(row.duration_minutes)||0)):null, available:!["false","no","0","unavailable"].includes((row.available??"").toLowerCase()), sort_order:index };
}
function json(value: unknown, status=200) { return new Response(JSON.stringify(value), { status, headers: { ...CORS, "Content-Type": "application/json" } }); }
