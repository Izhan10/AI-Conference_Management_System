import React, { useEffect, useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { AlertCircle } from 'lucide-react';

type VerificationState = 'idle' | 'verifying' | 'verified' | 'error';

export const VerifyEmailPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const { verifyEmailToken, resendVerificationEmail } = useApp();
  const navigate = useNavigate();

  const [status, setStatus] = useState<VerificationState>(token ? 'verifying' : 'idle');
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [isResending, setIsResending] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);

  // The verification link in the e-mail points here with a single-use token.
  useEffect(() => {
    if (!token) {
      setStatus('idle');
      return;
    }
    let cancelled = false;
    setStatus('verifying');
    setError(null);
    (async () => {
      const result = await verifyEmailToken(token);
      if (cancelled) return;
      if (result.success) {
        setStatus('verified');
      } else {
        setStatus('error');
        setError(result.error || 'This verification link is invalid or has expired.');
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setIsResending(true);
    setResendError(null);
    setResendMessage(null);
    try {
      const result = await resendVerificationEmail(email);
      if (!result.success) {
        setResendError(result.error || 'Could not resend the verification e-mail.');
        return;
      }
      setResendMessage(
        'If that account exists and is not yet verified, a new verification e-mail has been sent.'
      );
    } finally {
      setIsResending(false);
    }
  };

  const showResendForm = status === 'idle' || status === 'error';

  return (
    <div className="w-full max-w-[440px] mx-auto">
      <div className="hero">
        <div className="logo">AICMS</div>
        <p className="text-[13px] text-[#434653]">Submit, track and present your papers.</p>
      </div>

      <div className="card box">
        {status === 'verifying' && (
          <div className="text-center space-y-2">
            <h2>Verifying your e-mail</h2>
            <div className="ok-ic">@</div>
            <p className="text-[13px] text-[#434653]">
              Please wait while we confirm your verification link...
            </p>
          </div>
        )}

        {status === 'verified' && (
          <>
            <h2>Email verified</h2>
            <div className="ok-ic">OK</div>
            <div className="space-y-3 text-center">
              <p className="text-[13px] text-[#434653]">
                Your e-mail address has been verified and your account is now active.
              </p>
              <button type="button" className="btn w" onClick={() => navigate('/login')}>
                Proceed to Log in
              </button>
            </div>
          </>
        )}

        {showResendForm && (
          <div className="space-y-3">
            <h2>{status === 'error' ? 'Verification link problem' : 'Check your email'}</h2>
            <div className="ok-ic">{status === 'error' ? '!' : '@'}</div>

            {status === 'error' ? (
              <div className="p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            ) : (
              <p className="text-[13px] text-[#434653]">
                Open the verification link from the e-mail we sent you. If you did not receive it or
                the link has expired, request a new one below.
              </p>
            )}

            <form onSubmit={handleResend}>
              {resendMessage && (
                <div className="mb-2 p-2.5 rounded-lg bg-[#e6f4ea] border border-[#15803d]/20 text-[#14532d] text-xs">
                  {resendMessage}
                </div>
              )}
              {resendError && (
                <div className="mb-2 p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{resendError}</span>
                </div>
              )}
              <label>Account email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@university.edu"
              />
              <button type="submit" disabled={isResending} className="btn w mt-2">
                {isResending ? 'Sending...' : 'Resend verification email'}
              </button>
            </form>
            <div className="row mt-2">
              <Link to="/login" className="btn o flex-1">
                Back to login
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
