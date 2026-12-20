import React, { useState } from 'react';
import { Outlet, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../store/AppContext';
import { useWorkspace } from '../hooks/useWorkspace';
import { ToastContainer } from '../components/ui/Toast';
import { DemoPanel } from '../components/demo/DemoPanel';
import { getRoleHomeRoute } from '../utils/routes';
import { WorkspaceGate } from '../components/layout/WorkspaceGate';
import { RoleSwitcher, ConferenceSwitcher } from '../components/layout/WorkspaceSwitcher';
import { CreateConferenceButton } from '../components/layout/CreateConferenceButton';

export const AuthorLayout: React.FC = () => {
  const { currentUser, unreadNotificationCount, logout } = useApp();
  const { activeRole, pendingRequestsCount, myRequests, goToRequests } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (activeRole !== 'Author') {
    return <Navigate to={getRoleHomeRoute(activeRole)} replace />;
  }

  const navItems = [
    { label: 'Conferences', path: '/author/conferences' },
    { label: 'My papers', path: '/author/dashboard', altMatch: ['/author/papers', '/author/submit'] },
    { label: 'Call for papers', path: '/author/cfp' },
    { label: 'Conference Programme', path: '/author/programme' },
    { label: 'Notifications', path: '/author/notifications', badge: unreadNotificationCount },
  ];

  const isNavActive = (item: (typeof navItems)[number]) => {
    if (location.pathname === item.path) return true;
    if (item.altMatch) {
      return item.altMatch.some((prefix) => location.pathname.startsWith(prefix));
    }
    return false;
  };

  const initials = currentUser.name
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="theme-author">
      <div className="shell">
        {/* Mobile Sidebar Backdrop */}
        {mobileMenuOpen && (
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-black/30 z-40 md:hidden"
          />
        )}

        {/* Author Original Left Sidebar */}
        <aside
          className={`side z-40 transition-transform duration-200 ${
            mobileMenuOpen ? 'fixed inset-y-0 left-0 translate-x-0 shadow-xl' : 'hidden md:flex'
          }`}
        >
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                navigate('/author/dashboard');
                setMobileMenuOpen(false);
              }}
              className="logo text-left bg-transparent border-0 cursor-pointer"
            >
              AICMS
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="md:hidden text-xs px-2 py-1 rounded border border-[#E3E7EC] text-[#434653]"
            >
              ✕
            </button>
          </div>

          <ConferenceSwitcher variant="select" />

          <div className="nv">
            {navItems.map((item) => {
              const active = isNavActive(item);
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => {
                    navigate(item.path);
                    setMobileMenuOpen(false);
                  }}
                  className={`nav flex items-center justify-between ${active ? 'on' : ''}`}
                >
                  <span>{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold bg-[#2f5fd0] text-white">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-auto pt-4 border-t border-[#E3E7EC] space-y-2">
            <CreateConferenceButton
              className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold text-[#0045b7] bg-[#d1dcff]/60 hover:bg-[#d1dcff] transition-colors cursor-pointer"
            >
              + Propose New Conference
            </CreateConferenceButton>
            {myRequests.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  goToRequests();
                  setMobileMenuOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 rounded-lg text-[11px] font-medium text-[#434653] hover:bg-[#f2f4f6] cursor-pointer"
              >
                My proposals
                {pendingRequestsCount > 0 ? ` (${pendingRequestsCount} pending)` : ''}
              </button>
            )}
          </div>
        </aside>

        {/* Main Column */}
        <div className="main">
          <div className="top relative z-50">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden mr-auto btn o s"
            >
              Menu
            </button>

            {/* Role Switcher Chip */}
            <RoleSwitcher variant="author" accountPath="/author/account" />

            <button
              type="button"
              className="av"
              onClick={() => navigate('/author/account')}
              aria-label="Account"
              title={currentUser.name}
            >
              {initials}
            </button>

            <button
              type="button"
              className="btn o s"
              onClick={() => {
                logout();
                navigate('/login');
              }}
            >
              Log out
            </button>
          </div>

          <div className="page">
            <WorkspaceGate role="Author">
              <Outlet />
            </WorkspaceGate>
          </div>
        </div>
      </div>

      <ToastContainer />
      <DemoPanel />
    </div>
  );
};
