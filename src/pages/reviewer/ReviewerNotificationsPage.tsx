import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';

export const ReviewerNotificationsPage: React.FC = () => {
  const {
    assignments,
    reviews,
    papers,
    currentUser,
    activeConference,
    getNotificationsForWorkspace,
    markNotificationRead,
    markAllNotificationsRead,
    addToast,
  } = useApp();
  const navigate = useNavigate();

  const workspaceNotifications = getNotificationsForWorkspace(
    'Reviewer',
    activeConference.id
  );
  const conferencePaperIds = new Set(
    papers.filter((p) => p.conferenceId === activeConference.id).map((p) => p.id)
  );

  const [activeTab, setActiveTab] = useState<'all' | 'unread' | 'assignment' | 'review'>('all');
  const [prefsOpen, setPrefsOpen] = useState(false);

  const unreadCount = workspaceNotifications.filter((n) => !n.read).length;
  const totalAssigned = assignments.filter(
    (a) => a.reviewerId === currentUser?.id && conferencePaperIds.has(a.paperId)
  ).length;
  const completedCount = reviews.filter(
    (r) =>
      r.reviewerId === currentUser?.id && !r.isDraft && conferencePaperIds.has(r.paperId)
  ).length;
  const pct = totalAssigned > 0 ? Math.round((completedCount / totalAssigned) * 100) : 0;

  const filtered = workspaceNotifications.filter((n) => {
    if (activeTab === 'unread') return !n.read;
    if (activeTab === 'assignment') return n.type === 'assignment' || n.type === 'invitation';
    if (activeTab === 'review') return n.type === 'review' || n.type === 'system';
    return true;
  });

  const handleCopyCalendar = () => {
    navigator.clipboard?.writeText?.('webcal://aicms.org/feeds/reviewers/cycle-2026.ics');
    addToast('Calendar Feed Copied', 'iCal deadline feed URL copied to clipboard.', 'success');
  };

  return (
    <div className="flex flex-col gap-6 max-w-[1360px] mx-auto w-full pb-12">
      {/* Screen Title Bar */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[12px] text-[#737685] mb-1">
            <span>Peer Review Console</span>
            <span>/</span>
            <span className="text-[#0045b7] font-medium">Activity Stream</span>
          </div>
          <div className="flex items-center gap-3">
            <h1 className="font-serif text-[28px] md:text-[36px] font-bold text-[#17233D] tracking-tight">
              Notifications
            </h1>
            {unreadCount > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ffdad6] text-[#93000a] text-[11px] font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-[#ba1a1a] animate-pulse" />
                {unreadCount} unread alert{unreadCount > 1 ? 's' : ''}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyCalendar}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-white border border-[#E3E7EC] text-[#17233D] hover:bg-[#f0f4fc] text-[13px] font-medium shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px] text-[#0045b7]">calendar_add_on</span>
            <span>Copy iCal Feed</span>
          </button>
          <button
            type="button"
            onClick={markAllNotificationsRead}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-white border border-[#E3E7EC] text-[#17233D] hover:bg-[#f0f4fc] text-[13px] font-medium shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px] text-[#0045b7]">done_all</span>
            <span>Mark all as read</span>
          </button>
          <button
            type="button"
            onClick={() => setPrefsOpen(true)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white border border-[#E3E7EC] text-[#737685] hover:text-[#17233D] text-[13px] font-medium shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">tune</span>
          </button>
        </div>
      </div>

      {/* Review Cycle Digest Banner with Completion Dial */}
      <div className="relative overflow-hidden rounded-xl bg-[#d1dcff]/40 border border-[#2f5fd0]/20 p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-xl bg-[#2f5fd0] text-white flex items-center justify-center shrink-0 shadow-sm">
              <span className="material-symbols-outlined text-[24px]">event_note</span>
            </div>
            <div className="space-y-1 max-w-2xl">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0045b7]">
                  Review Cycle Notification Digest
                </span>
                <span className="text-[#737685]">&bull;</span>
                <span className="text-[12px] text-[#737685]">
                  {activeConference.acronym} {activeConference.year}
                </span>
              </div>
              <p className="text-[15px] text-[#191c1e] leading-snug">
                You are currently assigned <strong className="text-[#0045b7]">{totalAssigned} active papers</strong> with{' '}
                <strong>{completedCount} completed</strong>. Review deadline:{' '}
                <strong>{activeConference.cfp?.deadlines?.review || '2026-12-05'}</strong>.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 bg-white px-4 py-3 rounded-xl shrink-0 shadow-sm border border-[#E3E7EC]">
            <svg className="w-12 h-12 -rotate-90" viewBox="0 0 36 36">
              <circle
                cx="18"
                cy="18"
                r="15.5"
                fill="none"
                stroke="#e6e8ea"
                strokeWidth="3"
              />
              <circle
                cx="18"
                cy="18"
                r="15.5"
                fill="none"
                stroke="#2F5FD0"
                strokeWidth="3"
                strokeDasharray={`${pct}, 100`}
              />
            </svg>
            <div>
              <p className="font-serif text-[18px] font-bold text-[#17233D] leading-tight">{pct}%</p>
              <p className="text-[11px] text-[#737685]">Reviews Complete</p>
            </div>
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2">
        {([
          { id: 'all', label: 'All Activity' },
          { id: 'unread', label: `Unread (${unreadCount})` },
          { id: 'assignment', label: 'Assignments & Invitations' },
          { id: 'review', label: 'Reviews & Reminders' },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-1.5 rounded-lg text-[12px] font-semibold cursor-pointer ${
              activeTab === tab.id
                ? 'bg-[#d1dcff] text-[#0045b7]'
                : 'bg-white border border-[#E3E7EC] text-[#484f59] hover:bg-[#f2f4f6]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Notification Cards */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white rounded-xl border border-[#E3E7EC] p-8 text-center text-[13px] text-[#737685]">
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
              className={`bg-white rounded-xl border p-5 shadow-sm flex items-start justify-between gap-4 cursor-pointer transition-colors ${
                !n.read
                  ? 'border-[#2f5fd0]/40 bg-[#f0f4fc]/40'
                  : 'border-[#E3E7EC] hover:bg-[#f8f9fb]'
              }`}
            >
              <div className="flex items-start gap-3">
                <span
                  className={`mt-1 w-2.5 h-2.5 rounded-full shrink-0 ${
                    !n.read ? 'bg-[#2F5FD0]' : 'bg-[#c3c6d6]'
                  }`}
                />
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-bold text-[#17233D]">{n.title}</span>
                    <span className="px-2 py-0.5 rounded bg-[#f2f4f6] text-[#434653] text-[10px] font-semibold uppercase">
                      {n.type}
                    </span>
                  </div>
                  <p className="text-[13px] text-[#434653] mt-1">{n.message}</p>
                  <p className="text-[11px] text-[#737685] mt-1">
                    {new Date(n.createdAt).toLocaleString()}
                  </p>
                </div>
              </div>
              {n.link && (
                <span className="text-[12px] font-semibold text-[#0045b7] shrink-0">Open &rarr;</span>
              )}
            </div>
          ))
        )}
      </div>

      {prefsOpen && (
        <div className="fixed inset-0 bg-[#17233D]/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 border border-[#E3E7EC] shadow-2xl space-y-4">
            <h3 className="font-serif text-[18px] font-bold text-[#17233D]">
              Reviewer Reminder Preferences
            </h3>
            <label className="flex items-center justify-between text-[13px] text-[#191c1e]">
              <span>Immediate assignment emails</span>
              <input type="checkbox" defaultChecked />
            </label>
            <label className="flex items-center justify-between text-[13px] text-[#191c1e]">
              <span>48-hour review deadline reminders</span>
              <input type="checkbox" defaultChecked />
            </label>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => {
                  setPrefsOpen(false);
                  addToast('Preferences Updated', 'Notification cadence saved.', 'success');
                }}
                className="px-4 py-2 rounded-lg bg-[#2F5FD0] text-white text-[13px] font-semibold cursor-pointer"
              >
                Save Preferences
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
