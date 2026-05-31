import { LegalPageShell } from '@/components/legal-page-shell';

const LAST_UPDATED = 'April 20, 2026';

export default function EulaPage() {
  return (
    <LegalPageShell
      eyebrow="Legal Terms"
      title="End User License Agreement"
      description="A clearer, more professional presentation of the current Axiom Vendor Portal terms while the final approved legal copy is still in progress."
      lastUpdated={LAST_UPDATED}
      highlights={[
        {
          label: 'Coverage',
          value: 'Portal access, vendor onboarding, invoice workflows, and accounting-linked operations.',
        },
        {
          label: 'User Duty',
          value: 'Use the platform lawfully, protect credentials, and avoid misuse or disruption.',
        },
        {
          label: 'Enforcement',
          value: 'Access may be limited or terminated if policy violations or unauthorized activity are detected.',
        },
      ]}
      asideTitle="Current Status"
      asideBody={
        <>
          This page supports active onboarding and operations today. Replace the content
          with the final signed legal language before broader external rollout.
        </>
      }
      sections={[
        {
          title: 'Authorized Use',
          body: [
            'The Axiom Vendor Portal is made available only for approved business activity connected to vendor onboarding, billing operations, accounting integration, and related internal workflows.',
            'Access is intended for authorized users acting on behalf of their organization and within the scope of assigned operational responsibilities.',
          ],
        },
        {
          title: 'Account Responsibility',
          body: [
            'Users are responsible for maintaining the confidentiality of login credentials and for ensuring that portal access is not shared, transferred, or exposed to unauthorized parties.',
            'Any activity occurring under a valid account may be treated as activity performed by the associated user or organization unless reported otherwise.',
          ],
        },
        {
          title: 'Restricted Conduct',
          body: [
            'The portal may not be used for unlawful activity, service abuse, attempted unauthorized access, reverse engineering, interference with system availability, or any action that compromises platform integrity.',
            'Users must not upload or transmit content that is malicious, deceptive, or incompatible with the intended business use of the service.',
          ],
        },
        {
          title: 'Operational Controls',
          body: [
            'Axiom may monitor usage patterns, investigate suspected misuse, and apply reasonable controls necessary to maintain security, availability, and operational reliability.',
            'These controls may include temporary restrictions, credential resets, workflow interruption, or additional verification requirements.',
          ],
        },
        {
          title: 'Suspension And Termination',
          body: [
            'Axiom may suspend or terminate access when misuse, unauthorized activity, or policy violations are identified, or when continued access poses a security or operational risk.',
            'Where appropriate, access may be restored after review, remediation, or confirmation that the underlying issue has been resolved.',
          ],
        },
        {
          title: 'Interim Acceptance',
          body: [
            'Continued use of the portal indicates acceptance of the current terms in their interim form until the final approved EULA is published.',
            'Once the final legal version is issued, use of the platform may become subject to updated terms and additional acknowledgements.',
          ],
        },
      ]}
    />
  );
}
