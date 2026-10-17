import Image from "next/image";
import RequestLinkForm from "./RequestLinkForm";

export const dynamic = "force-dynamic";

export default async function RequestLinkPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; id?: string }>;
}) {
  const { type, id } = await searchParams;
  const numericId = parseInt(id ?? "", 10);
  const validType = type === "sign" || type === "invite";
  const validId = !isNaN(numericId) && numericId > 0;

  return (
    <main className="min-h-screen bg-[#f5f5f5] flex items-start justify-center py-12 px-4">
      <div className="w-full max-w-md bg-white rounded-xl shadow-md border border-gray-200 overflow-hidden">
        <div className="bg-white px-8 py-5 border-b border-gray-100">
          <Image
            src="/axiom-logo.png"
            alt="Axiom Global Technologies"
            width={150}
            height={42}
            priority
            style={{ width: 150, height: "auto" }}
          />
        </div>

        <div className="flex h-1">
          <div className="flex-1 bg-[#5C3D99]" />
          <div className="flex-1 bg-[#4F6DEF]" />
          <div className="flex-1 bg-[#7AB648]" />
          <div className="flex-1 bg-[#E8B84B]" />
          <div className="flex-1 bg-[#FF930E]" />
          <div className="flex-1 bg-[#610862]" />
        </div>

        <div className="px-8 py-7">
          <h1 className="text-xl font-bold text-black tracking-tight">Request a new link</h1>
          <p className="text-sm text-gray-600 mt-2 leading-relaxed">
            {validType && validId
              ? "Enter the email address that received the original Axiom message. If it matches our records, a fresh link will be on its way within a minute."
              : "This link is missing the information needed to issue a new email. Please use the “Request a new link” button from the most recent Axiom email you received."}
          </p>

          {validType && validId && (
            <div className="mt-6">
              <RequestLinkForm type={type as "sign" | "invite"} id={numericId} />
            </div>
          )}

          {!validType || !validId ? (
            <p className="text-xs text-gray-400 mt-4">
              If you cannot locate any prior email, contact{" "}
              <a href="mailto:agreements@axiomglobal.com" className="underline text-[#5C3D99]">
                agreements@axiomglobal.com
              </a>
              .
            </p>
          ) : null}
        </div>
      </div>
    </main>
  );
}
