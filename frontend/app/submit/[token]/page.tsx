import { notFound } from "next/navigation";
import Image from "next/image";
import { getInvite, getTemplate } from "@/lib/aca/db";
import SupplierForm from "@/components/aca/SupplierForm";
import DynamicSupplierForm from "@/components/aca/DynamicSupplierForm";
import { LockIcon, AlertIcon } from "@/components/aca/Icon";

export const dynamic = "force-dynamic";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export default async function SubmitPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await getInvite(token).catch(() => null);
  // eslint-disable-next-line react-hooks/purity -- server component, Date.now() is safe here
  const now = Date.now();

  if (!invite) return notFound();

  if (invite.usedAt) {
    return (
      <main className="min-h-screen bg-[#f5f5f5] flex items-center justify-center px-4">
        <div className="text-center space-y-3 p-8 max-w-sm">
          <div className="inline-flex w-14 h-14 items-center justify-center rounded-full bg-gray-100 text-gray-600">
            <LockIcon size={28} />
          </div>
          <p className="text-base font-bold text-gray-900">Link already used</p>
          <p className="text-sm text-gray-500">
            This invitation link has already been used to submit an agreement.
            Please contact Axiom if you need a new link.
          </p>
        </div>
      </main>
    );
  }

  if (now - new Date(invite.createdAt).getTime() > SEVEN_DAYS_MS) {
    return (
      <main className="min-h-screen bg-[#f5f5f5] flex items-center justify-center px-4">
        <div className="text-center space-y-3 p-8 max-w-sm">
          <div className="inline-flex w-14 h-14 items-center justify-center rounded-full bg-amber-50 text-amber-700">
            <AlertIcon size={28} />
          </div>
          <p className="text-base font-bold text-gray-900">Link expired</p>
          <p className="text-sm text-gray-500">
            This invitation link expired after 7 days.
            Please contact Axiom to request a new one.
          </p>
        </div>
      </main>
    );
  }

  // Part B: invite carries an optional templateId. If set, fetch the template
  // and render the dynamic field-by-field form; otherwise, fall through to the
  // hard-coded SupplierForm built around the original SSA fields.
  let templateName: string | null = null;
  let formBody: React.ReactNode;
  if (invite.templateId) {
    const tpl = await getTemplate(invite.templateId).catch(() => null);
    if (!tpl) {
      // The admin removed the template after the invite was sent. Best UX is
      // to direct the supplier to contact Axiom rather than silently fall
      // back to the legacy form (which expects entirely different fields).
      return (
        <main className="min-h-screen bg-[#f5f5f5] flex items-center justify-center px-4">
          <div className="text-center space-y-3 p-8 max-w-sm">
            <div className="inline-flex w-14 h-14 items-center justify-center rounded-full bg-amber-50 text-amber-700">
              <AlertIcon size={28} />
            </div>
            <p className="text-base font-bold text-gray-900">Agreement template unavailable</p>
            <p className="text-sm text-gray-500">
              The agreement template tied to this invite is no longer available.
              Please contact Axiom for a fresh link.
            </p>
          </div>
        </main>
      );
    }
    templateName = tpl.name;
    formBody = (
      <DynamicSupplierForm
        inviteToken={token}
        templateId={tpl.id}
        templateName={tpl.name}
        fields={tpl.fields}
        defaultSignatoryEmail={invite.email}
      />
    );
  } else {
    formBody = <SupplierForm inviteToken={token} />;
  }

  return (
    <main className="min-h-screen bg-[#f5f5f5] flex items-start justify-center py-12 px-4">
      <div className="w-full max-w-lg bg-white rounded-xl shadow-md border border-gray-200 overflow-hidden">

        <div className="bg-white px-8 py-5 border-b border-gray-100">
          <Image
            src="/axiom-logo.png"
            alt="Axiom Global Technologies"
            width={170}
            height={48}
            priority
            style={{ width: 170, height: "auto" }}
          />
        </div>

        {/* Brand stripe motif — same multicolor line that runs across the portal */}
        <div className="flex h-1">
          <div className="flex-1 bg-[#5C3D99]" />
          <div className="flex-1 bg-[#4F6DEF]" />
          <div className="flex-1 bg-[#7AB648]" />
          <div className="flex-1 bg-[#E8B84B]" />
          <div className="flex-1 bg-[#FF930E]" />
          <div className="flex-1 bg-[#610862]" />
        </div>

        <div className="px-8 py-8">
          <div className="mb-7 pb-6 border-b border-gray-200">
            <h1 className="text-2xl font-bold text-black tracking-tight">
              {templateName ? templateName : "Request for Company Information"}
            </h1>
            <p className="text-sm text-gray-600 mt-1">
              Enter your supplier details to generate and sign the agreement.
            </p>
          </div>
          {formBody}
        </div>

        <div className="flex h-1">
          <div className="flex-1 bg-[#610862]" />
          <div className="flex-1 bg-[#FF930E]" />
          <div className="flex-1 bg-[#E8B84B]" />
          <div className="flex-1 bg-[#7AB648]" />
          <div className="flex-1 bg-[#4F6DEF]" />
          <div className="flex-1 bg-[#5C3D99]" />
        </div>

      </div>
    </main>
  );
}
