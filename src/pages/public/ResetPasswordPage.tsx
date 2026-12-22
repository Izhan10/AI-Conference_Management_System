import React, { useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { AlertCircle } from 'lucide-react';

export const ResetPasswordPage: React.FC = () => {
  const { resetPassword } = useApp();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') || '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!token) {
      setError('This password reset link is invalid or incomplete. Request a new one.');
      return;
    }
    if (password.length < 8) {
      setError('Password must contain at least 8 characters.');
      return;
    }
    if (password.length > 128) {
      setError('Password must contain at most 128 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await resetPassword(token, password);
      if (!res.success) {
        setError(res.error || 'Unable to reset password.');
        return;
      }
      setSuccess(true);
    } finally {
      setIsLoading(false);
    }
  };

  if (success) {
    return (
      <div className="w-full max-w-[440px] mx-auto">
        <div className="hero">
          <div className="logo">AICMS</div>
          <p className="text-[13px] text-[#434653]">Submit, track and present your papers.</p>
        </div>
        <div className="card box text-center space-y-3">
          <div className="ok-ic">OK</div>
          <h2>Password reset complete</h2>
          <p className="text-[13px] text-[#434653]">
            Your old password has been invalidated and all existing sessions were signed out. Sign
            in with your new password.
          </p>
          <button type="button" className="btn w" onClick={() => navigate('/login')}>
            Back to login
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-[440px] mx-auto">
      <div className="hero">
        <div className="logo">AICMS</div>
        <p className="text-[13px] text-[#434653]">Submit, track and present your papers.</p>
      </div>

      <div className="card box">
        <h2>Set a new password</h2>

        {!token ? (
          <div className="space-y-3">
            <div className="p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                This password reset link is invalid or incomplete. Open the link from your reset
                e-mail or request a new one.
              </span>
            </div>
            <div className="row mt-2">
              <Link to="/forgot-password" className="btn flex-1">
                Request new link
              </Link>
              <Link to="/login" className="btn o flex-1">
                Back to login
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            {error && (
              <div className="mt-2 p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <label>New password</label>
            <input
              type="password"
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
            />

            <label>Confirm password</label>
            <input
              type="password"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter password"
            />

            <p className="mut mt-2">
              Your old password and any other signed-in sessions stop working once you save.
            </p>

            <button type="submit" disabled={isLoading} className="btn w mt-2">
              {isLoading ? 'Saving...' : 'Save password'}
            </button>

            <p className="mut text-center mt-4">
              <Link to="/login" className="link">
                Back to login
              </Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
};
