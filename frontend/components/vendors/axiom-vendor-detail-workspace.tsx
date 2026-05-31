'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { BriefcaseBusiness, FileCheck2, Users } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AxiomVendorComplianceDocuments } from '@/components/vendors/axiom-vendor-compliance-documents';
import { AxiomVendorUserManagement } from '@/components/vendors/axiom-vendor-user-management';
import { AxiomVendorWorkers } from '@/components/vendors/axiom-vendor-workers';
import type { AxiomVendorDetail } from '@/lib/vendors';

interface AxiomVendorDetailWorkspaceProps {
  vendor: AxiomVendorDetail;
}

type VendorDetailTab = 'users' | 'workers' | 'compliance';

function resolveTab(value: string | null): VendorDetailTab {
  if (value === 'workers') return 'workers';
  if (value === 'compliance') return 'compliance';
  return 'users';
}

export function AxiomVendorDetailWorkspace({ vendor }: AxiomVendorDetailWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeTab = resolveTab(searchParams.get('tab'));

  function handleTabChange(value: string) {
    const nextTab = resolveTab(value);
    const params = new URLSearchParams(searchParams.toString());
    if (nextTab === 'users') {
      params.delete('tab');
    } else {
      params.set('tab', nextTab);
    }
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return (
    <Tabs value={activeTab} onValueChange={handleTabChange} className="gap-5">
      <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Vendor workspace</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage portal access, worker visibility, and compliance review for this vendor.
          </p>
        </div>
        <TabsList className="grid w-full grid-cols-3 sm:w-auto">
          <TabsTrigger value="users">
            <Users className="size-4" />
            Vendor Users
          </TabsTrigger>
          <TabsTrigger value="workers">
            <BriefcaseBusiness className="size-4" />
            Workers
          </TabsTrigger>
          <TabsTrigger value="compliance">
            <FileCheck2 className="size-4" />
            Compliance Documents
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="users" className="mt-0">
        <AxiomVendorUserManagement vendor={vendor} />
      </TabsContent>
      <TabsContent value="workers" className="mt-0">
        <AxiomVendorWorkers vendor={vendor} />
      </TabsContent>
      <TabsContent value="compliance" className="mt-0">
        <AxiomVendorComplianceDocuments vendor={vendor} />
      </TabsContent>
    </Tabs>
  );
}
