import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';

export const AuthorNotificationsPage: React.FC = () => {
  const {
    emails,
    markNotificationRead,
    markAllNotificationsRead,
    currentUser,
    activeConferenceId,
    getNotificationsForWorkspace,
  } = useApp();
  const navigate = useNavigate();

  const workspaceNotifications = getNotificationsForWorkspace('Author', activeConferenceId);

  const latestEmail = emails.find(
    (e) =>
      e.to.toLowerCase() === (currentUser?.email || '').toLowerCase() &&
      (e.conferenceId === activeConferenceId || (e.actionUrl || '').startsWith('#/requests'))
  );

  return (
    <div className="space-y-4">
      <div className="row items-center justify-between">
        <h1 style={{ flex: 3 }}>Notifications</h1>
        <button
          type="button"
          className="btn o s"
          style={{ flex: 'none' }}
          onClick={markAllNotificationsRead}
        >
          Mark all as read
        </button>
      </div>

      <div className="card" style={{ marginTop: '14px' }}>
        {workspaceNotifications.length === 0 ? (
          <p className="mut py-4">You have no notifications for this conference.</p>
        ) : (
          workspaceNotifications.map((n) => (
            <div
              key={n.id}
              onClick={() => {
                markNotificationRead(n.id);
                if (n.link) navigate(n.link);
              }}
              className={`nt cursor-pointer hover:bg-[#f8f9fb] ${n.read ? 'read' : ''}`}
            >
              <div className="flex items-start gap-2.5">
                <i className="mt-1.5" />
                <div>
                  <b>{n.title}</b>
                  <div className="mut">
                    {n.message} &middot; {new Date(n.createdAt).toLocaleString()}
                  </div>
                </div>
              </div>
              <span className="pill" style={{ flex: 'none' }}>
                {n.type}
              </span>
            </div>
          ))
        )}
      </div>

      {latestEmail && (
        <div className="card">
          <h2>Email you receive</h2>
          <div className="mail mt-3">
            <div className="mut">
              From: AICMS
              <br />
              To: {latestEmail.to}
            </div>
            <p className="mt-2">
              <b>{latestEmail.subject}</b>
            </p>
            <p className="text-[13px] text-[#434653] whitespace-pre-line">{latestEmail.body}</p>
            <button
              type="button"
              className="btn s mt-2"
              onClick={() => navigate('/author/dashboard')}
            >
              Open paper
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
