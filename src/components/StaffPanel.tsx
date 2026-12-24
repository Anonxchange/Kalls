import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import type { StaffInvite, WorkspaceMember } from '../types';
import { getContactPortraitUrl, getPersonInitials } from './DashboardIcons';
import { ResponsiveModal } from './ResponsiveModal';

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
  const [showInviteModal, setShowInviteModal] = useState(false);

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
      setShowInviteModal(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to invite staff member.');
    } finally {
      setInviting(false);
    }
  };

  const pendingAndPastInvites = isOwner ? invites : [];

  return (
    <div className="rt-grid">
      {successMsg && (
        <div className="rt-card rt-s12 flex items-center justify-between gap-3 py-3!">
          <span className="text-xs font-semibold text-emerald-700 break-all">{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')} className="rt-btn rt-btn-sm shrink-0">
            Dismiss
          </button>
        </div>
      )}

      <section className="rt-card rt-s12">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="!mb-0">Team &amp; invites ({members.length})</h3>
            <p className="text-xs text-[#62678a] mt-0.5">
              Manage workspace members, access status, and pending staff invitations.
            </p>
          </div>
          {isOwner && (
            <button
              type="button"
              className="rt-btn rt-btn-primary rt-btn-sm"
              onClick={() => {
                setErrorMsg('');
                setShowInviteModal(true);
              }}
            >
              <UserPlus className="w-3.5 h-3.5" />
              Invite staff
            </button>
          )}
        </div>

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

      {isOwner && (
        <ResponsiveModal
          open={showInviteModal}
          onClose={() => setShowInviteModal(false)}
          size="sm"
          title="Invite staff member"
          subtitle="Generate a workspace invite for a teammate to join your account."
        >
          <form onSubmit={handleInvite} className="space-y-3">
            <label className="block">
              <span className="rt-field-label">Full name</span>
              <input
                type="text"
                className="rt-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Jordan Lee"
                autoFocus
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

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#140f45]/8">
              <button
                type="button"
                className="rt-btn rt-btn-sm"
                onClick={() => setShowInviteModal(false)}
              >
                Cancel
              </button>
              <button type="submit" className="rt-btn rt-btn-primary rt-btn-sm" disabled={inviting}>
                {inviting ? 'Sending...' : 'Send invite'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}
    </div>
  );
}
