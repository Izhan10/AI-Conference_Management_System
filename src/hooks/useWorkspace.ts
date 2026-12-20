import { useNavigate } from 'react-router-dom';
import { useApp } from '../store/AppContext';
import { UserRole } from '../types';
import { getRoleHomeRoute } from '../utils/routes';

/**
 * Shared workspace view-model for every non-Admin role layout, switcher and
 * guard. It derives everything from per-conference memberships so role menus,
 * conference lists and dashboard data cannot cross conference or role bounds.
 */
export const useWorkspace = () => {
  const app = useApp();
  const navigate = useNavigate();

  const currentUser = app.currentUser;
  const activeRole: UserRole = currentUser?.activeRole || 'Author';
  const isAdmin = Boolean(currentUser?.roles.includes('Admin')) || activeRole === 'Admin';
  const availableRoles = app.availableRoles;
  const roleConferences = app.roleConferences;
  const activeConference = app.activeConference;
  const activeConferenceId = app.activeConferenceId;
  const hasWorkspaceConference =
    !isAdmin &&
    roleConferences.length > 0 &&
    Boolean(activeConference.id) &&
    roleConferences.some((c) => c.id === activeConferenceId);

  const myRequests = currentUser
    ? app.conferences.filter((c) => c.requesterId === currentUser.id)
    : [];
  const pendingRequests = myRequests.filter((c) => c.status === 'Pending Approval');
  const pendingRequestsCount = pendingRequests.length;

  const switchRoleAndGo = (role: UserRole) => {
    if (!availableRoles.includes(role)) return;
    app.switchRole(role);
    navigate(getRoleHomeRoute(role));
  };

  const switchConference = (conferenceId: string) => app.setActiveConferenceId(conferenceId);

  const goToRequests = () => navigate('/requests');

  const goToCreateRequest = () => navigate('/requests/new');

  return {
    ...app,
    currentUser,
    activeRole,
    isAdmin,
    availableRoles,
    roleConferences,
    activeConference,
    activeConferenceId,
    hasWorkspaceConference,
    myRequests,
    pendingRequests,
    pendingRequestsCount,
    switchRoleAndGo,
    switchConference,
    goToRequests,
    goToCreateRequest,
  };
};
