import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { AlertCircle, RefreshCw } from 'lucide-react';

export const TwoFactorPage: React.FC = () => {
  const { verify2FA, currentUser, addToast } = useApp();
  const navigate = useNavigate();

  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    setTimeout(() => {
      setIsLoading(false);
      const isValid = verify2FA(code);

      if (!isValid) {
        setError('Invalid two-factor code. (Tip: 000000 is intentionally rejected for testing).');
        return;
      }

      addToast('2FA Verified', 'Identity authenticated successfully.', 'success');
      const role = currentUser?.activeRole || 'Author';
      if (role === 'Admin') navigate('/admin/conferences');
      else if (role === 'Chair') navigate('/chair/dashboard');
      else if (role === 'Reviewer') navigate('/reviewer/dashboard');
      else navigate('/author/dashboard');
    }, 350);
  };

  return (
    <div className="w-full max-w-[440px] mx-auto">
      <div className="hero">
        <div className="logo">AICMS</div>
        <p className="text-[13px] text-[#434653]">Submit, track and present your papers.</p>
      </div>

      <div className="card box">
        <h2>Two-factor verification</h2>
        <p className="mut">Enter the 6-digit code from your authenticator app.</p>

        {error && (
          <div className="mt-3 p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-3 space-y-3">
          <input
            type="text"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            placeholder="482910"
            aria-label="Code"
            autoFocus
            className="text-center font-mono"
            style={{ fontSize: '26px', letterSpacing: '12px', textAlign: 'center' }}
          />
          <p className="mut text-center text-[11px]">
            Tip: Enter any 6 digits to verify; 000000 triggers rejection.
          </p>

          <button type="submit" disabled={isLoading || code.length < 6} className="btn w mt-2">
            {isLoading ? 'Verifying...' : 'Verify and log in'}
          </button>

          <div className="flex items-center justify-between pt-2 text-xs">
            <button
              type="button"
              onClick={() =>
                addToast(
                  'Security Code Dispatched',
                  'A one-time backup code was sent to your Mock Email Outbox.',
                  'info'
                )
              }
              className="link inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Resend / backup code</span>
            </button>
            <Link to="/login" className="link">
              Back to login
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
};
