'use client';

import React, { useState } from 'react';
import { KeyRound, LogIn, ShieldAlert, UserCheck, X } from 'lucide-react';
import { validateNewStudentPassword } from '@/lib/server/policy';
import { SchoolLogoLoader, SchoolLogoMark } from './ui/SchoolLogoLoader';

interface LoginModalProps {
  open: boolean;
  schoolName: string;
  schoolLogoUrl?: string;
  authLoading: boolean;
  authError: string | null;
  onClose: () => void;
  onGoogleSignIn: () => Promise<void>;
  onStudentLogin: (loginId: string, password: string) => Promise<{ ok: boolean; error?: string }>;
}

export const PortalLoginModal: React.FC<LoginModalProps> = ({
  open,
  schoolName,
  schoolLogoUrl,
  authLoading,
  authError,
  onClose,
  onGoogleSignIn,
  onStudentLogin,
}) => {
  const [tab, setTab] = useState<'student' | 'staff'>('student');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  if (!open) return null;

  const handleStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!loginId.trim() || !password) {
      setLocalError('Enter your Student ID and password.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await onStudentLogin(loginId.trim(), password);
      if (!res.ok) {
        setLocalError(res.error || 'Invalid Student ID or password.');
      } else {
        setLoginId('');
        setPassword('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            {authLoading || submitting ? (
              <SchoolLogoLoader logoUrl={schoolLogoUrl} schoolName={schoolName} size="md" />
            ) : (
              <SchoolLogoMark logoUrl={schoolLogoUrl} schoolName={schoolName} size="md" />
            )}
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-semibold text-[#0F2942]">Sign in to {schoolName}</h2>
              <p className="text-[11px] text-slate-500">Choose Student / Parent login or Staff &amp; Admin Google Sign-In.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Close sign-in dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setTab('student');
              setLocalError(null);
            }}
            className={`rounded-md py-2 cursor-pointer transition-colors ${
              tab === 'student' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Student / Parent ID
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('staff');
              setLocalError(null);
            }}
            className={`rounded-md py-2 cursor-pointer transition-colors ${
              tab === 'staff' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Staff / Admin (Google)
          </button>
        </div>

        <div className="p-6">
          {(localError || authError) && (
            <div className="mb-4 flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-900">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{localError || authError}</span>
            </div>
          )}

          {tab === 'student' ? (
            <form onSubmit={handleStudentSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700">Student Login ID</label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  spellCheck={false}
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="e.g., SS-2026-101"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Password</label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                />
                <p className="mt-1.5 text-[11px] text-slate-500">
                  First-time login: use your Student ID and default password <span className="font-mono font-medium text-slate-700">password</span>. You will be asked to create a new password immediately.
                </p>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-md bg-[#0F2942] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
              >
                <KeyRound className="h-4 w-4" />
                {submitting ? 'Signing in...' : 'Open Student & Parent Portal'}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-1.5">
                <p className="flex items-center gap-1.5 font-semibold text-[#0F2942]">
                  <UserCheck className="h-4 w-4" />
                  Role-Approved Access
                </p>
                <p>
                  New accounts are routed to the school home page and the Owner/Admin is notified to assign your role
                  (<strong>Owner</strong>, <strong>Executive</strong>, <strong>Staff</strong>, <strong>Teacher</strong>, or <strong>Parent</strong>).
                </p>
              </div>
              <button
                type="button"
                disabled={authLoading}
                onClick={() => void onGoogleSignIn()}
                className="flex w-full items-center justify-center gap-2 rounded-md bg-[#0F2942] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
              >
                <LogIn className="h-4 w-4" />
                {authLoading ? 'Opening Google Sign-In...' : 'Continue with Google'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface ForcePasswordResetProps {
  loginId: string;
  studentName: string;
  forced: boolean;
  onSubmit: (newPassword: string, currentPassword?: string) => Promise<{ ok: boolean; error?: string }>;
  onCancelOrLogout: () => void;
}

export const ForcePasswordResetScreen: React.FC<ForcePasswordResetProps> = ({
  loginId,
  studentName,
  forced,
  onSubmit,
  onCancelOrLogout,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const policyErr = validateNewStudentPassword(newPassword, loginId);
    if (policyErr) {
      setError(policyErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setSaving(true);
    try {
      const res = await onSubmit(newPassword, forced ? undefined : currentPassword);
      if (!res.ok) {
        setError(res.error || 'Could not update password.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F8F9FA] p-6">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="flex items-center gap-2.5 text-[#0F2942]">
          <KeyRound className="h-5 w-5" />
          <h1 className="font-display text-xl font-semibold">
            {forced ? 'Reset Your Default Password' : 'Change Student Password'}
          </h1>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          {forced ? (
            <>
              Welcome, <strong>{studentName}</strong> (<span className="font-mono">{loginId}</span>). For your security,
              you must change the default password before accessing the Student &amp; Parent Portal.
            </>
          ) : (
            <>
              Update the portal password for <strong>{studentName}</strong> (<span className="font-mono">{loginId}</span>).
            </>
          )}
        </p>

        {error && (
          <div className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-900">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {!forced && (
            <div>
              <label className="block text-xs font-medium text-slate-700">Current Password</label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700">New Password (min 8 characters)</label>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Choose a strong password"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Confirm New Password</label>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={onCancelOrLogout}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {forced ? 'Sign Out' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-[#0F2942] px-5 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Updating...' : 'Save Password & Continue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
