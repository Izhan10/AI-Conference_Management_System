import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Mail } from 'lucide-react';
import { useApp } from '../../store/AppContext';

type VerificationState = 'idle' | 'verifying' | 'verified';

const sanitizeCode = (value: string): string => value.replace(/\D/g, '').slice(0, 6);

export const VerifyEmailPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { verifyEmailCode, resendVerificationEmail } = useApp();

  const emailQuery = (searchParams.get('email') ?? '').trim();
  const returnToParam = searchParams.get('returnTo') ?? '';
  const returnTo =
    returnToParam.startsWith('/') && !returnToParam.startsWith('//') ? returnToParam : '';
  const justRegistered = searchParams.get('sent') === '1';

  const [email, setEmail] = useState(emailQuery);
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<VerificationState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(justRegistered ? 60 : 0);

  const isCoolingDown = cooldown > 0;
  useEffect(() => {
    if (!isCoolingDown) return;
    const timer = window.setInterval(() => {
      setCooldown((remaining) => Math.max(0, remaining - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isCoolingDown]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setError('Enter the e-mail address you registered with.');
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit verification code from your e-mail.');
      return;
    }

    setError(null);
    setResendError(null);
    setResendMessage(null);
    setStatus('verifying');
    const result = await verifyEmailCode(normalizedEmail, code);
    if (result.success) {
      setStatus('verified');
      return;
    }
    setStatus('idle');
    setCode('');
    setError(result.error || 'That verification code is incorrect or has expired.');
  };

  const handleResend = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setResendError('Enter the e-mail address you registered with.');
      return;
    }
    setIsResending(true);
    setResendError(null);
    setResendMessage(null);
    setError(null);
    try {
      const result = await resendVerificationEmail(normalizedEmail);
      if (!result.success) {
        setResendError(result.error || 'Could not resend the verification code.');
        return;
      }
      setCode('');
      setCooldown(result.retryAfterSeconds ?? 60);
      setResendMessage(
        'If that account exists and is not yet verified, a new 6-digit code has been sent. Check your spam or junk folder too.'
      );
    } finally {
      setIsResending(false);
    }
  };

  const proceedToLogin = () => {
    const params = new URLSearchParams({ email: email.trim().toLowerCase() });
    if (returnTo) params.set('returnTo', returnTo);
    navigate(`/login?${params.toString()}`);
  };

  return (
    <div className="w-full max-w-[440px] mx-auto">
      <div className="hero">
        <div className="logo">AICMS</div>
        <p className="text-[13px] text-[#434653]">Submit, track and present your papers.</p>
      </div>

      <div className="card box">
        {status === 'verified' ? (
          <div className="space-y-3 text-center">
            <div className="ok-ic">
              <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
            </div>
            <h2>Email verified</h2>
            <p className="text-[13px] text-[#434653]">
              <b className="text-[#17233D]">{email.trim().toLowerCase()}</b> is verified and your
              account is now active. Sign in to continue.
            </p>
            <button type="button" className="btn w" onClick={proceedToLogin}>
              Proceed to sign in
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <h2>Verify your e-mail</h2>
            <div className="ok-ic">
              <Mail className="w-6 h-6" aria-hidden="true" />
            </div>
            <p className="text-[13px] text-[#434653]">
              Enter the 6-digit code we sent to your e-mail address. The code expires in 10 minutes
              and can be used once.
            </p>

            {error && (
              <div
                role="alert"
                className="p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {resendMessage && (
              <div
                role="status"
                className="p-2.5 rounded-lg bg-[#e6f4ea] border border-[#15803d]/20 text-[#14532d] text-xs"
              >
                {resendMessage}
              </div>
            )}

            {resendError && (
              <div
                role="alert"
                className="p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{resendError}</span>
              </div>
            )}

            <form onSubmit={handleVerify} noValidate>
              <label htmlFor="verify-email">Account email</label>
              <input
                id="verify-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="name@university.edu"
                disabled={status === 'verifying'}
              />

              <label htmlFor="verify-code" className="mt-3">
                Verification code
              </label>
              <input
                id="verify-code"
                type="text"
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                value={code}
                onChange={(e) => {
                  setCode(sanitizeCode(e.target.value));
                  if (error) setError(null);
                }}
                placeholder="000000"
                aria-describedby="verify-code-hint"
                className="text-center font-mono text-lg tracking-[0.4em]"
                disabled={status === 'verifying'}
              />
              <p id="verify-code-hint" className="text-[11px] text-[#6b6e7b] mt-1.5">
                Codes are 6 digits and expire after 10 minutes.
              </p>

              <button
                type="submit"
                disabled={status === 'verifying' || code.length !== 6}
                className="btn w mt-3"
              >
                {status === 'verifying' ? 'Verifying...' : 'Verify e-mail'}
              </button>
            </form>

            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => void handleResend()}
                disabled={isResending || isCoolingDown}
                className="link text-xs bg-transparent border-0 p-0 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isResending
                  ? 'Sending new code...'
                  : isCoolingDown
                    ? `Resend code in ${cooldown}s`
                    : 'Resend code'}
              </button>
            </div>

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
