"use client";

import { useState } from "react";

interface Props {
  type: "sign" | "invite";
  id: number;
}

export default function RequestLinkForm({ type, id }: Props) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setStatus("sending");
    setErrorMsg("");
    try {
      const res = await fetch("/api/aca/request-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, id, email: email.trim() }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setStatus("sent");
    } catch (err) {
      setErrorMsg((err as Error).message);
      setStatus("error");
    }
  }

  if (status === "sent") {
    return (
      <div className="text-center space-y-3 py-4">
        <p className="text-base font-semibold text-gray-900">Check your inbox</p>
        <p className="text-sm text-gray-600 leading-relaxed">
          If <span className="font-medium">{email.trim()}</span> matches the address on file, a new
          link has been sent. The previously issued link is now invalid.
        </p>
        <p className="text-xs text-gray-400">
          If you don&apos;t see anything within a few minutes, check your spam folder or contact{" "}
          <a href="mailto:agreements@axiomglobal.com" className="underline text-[#5C3D99]">
            agreements@axiomglobal.com
          </a>
          .
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1">
        <label className="block text-sm font-semibold text-gray-800">Email address</label>
        <input
          type="text"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@company.com"
          required
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-black focus:outline-none focus:ring-2 focus:ring-[#E8B84B] focus:border-[#E8B84B]"
        />
      </div>
      {status === "error" && <p className="text-xs text-red-600">{errorMsg}</p>}
      <button
        type="submit"
        disabled={status === "sending" || !email.trim()}
        className="w-full bg-[#5C3D99] hover:bg-[#4a2f80] disabled:opacity-50 text-white text-sm font-semibold py-2.5 rounded-lg transition-colors"
      >
        {status === "sending" ? "Sending…" : "Send me a new link"}
      </button>
      <p className="text-xs text-gray-500 leading-relaxed">
        For security, we&apos;ll only send a new link to the address Axiom already has on file. We
        won&apos;t tell you whether that address matched.
      </p>
    </form>
  );
}
