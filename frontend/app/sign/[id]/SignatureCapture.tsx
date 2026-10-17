"use client";

import { withBasePath } from '@/lib/base-path';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import SignaturePad from "signature_pad";
import { buildConsentText } from "@/lib/aca/audit";
import { CheckCircleIcon } from "@/components/aca/Icon";
import Spinner from "@/components/aca/Spinner";

interface Props {
  submissionId: number;
  signatoryName: string;
  signatoryTitle: string;
  companyName: string;
  ssaNumber: string;
  signatoryEmail: string;
  signingToken: string;
}

type SignatureMode = "type" | "draw";

export default function SignatureCapture({
  submissionId,
  signatoryName,
  signatoryTitle,
  companyName,
  ssaNumber,
  signatoryEmail,
  signingToken,
}: Props) {
  const [typedName, setTypedName] = useState(signatoryName);
  const [agreed, setAgreed] = useState(false);
  const [consentedAt, setConsentedAt] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [amendmentMode, setAmendmentMode] = useState(false);
  const [amendmentNotes, setAmendmentNotes] = useState("");
  const [amendmentStatus, setAmendmentStatus] = useState<"idle" | "submitting" | "submitted">("idle");
  const [signatureMode, setSignatureMode] = useState<SignatureMode>("type");
  // Drawn-signature pad lives in its own component below so its resize/HiDPI logic stays
  // isolated. The parent only needs an exported handle to read the PNG data URL at submit.
  const drawnSignatureRef = useRef<DrawnSignatureHandle>(null);

  const today = new Date().toLocaleDateString("en-US", {
    month: "long", day: "numeric", year: "numeric",
  });

  const consentText = buildConsentText({
    signerName: typedName.trim() || signatoryName,
    companyName,
    ssaNumber,
  });

  function handleConsentChange(checked: boolean) {
    setAgreed(checked);
    if (checked) {
      setConsentedAt(new Date().toISOString());
    } else {
      setConsentedAt(null);
    }
  }

  async function handleSubmitAmendment() {
    if (!amendmentNotes.trim()) return;
    setAmendmentStatus("submitting");
    try {
      const res = await fetch(withBasePath(`/api/aca/amendments/${submissionId}`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amendmentNotes: amendmentNotes.trim(), signingToken }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? `HTTP ${res.status}`);
      setAmendmentStatus("submitted");
    } catch (err) {
      setErrorMsg((err as Error).message);
      setAmendmentStatus("idle");
    }
  }

  async function handleSign() {
    if (!typedName.trim()) { setErrorMsg("Please type your full name."); return; }
    if (!agreed || !consentedAt) { setErrorMsg("You must consent to sign electronically."); return; }

    let drawnSignaturePng: string | undefined;
    if (signatureMode === "draw") {
      const pad = drawnSignatureRef.current;
      if (!pad || pad.isEmpty()) {
        setErrorMsg("Please draw your signature in the box, or switch to typed signing.");
        return;
      }
      drawnSignaturePng = pad.toDataURL();
    }

    setStatus("submitting");
    setErrorMsg("");
    try {
      const res = await fetch(withBasePath(`/api/aca/sign/${submissionId}`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          typedName: typedName.trim(),
          consentText,
          consentedAt,
          signerEmail: signatoryEmail,
          signingToken,
          signatureMode,
          drawnSignaturePng,
        }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `HTTP ${res.status}`);
      }
      setStatus("success");
    } catch (err) {
      setErrorMsg((err as Error).message);
      setStatus("error");
    }
  }

  if (status === "success") {
    return (
      <div className="ax-card-elev p-10 text-center space-y-4">
        <div className="inline-flex w-12 h-12 items-center justify-center rounded-full bg-[var(--green-soft)] text-[var(--green)]">
          <CheckCircleIcon size={24} />
        </div>
        <h3 className="text-[17px] font-semibold">Agreement signed</h3>
        <p className="text-[13px] text-[var(--foreground-soft)]">
          <span className="ax-mono text-[var(--brand-bright)]">AGT-SSA-{ssaNumber}</span> has been fully executed and saved.
        </p>
      </div>
    );
  }

  return (
    <div className="ax-card overflow-hidden">
      <div className="px-4 py-2.5 border-b border-[var(--border)] bg-[var(--background-elev)] flex items-center justify-between">
        <span className="text-[12px] text-[var(--foreground-soft)]">Electronic signature</span>
        <span className="ax-mono text-[11px] text-[var(--foreground-mute)]">ESIGN Act · 15 U.S.C. § 7001</span>
      </div>

      <div className="px-5 py-5 space-y-5">
        <div className="space-y-1.5">
          <label className="ax-label block">Full legal name</label>
          <input
            type="text"
            value={typedName}
            onChange={(e) => setTypedName(e.target.value)}
            placeholder={signatoryName}
            className="ax-input"
          />
          <p className="text-[12px] text-[var(--foreground-mute)] leading-relaxed">
            Your typed legal name is recorded on the audit chain regardless of which signature style you choose.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="ax-label">Signature style</span>
            <div className="inline-flex rounded border border-[var(--border)] bg-[var(--background-elev)] p-0.5 text-[12px] font-medium">
              <button
                type="button"
                onClick={() => setSignatureMode("type")}
                className={`px-3 py-1 rounded-sm transition-colors ${
                  signatureMode === "type"
                    ? "bg-[var(--surface-elevated)] text-[var(--foreground)]"
                    : "text-[var(--foreground-mute)] hover:text-[var(--foreground-soft)]"
                }`}
              >
                Type
              </button>
              <button
                type="button"
                onClick={() => setSignatureMode("draw")}
                className={`px-3 py-1 rounded-sm transition-colors ${
                  signatureMode === "draw"
                    ? "bg-[var(--surface-elevated)] text-[var(--foreground)]"
                    : "text-[var(--foreground-mute)] hover:text-[var(--foreground-soft)]"
                }`}
              >
                Draw
              </button>
            </div>
          </div>

          {signatureMode === "type" ? (
            <div className="rounded border border-[var(--border)] bg-white px-5 pt-3 pb-2">
              <p className="text-[10px] text-[#8A8294] mb-1">Signature preview</p>
              <div className="border-b border-[#5C3D99] pb-1 min-h-[52px] flex items-end">
                <span
                  style={{ fontFamily: "var(--font-signature)", fontSize: "2.2rem", color: "#5C3D99", lineHeight: 1.2 }}
                >
                  {typedName.trim() || <span style={{ opacity: 0.2 }}>{signatoryName}</span>}
                </span>
              </div>
              <p className="text-[11px] text-[#8A8294] mt-1 ax-mono">Signed electronically · {today}</p>
            </div>
          ) : (
            <DrawnSignature ref={drawnSignatureRef} />
          )}
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => handleConsentChange(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded border-[var(--border-strong)] bg-[var(--background-elev)] accent-[var(--brand)] flex-shrink-0"
          />
          <span className="text-[12px] text-[var(--foreground-soft)] leading-relaxed">{consentText}</span>
        </label>

        {errorMsg && (
          <p className="text-[12px] text-[var(--red)] bg-[var(--red-soft)] border border-[var(--red)]/24 rounded px-3 py-2">{errorMsg}</p>
        )}

        <div className="flex items-center gap-2 pt-1">
          <button
            onClick={handleSign}
            disabled={status === "submitting"}
            className="ax-btn ax-btn-primary flex-1 justify-center"
            style={{ height: 36 }}
          >
            {status === "submitting" && <Spinner size={14} />}
            {status === "submitting" ? "Signing" : "Sign agreement"}
          </button>
          {!amendmentMode && amendmentStatus !== "submitted" && (
            <button
              type="button"
              onClick={() => setAmendmentMode(true)}
              className="ax-btn ax-btn-ghost"
              style={{ height: 36 }}
            >
              Request amendments
            </button>
          )}
        </div>

        {amendmentMode && amendmentStatus !== "submitted" && (
          <div className="ax-card border-l-2 border-l-[var(--orange)] p-4 space-y-3">
            <div>
              <p className="ax-label text-[var(--orange)]">Request amendments</p>
              <p className="text-[12px] text-[var(--foreground-mute)] mt-1">
                Describe what you&apos;d like changed. Axiom will review and follow up directly.
              </p>
            </div>
            <textarea
              value={amendmentNotes}
              onChange={(e) => setAmendmentNotes(e.target.value)}
              placeholder="Please describe the clauses or terms you'd like amended…"
              rows={4}
              maxLength={4000}
              className="ax-input resize-none"
              style={{ height: "auto", padding: "8px 10px" }}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => { setAmendmentMode(false); setAmendmentNotes(""); setErrorMsg(""); }}
                className="ax-btn ax-btn-ghost flex-1 justify-center"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitAmendment}
                disabled={!amendmentNotes.trim() || amendmentStatus === "submitting"}
                className="ax-btn ax-btn-primary flex-1 justify-center"
                style={{ background: "var(--orange)", borderColor: "var(--orange)" }}
              >
                {amendmentStatus === "submitting" && <Spinner size={13} />}
                {amendmentStatus === "submitting" ? "Sending" : "Submit request"}
              </button>
            </div>
          </div>
        )}

        {amendmentStatus === "submitted" && (
          <div className="ax-card border-l-2 border-l-[var(--green)] p-3 text-center">
            <p className="text-[13px] text-[var(--foreground)] font-medium">Amendment request sent</p>
            <p className="text-[12px] text-[var(--foreground-mute)] mt-0.5">
              Axiom will follow up at <span className="text-[var(--foreground)]">{signatoryEmail}</span>.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

interface DrawnSignatureHandle {
  isEmpty(): boolean;
  toDataURL(): string;
  clear(): void;
}

// Drawn-signature canvas. Uses signature_pad (vanilla, React-agnostic) for smooth Bezier
// strokes and native pointer/touch handling. The HiDPI rescale below is the standard
// signature_pad recipe — without it, strokes appear blurry on Retina/HiDPI displays
// because the canvas backing store stays at CSS resolution.
const DrawnSignature = forwardRef<DrawnSignatureHandle>(function DrawnSignature(_props, ref) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const padRef = useRef<SignaturePad | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    function resize() {
      if (!canvas) return;
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      // Preserve existing strokes across resize by snapshotting the data URL, resetting
      // the backing store, then re-drawing. Avoids losing user input on viewport changes.
      const prev = padRef.current?.isEmpty() === false ? padRef.current.toDataURL() : null;
      canvas.width = canvas.offsetWidth * ratio;
      canvas.height = canvas.offsetHeight * ratio;
      canvas.getContext("2d")?.scale(ratio, ratio);
      padRef.current?.clear();
      if (prev) {
        const img = new Image();
        img.onload = () => canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.offsetWidth, canvas.offsetHeight);
        img.src = prev;
      }
    }

    padRef.current = new SignaturePad(canvas, {
      penColor: "#1F3A6B",
      minWidth: 1.2,
      maxWidth: 2.6,
    });

    resize();
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      padRef.current?.off();
      padRef.current = null;
    };
  }, []);

  useImperativeHandle(ref, () => ({
    isEmpty: () => padRef.current?.isEmpty() ?? true,
    toDataURL: () => padRef.current?.toDataURL("image/png") ?? "",
    clear: () => padRef.current?.clear(),
  }));

  return (
    <div className="rounded border border-[var(--border)] bg-[var(--background-elev)] px-3 pt-2.5 pb-2">
      <div className="flex items-center justify-between mb-1.5">
        <p className="ax-label">Draw signature</p>
        <button
          type="button"
          onClick={() => padRef.current?.clear()}
          className="text-[11px] text-[var(--foreground-mute)] hover:text-[var(--foreground)] transition-colors"
        >
          Clear
        </button>
      </div>
      <div className="rounded border border-dashed border-[var(--border-strong)] bg-white">
        <canvas
          ref={canvasRef}
          className="block w-full h-[160px] touch-none cursor-crosshair"
          aria-label="Signature canvas"
        />
      </div>
      <p className="text-[11px] text-[var(--foreground-mute)] mt-1">Finger, stylus, or trackpad.</p>
    </div>
  );
});
