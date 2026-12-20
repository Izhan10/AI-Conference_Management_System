import React from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { ToastContainer } from '../components/ui/Toast';
import { DemoPanel } from '../components/demo/DemoPanel';

export const PublicLayout: React.FC = () => {
  const location = useLocation();
  const isInviteRoute = location.pathname.startsWith('/invite');

  return (
    <div
      className={`min-h-screen flex flex-col justify-between ${
        isInviteRoute ? 'theme-reviewer bg-[#f8f9fb] text-[#191c1e]' : 'theme-author bg-[#f8f9fb] text-[#191c1e]'
      }`}
    >
      {!isInviteRoute && (
        <header className="h-14 border-b border-[#E3E7EC] bg-white px-6 flex items-center justify-between sticky top-0 z-40">
          <Link to="/login" className="flex items-center gap-2.5 no-underline">
            <span
              className="text-[22px] font-bold tracking-tight"
              style={{ color: '#0045b7', fontFamily: '"Domine", Georgia, "Times New Roman", serif' }}
            >
              AICMS
            </span>
            <span className="text-xs text-[#434653] hidden sm:inline">
              AI-Powered Conference Management System
            </span>
          </Link>

          <div className="flex items-center gap-2.5">
            <Link
              to="/login"
              className="text-xs font-semibold text-[#17233D] hover:text-[#0045b7] px-3 py-1.5 rounded-lg border border-transparent hover:border-[#E3E7EC] transition-colors no-underline"
            >
              Sign in
            </Link>
            <Link
              to="/register"
              className="text-xs font-semibold text-white bg-[#2f5fd0] hover:bg-[#244DB0] px-3.5 py-1.5 rounded-lg transition-colors no-underline"
            >
              Create account
            </Link>
          </div>
        </header>
      )}

      <main className={`flex-1 flex ${isInviteRoute ? 'flex-col' : 'items-center justify-center p-4 sm:p-8'}`}>
        <Outlet />
      </main>

      {!isInviteRoute && (
        <footer className="border-t border-[#E3E7EC] bg-white py-3.5 px-6 text-center text-xs text-[#434653]">
          AICMS &middot; Capital University of Science and Technology (CUST) &middot; Academic Peer Review &amp; Conference Management
        </footer>
      )}

      <ToastContainer />
      <DemoPanel />
    </div>
  );
};
