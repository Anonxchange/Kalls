import React, { useState } from 'react';
import { supabase, type AuthUser } from '../supabase';
import type { ActiveTab, WorkspaceConfig } from '../types';
import type { BrowserNotificationPermissionState } from '../utils/browserNotifications';
import {
  DASHBOARD_ASSETS,
  DashBellIcon,
  DashKeyIcon,
  DashSignOutIcon,
} from './DashboardIcons';
import { ResponsiveModal } from './ResponsiveModal';

interface AccountSettingsPanelProps {
  user: AuthUser;
  workspace: WorkspaceConfig | null;
  isOwner: boolean;
  notifPermission: BrowserNotificationPermissionState;
  notifEnabled: boolean;
  onToggleBrowserNotif: () => void;
  onNavigate: (tab: ActiveTab) => void;
  onSignOut: () => void;
}

export const AccountSettingsPanel: React.FC<AccountSettingsPanelProps> = ({
  user,
  workspace,
  isOwner,
  notifPermission,
  notifEnabled,
  onToggleBrowserNotif,
  onNavigate,
  onSignOut,
}) => {
  const [fullName, setFullName] = useState(user.displayName || '');
  const [phone, setPhone] = useState(workspace?.phoneNumber || '');
  const [profileStatus, setProfileStatus] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordStatus, setPasswordStatus] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [alertMissedCalls, setAlertMissedCalls] = useState(true);
  const [alertSms, setAlertSms] = useState(true);
  const [alertLowBalance, setAlertLowBalance] = useState(true);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileStatus('');
    setSavingProfile(true);
    try {
      if (supabase) {
        const { error } = await supabase.auth.updateUser({
          data: { full_name: fullName.trim() },
        });
        if (error) throw error;
      }
      setProfileStatus('Profile updated.');
    } catch (err) {
      setProfileStatus(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordStatus('');
    setPasswordError('');
    if (newPassword.length < 6) {
      setPasswordError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      if (!supabase) {
        throw new Error('Authentication service is unavailable.');
      }
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword('');
      setConfirmPassword('');
      setPasswordStatus('Password updated successfully.');
      setShowPasswordModal(false);
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const browserAlertsOn = notifPermission === 'granted' && notifEnabled;

  return (
    <div className="rt-grid">
      {passwordStatus && (
        <div className="rt-card rt-s12 flex items-center justify-between gap-3 py-3!">
          <span className="text-xs font-semibold text-emerald-700">{passwordStatus}</span>
          <button
            type="button"
            onClick={() => setPasswordStatus('')}
            className="rt-btn rt-btn-sm shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Profile & Security */}
      <div className="rt-card rt-s6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={DASHBOARD_ASSETS.ownerAvatar}
              alt={fullName || user.email}
              className="w-11 h-11 rounded-full object-cover object-top border border-[#140f45]/10"
            />
            <div className="min-w-0">
              <h2 className="mb-0!">Profile</h2>
              <p className="text-xs text-[#62678a] truncate">
                {user.email} · {isOwner ? 'Workspace Owner' : 'Team Member'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setPasswordError('');
              setShowPasswordModal(true);
            }}
            className="rt-btn rt-btn-sm"
          >
            <DashKeyIcon size={14} className="text-[#5b3df5]" />
            Change password
          </button>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-3">
          <div>
            <label className="rt-field-label">Full name</label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your name"
              className="rt-input"
            />
          </div>
          <div>
            <label className="rt-field-label">Email</label>
            <input
              type="email"
              value={user.email}
              disabled
              className="rt-input opacity-75 cursor-not-allowed"
            />
          </div>
          <div>
            <label className="rt-field-label">Primary caller ID</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+15552345678"
              className="rt-input font-mono"
            />
          </div>
          {profileStatus && (
            <p className="text-xs font-semibold text-emerald-700">{profileStatus}</p>
          )}
          <button type="submit" disabled={savingProfile} className="rt-btn rt-btn-primary">
            {savingProfile ? 'Saving...' : 'Save profile'}
          </button>
        </form>
      </div>

      {/* Notifications */}
      <div className="rt-card rt-s6">
        <div className="flex items-center gap-2 mb-3">
          <DashBellIcon size={19} className="text-[#5b3df5]" />
          <h2 className="mb-0!">Notifications</h2>
        </div>

        <div className="rt-row rt-row-first">
          <span className="rt-row-who">
            <b>Browser push alerts</b>
            <small>
              {notifPermission === 'denied'
                ? 'Blocked in browser settings'
                : browserAlertsOn
                  ? 'Active for incoming calls and texts'
                  : 'Turn on desktop notifications'}
            </small>
          </span>
          <button
            type="button"
            onClick={onToggleBrowserNotif}
            className={`rt-btn rt-btn-sm ${browserAlertsOn ? 'rt-btn-lime' : ''}`}
          >
            {browserAlertsOn ? 'On' : 'Enable'}
          </button>
        </div>

        <div className="rt-row">
          <span className="rt-row-who">
            <b>Missed calls</b>
            <small>Alert me immediately</small>
          </span>
          <button
            type="button"
            onClick={() => setAlertMissedCalls((v) => !v)}
            className={`rt-btn rt-btn-sm ${alertMissedCalls ? 'rt-btn-lime' : ''}`}
          >
            {alertMissedCalls ? 'On' : 'Off'}
          </button>
        </div>

        <div className="rt-row">
          <span className="rt-row-who">
            <b>New messages</b>
            <small>Alert me on inbound SMS</small>
          </span>
          <button
            type="button"
            onClick={() => setAlertSms((v) => !v)}
            className={`rt-btn rt-btn-sm ${alertSms ? 'rt-btn-lime' : ''}`}
          >
            {alertSms ? 'On' : 'Off'}
          </button>
        </div>

        <div className="rt-row">
          <span className="rt-row-who">
            <b>Low balance</b>
            <small>Alert me before credit runs out</small>
          </span>
          <button
            type="button"
            onClick={() => setAlertLowBalance((v) => !v)}
            className={`rt-btn rt-btn-sm ${alertLowBalance ? 'rt-btn-lime' : ''}`}
          >
            {alertLowBalance ? 'On' : 'Off'}
          </button>
        </div>
      </div>

      {/* Workspace shortcuts */}
      <div className="rt-card rt-s12">
        <h2>Workspace</h2>
        {(
          [
            ['Business and support', 'Registration and tickets', 'business'],
            ['Numbers and balance', 'Lines and prepaid credit', 'numbers'],
            ['Brand and subdomain', 'Logo, colors, and private URL', 'branding'],
            ['Team access', 'Staff invites and permissions', 'staff'],
            ['Rates and call server', 'Costs and carrier routing', 'stack'],
          ] as Array<[string, string, ActiveTab]>
        ).map(([title, sub, tab], idx) => (
          <div key={tab} className={`rt-row ${idx === 0 ? 'rt-row-first' : ''}`}>
            <span className="rt-row-who">
              <b>{title}</b>
              <small>{sub}</small>
            </span>
            <button
              type="button"
              onClick={() => onNavigate(tab)}
              className="rt-btn rt-btn-sm"
            >
              Open
            </button>
          </div>
        ))}
      </div>

      <div className="rt-s12">
        <button type="button" onClick={onSignOut} className="rt-btn">
          <DashSignOutIcon size={16} />
          Sign out
        </button>
      </div>

      {/* Change Password Modal */}
      <ResponsiveModal
        open={showPasswordModal}
        onClose={() => setShowPasswordModal(false)}
        size="sm"
        title="Change password"
        subtitle="Update the password for your workspace login."
      >
        <form onSubmit={handleUpdatePassword} className="space-y-3">
          <div>
            <label className="rt-field-label">New password</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 6 characters"
              autoComplete="new-password"
              className="rt-input"
              autoFocus
            />
          </div>
          <div>
            <label className="rt-field-label">Confirm new password</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              autoComplete="new-password"
              className="rt-input"
            />
          </div>
          {passwordError && (
            <p className="text-xs font-semibold text-rose-700">{passwordError}</p>
          )}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#140f45]/8">
            <button
              type="button"
              onClick={() => setShowPasswordModal(false)}
              className="rt-btn rt-btn-sm"
            >
              Cancel
            </button>
            <button type="submit" disabled={savingPassword} className="rt-btn rt-btn-primary rt-btn-sm">
              {savingPassword ? 'Updating...' : 'Update password'}
            </button>
          </div>
        </form>
      </ResponsiveModal>
    </div>
  );
};
