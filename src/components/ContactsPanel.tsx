import { useMemo, useState } from 'react';
import { Upload, UserPlus, Webhook } from 'lucide-react';
import type { Contact, CrmWebhookSettings } from '../types';
import { getContactPortraitUrl, getPersonInitials } from './DashboardIcons';
import { ResponsiveModal } from './ResponsiveModal';

interface ContactsPanelProps {
  contacts: Contact[];
  getToken: () => Promise<string>;
  isOwner?: boolean;
  onRefreshWorkspace: () => Promise<void>;
  onCreateContact: (data: { name: string; phone: string; company: string; notes: string }) => Promise<void>;
  onDeleteContact: (id: string) => Promise<void>;
  onCallContact: (phone: string, name: string) => void;
  onSmsContact: (phone: string, name: string) => void;
}

interface ParsedCsvContact {
  name: string;
  phone: string;
  company: string;
  notes: string;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseContactsCsv(raw: string): ParsedCsvContact[] {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const firstCells = splitCsvLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader = firstCells.some((c) =>
    ['name', 'full name', 'phone', 'phone number', 'mobile', 'company'].includes(c),
  );

  let nameIdx = 0;
  let phoneIdx = 1;
  let companyIdx = 2;
  let notesIdx = 3;
  let startRow = 0;

  if (hasHeader) {
    startRow = 1;
    const findCol = (keys: string[], fallback: number) => {
      const idx = firstCells.findIndex((c) => keys.some((k) => c.includes(k)));
      return idx >= 0 ? idx : fallback;
    };
    nameIdx = findCol(['name', 'contact', 'customer'], 0);
    phoneIdx = findCol(['phone', 'mobile', 'tel', 'number'], 1);
    companyIdx = findCol(['company', 'org', 'business'], 2);
    notesIdx = findCol(['note', 'tag', 'comment'], 3);
  }

  const rows: ParsedCsvContact[] = [];
  for (let i = startRow; i < lines.length && rows.length < 500; i++) {
    const cells = splitCsvLine(lines[i]);
    const name = (cells[nameIdx] || '').trim();
    const phone = (cells[phoneIdx] || '').trim();
    if (!name && !phone) continue;
    rows.push({
      name: name || phone,
      phone,
      company: (cells[companyIdx] || '').trim(),
      notes: (cells[notesIdx] || '').trim(),
    });
  }
  return rows;
}

export function ContactsPanel({
  contacts,
  getToken,
  isOwner = true,
  onRefreshWorkspace,
  onCreateContact,
  onDeleteContact,
  onCallContact,
  onSmsContact,
}: ContactsPanelProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [company, setCompany] = useState('');
  const [notes, setNotes] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);

  // Bulk CSV Import modal state
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvStatus, setCsvStatus] = useState('');
  const [csvError, setCsvError] = useState('');

  // CRM & Zapier Webhook modal state
  const [showWebhookModal, setShowWebhookModal] = useState(false);
  const [webhookLoading, setWebhookLoading] = useState(false);
  const [webhookSaving, setWebhookSaving] = useState(false);
  const [webhookTesting, setWebhookTesting] = useState(false);
  const [webhookEnabled, setWebhookEnabled] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [webhookSecretHint, setWebhookSecretHint] = useState('');
  const [webhookEvents, setWebhookEvents] = useState<string[]>([
    'call.completed',
    'booking.created',
    'contact.imported',
  ]);
  const [webhookFeedback, setWebhookFeedback] = useState('');
  const [webhookError, setWebhookError] = useState('');

  const parsedCsvRows = useMemo(() => parseContactsCsv(csvText), [csvText]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q) ||
        c.notes.toLowerCase().includes(q),
    );
  }, [contacts, searchQuery]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!name.trim() || !phone.trim()) {
      setErrorMsg('Name and phone number are required.');
      return;
    }
    if (!/^\+?[0-9\-\s()]{4,32}$/.test(phone.trim())) {
      setErrorMsg('Enter a valid phone number (digits, +, spaces, or dashes).');
      return;
    }
    setSaving(true);
    try {
      await onCreateContact({
        name: name.trim(),
        phone: phone.trim(),
        company: company.trim(),
        notes: notes.trim(),
      });
      setName('');
      setPhone('');
      setCompany('');
      setNotes('');
      setShowAddModal(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save contact.');
    } finally {
      setSaving(false);
    }
  };

  const handleCsvFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvError('');
    setCsvStatus('');
    if (file.size > 2_000_000) {
      setCsvError('Please upload a CSV file smaller than 2 MB.');
      return;
    }
    const text = await file.text();
    setCsvText(text);
  };

  const handleRunCsvImport = async () => {
    if (parsedCsvRows.length === 0) {
      setCsvError('Paste CSV text or upload a .csv file with at least one row.');
      return;
    }
    setCsvImporting(true);
    setCsvError('');
    setCsvStatus('');
    try {
      const token = await getToken();
      const resp = await fetch('/api/contacts/import-csv', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ rows: parsedCsvRows }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        importedCount?: number;
        skippedDuplicates?: number;
        invalidCount?: number;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not import CSV contacts.');
      }
      setCsvStatus(
        `Imported ${data.importedCount || 0} contacts` +
          (data.skippedDuplicates ? ` · Skipped ${data.skippedDuplicates} duplicates` : '') +
          (data.invalidCount ? ` · Ignored ${data.invalidCount} invalid rows` : ''),
      );
      await onRefreshWorkspace();
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setCsvImporting(false);
    }
  };

  const openWebhookModal = async () => {
    setShowWebhookModal(true);
    setWebhookLoading(true);
    setWebhookError('');
    setWebhookFeedback('');
    try {
      const token = await getToken();
      const resp = await fetch('/api/integrations/webhooks', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        webhook?: CrmWebhookSettings;
      };
      if (resp.ok && data.ok && data.webhook) {
        setWebhookEnabled(data.webhook.enabled);
        setWebhookUrl(data.webhook.url || '');
        setWebhookSecretHint(data.webhook.secretHint || '');
        setWebhookSecret('');
        setWebhookEvents(
          data.webhook.events?.length
            ? data.webhook.events
            : ['call.completed', 'booking.created', 'contact.imported'],
        );
      }
    } finally {
      setWebhookLoading(false);
    }
  };

  const toggleWebhookEvent = (ev: string) => {
    setWebhookEvents((prev) =>
      prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev],
    );
  };

  const handleSaveWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setWebhookSaving(true);
    setWebhookError('');
    setWebhookFeedback('');
    try {
      const token = await getToken();
      const resp = await fetch('/api/integrations/webhooks', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          enabled: webhookEnabled,
          url: webhookUrl.trim(),
          secret: webhookSecret.trim() || undefined,
          events: webhookEvents,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        webhook?: CrmWebhookSettings;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not save webhook settings.');
      }
      if (data.webhook?.secretHint) setWebhookSecretHint(data.webhook.secretHint);
      setWebhookSecret('');
      setWebhookFeedback('CRM / Zapier webhook saved.');
    } catch (err) {
      setWebhookError(err instanceof Error ? err.message : 'Could not save webhook.');
    } finally {
      setWebhookSaving(false);
    }
  };

  const handleTestWebhook = async () => {
    setWebhookTesting(true);
    setWebhookError('');
    setWebhookFeedback('');
    try {
      const token = await getToken();
      const resp = await fetch('/api/integrations/webhooks/test', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        delivered?: boolean;
        statusCode?: number;
        error?: string;
      };
      if (data.delivered) {
        setWebhookFeedback(`Test event delivered (HTTP ${data.statusCode || 200}).`);
      } else {
        setWebhookError(data.error || `Endpoint returned HTTP ${data.statusCode || 0}.`);
      }
    } catch (err) {
      setWebhookError(err instanceof Error ? err.message : 'Test delivery failed.');
    } finally {
      setWebhookTesting(false);
    }
  };

  return (
    <div className="rt-grid">
      <section className="rt-card rt-s12">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="!mb-0">Saved contacts ({contacts.length})</h3>
            <p className="text-xs text-[#62678a] mt-0.5">
              One-click calling, SMS, bulk CSV import, and live CRM / Zapier syncing.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="rt-btn rt-btn-sm"
              onClick={() => {
                setCsvError('');
                setCsvStatus('');
                setShowCsvModal(true);
              }}
            >
              <Upload className="w-3.5 h-3.5" />
              Import CSV
            </button>
            <button
              type="button"
              className="rt-btn rt-btn-sm"
              onClick={() => void openWebhookModal()}
            >
              <Webhook className="w-3.5 h-3.5" />
              CRM &amp; Zapier
            </button>
            <button
              type="button"
              className="rt-btn rt-btn-primary rt-btn-sm"
              onClick={() => {
                setErrorMsg('');
                setShowAddModal(true);
              }}
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add contact
            </button>
          </div>
        </div>

        <label className="block mb-3 max-w-md">
          <span className="rt-field-label">Search</span>
          <input
            type="search"
            className="rt-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, phone, or company..."
          />
        </label>

        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#140f45]/14 bg-[#f8f8fd]/80 p-6 text-center space-y-2">
            <p className="text-xs font-semibold text-[#140f45]">
              {contacts.length === 0 ? 'No contacts saved yet' : 'No contacts match your search'}
            </p>
            <p className="rt-m !mb-0">
              {contacts.length === 0
                ? 'Add a contact or import a CSV lead list for one-click calling, SMS, and campaigns.'
                : 'Try a different name, phone number, or company.'}
            </p>
            {contacts.length === 0 && (
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  className="rt-btn rt-btn-primary rt-btn-sm"
                  onClick={() => setShowAddModal(true)}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Add first contact
                </button>
                <button
                  type="button"
                  className="rt-btn rt-btn-sm"
                  onClick={() => setShowCsvModal(true)}
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import CSV
                </button>
              </div>
            )}
          </div>
        ) : (
          <div>
            {filtered.map((c, idx) => {
              const portrait = getContactPortraitUrl(c.name);
              const detail = [c.phone, c.company, c.notes].filter(Boolean).join(' · ');
              return (
                <div key={c.id} className={idx === 0 ? 'rt-row rt-row-first' : 'rt-row'}>
                  <span className="rt-av">
                    {portrait ? <img src={portrait} alt={c.name} /> : getPersonInitials(c.name)}
                  </span>
                  <div className="rt-row-who">
                    <b>{c.name}</b>
                    <small>{detail}</small>
                  </div>
                  <div className="rt-bar">
                    <button
                      type="button"
                      className="rt-btn"
                      onClick={() => onCallContact(c.phone, c.name)}
                    >
                      Call
                    </button>
                    <button
                      type="button"
                      className="rt-btn"
                      onClick={() => onSmsContact(c.phone, c.name)}
                    >
                      Text
                    </button>
                    <button
                      type="button"
                      className="rt-btn rt-btn-sm"
                      onClick={() => void onDeleteContact(c.id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Add Single Contact Modal */}
      <ResponsiveModal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        size="sm"
        title="Add contact"
        subtitle="Save a customer or team contact for instant calling and messaging."
      >
        <form onSubmit={handleAdd} className="space-y-3">
          <label className="block">
            <span className="rt-field-label">Name</span>
            <input
              type="text"
              className="rt-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name"
              autoFocus
            />
          </label>

          <label className="block">
            <span className="rt-field-label">Phone</span>
            <input
              type="tel"
              className="rt-input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+14155550199"
            />
          </label>

          <label className="block">
            <span className="rt-field-label">Company</span>
            <input
              type="text"
              className="rt-input"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Optional"
            />
          </label>

          <label className="block">
            <span className="rt-field-label">Notes</span>
            <input
              type="text"
              className="rt-input"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional"
            />
          </label>

          {errorMsg && <p className="text-xs text-rose-700 font-medium">{errorMsg}</p>}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#140f45]/8">
            <button
              type="button"
              className="rt-btn rt-btn-sm"
              onClick={() => setShowAddModal(false)}
            >
              Cancel
            </button>
            <button type="submit" className="rt-btn rt-btn-primary rt-btn-sm" disabled={saving}>
              {saving ? 'Saving...' : 'Save contact'}
            </button>
          </div>
        </form>
      </ResponsiveModal>

      {/* Bulk CSV Contact Import Modal */}
      <ResponsiveModal
        open={showCsvModal}
        onClose={() => setShowCsvModal(false)}
        size="md"
        title="Bulk CSV contact import"
        subtitle="Upload a .csv file or paste rows (up to 500 leads). Duplicates are automatically skipped."
      >
        <div className="space-y-3">
          <label className="block">
            <span className="rt-field-label">Upload CSV file</span>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => void handleCsvFileChange(e)}
              className="block w-full text-xs text-[#62678a] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#140f45]/15 file:text-xs file:font-semibold file:bg-[#f8f8fd] file:text-[#140f45]"
            />
          </label>

          <label className="block">
            <span className="rt-field-label">Or paste CSV rows (name, phone, company, notes)</span>
            <textarea
              rows={5}
              className="rt-input font-mono text-[11px]"
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={'name,phone,company,notes\nJane Doe,+14155550199,Acme Co,VIP lead\nSam Lee,+447700900123,Northstar,Requested demo'}
            />
          </label>

          {parsedCsvRows.length > 0 && (
            <div className="rounded-xl border border-[#140f45]/10 bg-[#fafafe] p-3 space-y-1.5">
              <p className="text-[11px] font-bold text-[#140f45]">
                Preview ({parsedCsvRows.length} rows detected)
              </p>
              <div className="space-y-1 max-h-28 overflow-y-auto text-[11px] text-[#4e5478]">
                {parsedCsvRows.slice(0, 5).map((r, i) => (
                  <div key={i} className="truncate">
                    <span className="font-semibold text-[#140f45]">{r.name}</span> · {r.phone}
                    {r.company ? ` · ${r.company}` : ''}
                  </div>
                ))}
                {parsedCsvRows.length > 5 && (
                  <p className="text-[#62678a]">+ {parsedCsvRows.length - 5} more rows</p>
                )}
              </div>
            </div>
          )}

          {csvError && <p className="text-xs font-medium text-rose-700">{csvError}</p>}
          {csvStatus && <p className="text-xs font-medium text-emerald-700">{csvStatus}</p>}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#140f45]/8">
            <button
              type="button"
              className="rt-btn rt-btn-sm"
              onClick={() => setShowCsvModal(false)}
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => void handleRunCsvImport()}
              disabled={csvImporting || parsedCsvRows.length === 0}
              className="rt-btn rt-btn-primary rt-btn-sm"
            >
              {csvImporting ? 'Importing...' : `Import ${parsedCsvRows.length || ''} contacts`}
            </button>
          </div>
        </div>
      </ResponsiveModal>

      {/* Plug-and-Play CRM & Zapier Webhooks Modal */}
      <ResponsiveModal
        open={showWebhookModal}
        onClose={() => setShowWebhookModal(false)}
        size="md"
        title="CRM & Zapier Webhooks"
        subtitle="Automatically push new bookings, imported leads, and completed calls to HubSpot, Zapier, Make, or your CRM."
      >
        {webhookLoading ? (
          <p className="text-xs text-[#62678a] py-4">Loading webhook settings...</p>
        ) : (
          <form onSubmit={handleSaveWebhook} className="space-y-3">
            <div className="flex items-center justify-between rounded-xl border border-[#140f45]/10 bg-[#fafafe] px-3.5 py-2.5">
              <div>
                <p className="text-xs font-bold text-[#140f45]">Enable live CRM webhook</p>
                <p className="text-[11px] text-[#62678a]">
                  Sends signed JSON payloads with an HMAC header whenever selected events occur.
                </p>
              </div>
              <button
                type="button"
                disabled={!isOwner}
                onClick={() => setWebhookEnabled((v) => !v)}
                className={`rt-btn rt-btn-sm ${webhookEnabled ? 'rt-btn-lime' : ''}`}
              >
                {webhookEnabled ? 'On' : 'Off'}
              </button>
            </div>

            <label className="block">
              <span className="rt-field-label">Webhook endpoint URL (HTTPS)</span>
              <input
                type="url"
                className="rt-input"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://hooks.zapier.com/hooks/catch/..."
                disabled={!isOwner}
              />
            </label>

            <label className="block">
              <span className="rt-field-label">
                Signing secret {webhookSecretHint ? `(saved: ${webhookSecretHint})` : '(optional)'}
              </span>
              <input
                type="password"
                className="rt-input"
                value={webhookSecret}
                onChange={(e) => setWebhookSecret(e.target.value)}
                placeholder={webhookSecretHint ? 'Leave blank to keep existing secret' : 'Enter a secret to verify signatures'}
                disabled={!isOwner}
              />
            </label>

            <div>
              <span className="rt-field-label">Events to send</span>
              <div className="flex flex-wrap gap-2 mt-1.5">
                {[
                  { id: 'booking.created', label: 'New booking' },
                  { id: 'contact.imported', label: 'CSV leads imported' },
                  { id: 'call.completed', label: 'Call completed' },
                ].map((ev) => {
                  const checked = webhookEvents.includes(ev.id);
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      disabled={!isOwner}
                      onClick={() => toggleWebhookEvent(ev.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                        checked
                          ? 'bg-[#140f45] text-white border-[#140f45]'
                          : 'bg-white text-[#62678a] border-[#140f45]/15'
                      }`}
                    >
                      {ev.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {!isOwner && (
              <p className="text-[11px] text-amber-700 font-medium">
                Only workspace owners or admins can edit CRM webhook settings.
              </p>
            )}
            {webhookError && <p className="text-xs font-medium text-rose-700">{webhookError}</p>}
            {webhookFeedback && <p className="text-xs font-medium text-emerald-700">{webhookFeedback}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#140f45]/8">
              <button
                type="button"
                disabled={!isOwner || webhookTesting || !webhookUrl.trim()}
                onClick={() => void handleTestWebhook()}
                className="rt-btn rt-btn-sm"
              >
                {webhookTesting ? 'Sending test...' : 'Send test event'}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="rt-btn rt-btn-sm"
                  onClick={() => setShowWebhookModal(false)}
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={!isOwner || webhookSaving}
                  className="rt-btn rt-btn-primary rt-btn-sm"
                >
                  {webhookSaving ? 'Saving...' : 'Save webhook'}
                </button>
              </div>
            </div>
          </form>
        )}
      </ResponsiveModal>
    </div>
  );
}
