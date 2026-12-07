import React, { useState } from 'react';
import { X, Upload, CheckCircle2, ArrowRight } from 'lucide-react';
import { api, setMemoryAuthToken } from '../lib/api.ts';
import type { AuthUser } from '../types.ts';
import { LxyaWordmark } from './LxyaBrand.tsx';
import { Avatar } from './Avatar.tsx';

const PRESET_AVATARS = [
  '/src/assets/images/avatar_maya_1796601202466.jpg',
  '/src/assets/images/avatar_kai_1796601203033.jpg',
  '/src/assets/images/avatar_sana_1796601203530.jpg',
];

export function AuthModal({
  isOpen,
  initialMode = 'signup',
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  initialMode?: 'login' | 'signup' | 'forgot';
  onClose: () => void;
  onSuccess: (user: AuthUser, wsToken: string) => void;
}) {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot' | 'reset'>(initialMode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Signup fields
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [dob, setDob] = useState('2000-01-15');
  const [avatarUrl, setAvatarUrl] = useState('');

  // Reset fields
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  if (!isOpen) return null;

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2_000_000) {
      setError('Profile picture must be under 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAvatarUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post<{ user: AuthUser; wsToken: string }>('/api/auth/signup', {
        display_name: displayName,
        username,
        email,
        password,
        dob,
        avatar_url: avatarUrl,
      });
      setMemoryAuthToken(res.wsToken);
      onSuccess(res.user, res.wsToken);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post<{ user: AuthUser; wsToken: string }>('/api/auth/login', {
        identifier,
        password: loginPassword,
      });
      setMemoryAuthToken(res.wsToken);
      onSuccess(res.user, res.wsToken);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setLoading(true);
    try {
      const res = await api.post<{ message: string; devPreviewCode?: string }>('/api/auth/forgot-password', {
        email: resetEmail,
      });
      setInfoMsg(
        res.devPreviewCode
          ? `Reset code ready: ${res.devPreviewCode} (valid for 30 minutes)`
          : res.message
      );
      setMode('reset');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.post('/api/auth/reset-password', {
        email: resetEmail,
        code: resetCode,
        newPassword,
      });
      setInfoMsg('Password updated! You can log in now.');
      setMode('login');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="relative w-full max-w-md max-h-[92vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#181526] border border-[#ECE8F6] dark:border-[#2B2640] shadow-2xl p-6">
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 w-10 h-10 rounded-full flex items-center justify-center text-[#655E7A] dark:text-[#9F97B8] hover:bg-[#F4F1FC] dark:hover:bg-[#231F36] transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center text-center mb-6">
          <LxyaWordmark size="lg" />
          <p className="mt-1.5 text-sm text-[#655E7A] dark:text-[#9F97B8]">
            {mode === 'signup'
              ? 'Join LXYA — early members unlock the permanent OG badge.'
              : mode === 'login'
              ? 'Welcome back to your world and creator rewards.'
              : 'Recover access to your LXYA account.'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-2xl bg-[#F4F1FC] dark:bg-[#231F36] mb-5">
          <button
            type="button"
            onClick={() => {
              setError('');
              setMode('signup');
            }}
            className={`flex-1 py-2 text-sm font-semibold rounded-xl transition-colors whitespace-nowrap ${
              mode === 'signup'
                ? 'bg-white dark:bg-[#181526] text-[#181424] dark:text-white shadow-sm'
                : 'text-[#655E7A] dark:text-[#9F97B8]'
            }`}
          >
            Create Account
          </button>
          <button
            type="button"
            onClick={() => {
              setError('');
              setMode('login');
            }}
            className={`flex-1 py-2 text-sm font-semibold rounded-xl transition-colors whitespace-nowrap ${
              mode === 'login'
                ? 'bg-white dark:bg-[#181526] text-[#181424] dark:text-white shadow-sm'
                : 'text-[#655E7A] dark:text-[#9F97B8]'
            }`}
          >
            Log In
          </button>
        </div>

        {error && (
          <div className="mb-4 px-4 py-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-sm">
            {error}
          </div>
        )}
        {infoMsg && (
          <div className="mb-4 px-4 py-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 text-sm flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{infoMsg}</span>
          </div>
        )}

        {mode === 'signup' && (
          <form onSubmit={handleSignup} className="space-y-3.5">
            <div className="flex items-center gap-3">
              <Avatar src={avatarUrl} name={displayName || 'L'} size="lg" />
              <div className="flex-1">
                <p className="text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] mb-1.5">
                  Profile Picture (Optional)
                </p>
                <div className="flex items-center gap-2">
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F4F1FC] dark:bg-[#231F36] text-xs font-semibold text-[#7C5CFF] hover:opacity-90">
                    <Upload className="w-3.5 h-3.5" />
                    Upload
                    <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                  </label>
                  {PRESET_AVATARS.map((url, idx) => (
                    <button
                      key={url}
                      type="button"
                      onClick={() => setAvatarUrl(url)}
                      aria-label={`Choose preset avatar ${idx + 1}`}
                      className={`w-7 h-7 rounded-full overflow-hidden ring-2 transition-transform ${
                        avatarUrl === url ? 'ring-[#F43F8E] scale-110' : 'ring-transparent'
                      }`}
                    >
                      <img src={url} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] mb-1">Display Name</label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Maya Lin"
                className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] mb-1">
                Unique Username
              </label>
              <div className="relative">
                <span className="absolute left-4 top-2.5 text-sm text-[#655E7A]">@</span>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                  placeholder="mayacreates"
                  className="w-full pl-8 pr-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] mb-1">Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="8+ chars"
                  className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] mb-1">
                  Date of Birth
                </label>
                <input
                  type="date"
                  required
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white font-semibold text-sm shadow-md shadow-[#7C5CFF]/20 hover:opacity-95 transition-opacity disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {loading ? 'Creating account...' : 'Join L✦YA'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] mb-1">
                Email or Username
              </label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="@username or email"
                className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] mb-1">Password</label>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('forgot');
                }}
                className="text-xs font-semibold text-[#7C5CFF] hover:underline"
              >
                Forgot password?
              </button>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white font-semibold text-sm shadow-md shadow-[#7C5CFF]/20 hover:opacity-95 transition-opacity disabled:opacity-50"
            >
              {loading ? 'Signing in...' : 'Log In'}
            </button>
          </form>
        )}

        {mode === 'forgot' && (
          <form onSubmit={handleForgot} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] mb-1">
                Account Email
              </label>
              <input
                type="email"
                required
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-2xl bg-[#7C5CFF] text-white font-semibold text-sm hover:opacity-95"
            >
              {loading ? 'Generating code...' : 'Send Reset Code'}
            </button>
          </form>
        )}

        {mode === 'reset' && (
          <form onSubmit={handleReset} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] mb-1">
                6-Digit Reset Code
              </label>
              <input
                type="text"
                required
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                placeholder="123456"
                className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] mb-1">
                New Password
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="8+ characters"
                className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-2xl bg-[#7C5CFF] text-white font-semibold text-sm hover:opacity-95"
            >
              {loading ? 'Resetting...' : 'Reset Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
