'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { HelpCircle, LogOut, Menu, Settings, ShieldCheck, User } from 'lucide-react';
import axiomLogo from '@/assets/logo-axiom.webp';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { getRoleLabel, type PortalRole } from '@/lib/session';
import { NotificationDropdown } from '@/components/layout/NotificationDropdown';
import { QuickbooksProductionExpiryIndicator } from '@/components/quickbooks/QuickbooksProductionExpiryIndicator';

interface HeaderProps {
  onMenuClick?: () => void;
  userRole: PortalRole;
  userName?: string;
  userEmail?: string;
  organization?: string;
  title?: string;
}

export function Header({
  onMenuClick,
  userRole,
  userName = 'John Doe',
  userEmail,
  organization,
  title,
}: HeaderProps) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const portalLabel = getRoleLabel(userRole);
  const helpHref = userRole === 'vendor' ? '/vendor/tickets' : '/axiom/integrations';

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleSignOut = () => {
    void fetch('/api/auth/logout', { method: 'POST' }).finally(() => {
      router.replace('/auth/login');
      router.refresh();
    });
  };

  const initials = userName
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2);

  return (
    <header className="portal-header sticky top-0 z-40 flex h-16 items-center justify-between px-6">
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          onClick={onMenuClick}
          className="md:hidden"
          aria-label="Toggle menu"
        >
          <Menu className="h-5 w-5" />
        </Button>
        <div className="flex items-center gap-3">
          <Image
            src={axiomLogo}
            alt="Axiom Global Technologies"
            height={32}
            className="h-8 w-auto"
          />
          <div className="hidden sm:block">
            <h1 className="text-lg font-semibold text-foreground">Vendor Portal</h1>
            <p className="text-xs text-muted-foreground">{portalLabel}</p>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-4">
        {mounted && userRole !== 'vendor' && <QuickbooksProductionExpiryIndicator />}

        {mounted ? (
          <>
            <ThemeToggle />
            <NotificationDropdown userRole={userRole} />
          </>
        ) : (
          <>
            <div className="h-9 w-9" aria-hidden="true" />
            <div className="h-9 w-9" aria-hidden="true" />
          </>
        )}

        <Button variant="ghost" size="icon" asChild aria-label="Help">
          <Link href={helpHref}>
            <HelpCircle className="h-5 w-5 text-muted-foreground hover:text-foreground" />
          </Link>
        </Button>

        <div className="hidden text-right lg:block">
          <p className="text-sm font-medium text-foreground">{organization || userName}</p>
          <p className="text-xs text-muted-foreground">{title || portalLabel}</p>
        </div>

        {mounted ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="relative" aria-label="User menu">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground">
                  {initials}
                </div>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel className="flex flex-col space-y-1">
                <p className="text-sm font-medium text-foreground">{userName}</p>
                <p className="text-xs text-muted-foreground">{userEmail || portalLabel}</p>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="flex items-center gap-2">
                <User className="h-4 w-4" />
                <span>{title || 'Portal access'}</span>
              </DropdownMenuItem>
              <DropdownMenuItem className="flex items-center gap-2">
                <Settings className="h-4 w-4" />
                <span>{organization || 'Account settings'}</span>
              </DropdownMenuItem>
              {userRole === 'vendor' && (
                <DropdownMenuItem asChild className="flex items-center gap-2">
                  <Link href="/vendor/compliance-documents">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Compliance Documents</span>
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="flex items-center gap-2 text-destructive focus:text-destructive"
                onClick={handleSignOut}
              >
                <LogOut className="h-4 w-4" />
                <span>Sign out</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <div className="h-8 w-8 rounded-full bg-primary" aria-hidden="true" />
        )}
      </div>
    </header>
  );
}
