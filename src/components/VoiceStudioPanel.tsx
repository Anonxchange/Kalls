import { useEffect, useRef, useState } from 'react';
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
import { AcousticWaveBar, getPersonInitials } from './DashboardIcons';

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

const SCRIPT_CATEGORIES: Array<{ id: VoiceScript['category']; label: string }> = [
  { id: 'greeting', label: 'Greeting' },
  { id: 'appointment', label: 'Appointment' },
  { id: 'follow-up', label: 'Follow-up' },
  { id: 'billing', label: 'Billing' },
  { id: 'support', label: 'Support' },
];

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
  const [playingScriptId, setPlayingScriptId] = useState('');
  const [switchingVoiceId, setSwitchingVoiceId] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [warningMsg, setWarningMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [activeCategory, setActiveCategory] = useState<VoiceScript['category']>('greeting');
  const [showAddScript, setShowAddScript] = useState(false);
  const [scriptTitle, setScriptTitle] = useState('');
  const [scriptCategory, setScriptCategory] = useState<VoiceScript['category']>('greeting');
  const [scriptBody, setScriptBody] = useState('');
  const [savingScript, setSavingScript] = useState(false);

  const sampleRecorderRef = useRef<MediaRecorder | null>(null);
  const sampleChunksRef = useRef<Blob[]>([]);
  const sampleTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewObjectUrlRef = useRef<string | null>(null);

  const freeCloneLimit = rateCard?.freeVoiceCloneLimit ?? 5;
  const extraCloneCents = rateCard?.voiceCloneExtraCents ?? 0.4;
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
        `You have used all ${freeCloneLimit} free custom voice clones. Extra clones cost ${extraClonePriceLabel} each from your balance ($${balanceUsd.toFixed(2)}). Top up in Numbers and balance first.`,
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
        warning?: string;
        chargedCents?: number;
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
          : ` (${typeof data.freeVoicesRemaining === 'number' ? data.freeVoicesRemaining : Math.max(0, freeRemaining - 1)} of ${freeCloneLimit} free left)`;
      if (data.warning) {
        setWarningMsg(`Saved "${data.voice.name}"${chargedLabel}. ${data.warning}`);
      } else {
        setStatusMsg(`Cloned and activated "${data.voice.name}"${chargedLabel}.`);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg('Voice cloning timed out. Try a shorter 10–25 second MP3/WAV clip.');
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
        `You have used all ${freeCloneLimit} free custom voice clones. Extra clones cost ${extraClonePriceLabel} each.`,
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
        if (blob.size > 0) void uploadSampleBlob(blob);
      };
      sampleRecorderRef.current = recorder;
      recorder.start();
      setRecordSec(0);
      setRecordingSample(true);
      sampleTimerRef.current = window.setInterval(() => {
        setRecordSec((s) => s + 1);
      }, 1000);
    } catch {
      setErrorMsg('Microphone permission was denied. Upload a WAV or MP3 clip instead.');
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
      setErrorMsg('Please upload a file smaller than 50 MB.');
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
        if (file.size > 9 * 1024 * 1024) {
          setErrorMsg('Could not extract audio from this file. Export as MP3/WAV under 9 MB.');
          return;
        }
      }
    }
    await uploadSampleBlob(file, file.name);
  };

  const playSynthesizedText = async (text: string, scriptId?: string) => {
    const clean = text.trim();
    if (!clean) return;
    setErrorMsg('');
    setSynthesizing(true);
    if (scriptId) setPlayingScriptId(scriptId);
    try {
      const token = await getToken();
      const resp = await fetch('/api/voice/synthesize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          text: clean,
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
      if (previewObjectUrlRef.current) URL.revokeObjectURL(previewObjectUrlRef.current);
      previewObjectUrlRef.current = url;
      if (audioRef.current) {
        audioRef.current.src = url;
        void audioRef.current.play().catch(() => {});
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Preview synthesis failed.');
    } finally {
      setSynthesizing(false);
      setPlayingScriptId('');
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
      setStatusMsg('Updated default voice notes.');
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

  const handleAddScript = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scriptTitle.trim() || !scriptBody.trim()) return;
    setSavingScript(true);
    try {
      await onCreateScript({
        title: scriptTitle.trim(),
        category: scriptCategory,
        text: scriptBody.trim(),
      });
      setActiveCategory(scriptCategory);
      setScriptTitle('');
      setScriptBody('');
      setShowAddScript(false);
    } finally {
      setSavingScript(false);
    }
  };

  const filteredScripts = scripts.filter((s) => s.category === activeCategory);

  return (
    <div className="rt-grid">
      <audio ref={audioRef} className="hidden" />

      {/* Left: Your private voices — exact HTML .card.s7 */}
      <section className="rt-card rt-s7">
        <h3>Your private voices</h3>
        <AcousticWaveBar live={recordingSample || synthesizing} bars={48} />

        {clonedVoices.length === 0 ? (
          <p className="rt-m mb-4">
            No custom voices cloned yet. Upload a 10–30 second recording or record on the right.
          </p>
        ) : (
          <div className="mb-4">
            {clonedVoices.map((voice, idx) => {
              const isActive = workspace?.activeVoiceDocId === voice.id;
              const detail =
                voice.voiceProvider === 'gemini-voice-design'
                  ? `Preset-matched (${voice.baseVoiceName || 'Charon'})`
                  : isActive
                    ? `Used for calls · ${formatVoiceEngineLabel(voice.voiceProvider)}`
                    : formatVoiceEngineLabel(voice.voiceProvider);
              return (
                <div key={voice.id} className={idx === 0 ? 'rt-row rt-row-first' : 'rt-row'}>
                  <span className="rt-av">{getPersonInitials(voice.name)}</span>
                  <div className="rt-row-who">
                    <b>{voice.name}</b>
                    <small>{detail}</small>
                  </div>
                  <div className="rt-bar">
                    {isActive ? (
                      <span className="rt-tag rt-tag-ok">Active</span>
                    ) : (
                      <button
                        type="button"
                        className="rt-btn"
                        disabled={switchingVoiceId === voice.id}
                        onClick={() => void handleSwitchVoice(voice)}
                      >
                        {switchingVoiceId === voice.id ? 'Switching...' : 'Set active'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="rt-btn rt-btn-sm"
                      onClick={() => void onDeleteClonedVoice(voice.id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-auto pt-3 border-t border-[var(--rt-line)]">
          <label className="block mb-2">
            <span className="rt-field-label">Test active voice</span>
          </label>
          <div className="rt-ask mb-0">
            <input
              type="text"
              className="rt-input"
              value={testPhrase}
              onChange={(e) => setTestPhrase(e.target.value)}
              placeholder="Type a line to preview your voice"
            />
            <button
              type="button"
              className="rt-btn rt-btn-primary"
              disabled={synthesizing || !testPhrase.trim()}
              onClick={() => void playSynthesizedText(testPhrase)}
            >
              {synthesizing && !playingScriptId ? 'Playing...' : 'Play'}
            </button>
          </div>
        </div>
      </section>

      {/* Right: Add a voice — exact HTML .card.s5 */}
      <section className="rt-card rt-s5">
        <h3>Add a voice</h3>

        <div className="space-y-3">
          <label className="block">
            <span className="rt-field-label">Voice label</span>
            <input
              type="text"
              className="rt-input"
              value={voiceName}
              onChange={(e) => setVoiceName(e.target.value)}
              placeholder="e.g. My Voice"
            />
          </label>

          <label className="block">
            <span className="rt-field-label">Default preset voice</span>
            <select
              className="rt-input"
              value={baseVoiceName}
              onChange={(e) => setBaseVoiceName(e.target.value as BaseVoiceName)}
            >
              <option value="Charon">Charon (Deep &amp; steady)</option>
              <option value="Puck">Puck (Crisp &amp; upbeat)</option>
              <option value="Fenrir">Fenrir (Direct &amp; warm)</option>
              <option value="Kore">Kore (Clear &amp; composed)</option>
              <option value="Zephyr">Zephyr (Light &amp; friendly)</option>
            </select>
          </label>

          <label className="block">
            <span className="rt-field-label">Delivery notes</span>
            <input
              type="text"
              className="rt-input"
              value={stylePrompt}
              onChange={(e) => setStylePrompt(e.target.value)}
              placeholder="Optional"
            />
          </label>

          <label className="block">
            <span className="rt-field-label">
              Recording (
              {nextCloneIsPaid
                ? `extra clone ${extraClonePriceLabel}`
                : `${Math.min(customVoiceCount, freeCloneLimit)}/${freeCloneLimit} free used`}
              )
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept={SUPPORTED_VOICE_ACCEPT}
              disabled={uploadingSample}
              className="rt-input"
              onChange={(e) => {
                void handleFileUpload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>

          <div className="rt-bar pt-1">
            <button
              type="button"
              className="rt-btn rt-btn-primary"
              disabled={uploadingSample}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploadingSample
                ? uploadStage === 'extracting'
                  ? 'Extracting...'
                  : uploadStage === 'refreshing'
                    ? 'Activating...'
                    : 'Cloning...'
                : 'Upload recording'}
            </button>
            <button
              type="button"
              className={recordingSample ? 'rt-btn rt-btn-lime' : 'rt-btn'}
              disabled={uploadingSample}
              onClick={() => void handleToggleSampleRecording()}
            >
              {recordingSample ? `Stop & clone (${recordSec}s)` : 'Record'}
            </button>
            {isOwner && (
              <button type="button" className="rt-btn" onClick={() => void handleSaveManualSettings()}>
                Save default notes
              </button>
            )}
          </div>

          {statusMsg && <p className="text-xs text-emerald-700 font-medium">{statusMsg}</p>}
          {warningMsg && <p className="text-xs text-amber-800 font-medium">{warningMsg}</p>}
          {errorMsg && <p className="text-xs text-rose-700 font-medium">{errorMsg}</p>}
        </div>
      </section>

      {/* Bottom full-width: Quick-speak scripts — exact HTML .card.s12 */}
      <section className="rt-card rt-s12">
        <h3>Quick-speak scripts</h3>

        <div className="mb-3">
          <div className="rt-tabs">
            {SCRIPT_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={activeCategory === cat.id ? 'on' : ''}
                onClick={() => {
                  setActiveCategory(cat.id);
                  setScriptCategory(cat.id);
                }}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {filteredScripts.length === 0 ? (
          <p className="rt-m mb-3">
            No scripts in {SCRIPT_CATEGORIES.find((c) => c.id === activeCategory)?.label} yet.
          </p>
        ) : (
          <div className="mb-3">
            {filteredScripts.map((sc, idx) => (
              <div key={sc.id} className={idx === 0 ? 'rt-row rt-row-first' : 'rt-row'}>
                <span className="rt-av">{getPersonInitials(sc.title)}</span>
                <div className="rt-row-who">
                  <b>{sc.title}</b>
                  <small>{sc.text}</small>
                </div>
                <div className="rt-bar">
                  <button
                    type="button"
                    className="rt-btn"
                    disabled={synthesizing}
                    onClick={() => void playSynthesizedText(sc.text, sc.id)}
                  >
                    {playingScriptId === sc.id ? 'Playing...' : 'Play'}
                  </button>
                  <button
                    type="button"
                    className="rt-btn rt-btn-sm"
                    onClick={() => void onDeleteScript(sc.id)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {showAddScript ? (
          <form onSubmit={handleAddScript} className="pt-3 border-t border-[var(--rt-line)] space-y-3">
            <div className="rt-g">
              <label className="block">
                <span className="rt-field-label">Script title</span>
                <input
                  type="text"
                  className="rt-input"
                  value={scriptTitle}
                  onChange={(e) => setScriptTitle(e.target.value)}
                  placeholder="e.g. Confirm 2 PM appointment"
                />
              </label>
              <label className="block">
                <span className="rt-field-label">Category</span>
                <select
                  className="rt-input"
                  value={scriptCategory}
                  onChange={(e) => setScriptCategory(e.target.value as VoiceScript['category'])}
                >
                  {SCRIPT_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block">
              <span className="rt-field-label">Exact words to speak</span>
              <input
                type="text"
                className="rt-input"
                value={scriptBody}
                onChange={(e) => setScriptBody(e.target.value)}
                placeholder="Hello, how can I help today?"
              />
            </label>
            <div className="rt-bar">
              <button
                type="submit"
                className="rt-btn rt-btn-primary"
                disabled={savingScript || !scriptTitle.trim() || !scriptBody.trim()}
              >
                {savingScript ? 'Saving...' : 'Save script'}
              </button>
              <button
                type="button"
                className="rt-btn"
                onClick={() => setShowAddScript(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="rt-bar">
            <button
              type="button"
              className="rt-btn"
              onClick={() => {
                setScriptCategory(activeCategory);
                setShowAddScript(true);
              }}
            >
              Add script
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
