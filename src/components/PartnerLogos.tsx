import type { ReactNode } from 'react';

export interface PartnerLogoItem {
  id: string;
  name: string;
  svg: ReactNode;
}

export const PARTNER_LOGOS: PartnerLogoItem[] = [
  {
    id: 'elevenlabs',
    name: 'ElevenLabs',
    svg: (
      <svg
        width="148"
        height="28"
        viewBox="0 0 148 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="ElevenLabs"
      >
        {/* Signature twin vertical bars */}
        <rect x="2" y="5" width="4.4" height="18" rx="1" fill="#FFFFFF" />
        <rect x="9.6" y="5" width="4.4" height="18" rx="1" fill="#FFFFFF" />
        <text
          x="21"
          y="20.5"
          fill="#FFFFFF"
          fontFamily="Manrope, 'DM Sans', system-ui, sans-serif"
          fontSize="18.5"
          fontWeight="800"
          letterSpacing="-0.03em"
        >
          ElevenLabs
        </text>
      </svg>
    ),
  },
  {
    id: 'deepgram',
    name: 'Deepgram',
    svg: (
      <svg
        width="142"
        height="28"
        viewBox="0 0 142 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Deepgram"
      >
        {/* Angular acoustic emblem */}
        <path
          d="M4 6.5h7.2c4.4 0 7.6 3.1 7.6 7.5s-3.2 7.5-7.6 7.5H4V18h6.9c2.4 0 4.1-1.6 4.1-4s-1.7-4-4.1-4H7.6v4.6H4V6.5Z"
          fill="#FFFFFF"
        />
        <circle cx="9.6" cy="14" r="1.8" fill="#FFFFFF" />
        <text
          x="26"
          y="20"
          fill="#FFFFFF"
          fontFamily="Manrope, 'DM Sans', system-ui, sans-serif"
          fontSize="18.5"
          fontWeight="700"
          letterSpacing="-0.025em"
        >
          deepgram
        </text>
      </svg>
    ),
  },
  {
    id: 'assemblyai',
    name: 'AssemblyAI',
    svg: (
      <svg
        width="156"
        height="28"
        viewBox="0 0 156 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="AssemblyAI"
      >
        {/* Layered acoustic prism mark */}
        <path d="M13 3.5L22.5 19.8H17.6L13 11.6L8.4 19.8H3.5L13 3.5Z" fill="#FFFFFF" />
        <path d="M13 15.2L16.3 21H9.7L13 15.2Z" fill="#FFFFFF" fillOpacity="0.78" />
        <text
          x="29"
          y="20.2"
          fill="#FFFFFF"
          fontFamily="Manrope, 'DM Sans', system-ui, sans-serif"
          fontSize="18"
          fontWeight="700"
          letterSpacing="-0.025em"
        >
          AssemblyAI
        </text>
      </svg>
    ),
  },
  {
    id: 'stripe',
    name: 'Stripe',
    svg: (
      <svg
        width="96"
        height="28"
        viewBox="0 0 96 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Stripe"
      >
        <text
          x="4"
          y="21.5"
          fill="#FFFFFF"
          fontFamily="Manrope, 'DM Sans', system-ui, sans-serif"
          fontSize="23"
          fontWeight="800"
          letterSpacing="-0.045em"
        >
          stripe
        </text>
      </svg>
    ),
  },
  {
    id: 'flutterwave',
    name: 'Flutterwave',
    svg: (
      <svg
        width="162"
        height="28"
        viewBox="0 0 162 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Flutterwave"
      >
        {/* Layered wing ribbon mark */}
        <path
          d="M3 10.2C7.2 5.4 14.5 4.8 21.8 8.4C17.4 9.2 13.8 11.1 10.6 14.2C8.3 12.1 5.8 10.8 3 10.2Z"
          fill="#FFFFFF"
        />
        <path
          d="M5.2 16.4C9.5 12.2 16.4 11.4 23.2 14.2C18.6 15.7 15.2 18.2 12.4 21.8C10.1 19.3 7.8 17.5 5.2 16.4Z"
          fill="#FFFFFF"
          fillOpacity="0.82"
        />
        <text
          x="30"
          y="20"
          fill="#FFFFFF"
          fontFamily="Manrope, 'DM Sans', system-ui, sans-serif"
          fontSize="18"
          fontWeight="700"
          letterSpacing="-0.025em"
        >
          flutterwave
        </text>
      </svg>
    ),
  },
  {
    id: 'nowpayments',
    name: 'NOWPayments',
    svg: (
      <svg
        width="176"
        height="28"
        viewBox="0 0 176 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="NOWPayments"
      >
        {/* Geometric N-ribbon emblem */}
        <path
          d="M3.5 21.5V6.5h3.8l7.4 9.5V6.5h3.8v15h-3.6L7.3 11.7v9.8H3.5Z"
          fill="#FFFFFF"
        />
        <circle cx="16.6" cy="6.5" r="2.1" fill="#FFFFFF" fillOpacity="0.82" />
        <text
          x="25"
          y="20.2"
          fill="#FFFFFF"
          fontFamily="Manrope, 'DM Sans', system-ui, sans-serif"
          fontSize="17.5"
          fontWeight="800"
          letterSpacing="-0.025em"
        >
          NOW
          <tspan fontWeight="500" fillOpacity="0.92">
            Payments
          </tspan>
        </text>
      </svg>
    ),
  },
  {
    id: 'paypal',
    name: 'PayPal',
    svg: (
      <svg
        width="116"
        height="28"
        viewBox="0 0 116 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="PayPal"
      >
        {/* Signature overlapping double-P monogram */}
        <path
          d="M8.4 4.5h6.6c3.2 0 5.1 1.6 4.5 4.7-.6 3.3-3 5.2-6.5 5.2h-2.4l-1.1 6.1H5.6L8.4 4.5Z"
          fill="#FFFFFF"
        />
        <path
          d="M12.2 8.2h5.8c2.8 0 4.4 1.4 3.9 4.2-.5 2.9-2.6 4.6-5.7 4.6h-2.1l-1 5.5H9.6l2.6-14.3Z"
          fill="#FFFFFF"
          fillOpacity="0.72"
        />
        <text
          x="29"
          y="20.6"
          fill="#FFFFFF"
          fontFamily="Manrope, 'DM Sans', system-ui, sans-serif"
          fontSize="20"
          fontWeight="800"
          fontStyle="italic"
          letterSpacing="-0.035em"
        >
          Pay
          <tspan fontWeight="600" fillOpacity="0.9">
            Pal
          </tspan>
        </text>
      </svg>
    ),
  },
];

