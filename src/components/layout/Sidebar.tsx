import React from 'react';
import { NavLink } from 'react-router-dom';
import { useWorkspace } from '../../hooks/useWorkspace';
import {
  LayoutDashboard,
  FileText,
  Upload,
  Calendar,
  Bell,
  UserCheck,
  CheckSquare,
  Users,
  Settings,
  Sliders,
  BarChart2,
  Activity,
  History,
  ShieldCheck,
  Award,
  Radio,
  FileCheck2,
  FolderKanban,
  PlusCircle,
  Plus,
} from 'lucide-react';

interface SidebarProps {
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
}

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  count?: number;
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpenMobile, onCloseMobile }) => {
  const {
    currentUser,
    assignments,
    papers,
    conferences,
    activeConferenceId,
    activeRole,
    isAdmin,
    hasWorkspaceConference,
    goToCreateRequest,
  } = useWorkspace();

  // Live badges scoped to the active workspace conference (Admin uses the
  // global pending queue by design; Admin holds no conference membership).
  const pendingConferencesCount = conferences.filter((c) => c.status === 'Pending Approval').length;

  const conferencePaperIds = new Set(
    papers.filter((p) => p.conferenceId === activeConferenceId).map((p) => p.id)
  );

  const pendingReviewsCount = hasWorkspaceConference
    ? assignments.filter(
        (a) =>
          a.reviewerId === currentUser?.id &&
          a.status !== 'Completed' &&
          conferencePaperIds.has(a.paperId)
      ).length
    : 0;
  const actionRequiredPapersCount = hasWorkspaceConference
    ? papers.filter(
        (p) =>
          p.conferenceId === activeConferenceId &&
          p.authorId === currentUser?.id &&
          (p.status === 'Revision Required' || p.status === 'Accepted')
      ).length
    : 0;
  const activeConferencePaperCount = hasWorkspaceConference
    ? papers.filter((p) => p.conferenceId === activeConferenceId).length
    : 0;

  const authorNav: NavItem[] = [
    { to: '/author/conferences', label: 'Conferences & CFP', icon: Calendar },
    { to: '/author/dashboard', label: 'My Submissions', icon: LayoutDashboard, badge: actionRequiredPapersCount },
    { to: '/author/submit', label: 'Submit Paper', icon: Upload },
    { to: '/author/programme', label: 'Conference Programme', icon: FolderKanban },
    { to: '/author/notifications', label: 'Notifications', icon: Bell },
    { to: '/author/account', label: 'Account & 2FA', icon: Settings },
  ];

  const reviewerNav: NavItem[] = [
    { to: '/reviewer/dashboard', label: 'Reviewer Dashboard', icon: LayoutDashboard },
    { to: '/reviewer/invitations', label: 'Invitations', icon: Bell },
    { to: '/reviewer/assigned', label: 'Assigned Papers', icon: FileCheck2, badge: pendingReviewsCount },
    { to: '/reviewer/bidding', label: 'Paper Bidding', icon: CheckSquare },
    { to: '/reviewer/profile', label: 'Expertise & COI', icon: UserCheck },
    { to: '/reviewer/notifications', label: 'Notifications', icon: Bell },
  ];

  const chairNav: NavItem[] = [
    { to: '/chair/dashboard', label: 'Conference Overview', icon: LayoutDashboard },
    { to: '/chair/conferences', label: 'Conferences Management', icon: Calendar },
    { to: '/chair/papers', label: 'Submissions', icon: FileText, count: activeConferencePaperCount },
    { to: '/chair/assignment', label: 'Paper Assignments', icon: Award },
    { to: '/chair/review-settings', label: 'Review Form & Model', icon: Sliders },
    { to: '/chair/decisions', label: 'Decisions & Shortlist', icon: CheckSquare },
    { to: '/chair/sessions', label: 'Sessions & Schedule', icon: FolderKanban },
    { to: '/chair/announcements', label: 'Announcements', icon: Radio },
    { to: '/chair/committee', label: 'Program Committee', icon: Users },
    { to: '/chair/cfp', label: 'CFP Settings', icon: Settings },
    { to: '/chair/reports', label: 'Reports & Exports', icon: BarChart2 },
    { to: '/chair/notifications', label: 'Chair Alerts', icon: Bell },
  ];

  const adminNav: NavItem[] = [
    { to: '/admin/conferences', label: 'Conference Approvals', icon: ShieldCheck, badge: pendingConferencesCount },
    { to: '/admin/activity', label: 'Activity Monitor', icon: Activity },
    { to: '/admin/audit', label: 'Audit Logs (Read-only)', icon: History },
    { to: '/admin/account', label: 'Admin Account', icon: Settings },
  ];

  const getNavLinks = () => {
    switch (activeRole) {
      case 'Reviewer':
        return reviewerNav;
      case 'Chair':
        return chairNav;
      case 'Admin':
        return adminNav;
      case 'Author':
      default:
        return authorNav;
    }
  };

  const navLinks = getNavLinks();

  return (
    <>
      {/* Mobile backdrop */}
      {isOpenMobile && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/50 md:hidden backdrop-blur-xs"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed md:sticky top-14 z-30 md:z-10 h-[calc(100vh-3.5rem)] w-64 shrink-0 bg-white border-r border-slate-200/90 flex flex-col transition-transform duration-200 ease-in-out md:translate-x-0 ${
          isOpenMobile ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-3.5 border-b border-slate-100 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-indigo-500" />
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                {activeRole} Workspace
              </span>
            </div>
          </div>

          {!isAdmin && (
            <button
              onClick={() => {
                onCloseMobile?.();
                goToCreateRequest();
              }}
              className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Propose Conference</span>
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {navLinks.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={onCloseMobile}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-indigo-50 text-indigo-700 shadow-2xs font-bold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                  }`
                }
              >
                <div className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0 opacity-80" />
                  <span className="truncate">{item.label}</span>
                </div>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 tabular-nums">
                    {item.badge}
                  </span>
                )}
                {item.count !== undefined && (
                  <span className="text-[11px] text-slate-400 tabular-nums">{item.count}</span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 bg-slate-50/50 text-[11px] text-slate-500">
          <p className="font-semibold text-slate-700">AICMS Platform</p>
          <p className="text-[10px] text-slate-400">Capital University of Science &amp; Tech</p>
        </div>
      </aside>
    </>
  );
};
