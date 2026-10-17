import type { SVGProps } from "react";

// All icons follow a 24x24 viewBox and 1.5px stroke for a consistent enterprise
// line-icon look. They inherit color via currentColor so any text-{color} utility
// flows through. Use the `size` prop for square dimensions (default 20).

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Base({ size = 20, children, ...rest }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export function CheckIcon(p: IconProps) {
  return <Base {...p}><path d="M4 12.5 9 17.5 20 6.5" /></Base>;
}

export function CheckCircleIcon(p: IconProps) {
  return (
    <Base {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.5 11 15.5 16.5 9.5" />
    </Base>
  );
}

export function LockIcon(p: IconProps) {
  return (
    <Base {...p}>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 1 1 8 0v3" />
    </Base>
  );
}

export function AlertIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M12 3 2.5 20h19L12 3Z" />
      <path d="M12 10v5" />
      <path d="M12 17.5v.5" strokeWidth={2} />
    </Base>
  );
}

export function MailIcon(p: IconProps) {
  return (
    <Base {...p}>
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="m3.5 7 8.5 7 8.5-7" />
    </Base>
  );
}

export function UploadIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M12 16V4" />
      <path d="m7 9 5-5 5 5" />
      <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </Base>
  );
}

export function DownloadIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M12 4v12" />
      <path d="m7 11 5 5 5-5" />
      <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </Base>
  );
}

export function ChevronRightIcon(p: IconProps) {
  return <Base {...p}><path d="m9 6 6 6-6 6" /></Base>;
}

export function ChevronUpIcon(p: IconProps) {
  return <Base {...p}><path d="m6 14 6-6 6 6" /></Base>;
}

export function ChevronDownIcon(p: IconProps) {
  return <Base {...p}><path d="m6 10 6 6 6-6" /></Base>;
}

export function ArrowRightIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M5 12h14" />
      <path d="m13 5 7 7-7 7" />
    </Base>
  );
}

export function RefreshIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M3 12a9 9 0 0 1 15.5-6.3L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 0 1-15.5 6.3L3 16" />
      <path d="M3 21v-5h5" />
    </Base>
  );
}

export function FileTextIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6" />
      <path d="M9 17h6" />
    </Base>
  );
}

export function PencilIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5Z" />
    </Base>
  );
}

export function MessageCircleIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M21 11.5a8.38 8.38 0 0 1-9 8.38 8.5 8.5 0 0 1-3.8-.9L3 21l1-5.2A8.38 8.38 0 0 1 12 3a8.5 8.5 0 0 1 9 8.5Z" />
    </Base>
  );
}

export function XIcon(p: IconProps) {
  return <Base {...p}><path d="M6 6 18 18" /><path d="M18 6 6 18" /></Base>;
}

export function SortAscIcon(p: IconProps) {
  return (
    <Base {...p} strokeWidth={1.5}>
      <path d="M7 18V6" />
      <path d="m3 10 4-4 4 4" />
    </Base>
  );
}

export function SortDescIcon(p: IconProps) {
  return (
    <Base {...p} strokeWidth={1.5}>
      <path d="M7 6v12" />
      <path d="m3 14 4 4 4-4" />
    </Base>
  );
}

export function SortNeutralIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="m8 7 4-4 4 4" />
      <path d="m8 17 4 4 4-4" />
    </Base>
  );
}
