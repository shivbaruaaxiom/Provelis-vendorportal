'use client';

import { useState } from 'react';
import { Header } from './Header';
import { Sidebar } from './Sidebar';
import { NotificationProvider } from '@/lib/notifications-context';
import { SessionExpiredProvider } from '@/components/providers/SessionExpiredProvider';
import type { PortalRole } from '@/lib/session';

interface MainLayoutProps {
  children: React.ReactNode;
  userRole?: PortalRole | 'admin';
  userName?: string;
  userEmail?: string;
  organization?: string;
  title?: string;
}

export function MainLayout({
  children,
  userRole = 'vendor',
  userName = 'John Doe',
  userEmail,
  organization,
  title,
}: MainLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const normalizedRole: PortalRole = userRole === 'admin' ? 'axiom' : userRole;

  return (
    <SessionExpiredProvider>
      <NotificationProvider userRole={normalizedRole}>
        <div className="flex min-h-screen flex-col bg-background md:flex-row">
          <Sidebar
            userRole={normalizedRole}
            isOpen={sidebarOpen}
            onClose={() => setSidebarOpen(false)}
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          />

          {/* h-screen pins the header; <main> is the page's only scroll container,
           * so sticky toolbars inside pages dock below the header instead of
           * the whole shell scrolling out of view. */}
          <div className="flex h-screen min-w-0 flex-1 flex-col">
            <Header
              onMenuClick={() => setSidebarOpen(!sidebarOpen)}
              userRole={normalizedRole}
              userName={userName}
              userEmail={userEmail}
              organization={organization}
              title={title}
            />

            <main className="flex-1 overflow-auto p-4 md:p-6">
              {children}
            </main>
          </div>
        </div>
      </NotificationProvider>
    </SessionExpiredProvider>
  );
}
