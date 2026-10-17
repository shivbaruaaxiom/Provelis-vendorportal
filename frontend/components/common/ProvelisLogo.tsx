import Image from 'next/image';
import provelisMark from '@/assets/provelis-mark.png';
import { cn } from '@/lib/utils';

interface ProvelisLogoProps {
  /** Edge length of the square mark in pixels. */
  size?: number;
  /** Render the "Vendor Portal" wordmark beside the mark. */
  showWordmark?: boolean;
  /** Wordmark text — defaults to the product surface name. */
  wordmark?: string;
  className?: string;
}

/**
 * Provelis brand lockup — the official gradient "P" mark plus an optional
 * wordmark. Used in the auth screens, sidebar, and header so the brand reads
 * consistently. No Axiom branding.
 */
export function ProvelisLogo({
  size = 36,
  showWordmark = true,
  wordmark = 'Vendor Portal',
  className,
}: ProvelisLogoProps) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <Image
        src={provelisMark}
        alt="Provelis"
        width={size}
        height={size}
        className="shrink-0"
        style={{ width: size, height: size, objectFit: 'contain' }}
        priority
      />
      {showWordmark && (
        <span className="font-display text-[15px] font-bold tracking-tight text-foreground">
          {wordmark}
        </span>
      )}
    </div>
  );
}
