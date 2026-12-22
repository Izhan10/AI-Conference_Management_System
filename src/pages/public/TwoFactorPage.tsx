import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { getRoleHomeRoute } from '../../utils/routes';
import { AlertCircle } from 'lucide-react';

export const TwoFactorPage: React.FC = () => {
  const { verify2FA } = useApp();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'app' | 'recovery'>('app');
  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'app' && code.length !== 6) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    if (mode === 'recovery' && recoveryCode.trim().length < 6) {
      setError('Enter one of your saved recovery codes.');
      return;
    }

    setIsLoading(true);
    try {
      const result =
        mode === 'app'
          ? await verify2FA({ code })
          : await verify2FA({ recoveryCode: recoveryCode.trim() });
      if (!result.success) {
        setError(result.error || 'Verification failed. Please try again.');
        return;
      }
      navigate(getRoleHomeRoute(result.role || 'Author'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="w-full max-w-[440px] mx-auto">
      <div className="hero">
        <div className="logo">AICMS</div>
        <p className="text-[13px] text-[#434653]">Submit, track and present your papers.</p>
      </div>

      <div className="card box">
        <h2>Two-factor verification</h2>

        <div className="row mt-3">
          <button
            type="button"
            onClick={() => {
              setMode('app');
              setError(null);
            }}
            className={`role flex-1 text-left ${mode === 'app' ? 'on' : ''}`}
          >
            <div>
              <b>Authenticator app</b>
              <div className="mut">6-digit rotating code</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('recovery');
              setError(null);
            }}
            className={`role flex-1 text-left ${mode === 'recovery' ? 'on' : ''}`}
          >
            <div>
              <b>Recovery code</b>
              <div className="mut">Single-use backup code</div>
            </div>
          </button>
        </div>

        {error && (
          <div className="mt-3 p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-3 space-y-3">
          {mode === 'app' ? (
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="482910"
              aria-label="Code"
              autoFocus
              className="text-center font-mono"
              style={{ fontSize: '26px', letterSpacing: '12px', textAlign: 'center' }}
            />
          ) : (
            <input
              type="text"
              autoComplete="off"
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
              placeholder="XXXX-XXXX-XXXX-XXXX"
              aria-label="Recovery code"
              autoFocus
              className="text-center font-mono"
              style={{ letterSpacing: '2px', textAlign: 'center' }}
            />
          )}
          <p className="mut text-center text-[11px]">
            {mode === 'app'
              ? 'Open your authenticator app and enter the current code for AICMS.'
              : 'Each recovery code can be used once. Entering one disables that code.'}
          </p>

          <button
            type="submit"
            disabled={isLoading || (mode === 'app' ? code.length !== 6 : recoveryCode.trim().length < 6)}
            className="btn w mt-2"
          >
            {isLoading ? 'Verifying...' : 'Verify and log in'}
          </button>

          <div className="flex items-center justify-end pt-2 text-xs">
            <Link to="/login" className="link">
              Back to login
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
};
