import React from 'react';
import {
  AddressBook,
  ArrowUpRight,
  Bell,
  BellRinging,
  BellSlash,
  Buildings,
  ChartBar,
  ChatTeardropText,
  CheckCircle,
  Clock,
  CreditCard,
  EnvelopeSimple,
  FileText,
  GlobeHemisphereWest,
  House,
  Key,
  LinkSimple,
  List,
  MagnifyingGlass,
  MicrophoneStage,
  Palette,
  PaperPlaneTilt,
  PhoneCall,
  PhoneDisconnect,
  PhoneIncoming,
  Play,
  PlusCircle,
  Robot,
  ShieldCheck,
  SignOut,
  SimCard,
  SlidersHorizontal,
  Sparkle,
  SpeakerHigh,
  Stop,
  Trash,
  UploadSimple,
  UserCircle,
  UsersThree,
  WarningCircle,
  Waveform,
  WhatsappLogo,
  X,
} from '@phosphor-icons/react';
import type { IconProps } from '@phosphor-icons/react';

import ownerAvatarImg from '../assets/images/avatar_owner_voice_1796733443798.jpg';
import amaraAvatarImg from '../assets/images/customer_amara_fashion_1797830637089.jpg';
import danielAvatarImg from '../assets/images/customer_daniel_clinic_1797830638071.jpg';
import priyaAvatarImg from '../assets/images/customer_priya_travel_1797830638661.jpg';
import kofiAvatarImg from '../assets/images/customer_kofi_logistics_1797830641298.jpg';
import studioMicImg from '../assets/images/studio_condenser_mic_1797632930742.jpg';

export const DASHBOARD_ASSETS = {
  ownerAvatar: ownerAvatarImg,
  studioMic: studioMicImg,
  contactPortraits: {
    amara: amaraAvatarImg,
    daniel: danielAvatarImg,
    priya: priyaAvatarImg,
    kofi: kofiAvatarImg,
  },
} as const;

export function getContactPortraitUrl(name?: string): string | null {
  const lower = (name || '').toLowerCase();
  if (lower.includes('amara')) return amaraAvatarImg;
  if (lower.includes('daniel')) return danielAvatarImg;
  if (lower.includes('priya')) return priyaAvatarImg;
  if (lower.includes('kofi')) return kofiAvatarImg;
  return null;
}

export function getPersonInitials(name?: string): string {
  const cleaned = (name || '')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .trim();
  if (!cleaned) return '#';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

type DuotoneProps = Omit<IconProps, 'weight'> & {
  weight?: IconProps['weight'];
};

function makeDuotone(
  Icon: React.ComponentType<IconProps>,
  defaultSize = 19,
): React.FC<DuotoneProps> {
  const Wrapped: React.FC<DuotoneProps> = ({
    size = defaultSize,
    weight = 'duotone',
    ...rest
  }) => <Icon size={size} weight={weight} {...rest} />;
  return Wrapped;
}

export const DashHomeIcon = makeDuotone(House);
export const DashDialerIcon = makeDuotone(PhoneCall);
export const DashMessagesIcon = makeDuotone(ChatTeardropText);
export const DashWhatsAppIcon = makeDuotone(WhatsappLogo);
export const DashContactsIcon = makeDuotone(AddressBook);
export const DashAgentsIcon = makeDuotone(Robot);
export const DashVoiceIcon = makeDuotone(MicrophoneStage);
export const DashAccountIcon = makeDuotone(UserCircle);
export const DashBusinessIcon = makeDuotone(Buildings);
export const DashNumbersIcon = makeDuotone(SimCard);
export const DashWalletIcon = makeDuotone(CreditCard);
export const DashBrandIcon = makeDuotone(Palette);
export const DashTeamIcon = makeDuotone(UsersThree);
export const DashRatesIcon = makeDuotone(SlidersHorizontal);
export const DashAnalyticsIcon = makeDuotone(ChartBar);

export const DashBellIcon = makeDuotone(Bell, 18);
export const DashBellRingIcon = makeDuotone(BellRinging, 18);
export const DashBellOffIcon = makeDuotone(BellSlash, 18);
export const DashSearchIcon = makeDuotone(MagnifyingGlass, 17);
export const DashMenuIcon = makeDuotone(List, 20);
export const DashCloseIcon = makeDuotone(X, 18);
export const DashSignOutIcon = makeDuotone(SignOut, 17);
export const DashSparkleIcon = makeDuotone(Sparkle, 17);
export const DashGlobeIcon = makeDuotone(GlobeHemisphereWest, 18);
export const DashAlertIcon = makeDuotone(WarningCircle, 19);
export const DashIncomingIcon = makeDuotone(PhoneIncoming, 22);
export const DashHangupIcon = makeDuotone(PhoneDisconnect, 18);
export const DashShieldIcon = makeDuotone(ShieldCheck, 18);
export const DashKeyIcon = makeDuotone(Key, 18);
export const DashCheckIcon = makeDuotone(CheckCircle, 17);
export const DashWaveIcon = makeDuotone(Waveform, 18);
export const DashPlusIcon = makeDuotone(PlusCircle, 17);
export const DashSendIcon = makeDuotone(PaperPlaneTilt, 17);
export const DashMailIcon = makeDuotone(EnvelopeSimple, 17);
export const DashFileIcon = makeDuotone(FileText, 17);
export const DashLinkIcon = makeDuotone(LinkSimple, 17);
export const DashUploadIcon = makeDuotone(UploadSimple, 17);
export const DashPlayIcon = makeDuotone(Play, 16);
export const DashStopIcon = makeDuotone(Stop, 16);
export const DashSpeakerIcon = makeDuotone(SpeakerHigh, 17);
export const DashTrashIcon = makeDuotone(Trash, 16);
export const DashClockIcon = makeDuotone(Clock, 16);
export const DashArrowUpRightIcon = makeDuotone(ArrowUpRight, 16);

export const AcousticWaveBar: React.FC<{
  live?: boolean;
  bars?: number;
  className?: string;
}> = ({ live = false, bars = 44, className = '' }) => {
  return (
    <div
      className={`rt-wave ${live ? 'live' : ''} ${className}`}
      aria-hidden="true"
    >
      {Array.from({ length: bars }).map((_, idx) => {
        const height = Math.round(12 + Math.abs(Math.sin(idx * 0.7) * Math.sin(idx * 0.23)) * 46);
        const delay = `${((idx % 8) * 0.08).toFixed(2)}s`;
        return (
          <i
            key={idx}
            style={{
              height: `${height}px`,
              animationDelay: delay,
            }}
          />
        );
      })}
    </div>
  );
};
