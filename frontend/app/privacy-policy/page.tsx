import { LegalPageShell } from '@/components/legal-page-shell';

const LAST_UPDATED = 'April 20, 2026';

export default function PrivacyPolicyPage() {
  return (
    <LegalPageShell
      eyebrow="Privacy Notice"
      title="Privacy Policy"
      description="A more structured explanation of how the Axiom Vendor Portal currently handles operational and integration-related data during active onboarding."
      lastUpdated={LAST_UPDATED}
      highlights={[]}
      asideTitle="Interim Notice"
      asideBody={
        <>
          This policy is intended to support current production onboarding requirements.
          Final approved legal wording should replace it before full public rollout.
        </>
      }
      sections={[
        {
          title: 'Information We Process',
          body: [
            'The Axiom Vendor Portal collects and processes business contact information, uploaded operational documents, billing workflow records, integration credentials, and system-generated activity data needed to operate the service.',
            'The scope of information handled depends on the workflows enabled for a vendor, including onboarding, invoicing, payment coordination, and QuickBooks-related connectivity.',
          ],
        },
        {
          title: 'Why We Use It',
          body: [
            'Information is used to authenticate users, manage secure access, support accounting integrations, maintain invoice and payment workflows, and troubleshoot operational issues.',
            'Processing is limited to business purposes directly related to delivering, securing, and improving the vendor portal experience.',
          ],
        },
        {
          title: 'Platform Security',
          body: [
            'Credentials, tokens, and other sensitive records are stored using security controls designed to reduce unauthorized disclosure, misuse, or exposure.',
            'Operational logs and access controls may also be used to detect abnormal behavior, investigate incidents, and support service continuity.',
          ],
        },
        {
          title: 'Limited Access',
          body: [
            'Access to sensitive information is restricted to authorized personnel and service components that require it to perform platform operations or support activities.',
            'Internal access should follow role-based expectations and only extend to the minimum data needed for the relevant task.',
          ],
        },
        {
          title: 'Operational Retention',
          body: [
            'Portal data may be retained for as long as needed to support active business operations, compliance expectations, troubleshooting, and integration continuity.',
            'Retention practices may change once the final legal policy and governance requirements are formally approved.',
          ],
        },
        {
          title: 'Questions And Updates',
          body: [
            'Questions regarding this interim privacy notice should be directed to the Axiom operations team while the final legal copy is pending.',
            'A revised and approved privacy policy may supersede this version and introduce updated handling disclosures or user-facing notices.',
          ],
        },
      ]}
    />
  );
}
