import React, { useState, useRef, useEffect } from 'react';
import { Outlet, Navigate, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../store/AppContext';
import { useWorkspace } from '../hooks/useWorkspace';
import { ToastContainer } from '../components/ui/Toast';
import { DemoPanel } from '../components/demo/DemoPanel';
import { getRoleHomeRoute } from '../utils/routes';
import { WorkspaceGate } from '../components/layout/WorkspaceGate';
import { RoleSwitcher, ConferenceSwitcher } from '../components/layout/WorkspaceSwitcher';

export const ChairLayout: React.FC = () => {
  const {
    currentUser,
    activeConference,
    unreadNotificationCount,
    logout,
  } = useApp();
  const {
    activeRole,
    hasWorkspaceConference,
    pendingRequestsCount,
    myRequests,
    goToRequests,
    goToCreateRequest,
  } = useWorkspace();

  const location = useLocation();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProfileMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (activeRole !== 'Chair') {
    return <Navigate to={getRoleHomeRoute(activeRole)} replace />;
  }

  const navItems: { label: string; path: string; icon: string; badge?: number }[] = [
    { label: 'Dashboard', path: '/chair/dashboard', icon: 'dashboard' },
    { label: 'Call for Papers', path: '/chair/cfp', icon: 'campaign' },
    { label: 'Program Committee', path: '/chair/committee', icon: 'group' },
    { label: 'Papers', path: '/chair/papers', icon: 'description' },
    { label: 'Reviewer Assignment', path: '/chair/assignment', icon: 'assignment_ind' },
    { label: 'Review Settings', path: '/chair/review-settings', icon: 'tune' },
    { label: 'Decisions', path: '/chair/decisions', icon: 'gavel' },
    { label: 'Reports', path: '/chair/reports', icon: 'bar_chart' },
    { label: 'Announcements', path: '/chair/announcements', icon: 'forward_to_inbox' },
    { label: 'Sessions & Programme', path: '/chair/sessions', icon: 'event_note' },
    { label: 'Conferences', path: '/chair/conferences', icon: 'workspaces' },
  ];

  const sidebarBody = (
    <>
      <div
        className="h-14 px-space-lg flex items-center gap-space-sm cursor-pointer shrink-0 border-b border-[#E3E7EC]"
        onClick={() => navigate('/chair/dashboard')}
      >
        <div className="w-7 h-7 rounded-lg bg-[#2f5fd0] flex items-center justify-center">
          <span className="material-symbols-outlined text-white text-[18px]">school</span>
        </div>
        <div className="flex flex-col">
          <span className="font-title-md text-title-md text-[#0045b7] tracking-tight leading-none font-bold">
            AICMS
          </span>
          <span className="font-label-sm text-label-sm text-[#737685] tracking-wider leading-none mt-0.5">
            CORE PLATFORM
          </span>
        </div>
      </div>

      <nav className="flex-1 px-3 py-3 overflow-y-auto flex flex-col gap-0.5">
        {navItems.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            className={({ isActive }) =>
              `relative flex items-center justify-between gap-space-sm px-3 py-2 rounded-lg transition-colors font-label-md text-label-md ${
                isActive
                  ? "bg-[#d1dcff] text-[#0045b7] font-semibold before:content-[''] before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:bg-[#2f5fd0] before:rounded-r"
                  : 'text-[#434653] hover:bg-[#e6e8ea] hover:text-[#17233D]'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <div className="flex items-center gap-space-sm min-w-0">
                  <span
                    className={`material-symbols-outlined text-[18px] shrink-0 ${
                      isActive ? 'text-[#0045b7]' : 'text-[#737685]'
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span className="whitespace-nowrap truncate">{item.label}</span>
                </div>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-[#ba1a1a] text-white shrink-0">
                    {item.badge}
                  </span>
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="p-space-md bg-[#f2f4f6] shrink-0 border-t border-[#E3E7EC] space-y-2">
        <div className="flex items-center justify-between text-[#434653]">
          <span className="font-label-sm text-label-sm tracking-wide text-[#525e7b] uppercase">
            {hasWorkspaceConference
              ? `${activeConference.acronym} System ${activeConference.year}`
              : 'No active Chair conference'}
          </span>
          <span className="font-code-sm text-code-sm text-[#0045b7] bg-[#d1dcff] px-1.5 py-0.5 rounded font-semibold">
            v4.8
          </span>
        </div>
        <div className="space-y-1">
          <button
            type="button"
            onClick={goToCreateRequest}
            className="w-full text-left px-2.5 py-1.5 rounded text-[11px] font-semibold text-[#0045b7] bg-[#d1dcff]/60 hover:bg-[#d1dcff] cursor-pointer"
          >
            + Propose New Conference
          </button>
          {myRequests.length > 0 && (
            <button
              type="button"
              onClick={goToRequests}
              className="w-full text-left px-2.5 py-1.5 rounded text-[11px] font-medium text-[#434653] hover:bg-[#e6e8ea] cursor-pointer"
            >
              My proposals
              {pendingRequestsCount > 0 ? ` (${pendingRequestsCount} pending)` : ''}
            </button>
          )}
        </div>
      </div>
    </>
  );

  return (
    <div className="theme-chair min-h-screen bg-surface text-on-surface font-sans">
      {/* Mobile Overlay */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 bg-black/40 backdrop-blur-xs z-40 md:hidden"
        />
      )}

      {/* Mobile Drawer */}
      <aside
        className={`fixed left-0 top-0 h-full w-60 bg-surface-container-lowest z-50 flex flex-col shadow-xl md:hidden transform transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {sidebarBody}
      </aside>

      {/* Desktop Sidebar (z-30 so Header z-40 & Dropdowns z-[60] never hide behind sidebar!) */}
      <aside className="hidden md:flex fixed left-0 top-0 h-full w-60 bg-white z-30 flex-col shadow-[0_1px_8px_rgba(0,0,0,0.04)] border-r border-[#E3E7EC]">
        {sidebarBody}
      </aside>

      <div className="md:pl-60 min-h-screen flex flex-col">
        {/* Top Fixed Header (z-40) */}
        <header className="fixed top-0 left-0 md:left-60 right-0 h-14 bg-white/95 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)] border-b border-[#E3E7EC] z-40 flex items-center justify-between px-4 sm:px-space-xl">
          <div className="flex items-center gap-space-sm sm:gap-space-md min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-1.5 rounded text-on-surface-variant hover:bg-surface-container-low"
              aria-label="Open menu"
            >
              <span className="material-symbols-outlined text-[20px]">menu</span>
            </button>

            {/* Conference Switcher Dropdown (Fixed Z-Index above Sidebar) */}
            <ConferenceSwitcher variant="chair" />
          </div>

          <div className="flex items-center gap-3 sm:gap-space-lg shrink-0">
            {/* Role Switcher */}
            <RoleSwitcher variant="chair" />

            <button
              type="button"
              aria-label="Notifications"
              onClick={() => navigate('/chair/notifications')}
              className="relative p-1.5 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]">notifications</span>
              {unreadNotificationCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-error" />
              )}
            </button>

            <div className="h-4 w-px bg-[#E3E7EC] hidden sm:block" />

            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen((o) => !o)}
                className="flex items-center gap-space-md cursor-pointer"
              >
                <div className="w-8 h-8 rounded-full bg-[#17233D] flex items-center justify-center">
                  <span className="material-symbols-outlined text-white text-[18px]">person</span>
                </div>
                <div className="hidden sm:flex flex-col text-left">
                  <span className="font-label-md text-label-md text-on-surface leading-tight font-medium">
                    Program Chair
                  </span>
                  <span className="font-body-sm text-body-sm text-on-surface-variant leading-tight">
                    {currentUser.email}
                  </span>
                </div>
                <span className="material-symbols-outlined text-on-surface-variant text-[18px]">
                  expand_more
                </span>
              </button>

              {profileMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white rounded-lg border border-[#E3E7EC] shadow-[0_4px_16px_-2px_rgba(23,35,61,0.12)] py-1.5 z-[60]">
                  <div className="px-3 py-2 border-b border-[#E3E7EC]">
                    <p className="text-xs font-bold text-[#17233D]">{currentUser.name}</p>
                    <p className="text-[11px] text-[#525e7b] truncate">{currentUser.affiliation}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      navigate('/chair/account');
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-on-surface hover:bg-surface-container-low flex items-center gap-2 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">manage_accounts</span>
                    <span>Chair Account &amp; Security</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      navigate('/chair/notifications');
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-on-surface hover:bg-surface-container-low flex items-center gap-2 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">notifications</span>
                    <span>Notifications ({unreadNotificationCount} unread)</span>
                  </button>
                  <div className="my-1 border-t border-surface-container-low" />
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      logout();
                      navigate('/login');
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-error hover:bg-error-container/30 flex items-center gap-2 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">logout</span>
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Chair Main Surface */}
        <main className="relative pt-14 bg-surface flex-1">
          <div className="w-full max-w-[1600px] mx-auto p-4 sm:p-margin">
            <WorkspaceGate role="Chair">
              <Outlet />
            </WorkspaceGate>
          </div>
        </main>
      </div>

      <ToastContainer />
      <DemoPanel />
    </div>
  );
};
