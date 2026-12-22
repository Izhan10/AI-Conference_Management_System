import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { KeyRound, Bell, LogOut, CheckCircle2, AlertCircle } from 'lucide-react';

export const AdminAccountPage: React.FC = () => {
  const { currentUser, changePassword, logout } = useApp();
  const navigate = useNavigate();

  const [emailAlerts, setEmailAlerts] = useState(true);
  const [chairAlerts, setChairAlerts] = useState(true);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState(false);

  if (!currentUser) return null;

  const strength =
    (newPassword.length >= 8 ? 1 : 0) +
    (/[A-Z]/.test(newPassword) ? 1 : 0) +
    (/[0-9]/.test(newPassword) ? 1 : 0) +
    (/[^A-Za-z0-9]/.test(newPassword) ? 1 : 0);

  const initials = currentUser.name
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(false);

    if (newPassword.length < 8) {
      setErrorMessage('New password must contain at least 8 characters.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('New password and confirmation do not match.');
      return;
    }

    const res = await changePassword(currentPassword, newPassword);
    if (!res.success) {
      setErrorMessage(res.error || 'Unable to update password.');
      return;
    }

    setSuccessMessage(true);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">Account</h1>
        <p className="text-sm text-slate-500 mt-1">
          Administrator identity, desk alert preferences, and enterprise password management.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left Column: Admin Profile & Preferences */}
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-[0_1px_4px_rgba(0,0,0,0.03)] p-6 text-center">
            <div className="w-20 h-20 rounded-full bg-slate-900 text-white font-extrabold text-2xl flex items-center justify-center mx-auto shadow-md ring-4 ring-blue-50">
              {initials || 'AD'}
            </div>
            <h3 className="text-lg font-bold text-slate-900 mt-4">{currentUser.name}</h3>
            <p className="text-xs font-semibold text-blue-600 bg-blue-50 border border-blue-200/60 rounded-full px-3 py-0.5 inline-block mt-1">
              System Administrator
            </p>
            <p className="text-xs text-slate-500 mt-2">{currentUser.email}</p>

            <div className="mt-6 pt-6 border-t border-slate-100 text-left space-y-3 text-xs">
              <div>
                <span className="text-slate-400 font-medium">Clearance Level</span>
                <p className="font-semibold text-slate-800">Level 4 Governance Desk</p>
              </div>
              <div>
                <span className="text-slate-400 font-medium">Institution</span>
                <p className="font-semibold text-slate-800">{currentUser.affiliation}</p>
              </div>
              <div>
                <span className="text-slate-400 font-medium">Session Status</span>
                <p className="font-semibold text-emerald-700">Authenticated (Verified)</p>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  void logout().then(() => navigate('/login'));
                }}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out of System Desk</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-[0_1px_4px_rgba(0,0,0,0.03)] p-5 space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2">
              <Bell className="w-4 h-4 text-blue-600" />
              <span>Administrative Alerts</span>
            </h4>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-xs font-medium text-slate-700">Email for new conferences</span>
              <input
                type="checkbox"
                checked={emailAlerts}
                onChange={(e) => setEmailAlerts(e.target.checked)}
                className="w-4 h-4 text-blue-600 rounded border-slate-300"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-xs font-medium text-slate-700">Chair registration alerts</span>
              <input
                type="checkbox"
                checked={chairAlerts}
                onChange={(e) => setChairAlerts(e.target.checked)}
                className="w-4 h-4 text-blue-600 rounded border-slate-300"
              />
            </label>
          </div>
        </div>

        {/* Right Column: Change Password Form */}
        <div className="lg:col-span-2">
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-[0_1px_4px_rgba(0,0,0,0.03)] p-6">
            <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 border border-blue-100">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Change Administrator Password
                </h3>
                <p className="text-xs text-slate-500">
                  Updates your credentials across AICMS Governance Desk and logs the rotation event.
                </p>
              </div>
            </div>

            <form onSubmit={handlePasswordSubmit} className="mt-6 space-y-4">
              {errorMessage && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {successMessage && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Password changed successfully. Changes logged in audit trail.</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                  New Password
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter at least 8 characters..."
                  required
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-800"
                />
                {newPassword.length > 0 && (
                  <div className="mt-2 space-y-1">
                    <div className="flex gap-1 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`transition-all duration-300 ${
                          strength <= 2
                            ? 'w-1/3 bg-rose-500'
                            : strength <= 3
                            ? 'w-2/3 bg-amber-500'
                            : 'w-full bg-emerald-500'
                        }`}
                      />
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Strength:{' '}
                      <span className="font-semibold text-slate-700">
                        {strength <= 2 ? 'Weak' : strength <= 3 ? 'Moderate' : 'Strong'}
                      </span>
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-type new password..."
                  required
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-800"
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold shadow-xs cursor-pointer"
                >
                  Update Password
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
