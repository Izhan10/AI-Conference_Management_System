import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { AlertCircle } from 'lucide-react';

export const ResetPasswordPage: React.FC = () => {
  const { resetPassword, addToast } = useApp();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [email, setEmail] = useState(searchParams.get('email') || 'author@university.edu');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError('Password must contain at least 8 characters.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    const res = resetPassword(email, password);
    if (!res.success) {
      setError(res.error || 'Unable to reset password.');
      return;
    }

    setSuccess(true);
    addToast('Password Updated', 'Your old credentials have been invalidated. Please sign in.', 'success');
  };

  if (success) {
    return (
      <div className="w-full max-w-[440px] mx-auto">
        <div className="hero">
          <div className="logo">AICMS</div>
          <p className="text-[13px] text-[#434653]">Submit, track and present your papers.</p>
        </div>
        <div className="card box text-center space-y-3">
          <div className="ok-ic">✓</div>
          <h2>Password reset complete</h2>
          <p className="text-[13px] text-[#434653]">
            Your old password has been invalidated. Sign in with your new credentials for{' '}
            <b className="text-[#17233D]">{email}</b>.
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
        <form onSubmit={handleSubmit}>
          {error && (
            <div className="mt-2 p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <label>Account email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />

          <label>New password</label>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 8 characters"
          />

          <label>Confirm password</label>
          <input
            type="password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter password"
          />

          <p className="mut mt-2">Your old password stops working once you save.</p>

          <button type="submit" className="btn w mt-2">
            Save password
          </button>
        </form>
      </div>
    </div>
  );
};
