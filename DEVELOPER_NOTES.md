# Axiom Vendor Portal — Developer Notes

> Read this before touching any code.

---

## What This Is

The Axiom Vendor Portal is a standalone web app (separate from the main Axiom Nexus platform) that handles vendor-side operations: invoice submission, compliance documents, ticketing, and worker management. Axiom's internal team uses an "axiom" role within the same app to review and approve everything.

**Stack:**
- Frontend: Next.js 16 (App Router), React 19, TypeScript, TailwindCSS v4, React Query 5, Zod, Shadcn/Radix UI
- Backend: Python FastAPI + SQLAlchemy ORM + PostgreSQL
- Auth: custom session-based (no Auth0 — this portal has its own email/password auth with JWT)
- File storage: Azure Blob Storage (S3-compatible interface) — or swap for MinIO locally
- Accounting sync: QuickBooks Online OAuth integration

---

## Local Dev Setup

### Frontend

```bash
cd frontend
cp .env.example .env.local
# Edit .env.local: set NEXT_PUBLIC_BACKEND_URL=http://127.0.0.1:8000
npm install
npm run dev
# Runs on http://localhost:3000
```

### Backend

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit .env: fill in POSTGRES_URI, JWT_SECRET_KEY (any string for local), leave QB/Azure blank for now
# For local Postgres: POSTGRES_URI=postgresql://postgres:password@localhost:5432/vendor_portal
uvicorn app.main:app --reload --port 8000
```

You need a local PostgreSQL instance running. Run migrations first:
```bash
cd backend
alembic upgrade head   # or check scripts/ for init commands
```

For file uploads locally, either connect to the dev Azure storage (get credentials from Shiv) or configure MinIO — the backend uses an S3-compatible abstraction, so MinIO works as a drop-in.

---

## Roles & Access

Two roles exist inside this portal:
- `vendor` — the supplier company. Sees their own invoices, workers, compliance docs, tickets.
- `axiom` — Axiom internal staff. Sees all vendors, can review/approve invoices, manage tickets.

Role is set in the database on the vendor user record (`vendor_user.portal_role`). There is no SSO — vendors register via invite link; Axiom users are seeded directly.

---

## What's Built (MVP Complete)

- Vendor authentication (login, password reset, invite-based signup, email verify)
- Ticketing system — full lifecycle: NEW → OPEN → WAITING → RESOLVED → CLOSED
- Invoice status read-only view (pulled from QuickBooks sync)
- QuickBooks OAuth integration + hourly sync (bills, vendors, workers, purchase orders)
- Compliance document upload and management
- WebSocket real-time notifications
- Worker management (list workers per vendor)
- Axiom dashboard with key metrics

## What Needs Work / Is Incomplete

- **Create Invoice flow** (`/vendor/create-invoice`): UI exists but validation rules and submission to backend need a thorough QA pass. Check `features/invoices/vendor/` and `app/api/vendor/invoices/`.
- **Open Weeks** (`/vendor/open-weeks`): page scaffolded, billing period logic needs review against backend `vendor_billing_period` model.
- **Invoice History** (`/axiom/invoice-history`): exists in nav but may need polish.
- **Exception handling** (`/axiom/exceptions`): page exists, confirm feature completeness.
- **Email delivery**: `EMAIL_DELIVERY_PROVIDER=logging` by default (prints to console). For production, this needs to be connected to an SMTP or SendGrid provider — the interface is in `backend/app/services/email_delivery.py`.

---

## Architecture Notes

- **No Azure SDK in application code.** File storage calls go through `backend/app/services/storage.py`. Do not import `azure.*` anywhere else.
- **Feature-based frontend structure.** Each feature lives in `features/<name>/<role>/` with its own `api/`, `hooks/`, `types.ts`, and `query-keys.ts`. Follow this pattern for any new features.
- **API route handlers** in `app/api/` are thin Next.js proxies to the FastAPI backend — they handle session cookie extraction and forward the request. Don't put business logic in them.
- **Server actions vs client fetch**: this app uses client-side React Query + fetch (no Next.js server actions). Keep it consistent.

---

## Restyling Guide

The current portal uses an **Axiom v1 pink/mauve palette** (oklch hue 325). It needs to be updated to the **Axiom Nexus green brand** to match the main platform.

### Axiom Nexus Brand Colors (target)

| Token | Hex | Use |
|---|---|---|
| Primary green | `#0d6e3f` | Buttons, active states, links |
| Green light | `#0fa05c` | Hover states, lighter accents |
| Teal | `#0a7a62` | Secondary accents |
| Gold / Warning | `#b45309` | Warnings, amber SLA |
| Red / Danger | `#b91c1c` | Errors, destructive actions |
| Background | `#f7faf8` | Page background (light mode) |

### Step 1 — Replace `frontend/app/globals.css`

The entire theme is driven by CSS custom properties. Replace the `:root` and `.dark` blocks as follows.

Replace the `:root` block with:

```css
:root {
  --background: oklch(0.98 0 0);
  --foreground: oklch(0.15 0 0);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.15 0 0);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.15 0 0);
  --primary: oklch(0.38 0.13 148);
  --primary-foreground: oklch(0.985 0 0);
  --secondary: oklch(0.955 0.015 148);
  --secondary-foreground: oklch(0.30 0.09 148);
  --muted: oklch(0.96 0 0);
  --muted-foreground: oklch(0.45 0.012 148);
  --accent: oklch(0.955 0.015 148);
  --accent-foreground: oklch(0.30 0.09 148);
  --destructive: oklch(0.62 0.2 25);
  --destructive-foreground: oklch(0.95 0 0);
  --border: oklch(0.912 0.008 148);
  --input: oklch(0.94 0.008 148);
  --ring: oklch(0.45 0.13 148);
  --chart-1: oklch(0.38 0.13 148);
  --chart-2: oklch(0.55 0.18 142);
  --chart-3: oklch(0.6 0.15 350);
  --chart-4: oklch(0.65 0.15 40);
  --chart-5: oklch(0.55 0.2 25);
  --radius: 0.625rem;
  --sidebar: oklch(0.97 0.008 148);
  --sidebar-foreground: oklch(0.15 0 0);
  --sidebar-primary: oklch(0.38 0.13 148);
  --sidebar-primary-foreground: oklch(0.985 0 0);
  --sidebar-accent: oklch(0.955 0.015 148);
  --sidebar-accent-foreground: oklch(0.15 0 0);
  --sidebar-border: oklch(0.912 0.008 148);
  --sidebar-ring: oklch(0.45 0.13 148);

  --status-success: oklch(0.5 0.15 142);
  --status-success-fg: oklch(0.95 0 0);
  --status-warning: oklch(0.65 0.15 76);
  --status-warning-fg: oklch(0.15 0 0);
  --status-error: oklch(0.62 0.2 25);
  --status-error-fg: oklch(0.95 0 0);
  --status-pending: oklch(0.45 0.13 148);
  --status-pending-fg: oklch(0.95 0 0);
}
```

Replace the `.dark` block with:

```css
.dark {
  --background: oklch(0.13 0.010 148);
  --foreground: oklch(0.965 0 0);
  --card: oklch(0.20 0.014 148);
  --card-foreground: oklch(0.965 0 0);
  --popover: oklch(0.23 0.016 148);
  --popover-foreground: oklch(0.965 0 0);
  --primary: oklch(0.58 0.15 148);
  --primary-foreground: oklch(0.99 0 0);
  --secondary: oklch(0.235 0.018 148);
  --secondary-foreground: oklch(0.92 0.010 148);
  --muted: oklch(0.17 0.012 148);
  --muted-foreground: oklch(0.68 0.010 148);
  --accent: oklch(0.24 0.018 148);
  --accent-foreground: oklch(0.94 0.010 148);
  --destructive: oklch(0.62 0.21 25);
  --destructive-foreground: oklch(0.985 0 0);
  --border: oklch(0.30 0.016 148);
  --input: oklch(0.22 0.013 148);
  --ring: oklch(0.58 0.15 148);
  --chart-1: oklch(0.58 0.15 148);
  --chart-2: oklch(0.65 0.16 142);
  --chart-3: oklch(0.66 0.14 350);
  --chart-4: oklch(0.72 0.14 40);
  --chart-5: oklch(0.62 0.20 25);
  --radius: 0.625rem;
  --sidebar: oklch(0.10 0.011 148);
  --sidebar-foreground: oklch(0.96 0 0);
  --sidebar-primary: oklch(0.58 0.15 148);
  --sidebar-primary-foreground: oklch(0.99 0 0);
  --sidebar-accent: oklch(0.175 0.016 148);
  --sidebar-accent-foreground: oklch(0.94 0.010 148);
  --sidebar-border: oklch(0.205 0.013 148);
  --sidebar-ring: oklch(0.58 0.15 148);

  --status-success: oklch(0.70 0.15 142);
  --status-success-fg: oklch(0.99 0 0);
  --status-warning: oklch(0.78 0.15 76);
  --status-warning-fg: oklch(0.15 0 0);
  --status-error: oklch(0.62 0.21 25);
  --status-error-fg: oklch(0.99 0 0);
  --status-pending: oklch(0.58 0.13 148);
  --status-pending-fg: oklch(0.99 0 0);
}
```

Also update the dark mode ambient gradient in `@layer base`:

```css
/* Replace the .dark body background-image with: */
.dark body {
  background-image:
    radial-gradient(
      ellipse 80% 55% at 15% -10%,
      oklch(0.32 0.08 148 / 0.18),
      transparent 65%
    ),
    radial-gradient(
      ellipse 70% 50% at 100% 100%,
      oklch(0.28 0.06 170 / 0.14),
      transparent 65%
    );
  background-attachment: fixed;
}
```

### Step 2 — Logo Assets

Request the Axiom green-brand logo files from Shiv. The current assets are in `frontend/public/` and `frontend/assets/`:

- `logo-axiom.webp` — main logo (used in Header)
- `logo-axiom2.webp` — alternate (sidebar or auth pages)
- `logo-axiom_icon.jpg` / `logo-axiom_icon1.jpg` — icon-only variants
- `icon.svg`, `icon-dark-32x32.png`, `icon-light-32x32.png` — favicon/tab icon

Replace all of these with the green-brand versions. The filenames stay the same so no code changes are needed — just swap the files.

### Step 3 — Font (optional, confirm with Shiv)

Current font stack: `"Segoe UI", "Trebuchet MS", system-ui, sans-serif`

The main Axiom Nexus platform may use a different font. Check with Shiv if this should be aligned. If yes, update the `--font-sans` line in `@theme inline` in `globals.css`.

### Step 4 — Sidebar Logo Text

In `frontend/components/layout/Sidebar.tsx`, find the sidebar brand area (around line 145–155). It currently renders a gradient box with `sidebar-primary` colors. After the color palette swap (Step 1) this will automatically render in green — no code change needed. But visually verify it looks right once the CSS is updated.

### Step 5 — App Title Strings

Search for `"Axiom Vendor Portal"` and `"Vendor Portal"` in the codebase — these are used in email templates, page titles, and meta tags. Keep them as-is unless Shiv specifies a different name.

---

## Do Not Touch

- `backend/app/services/storage.py` — do not add Azure SDK imports directly into any other file
- `.env.example` files — update if you add new env vars, but never commit actual `.env` files
- QuickBooks sync logic in `backend/app/services/quickbooks_*.py` — this is production-critical, be careful
- Database migrations — always add new Alembic migrations rather than editing existing ones

---

## Key Contacts

- **Shiv (Axiom)** — product owner, design direction, Azure credentials, QB integration
- **Backend API docs** — run backend locally and visit `http://127.0.0.1:8000/docs` for Swagger UI

---

*Last updated: May 2026*
