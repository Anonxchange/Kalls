import { useEffect, useRef, useState } from 'react';
import {
  Square,
  Upload,
  Play,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Volume2,
  Check,
} from 'lucide-react';
import type {
  BaseVoiceName,
  BillingRateCard,
  ClonedVoice,
  ProviderStatus,
  UserWallet,
  VoiceScript,
  WorkspaceConfig,
} from '../types';
import { blobToBase64, decodeBase64ToBytes, readJsonResponse } from '../utils/http';
import {
  extractAudioAsWavBlob,
  isSupportedVoiceFile,
  SUPPORTED_VOICE_ACCEPT,
} from '../utils/audioCodec';
import { formatVoiceEngineLabel } from '../utils/serverLabels';
import { StudioMicGlyph, StudioMicHardware } from './RealisticMic';
import ownerVoiceAvatar from '../assets/images/avatar_owner_voice_1796733443798.jpg';

interface VoiceStudioPanelProps {
  isOwner: boolean;
  workspace: WorkspaceConfig | null;
  wallet?: UserWallet | null;
  rateCard?: BillingRateCard | null;
  providerStatus: ProviderStatus | null;
  clonedVoices: ClonedVoice[];
  scripts: VoiceScript[];
  getToken: () => Promise<string>;
  onSaveVoiceProfile: (patch: Partial<WorkspaceConfig>) => Promise<void>;
  onSelectClonedVoice: (voice: ClonedVoice) => Promise<void>;
  onDeleteClonedVoice: (voiceDocId: string) => Promise<void>;
  onCreateScript: (script: {
    title: string;
    category: VoiceScript['category'];
    text: string;
  }) => Promise<void>;
  onDeleteScript: (scriptId: string) => Promise<void>;
  onRefreshWorkspace: () => Promise<void>;
}

function formatClonePriceUsd(cents: number): string {
  const usd = Math.max(0, cents) / 100;
  return usd < 0.01 ? `$${usd.toFixed(3)}` : `$${usd.toFixed(2)}`;
}

export function VoiceStudioPanel({
  isOwner,
  workspace,
  wallet,
  rateCard,
  providerStatus,
  clonedVoices,
  scripts,
  getToken,
  onSaveVoiceProfile,
  onSelectClonedVoice,
  onDeleteClonedVoice,
  onCreateScript,
  onDeleteScript,
  onRefreshWorkspace,
}: VoiceStudioPanelProps) {
  const [voiceName, setVoiceName] = useState(workspace?.voiceName || 'My Cloned Voice');
  const [stylePrompt, setStylePrompt] = useState(
    workspace?.voiceStylePrompt || 'Warm, confident, conversational tone',
  );
  const [baseVoiceName, setBaseVoiceName] = useState<BaseVoiceName>(
    workspace?.baseVoiceName || 'Charon',
  );
  const [testPhrase, setTestPhrase] = useState(
    'Hello! Thanks for reaching out today. I am reviewing your details right now.',
  );

  const [recordingSample, setRecordingSample] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [uploadingSample, setUploadingSample] = useState(false);
  const [uploadStage, setUploadStage] = useState<'extracting' | 'cloning' | 'refreshing' | ''>('');

  const [synthesizing, setSynthesizing] = useState(false);
  const [switchingVoiceId, setSwitchingVoiceId] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [warningMsg, setWarningMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [imgError, setImgError] = useState(false);

  const [scriptTitle, setScriptTitle] = useState('');
  const [scriptCategory, setScriptCategory] = useState<VoiceScript['category']>('greeting');
  const [scriptBody, setScriptBody] = useState('');
  const [savingScript, setSavingScript] = useState(false);

  const sampleRecorderRef = useRef<MediaRecorder | null>(null);
  const sampleChunksRef = useRef<Blob[]>([]);
  const sampleTimerRef = useRef<number | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewObjectUrlRef = useRef<string | null>(null);

  const freeCloneLimit = rateCard?.freeVoiceCloneLimit ?? 5;
  const extraCloneCents = rateCard?.voiceCloneExtraCents ?? 0.4; // $0.004
  const extraClonePriceLabel = formatClonePriceUsd(extraCloneCents);
  const customVoiceCount = clonedVoices.length;
  const freeRemaining = Math.max(0, freeCloneLimit - customVoiceCount);
  const nextCloneIsPaid = customVoiceCount >= freeCloneLimit;
  const balanceUsd =
    typeof wallet?.balanceUsd === 'number'
      ? wallet.balanceUsd
      : (wallet?.balanceCents ?? workspace?.balanceCents ?? 0) / 100;
  const hasEnoughBalanceForExtra = balanceUsd * 100 >= extraCloneCents;

  useEffect(() => {
    if (!workspace) return;
    if (workspace.voiceName) setVoiceName(workspace.voiceName);
    if (workspace.voiceStylePrompt) setStylePrompt(workspace.voiceStylePrompt);
    if (workspace.baseVoiceName) setBaseVoiceName(workspace.baseVoiceName);
  }, [workspace]);

  useEffect(() => {
    return () => {
      if (sampleTimerRef.current) window.clearInterval(sampleTimerRef.current);
      if (previewObjectUrlRef.current) {
        URL.revokeObjectURL(previewObjectUrlRef.current);
        previewObjectUrlRef.current = null;
      }
    };
  }, []);

  const uploadSampleBlob = async (blob: Blob, fileName?: string) => {
    setErrorMsg('');
    setWarningMsg('');
    setStatusMsg('');
    if (nextCloneIsPaid && !hasEnoughBalanceForExtra) {
      setErrorMsg(
        `You have used all ${freeCloneLimit} free custom voice clones. Extra clones cost ${extraClonePriceLabel} each from your prepaid balance (current balance: $${balanceUsd.toFixed(2)}). Top up in Numbers & Balance first.`,
      );
      return;
    }
    setUploadingSample(true);
    setUploadStage('cloning');
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 65_000);
    try {
      const base64 = await blobToBase64(blob);
      const token = await getToken();
      const desiredLabel = voiceName.trim() || `My Voice ${clonedVoices.length + 1}`;
      const resp = await fetch('/api/voice/upload-sample', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          audioBase64: base64,
          mimeType: blob.type || 'audio/webm',
          fileName: fileName || '',
          voiceName: desiredLabel,
          baseVoiceName,
          stylePrompt: stylePrompt.trim(),
        }),
        signal: controller.signal,
      });
      const data = await readJsonResponse<{
        voice?: ClonedVoice;
        cloned?: boolean;
        activated?: boolean;
        warning?: string;
        chargedCents?: number;
        chargedUsd?: number;
        freeVoicesRemaining?: number;
        error?: string;
      }>(resp);
      if (!resp.ok || !data.voice) {
        throw new Error(data.error || 'Could not clone voice sample.');
      }

      setUploadStage('refreshing');
      await Promise.race([
        onRefreshWorkspace(),
        new Promise<void>((resolve) => window.setTimeout(resolve, 15_000)),
      ]);
      const chargedLabel =
        typeof data.chargedCents === 'number' && data.chargedCents > 0
          ? ` (${formatClonePriceUsd(data.chargedCents)} deducted from balance)`
          : ` (${typeof data.freeVoicesRemaining === 'number' ? data.freeVoicesRemaining : Math.max(0, freeRemaining - 1)} of ${freeCloneLimit} free clones remaining)`;
      if (data.warning) {
        setWarningMsg(`Saved "${data.voice.name}"${chargedLabel}. ${data.warning}`);
      } else {
        setStatusMsg(
          `Cloned and activated "${data.voice.name}"${chargedLabel}. Ready to use immediately on live calls.`,
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg(
          'Voice cloning timed out before the server responded. Please try a shorter 10–25 second MP3/WAV clip and check that your Fish Audio or Cartesia key is active.',
        );
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Could not clone voice sample.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setUploadStage('');
      setUploadingSample(false);
    }
  };

  const handleToggleSampleRecording = async () => {
    setErrorMsg('');
    if (recordingSample) {
      sampleRecorderRef.current?.stop();
      if (sampleTimerRef.current) window.clearInterval(sampleTimerRef.current);
      setRecordingSample(false);
      return;
    }

    if (nextCloneIsPaid && !hasEnoughBalanceForExtra) {
      setErrorMsg(
        `You have used all ${freeCloneLimit} free custom voice clones. Extra clones cost ${extraClonePriceLabel} each from your prepaid balance. Top up in Numbers & Balance first.`,
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: { ideal: 1 },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const recorder = new MediaRecorder(stream);
      sampleChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) sampleChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(sampleChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size > 0) {
          void uploadSampleBlob(blob);
        }
      };
      sampleRecorderRef.current = recorder;
      recorder.start();
      setRecordSec(0);
      setRecordingSample(true);
      sampleTimerRef.current = window.setInterval(() => {
        setRecordSec((s) => s + 1);
      }, 1000);
    } catch {
      setErrorMsg('Microphone permission was denied or unavailable. Upload a WAV/MP3 sample instead.');
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg('');
    setWarningMsg('');
    setStatusMsg('');
    if (!isSupportedVoiceFile(file)) {
      setErrorMsg(
        'Unsupported file type. Upload MP3, WAV, M4A, MP4, MOV, AAC, OGG, FLAC, WebM, OPUS, WMA, or AMR.',
      );
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setErrorMsg('Please upload a file smaller than 50 MB (10–30 seconds of clear speech works best).');
      return;
    }
    const lowerName = (file.name || '').toLowerCase();
    const isVideoOrExtended =
      file.type.startsWith('video/') ||
      /\.(?:mp4|mov|mkv|m4a|aac|flac|opus|wma|amr)$/i.test(lowerName) ||
      file.size > 9 * 1024 * 1024;
    if (isVideoOrExtended) {
      setUploadingSample(true);
      setUploadStage('extracting');
      try {
        const extractedWav = await extractAudioAsWavBlob(file, {
          targetSampleRate: 24000,
          maxDurationSec: 60,
          timeoutMs: 15_000,
        });
        setUploadStage('');
        setUploadingSample(false);
        await uploadSampleBlob(extractedWav, file.name.replace(/\.[^.]+$/, '') + '.wav');
        return;
      } catch {
        setUploadStage('');
        setUploadingSample(false);
        // Fall back to direct server-side ffmpeg conversion when file fits within upload limit
        if (file.size > 9 * 1024 * 1024) {
          setErrorMsg(
            'Could not extract audio from this large file in the browser. Trim it to under 9 MB or export as MP3/WAV.',
          );
          return;
        }
      }
    }
    await uploadSampleBlob(file, file.name);
  };

  const handlePreviewSynthesis = async () => {
    setErrorMsg('');
    setSynthesizing(true);
    try {
      const token = await getToken();
      const resp = await fetch('/api/voice/synthesize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          text: testPhrase.trim(),
          voiceProvider: workspace?.voiceProvider || providerStatus?.activeVoiceProvider,
          voiceId: workspace?.voiceId,
          stylePrompt,
          baseVoiceName,
        }),
      });
      const data = await readJsonResponse<{
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      }>(resp);
      if (!resp.ok || !data.audioBase64) {
        throw new Error(data.error || 'Voice preview synthesis failed.');
      }
      const bytes = decodeBase64ToBytes(data.audioBase64);
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: data.mimeType || 'audio/wav' });
      const url = URL.createObjectURL(blob);
      if (previewObjectUrlRef.current) {
        URL.revokeObjectURL(previewObjectUrlRef.current);
      }
      previewObjectUrlRef.current = url;
      if (audioRef.current) {
        audioRef.current.src = url;
        void audioRef.current.play().catch(() => {});
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Preview synthesis failed.');
    } finally {
      setSynthesizing(false);
    }
  };

  const handleSaveManualSettings = async () => {
    setErrorMsg('');
    setStatusMsg('');
    try {
      await onSaveVoiceProfile({
        voiceName: voiceName.trim() || 'My Cloned Voice',
        voiceStylePrompt: stylePrompt.trim(),
        baseVoiceName,
      });
      setStatusMsg('Updated fallback voice settings.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save voice settings.');
    }
  };

  const handleSwitchVoice = async (voice: ClonedVoice) => {
    setErrorMsg('');
    setStatusMsg('');
    setSwitchingVoiceId(voice.id);
    try {
      await onSelectClonedVoice(voice);
      setStatusMsg(`Switched active call voice to "${voice.name}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not switch voice.');
    } finally {
      setSwitchingVoiceId('');
    }
  };

  const handleAddScript = async () => {
    if (!scriptTitle.trim() || !scriptBody.trim()) return;
    setSavingScript(true);
    try {
      await onCreateScript({
        title: scriptTitle.trim(),
        category: scriptCategory,
        text: scriptBody.trim(),
      });
      setScriptTitle('');
      setScriptBody('');
    } finally {
      setSavingScript(false);
    }
  };

  return (
    <div className="space-y-6">
      <audio ref={audioRef} className="hidden" />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white border border-[#140f45]/10 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4 border-b border-[#140f45]/[0.07] pb-5">
            <div className="flex items-center gap-4 min-w-0">
              {!imgError ? (
                <img
                  src={ownerVoiceAvatar}
                  alt="Voice profile portrait"
                  referrerPolicy="no-referrer"
                  onError={() => setImgError(true)}
                  className="w-16 h-16 rounded-2xl object-cover border border-[#140f45]/15 shadow-xs shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-[#f2f4fb] border border-[#140f45]/10 flex items-center justify-center text-[#6a7099] shrink-0">
                  <Volume2 className="w-6 h-6" />
                </div>
              )}
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-[#140f45] truncate">
                  {workspace?.voiceName || 'My Cloned Voice'}
                </h2>
                <p className="text-sm text-[#6a7099] mt-0.5 truncate">
                  Live Engine:{' '}
                  {providerStatus?.seedVcConfigured
                    ? 'Seed-VC Zero-Shot GPU Worker Ready'
                    : formatVoiceEngineLabel(
                        workspace?.voiceProvider || providerStatus?.activeVoiceProvider || 'self-hosted',
                      )}
                </p>
              </div>
            </div>
            <StudioMicHardware size="sm" active={recordingSample} className="hidden sm:inline-flex" />
          </div>

          {statusMsg && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          {warningMsg && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-950">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{warningMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-800">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Upload or Record Voice Sample (Instant Zero-Shot Cloning) */}
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#4e5478] mb-1.5">
                  Voice label
                </label>
                <input
                  type="text"
                  value={voiceName}
                  onChange={(e) => setVoiceName(e.target.value)}
                  placeholder="e.g. My Founder Voice"
                  className="w-full h-10 px-3 text-sm bg-white border border-[#140f45]/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4e5478] mb-1.5">
                  Default preset voice
                </label>
                <select
                  value={baseVoiceName}
                  onChange={(e) => setBaseVoiceName(e.target.value as BaseVoiceName)}
                  className="w-full h-10 px-3 text-sm bg-white border border-[#140f45]/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                >
                  <option value="Charon">Charon (Deep &amp; steady)</option>
                  <option value="Puck">Puck (Crisp &amp; upbeat)</option>
                  <option value="Fenrir">Fenrir (Direct &amp; warm)</option>
                  <option value="Kore">Kore (Clear &amp; composed)</option>
                  <option value="Zephyr">Zephyr (Light &amp; friendly)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#4e5478] mb-1.5">
                Delivery notes (optional)
              </label>
              <textarea
                rows={2}
                value={stylePrompt}
                onChange={(e) => setStylePrompt(e.target.value)}
                className="w-full p-2.5 text-sm bg-white border border-[#140f45]/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25 resize-none"
              />
            </div>

            <div className="p-4 rounded-xl bg-[#f7f8fc] border border-[#140f45]/10 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#140f45]">
                    Record or Upload Voice Sample (Instant Cloning)
                  </h3>
                  <p className="text-xs text-[#6a7099] mt-0.5">
                    Upload a 10–30 second clip (MP3, WAV, MP4, M4A, MOV, AAC, OGG, FLAC, WebM) or record live. Video audio is extracted automatically.
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 text-[11px] font-semibold font-mono tabular-nums rounded-md border whitespace-nowrap ${
                    nextCloneIsPaid
                      ? 'bg-amber-50 text-amber-950 border-amber-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}
                >
                  {nextCloneIsPaid
                    ? `Extra clone: ${extraClonePriceLabel}`
                    : `${Math.min(customVoiceCount, freeCloneLimit)}/${freeCloneLimit} free clones used`}
                </span>
              </div>

              <div
                className={`text-xs rounded-lg px-3 py-2 border ${
                  nextCloneIsPaid
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : 'bg-white border-[#140f45]/10 text-[#4e5478]'
                }`}
              >
                {nextCloneIsPaid ? (
                  <>
                    You have reached your <span className="font-semibold">{freeCloneLimit} free custom voice</span> limit (outside default preset voices). Additional clones cost{' '}
                    <span className="font-mono font-semibold">{extraClonePriceLabel}</span> each from your prepaid balance (current balance:{' '}
                    <span className="font-mono font-semibold">${balanceUsd.toFixed(balanceUsd % 0.01 !== 0 ? 3 : 2)}</span>).
                  </>
                ) : (
                  <>
                    Includes <span className="font-semibold">{freeCloneLimit} free custom cloned voices</span> (outside the 5 default preset voices). You have{' '}
                    <span className="font-semibold">{freeRemaining} free</span> left; extra clones after {freeCloneLimit} cost only{' '}
                    <span className="font-mono font-semibold">{extraClonePriceLabel}</span> each from your balance.
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleToggleSampleRecording}
                  disabled={uploadingSample}
                  className={`h-10 px-4 inline-flex items-center gap-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    recordingSample
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-[#c9ff5c] hover:bg-[#befa4b] text-[#140f45] font-bold'
                  }`}
                >
                  {recordingSample ? <Square className="w-4 h-4" /> : <StudioMicGlyph className="w-4 h-4" />}
                  {recordingSample
                    ? `Stop & Clone (${recordSec}s)`
                    : uploadingSample
                      ? uploadStage === 'extracting'
                        ? 'Extracting Audio...'
                        : uploadStage === 'refreshing'
                          ? 'Activating Voice...'
                          : 'Cloning Voice...'
                      : nextCloneIsPaid
                        ? `Record & Clone (${extraClonePriceLabel})`
                        : 'Record & Clone'}
                </button>

                <label className="h-10 px-4 inline-flex items-center gap-2 text-sm font-medium text-[#2d325a] bg-white border border-[#140f45]/10 hover:bg-[#eef0fa] rounded-lg cursor-pointer transition-colors whitespace-nowrap shrink-0">
                  <Upload className="w-4 h-4" />
                  {nextCloneIsPaid
                    ? `Upload Audio / MP4 (${extraClonePriceLabel})`
                    : 'Upload Audio / MP4'}
                  <input
                    type="file"
                    accept={SUPPORTED_VOICE_ACCEPT}
                    className="hidden"
                    disabled={uploadingSample}
                    onChange={(e) => {
                      void handleFileUpload(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>

                {isOwner && (
                  <button
                    type="button"
                    onClick={handleSaveManualSettings}
                    className="h-10 px-3.5 text-sm font-medium text-[#2d325a] hover:text-[#140f45] border border-[#140f45]/10 bg-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Save Default Notes
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="border-t border-[#140f45]/[0.07] pt-4 space-y-3">
            <label className="block text-xs font-medium text-[#4e5478]">
              Test &amp; hear active voice
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={testPhrase}
                onChange={(e) => setTestPhrase(e.target.value)}
                className="flex-1 h-10 px-3 text-sm bg-white border border-[#140f45]/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
              />
              <button
                type="button"
                onClick={handlePreviewSynthesis}
                disabled={synthesizing || !testPhrase.trim()}
                className="h-10 px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-white bg-[#140f45] hover:bg-[#221b69] shadow-2xs disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
                {synthesizing ? 'Synthesizing...' : 'Play Preview'}
              </button>
            </div>
          </div>
        </section>

        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white border border-[#140f45]/10 rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-[#140f45]">Your Private Voices</h2>
                <p className="text-sm text-[#6a7099] mt-0.5">
                  {clonedVoices.length} custom {clonedVoices.length === 1 ? 'voice' : 'voices'} saved ({freeCloneLimit} free, then {extraClonePriceLabel} each).
                </p>
              </div>
            </div>

            {clonedVoices.length === 0 ? (
              <div className="py-6 px-4 text-center text-xs text-[#6a7099] border border-dashed border-[#140f45]/10 rounded-xl">
                No custom voices cloned yet. Record or upload an audio clip on the left to clone instantly.
              </div>
            ) : (
              <div className="divide-y divide-[#140f45]/[0.07] max-h-[320px] overflow-y-auto">
                {clonedVoices.map((voice) => {
                  const isActive = workspace?.activeVoiceDocId === voice.id;
                  const isLegacyUnregistered =
                    voice.voiceProvider === 'self-hosted' &&
                    providerStatus?.activeVoiceProvider !== 'self-hosted' &&
                    !providerStatus?.seedVcConfigured;
                  const isPresetMatched = voice.voiceProvider === 'gemini-voice-design';

                  return (
                    <div
                      key={voice.id}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-medium text-[#140f45]">
                          <span className="truncate">{voice.name}</span>
                        </div>
                        <div
                          className={`text-xs mt-0.5 font-medium ${
                            isLegacyUnregistered || isPresetMatched
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {isLegacyUnregistered
                            ? 'Not registered with voice engine — re-upload to activate'
                            : isPresetMatched
                              ? `Preset-matched (${voice.baseVoiceName || 'Charon'}) — add cloning key for exact voice`
                              : `Ready for live calls (${formatVoiceEngineLabel(voice.voiceProvider)})`}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isActive ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg whitespace-nowrap">
                            <Check className="w-3 h-3" />
                            Active
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={switchingVoiceId === voice.id}
                            onClick={() => void handleSwitchVoice(voice)}
                            className="h-8 px-3 text-xs font-medium text-[#4327d1] bg-[#5b3df5]/[0.07] hover:bg-[#5b3df5]/[0.13] border border-[#5b3df5]/22 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                          >
                            {switchingVoiceId === voice.id ? 'Switching...' : 'Use Voice'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void onDeleteClonedVoice(voice.id)}
                          title="Delete voice and stored audio files"
                          className="p-1.5 text-[#858bb3] hover:text-rose-700 rounded-md transition-colors shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white border border-[#140f45]/10 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-[#140f45]">Quick-Speak Scripts</h2>
              <p className="text-sm text-[#6a7099] mt-0.5">
                Saved phrases staff can trigger in one click during active calls.
              </p>
            </div>

            <div className="space-y-3 p-4 rounded-xl bg-[#f7f8fc] border border-[#140f45]/10">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={scriptTitle}
                  onChange={(e) => setScriptTitle(e.target.value)}
                  placeholder="Script title (e.g. Confirm 2 PM)"
                  className="h-9 px-3 text-sm bg-white border border-[#140f45]/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                />
                <select
                  value={scriptCategory}
                  onChange={(e) => setScriptCategory(e.target.value as VoiceScript['category'])}
                  className="h-9 px-3 text-sm bg-white border border-[#140f45]/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25"
                >
                  <option value="greeting">Greeting</option>
                  <option value="appointment">Appointment</option>
                  <option value="follow-up">Follow-up</option>
                  <option value="billing">Billing</option>
                  <option value="support">Support</option>
                </select>
              </div>
              <textarea
                rows={2}
                value={scriptBody}
                onChange={(e) => setScriptBody(e.target.value)}
                placeholder="Exact words to speak..."
                className="w-full p-2.5 text-sm bg-white border border-[#140f45]/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5b3df5]/25 resize-none"
              />
              <button
                type="button"
                onClick={handleAddScript}
                disabled={savingScript || !scriptTitle.trim() || !scriptBody.trim()}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium text-[#140f45] bg-[#c9ff5c] hover:bg-[#befa4b] font-bold disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                {savingScript ? 'Saving...' : 'Add Script'}
              </button>
            </div>

            <div className="divide-y divide-[#140f45]/[0.07] max-h-[280px] overflow-y-auto">
              {scripts.length === 0 ? (
                <p className="text-sm text-[#6a7099] py-6 text-center">No scripts added yet.</p>
              ) : (
                scripts.map((sc) => (
                  <div key={sc.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-medium text-[#140f45]">
                        <span className="truncate">{sc.title}</span>
                        <span className="text-xs font-normal text-[#858bb3]">· {sc.category}</span>
                      </div>
                      <p className="text-xs text-[#4e5478] mt-0.5">{sc.text}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteScript(sc.id)}
                      className="p-1.5 text-[#858bb3] hover:text-rose-700 rounded-md transition-colors shrink-0"
                      title="Delete script"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
