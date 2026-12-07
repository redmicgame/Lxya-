import React, { useState } from 'react';

const GRADIENTS = [
  'from-[#7C5CFF] to-[#F43F8E]',
  'from-violet-500 to-fuchsia-500',
  'from-indigo-500 to-purple-500',
  'from-rose-400 to-pink-500',
  'from-purple-500 to-sky-400',
];

export function Avatar({
  src,
  name,
  size = 'md',
  className = '',
  online,
}: {
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  online?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  const dims =
    size === 'xl'
      ? 'w-24 h-24 text-2xl'
      : size === 'lg'
      ? 'w-14 h-14 text-lg'
      : size === 'sm'
      ? 'w-8 h-8 text-xs'
      : size === 'xs'
      ? 'w-6 h-6 text-[10px]'
      : 'w-11 h-11 text-sm';

  const initials = (name || 'L')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');

  const colorIdx = (name || 'L').charCodeAt(0) % GRADIENTS.length;

  return (
    <div className={`relative inline-flex shrink-0 ${dims} ${className}`}>
      {src && !failed ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full rounded-full object-cover ring-2 ring-[#ECE8F6] dark:ring-[#2B2640]"
        />
      ) : (
        <div
          className={`w-full h-full rounded-full bg-gradient-to-br ${GRADIENTS[colorIdx]} text-white font-display font-bold flex items-center justify-center ring-2 ring-[#ECE8F6] dark:ring-[#2B2640] select-none`}
        >
          {initials}
        </div>
      )}
      {online && (
        <span
          title="Online"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#181526]"
        />
      )}
    </div>
  );
}
