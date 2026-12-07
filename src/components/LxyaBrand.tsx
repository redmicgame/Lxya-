import React from 'react';
import type { BadgeType } from '../types.ts';

export function FourPointStar({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="lxya-star-grad" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8B5CF6" />
          <stop offset="55%" stopColor="#A855F7" />
          <stop offset="100%" stopColor="#F43F8E" />
        </linearGradient>
      </defs>
      <path
        d="M12 2.2C12.7 2.2 13.2 2.7 13.4 3.4L14.7 8.1C14.9 8.7 15.3 9.1 15.9 9.3L20.6 10.6C21.3 10.8 21.8 11.3 21.8 12C21.8 12.7 21.3 13.2 20.6 13.4L15.9 14.7C15.3 14.9 14.9 15.3 14.7 15.9L13.4 20.6C13.2 21.3 12.7 21.8 12 21.8C11.3 21.8 10.8 21.3 10.6 20.6L9.3 15.9C9.1 15.3 8.7 14.9 8.1 14.7L3.4 13.4C2.7 13.2 2.2 12.7 2.2 12C2.2 11.3 2.7 10.8 3.4 10.6L8.1 9.3C8.7 9.1 9.1 8.7 9.3 8.1L10.6 3.4C10.8 2.7 11.3 2.2 12 2.2Z"
        fill="url(#lxya-star-grad)"
      />
    </svg>
  );
}

export function LxyaWordmark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const textCls =
    size === 'lg'
      ? 'text-3xl tracking-tight'
      : size === 'sm'
      ? 'text-xl tracking-tight'
      : 'text-2xl tracking-tight';
  const starCls = size === 'lg' ? 'w-7 h-7' : size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';

  return (
    <span className={`inline-flex items-center font-display font-bold select-none whitespace-nowrap shrink-0 text-[#181424] dark:text-[#F6F4FF] ${textCls}`}>
      <span>L</span>
      <FourPointStar className={`${starCls} mx-0.5 inline-block`} />
      <span>YA</span>
    </span>
  );
}

const BADGE_META: Record<
  BadgeType,
  { label: string; bg: string; ring: string; title: string }
> = {
  golden: {
    label: 'Administration',
    bg: 'bg-amber-400 text-amber-950',
    ring: 'ring-amber-300/60',
    title: 'Golden Check — LXYA Executive & Administration',
  },
  blue: {
    label: 'Monetized',
    bg: 'bg-sky-500 text-white',
    ring: 'ring-sky-300/50',
    title: 'Blue Check — Monetized LXYA Creator Rewards Member',
  },
  pink: {
    label: 'Popular',
    bg: 'bg-pink-500 text-white',
    ring: 'ring-pink-300/50',
    title: 'Pink Check — Popular Creator (1,000+ Followers)',
  },
  grey: {
    label: 'OG',
    bg: 'bg-slate-400 text-white dark:bg-slate-500',
    ring: 'ring-slate-300/50',
    title: 'Grey Check — OG Member (First 1,000 Accounts)',
  },
};

const ORDER: BadgeType[] = ['golden', 'blue', 'pink', 'grey'];

export function VerificationBadges({
  badges,
  size = 'sm',
}: {
  badges: BadgeType[];
  size?: 'xs' | 'sm' | 'md';
}) {
  if (!badges || badges.length === 0) return null;
  const sorted = ORDER.filter((b) => badges.includes(b));
  const dim = size === 'md' ? 'w-5 h-5' : size === 'xs' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  const iconDim = size === 'md' ? 'w-3 h-3' : size === 'xs' ? 'w-2.5 h-2.5' : 'w-2.5 h-2.5';

  return (
    <span className="inline-flex items-center gap-1 shrink-0 align-middle">
      {sorted.map((type) => {
        const meta = BADGE_META[type];
        return (
          <span
            key={type}
            title={meta.title}
            aria-label={meta.title}
            className={`inline-flex items-center justify-center rounded-full ${dim} ${meta.bg} ${
              type === 'golden' ? 'ring-2 ' + meta.ring + ' shadow-sm' : ''
            }`}
          >
            <svg viewBox="0 0 16 16" fill="none" className={iconDim} aria-hidden="true">
              <path
                d="M3.5 8.5L6.5 11.5L12.5 4.8"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        );
      })}
    </span>
  );
}
