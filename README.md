<div align="center">
 
<br/>
 
# LoopQR
 
**Turn every scan into a reason to come back.**
 
A QR-powered customer loyalty and repeat-visit platform for restaurants, boutiques, and service businesses — no app download required.
 
<br/>
 
[![Live Demo](https://img.shields.io/badge/Live%20Demo-loopqr--alpha.vercel.app-6366f1?style=for-the-badge&logo=vercel&logoColor=white)](https://loopqr-alpha.vercel.app)
&nbsp;
[![Status](https://img.shields.io/badge/Status-Active%20Development-f59e0b?style=for-the-badge)](https://github.com/olitechs/LoopQR)
 
<br/>
 
![React](https://img.shields.io/badge/React_18-20232a?style=flat-square&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript_5-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite_6-646cff?style=flat-square&logo=vite&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-3ecf8e?style=flat-square&logo=supabase&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06b6d4?style=flat-square&logo=tailwindcss&logoColor=white)
 
<br/>
 
</div>
 
---
 
## What is LoopQR?
 
LoopQR is a **multi-tenant QR loyalty platform**. Each business gets branded QR codes they place on tables, receipts, or signage. Guests scan, land on a mobile-first page, share their details once with consent, and receive a unique digital reward card instantly.
 
When the guest returns, staff redeem the reward via a secure PIN flow. The platform tracks visits, queues retention messages, and runs automated win-back and reminder campaigns — all scoped per business.
 
> **Development status:** Phases 1–5 are implemented. Messaging is simulation-only (`mock` mode). The `/admin/qr` page has no authentication yet. This is not production-ready for live customer campaigns.
 
---
 
## At a Glance
 
| Capability | Description |
|---|---|
| 🎨 **Branded landing pages** | Each business has its own public page and QR labels |
| 📋 **Customer capture** | Validates details and records consent |
| 🎁 **Digital rewards** | Issues a unique reward code with a shareable card |
| 🔑 **Staff redemption** | PIN-protected, one-time redemption per reward |
| 📨 **Message queue** | Stores welcome, reminder, and win-back messages |
| ⏱ **Retention automations** | Generates reward reminders and inactive-customer campaigns |
| 🛡 **Test safeguards** | Mock-only sender, allowlist, consent checks, duplicate prevention |
 
---
 
## How It Works
 
### 1 — Guest: Scan → Register → Reward
 
```mermaid
flowchart TD
    A([Customer scans QR code]) --> B[Branded business landing page]
    B --> C[Taps 'Claim my reward']
    C --> D[/Submits name · phone · consent/]
    D --> E{Valid details?}
    E -- No --> F[Inline validation feedback]
    F --> D
    E -- Yes --> G[[register-customer Edge Function]]
    G --> H{Existing customer?}
    H -- Yes --> I[Update visit details]
    I --> J[Return most recent active reward]
    H -- No --> K[Create customer record]
    K --> L[Issue one welcome reward]
    L --> M[Queue welcome message]
    J --> N([Show digital reward card])
    M --> N
 
    style A fill:#6366f1,color:#fff,stroke:none
    style N fill:#10b981,color:#fff,stroke:none
    style G fill:#3ecf8e,color:#fff,stroke:none
```
 
### 2 — Staff: Verify → Redeem
 
```mermaid
flowchart TD
    A([Staff opens /staff/redeem/:slug]) --> B[Enter 4–8 digit PIN]
    B --> C{PIN correct?}
    C -- No --> D[Show error · rate-limit 5 fails/15 min]
    D --> B
    C -- Yes --> E[Scan reward QR or type code]
    E --> F[[redeem-reward Edge Function]]
    F --> G{Valid for this business\nand active?}
    G -- No --> H([Show error state: invalid · expired · redeemed])
    G -- Yes --> I[Confirmation card]
    I --> J[Tap 'Mark as redeemed']
    J --> K[Atomic status update]
    K --> L[Increment visit_count]
    L --> M([✓ Redeemed — show 'Next customer'])
 
    style A fill:#6366f1,color:#fff,stroke:none
    style M fill:#10b981,color:#fff,stroke:none
    style H fill:#ef4444,color:#fff,stroke:none
    style F fill:#3ecf8e,color:#fff,stroke:none
```
 
### 3 — Automation: Queue → Send
 
```mermaid
flowchart TD
    A([run-automations invoked]) --> B[Find due reward reminders]
    A --> C[Find inactive win-back candidates]
    B --> D{Duplicate in queue?}
    C --> D
    D -- Yes --> E[Skip — unique key guard]
    D -- No --> F[Insert into message_log]
    F --> G[[send-message Edge Function]]
    G --> H{Channel enabled\n+ consent valid?}
    H -- No --> I[Skip with reason]
    H -- Yes --> J{Opted out or\nnot in allowlist?}
    J -- Yes --> I
    J -- No --> K{Quiet hours or\nfrequency cap?}
    K -- Yes --> L[Defer / skip]
    K -- No --> M[Mock provider records simulation]
    M --> N([Log MOCK_ONLY_NOT_DELIVERED])
 
    style A fill:#6366f1,color:#fff,stroke:none
    style N fill:#f59e0b,color:#fff,stroke:none
    style G fill:#3ecf8e,color:#fff,stroke:none
```
 
---
 
## Architecture
 
```mermaid
flowchart LR
    subgraph Browser["🌐  Browser (Customer & Staff)"]
        UI["React App\n(public pages + staff tools)"]
    end
 
    subgraph Edge["⚡  Supabase Edge Functions"]
        RC["register-customer"]
        GR["get-reward"]
        RR["redeem-reward"]
        RA["run-automations"]
        SM["send-message"]
    end
 
    subgraph DB["🗄  Supabase Postgres + RLS"]
        T1["businesses · qr_codes · scans"]
        T2["customers · rewards · reward_templates"]
        T3["message_log · automations · message_templates"]
    end
 
    UI -->|anon key — public operations only| DB
    UI --> RC & GR & RR
    RC --> T1 & T2 & T3
    GR --> T2
    RR --> T2
    RA --> T2 & T3
    RA --> SM
    SM --> T3
```
 
> The browser **never** holds a service-role key. All writes to protected tables (customers, rewards, messages) flow through Edge Functions using server-side credentials.
 
---
 
## Edge Functions
 
| Function | Responsibility |
|---|---|
| `register-customer` | Validates submission · creates or updates customer · issues first reward · queues welcome message |
| `get-reward` | Returns safe public reward-card data · handles expiry-on-read · rate-limits lookups |
| `redeem-reward` | Verifies bcrypt PIN · performs lookup or one-time atomic redemption |
| `run-automations` | Generates due reminder and win-back queue rows · invokes the internal sender |
| `send-message` | Claims and processes one queued message in mock mode |
 
---
 
## Database
 
| Table | Purpose |
|---|---|
| `businesses` | Identity, branding, timezone, channel settings, staff PIN hash |
| `qr_codes` | Business QR labels |
| `scans` | Landing-page scan records (linked to QR label when `?q=` is valid) |
| `customers` | Profile, contact consent, birthday, visit count, timestamps |
| `customer_submission_attempts` | Hashed-IP rate-limit records (no raw PII) |
| `reward_templates` | Reward definitions and validity rules per business |
| `rewards` | Issued codes, status, expiry, redemption timestamps |
| `function_rate_attempts` | Hashed-IP records for protected flows |
| `message_templates` | Business-specific SMS/email templates |
| `automations` | Campaign trigger, delay, channel, and active settings |
| `message_log` | Queue, processing status, attempts, mock provider results |
 
---
 
## Project Structure
 
```
LoopQR/
├── public/                   # Static assets
├── scripts/                  # Local helpers (e.g. hash-pin)
├── src/
│   ├── components/           # Shared UI and feature components
│   ├── hooks/                # React hooks
│   ├── lib/                  # Supabase, QR, phone, reward, and data helpers
│   └── pages/                # Landing · reward · staff · admin · policy pages
├── supabase/
│   ├── functions/
│   │   ├── _shared/          # Shared Edge Function modules
│   │   ├── get-reward/
│   │   ├── redeem-reward/
│   │   ├── register-customer/
│   │   ├── run-automations/
│   │   └── send-message/
│   └── migrations/           # Ordered SQL migrations (apply in timestamp order)
├── .env.example
├── package.json
└── README.md
```
 
---
 
## Phase Map
 
| Phase | Scope | Status |
|---|---|---|
| **1** — QR Foundation | Landing pages · QR codes · scan records · seed businesses | ✅ Implemented |
| **2** — Customer Capture | Validated form · consent · customer storage · rate limiting | ✅ Implemented |
| **3** — Rewards | Templates · digital cards · public reward page · staff redemption | ✅ Implemented |
| **4** — Messaging | Queue · automation settings · message log · opt-out · quiet hours | ✅ Mock mode |
| **5** — Retention Automation | Reward reminders · win-back generation · duplicate protection | ✅ Mock mode |
| **Next** | Auth dashboard · staff accounts · live providers · reporting | 🔜 Planned |
 
---
 
## Getting Started
 
### Requirements
 
- Node.js 18+
- npm
- A [Supabase](https://supabase.com) project
- Supabase CLI _(optional — for migrations and function deployment)_
 
---
 
### Step 1 — Clone & install
 
```bash
git clone https://github.com/olitechs/LoopQR.git
cd LoopQR
npm install
```
 
---
 
### Step 2 — Configure environment
 
```bash
cp .env.example .env        # macOS / Linux
Copy-Item .env.example .env # Windows PowerShell
```
 
Fill in your Supabase credentials — **anon key only**:
 
```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
VITE_SITE_URL=http://localhost:5173
```
 
> ⚠️ Never put a service-role key or internal secret in a `VITE_` variable.
 
---
 
### Step 3 — Apply database migrations
 
In **Supabase → SQL Editor**, run the migration files in order:
 
```
supabase/migrations/20261203000000_phase1_init.sql
supabase/migrations/20261204000000_phase2_customers.sql
supabase/migrations/20261205000000_phase3_rewards.sql
supabase/migrations/20261206000000_phase4_messaging.sql
supabase/migrations/20261207000000_phase4_test_mode.sql
supabase/migrations/20261208000000_phase4_automation_cadence.sql
supabase/migrations/20261209000000_restrict_rls_helper.sql
```
 
Or with the CLI:
 
```bash
supabase db push
```
 
---
 
### Step 4 — Deploy Edge Functions
 
```bash
supabase functions deploy register-customer
supabase functions deploy get-reward
supabase functions deploy redeem-reward
supabase functions deploy send-message
supabase functions deploy run-automations
```
 
Keep **JWT verification enabled** (the default). `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected by Supabase automatically.
 
---
 
### Step 5 — Set function secrets
 
Configure these in **Supabase → Edge Functions → Secrets**:
 
| Secret | Purpose |
|---|---|
| `SITE_URL` | Public origin used to build reward links |
| `MESSAGING_MODE` | Must remain `mock` |
| `TEST_MODE` | Keep `true` during testing |
| `TEST_ALLOWLIST` | Comma-separated test emails and phone numbers |
| `MESSAGE_INTERNAL_SECRET` | Private shared secret for the internal sender |
| `AUTOMATION_RUNNER_SECRET` | Private secret to invoke the automation runner |
 
Generate unique values for the two internal secrets. Never commit them to source control.
 
---
 
### Step 6 — Run
 
```bash
npm run dev
```
 
Open **[http://localhost:5173/admin/qr](http://localhost:5173/admin/qr)** to view sample businesses and download QR codes.
 
**Testing from a phone** (same Wi-Fi):
 
```bash
# In .env
VITE_SITE_URL=http://192.168.x.x:5173
 
# Then
npm run dev -- --host
```
 
---
 
## Routes
 
| Route | Access | Purpose |
|---|---|---|
| `/` | — | Redirects to `/admin/qr` |
| `/admin/qr` | Dev / no auth | Lists businesses and downloadable QR codes |
| `/b/:slug` | Public | Branded landing page — `?q=QR_CODE` records the scan source |
| `/r/:code` | Public | Digital reward card — `noindex, nofollow` |
| `/staff/redeem/:slug` | Staff PIN | Reward lookup and one-time redemption |
| `/privacy` | Public | Privacy information |
| `/terms` | Public | Terms placeholder |
 
---
 
## Useful Commands
 
| Command | Description |
|---|---|
| `npm install` | Install dependencies |
| `npm run dev` | Start development server |
| `npm run dev -- --host` | Expose dev server on LAN |
| `npm run build` | TypeScript check + production build |
| `npm run preview` | Preview production build locally |
| `npm run hash-pin -- 1234` | Generate a bcrypt hash for a staff PIN |
 
---
 
## Security
 
- **Anon key only** in browser code — the service-role key stays server-side inside Edge Functions
- **RLS is mandatory** — no broad public policies on customer, reward, or message tables
- **Staff PINs** are stored as bcrypt hashes and never returned to the browser; five wrong attempts per IP per 15 minutes returns `429`
- **Rate limiting** on all public-facing functions uses hashed IPs — no raw PII stored in attempt tables
- **Reward codes** are crypto-secure with collision retry and a unique index backing the one-reward-per-customer guarantee
- **`/admin/qr` has no auth** — do not expose it as a production console
- Change all sample staff PINs (`1234`) before any real-world trial
 
---
 
## Messaging Safeguards
 
> ⚠️ LoopQR currently operates as a **test harness**. No real SMS or email is ever sent.
 
- `MESSAGING_MODE=mock` — the sender rejects any other mode
- `TEST_MODE=true` — `TEST_ALLOWLIST` restricts who can receive simulated sends
- Checks: channel enabled · consent recorded · not opted out · within quiet hours · frequency cap not exceeded
- Each queue entry has a unique `(customer_id, automation_key, channel, reference_id)` — no duplicates
- All mock results are logged with `MOCK_ONLY_NOT_DELIVERED`
 
---
 
## Contributing
 
Before opening a pull request:
 
1. Keep changes scoped — avoid unrelated refactors
2. Add or update migrations whenever the database contract changes
3. Preserve business scoping and Row Level Security
4. Keep all secrets out of source control
5. Run `npm run build` and the relevant acceptance checks
6. Document changes to Edge Functions, routes, and workflows
 
---
 
## License
 
No license is currently present. All rights are reserved by default. Contact the repository owner before redistributing or reusing this project.
 
---
 
<div align="center">
 
**LoopQR** · Built for better customer connections
 
[loopqr-alpha.vercel.app](https://loopqr-alpha.vercel.app) · [github.com/olitechs/LoopQR](https://github.com/olitechs/LoopQR)
 
</div>
 
