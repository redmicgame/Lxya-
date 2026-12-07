import React, { useEffect, useState } from 'react';
import { X, Upload, CheckCircle2, ArrowRight, Loader2, LogOut } from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import type { AuthUser } from '../types.ts';
import { compressImageToDataUrl } from '../lib/api.ts';
import {
  checkUsernameAvailable,
  completeOnboarding,
  fetchCurrentAuthUser,
  logoutFirebase,
  signInWithGoogle,
} from '../lib/firebaseService.ts';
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
  onboardingFbUser = null,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  initialMode?: 'login' | 'signup';
  onboardingFbUser?: FirebaseUser | null;
  onClose: () => void;
  onSuccess: (user: AuthUser) => void;
}) {
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(onboardingFbUser);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Onboarding fields
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameState, setUsernameState] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [dob, setDob] = useState('2000-01-15');
  const [avatarUrl, setAvatarUrl] = useState('');

  useEffect(() => {
    setFbUser(onboardingFbUser);
    if (onboardingFbUser) {
      setDisplayName(onboardingFbUser.displayName || '');
      setAvatarUrl(onboardingFbUser.photoURL || '');
      const suggested = (onboardingFbUser.email?.split('@')[0] || '')
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '')
        .slice(0, 20);
      if (suggested.length >= 3) setUsername(suggested);
    }
  }, [onboardingFbUser, isOpen]);

  useEffect(() => {
    const clean = username.toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (clean.length < 3) {
      setUsernameState('idle');
      return;
    }
    let cancelled = false;
    setUsernameState('checking');
    const t = setTimeout(() => {
      checkUsernameAvailable(clean)
        .then((avail) => {
          if (!cancelled) setUsernameState(avail ? 'available' : 'taken');
        })
        .catch(() => {
          if (!cancelled) setUsernameState('idle');
        });
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [username]);

  if (!isOpen) return null;

  const handleGoogleSignIn = async () => {
    setError('');
    setLoading(true);
    try {
      const userCred = await signInWithGoogle();
      const existing = await fetchCurrentAuthUser(userCred);
      if (existing) {
        onSuccess(existing);
        onClose();
        return;
      }
      setFbUser(userCred);
      setDisplayName(userCred.displayName || '');
      setAvatarUrl(userCred.photoURL || '');
      const suggested = (userCred.email?.split('@')[0] || '')
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '')
        .slice(0, 20);
      if (suggested.length >= 3) setUsername(suggested);
    } catch (err) {
      setError((err as Error).message || 'Google sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const compressed = await compressImageToDataUrl(file, 480, 0.78);
      setAvatarUrl(compressed);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCompleteOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbUser) return;
    setError('');
    setLoading(true);
    try {
      const created = await completeOnboarding({
        fbUser,
        displayName,
        username,
        dob,
        avatarUrl,
      });
      onSuccess(created);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchAccount = async () => {
    await logoutFirebase();
    setFbUser(null);
    setError('');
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
            {fbUser
              ? 'Finish setting up your L✦YA profile to start creating.'
              : initialMode === 'login'
              ? 'Welcome back to your world and creator rewards.'
              : 'Join L✦YA — early members unlock the permanent OG check.'}
          </p>
        </div>

        {error && (
          <div className="mb-4 px-4 py-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-sm">
            {error}
          </div>
        )}

        {!fbUser ? (
          <div className="space-y-4">
            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleSignIn}
              className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white font-bold text-sm shadow-md shadow-[#7C5CFF]/20 hover:opacity-95 transition-opacity disabled:opacity-50 flex items-center justify-center gap-3"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <span className="w-6 h-6 rounded-full bg-white text-[#181424] font-bold text-xs flex items-center justify-center">
                  G
                </span>
              )}
              <span>{loading ? 'Connecting...' : 'Continue with Google'}</span>
            </button>

            <div className="p-4 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-xs text-[#655E7A] dark:text-[#9F97B8] space-y-1.5 leading-relaxed">
              <p className="font-bold text-[#181424] dark:text-white">How L✦YA accounts work</p>
              <p>• Sign in securely with your verified Google account.</p>
              <p>• Pick your unique @username, display name, and avatar.</p>
              <p>• First 1,000 members earn the permanent Grey OG verification mark.</p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCompleteOnboarding} className="space-y-4">
            <div className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] text-xs">
              <span className="text-[#655E7A] dark:text-[#9F97B8] truncate">
                Signed in as <strong className="text-[#181424] dark:text-white">{fbUser.email}</strong>
              </span>
              <button
                type="button"
                onClick={handleSwitchAccount}
                className="inline-flex items-center gap-1 font-bold text-[#7C5CFF] hover:underline shrink-0 ml-2 whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" /> Switch
              </button>
            </div>

            <div className="flex items-center gap-3">
              <Avatar src={avatarUrl} name={displayName || 'L'} size="lg" />
              <div className="flex-1">
                <p className="text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] mb-1.5">
                  Profile Picture (Optional)
                </p>
                <div className="flex items-center gap-2">
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F4F1FC] dark:bg-[#231F36] text-xs font-semibold text-[#7C5CFF] hover:opacity-90 whitespace-nowrap">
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
                minLength={2}
                maxLength={50}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your Name"
                className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8]">Unique Username</label>
                {usernameState === 'checking' && <span className="text-[11px] text-[#655E7A]">Checking...</span>}
                {usernameState === 'available' && (
                  <span className="text-[11px] text-emerald-600 font-semibold inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" /> Available
                  </span>
                )}
                {usernameState === 'taken' && (
                  <span className="text-[11px] text-rose-500 font-semibold">Already taken</span>
                )}
              </div>
              <div className="relative">
                <span className="absolute left-4 top-2.5 text-sm text-[#655E7A]">@</span>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={24}
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                  placeholder="yourhandle"
                  className="w-full pl-8 pr-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#655E7A] dark:text-[#9F97B8] mb-1">Date of Birth</label>
              <input
                type="date"
                required
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className="w-full px-4 py-2.5 rounded-2xl bg-[#F7F5FC] dark:bg-[#231F36] border border-[#ECE8F6] dark:border-[#2B2640] text-sm focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]"
              />
            </div>

            <button
              type="submit"
              disabled={loading || usernameState === 'taken'}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#F43F8E] text-white font-semibold text-sm shadow-md shadow-[#7C5CFF]/20 hover:opacity-95 transition-opacity disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {loading ? 'Creating profile...' : 'Create L✦YA Profile'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
