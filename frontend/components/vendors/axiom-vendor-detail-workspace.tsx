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

  const tabTrigger =
    '-mb-px flex-none rounded-none border-x-0 border-t-0 border-b-2 border-transparent px-3 py-2 text-muted-foreground shadow-none transition-colors hover:text-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none';

  return (
    <Tabs value={activeTab} onValueChange={handleTabChange} className="gap-3">
      <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-border bg-transparent p-0">
        <TabsTrigger value="users" className={tabTrigger}>
          <Users className="size-4" />
          Vendor Users
        </TabsTrigger>
        <TabsTrigger value="workers" className={tabTrigger}>
          <BriefcaseBusiness className="size-4" />
          Workers
        </TabsTrigger>
        <TabsTrigger value="compliance" className={tabTrigger}>
          <FileCheck2 className="size-4" />
          Compliance Documents
        </TabsTrigger>
      </TabsList>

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
