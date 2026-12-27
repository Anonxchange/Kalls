import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Mic,
  MicOff,
  PhoneCall,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { RelaytoneBrandMark } from './LandingIcons';

interface OpenSlot {
  iso: string;
  label: string;
}

interface PublicAgentPayload {
  ok: boolean;
  slug: string;
  workspaceName: string;
  accentColor: string;
  logoUrl?: string;
  agent: {
    id: string;
    name: string;
    role: string;
    greeting: string;
    language: string;
  };
  smartRouterEnabled: boolean;
  bookingEnabled: boolean;
  bookingTitle: string;
  openSlots: OpenSlot[];
}

interface ChatTurn {
  from: 'agent' | 'caller';
  text: string;
  agentName?: string;
  routedRuleLabel?: string;
}

interface PublicCallAgentPageProps {
  slug: string;
  embedded?: boolean;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export const PublicCallAgentPage: React.FC<PublicCallAgentPageProps> = ({
  slug,
  embedded = false,
}) => {
  const [info, setInfo] = useState<PublicAgentPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [inputText, setInputText] = useState('');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [activeAgentName, setActiveAgentName] = useState('');
  const [routedBadge, setRoutedBadge] = useState('');
  const [openSlots, setOpenSlots] = useState<OpenSlot[]>([]);
  const [showBooking, setShowBooking] = useState(false);
  const [selectedSlotIso, setSelectedSlotIso] = useState('');
  const [bookName, setBookName] = useState('');
  const [bookPhone, setBookPhone] = useState('');
  const [bookEmail, setBookEmail] = useState('');
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingConfirmed, setBookingConfirmed] = useState('');
  const [bookingError, setBookingError] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void (async () => {
      try {
        const resp = await fetch(`/api/public/agent/${encodeURIComponent(slug)}`);
        const data = (await resp.json().catch(() => ({}))) as PublicAgentPayload & { error?: string };
        if (!resp.ok || !data.ok) {
          throw new Error(data.error || 'Could not load this AI voice link.');
        }
        if (!active) return;
        setInfo(data);
        setActiveAgentName(data.agent.name);
        setOpenSlots(data.openSlots || []);
        if (data.openSlots?.[0]) {
          setSelectedSlotIso(data.openSlots[0].iso);
        }
        setMessages([{ from: 'agent', text: data.agent.greeting, agentName: data.agent.name }]);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'This voice link is unavailable.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      if (audioElRef.current) {
        audioElRef.current.pause();
      }
    };
  }, [slug]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const playBase64Audio = (b64: string, mimeType: string) => {
    if (!b64) return;
    try {
      if (audioElRef.current) {
        audioElRef.current.pause();
      }
      const el = new Audio(`data:${mimeType || 'audio/wav'};base64,${b64}`);
      audioElRef.current = el;
      setSpeaking(true);
      el.onended = () => setSpeaking(false);
      el.onerror = () => setSpeaking(false);
      void el.play().catch(() => setSpeaking(false));
    } catch {
      setSpeaking(false);
    }
  };

  const sendTurn = async (payload: { message?: string; audioBase64?: string; mimeType?: string; mode?: 'greeting' | 'turn' }) => {
    if (!info || busy) return;
    setBusy(true);
    setError('');
    try {
      const historyForServer = messages.slice(-8).map((m) => ({ from: m.from, text: m.text }));
      const resp = await fetch(`/api/public/agent/${encodeURIComponent(info.slug)}/turn`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          history: historyForServer,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        transcript?: string;
        reply?: string;
        audioBase64?: string;
        mimeType?: string;
        agentName?: string;
        routedRuleLabel?: string;
        openSlots?: OpenSlot[];
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not reach the AI assistant.');
      }
      if (data.openSlots) setOpenSlots(data.openSlots);
      if (data.agentName) setActiveAgentName(data.agentName);
      if (data.routedRuleLabel) setRoutedBadge(data.routedRuleLabel);

      setMessages((prev) => {
        const next = [...prev];
        if (payload.audioBase64 && data.transcript) {
          next.push({ from: 'caller', text: data.transcript });
        }
        if (data.reply) {
          next.push({
            from: 'agent',
            text: data.reply,
            agentName: data.agentName || activeAgentName,
            routedRuleLabel: data.routedRuleLabel || undefined,
          });
        }
        return next;
      });
      if (data.audioBase64) {
        playBase64Audio(data.audioBase64, data.mimeType || 'audio/wav');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inputText.trim();
    if (!clean || busy) return;
    setInputText('');
    setMessages((prev) => [...prev, { from: 'caller', text: clean }]);
    await sendTurn({ message: clean, mode: 'turn' });
  };

  const handleToggleMic = async () => {
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }
    if (busy) return;
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 400) return;
        void (async () => {
          const buf = await blob.arrayBuffer();
          const b64 = arrayBufferToBase64(buf);
          await sendTurn({
            audioBase64: b64,
            mimeType: blob.type || 'audio/webm',
            mode: 'turn',
          });
        })();
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError('Microphone access was blocked. You can still type your message below.');
    }
  };

  const handleBookSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!info || !selectedSlotIso || !bookName.trim() || !bookPhone.trim()) {
      setBookingError('Enter your name, phone number, and pick a time slot.');
      return;
    }
    setBookingBusy(true);
    setBookingError('');
    try {
      const resp = await fetch(`/api/public/agent/${encodeURIComponent(info.slug)}/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: bookName.trim(),
          customerPhone: bookPhone.trim(),
          customerEmail: bookEmail.trim() || undefined,
          slotIso: selectedSlotIso,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        booking?: { startIso: string };
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not confirm appointment.');
      }
      const bookedLabel =
        openSlots.find((s) => s.iso === selectedSlotIso)?.label || selectedSlotIso;
      setBookingConfirmed(`Confirmed for ${bookedLabel}`);
      setOpenSlots((prev) => prev.filter((s) => s.iso !== selectedSlotIso));
      setMessages((prev) => [
        ...prev,
        {
          from: 'agent',
          text: `You're all set, ${bookName.trim()}! Your ${info.bookingTitle} is confirmed for ${bookedLabel}.`,
          agentName: activeAgentName,
        },
      ]);
      setShowBooking(false);
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Could not book that slot.');
    } finally {
      setBookingBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f6f6fb] flex items-center justify-center p-6">
        <div className="rounded-2xl bg-white border border-[#140f45]/10 px-5 py-4 flex items-center gap-3 text-sm font-semibold text-[#140f45] shadow-sm">
          <RelaytoneBrandMark size={24} />
          <span>Connecting to AI Voice Agent...</span>
        </div>
      </div>
    );
  }

  if (!info) {
    return (
      <div className="min-h-screen bg-[#f6f6fb] flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl bg-white border border-[#140f45]/10 p-6 text-center space-y-2 shadow-sm">
          <p className="text-base font-bold text-[#140f45]">Voice link unavailable</p>
          <p className="text-xs text-[#62678a]">{error || 'This public AI assistant link could not be found.'}</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        embedded
          ? 'h-screen w-full bg-white flex flex-col overflow-hidden'
          : 'min-h-screen bg-gradient-to-br from-[#f4f3ff] via-[#f8f9fc] to-[#edf7f6] flex items-center justify-center p-4'
      }
    >
      <div
        className={
          embedded
            ? 'flex-1 flex flex-col h-full overflow-hidden'
            : 'w-full max-w-lg rounded-3xl bg-white border border-[#140f45]/10 shadow-xl overflow-hidden flex flex-col max-h-[90vh]'
        }
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#140f45]/8 bg-[#fbfbfe] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {info.logoUrl ? (
              <img
                src={info.logoUrl}
                alt={info.workspaceName}
                className="w-10 h-10 rounded-xl object-cover border border-[#140f45]/10 shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-[#140f45] text-white flex items-center justify-center shrink-0">
                <PhoneCall className="w-4 h-4" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-sm font-bold text-[#140f45] truncate">{info.workspaceName}</h1>
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                  Live AI
                </span>
              </div>
              <p className="text-xs text-[#62678a] truncate">
                {activeAgentName || info.agent.name} · {info.agent.role}
              </p>
            </div>
          </div>

          {info.bookingEnabled && openSlots.length > 0 && (
            <button
              type="button"
              onClick={() => setShowBooking((v) => !v)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-[#140f45]/15 bg-white text-[#140f45] hover:bg-[#f4f3ff] transition cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5 text-[#5b3df5]" />
              {showBooking ? 'Hide slots' : 'Book time'}
            </button>
          )}
        </div>

        {/* Voice Orb & Status Bar */}
        <div className="px-5 py-3 bg-gradient-to-r from-[#140f45]/[0.03] to-[#5b3df5]/[0.05] border-b border-[#140f45]/8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => void handleToggleMic()}
              disabled={busy}
              aria-label={recording ? 'Stop speaking' : 'Tap to speak'}
              className={`w-11 h-11 rounded-full flex items-center justify-center text-white shadow-md transition cursor-pointer shrink-0 ${
                recording
                  ? 'bg-rose-600 animate-pulse'
                  : speaking
                    ? 'bg-emerald-600'
                    : 'bg-[#5b3df5] hover:bg-[#492ce0]'
              }`}
            >
              {recording ? <MicOff className="w-5 h-5" /> : speaking ? <Volume2 className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#140f45]">
                {recording
                  ? 'Listening... tap mic when done'
                  : busy
                    ? `${activeAgentName} is replying...`
                    : speaking
                      ? `${activeAgentName} is speaking`
                      : 'Tap the mic to speak live, or type below'}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                {routedBadge && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                    <Sparkles className="w-2.5 h-2.5" />
                    Routed: {routedBadge}
                  </span>
                )}
                {bookingConfirmed && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                    <CheckCircle2 className="w-2.5 h-2.5" />
                    {bookingConfirmed}
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => void sendTurn({ mode: 'greeting' })}
            className="text-[11px] font-semibold text-[#5b3df5] hover:underline shrink-0 cursor-pointer"
          >
            Hear greeting
          </button>
        </div>

        {/* Inline Calendar Slot Booking Drawer */}
        {showBooking && info.bookingEnabled && (
          <form
            onSubmit={handleBookSlot}
            className="px-5 py-3.5 bg-[#f7f6ff] border-b border-[#5b3df5]/15 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[#140f45]">Book {info.bookingTitle}</p>
              <span className="text-[11px] text-[#62678a]">{openSlots.length} open slots</span>
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
              {openSlots.slice(0, 8).map((slot) => (
                <button
                  key={slot.iso}
                  type="button"
                  onClick={() => setSelectedSlotIso(slot.iso)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                    selectedSlotIso === slot.iso
                      ? 'bg-[#5b3df5] text-white border-[#5b3df5]'
                      : 'bg-white text-[#140f45] border-[#140f45]/15 hover:border-[#5b3df5]'
                  }`}
                >
                  {slot.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={bookName}
                onChange={(e) => setBookName(e.target.value)}
                placeholder="Your name *"
                className="px-3 py-1.5 rounded-xl border border-[#140f45]/15 bg-white text-xs text-[#140f45]"
                required
              />
              <input
                type="tel"
                value={bookPhone}
                onChange={(e) => setBookPhone(e.target.value)}
                placeholder="Phone (+14155550199) *"
                className="px-3 py-1.5 rounded-xl border border-[#140f45]/15 bg-white text-xs text-[#140f45]"
                required
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="email"
                value={bookEmail}
                onChange={(e) => setBookEmail(e.target.value)}
                placeholder="Email (optional)"
                className="flex-1 px-3 py-1.5 rounded-xl border border-[#140f45]/15 bg-white text-xs text-[#140f45]"
              />
              <button
                type="submit"
                disabled={bookingBusy}
                className="px-3.5 py-1.5 rounded-xl bg-[#140f45] text-white text-xs font-semibold hover:bg-[#231b6e] transition cursor-pointer disabled:opacity-50"
              >
                {bookingBusy ? 'Booking...' : 'Confirm'}
              </button>
            </div>
            {bookingError && <p className="text-[11px] text-rose-700 font-medium">{bookingError}</p>}
          </form>
        )}

        {/* Transcript */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 bg-white min-h-[240px]">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`flex flex-col ${m.from === 'caller' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  m.from === 'caller'
                    ? 'bg-[#140f45] text-white rounded-br-md'
                    : 'bg-[#f4f4fa] text-[#140f45] rounded-bl-md border border-[#140f45]/6'
                }`}
              >
                {m.from === 'agent' && (
                  <p className="text-[10px] font-semibold text-[#5b3df5] mb-0.5">
                    {m.agentName || activeAgentName}
                    {m.routedRuleLabel ? ` · ${m.routedRuleLabel}` : ''}
                  </p>
                )}
                <p>{m.text}</p>
              </div>
            </div>
          ))}
          <div ref={scrollEndRef} />
        </div>

        {error && (
          <div className="px-5 py-2 bg-rose-50 border-t border-rose-200 text-[11px] font-medium text-rose-700">
            {error}
          </div>
        )}

        {/* Text Fallback Input */}
        <form
          onSubmit={handleSendText}
          className="px-4 py-3 border-t border-[#140f45]/8 bg-[#fbfbfe] flex items-center gap-2"
        >
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Ask a question or request a booking..."
            className="flex-1 px-3.5 py-2 rounded-xl border border-[#140f45]/15 bg-white text-xs text-[#140f45] focus:outline-none focus:border-[#5b3df5]"
            disabled={busy}
          />
          <button
            type="submit"
            disabled={busy || !inputText.trim()}
            className="w-9 h-9 rounded-xl bg-[#5b3df5] text-white flex items-center justify-center hover:bg-[#492ce0] transition cursor-pointer disabled:opacity-40"
            aria-label="Send message"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
