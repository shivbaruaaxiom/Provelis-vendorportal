# ACA signed-agreement PDF rendering — deployment notes (P5)

The ACA module delivers each executed agreement as a **PDF**, produced by
LibreOffice headless (`frontend/lib/aca/convertDocxToPdf.ts`). The conversion
code is complete and needs no changes — it just needs the **LibreOffice binary
present on whatever host runs the Next.js frontend**.

## Important: this is non-blocking

If LibreOffice is absent, signing still works end-to-end — the executed copy is
simply delivered as **`.docx` instead of `.pdf`** (graceful fallback), and the
compliance handoff stores the `.docx` (which the compliance service accepts).
So PDF rendering is a polish/fast-follow, not a release blocker.

## Current state

The frontend deploys to **Azure App Service** via
`.github/workflows/main_axiom-frontend-prod01.yml` as a standalone Node app
(`node server.js`). That managed runtime has **no LibreOffice**, so production
currently delivers `.docx`.

## Local dev (Windows)

Install LibreOffice; `convertDocxToPdf` auto-detects
`C:\Program Files\LibreOffice\program\soffice.exe`. If installed elsewhere, set
`LIBREOFFICE_PATH` in `frontend/.env.local`. No code change required.

## Production options (pick one)

### Option A — container with LibreOffice (recommended, robust)
Use `frontend/deploy/Dockerfile.libreoffice` (Node 22 + LibreOffice + the same
standalone packaging the CI already does). Switch `axiom-frontend-prod01` to a
**custom container** (build & push to ACR, point App Service at the image), or
run it on any container host. `soffice` lands on PATH → conversion just works.

### Option B — App Service startup command (quicker, more fragile)
Keep the current Node deploy but install LibreOffice at container start, e.g.
set the App Service startup command to:

```
apt-get update && apt-get install -y --no-install-recommends libreoffice-core libreoffice-writer fonts-dejavu fonts-liberation && HOSTNAME=0.0.0.0 PORT=8080 node server.js
```

Caveats: runs on every cold start (slower boot), needs apt available/root in the
App Service container, and is easy to lose on platform changes. Fine as a stopgap.

## After LibreOffice is available
Nothing else to do — the code already prefers PDF and only falls back to DOCX on
failure. Optionally set `LIBREOFFICE_PATH` if the binary isn't on PATH.
