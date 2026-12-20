import React, { useState } from 'react';
import { useApp } from '../../store/AppContext';

export const AuthorAccountPage: React.FC = () => {
  const { currentUser, updateUserProfile, toggle2FA, changePassword, addToast } = useApp();

  const [name, setName] = useState(currentUser?.name || '');
  const [affiliation, setAffiliation] = useState(currentUser?.affiliation || '');
  const [country, setCountry] = useState(currentUser?.country || '');
  const [interests, setInterests] = useState(currentUser?.interests.join(', ') || '');

  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);

  if (!currentUser) return null;

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    updateUserProfile({
      name: name.trim(),
      affiliation: affiliation.trim(),
      country: country.trim(),
      interests: interests
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    });
    addToast('Account Updated', 'Your researcher profile has been saved.', 'success');
  };

  const handleChangePassword = (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    if (newPwd !== confirmPwd) {
      setPwdError('New passwords do not match.');
      return;
    }
    const res = changePassword(currentPwd, newPwd);
    if (!res.success) {
      setPwdError(res.error || 'Unable to change password.');
      return;
    }
    setCurrentPwd('');
    setNewPwd('');
    setConfirmPwd('');
    addToast('Password Changed', 'Your account passphrase has been updated.', 'success');
  };

  return (
    <div className="theme-author space-y-4 max-w-[780px]">
      <h1>Account and security</h1>

      {/* Profile Information Card */}
      <form onSubmit={handleSaveProfile} className="card space-y-3" style={{ marginTop: '14px' }}>
        <h2>Profile details</h2>
        <label>Full name</label>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} required />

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
          <button type="submit" className="btn s">
            Save profile
          </button>
        </div>
      </form>

      {/* Two-Factor Authentication Card (Author Prototype exact control) */}
      <div className="card" style={{ marginTop: '14px' }}>
        <div className="row items-center justify-between">
          <div style={{ flex: 5 }}>
            <h2>Two-factor authentication</h2>
            <div className="mut">Ask for a verification code at every login.</div>
          </div>
          <button
            type="button"
            className={`tg ${currentUser.twoFactorEnabled ? 'on' : ''}`}
            aria-label="Toggle two-factor"
            style={{ flex: 'none' }}
            onClick={() => {
              const next = !currentUser.twoFactorEnabled;
              toggle2FA(next);
              addToast(
                next ? 'Two-Factor Enabled' : 'Two-Factor Disabled',
                next
                  ? 'Authenticator verification will be prompted on subsequent logins.'
                  : 'Two-factor prompt disabled.',
                'info'
              );
            }}
          />
        </div>
      </div>

      {/* Password Card */}
      <form onSubmit={handleChangePassword} className="card space-y-3">
        <h2>Password</h2>
        <p className="mut">Update your passphrase or manage authentication credentials.</p>

        {pwdError && <div className="err">{pwdError}</div>}

        <label>Current password</label>
        <input
          type="password"
          value={currentPwd}
          onChange={(e) => setCurrentPwd(e.target.value)}
          placeholder="••••••••"
          required
        />

        <div className="row">
          <div>
            <label>New password</label>
            <input
              type="password"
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
              value={confirmPwd}
              onChange={(e) => setConfirmPwd(e.target.value)}
              placeholder="Re-enter password"
              required
            />
          </div>
        </div>

        <div className="pt-1">
          <button type="submit" className="btn o">
            Change password
          </button>
        </div>
      </form>
    </div>
  );
};
