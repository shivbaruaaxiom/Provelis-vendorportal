"use client";

import { useState, useRef } from "react";
import type { SupplierMetadata, SubmitStatus } from "@/lib/aca/types";
import { MailIcon } from "@/components/aca/Icon";

const US_STATES = [
  "AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA",
  "HI","ID","IL","IN","IA","KS","KY","LA","ME","MD",
  "MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ",
  "NM","NY","NC","ND","OH","OK","OR","PA","RI","SC",
  "SD","TN","TX","UT","VT","VA","WA","WV","WI","WY",
  "DC",
];

const EMPTY: SupplierMetadata = {
  companyName: "",
  stateOfIncorporation: "",
  fein: "",
  dateOfIncorporation: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  addressState: "",
  zip: "",
  signatoryName: "",
  signatoryTitle: "",
  signatoryEmail: "",
};

function formatFein(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 9);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}-${digits.slice(2)}`;
}

function validateFein(value: string): string | null {
  if (!/^\d{2}-\d{7}$/.test(value)) return "Must be exactly 9 digits (XX-XXXXXXX)";
  return null;
}

function validateEmail(value: string): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return "Invalid email address";
  return null;
}

function validateDate(value: string): string | null {
  if (!/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(value)) return "Enter a complete date";
  return null;
}

function validateZip(value: string): string | null {
  if (!/^\d{5}(-\d{4})?$/.test(value)) return "Format: 12345 or 12345-6789";
  return null;
}


export default function SupplierForm({ inviteToken }: { inviteToken?: string } = {}) {
  const [form, setForm] = useState<SupplierMetadata>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof SupplierMetadata, string>>>({});
  const [status, setStatus] = useState<SubmitStatus>("idle");
  const [touched, setTouched] = useState<Partial<Record<keyof SupplierMetadata, boolean>>>({});
  const [ssaNumber, setSsaNumber] = useState<string>("");
  // In-portal flow: submit-metadata returns the signing token so a logged-in
  // signer can continue straight to signing (no email round-trip required).
  const [signHref, setSignHref] = useState<string>("");

  const dayRef  = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);

  function datePart(idx: number) {
    return form.dateOfIncorporation.split("/")[idx] ?? "";
  }

  function handleDatePart(part: "month" | "day" | "year", raw: string) {
    const digits = raw.replace(/\D/g, "");
    const parts = form.dateOfIncorporation.split("/");
    const m = part === "month" ? digits.slice(0, 2) : (parts[0] ?? "");
    const d = part === "day"   ? digits.slice(0, 2) : (parts[1] ?? "");
    const y = part === "year"  ? digits.slice(0, 4) : (parts[2] ?? "");
    const combined = `${m}/${d}/${y}`;
    setForm((prev) => ({ ...prev, dateOfIncorporation: combined }));
    if (touched.dateOfIncorporation) validate("dateOfIncorporation", combined);
    if (part === "month" && digits.length >= 2) dayRef.current?.focus();
    if (part === "day"   && digits.length >= 2) yearRef.current?.focus();
  }

  // Zero-pad month/day to two digits so the value serializes as MM/DD/YYYY.
  // The backend requires exactly two-digit month and day (^\d{2}/\d{2}/\d{4}$),
  // and lib/fillTemplate replaces a fixed-width XX/XX/202… pattern, so a bare
  // "1/12/2026" must become "01/12/2026" before it leaves the form.
  function padDate(value: string): string {
    const [m = "", d = "", y = ""] = value.split("/");
    if (!m && !d && !y) return value;
    const pad2 = (s: string) => (/^\d{1}$/.test(s) ? s.padStart(2, "0") : s);
    return `${pad2(m)}/${pad2(d)}/${y}`;
  }

  function handleDateBlur() {
    const padded = padDate(form.dateOfIncorporation);
    if (padded !== form.dateOfIncorporation) {
      setForm((prev) => ({ ...prev, dateOfIncorporation: padded }));
    }
    setTouched((prev) => ({ ...prev, dateOfIncorporation: true }));
    validate("dateOfIncorporation", padded);
  }

  function handleChange(field: keyof SupplierMetadata, value: string) {
    let formatted = value;
    if (field === "fein") formatted = formatFein(value);
    setForm((prev) => ({ ...prev, [field]: formatted }));
    if (touched[field]) validate(field, formatted);
  }

  function handleBlur(field: keyof SupplierMetadata) {
    setTouched((prev) => ({ ...prev, [field]: true }));
    validate(field, form[field] ?? "");
  }

  function validate(field: keyof SupplierMetadata, value: string): boolean {
    let error: string | null = null;
    const optional = field === "addressLine2";
    if (!optional && !value.trim()) {
      error = "Required";
    } else if (field === "fein") {
      error = validateFein(value);
    } else if (field === "signatoryEmail") {
      error = validateEmail(value);
    } else if (field === "dateOfIncorporation") {
      error = validateDate(value);
    } else if (field === "zip" && value.trim()) {
      error = validateZip(value);
    }
    setErrors((prev) => ({ ...prev, [field]: error ?? undefined }));
    return !error;
  }

  function validateAll(): boolean {
    const fields = Object.keys(EMPTY) as (keyof SupplierMetadata)[];
    const allTouched = Object.fromEntries(fields.map((f) => [f, true]));
    setTouched(allTouched);
    const results = fields.map((f) => validate(f, form[f] ?? ""));
    return results.every(Boolean);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validateAll()) return;
    setStatus("submitting");
    // Defensive pad — handleDateBlur normally handles this, but guard against a
    // programmatic submit that never blurred the date inputs.
    const payload = { ...form, dateOfIncorporation: padDate(form.dateOfIncorporation) };
    try {
      const res = await fetch("/api/aca/submit-metadata", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, inviteToken }),
      });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      setSsaNumber(data.ssaNumber ?? "");
      if (data.id && data.signingToken) {
        setSignHref(`/sign/${data.id}?signingToken=${data.signingToken}`);
      }
      setStatus("submitted");
    } catch {
      setStatus("error");
    }
  }

  if (status === "submitted") {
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
        {signHref && (
          <a
            href={signHref}
            className="inline-block bg-[#5C3D99] text-white font-semibold text-sm px-7 py-3 rounded-lg no-underline"
          >
            Continue to sign &rarr;
          </a>
        )}
        <p className="text-sm text-gray-600 leading-relaxed">
          A signing link has also been emailed to{" "}
          <span className="font-semibold">{form.signatoryEmail}</span>
          {" "}so the signatory can review and sign the agreement.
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
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      <section className="space-y-4">
        <h2 className="text-xs font-bold uppercase tracking-widest text-[#5C3D99]">Company</h2>

        <Field label="Full Company Name" error={errors.companyName}>
          <input
            type="text"
            value={form.companyName}
            onChange={(e) => handleChange("companyName", e.target.value)}
            onBlur={() => handleBlur("companyName")}
            placeholder="Acme Corporation"
            className={input(errors.companyName)}
          />
        </Field>

        <div className="grid grid-cols-2 gap-4">
          <Field label="State of Incorporation" error={errors.stateOfIncorporation}>
            <select
              value={form.stateOfIncorporation}
              onChange={(e) => handleChange("stateOfIncorporation", e.target.value)}
              onBlur={() => handleBlur("stateOfIncorporation")}
              className={input(errors.stateOfIncorporation)}
            >
              <option value="">Select state</option>
              {US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>

          <Field label="Date of Incorporation" error={errors.dateOfIncorporation}>
            <div className="flex items-center gap-2">
              <div className="w-14">
                <input
                  type="text" inputMode="numeric" maxLength={2}
                  value={datePart(0)}
                  onChange={(e) => handleDatePart("month", e.target.value)}
                  onBlur={handleDateBlur}
                  placeholder="MM"
                  className={`${input(errors.dateOfIncorporation)} text-center`}
                />
              </div>
              <span className="text-gray-400 select-none">/</span>
              <div className="w-14">
                <input
                  ref={dayRef}
                  type="text" inputMode="numeric" maxLength={2}
                  value={datePart(1)}
                  onChange={(e) => handleDatePart("day", e.target.value)}
                  onBlur={handleDateBlur}
                  placeholder="DD"
                  className={`${input(errors.dateOfIncorporation)} text-center`}
                />
              </div>
              <span className="text-gray-400 select-none">/</span>
              <div className="w-20">
                <input
                  ref={yearRef}
                  type="text" inputMode="numeric" maxLength={4}
                  value={datePart(2)}
                  onChange={(e) => handleDatePart("year", e.target.value)}
                  onBlur={handleDateBlur}
                  placeholder="YYYY"
                  className={`${input(errors.dateOfIncorporation)} text-center`}
                />
              </div>
            </div>
          </Field>
        </div>

        <Field label="FEIN" error={errors.fein}>
          <input
            type="text"
            value={form.fein}
            onChange={(e) => handleChange("fein", e.target.value)}
            onBlur={() => handleBlur("fein")}
            placeholder="XX-XXXXXXX"
            className={input(errors.fein)}
          />
        </Field>
      </section>

      <hr className="border-gray-200" />

      <section className="space-y-4">
        <h2 className="text-xs font-bold uppercase tracking-widest text-[#5C3D99]">Corporate Address</h2>

        <Field label="Address Line 1" error={errors.addressLine1}>
          <input
            type="text"
            value={form.addressLine1}
            onChange={(e) => handleChange("addressLine1", e.target.value)}
            onBlur={() => handleBlur("addressLine1")}
            placeholder="123 Main Street"
            className={input(errors.addressLine1)}
          />
        </Field>

        <Field label="Address Line 2 (optional)" error={errors.addressLine2}>
          <input
            type="text"
            value={form.addressLine2}
            onChange={(e) => handleChange("addressLine2", e.target.value)}
            onBlur={() => handleBlur("addressLine2")}
            placeholder="Suite 400"
            className={input(errors.addressLine2)}
          />
        </Field>

        <div className="grid grid-cols-3 gap-4">
          <div className="col-span-1">
            <Field label="City" error={errors.city}>
              <input
                type="text"
                value={form.city}
                onChange={(e) => handleChange("city", e.target.value)}
                onBlur={() => handleBlur("city")}
                placeholder="San Francisco"
                className={input(errors.city)}
              />
            </Field>
          </div>

          <div className="col-span-1">
            <Field label="State" error={errors.addressState}>
              <select
                value={form.addressState}
                onChange={(e) => handleChange("addressState", e.target.value)}
                onBlur={() => handleBlur("addressState")}
                className={input(errors.addressState)}
              >
                <option value="">State</option>
                {US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
          </div>

          <div className="col-span-1">
            <Field label="ZIP" error={errors.zip}>
              <input
                type="text"
                value={form.zip}
                onChange={(e) => handleChange("zip", e.target.value)}
                onBlur={() => handleBlur("zip")}
                placeholder="94105"
                className={input(errors.zip)}
              />
            </Field>
          </div>
        </div>
      </section>

      <hr className="border-gray-200" />

      <section className="space-y-4">
        <h2 className="text-xs font-bold uppercase tracking-widest text-[#D4681A]">Signatory</h2>

        <div className="grid grid-cols-2 gap-4">
          <Field label="Name" error={errors.signatoryName}>
            <input
              type="text"
              value={form.signatoryName}
              onChange={(e) => handleChange("signatoryName", e.target.value)}
              onBlur={() => handleBlur("signatoryName")}
              placeholder="Jane Smith"
              className={input(errors.signatoryName)}
            />
          </Field>

          <Field label="Title" error={errors.signatoryTitle}>
            <input
              type="text"
              value={form.signatoryTitle}
              onChange={(e) => handleChange("signatoryTitle", e.target.value)}
              onBlur={() => handleBlur("signatoryTitle")}
              placeholder="CEO"
              className={input(errors.signatoryTitle)}
            />
          </Field>
        </div>

        <Field label="Signatory Email" error={errors.signatoryEmail}>
          <input
            type="email"
            value={form.signatoryEmail}
            onChange={(e) => handleChange("signatoryEmail", e.target.value)}
            onBlur={() => handleBlur("signatoryEmail")}
            placeholder="jane@acme.com"
            className={input(errors.signatoryEmail)}
          />
        </Field>
      </section>

      {status === "error" && (
        <p className="text-sm text-red-600">Submission failed. Please try again.</p>
      )}

      <button
        type="submit"
        disabled={status === "submitting"}
        className="w-full bg-[#5C3D99] hover:bg-[#4a2f80] disabled:opacity-50 text-white font-semibold py-3 rounded-lg transition-colors duration-200 tracking-wide"
      >
        {status === "submitting" ? "Submitting…" : "Submit"}
      </button>
    </form>
  );
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label className="block text-sm font-semibold text-black">
        {label}
        {hint && <span className="ml-1 font-normal text-gray-400">({hint})</span>}
      </label>
      {children}
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}

function input(error?: string) {
  return [
    "w-full px-3 py-2 border rounded-lg text-sm text-black focus:outline-none focus:ring-2",
    error
      ? "border-red-400 focus:ring-red-300"
      : "border-gray-300 focus:ring-[#E8B84B] focus:border-[#E8B84B]",
  ].join(" ");
}
