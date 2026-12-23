import React, { useState } from 'react';
import type { BusinessVerificationRecord, SupportTicket, WorkspaceConfig } from '../types';
import {
  DashCheckIcon,
  DashClockIcon,
  DashMailIcon,
  DashUploadIcon,
} from './DashboardIcons';

interface BusinessSupportPanelProps {
  workspace: WorkspaceConfig | null;
  userEmail: string;
  verification: BusinessVerificationRecord;
  onSaveVerification: (next: BusinessVerificationRecord) => void;
  tickets: SupportTicket[];
  onSaveTickets: (next: SupportTicket[]) => void;
}

export const BusinessSupportPanel: React.FC<BusinessSupportPanelProps> = ({
  workspace,
  userEmail,
  verification,
  onSaveVerification,
  tickets,
  onSaveTickets,
}) => {
  const [legalName, setLegalName] = useState(
    verification.legalName || workspace?.brandName || workspace?.name || '',
  );
  const [registrationNumber, setRegistrationNumber] = useState(verification.registrationNumber);
  const [country, setCountry] = useState(verification.country || 'United States');
  const [website, setWebsite] = useState(verification.website);
  const [address, setAddress] = useState(verification.address);
  const [documentName, setDocumentName] = useState(verification.documentName);
  const [regStatusMessage, setRegStatusMessage] = useState('');

  const [ticketTopic, setTicketTopic] = useState('Workspace approval');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketEmail, setTicketEmail] = useState(userEmail);
  const [ticketMessage, setTicketMessage] = useState('');
  const [ticketFeedback, setTicketFeedback] = useState('');
  const [sendingTicket, setSendingTicket] = useState(false);
  const [copiedSupportEmail, setCopiedSupportEmail] = useState(false);

  const supportMailtoHref = `mailto:support@relaytones.com?subject=${encodeURIComponent(
    ticketSubject.trim() ||
      `${ticketTopic} - ${workspace?.brandName || workspace?.name || 'My Workspace'}`,
  )}&body=${encodeURIComponent(
    `${ticketMessage.trim() || 'Hi Relaytone Support,\n\nI need help with my workspace.'}\n\n---\nWorkspace: ${workspace?.brandName || workspace?.name || 'Workspace'}\nReply Email: ${ticketEmail.trim() || userEmail}`,
  )}`;

  const handleCopySupportEmail = async () => {
    try {
      await navigator.clipboard.writeText('support@relaytones.com');
      setCopiedSupportEmail(true);
      window.setTimeout(() => setCopiedSupportEmail(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSubmitVerification = (e: React.FormEvent) => {
    e.preventDefault();
    if (!legalName.trim()) {
      setRegStatusMessage('Please enter your registered business name first.');
      return;
    }
    const next: BusinessVerificationRecord = {
      status: 'in_review',
      legalName: legalName.trim(),
      country,
      registrationNumber: registrationNumber.trim(),
      website: website.trim(),
      address: address.trim(),
      documentName: documentName || 'Registration certificate',
      submittedAt: new Date().toISOString(),
    };
    onSaveVerification(next);
    setRegStatusMessage('Submitted for compliance review. Your Home checklist has been updated.');
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setTicketFeedback('');
    if (!ticketSubject.trim() || !ticketMessage.trim()) {
      setTicketFeedback('Please add a subject and message before sending.');
      return;
    }
    setSendingTicket(true);
    try {
      await fetch('/api/public/demo-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: workspace?.brandName || workspace?.name || 'Workspace Support',
          email: ticketEmail.trim() || userEmail,
          business: `[${ticketTopic}] ${ticketSubject.trim()} — ${ticketMessage.trim().slice(0, 180)}`,
        }),
      }).catch(() => {});

      const fresh: SupportTicket = {
        id: `tkt-${Date.now()}`,
        topic: ticketTopic,
        subject: ticketSubject.trim(),
        email: ticketEmail.trim() || userEmail,
        message: ticketMessage.trim(),
        status: 'open',
        createdAt: new Date().toISOString(),
      };
      onSaveTickets([fresh, ...tickets]);
      setTicketSubject('');
      setTicketMessage('');
      setTicketFeedback('Support ticket logged. Our team will reply to your email.');
    } finally {
      setSendingTicket(false);
    }
  };

  const badgeLabel =
    verification.status === 'verified'
      ? 'Approved'
      : verification.status === 'in_review'
        ? 'Submitted for review'
        : 'Not submitted';

  return (
    <div className="rt-grid">
      {/* Business registration */}
      <div className="rt-card rt-s8">
        <h2>Business registration</h2>
        <form onSubmit={handleSubmitVerification} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="rt-field-label">Registered business name</label>
              <input
                type="text"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder="Acme Voice LLC"
                className="rt-input"
              />
            </div>
            <div>
              <label className="rt-field-label">Registration / EIN / CAC number</label>
              <input
                type="text"
                value={registrationNumber}
                onChange={(e) => setRegistrationNumber(e.target.value)}
                placeholder="Optional business ID"
                className="rt-input font-mono"
              />
            </div>
            <div>
              <label className="rt-field-label">Country</label>
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="rt-input"
              >
                <option value="United States">United States</option>
                <option value="United Kingdom">United Kingdom</option>
                <option value="Nigeria">Nigeria</option>
                <option value="Canada">Canada</option>
                <option value="Australia">Australia</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="rt-field-label">Website</label>
              <input
                type="url"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://yourcompany.com"
                className="rt-input"
              />
            </div>
          </div>

          <div>
            <label className="rt-field-label">What will you use calls and texts for?</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Customer support, booking confirmations, order updates"
              className="rt-input"
            />
          </div>

          <div>
            <label className="rt-field-label">Registration document (PDF, PNG, JPG)</label>
            <label className="rt-input flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-xs text-[#62678a] truncate">
                {documentName || 'Choose incorporation or tax document...'}
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#5b3df5] shrink-0">
                <DashUploadIcon size={15} />
                Upload
              </span>
              <input
                type="file"
                accept=".pdf,image/*"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setDocumentName(f.name);
                }}
              />
            </label>
          </div>

          {regStatusMessage && (
            <p className="text-xs font-semibold text-[#5b3df5]">{regStatusMessage}</p>
          )}

          <button type="submit" className="rt-btn rt-btn-primary">
            Submit for review
          </button>
        </form>
      </div>

      {/* Verification status */}
      <div className="rt-card rt-s4">
        <h2>Verification status</h2>
        <div className="mb-3">
          <span
            className={`rt-tag ${
              verification.status === 'verified'
                ? 'rt-tag-ok'
                : verification.status === 'in_review'
                  ? 'rt-tag-warn'
                  : ''
            }`}
          >
            {verification.status === 'verified' ? (
              <DashCheckIcon size={14} />
            ) : (
              <DashClockIcon size={14} />
            )}
            {badgeLabel}
          </span>
        </div>

        <div className="rt-row rt-row-first">
          <span className="rt-av">1</span>
          <span className="rt-row-who">
            <b>Submit details</b>
            <small>Business identity & registration document</small>
          </span>
        </div>
        <div className="rt-row">
          <span className="rt-av">2</span>
          <span className="rt-row-who">
            <b>Compliance review</b>
            <small>Carrier trust & caller ID verification</small>
          </span>
        </div>
        <div className="rt-row">
          <span className="rt-av">3</span>
          <span className="rt-row-who">
            <b>Approved</b>
            <small>Higher daily limits & AI agents unlocked</small>
          </span>
        </div>
      </div>

      {/* Contact support */}
      <div className="rt-card rt-s8">
        <h2>Contact support</h2>

        {/* Direct Email Support Card */}
        <div className="rounded-2xl border border-[#5b3df5]/18 bg-[#f8f8fd] p-3.5 mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-[#140f45]">
              Email us directly for workspace approval or support
            </p>
            <p className="text-xs text-[#62678a]">
              Reach our team anytime at{' '}
              <a
                href={supportMailtoHref}
                className="font-semibold text-[#5b3df5] hover:underline"
              >
                support@relaytones.com
              </a>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={supportMailtoHref}
              className="rt-btn rt-btn-primary rt-btn-sm no-underline"
            >
              <DashMailIcon size={14} />
              Email support
            </a>
            <button
              type="button"
              onClick={() => void handleCopySupportEmail()}
              className="rt-btn rt-btn-sm"
            >
              {copiedSupportEmail ? 'Copied!' : 'Copy email'}
            </button>
          </div>
        </div>

        <form onSubmit={handleCreateTicket} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="rt-field-label">Topic</label>
              <select
                value={ticketTopic}
                onChange={(e) => setTicketTopic(e.target.value)}
                className="rt-input"
              >
                <option value="Workspace approval">Workspace approval</option>
                <option value="Business verification">Business verification</option>
                <option value="Billing & top-ups">Billing &amp; top-ups</option>
                <option value="Calls and messages">Calls and messages</option>
                <option value="AI Voice Agents">AI Voice Agents</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="rt-field-label">Subject</label>
              <input
                type="text"
                value={ticketSubject}
                onChange={(e) => setTicketSubject(e.target.value)}
                placeholder="How can we help?"
                className="rt-input"
              />
            </div>
          </div>

          <div>
            <label className="rt-field-label">Reply email</label>
            <input
              type="email"
              value={ticketEmail}
              onChange={(e) => setTicketEmail(e.target.value)}
              className="rt-input"
            />
          </div>

          <div>
            <label className="rt-field-label">Message</label>
            <textarea
              rows={4}
              value={ticketMessage}
              onChange={(e) => setTicketMessage(e.target.value)}
              placeholder="Describe what you need help with..."
              className="rt-input min-h-[104px]"
            />
          </div>

          {ticketFeedback && (
            <p className="text-xs font-semibold text-emerald-700">{ticketFeedback}</p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={sendingTicket} className="rt-btn rt-btn-primary">
              <DashMailIcon size={16} />
              {sendingTicket ? 'Sending...' : 'Send support request'}
            </button>
            <a
              href={supportMailtoHref}
              className="rt-btn no-underline"
            >
              Open in email app
            </a>
          </div>
        </form>
      </div>

      {/* Tickets list */}
      <div className="rt-card rt-s4">
        <h2>Your tickets</h2>
        {tickets.length === 0 ? (
          <p className="text-xs text-[#62678a]">No support tickets yet.</p>
        ) : (
          <div>
            {tickets.map((t, idx) => (
              <div key={t.id} className={`rt-row ${idx === 0 ? 'rt-row-first' : ''}`}>
                <span className="rt-row-who">
                  <b>{t.subject}</b>
                  <small>
                    {t.topic} · {new Date(t.createdAt).toLocaleDateString()}
                  </small>
                </span>
                <span className="rt-tag">{t.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
