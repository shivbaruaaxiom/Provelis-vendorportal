import { MainLayout } from '@/components/layout/MainLayout';
import { requireSession } from '@/lib/server-session';

export default async function AxiomLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await requireSession('axiom');

  return (
    <MainLayout
      userRole={session.role}
      userName={session.displayName}
      userEmail={session.email}
      organization={session.organization}
      title={session.title}
    >
      {children}
    </MainLayout>
  );
}
