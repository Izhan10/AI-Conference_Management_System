import React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useWorkspace } from '../../hooks/useWorkspace';
import { ConferenceRole } from '../../types';
import { getRoleHomeRoute } from '../../utils/routes';

interface WorkspaceGateProps {
  role: ConferenceRole;
  children: React.ReactNode;
}

/**
 * Shared guard for Author / Reviewer / Chair layouts:
 * - redirects unauthenticated users to login
 * - redirects users whose active workspace is a different role
 * - shows a neutral empty state when the active role has no held conference
 *   instead of mounting conference-scoped pages with an empty sentinel.
 *
 * The Author conference catalogue, read-only CFP/submission targets selected
 * with ?conferenceId=, and account settings remain accessible without an
 * Author membership so new users can browse and submit to open conferences.
 */
export const WorkspaceGate: React.FC<WorkspaceGateProps> = ({ role, children }) => {
  const {
    currentUser,
    activeRole,
    isAdmin,
    availableRoles,
    roleConferences,
    hasWorkspaceConference,
    conferences,
    switchRoleAndGo,
    goToCreateRequest,
    goToRequests,
  } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (isAdmin) {
    return <Navigate to="/admin/conferences" replace />;
  }

  if (activeRole !== role) {
    if (availableRoles.includes(role)) {
      // The user holds this role in some conference but is currently in a
      // different workspace. Keep the workspace boundary strict and let them
      // switch explicitly via the Role switcher.
      return <Navigate to={getRoleHomeRoute(activeRole)} replace />;
    }
    return <Navigate to={getRoleHomeRoute(activeRole)} replace />;
  }

  if (hasWorkspaceConference) {
    return <>{children}</>;
  }

  // Author-only routes that must work before an Author membership exists.
  const targetConfId = new URLSearchParams(location.search).get('conferenceId');
  const targetConf =
    targetConfId &&
    conferences.find(
      (c) =>
        c.id === targetConfId &&
        c.status !== 'Pending Approval' &&
        c.status !== 'Rejected'
    );
  const isAuthorPublicRoute =
    role === 'Author' &&
    (location.pathname === '/author/conferences' ||
      location.pathname === '/author/account' ||
      ((location.pathname === '/author/cfp' || location.pathname === '/author/submit') &&
        Boolean(targetConf)));
  const isReviewerInvitationsRoute =
    role === 'Reviewer' && location.pathname === '/reviewer/invitations';

  if (isAuthorPublicRoute || isReviewerInvitationsRoute) {
    return <>{children}</>;
  }

  const roleLabel = role.toLowerCase();
  const copy: Record<ConferenceRole, { title: string; body: string }> = {
    Author: {
      title: 'No Author workspace yet',
      body: 'You do not hold an Author membership in any conference. Browse open conferences and submit a paper to join one automatically, or propose a new conference.',
    },
    Reviewer: {
      title: 'No Reviewer workspace yet',
      body: 'You do not hold an active Reviewer membership in any conference. Accept a Chair invitation to activate the Reviewer role for that conference.',
    },
    Chair: {
      title: 'No Chair workspace yet',
      body: 'You do not hold the Chair role in any conference. Create a conference proposal — the Chair role is granted for that conference only after Administrator approval.',
    },
  };

  return (
    <div className="max-w-2xl mx-auto py-10 px-4">
      <div className="bg-white rounded-xl border border-[#E3E7EC] shadow-sm p-8 text-center space-y-4">
        <div className="w-14 h-14 rounded-full bg-[#d1dcff] text-[#0045b7] flex items-center justify-center mx-auto">
          <span className="material-symbols-outlined text-[28px]">workspaces</span>
        </div>
        <h1 className="text-xl font-bold text-[#17233D]">{copy[role].title}</h1>
        <p className="text-sm text-[#525e7b] leading-relaxed">{copy[role].body}</p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
          {role === 'Author' && (
            <button
              type="button"
              onClick={() => navigate('/author/conferences')}
              className="px-4 py-2 rounded-lg bg-[#2f5fd0] hover:bg-[#244DB0] text-white text-xs font-semibold cursor-pointer"
            >
              Browse open conferences
            </button>
          )}
          {role === 'Reviewer' && (
            <button
              type="button"
              onClick={() => navigate('/reviewer/invitations')}
              className="px-4 py-2 rounded-lg bg-[#2f5fd0] hover:bg-[#244DB0] text-white text-xs font-semibold cursor-pointer"
            >
              Review invitations
            </button>
          )}
          {role === 'Chair' && (
            <button
              type="button"
              onClick={goToRequests}
              className="px-4 py-2 rounded-lg bg-[#2f5fd0] hover:bg-[#244DB0] text-white text-xs font-semibold cursor-pointer"
            >
              View my conference requests
            </button>
          )}
          <button
            type="button"
            onClick={goToCreateRequest}
            className="px-4 py-2 rounded-lg border border-[#E3E7EC] text-[#17233D] hover:bg-[#f2f4f6] text-xs font-semibold cursor-pointer"
          >
            Propose a new conference
          </button>
          {availableRoles.some((r) => r !== role) && (
            <button
              type="button"
              onClick={() => {
                const next = availableRoles.find((r) => r !== role);
                if (next) switchRoleAndGo(next);
              }}
              className="px-4 py-2 rounded-lg border border-[#E3E7EC] text-[#0045b7] hover:bg-[#f0f4fc] text-xs font-semibold cursor-pointer"
            >
              Switch workspace
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
