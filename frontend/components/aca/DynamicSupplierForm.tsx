"use client";

import React, { useState } from "react";
import type { TemplateField } from "@/lib/aca/db";
import { MailIcon } from "@/components/aca/Icon";
import Spinner from "@/components/aca/Spinner";

interface Props {
  inviteToken: string;
  templateId: number;
  templateName: string;
  fields: TemplateField[];
  defaultSignatoryEmail: string;
}

type Values = Record<string, string>;
type Errors = Record<string, string>;

// Pre-fill convention: if the template defines a field with the key
// "signatoryEmail" we seed it from the invite's recipient email, since that's
// the address Axiom already verified. Operators can still override.
const SIGNATORY_EMAIL_KEY = "signatoryEmail";

export default function DynamicSupplierForm({
  inviteToken,
  templateId,
  templateName,
  fields,
  defaultSignatoryEmail,
}: Props) {
  const [values, setValues] = useState<Values>(() => {
    const seed: Values = {};
    for (const f of fields) {
      if (f.key === SIGNATORY_EMAIL_KEY) seed[f.key] = defaultSignatoryEmail;
      // Checkbox fields default to "false" so the wire payload is always a
      // boolean string — the submit handler converts to ☒/☐ glyphs server-side.
      else if (f.type === "checkbox") seed[f.key] = "false";
      else seed[f.key] = "";
    }
    return seed;
  });
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<"idle" | "submitting" | "submitted" | "error">("idle");
  const [submitError, setSubmitError] = useState("");
  const [ssaNumber, setSsaNumber] = useState<string>("");

  function update(key: string, v: string) {
    setValues((cur) => ({ ...cur, [key]: v }));
    if (errors[key]) {
      setErrors((cur) => {
        const { [key]: _omit, ...rest } = cur;
        return rest;
      });
    }
  }

  function validate(): Errors {
    const errs: Errors = {};
    for (const f of fields) {
      const v = (values[f.key] ?? "").trim();
      // Checkboxes always carry "true" or "false" — required means the supplier
      // must opt in (e.g. an attestation field), so an unchecked "false" fails.
      if (f.type === "checkbox") {
        if (f.required && v !== "true") {
          errs[f.key] = `${f.label} is required.`;
        }
        continue;
      }
      if (f.required && !v) {
        errs[f.key] = `${f.label} is required.`;
        continue;
      }
      if (!v) continue;
      if (f.maxLength != null && v.length > f.maxLength) {
        errs[f.key] = `${f.label} is too long (max ${f.maxLength} characters).`;
        continue;
      }
      if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
        errs[f.key] = `${f.label} must be a valid email address.`;
        continue;
      }
      if (f.type === "number" && !/^-?\d+(\.\d+)?$/.test(v)) {
        errs[f.key] = `${f.label} must be a number.`;
        continue;
      }
      if (f.type === "select" && f.options && !f.options.includes(v)) {
        errs[f.key] = `${f.label} must be one of the listed options.`;
        continue;
      }
      if (f.type === "url" && !v.startsWith("http://") && !v.startsWith("https://")) {
        errs[f.key] = `${f.label} must start with http:// or https://.`;
        continue;
      }
      if (f.type === "currency") {
        const stripped = v.replace(/^\$/, "").replace(/,/g, "");
        if (!/^-?\d+(\.\d{0,2})?$/.test(stripped)) {
          errs[f.key] = `${f.label} must be a valid currency amount.`;
          continue;
        }
      }
    }
    return errs;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errs = validate();
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }
    setStatus("submitting");
    setSubmitError("");
    try {
      const res = await fetch("/api/aca/submit-metadata", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inviteToken,
          templateId,
          metadata: values,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as { ssaNumber?: string };
      setSsaNumber(data.ssaNumber ?? "");
      setStatus("submitted");
    } catch (err) {
      setSubmitError((err as Error).message);
      setStatus("error");
    }
  }

  if (status === "submitted") {
    const submittedEmail =
      values[SIGNATORY_EMAIL_KEY]?.trim() || defaultSignatoryEmail;
    return (
      <div className="text-center space-y-4 py-6">
        <div className="inline-flex w-14 h-14 items-center justify-center rounded-full bg-[#EFE9F7] text-[#5C3D99]">
          <MailIcon size={28} />
        </div>
        <p className="text-xl font-bold text-gray-900">Thank you for submitting!</p>
        {ssaNumber && (
          <p className="text-sm text-gray-700">
            Reference: <span className="font-semibold text-[#5C3D99] tabular-nums">{ssaNumber}</span>
          </p>
        )}
        <p className="text-sm text-gray-600 leading-relaxed">
          A signing link has been emailed to{" "}
          <span className="font-semibold">{submittedEmail}</span>.
          They can open it to review and sign the agreement.
        </p>
        <p className="text-xs text-gray-400">
          If they don&apos;t receive it within a few minutes, contact{" "}
          <a href="mailto:agreements@axiomglobal.com" className="underline">
            agreements@axiomglobal.com
          </a>.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <p className="text-xs font-bold uppercase tracking-widest text-[#5C3D99]">
        {templateName}
      </p>

      {fields.length === 0 && (
        <p className="text-sm text-gray-500 bg-gray-50 border border-gray-200 rounded p-3">
          This agreement template doesn&apos;t have any fields configured yet.
          Please contact Axiom and let them know the template needs updating.
        </p>
      )}

      {fields.map((f) => (
        <FieldRow
          key={f.key}
          field={f}
          value={values[f.key] ?? ""}
          error={errors[f.key]}
          onChange={(v) => update(f.key, v)}
        />
      ))}

      {status === "error" && (
        <p className="text-sm text-red-600">{submitError || "Submission failed. Please try again."}</p>
      )}

      <button
        type="submit"
        disabled={status === "submitting" || fields.length === 0}
        className="w-full inline-flex items-center justify-center gap-2 bg-[#5C3D99] hover:bg-[#4a2f80] disabled:opacity-50 text-white font-semibold py-3 rounded-lg transition-colors duration-200 tracking-wide"
      >
        {status === "submitting" && <Spinner size={16} />}
        {status === "submitting" ? "Submitting…" : "Submit"}
      </button>
    </form>
  );
}

const US_STATES = [
  "AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA",
  "HI","ID","IL","IN","IA","KS","KY","LA","ME","MD",
  "MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ",
  "NM","NY","NC","ND","OH","OK","OR","PA","RI","SC",
  "SD","TN","TX","UT","VT","VA","WA","WV","WI","WY",
  "DC",
];

type AddressPart = "street" | "street2" | "city" | "state" | "zip" | "country";

interface AddressState {
  street: string;
  street2: string;
  city: string;
  state: string;
  zip: string;
  country: string;
}

function formatAddress(a: AddressState): string {
  const lines: string[] = [];
  if (a.street) lines.push(a.street);
  if (a.street2) lines.push(a.street2);
  const cityLine = [a.city, a.state, a.zip].filter(Boolean).join(", ");
  if (cityLine) lines.push(cityLine);
  if (a.country) lines.push(a.country);
  return lines.join("\n");
}

function AddressInput({
  parts,
  inputCls,
  onChange,
}: {
  parts: AddressPart[];
  inputCls: string;
  onChange: (formatted: string) => void;
}) {
  const [addr, setAddr] = useState<AddressState>({
    street: "",
    street2: "",
    city: "",
    state: "",
    zip: "",
    country: "United States",
  });

  function updatePart(part: AddressPart, val: string) {
    const next = { ...addr, [part]: val };
    setAddr(next);
    onChange(formatAddress(next));
  }

  return (
    <div className="space-y-2">
      {parts.includes("street") && (
        <input
          type="text"
          value={addr.street}
          onChange={(e) => updatePart("street", e.target.value)}
          placeholder="Street address"
          className={inputCls}
        />
      )}
      {parts.includes("street2") && (
        <input
          type="text"
          value={addr.street2}
          onChange={(e) => updatePart("street2", e.target.value)}
          placeholder="Apt, suite, unit (optional)"
          className={inputCls}
        />
      )}
      <div className="grid grid-cols-2 gap-2">
        {parts.includes("city") && (
          <input
            type="text"
            value={addr.city}
            onChange={(e) => updatePart("city", e.target.value)}
            placeholder="City"
            className={inputCls}
          />
        )}
        {parts.includes("state") && (
          <select
            value={addr.state}
            onChange={(e) => updatePart("state", e.target.value)}
            className={inputCls}
          >
            <option value="">State</option>
            {US_STATES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        )}
      </div>
      {parts.includes("zip") && (
        <input
          type="text"
          value={addr.zip}
          onChange={(e) => updatePart("zip", e.target.value)}
          placeholder="ZIP / Postal code"
          className={inputCls}
        />
      )}
      {parts.includes("country") && (
        <input
          type="text"
          value={addr.country}
          onChange={(e) => updatePart("country", e.target.value)}
          placeholder="Country"
          className={inputCls}
        />
      )}
    </div>
  );
}

function FieldRow({
  field, value, error, onChange,
}: {
  field: TemplateField;
  value: string;
  error: string | undefined;
  onChange: (v: string) => void;
}) {
  const inputCls = [
    "w-full px-3 py-2 border rounded-lg text-sm text-black focus:outline-none focus:ring-2",
    error
      ? "border-red-400 focus:ring-red-300"
      : "border-gray-300 focus:ring-[#E8B84B] focus:border-[#E8B84B]",
  ].join(" ");

  const defaultAddressParts: AddressPart[] = ["street", "street2", "city", "state", "zip", "country"];

  // Checkbox renders inline (label sits to the right of the box), so it
  // returns a self-contained row instead of going through the label-above
  // wrapper below.
  if (field.type === "checkbox") {
    const isChecked = value === "true";
    return (
      <div className="space-y-1">
        <label className="flex items-start gap-2 text-sm text-black cursor-pointer select-none">
          <input
            type="checkbox"
            checked={isChecked}
            onChange={(e) => onChange(e.target.checked ? "true" : "false")}
            className="mt-0.5 w-4 h-4 accent-[#5C3D99]"
          />
          <span className="font-semibold">
            {field.label}
            {field.required && <span className="text-red-500 ml-0.5">*</span>}
          </span>
        </label>
        {field.helpText && !error && (
          <p className="text-xs text-gray-500 ml-6">{field.helpText}</p>
        )}
        {error && <p className="text-xs text-red-500 ml-6">{error}</p>}
      </div>
    );
  }

  let inputEl: React.ReactNode;
  switch (field.type) {
    case "textarea":
      inputEl = (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          rows={3}
          className={`${inputCls} resize-y`}
        />
      );
      break;
    case "select":
      inputEl = (
        <select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
          <option value="">Select…</option>
          {(field.options ?? []).map((opt) => (
            <option key={opt} value={opt}>{opt}</option>
          ))}
        </select>
      );
      break;
    case "phone":
      inputEl = (
        <input
          type="tel"
          inputMode="tel"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder ?? "+1 (555) 000-0000"}
          className={inputCls}
        />
      );
      break;
    case "url":
      inputEl = (
        <input
          type="url"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder ?? "https://"}
          className={inputCls}
        />
      );
      break;
    case "currency": {
      const symbol = field.currencySymbol ?? "$";
      inputEl = (
        <div className="relative">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-500 pointer-events-none">
            {symbol}
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={field.placeholder ?? "0.00"}
            className={`${inputCls} pl-6`}
          />
        </div>
      );
      break;
    }
    case "address":
      inputEl = (
        <AddressInput
          parts={(field.addressParts as AddressPart[]) ?? defaultAddressParts}
          inputCls={inputCls}
          onChange={onChange}
        />
      );
      break;
    case "email":
      inputEl = (
        <input
          type="email"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          className={inputCls}
        />
      );
      break;
    case "date":
      inputEl = (
        <input
          type="date"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          className={inputCls}
        />
      );
      break;
    case "number":
      inputEl = (
        <input
          type="text"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          className={inputCls}
        />
      );
      break;
    default: // "text" and any future types
      inputEl = (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          className={inputCls}
        />
      );
  }

  return (
    <div className="space-y-1">
      <label className="block text-sm font-semibold text-black">
        {field.label}
        {field.required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      {inputEl}
      {field.helpText && !error && (
        <p className="text-xs text-gray-500">{field.helpText}</p>
      )}
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}
