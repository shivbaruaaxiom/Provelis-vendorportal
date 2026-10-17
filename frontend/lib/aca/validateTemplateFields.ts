import {
  SYSTEM_SIGNATORY_EMAIL_KEY,
  type TemplateField,
  type TemplateFieldType,
} from "./db";
import { RESERVED_KEYS } from "./extractDocxKeys";

// Single source of truth for template field-schema validation, shared by
// POST /api/templates and PUT /api/templates/[id]. Previously each route
// carried its own identical copy; the duplicates were guaranteed to drift the
// first time a rule changed in only one place.

const VALID_TYPES: Set<TemplateFieldType> = new Set([
  "text", "textarea", "email", "phone", "url",
  "date", "number", "currency", "select", "address",
  "checkbox",
]);

export type ValidateFieldsResult =
  | { ok: true; fields: TemplateField[] }
  | { ok: false; error: string };

export function validateTemplateFields(raw: unknown): ValidateFieldsResult {
  if (!Array.isArray(raw)) return { ok: false, error: "fields must be an array" };
  const out: TemplateField[] = [];
  // Case-insensitive dedup so "companyName" and "companyname" can't coexist as
  // two distinct fields that collide at substitution time.
  const seenKeys = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") return { ok: false, error: "field entry must be an object" };
    const f = item as Record<string, unknown>;
    if (typeof f.key !== "string" || !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(f.key)) {
      return { ok: false, error: `field key must match [a-zA-Z][a-zA-Z0-9_]{0,63} (got: ${JSON.stringify(f.key)})` };
    }
    // Reserved keys are auto-injected by the sign flow; binding one to a
    // supplier field means the system silently overwrites the supplier's value.
    if (RESERVED_KEYS.has(f.key)) {
      return { ok: false, error: `field key "${f.key}" is reserved (filled in automatically by the system)` };
    }
    const lowerKey = f.key.toLowerCase();
    if (seenKeys.has(lowerKey)) {
      return { ok: false, error: `duplicate field key (case-insensitive): ${f.key}` };
    }
    seenKeys.add(lowerKey);
    if (typeof f.label !== "string" || f.label.length === 0 || f.label.length > 200) {
      return { ok: false, error: "field label is required (max 200 chars)" };
    }
    if (typeof f.type !== "string" || !VALID_TYPES.has(f.type as TemplateFieldType)) {
      return { ok: false, error: `field type must be one of ${[...VALID_TYPES].join(", ")}` };
    }
    const field: TemplateField = {
      key: f.key,
      label: f.label,
      type: f.type as TemplateFieldType,
      required: Boolean(f.required),
    };
    if (typeof f.placeholder === "string" && f.placeholder.length <= 200) field.placeholder = f.placeholder;
    if (typeof f.helpText === "string" && f.helpText.length <= 500) field.helpText = f.helpText;
    if (typeof f.maxLength === "number" && f.maxLength > 0 && f.maxLength <= 10000) field.maxLength = f.maxLength;
    if (field.type === "select") {
      if (!Array.isArray(f.options) || f.options.length === 0) {
        return { ok: false, error: `field "${field.key}": select type requires non-empty options array` };
      }
      const opts = f.options.filter((o): o is string => typeof o === "string" && o.length > 0 && o.length <= 200);
      if (opts.length === 0) return { ok: false, error: `field "${field.key}": no valid options` };
      field.options = opts;
    }
    if (field.type === "currency" && typeof f.currencySymbol === "string") {
      field.currencySymbol = f.currencySymbol.slice(0, 4) || "$";
    }
    if (field.type === "address" && Array.isArray(f.addressParts)) {
      const allowed = new Set(["street", "street2", "city", "state", "zip", "country"]);
      field.addressParts = (f.addressParts as unknown[]).filter(
        (p): p is "street" | "street2" | "city" | "state" | "zip" | "country" =>
          typeof p === "string" && allowed.has(p)
      );
    }
    out.push(field);
  }
  // Every template must collect the signing email — type "email", required —
  // because the signing-link delivery flow depends on it.
  const sig = out.find((f) => f.key === SYSTEM_SIGNATORY_EMAIL_KEY);
  if (!sig) {
    return { ok: false, error: `Templates must include a required ${SYSTEM_SIGNATORY_EMAIL_KEY} field (the signing link is emailed to this address).` };
  }
  if (sig.type !== "email") {
    return { ok: false, error: `${SYSTEM_SIGNATORY_EMAIL_KEY} must use type "email".` };
  }
  if (!sig.required) {
    return { ok: false, error: `${SYSTEM_SIGNATORY_EMAIL_KEY} must be marked required.` };
  }
  return { ok: true, fields: out };
}
