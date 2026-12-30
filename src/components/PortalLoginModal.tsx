'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Eye, EyeOff, KeyRound, LogIn, ShieldAlert, UserCheck, X } from 'lucide-react';
import { validateNewStudentPassword } from '@/lib/server/policy';
import { ModalDialog } from './ui/ModalDialog';
import { SchoolLogoLoader, SchoolLogoMark } from './ui/SchoolLogoLoader';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function triggerShake(el: HTMLElement | null) {
  if (!el || prefersReducedMotion() || typeof el.animate !== 'function') return;
  el.animate(
    [
      { transform: 'translate3d(0, 0, 0)' },
      { transform: 'translate3d(-7px, 0, 0)' },
      { transform: 'translate3d(6px, 0, 0)' },
      { transform: 'translate3d(-4px, 0, 0)' },
      { transform: 'translate3d(3px, 0, 0)' },
      { transform: 'translate3d(-1px, 0, 0)' },
      { transform: 'translate3d(0, 0, 0)' },
    ],
    {
      duration: 360,
      easing: 'cubic-bezier(0.36, 0.07, 0.19, 0.97)',
    }
  );
}

const BlurMorphEyeIcon: React.FC<{ visible: boolean }> = ({ visible }) => (
  <span className="relative inline-flex h-4 w-4 items-center justify-center" aria-hidden="true">
    <Eye
      className={`absolute h-4 w-4 transition-[opacity,transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:blur-none ${
        visible ? 'opacity-0 scale-75 blur-[3px]' : 'opacity-100 scale-100 blur-0'
      }`}
    />
    <EyeOff
      className={`absolute h-4 w-4 transition-[opacity,transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:blur-none ${
        visible ? 'opacity-100 scale-100 blur-0' : 'opacity-0 scale-75 blur-[3px]'
      }`}
    />
  </span>
);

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
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const titleId = useId();
  const loginInputId = useId();
  const passwordInputId = useId();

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
    <ModalDialog
      open={open}
      onClose={onClose}
      titleId={titleId}
      maxWidthClass="max-w-md"
      panelClassName="w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
    >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            {authLoading || submitting ? (
              <SchoolLogoLoader logoUrl={schoolLogoUrl} schoolName={schoolName} size="md" />
            ) : (
              <SchoolLogoMark logoUrl={schoolLogoUrl} schoolName={schoolName} size="md" />
            )}
            <div className="min-w-0">
              <h2 id={titleId} className="truncate font-display text-lg font-semibold text-[#0F2942]">
                Sign in to {schoolName}
              </h2>
              <p className="text-[11px] text-slate-500">Choose Student / Parent login or Staff &amp; Admin Google Sign-In.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Close sign-in dialog"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Sign-in account type"
          className="grid grid-cols-2 border-b border-slate-200 bg-slate-50 p-1 text-xs font-medium"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'student'}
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
            role="tab"
            aria-selected={tab === 'staff'}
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
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-900"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{localError || authError}</span>
            </div>
          )}

          {tab === 'student' ? (
            <form onSubmit={handleStudentSubmit} className="space-y-4">
              <div>
                <label htmlFor={loginInputId} className="block text-xs font-medium text-slate-700">
                  Student Login ID
                </label>
                <input
                  id={loginInputId}
                  type="text"
                  required
                  autoComplete="username"
                  spellCheck={false}
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="e.g., SS-2026-101"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm focus:border-[#0F2942] focus-visible:outline-2 focus-visible:outline-[#0F2942]"
                />
              </div>
              <div>
                <label htmlFor={passwordInputId} className="block text-xs font-medium text-slate-700">
                  Password
                </label>
                <div className="relative mt-1">
                  <input
                    id={passwordInputId}
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 pr-12 sm:pr-10 text-sm focus:border-[#0F2942] focus-visible:outline-2 focus-visible:outline-[#0F2942]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 right-0 sm:right-1.5 my-auto inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  First-time login: use your Student ID and default password <span className="font-mono font-medium text-slate-700">password</span>. You will be asked to create a new password immediately.
                </p>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-md bg-[#0F2942] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
              >
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Signing in...' : 'Open Student & Parent Portal'}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-1.5">
                <p className="flex items-center gap-1.5 font-semibold text-[#0F2942]">
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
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
                <LogIn className="h-4 w-4" aria-hidden="true" />
                {authLoading ? 'Opening Google Sign-In...' : 'Continue with Google'}
              </button>
            </div>
          )}
        </div>
    </ModalDialog>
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
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const currentId = useId();
  const newId = useId();
  const confirmId = useId();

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
          <div role="alert" className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-900">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {!forced && (
            <div>
              <label htmlFor={currentId} className="block text-xs font-medium text-slate-700">Current Password</label>
              <div className="relative mt-1">
                <input
                  id={currentId}
                  type={showCurrentPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 pr-12 sm:pr-10 text-sm focus:border-[#0F2942] focus-visible:outline-2 focus-visible:outline-[#0F2942]"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPassword((v) => !v)}
                  aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                  aria-pressed={showCurrentPassword}
                  className="absolute inset-y-0 right-0 sm:right-1.5 my-auto inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                >
                  {showCurrentPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </button>
              </div>
            </div>
          )}
          <div>
            <label htmlFor={newId} className="block text-xs font-medium text-slate-700">New Password (min 8 characters)</label>
            <div className="relative mt-1">
              <input
                id={newId}
                type={showNewPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Choose a strong password"
                className="w-full rounded-md border border-slate-300 px-3 py-2 pr-12 sm:pr-10 text-sm focus:border-[#0F2942] focus-visible:outline-2 focus-visible:outline-[#0F2942]"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((v) => !v)}
                aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                aria-pressed={showNewPassword}
                className="absolute inset-y-0 right-0 sm:right-1.5 my-auto inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                {showNewPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>
          </div>
          <div>
            <label htmlFor={confirmId} className="block text-xs font-medium text-slate-700">Confirm New Password</label>
            <div className="relative mt-1">
              <input
                id={confirmId}
                type={showConfirmPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full rounded-md border border-slate-300 px-3 py-2 pr-12 sm:pr-10 text-sm focus:border-[#0F2942] focus-visible:outline-2 focus-visible:outline-[#0F2942]"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((v) => !v)}
                aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                aria-pressed={showConfirmPassword}
                className="absolute inset-y-0 right-0 sm:right-1.5 my-auto inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                {showConfirmPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>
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
