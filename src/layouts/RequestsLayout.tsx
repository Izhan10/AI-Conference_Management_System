import React from 'react';
import { Outlet, Navigate, Link, useNavigate } from 'react-router-dom';
import { useApp } from '../store/AppContext';
import { useWorkspace } from '../hooks/useWorkspace';
import { ToastContainer } from '../components/ui/Toast';
import { DemoPanel } from '../components/demo/DemoPanel';
import { RoleSwitcher } from '../components/layout/WorkspaceSwitcher';
import { getRoleHomeRoute } from '../utils/routes';

/**
 * Neutral authenticated layout for conference proposals. Any non-Admin user
 * (Author, Reviewer or Chair) can create a proposal and track its status here
 * without needing to hold the Chair role first.
 */
export const RequestsLayout: React.FC = () => {
  const { currentUser, logout } = useApp();
  const { activeRole, isAdmin, goToCreateRequest } = useWorkspace();
  const navigate = useNavigate();

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (isAdmin) {
    return <Navigate to="/admin/conferences" replace />;
  }

  return (
    <div className="theme-chair min-h-screen bg-[#f4f7fa] text-slate-900 font-sans flex flex-col">
      <header className="sticky top-0 z-40 h-14 bg-white/95 backdrop-blur border-b border-[#E3E7EC] flex items-center justify-between px-4 sm:px-8">
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/requests" className="flex items-center gap-2 shrink-0">
            <div className="w-7 h-7 rounded-lg bg-[#2f5fd0] flex items-center justify-center">
              <span className="material-symbols-outlined text-white text-[18px]">school</span>
            </div>
            <span className="text-lg font-bold text-[#0045b7] tracking-tight">AICMS</span>
          </Link>
          <span className="hidden sm:inline text-xs font-semibold uppercase tracking-wider text-[#737685]">
            Conference Proposals
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-4">
          <RoleSwitcher variant="topbar" />
          <button
            type="button"
            onClick={() => navigate(getRoleHomeRoute(activeRole))}
            className="px-3 py-1.5 rounded-lg border border-[#E3E7EC] text-xs font-semibold text-[#17233D] hover:bg-[#f2f4f6] cursor-pointer"
          >
            My {activeRole} workspace
          </button>
          <button
            type="button"
            onClick={goToCreateRequest}
            className="hidden md:inline-flex px-3 py-1.5 rounded-lg bg-[#2f5fd0] hover:bg-[#244DB0] text-white text-xs font-semibold cursor-pointer"
          >
            + Propose Conference
          </button>
          <button
            type="button"
            onClick={() => {
              void logout().then(() => navigate('/login'));
            }}
            className="text-xs font-semibold text-[#525e7b] hover:text-[#ba1a1a] cursor-pointer"
          >
            Log out
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1200px] mx-auto p-4 sm:p-8">
        <Outlet />
      </main>

      <ToastContainer />
      <DemoPanel />
    </div>
  );
};
