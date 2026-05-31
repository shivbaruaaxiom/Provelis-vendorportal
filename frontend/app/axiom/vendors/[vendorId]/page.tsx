import { AxiomVendorDetailPageClient } from '@/features/vendors/axiom/components/axiom-vendor-detail-page-client';

interface VendorOnboardingPageProps {
  params: Promise<{ vendorId: string }>;
}

export default async function VendorOnboardingPage({ params }: VendorOnboardingPageProps) {
  const { vendorId } = await params;

  return <AxiomVendorDetailPageClient vendorId={vendorId} />;
}
