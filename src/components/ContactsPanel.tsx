import { useMemo, useState } from 'react';
import type { Contact } from '../types';
import { getContactPortraitUrl, getPersonInitials } from './DashboardIcons';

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
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save contact.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rt-grid">
      {/* Left: Saved contacts — exact HTML .card.s8 */}
      <section className="rt-card rt-s8">
        <h3>Saved contacts</h3>

        <label className="block mb-3">
          <span className="rt-field-label">Search</span>
          <input
            type="search"
            className="rt-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Name or number"
          />
        </label>

        {filtered.length === 0 ? (
          <p className="rt-m">
            No contacts yet. Add your first contact on the right for one-click calling and SMS.
          </p>
        ) : (
          <div>
            {filtered.map((c, idx) => {
              const portrait = getContactPortraitUrl(c.name);
              const detail = [c.phone, c.company, c.notes].filter(Boolean).join(', ');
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

      {/* Right: Add contact — exact HTML .card.s4 */}
      <section className="rt-card rt-s4">
        <h3>Add contact</h3>

        <form onSubmit={handleAdd} className="space-y-3">
          <label className="block">
            <span className="rt-field-label">Name</span>
            <input
              type="text"
              className="rt-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name"
            />
          </label>

          <label className="block">
            <span className="rt-field-label">Phone</span>
            <input
              type="tel"
              className="rt-input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1"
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

          <button type="submit" className="rt-btn rt-btn-primary" disabled={saving}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        </form>
      </section>
    </div>
  );
}
