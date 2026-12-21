import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & {
  size?: number;
};

export function RelaytoneBrandMark({ size = 30, className, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <defs>
        <linearGradient id="rtBrandGrad" x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0f766e" />
          <stop offset="55%" stopColor="#0d9488" />
          <stop offset="100%" stopColor="#14b8a6" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#rtBrandGrad)" />
      <rect
        x="1.5"
        y="1.5"
        width="61"
        height="61"
        rx="14.5"
        stroke="rgba(255,255,255,0.22)"
        strokeWidth="1.5"
      />
      <path
        d="M21.5 25.5V38.5M32 18V46M42.5 25.5V38.5"
        stroke="#ffffff"
        strokeWidth="5.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Architectural inbox tray with duotone interior plane */
export function InboxRefinedIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M3.5 13.5H8.2L9.7 16H14.3L15.8 13.5H20.5V18C20.5 19.38 19.38 20.5 18 20.5H6C4.62 20.5 3.5 19.38 3.5 18V13.5Z"
        fill="currentColor"
        fillOpacity="0.18"
      />
      <path
        d="M5.4 5.25C5.76 4.49 6.53 4 7.38 4H16.62C17.47 4 18.24 4.49 18.6 5.25L20.5 12.75V18C20.5 19.38 19.38 20.5 18 20.5H6C4.62 20.5 3.5 19.38 3.5 18V12.75L5.4 5.25Z"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <path
        d="M3.5 13.25H8.1L9.65 15.75H14.35L15.9 13.25H20.5"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12 7.25V11.25M10.25 9.5L12 11.25L13.75 9.5"
        stroke="#c9ff5c"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Precision executive handset with duotone core */
export function CallsRefinedIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M6.4 3.5H9.1C9.68 3.5 10.17 3.92 10.26 4.49L10.8 7.82C10.88 8.32 10.67 8.83 10.25 9.13L8.58 10.33C9.62 12.56 11.44 14.38 13.67 15.42L14.87 13.75C15.17 13.33 15.68 13.12 16.18 13.2L19.51 13.74C20.08 13.83 20.5 14.32 20.5 14.9V17.6C20.5 19.2 19.2 20.5 17.6 20.5C9.81 20.5 3.5 14.19 3.5 6.4C3.5 4.8 4.8 3.5 6.4 3.5Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <path
        d="M14.25 5.25C16.72 5.69 18.31 7.28 18.75 9.75"
        stroke="#c9ff5c"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Refined dialogue bubble with duotone body and cadence lines */
export function MessagesRefinedIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M12 3.75C7.17 3.75 3.25 7.29 3.25 11.65C3.25 13.52 3.97 15.23 5.17 16.58L3.75 20.25L7.92 18.92C9.16 19.33 10.55 19.55 12 19.55C16.83 19.55 20.75 16.01 20.75 11.65C20.75 7.29 16.83 3.75 12 3.75Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <path
        d="M8.5 10.25H15.5M8.5 13.5H13"
        stroke="#c9ff5c"
        strokeWidth="1.55"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Architectural verified business crest */
export function VerifiedSealRefinedIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M12 2.75L19.5 5.65V11.35C19.5 16.05 16.36 19.95 12 21.25C7.64 19.95 4.5 16.05 4.5 11.35V5.65L12 2.75Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <path
        d="M8.75 12.1L10.9 14.25L15.4 9.75"
        stroke="#c9ff5c"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Executive acoustic intelligence emblem (replaces cartoonish robot face) */
export function VoiceAgentRefinedIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <circle
        cx="12"
        cy="12"
        r="9.25"
        fill="currentColor"
        fillOpacity="0.14"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <circle
        cx="12"
        cy="12"
        r="6.25"
        stroke="currentColor"
        strokeOpacity="0.32"
        strokeWidth="1"
        strokeDasharray="2 2.5"
      />
      <path
        d="M7.5 10.5V13.5M10.5 8.5V15.5M13.5 7.25V16.75M16.5 10V14"
        stroke="#c9ff5c"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Layered precision SMS thread cards */
export function SmsThreadRefinedIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M17.25 7.75H19.5C20.33 7.75 21 8.42 21 9.25V16.25C21 17.08 20.33 17.75 19.5 17.75H18V20.5L14.5 17.75H10.75"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4.5 4.25H15.75C16.58 4.25 17.25 4.92 17.25 5.75V13.25C17.25 14.08 16.58 14.75 15.75 14.75H8.5L4.75 17.75V14.75H4.5C3.67 14.75 3 14.08 3 13.25V5.75C3 4.92 3.67 4.25 4.5 4.25Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <path
        d="M6.75 8.25H13.5M6.75 11.25H11"
        stroke="#c9ff5c"
        strokeWidth="1.55"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Browser-to-caller precision voice link */
export function BrowserCallRefinedIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M5.9 4.25H8.55C9.12 4.25 9.6 4.66 9.69 5.22L10.22 8.42C10.3 8.91 10.09 9.4 9.69 9.69L8.08 10.85C9.1 13.02 10.86 14.78 13.03 15.8L14.19 14.19C14.48 13.79 14.97 13.58 15.46 13.66L18.66 14.19C19.22 14.28 19.63 14.76 19.63 15.33V17.98C19.63 19.51 18.39 20.75 16.86 20.75C9.34 20.75 3.25 14.66 3.25 7.14C3.25 5.54 4.44 4.25 5.9 4.25Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <path
        d="M13.75 4.25C16.95 4.78 19.22 7.05 19.75 10.25"
        stroke="#c9ff5c"
        strokeWidth="1.55"
        strokeLinecap="round"
      />
      <path
        d="M13.75 7.75C15.17 8.07 15.93 8.83 16.25 10.25"
        stroke="#9ff0e4"
        strokeWidth="1.55"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Precision architectural growth bars + vector trajectory */
export function ScaleGrowthRefinedIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <rect x="4" y="14.5" width="3.25" height="5.5" rx="1" fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.4" />
      <rect x="10.35" y="11" width="3.25" height="9" rx="1" fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.4" />
      <rect x="16.75" y="7.5" width="3.25" height="12.5" rx="1" fill="#c9ff5c" fillOpacity="0.28" stroke="#c9ff5c" strokeWidth="1.4" />
      <path
        d="M4.5 10.5L10.5 6.5L14 8.5L19.5 3.75M19.5 3.75H16M19.5 3.75V7.25"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Refined meridian globe with orbital signal arc */
export function GlobalReachRefinedIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <circle
        cx="12"
        cy="12"
        r="8.75"
        fill="currentColor"
        fillOpacity="0.14"
        stroke="currentColor"
        strokeWidth="1.55"
      />
      <ellipse
        cx="12"
        cy="12"
        rx="4"
        ry="8.75"
        stroke="currentColor"
        strokeOpacity="0.72"
        strokeWidth="1.35"
      />
      <path
        d="M3.75 12H20.25"
        stroke="currentColor"
        strokeOpacity="0.65"
        strokeWidth="1.35"
      />
      <path
        d="M5.5 8.75C8.5 10.25 15.5 10.25 18.5 8.75"
        stroke="#c9ff5c"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="17.5" cy="8.75" r="1.4" fill="#c9ff5c" />
    </svg>
  );
}

/** Precision carousel chevrons */
export function ChevronLeftRefinedIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M14.75 6.5L9.25 12L14.75 17.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ChevronRightRefinedIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M9.25 6.5L14.75 12L9.25 17.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CloseRefinedIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M6.5 6.5L17.5 17.5M17.5 6.5L6.5 17.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Crisp architectural checkmark for pricing tier feature rows */
export function CheckRefinedIcon({ size = 17, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <circle cx="10" cy="10" r="8.25" fill="currentColor" fillOpacity="0.12" />
      <path
        d="M6.75 10.25L8.9 12.4L13.5 7.75"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Minimal cinema video play / pause controls */
export function PlayRefinedIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M6.5 4.75L15.25 10L6.5 15.25V4.75Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PauseRefinedIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <rect x="5.5" y="4.5" width="3" height="11" rx="1.2" fill="currentColor" />
      <rect x="11.5" y="4.5" width="3" height="11" rx="1.2" fill="currentColor" />
    </svg>
  );
}

/** Workspace inclusion strip icons (light-canvas refined duotone) */
export function WalletTopUpRefinedIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <rect
        x="3.25"
        y="5.5"
        width="17.5"
        height="13"
        rx="3"
        fill="#5b3df5"
        fillOpacity="0.12"
        stroke="#140f45"
        strokeWidth="1.55"
      />
      <path
        d="M15.25 10.25H20.75V13.75H15.25C14.28 13.75 13.5 12.97 13.5 12C13.5 11.03 14.28 10.25 15.25 10.25Z"
        fill="#fff"
        stroke="#140f45"
        strokeWidth="1.5"
      />
      <circle cx="15.5" cy="12" r="0.9" fill="#5b3df5" />
    </svg>
  );
}

export function ZeroFeesRefinedIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <circle
        cx="12"
        cy="12"
        r="8.75"
        fill="#00b8a9"
        fillOpacity="0.14"
        stroke="#140f45"
        strokeWidth="1.55"
      />
      <path
        d="M8.5 12.25L10.85 14.6L15.75 9.5"
        stroke="#5b3df5"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function TeamRolesRefinedIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <circle
        cx="9.5"
        cy="8.5"
        r="3.25"
        fill="#5b3df5"
        fillOpacity="0.14"
        stroke="#140f45"
        strokeWidth="1.55"
      />
      <path
        d="M3.75 19C4.15 15.85 6.45 14.25 9.5 14.25C12.55 14.25 14.85 15.85 15.25 19"
        stroke="#140f45"
        strokeWidth="1.55"
        strokeLinecap="round"
      />
      <circle cx="16.75" cy="9.5" r="2.25" stroke="#5b3df5" strokeWidth="1.5" />
      <path
        d="M15.75 14.75C17.85 15 19.65 16.25 20.25 18.75"
        stroke="#5b3df5"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ConsentShieldRefinedIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M12 3L19.25 5.8V11.35C19.25 15.85 16.2 19.65 12 20.9C7.8 19.65 4.75 15.85 4.75 11.35V5.8L12 3Z"
        fill="#5b3df5"
        fillOpacity="0.13"
        stroke="#140f45"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <path
        d="M9.25 12L11.1 13.85L15 9.95"
        stroke="#00b8a9"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ArrowUpRightRefinedIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M6.25 13.75L13.75 6.25M13.75 6.25H7.75M13.75 6.25V12.25"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Crisp navigation drawer menu mark */
export function MenuRefinedIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M4.75 7.5H19.25M4.75 12H19.25M8.75 16.5H19.25"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Refined audio speaker on / muted icons for voice demo */
export function VolumeOnRefinedIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M3.25 7.75H6.25L10.25 4.25V15.75L6.25 12.25H3.25C2.7 12.25 2.25 11.8 2.25 11.25V8.75C2.25 8.2 2.7 7.75 3.25 7.75Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M13.25 7.25C14.35 8.35 14.35 11.65 13.25 12.75"
        stroke="#c9ff5c"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M15.5 5.25C17.65 7.4 17.65 12.6 15.5 14.75"
        stroke="currentColor"
        strokeOpacity="0.72"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function VolumeOffRefinedIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M3.25 7.75H6.25L10.25 4.25V15.75L6.25 12.25H3.25C2.7 12.25 2.25 11.8 2.25 11.25V8.75C2.25 8.2 2.7 7.75 3.25 7.75Z"
        fill="currentColor"
        fillOpacity="0.14"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M13.25 7.75L17.25 12.25M17.25 7.75L13.25 12.25"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
      />
    </svg>
  );
}


