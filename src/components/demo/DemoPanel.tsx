import React, { useEffect, useState } from 'react';
import { useApp, PROTOTYPE_STORAGE_KEY } from '../../store/AppContext';
import { useNavigate } from 'react-router-dom';
import { EmailOutboxModal } from './EmailOutboxModal';
import { getApiErrorMessage, getDevUsers, switchDevUser, type DevUserSummary } from '../../services/api';
import { getRoleHomeRoute } from '../../utils/routes';
import type { UserRole } from '../../types';
import {
  Sparkles,
  ChevronUp,
  ChevronDown,
  Mail,
  Calendar,
  Clock,
  RotateCcw,
  Compass,
  FastForward,
  Users,
} from 'lucide-react';

const devUserRoleLabel = (user: DevUserSummary): string => {
  const parts: string[] = [];
  if (user.systemRoles.includes('ADMIN')) parts.push('Admin');
  for (const membership of user.conferenceRoles) {
    const roles = membership.roles.map((role) => role.charAt(0) + role.slice(1).toLowerCase());
    parts.push(`${membership.conference}: ${roles.join(', ')} (${membership.status.toLowerCase()})`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'No roles yet';
};

const devUserRole = (user: DevUserSummary): UserRole => {
  if (user.systemRoles.includes('ADMIN')) return 'Admin';
  const active = user.conferenceRoles.filter((membership) => membership.status === 'ACTIVE');
  if (active.some((membership) => membership.roles.includes('CHAIR'))) return 'Chair';
  if (active.some((membership) => membership.roles.includes('REVIEWER'))) return 'Reviewer';
  return 'Author';
};

const devUserHomeRoute = (user: DevUserSummary): string => getRoleHomeRoute(devUserRole(user));

export const DemoPanel: React.FC = () => {
  const {
    papers,
    emails,
    simulatedCurrentDate,
    setSimulatedDate,
    resetDemoData,
    simulateTimeout,
    addToast,
  } = useApp();
  const navigate = useNavigate();

  const [isOpen, setIsOpen] = useState(false);
  const [outboxOpen, setOutboxOpen] = useState(false);
  const [devUsers, setDevUsers] = useState<DevUserSummary[] | null>(null);
  const [switchingUserId, setSwitchingUserId] = useState<string | null>(null);

  // The switcher endpoint only exists in local development; a 404 hides it.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    getDevUsers()
      .then((users) => {
        if (!cancelled) setDevUsers(users);
      })
      .catch(() => {
        if (!cancelled) setDevUsers(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const handleSwitchUser = async (user: DevUserSummary) => {
    setSwitchingUserId(user.id);
    try {
      await switchDevUser(user.id);
      // Drop cached per-user browser state, then reload as the new user.
      // A hash-only navigation would not reload the app, so force one.
      localStorage.removeItem(PROTOTYPE_STORAGE_KEY);
      sessionStorage.setItem(
        'aicms_dev_switch_role',
        JSON.stringify({ userId: user.id, role: devUserRole(user) })
      );
      window.location.hash = `#${devUserHomeRoute(user)}`;
      window.location.reload();
    } catch (error) {
      addToast('Switch User Failed', getApiErrorMessage(error, 'Could not switch users.'), 'error');
      setSwitchingUserId(null);
    }
  };

  const latestSubmittedPaperId = papers[0]?.id || 'P-1057';

  const screenRoutes = [
    {
      role: 'Author (E2 Submission)',
      screens: [
        { label: 'Dashboard', path: '/author/dashboard' },
        { label: 'Submission Step 1', path: '/author/submit?demo=step1' },
        { label: 'All-Errors Card', path: '/author/submit?demo=errors' },
        { label: 'Confirm Step (Step 3)', path: '/author/submit?demo=confirm' },
        { label: 'Success Page', path: `/author/submit/success?id=${latestSubmittedPaperId}` },
        { label: 'Unreadable PDF Scenario', path: '/author/submit?demo=unreadable' },
        { label: 'Revision Paper (P-1042)', path: '/author/papers/P-1042/revise' },
        { label: 'Accepted Paper (P-1057)', path: '/author/papers/P-1057/camera-ready' },
      ],
    },
    {
      role: 'Reviewer',
      screens: [
        { label: 'Dashboard (V2 / V1)', path: '/reviewer/dashboard' },
        { label: 'Invitations', path: '/reviewer/invitations' },
        { label: 'Assigned Papers', path: '/reviewer/assigned' },
        { label: 'Paper Bidding', path: '/reviewer/bidding' },
        { label: 'AI Paper Summary (P-1014)', path: '/reviewer/papers/P-1014/summary' },
        { label: 'Review Form (Dynamic)', path: '/reviewer/papers/P-1014/review' },
        { label: 'Expertise & COI Profile', path: '/reviewer/profile' },
      ],
    },
    {
      role: 'Conference Chair',
      screens: [
        { label: 'Chair Overview', path: '/chair/dashboard' },
        { label: 'Conferences Management', path: '/chair/conferences' },
        { label: 'Conference Proposals (Requester)', path: '/requests' },
        { label: 'Propose Conference (Wizard)', path: '/requests/new' },
        { label: 'Submissions Table', path: '/chair/papers' },
        { label: 'Paper Assignment & Match', path: '/chair/assignment' },
        { label: 'Review Settings & Builder', path: '/chair/review-settings' },
        { label: 'Decisions & Disagreement', path: '/chair/decisions' },
        { label: 'AI Sessions & Schedule', path: '/chair/sessions' },
        { label: 'Program Committee & Invite', path: '/chair/committee' },
        { label: 'CFP Management', path: '/chair/cfp' },
        { label: 'Reports & Export CSV', path: '/chair/reports' },
      ],
    },
    {
      role: 'System Administrator',
      screens: [
        { label: 'Conference Approvals', path: '/admin/conferences' },
        { label: 'Activity Monitor', path: '/admin/activity' },
        { label: 'Audit Logs (Read-only)', path: '/admin/audit' },
        { label: 'Admin Account', path: '/admin/account' },
      ],
    },
    {
      role: 'Public / Auth',
      screens: [
        { label: 'Login', path: '/login' },
        { label: 'Register (Author)', path: '/register' },
        { label: 'Verify Email', path: '/verify-email' },
        { label: 'Forgot Password', path: '/forgot-password' },
        { label: '2FA Verification', path: '/two-factor' },
        { label: 'Reviewer Invitation (Token)', path: '/invite/tok-cambridge-adams-774' },
        { label: 'Invitation Accepted Tracker', path: '/invite/tok-cambridge-adams-774/accepted' },
      ],
    },
  ];

  return (
    <>
      {/* Floating Widget Toggle */}
      <div className="fixed bottom-4 left-4 z-50">
        {!isOpen ? (
          <button
            onClick={() => setIsOpen(true)}
            className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-slate-900 text-white text-xs font-semibold shadow-xl hover:bg-slate-800 transition-all border border-slate-700 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span>Demo Panel</span>
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
          </button>
        ) : (
          <div className="w-[360px] sm:w-[420px] bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-in slide-in-from-bottom-3 duration-200">
            {/* Header */}
            <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span className="font-bold text-xs tracking-wide">AICMS Prototype Controller</span>
              </div>
              <button
                onClick={() => setIsOpen(false)}
                className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                aria-label="Collapse panel"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="p-4 max-h-[70vh] overflow-y-auto space-y-4 text-xs">
              {/* Quick Action Bar */}
              <div className="grid grid-cols-1 gap-2">
                <button
                  onClick={() => setOutboxOpen(true)}
                  className="flex items-center justify-center gap-1.5 p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 font-bold hover:bg-amber-100 transition-colors cursor-pointer text-center relative"
                >
                  <Mail className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Email Outbox</span>
                  <span className="ml-1 px-1.5 py-0.2 bg-amber-200 text-amber-900 rounded-full text-[10px] font-bold">
                    {emails.length}
                  </span>
                </button>
              </div>

              {/* 2. Development user switcher (only when the server exposes it) */}
              {devUsers && devUsers.length > 0 && (
                <div className="border-t border-slate-100 pt-3">
                  <span className="font-bold text-slate-700 flex items-center gap-1.5 mb-2">
                    <Users className="w-3.5 h-3.5 text-slate-500" />
                    <span>Switch user</span>
                  </span>
                  <div className="space-y-1 max-h-[240px] overflow-y-auto pr-1">
                    {devUsers.map((user) => (
                      <button
                        key={user.id}
                        type="button"
                        onClick={() => void handleSwitchUser(user)}
                        disabled={switchingUserId !== null}
                        className="w-full text-left p-2 rounded-lg bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/60 disabled:opacity-60 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-slate-800 truncate">
                            {user.name}
                          </span>
                          {user.isTestAccount && (
                            <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[9px] font-bold uppercase tracking-wide">
                              test
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">{user.email}</div>
                        <div className="text-[10px] text-indigo-700 truncate">
                          {devUserRoleLabel(user)}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. Fast-Forward Timeline & Date Simulator */}
              <div className="border-t border-slate-100 pt-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-slate-700 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-500" />
                    <span>Simulated Current Date</span>
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">{simulatedCurrentDate}</span>
                </div>
                <div className="flex items-center gap-2 mb-2">
                  <input
                    type="date"
                    value={simulatedCurrentDate}
                    onChange={(e) => setSimulatedDate(e.target.value)}
                    className="flex-1 px-2.5 py-1 text-xs rounded-lg border border-slate-300 bg-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => {
                      setSimulatedDate('2026-11-26');
                      addToast('Timeline Advanced', 'Current date moved past bidding deadline (Nov 25). Bidding is now read-only.', 'info');
                    }}
                    className="p-1.5 text-[11px] rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium flex items-center justify-center gap-1"
                  >
                    <FastForward className="w-3 h-3 text-slate-500" />
                    <span>Close Bidding</span>
                  </button>
                  <button
                    onClick={() => {
                      setSimulatedDate('2026-12-08');
                      addToast('Timeline Advanced', 'Current date moved past review deadline (Dec 05). Reviews show OVERDUE flags.', 'warning');
                    }}
                    className="p-1.5 text-[11px] rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium flex items-center justify-center gap-1"
                  >
                    <Clock className="w-3 h-3 text-slate-500" />
                    <span>Mark Overdue</span>
                  </button>
                </div>
              </div>

              {/* 3. Screen Navigator */}
              <div className="border-t border-slate-100 pt-3">
                <span className="font-bold text-slate-700 flex items-center gap-1.5 mb-2">
                  <Compass className="w-3.5 h-3.5 text-slate-500" />
                  <span>Jump to Screen</span>
                </span>
                <div className="space-y-2">
                  {screenRoutes.map((group) => (
                    <div key={group.role} className="bg-slate-50 rounded-lg p-2 border border-slate-200/70">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                        {group.role}
                      </p>
                      <div className="grid grid-cols-2 gap-1">
                        {group.screens.map((s) => (
                          <button
                            key={s.path}
                            onClick={() => {
                              navigate(s.path);
                              setIsOpen(false);
                            }}
                            className="text-left text-[11px] px-2 py-1 rounded bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 border border-slate-200 truncate transition-colors"
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 4. Controls: Reset Data & Timeout */}
              <div className="border-t border-slate-100 pt-3 flex items-center gap-2">
                <button
                  onClick={simulateTimeout}
                  className="flex-1 p-2 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-semibold text-center transition-colors"
                >
                  Simulate Timeout
                </button>
                <button
                  onClick={resetDemoData}
                  className="flex-1 p-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Demo Data</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <EmailOutboxModal isOpen={outboxOpen} onClose={() => setOutboxOpen(false)} />
    </>
  );
};
