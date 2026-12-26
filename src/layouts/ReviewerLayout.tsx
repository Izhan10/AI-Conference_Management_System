import React, { useState, useEffect, useRef } from 'react';
import { Outlet, Navigate, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../store/AppContext';
import { useWorkspace } from '../hooks/useWorkspace';
import { ToastContainer } from '../components/ui/Toast';
import { DemoPanel } from '../components/demo/DemoPanel';
import { getRoleHomeRoute } from '../utils/routes';
import { WorkspaceGate } from '../components/layout/WorkspaceGate';
import { RoleSwitcher, ConferenceSwitcher } from '../components/layout/WorkspaceSwitcher';
import { CreateConferenceButton } from '../components/layout/CreateConferenceButton';

export const ReviewerLayout: React.FC = () => {
  const {
    currentUser,
    activeConference,
    activeConferenceId,
    unreadNotificationCount,
    invitations,
    simulatedCurrentDate,
    logout,
  } = useApp();
  const { activeRole, hasWorkspaceConference } = useWorkspace();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const profileRef = useRef<HTMLDivElement>(null);

  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProfileMenuOpen(false);
        setMobileDrawerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (activeRole !== 'Reviewer') {
    return <Navigate to={getRoleHomeRoute(activeRole)} replace />;
  }

  const pendingInvitesCount = invitations.filter(
    (inv) =>
      inv.email.toLowerCase() === currentUser.email.toLowerCase() &&
      inv.status === 'Pending' &&
      inv.conferenceId === activeConferenceId
  ).length;

  const navItems = [
    { name: 'Dashboard', path: '/reviewer/dashboard', icon: 'dashboard' },
    {
      name: 'Invitations',
      path: '/reviewer/invitations',
      icon: 'mail',
      badge: pendingInvitesCount,
    },
    { name: 'Bidding', path: '/reviewer/bidding', icon: 'how_to_vote' },
    {
      name: 'Assigned Papers',
      path: '/reviewer/assigned',
      icon: 'article',
      altMatch: ['/reviewer/papers', '/reviewer/paper', '/reviewer/review', '/reviewer/receipt'],
    },
    {
      name: 'Notifications',
      path: '/reviewer/notifications',
      icon: 'notifications',
      hasDot: unreadNotificationCount > 0,
    },
    { name: 'Profile', path: '/reviewer/profile', icon: 'account_circle', altMatch: ['/reviewer/account'] },
  ];

  const isCurrentActive = (item: (typeof navItems)[number]) => {
    if (location.pathname === item.path) return true;
    if (item.altMatch) {
      return item.altMatch.some((m) => location.pathname.startsWith(m));
    }
    return false;
  };

  // Days until review deadline
  const reviewDeadline = activeConference.cfp?.deadlines?.review || '2026-12-05';
  const daysLeft = Math.ceil(
    (new Date(reviewDeadline).getTime() - new Date(simulatedCurrentDate).getTime()) / (1000 * 60 * 60 * 24)
  );

  const initials = currentUser.name
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const sidebarContent = (
    <div className="flex flex-col justify-between h-full">
      {/* Header & Brand */}
      <div className="flex flex-col">
        <div
          className={`h-16 flex items-center border-b border-[#E3E7EC] transition-all ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-5'
          }`}
        >
          <NavLink to="/reviewer/dashboard" className="flex items-center gap-2">
            <span className="text-[20px] font-bold font-serif text-[#0045b7] tracking-tight">
              {sidebarCollapsed ? 'A' : 'AICMS'}
            </span>
            {!sidebarCollapsed && (
              <span className="text-[11px] font-semibold text-[#525e7b] px-1.5 py-0.5 rounded bg-[#e6e8ea]">
                v2.4
              </span>
            )}
          </NavLink>
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            className="hidden md:flex p-1.5 rounded-lg text-[#737685] hover:text-[#191c1e] hover:bg-[#eceef0] transition-colors cursor-pointer"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <span className="material-symbols-outlined text-[18px]">
              {sidebarCollapsed ? 'chevron_right' : 'chevron_left'}
            </span>
          </button>
        </div>

        {/* Section title */}
        {!sidebarCollapsed && (
          <div className="px-5 pt-4 pb-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#737685]">
              Peer Review
            </p>
          </div>
        )}

        {/* Navigation list */}
        <nav className="flex flex-col gap-1 px-3 mt-2">
          {navItems.map((item) => {
            const active = isCurrentActive(item);
            return (
              <NavLink
                key={item.name}
                to={item.path}
                title={sidebarCollapsed ? item.name : undefined}
                className={`flex items-center transition-all ${
                  sidebarCollapsed
                    ? 'justify-center py-2.5 px-0 rounded-lg relative'
                    : 'justify-between px-3 py-2 rounded-lg relative'
                } ${
                  active
                    ? "bg-[#d1dcff] text-[#0045b7] font-semibold before:content-[''] before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:bg-[#2f5fd0] before:rounded-r"
                    : 'text-[#434653] hover:bg-[#e6e8ea] hover:text-[#191c1e]'
                }`}
              >
                <div className={`flex items-center ${sidebarCollapsed ? '' : 'gap-2.5'}`}>
                  <span
                    className={`material-symbols-outlined text-[20px] ${
                      active ? 'text-[#0045b7]' : 'text-[#737685]'
                    }`}
                  >
                    {item.icon}
                  </span>
                  {!sidebarCollapsed && (
                    <span className="text-[13px] font-medium leading-none">{item.name}</span>
                  )}
                </div>

                {!sidebarCollapsed && item.badge !== undefined && item.badge > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#0045b7] text-white text-[10px] font-bold flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
                {!sidebarCollapsed && item.hasDot && (
                  <span className="w-2 h-2 rounded-full bg-[#0045b7] animate-pulse" />
                )}
                {sidebarCollapsed && (item.hasDot || (item.badge && item.badge > 0)) && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#0045b7]" />
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>

      {/* Footer Actions & Info Box */}
      <div className="mt-auto">
        <div className={sidebarCollapsed ? 'px-2 pt-3' : 'px-3 pt-3'}>
          <CreateConferenceButton
            className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold text-[#0045b7] bg-[#d1dcff]/60 hover:bg-[#d1dcff] transition-colors cursor-pointer ${
              sidebarCollapsed ? 'md:block md:w-auto md:mx-auto md:px-2 md:text-center' : ''
            }`}
          >
            {sidebarCollapsed ? (
              <>
                <span className="md:hidden">+ Propose New Conference</span>
                <span className="hidden md:inline-flex items-center justify-center">
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    add
                  </span>
                  <span className="sr-only">+ Propose New Conference</span>
                </span>
              </>
            ) : (
              '+ Propose New Conference'
            )}
          </CreateConferenceButton>
        </div>
        {!sidebarCollapsed ? (
          <div className="p-3 m-3 rounded-lg bg-[#f2f4f6] border border-[#E3E7EC]">
            <div className="flex items-center gap-1.5 mb-1">
              <span className="material-symbols-outlined text-[#0045b7] text-[18px]">verified</span>
              <span className="text-[11px] font-semibold text-[#191c1e]">
                {hasWorkspaceConference
                  ? `${activeConference.acronym} ${activeConference.year} Cycle`
                  : 'No active Reviewer cycle'}
              </span>
            </div>
            <p className="text-[12px] text-[#484f59] leading-tight">
              {!hasWorkspaceConference
                ? 'Accept an invitation to join a conference committee.'
                : daysLeft >= 0
                ? `Review phase closes in ${daysLeft} day${daysLeft === 1 ? '' : 's'}.`
                : `Review deadline passed (${Math.abs(daysLeft)}d ago).`}
            </p>
          </div>
        ) : (
          <div
            className="p-2 mb-3 flex justify-center text-[#0045b7]"
            title={
              hasWorkspaceConference
                ? `${activeConference.acronym} ${activeConference.year} Cycle`
                : 'No active Reviewer cycle'
            }
          >
            <span className="material-symbols-outlined text-[20px]">verified</span>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="theme-reviewer min-h-screen bg-[#f8f9fb] text-[#191c1e]">
      {/* Mobile Backdrop */}
      {mobileDrawerOpen && (
        <div
          onClick={() => setMobileDrawerOpen(false)}
          className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40 md:hidden transition-opacity"
          aria-hidden="true"
        />
      )}

      {/* Mobile Drawer */}
      <aside
        className={`fixed top-0 left-0 h-full w-[260px] bg-white border-r border-[#E3E7EC] z-50 md:hidden transform transition-transform duration-200 ease-in-out ${
          mobileDrawerOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex justify-end p-2 border-b border-[#E3E7EC]">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            className="p-1 rounded text-[#737685] hover:text-[#191c1e]"
            aria-label="Close menu"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>
        {sidebarContent}
      </aside>

      {/* Desktop Persistent Sidebar */}
      <aside
        className={`hidden md:flex fixed left-0 top-0 h-full bg-white border-r border-[#E3E7EC] z-30 flex-col justify-between shadow-[0_1px_8px_rgba(0,0,0,0.04)] transition-all duration-200 ${
          sidebarCollapsed ? 'w-[64px]' : 'w-[260px]'
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Reviewer TopBar */}
      <header
        className={`fixed top-0 right-0 h-16 bg-white/95 backdrop-blur-md border-b border-[#E3E7EC] z-40 flex items-center justify-between px-4 sm:px-8 transition-all duration-200 ${
          sidebarCollapsed ? 'left-0 md:left-[64px]' : 'left-0 md:left-[260px]'
        }`}
      >
        {/* Left side: Mobile hamburger & Breadcrumbs + Conference Switcher */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="md:hidden p-2 rounded-lg text-[#737685] hover:text-[#191c1e] hover:bg-[#eceef0]"
            aria-label="Open navigation menu"
          >
            <span className="material-symbols-outlined text-[22px]">menu</span>
          </button>
          <div className="flex items-center gap-2 text-[14px] min-w-0">
            <span className="font-semibold text-[#191c1e] tracking-tight truncate">
              Conference Management Portal
            </span>
            <span className="text-[#737685] hidden sm:inline">/</span>
            <span className="text-[#484f59] hidden sm:inline text-[13px] whitespace-nowrap">
              Reviewer Console
            </span>
          </div>

          <ConferenceSwitcher variant="reviewer" />
        </div>

        {/* Right side: Role selector + Divider + User profile */}
        <div className="flex items-center gap-4">
          <RoleSwitcher variant="reviewer" />

          <div className="w-px h-6 bg-[#E3E7EC] hidden sm:block" />

          <div className="relative" ref={profileRef}>
            <div
              onClick={() => setProfileMenuOpen((o) => !o)}
              className="flex items-center gap-2.5 cursor-pointer group"
              role="button"
              tabIndex={0}
              aria-expanded={profileMenuOpen}
              aria-label="User account menu"
            >
              <div className="text-right hidden sm:block">
                <p className="text-[13px] font-semibold text-[#191c1e] leading-tight group-hover:text-[#0045b7] transition-colors">
                  {currentUser.name}
                </p>
                <p className="text-[11px] text-[#737685] leading-tight">Program Committee Reviewer</p>
              </div>
              <div className="w-9 h-9 rounded-full bg-[#17233D] flex items-center justify-center text-white text-[12px] font-semibold tracking-wider shadow-sm ring-2 ring-white group-hover:ring-[#0045b7] transition-all">
                {initials}
              </div>
            </div>

            {profileMenuOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-white rounded-lg border border-[#E3E7EC] shadow-[0_4px_16px_-2px_rgba(23,35,61,0.12)] py-1.5 z-[60]">
                <div className="px-3 py-2 border-b border-[#E3E7EC]">
                  <p className="text-[13px] font-semibold text-[#191c1e]">{currentUser.name}</p>
                  <p className="text-[11px] text-[#737685] truncate">{currentUser.affiliation}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    navigate('/reviewer/profile');
                  }}
                  className="w-full text-left px-3 py-2 text-[13px] text-[#191c1e] hover:bg-[#f0f4fc] hover:text-[#0045b7] flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">account_circle</span>
                  <span>View Profile &amp; Tracks</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    navigate('/reviewer/invitations');
                  }}
                  className="w-full text-left px-3 py-2 text-[13px] text-[#191c1e] hover:bg-[#f0f4fc] hover:text-[#0045b7] flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">mail</span>
                  <span>Review Invitations</span>
                </button>
                <div className="border-t border-[#E3E7EC] my-1" />
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    void logout().then(() => navigate('/login'));
                  }}
                  className="w-full text-left px-3 py-2 text-[13px] text-[#ba1a1a] hover:bg-[#ffdad6]/40 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">logout</span>
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main
        className={`pt-16 min-h-screen transition-all duration-200 ${
          sidebarCollapsed ? 'md:pl-[64px]' : 'md:pl-[260px]'
        }`}
      >
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-6 sm:py-8">
          <WorkspaceGate role="Reviewer">
            <Outlet />
          </WorkspaceGate>
        </div>
      </main>

      <ToastContainer />
      <DemoPanel />
    </div>
  );
};
