import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import {
  authListSessions,
  authRevokeOtherSessions,
  authRevokeSession,
  getApiErrorMessage,
  type AuthSessionInfo,
} from '../../services/api';
import { AlertCircle, CheckCircle2, Copy, Laptop, ShieldCheck } from 'lucide-react';

const formatSessionTime = (value: string | null): string => {
  if (!value) return 'Never';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
};

export const AuthorAccountPage: React.FC = () => {
  const {
    currentUser,
    updateUserProfile,
    changePassword,
    startTwoFactorSetup,
    enableTwoFactor,
    disableTwoFactor,
    logout,
  } = useApp();
  const navigate = useNavigate();

  const [name, setName] = useState(currentUser?.name || '');
  const [affiliation, setAffiliation] = useState(currentUser?.affiliation || '');
  const [country, setCountry] = useState(currentUser?.country || '');
  const [interests, setInterests] = useState(currentUser?.interests.join(', ') || '');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [isChangingPwd, setIsChangingPwd] = useState(false);

  // Two-factor enrollment / disablement state
  const [twoFactorStage, setTwoFactorStage] = useState<'idle' | 'setup' | 'recovery' | 'disable'>('idle');
  const [twoFactorSecret, setTwoFactorSecret] = useState('');
  const [otpauthUri, setOtpauthUri] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [setupError, setSetupError] = useState<string | null>(null);
  const [setupLoading, setSetupLoading] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disableError, setDisableError] = useState<string | null>(null);
  const [disableLoading, setDisableLoading] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Active sessions
  const [sessions, setSessions] = useState<AuthSessionInfo[]>([]);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [sessionsLoading, setSessionsLoading] = useState(false);

  const userId = currentUser?.id;

  const refreshSessions = async () => {
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const result = await authListSessions();
      setSessions(result.sessions);
    } catch (error) {
      setSessionsError(getApiErrorMessage(error, 'Could not load your active sessions.'));
    } finally {
      setSessionsLoading(false);
    }
  };

  useEffect(() => {
    if (!userId) return;
    void refreshSessions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  if (!currentUser) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSaved(false);
    setIsSavingProfile(true);
    try {
      const res = await updateUserProfile({
        name: name.trim(),
        affiliation: affiliation.trim(),
        country: country.trim(),
        interests: interests
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      if (!res.success) {
        setProfileError(res.error || 'Unable to save your profile.');
        return;
      }
      setProfileSaved(true);
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    if (newPwd.length < 8) {
      setPwdError('New password must contain at least 8 characters.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError('New passwords do not match.');
      return;
    }
    setIsChangingPwd(true);
    try {
      const res = await changePassword(currentPwd, newPwd);
      if (!res.success) {
        setPwdError(res.error || 'Unable to change password.');
        return;
      }
      setCurrentPwd('');
      setNewPwd('');
      setConfirmPwd('');
    } finally {
      setIsChangingPwd(false);
    }
  };

  const handleStartTwoFactor = async () => {
    setSetupError(null);
    setSetupLoading(true);
    try {
      const res = await startTwoFactorSetup();
      if (!res.success || !res.secret || !res.otpauthUri) {
        setSetupError(res.error || 'Could not start two-factor setup.');
        return;
      }
      setTwoFactorSecret(res.secret);
      setOtpauthUri(res.otpauthUri);
      setSetupCode('');
      setRecoveryCodes([]);
      setTwoFactorStage('setup');
    } finally {
      setSetupLoading(false);
    }
  };

  const handleEnableTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    setSetupError(null);
    if (!/^\d{6}$/.test(setupCode)) {
      setSetupError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    setSetupLoading(true);
    try {
      const res = await enableTwoFactor(setupCode);
      if (!res.success || !res.recoveryCodes) {
        setSetupError(res.error || 'Could not enable two-factor authentication.');
        return;
      }
      setRecoveryCodes(res.recoveryCodes);
      setTwoFactorStage('recovery');
      setTwoFactorSecret('');
      setOtpauthUri('');
      setSetupCode('');
    } finally {
      setSetupLoading(false);
    }
  };

  const handleDisableTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    setDisableError(null);
    setDisableLoading(true);
    try {
      const res = await disableTwoFactor(disablePassword, disableCode.trim());
      if (!res.success) {
        setDisableError(res.error || 'Could not disable two-factor authentication.');
        return;
      }
      setDisablePassword('');
      setDisableCode('');
      setTwoFactorStage('idle');
    } finally {
      setDisableLoading(false);
    }
  };

  const handleCopySecret = async () => {
    if (!twoFactorSecret) return;
    try {
      await navigator.clipboard.writeText(twoFactorSecret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      // Clipboard access may be unavailable; the secret is still visible to copy manually.
    }
  };

  const handleRevokeSession = async (session: AuthSessionInfo) => {
    setSessionsError(null);
    try {
      const result = await authRevokeSession(session.id);
      if (result.revokedCurrent) {
        await logout();
        navigate('/login');
        return;
      }
      await refreshSessions();
    } catch (error) {
      setSessionsError(getApiErrorMessage(error, 'Could not revoke that session.'));
    }
  };

  const handleRevokeOtherSessions = async () => {
    setSessionsError(null);
    try {
      await authRevokeOtherSessions();
      await refreshSessions();
    } catch (error) {
      setSessionsError(getApiErrorMessage(error, 'Could not revoke other sessions.'));
    }
  };

  return (
    <div className="theme-author space-y-4 max-w-[780px]">
      <h1>Account and security</h1>

      {/* Profile Information Card */}
      <form onSubmit={handleSaveProfile} className="card space-y-3" style={{ marginTop: '14px' }}>
        <h2>Profile details</h2>

        {profileError && (
          <div className="p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{profileError}</span>
          </div>
        )}
        {profileSaved && (
          <div className="p-2.5 rounded-lg bg-[#e6f4ea] border border-[#15803d]/20 text-[#14532d] text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Your researcher profile has been saved.</span>
          </div>
        )}

        <label>Full name</label>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} required />

        <label>Email</label>
        <input type="email" value={currentUser.email} disabled readOnly />

        <div className="row">
          <div>
            <label>Affiliation</label>
            <input
              type="text"
              value={affiliation}
              onChange={(e) => setAffiliation(e.target.value)}
              required
            />
          </div>
          <div>
            <label>Country</label>
            <input type="text" value={country} onChange={(e) => setCountry(e.target.value)} />
          </div>
        </div>

        <label>Research interests (comma-separated)</label>
        <input type="text" value={interests} onChange={(e) => setInterests(e.target.value)} />

        <div className="pt-2">
          <button type="submit" disabled={isSavingProfile} className="btn s">
            {isSavingProfile ? 'Saving...' : 'Save profile'}
          </button>
        </div>
      </form>

      {/* Two-Factor Authentication Card */}
      <div className="card" style={{ marginTop: '14px' }}>
        <div className="row items-center justify-between">
          <div style={{ flex: 5 }}>
            <h2>Two-factor authentication</h2>
            <div className="mut">
              {currentUser.twoFactorEnabled
                ? 'Enabled. A verification code is required at every login.'
                : 'Ask for a verification code from an authenticator app at every login.'}
            </div>
          </div>
          <div className="flex items-center gap-2" style={{ flex: 'none' }}>
            <span
              className={`text-[11px] font-bold uppercase tracking-wider px-2 py-1 rounded-full ${
                currentUser.twoFactorEnabled
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-slate-100 text-slate-600 border border-slate-200'
              }`}
            >
              {currentUser.twoFactorEnabled ? 'Enabled' : 'Disabled'}
            </span>
            {twoFactorStage === 'idle' && (
              <button
                type="button"
                className={`tg ${currentUser.twoFactorEnabled ? 'on' : ''}`}
                aria-label={currentUser.twoFactorEnabled ? 'Disable two-factor' : 'Enable two-factor'}
                disabled={setupLoading}
                onClick={() => {
                  if (currentUser.twoFactorEnabled) {
                    setDisableError(null);
                    setDisablePassword('');
                    setDisableCode('');
                    setTwoFactorStage('disable');
                  } else {
                    void handleStartTwoFactor();
                  }
                }}
              />
            )}
          </div>
        </div>

        {twoFactorStage === 'setup' && (
          <form onSubmit={handleEnableTwoFactor} className="mt-4 pt-4 border-t border-[#E3E7EC] space-y-3">
            <div className="text-[13px] text-[#17233D] font-semibold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0045b7]" />
              <span>Set up your authenticator app</span>
            </div>
            <p className="mut m-0">
              Add this account to your authenticator app using the setup key below, then enter the
              current 6-digit code to confirm enrollment.
            </p>
            <div className="p-3 rounded-lg bg-[#f8f9fb] border border-[#E3E7EC] space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-[#737685] font-semibold">
                Setup key
              </div>
              <div className="flex items-center gap-2">
                <code className="text-[13px] font-mono tracking-wider text-[#17233D] break-all">
                  {twoFactorSecret}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopySecret()}
                  className="btn o s shrink-0 inline-flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              {otpauthUri && (
                <a
                  href={otpauthUri}
                  className="link text-xs inline-block break-all"
                  rel="noreferrer"
                >
                  Open in authenticator app
                </a>
              )}
            </div>

            {setupError && (
              <div className="p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{setupError}</span>
              </div>
            )}

            <div>
              <label>Verification code</label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={setupCode}
                onChange={(e) => setSetupCode(e.target.value.replace(/\D/g, ''))}
                placeholder="6-digit code"
              />
            </div>

            <div className="row">
              <button
                type="button"
                className="btn o flex-1"
                disabled={setupLoading}
                onClick={() => {
                  setTwoFactorStage('idle');
                  setTwoFactorSecret('');
                  setOtpauthUri('');
                  setSetupCode('');
                  setSetupError(null);
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn flex-1"
                disabled={setupLoading || setupCode.length !== 6}
              >
                {setupLoading ? 'Verifying...' : 'Verify and enable 2FA'}
              </button>
            </div>
          </form>
        )}

        {twoFactorStage === 'recovery' && (
          <div className="mt-4 pt-4 border-t border-[#E3E7EC] space-y-3">
            <div className="text-[13px] text-[#17233D] font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Two-factor authentication is enabled</span>
            </div>
            <p className="mut m-0">
              Save these single-use recovery codes somewhere safe. They will not be shown again and
              each code works only once if you lose access to your authenticator app.
            </p>
            <div className="grid grid-cols-2 gap-2 p-3 rounded-lg bg-[#f8f9fb] border border-[#E3E7EC]">
              {recoveryCodes.map((recoveryCode) => (
                <code
                  key={recoveryCode}
                  className="text-[13px] font-mono tracking-wider text-[#17233D]"
                >
                  {recoveryCode}
                </code>
              ))}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                className="btn s"
                onClick={() => {
                  setRecoveryCodes([]);
                  setTwoFactorStage('idle');
                }}
              >
                I have saved these codes
              </button>
            </div>
          </div>
        )}

        {twoFactorStage === 'disable' && (
          <form onSubmit={handleDisableTwoFactor} className="mt-4 pt-4 border-t border-[#E3E7EC] space-y-3">
            <div className="text-[13px] text-[#17233D] font-semibold">Disable two-factor authentication</div>
            <p className="mut m-0">
              Confirm your password and enter a current authenticator code or one of your recovery
              codes. Disabling 2FA signs out your other sessions.
            </p>

            {disableError && (
              <div className="p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{disableError}</span>
              </div>
            )}

            <label>Account password</label>
            <input
              type="password"
              autoComplete="current-password"
              value={disablePassword}
              onChange={(e) => setDisablePassword(e.target.value)}
              required
            />

            <label>Authenticator or recovery code</label>
            <input
              type="text"
              autoComplete="one-time-code"
              value={disableCode}
              onChange={(e) => setDisableCode(e.target.value.toUpperCase())}
              placeholder="123456 or XXXX-XXXX-XXXX-XXXX"
              required
            />

            <div className="row">
              <button
                type="button"
                className="btn o flex-1"
                disabled={disableLoading}
                onClick={() => {
                  setTwoFactorStage('idle');
                  setDisablePassword('');
                  setDisableCode('');
                  setDisableError(null);
                }}
              >
                Cancel
              </button>
              <button type="submit" className="btn flex-1" disabled={disableLoading}>
                {disableLoading ? 'Verifying...' : 'Disable 2FA'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Password Card */}
      <form onSubmit={handleChangePassword} className="card space-y-3">
        <h2>Password</h2>
        <p className="mut">Update your passphrase or manage authentication credentials.</p>

        {pwdError && <div className="err">{pwdError}</div>}

        <label>Current password</label>
        <input
          type="password"
          autoComplete="current-password"
          value={currentPwd}
          onChange={(e) => setCurrentPwd(e.target.value)}
          placeholder="Enter current password"
          required
        />

        <div className="row">
          <div>
            <label>New password</label>
            <input
              type="password"
              autoComplete="new-password"
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
              placeholder="Min 8 characters"
              required
            />
          </div>
          <div>
            <label>Confirm password</label>
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPwd}
              onChange={(e) => setConfirmPwd(e.target.value)}
              placeholder="Re-enter password"
              required
            />
          </div>
        </div>

        <p className="mut m-0">
          Changing your password signs out every other active session.
        </p>

        <div className="pt-1">
          <button type="submit" disabled={isChangingPwd} className="btn o">
            {isChangingPwd ? 'Updating...' : 'Change password'}
          </button>
        </div>
      </form>

      {/* Active Sessions Card */}
      <div className="card space-y-3">
        <div className="row items-center justify-between">
          <div>
            <h2>Active sessions</h2>
            <p className="mut m-0">Signed-in browsers and devices for your account.</p>
          </div>
          <button
            type="button"
            className="btn o s"
            disabled={sessionsLoading || sessions.filter((s) => !s.current).length === 0}
            onClick={() => void handleRevokeOtherSessions()}
          >
            Sign out other sessions
          </button>
        </div>

        {sessionsError && (
          <div className="p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{sessionsError}</span>
          </div>
        )}

        {sessionsLoading && sessions.length === 0 ? (
          <p className="mut m-0 text-xs">Loading sessions...</p>
        ) : sessions.length === 0 ? (
          <p className="mut m-0 text-xs">No active sessions were found.</p>
        ) : (
          <div className="space-y-2">
            {sessions.map((session) => (
              <div
                key={session.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg bg-[#f8f9fb] border border-[#E3E7EC]"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <Laptop className="w-4 h-4 text-[#0045b7] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#17233D] flex items-center gap-2 flex-wrap">
                      <span className="truncate">{session.userAgent || 'Unknown device'}</span>
                      {session.current && (
                        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[#d1dcff] text-[#0045b7] font-bold">
                          This device
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#737685] mt-0.5">
                      Last active {formatSessionTime(session.lastUsedAt || session.createdAt)} ·
                      Expires {formatSessionTime(session.expiresAt)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn o s shrink-0"
                  onClick={() => void handleRevokeSession(session)}
                >
                  {session.current ? 'Sign out' : 'Revoke'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
