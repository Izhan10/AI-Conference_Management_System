import React, { useState } from 'react';
import { useApp } from '../../store/AppContext';
import { useWorkspace } from '../../hooks/useWorkspace';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronDown, Shield, LogOut, Menu, Plus } from 'lucide-react';
import { getRoleHomeRoute } from '../../utils/routes';
import { RoleSwitcher, ConferenceSwitcher } from './WorkspaceSwitcher';

interface TopBarProps {
  onToggleSidebar?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onToggleSidebar }) => {
  const { currentUser, logout, unreadNotificationCount } = useApp();
  const { activeRole, isAdmin, goToCreateRequest } = useWorkspace();
  const navigate = useNavigate();

  const [userMenuOpen, setUserMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 bg-white border-b border-slate-200/90 h-14 flex items-center justify-between px-4 sm:px-6">
      {/* Left: Hamburger + Brand + Conference Selector */}
      <div className="flex items-center gap-3 sm:gap-6">
        {onToggleSidebar && (
          <button
            onClick={onToggleSidebar}
            className="md:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
            aria-label="Toggle navigation"
          >
            <Menu className="w-5 h-5" />
          </button>
        )}

        <Link to={getRoleHomeRoute(activeRole)} className="flex items-center gap-2 group">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-base shadow-xs group-hover:bg-indigo-700 transition-colors">
            AI
          </div>
          <span className="font-bold text-slate-900 tracking-tight text-base hidden sm:inline whitespace-nowrap">
            AICMS
          </span>
        </Link>

        {/* Conference Selector & Quick Create Action */}
        {!isAdmin && (
          <div className="flex items-center gap-2">
            <ConferenceSwitcher variant="topbar" />
            <button
              onClick={goToCreateRequest}
              className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 transition-colors cursor-pointer"
              title="Propose a new academic conference"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Propose Conference</span>
            </button>
          </div>
        )}
      </div>

      {/* Right: Role Switcher + Notifications + User Menu */}
      <div className="flex items-center gap-2 sm:gap-3">
        <RoleSwitcher variant="topbar" />

        <Link
          to={activeRole === 'Admin' ? '/admin/activity' : `/${activeRole.toLowerCase()}/notifications`}
          className="relative p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
          aria-label="View notifications"
        >
          <span className="text-sm">🔔</span>
          {unreadNotificationCount > 0 && (
            <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
              {unreadNotificationCount}
            </span>
          )}
        </Link>

        {currentUser && (
          <div className="relative">
            <button
              onClick={() => setUserMenuOpen(!userMenuOpen)}
              className="flex items-center gap-2 p-1 pl-2 rounded-lg text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <div className="w-7 h-7 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-semibold text-xs border border-indigo-200">
                {currentUser.name.charAt(0)}
              </div>
              <span className="text-xs font-semibold text-slate-800 hidden md:inline truncate max-w-[120px]">
                {currentUser.name}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {userMenuOpen && (
              <>
                <div className="fixed inset-0 z-[60]" onClick={() => setUserMenuOpen(false)} />
                <div className="absolute right-0 mt-1.5 w-56 rounded-xl bg-white shadow-xl border border-slate-200 py-1.5 z-[70] text-xs">
                  <div className="px-3.5 py-2 border-b border-slate-100">
                    <p className="font-semibold text-slate-900 truncate">{currentUser.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">{currentUser.email}</p>
                    <p className="text-[11px] text-indigo-600 font-medium truncate mt-0.5">
                      {currentUser.affiliation}
                    </p>
                  </div>

                  <Link
                    to={`/${activeRole.toLowerCase()}/account`}
                    onClick={() => setUserMenuOpen(false)}
                    className="flex items-center gap-2 px-3.5 py-2 text-slate-700 hover:bg-slate-50"
                  >
                    <Shield className="w-3.5 h-3.5 text-slate-400" />
                    <span>Account & Security</span>
                  </Link>

                  <div className="border-t border-slate-100 my-1" />

                  <button
                    onClick={() => {
                      setUserMenuOpen(false);
                      logout();
                      navigate('/login');
                    }}
                    className="w-full flex items-center gap-2 px-3.5 py-2 text-rose-600 hover:bg-rose-50 text-left font-medium"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </header>
  );
};
