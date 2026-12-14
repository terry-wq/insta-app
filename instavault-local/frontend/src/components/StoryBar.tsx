import { useState } from 'react';
import { Users } from 'lucide-react';
import type { TrackedUserSummary } from '@/types';

interface StoryBarProps {
  users: TrackedUserSummary[];
  selectedUsername: string;
  onSelectUser: (username: string) => void;
  isLoading?: boolean;
}

function AvatarImage({ username, avatarUrl }: { username: string; avatarUrl: string | null }) {
  const [failed, setFailed] = useState(false);

  if (!avatarUrl || failed) {
    return (
      <span className="font-display text-sm font-semibold text-slate-200 uppercase">
        {username.slice(0, 2)}
      </span>
    );
  }

  return (
    <img
      src={avatarUrl}
      alt={`Avatar de @${username}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-full w-full object-cover"
    />
  );
}

export function StoryBar({ users, selectedUsername, onSelectUser, isLoading }: StoryBarProps) {
  if (isLoading) {
    return (
      <div className="flex items-center gap-4 overflow-x-auto pb-2 thin-scrollbar">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="flex flex-col items-center gap-2 shrink-0 w-20 animate-pulse">
            <div className="h-14 w-14 rounded-full bg-slate-800" />
            <div className="h-3 w-14 rounded bg-slate-800" />
          </div>
        ))}
      </div>
    );
  }

  if (users.length === 0) {
    return null;
  }

  return (
    <section aria-label="Cuentas descargadas" className="border-b border-slate-800/80 pb-4">
      <div className="flex items-start gap-4 overflow-x-auto pb-1 thin-scrollbar">
        {/* Reset / All Accounts */}
        <button
          type="button"
          onClick={() => onSelectUser('')}
          className="group flex flex-col items-center gap-1.5 shrink-0 w-20 focus-visible:outline-none"
        >
          <div
            className={`h-14 w-14 rounded-full flex items-center justify-center border transition-transform group-hover:scale-105 ${
              selectedUsername === ''
                ? 'border-amber-500 bg-amber-500/15 text-amber-400 ring-2 ring-amber-500/40'
                : 'border-slate-700 bg-[#0F1623] text-slate-400'
            }`}
          >
            <Users className="h-5 w-5" aria-hidden="true" />
          </div>
          <span
            className={`text-xs truncate w-full text-center ${
              selectedUsername === '' ? 'text-white font-semibold' : 'text-slate-400'
            }`}
          >
            Todos
          </span>
          <span className="text-[11px] text-slate-500 tabular-nums">{users.length} cuentas</span>
        </button>

        {users.map((user) => {
          const isSelected = selectedUsername === user.username;
          return (
            <button
              key={user.id}
              type="button"
              onClick={() => onSelectUser(isSelected ? '' : user.username)}
              className="group flex flex-col items-center gap-1.5 shrink-0 w-20 focus-visible:outline-none"
            >
              <div
                className={`h-14 w-14 rounded-full p-0.5 transition-transform group-hover:scale-105 ${
                  isSelected
                    ? 'bg-gradient-to-tr from-amber-500 to-rose-500 ring-2 ring-amber-500/40'
                    : user.story_count > 0
                      ? 'bg-gradient-to-tr from-amber-500/70 to-rose-500/70'
                      : 'bg-slate-700'
                }`}
              >
                <div className="h-full w-full rounded-full overflow-hidden bg-[#0F1623] border-2 border-[#090D16] flex items-center justify-center">
                  <AvatarImage username={user.username} avatarUrl={user.avatar_url} />
                </div>
              </div>

              <span
                className={`text-xs truncate w-full text-center ${
                  isSelected ? 'text-white font-semibold' : 'text-slate-300'
                }`}
                title={`@${user.username}`}
              >
                {user.username}
              </span>
              <span className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                {user.story_count}h · {user.post_count}p
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
