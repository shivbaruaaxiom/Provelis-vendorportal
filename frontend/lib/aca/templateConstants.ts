// Pure-constant module so client components can import these without dragging
// the rest of lib/db.ts (and its pg dependency) into the browser bundle.

// Every template must collect this — it's what the system uses to send the
// signing link, the signed-copy email, and the request-a-new-link self-serve
// flow. The DynamicSupplierForm pre-fills it from the invite's recipient
// address; the supplier can override before submitting if a different person
// is signing. Enforced server-side in /api/templates POST + PUT and locked in
// the field editor so admins can't accidentally remove it.
export const SYSTEM_SIGNATORY_EMAIL_KEY = "signatoryEmail";
