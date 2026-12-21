import { useState } from 'react';
import type { StaffInvite, WorkspaceMember } from '../types';
import { getContactPortraitUrl, getPersonInitials } from './DashboardIcons';

interface StaffPanelProps {
  isOwner: boolean;
  currentUid: string;
  members: WorkspaceMember[];
  invites: StaffInvite[];
  onInviteStaff: (email: string, name: string) => Promise<{ token?: string } | void>;
  onRevokeInvite: (inviteId: string) => Promise<void>;
  onToggleMemberActive: (memberId: string, active: boolean) => Promise<void>;
}

export function StaffPanel({
  isOwner,
  currentUid,
  members,
  invites,
  onInviteStaff,
  onRevokeInvite,
  onToggleMemberActive,
}: StaffPanelProps) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [inviting, setInviting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [copiedId, setCopiedId] = useState('');

  const handleCopyToken = async (id: string, token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? '' : prev)), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Enter a valid email address.');
      return;
    }
    const resolvedName = name.trim() || cleanEmail.split('@')[0];
    setInviting(true);
    try {
      const res = await onInviteStaff(cleanEmail, resolvedName);
      const tokenNote = res?.token ? ` Token: ${res.token}` : '';
      setSuccessMsg(`Invite created for ${cleanEmail}.${tokenNote}`);
      setEmail('');
      setName('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to invite staff member.');
    } finally {
      setInviting(false);
    }
  };

  const pendingAndPastInvites = isOwner ? invites : [];

  return (
    <div className="rt-grid">
      {/* Left: Staff & invites — exact HTML .card.s8 */}
      <section className={`rt-card ${isOwner ? 'rt-s8' : 'rt-s12'}`}>
        <h3>Staff</h3>

        {members.length === 0 && pendingAndPastInvites.length === 0 ? (
          <p className="rt-m">No team members yet.</p>
        ) : (
          <div>
            {members.map((m, idx) => {
              const portrait = getContactPortraitUrl(m.displayName);
              const isSelf = m.uid === currentUid;
              return (
                <div key={m.id} className={idx === 0 ? 'rt-row rt-row-first' : 'rt-row'}>
                  <span className="rt-av">
                    {portrait ? (
                      <img src={portrait} alt={m.displayName} />
                    ) : (
                      getPersonInitials(m.displayName)
                    )}
                  </span>
                  <div className="rt-row-who">
                    <b>{isSelf ? `${m.displayName} (You)` : m.displayName}</b>
                    <small>
                      {m.email} · {m.active ? (m.role === 'owner' ? 'Full access' : 'Active') : 'Suspended'}
                    </small>
                  </div>
                  <div className="rt-bar">
                    <span className={m.active ? 'rt-tag' : 'rt-tag rt-tag-warn'}>
                      {m.role === 'owner' ? 'Owner' : m.active ? 'Staff' : 'Suspended'}
                    </span>
                    {isOwner && !isSelf && (
                      <button
                        type="button"
                        className="rt-btn rt-btn-sm"
                        onClick={() => void onToggleMemberActive(m.id, !m.active)}
                      >
                        {m.active ? 'Suspend' : 'Restore'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {pendingAndPastInvites.map((inv, idx) => {
              const portrait = getContactPortraitUrl(inv.name);
              const isFirstOverall = members.length === 0 && idx === 0;
              return (
                <div key={inv.id} className={isFirstOverall ? 'rt-row rt-row-first' : 'rt-row'}>
                  <span className="rt-av">
                    {portrait ? <img src={portrait} alt={inv.name} /> : getPersonInitials(inv.name)}
                  </span>
                  <div className="rt-row-who">
                    <b>{inv.name}</b>
                    <small>
                      {inv.email} · {inv.status === 'pending' ? 'Invite link' : inv.status}
                    </small>
                  </div>
                  {inv.status === 'pending' ? (
                    <div className="rt-bar">
                      {inv.token && (
                        <button
                          type="button"
                          className="rt-btn"
                          onClick={() => void handleCopyToken(inv.id, inv.token!)}
                        >
                          {copiedId === inv.id ? 'Copied' : 'Copy'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="rt-btn"
                        onClick={() => void onRevokeInvite(inv.id)}
                      >
                        Revoke
                      </button>
                    </div>
                  ) : (
                    <span className="rt-tag">{inv.status}</span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Right: Invite staff member — exact HTML .card.s4 */}
      {isOwner && (
        <section className="rt-card rt-s4">
          <h3>Invite staff member</h3>

          <form onSubmit={handleInvite} className="space-y-3">
            <label className="block">
              <span className="rt-field-label">Full name</span>
              <input
                type="text"
                className="rt-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Jordan Lee"
              />
            </label>

            <label className="block">
              <span className="rt-field-label">Email</span>
              <input
                type="email"
                className="rt-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
              />
            </label>

            {errorMsg && <p className="text-xs text-rose-700 font-medium">{errorMsg}</p>}
            {successMsg && <p className="text-xs text-emerald-700 font-medium break-all">{successMsg}</p>}

            <button type="submit" className="rt-btn rt-btn-primary" disabled={inviting}>
              {inviting ? 'Sending...' : 'Send invite'}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
