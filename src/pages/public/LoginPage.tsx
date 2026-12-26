import React, { useEffect, useState } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { getRoleHomeRoute } from '../../utils/routes';
import { getApiInfo, getOAuthStartUrl, type OAuthProvider } from '../../services/api';
import { ShieldCheck, AlertCircle } from 'lucide-react';

const postLoginRoute = (
  returnTo: string | null,
  role: Parameters<typeof getRoleHomeRoute>[0]
): string =>
  returnTo?.startsWith('/') && !returnTo.startsWith('//')
    ? returnTo
    : getRoleHomeRoute(role);

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  OAUTH_NOT_CONFIGURED:
    'That sign-in provider is not configured on this server. Use your e-mail and password instead.',
  OAUTH_STATE_INVALID:
    'Your sign-in session expired or could not be verified. Please start the sign-in again.',
  OAUTH_DENIED: 'Sign-in with the provider was cancelled.',
  OAUTH_PROVIDER_UNKNOWN: 'That sign-in provider is not supported.',
  OAUTH_FAILED: 'Sign-in with the provider could not be completed. Please try again.',
};

export const LoginPage: React.FC = () => {
  const { login, resendVerificationEmail, addToast, authReady, currentUser } = useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const oauthStatus = searchParams.get('oauth');
  const oauthError = searchParams.get('oauth_error');
  const returnTo = searchParams.get('returnTo');

  const [email, setEmail] = useState(() => searchParams.get('email') ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [providers, setProviders] = useState<OAuthProvider[]>([]);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);

  useEffect(() => {
    if (oauthError) {
      setErrorCode(null);
      setError(OAUTH_ERROR_MESSAGES[oauthError] ?? OAUTH_ERROR_MESSAGES.OAUTH_FAILED);
    }
  }, [oauthError]);

  const handleResendVerification = async () => {
    if (!email.trim()) {
      setError('Enter the e-mail address you registered with, then request a new code.');
      return;
    }
    setIsResending(true);
    setResendMessage(null);
    try {
      const result = await resendVerificationEmail(email);
      if (!result.success) {
        setError(result.error || 'Could not resend the verification code.');
        return;
      }
      setResendMessage(
        'If that account exists and is not yet verified, a new 6-digit verification code has been sent.'
      );
    } finally {
      setIsResending(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    getApiInfo()
      .then((info) => {
        if (cancelled) return;
        const configured = (info.oauthProviders ?? []).filter(
          (provider): provider is OAuthProvider =>
            provider === 'google' || provider === 'microsoft'
        );
        setProviders(configured);
      })
      .catch(() => {
        if (!cancelled) setProviders([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // The server-side OAuth callback redirects here with ?oauth=success once the
  // session cookie is set, so wait for the `/auth/me` bootstrap before routing.
  useEffect(() => {
    if (oauthStatus !== 'success' || !authReady) return;
    if (currentUser) {
      addToast('Signed In', `Welcome, ${currentUser.name}.`, 'success');
      navigate(postLoginRoute(returnTo, currentUser.activeRole), { replace: true });
    } else {
      setError('Sign-in could not be completed. Please try again.');
    }
  }, [oauthStatus, authReady, currentUser, navigate, addToast, returnTo]);

  // Already signed-in visitors do not need the login form.
  useEffect(() => {
    if (authReady && currentUser && oauthStatus !== 'success') {
      navigate(postLoginRoute(returnTo, currentUser.activeRole), { replace: true });
    }
  }, [authReady, currentUser, oauthStatus, navigate, returnTo]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorCode(null);
    setResendMessage(null);
    setIsLoading(true);
    try {
      const result = await login(email, password);
      if (!result.success) {
        setError(result.error || 'Authentication failed.');
        setErrorCode(result.errorCode ?? null);
        return;
      }
      if (result.requires2FA) {
        navigate('/two-factor');
        return;
      }
      navigate(postLoginRoute(returnTo, result.role || 'Author'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSocialSignIn = (provider: OAuthProvider) => {
    setError(null);
    window.location.assign(getOAuthStartUrl(provider));
  };

  return (
    <div className="w-full max-w-[460px] mx-auto space-y-5">
      {/* Author Prototype Hero Header */}
      <div className="hero">
        <div className="logo">AICMS</div>
        <p className="text-[13px] text-[#434653]">Submit, track and present your papers.</p>
      </div>

      {/* Main Author Login Box */}
      <div className="card box">
        <h2>Log in</h2>
        <form onSubmit={handleSubmit}>
          {error && (
            <div className="mt-3 p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {errorCode === 'EMAIL_NOT_VERIFIED' && (
            <div className="mt-2 space-y-1.5">
              {resendMessage ? (
                <p className="text-xs text-[#14532d] m-0">{resendMessage}</p>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleResendVerification()}
                  disabled={isResending}
                  className="link text-xs bg-transparent border-0 p-0 cursor-pointer disabled:opacity-60"
                >
                  {isResending ? 'Sending new code...' : 'Resend verification code'}
                </button>
              )}
              <Link
                to={`/verify-email${email.trim() ? `?email=${encodeURIComponent(email.trim().toLowerCase())}` : ''}`}
                className="link text-xs block"
              >
                Enter verification code
              </Link>
            </div>
          )}

          <label>Email</label>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@university.edu"
          />

          <label>Password</label>
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
          />

          <p className="mt-2.5">
            <Link to="/forgot-password" className="link text-xs">
              Forgot password?
            </Link>
          </p>

          <button type="submit" disabled={isLoading} className="btn w mt-2">
            {isLoading ? 'Signing in...' : 'Log in'}
          </button>

          {providers.length > 0 && (
            <>
              <div className="sep">or</div>

              <div className="row">
                {providers.includes('microsoft') && (
                  <button
                    type="button"
                    onClick={() => handleSocialSignIn('microsoft')}
                    className="btn o s"
                  >
                    Microsoft
                  </button>
                )}
                {providers.includes('google') && (
                  <button
                    type="button"
                    onClick={() => handleSocialSignIn('google')}
                    className="btn o s"
                  >
                    Google
                  </button>
                )}
              </div>
            </>
          )}

          <p className="mut text-center mt-4">
            New here?{' '}
            <Link to="/register" className="link">
              Register
            </Link>
          </p>
        </form>
      </div>

      <div className="card p-4">
        <div className="flex items-start gap-2 text-xs text-[#434653]">
          <ShieldCheck className="w-4 h-4 text-[#0045b7] shrink-0 mt-0.5" />
          <p className="m-0 leading-relaxed">
            Accounts are protected with hashed passwords, e-mail verification codes,
            authenticator-app two-factor authentication, and server-side sessions.
          </p>
        </div>
      </div>
    </div>
  );
};
