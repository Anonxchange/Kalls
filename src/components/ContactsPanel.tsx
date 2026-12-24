import { useMemo, useState } from 'react';
import { UserPlus } from 'lucide-react';
import type { Contact } from '../types';
import { getContactPortraitUrl, getPersonInitials } from './DashboardIcons';
import { ResponsiveModal } from './ResponsiveModal';

interface ContactsPanelProps {
  contacts: Contact[];
  onCreateContact: (data: { name: string; phone: string; company: string; notes: string }) => Promise<void>;
  onDeleteContact: (id: string) => Promise<void>;
  onCallContact: (phone: string, name: string) => void;
  onSmsContact: (phone: string, name: string) => void;
}

export function ContactsPanel({
  contacts,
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

  return (
    <div className="rt-grid">
      <section className="rt-card rt-s12">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="!mb-0">Saved contacts ({contacts.length})</h3>
            <p className="text-xs text-[#62678a] mt-0.5">
              One-click calling, SMS, and outbound AI campaign targeting.
            </p>
          </div>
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
                ? 'Add your first contact for one-click calling, SMS, and WhatsApp.'
                : 'Try a different name, phone number, or company.'}
            </p>
            {contacts.length === 0 && (
              <button
                type="button"
                className="rt-btn rt-btn-primary rt-btn-sm mt-1"
                onClick={() => setShowAddModal(true)}
              >
                <UserPlus className="w-3.5 h-3.5" />
                Add first contact
              </button>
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
    </div>
  );
}
