<div align="center">

# LoopQR

### Turn every scan into a reason to come back.

A QR-powered customer loyalty and repeat-visit platform for restaurants, boutiques, and service businesses.

[Live Demo](https://loopqr-alpha.vercel.app) · [Repository](https://github.com/olitechs/LoopQR)

![React](https://img.shields.io/badge/React-18-149eca?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646cff?logo=vite&logoColor=white)
![Supabase](https://img.shields.io/badge/Backend-Supabase-3ecf8e?logo=supabase&logoColor=white)
![Status](https://img.shields.io/badge/status-active%20development-orange)

</div>

---

## Overview

**LoopQR** turns an ordinary QR scan into a customer relationship. A customer scans a business-branded QR code, opens a mobile-friendly landing page, shares their details with consent, and receives a digital reward. On a later visit, staff can look up and redeem that reward. The platform also includes a mock-only messaging queue and scheduled retention automations.

The application is built as a multi-business foundation: business, QR, customer, reward, template, automation, and message records are scoped to the relevant business.

> **Development status:** Phases 1–5 are represented in the current repository. Messaging is deliberately simulation-only. The admin QR tools page is temporary and does not yet have sign-in. Do not use this deployment for real customer campaigns or as a production-ready staff system.

## At a glance

| Capability | What it does |
| --- | --- |
| Branded QR landing pages | Each business has its own public page and QR labels |
| Customer capture | Validates customer details and records consent |
| Digital rewards | Issues a unique reward code and shareable reward card |
| Staff redemption | PIN-protected lookup and one-time redemption |
| Message queue | Stores welcome, reminder, and win-back messages |
| Retention automations | Generates due reward reminders and inactive-customer campaigns |
| Test safeguards | Mock-only sender, test allowlist, consent checks, and duplicate prevention |

## Product workflows

### 1. QR scan to customer reward

~~~mermaid
flowchart TD
    A["Business creates or selects a QR code"] --> B["Customer scans QR"]
    B --> C["Branded business landing page"]
    C --> D["Customer opens claim form"]
    D --> E{"Valid details and consent?"}
    E -- "No" --> F["Show validation feedback"]
    F --> D
    E -- "Yes" --> G["register-customer Edge Function"]
    G --> H{"Existing customer?"}
    H -- "Yes" --> I["Update visit details"]
    I --> J["Show existing active reward, if available"]
    H -- "No" --> K["Create customer record"]
    K --> L["Issue one welcome reward"]
    L --> M["Queue welcome message"]
    M --> N["Show digital reward card"]
~~~

### 2. Staff reward redemption

~~~mermaid
flowchart TD
    A["Staff opens business redemption page"] --> B["Enter staff PIN"]
    B --> C{"PIN valid?"}
    C -- "No" --> D["Show error and rate-limit attempts"]
    D --> B
    C -- "Yes" --> E["Scan QR or enter reward code"]
    E --> F["redeem-reward Edge Function"]
    F --> G{"Reward belongs to this business and is active?"}
    G -- "No" --> H["Show invalid, expired, or already redeemed"]
    G -- "Yes" --> I["Confirm redemption"]
    I --> J["Redeem once"]
    J --> K["Update visit information"]
    K --> L["Show completion state"]
~~~

### 3. Messaging and retention automation

~~~mermaid
flowchart TD
    A["Customer or scheduled runner creates a queue item"] --> B["message_log"]
    B --> C["run-automations selects due items"]
    C --> D["send-message claims one item"]
    D --> E{"Channel enabled and consent valid?"}
    E -- "No" --> F["Skip with reason"]
    E -- "Yes" --> G{"Opted out or outside allowed test rules?"}
    G -- "Yes" --> F
    G -- "No" --> H{"Marketing quiet hours or frequency cap?"}
    H -- "Yes" --> I["Defer or skip"]
    H -- "No" --> J["Mock provider records simulation"]
    J --> K["Log MOCK_ONLY_NOT_DELIVERED"]
~~~

The current automation runner generates **reward-expiry reminders** and **win-back candidates**. Birthday campaigns and review requests are not active in the runner. The sender refuses non-mock mode, so a simulated sent status does **not** mean a message was delivered.

## Application routes

| Route | Purpose | Access / notes |
| --- | --- | --- |
| / | Redirects to the QR tools page | Convenience redirect |
| /admin/qr | Lists sample businesses and downloadable QR codes | Temporary tools page; no sign-in yet |
| /b/:slug | Public business landing page | Optional ?q=QR_CODE records the originating QR label |
| /r/:code | Public digital reward card | Uses noindex, nofollow |
| /staff/redeem/:slug | Staff reward lookup and redemption | Business staff PIN |
| /privacy | Privacy information | Public |
| /terms | Terms placeholder | Public |

## Technology

| Layer | Tools |
| --- | --- |
| Frontend | React 18, TypeScript, Vite |
| Styling and UI | Tailwind CSS, Radix UI, Vaul, Lucide |
| Forms and validation | React Hook Form, Zod |
| Routing | React Router |
| Backend | Supabase Database, Row Level Security, Edge Functions |
| Data access | Supabase JavaScript client |
| QR generation and scanning | qrcode, qrcode.react, html5-qrcode |
| Phone validation | libphonenumber-js |

## Architecture

~~~mermaid
flowchart LR
    subgraph Browser["Customer and staff browser"]
        A["React application"]
        B["Public pages and staff tools"]
        A --> B
    end

    subgraph Supabase["Supabase project"]
        C["PostgreSQL + RLS"]
        D["register-customer"]
        E["get-reward"]
        F["redeem-reward"]
        G["run-automations"]
        H["send-message"]
        I["message_log"]
    end

    B -->|"Anon key: permitted public operations"| C
    B --> D
    B --> E
    B --> F
    D --> C
    E --> C
    F --> C
    G --> C
    G --> H
    H --> C
    D --> I
    G --> I
~~~

### Edge Functions

| Function | Responsibility |
| --- | --- |
| register-customer | Validates customer submission, creates or updates the customer, issues the first reward, and queues welcome messages |
| get-reward | Returns safe public reward-card data and handles expiry-on-read |
| redeem-reward | Verifies the staff PIN and performs reward lookup or one-time redemption |
| run-automations | Generates due reminder and win-back queue rows, then invokes the internal sender |
| send-message | Claims and processes one queued message in mock mode |

## Phase map

| Phase | Scope | Current repository status |
| --- | --- | --- |
| 1 — QR foundation | Business landing pages, QR codes, scan records, seed businesses | Implemented |
| 2 — Customer capture | Validated form, consent records, customer storage, rate limiting | Implemented |
| 3 — Rewards | Reward templates, digital cards, public reward page, staff PIN redemption | Implemented |
| 4 — Messaging foundation | Templates, automation settings, message log, test-mode sender, opt-out and quiet-hour checks | Implemented in mock mode |
| 5 — Retention automation | Reward reminders, win-back candidate generation, duplicate protection, queue processing | Implemented in mock mode |
| Next increments | Authenticated business dashboard, staff accounts, provider integrations, reporting, and additional campaign types | Not production-enabled |

## Getting started

### Requirements

- Node.js 18 or later
- npm
- A Supabase project
- Supabase CLI (optional, for migrations and function deployment)

### 1. Clone and install

~~~bash
git clone https://github.com/olitechs/LoopQR.git
cd LoopQR
npm install
~~~

### 2. Configure the frontend

Copy the example environment file:

~~~bash
cp .env.example .env
~~~

On Windows PowerShell:

~~~powershell
Copy-Item .env.example .env
~~~

Set the public Supabase project URL, the **anon** key, and the URL used to build QR links:

~~~env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
VITE_SITE_URL=http://localhost:5173
~~~

Only the public anon key belongs in frontend configuration. **Never put a Supabase service-role key or internal function secret in a VITE_ variable.**

### 3. Apply database migrations

In the Supabase Dashboard, open **SQL Editor** and apply the migration files in timestamp order:

1. supabase/migrations/20261203000000_phase1_init.sql
2. supabase/migrations/20261204000000_phase2_customers.sql
3. supabase/migrations/20261205000000_phase3_rewards.sql
4. supabase/migrations/20261206000000_phase4_messaging.sql
5. supabase/migrations/20261207000000_phase4_test_mode.sql
6. supabase/migrations/20261208000000_phase4_automation_cadence.sql
7. supabase/migrations/20261209000000_restrict_rls_helper.sql

Review each migration before applying it to a non-test project. The first migration seeds sample businesses and QR codes; later migrations add customer, reward, messaging, and automation structures.

### 4. Deploy the Edge Functions

From the repository root, link the Supabase CLI to your project, then deploy:

~~~bash
supabase functions deploy register-customer
supabase functions deploy get-reward
supabase functions deploy redeem-reward
supabase functions deploy send-message
supabase functions deploy run-automations
~~~

Keep the default JWT verification enabled. Supabase provides SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to Edge Functions. The service-role key must remain server-side.

### 5. Set test-mode function secrets

Configure the following in **Supabase → Edge Functions → Secrets** (or with the Supabase CLI):

| Secret | Purpose |
| --- | --- |
| SITE_URL | Public origin used to build reward links |
| MESSAGING_MODE | Must remain mock |
| TEST_MODE | Keep true during testing |
| TEST_ALLOWLIST | Comma-separated test email addresses and phone numbers |
| MESSAGE_INTERNAL_SECRET | Private shared secret used by the internal sender |
| AUTOMATION_RUNNER_SECRET | Private secret required to invoke the automation runner |

Generate unique values for the two internal secrets and store them securely. Do not commit them, paste them into source files, or expose them in browser code.

### 6. Start the application

~~~bash
npm run dev
~~~

Open [http://localhost:5173/admin/qr](http://localhost:5173/admin/qr).

For a phone on the same Wi-Fi network, set VITE_SITE_URL to your computer's LAN address, then start Vite with:

~~~bash
npm run dev -- --host
~~~

Restart the dev server after changing environment variables.

### 7. Build for verification

~~~bash
npm run build
npm run preview
~~~

## Database overview

| Table | Purpose |
| --- | --- |
| businesses | Business identity, branding, timezone, channel settings, and staff PIN hash |
| qr_codes | Business QR labels and codes |
| scans | QR landing-page scan records |
| customers | Customer profile, contact consent, birthday, visit count, and visit timestamps |
| customer_submission_attempts | Hashed-IP submission rate-limit records |
| reward_templates | Business reward definitions and validity rules |
| rewards | Issued reward codes, status, expiry, and redemption timestamps |
| function_rate_attempts | Hashed-IP rate-limit records for protected function flows |
| message_templates | Business-specific SMS and email templates |
| automations | Campaign trigger, delay, channel, and active settings |
| message_log | Queue, processing status, attempts, and mock provider results |

Sensitive reward, customer, and messaging operations are handled through Edge Functions using server-side credentials. Keep RLS enabled and do not add broad public policies to work around protected tables.

## Messaging and automation safeguards

The current deployment is a **test harness**, not a live messaging integration.

- MESSAGING_MODE must stay set to mock; the sender rejects other modes.
- TEST_MODE should stay true.
- TEST_ALLOWLIST restricts simulated sends to explicitly listed test contacts.
- The sender checks channel enablement, recorded consent, opt-out status, and marketing quiet hours.
- Marketing messages are subject to a frequency cap.
- Queue rows use a unique customer/automation/channel/reference combination to prevent duplicate campaign entries.
- The sender claims a queue row before processing and limits retry attempts.
- A mock message is recorded with a mock: provider ID and MOCK_ONLY_NOT_DELIVERED.

**Do not interpret a mock sent status as a delivered SMS or email.** No Twilio, Resend, or other live provider is configured in this repository.

## Test checklist

Use dedicated test records and allowlisted test contacts.

### QR and customer capture

- [ ] Open /b/bella-casa, /b/luna-boutique, and /b/glow-studio.
- [ ] Scan a QR with a label query, such as /b/bella-casa?q=bella-table-1.
- [ ] Submit valid test customer details with consent.
- [ ] Confirm a new customer receives one welcome reward.
- [ ] Submit the same phone again and confirm no second welcome reward is issued.

### Reward and redemption

- [ ] Open /r/REWARD_CODE and verify the reward details and status.
- [ ] Confirm the public reward response does not expose phone or email.
- [ ] Open /staff/redeem/BUSINESS_SLUG and test a valid staff PIN.
- [ ] Redeem an active reward and confirm it cannot be redeemed again.
- [ ] Confirm expired and cross-business reward codes are rejected.
- [ ] Test incorrect PIN rate limiting.

### Messaging and automation

- [ ] Confirm welcome messages enter message_log.
- [ ] Invoke run-automations using the private runner secret.
- [ ] Confirm eligible win-back and reward-reminder candidates are queued.
- [ ] Run the automation again and confirm duplicate rows are not created.
- [ ] Confirm non-consented, opted-out, disabled-channel, and non-allowlisted contacts are not simulated.
- [ ] Confirm mock results include MOCK_ONLY_NOT_DELIVERED.
- [ ] Confirm no real SMS or email is sent.

## Security notes

- Never commit .env, .env.local, production credentials, service-role keys, or internal secrets.
- Use only the Supabase anon key in browser code.
- Keep service-role operations inside trusted Edge Functions.
- Keep RLS enabled; avoid public read access to customer, reward, staff PIN, and message tables.
- Change sample staff PINs before any real-world trial.
- The /admin/qr page currently has no authentication. Do not expose it as a production administration console.
- Use synthetic customer records for testing and follow applicable privacy and messaging-consent requirements before any real deployment.

## Project structure

~~~text
LoopQR/
├── public/                  # Public static assets
├── scripts/                 # Local helper scripts
├── src/
│   ├── components/          # Shared UI and feature components
│   ├── hooks/               # React hooks
│   ├── lib/                 # Supabase, QR, phone, reward, and data helpers
│   └── pages/               # Landing, reward, staff, admin, and policy pages
├── supabase/
│   ├── functions/
│   │   ├── _shared/         # Shared Edge Function modules
│   │   ├── get-reward/
│   │   ├── redeem-reward/
│   │   ├── register-customer/
│   │   ├── run-automations/
│   │   └── send-message/
│   └── migrations/          # Ordered database migrations
├── .env.example             # Safe environment-variable template
├── package.json
└── README.md
~~~

## Useful commands

| Command | Description |
| --- | --- |
| npm install | Install dependencies |
| npm run dev | Start the Vite development server |
| npm run dev -- --host | Expose the dev server on the local network |
| npm run build | Run TypeScript checks and create a production build |
| npm run preview | Preview the production build locally |
| npm run hash-pin -- 1234 | Generate a bcrypt hash for a staff PIN |

## Contributing

LoopQR is under active development. Before opening a pull request:

1. Keep changes scoped and avoid unrelated refactors.
2. Add or update migrations when the database contract changes.
3. Preserve business scoping and Row Level Security.
4. Keep secrets out of source control.
5. Run npm run build and the relevant acceptance checks.
6. Document changes to Edge Functions, routes, and workflows.

## License

No license file is currently present in the repository. All rights are reserved by default unless a license is added. Contact the repository owner before redistributing or reusing the project.

---

<div align="center">

**LoopQR** · Built for better customer connections.

[View the repository](https://github.com/olitechs/LoopQR) · [Open the live demo](https://loopqr-alpha.vercel.app)

</div>
