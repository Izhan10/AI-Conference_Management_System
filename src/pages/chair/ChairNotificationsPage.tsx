import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';

export const ChairNotificationsPage: React.FC = () => {
  const {
    markNotificationRead,
    markAllNotificationsRead,
    activeConferenceId,
    getNotificationsForWorkspace,
  } = useApp();
  const navigate = useNavigate();

  const workspaceNotifications = getNotificationsForWorkspace('Chair', activeConferenceId);

  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const filtered = workspaceNotifications.filter((n) => (filter === 'all' ? true : !n.read));

  return (
    <div className="max-w-4xl mx-auto space-y-space-xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-space-md pb-space-md">
        <div>
          <span className="font-label-sm text-secondary uppercase tracking-wider font-semibold block mb-1">
            Conference Operations / Notifications
          </span>
          <h1 className="font-headline-lg text-headline-lg text-on-surface">
            Chair Operational Notifications
          </h1>
          <p className="font-body-md text-on-surface-variant mt-1">
            Real-time alerts for paper submissions, reviewer responses, overdue evaluations, and score disagreements.
          </p>
        </div>
        <button
          type="button"
          onClick={markAllNotificationsRead}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 font-label-md text-on-surface hover:bg-surface-container-low cursor-pointer shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">done_all</span>
          <span>Mark All Read</span>
        </button>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`px-4 py-1.5 rounded font-label-md cursor-pointer ${
            filter === 'all'
              ? 'bg-primary text-on-primary font-semibold'
              : 'bg-surface-container-lowest text-on-surface-variant'
          }`}
        >
          All ({workspaceNotifications.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('unread')}
          className={`px-4 py-1.5 rounded font-label-md cursor-pointer ${
            filter === 'unread'
              ? 'bg-primary text-on-primary font-semibold'
              : 'bg-surface-container-lowest text-on-surface-variant'
          }`}
        >
          Unread ({workspaceNotifications.filter((n) => !n.read).length})
        </button>
      </div>

      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl text-center text-secondary text-xs">
            No notifications match this filter.
          </div>
        ) : (
          filtered.map((n) => (
            <div
              key={n.id}
              onClick={() => {
                markNotificationRead(n.id);
                if (n.link) navigate(n.link);
              }}
              className={`rounded-lg bg-surface-container-lowest shadow-sm p-space-lg flex items-start justify-between gap-4 cursor-pointer border transition-colors ${
                !n.read ? 'border-primary/40 bg-surface-container-low/50' : 'border-transparent hover:bg-surface-container-low/30'
              }`}
            >
              <div className="flex items-start gap-3">
                <span className="material-symbols-outlined text-primary text-[20px] mt-0.5">
                  {n.type === 'review' ? 'warning' : n.type === 'submission' ? 'description' : 'notifications'}
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-title-md text-on-surface">{n.title}</h3>
                    {!n.read && <span className="w-2 h-2 rounded-full bg-primary" />}
                  </div>
                  <p className="font-body-sm text-on-surface-variant mt-0.5">{n.message}</p>
                </div>
              </div>
              <span className="font-code-sm text-secondary shrink-0">
                {new Date(n.createdAt).toLocaleDateString()}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
