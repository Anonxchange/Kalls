import portraitOchre from '../assets/images/voice_portrait_ochre_1797931399388.jpg';
import portraitTerracotta from '../assets/images/voice_portrait_terracotta_1797931399616.jpg';
import portraitCobalt from '../assets/images/voice_portrait_cobalt_1797931399651.jpg';
import portraitNeonNight from '../assets/images/voice_portrait_neon_night_1797931948335.jpg';
import portraitSunlitPark from '../assets/images/voice_portrait_sunlit_park_1797931948266.jpg';
import portraitStudioPlum from '../assets/images/voice_portrait_studio_plum_1797931949699.jpg';
import portraitGardenSoft from '../assets/images/voice_portrait_garden_soft_1797931952611.jpg';
import portraitArchitecturalSteps from '../assets/images/voice_portrait_architectural_steps_1797931951838.jpg';
import portraitMagentaBlue from '../assets/images/voice_portrait_magenta_blue_1797931949494.jpg';
import type { DeepgramAuraVoiceId, VoiceAgentConfig } from '../types';

export interface AgentAvatarPreset {
  id: string;
  label: string;
  src: string;
  preCroppedCircle?: boolean;
}

export const AGENT_AVATAR_PRESETS: AgentAvatarPreset[] = [
  { id: 'thalia', label: 'Warm Studio', src: portraitOchre, preCroppedCircle: true },
  { id: 'apollo', label: 'Terracotta', src: portraitTerracotta, preCroppedCircle: true },
  { id: 'orion', label: 'Midnight Studio', src: portraitNeonNight },
  { id: 'athena', label: 'Natural Daylight', src: portraitGardenSoft },
  { id: 'andromeda', label: 'Cobalt Studio', src: portraitCobalt },
  { id: 'zeus', label: 'Golden Hour', src: portraitSunlitPark },
  { id: 'luna', label: 'Soft Neutral', src: portraitStudioPlum },
  { id: 'brand', label: 'Modern Editorial', src: portraitArchitecturalSteps },
  { id: 'executive', label: 'Executive Portrait', src: portraitMagentaBlue },
];

const AURA_MODEL_TO_AVATAR_ID: Record<DeepgramAuraVoiceId, string> = {
  'aura-2-thalia-en': 'thalia',
  'aura-2-apollo-en': 'apollo',
  'aura-2-athena-en': 'athena',
  'aura-2-orion-en': 'orion',
  'aura-2-andromeda-en': 'andromeda',
  'aura-2-zeus-en': 'zeus',
  'aura-2-arcas-en': 'executive',
  'aura-2-luna-en': 'luna',
};

export function getAgentAvatar(
  agent: Pick<VoiceAgentConfig, 'id' | 'avatarId' | 'auraVoiceModel' | 'voiceEngine'>,
  fallbackIndex = 0,
): AgentAvatarPreset {
  if (agent.avatarId) {
    const explicit = AGENT_AVATAR_PRESETS.find((preset) => preset.id === agent.avatarId);
    if (explicit) return explicit;
  }

  if (agent.voiceEngine === 'cloned-voice') {
    const brandPreset = AGENT_AVATAR_PRESETS.find((preset) => preset.id === 'brand');
    if (brandPreset) return brandPreset;
  }

  if (agent.auraVoiceModel && AURA_MODEL_TO_AVATAR_ID[agent.auraVoiceModel]) {
    const voicePreset = AGENT_AVATAR_PRESETS.find(
      (preset) => preset.id === AURA_MODEL_TO_AVATAR_ID[agent.auraVoiceModel!],
    );
    if (voicePreset) return voicePreset;
  }

  return AGENT_AVATAR_PRESETS[Math.abs(fallbackIndex) % AGENT_AVATAR_PRESETS.length];
}
