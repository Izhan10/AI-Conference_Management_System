import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

export const ForgotPasswordPage: React.FC = () => {
  const { requestPasswordReset } = useApp();

  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      const result = await requestPasswordReset(email);
      if (!result.success) {
        setError(result.error || 'Could not request a password reset.');
        return;
      }
      setSent(true);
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
        <h2>Reset your password</h2>

        {sent ? (
          <div className="space-y-3">
            <div className="p-2.5 rounded-lg bg-[#e6f4ea] border border-[#15803d]/20 text-[#14532d] text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                If an account exists for <b>{email}</b>, a password reset link has been sent. The
                link is single-use and expires in 30 minutes.
              </span>
            </div>
            <p className="text-[13px] text-[#434653]">
              Check your inbox and follow the link to choose a new password.
            </p>
            <Link to="/login" className="btn o w">
              Back to login
            </Link>
          </div>
        ) : (
          <>
            <p className="mut">
              Enter the e-mail address on your account and we will send you a link to set a new
              password.
            </p>

            <form onSubmit={handleSubmit}>
              {error && (
                <div className="mt-3 p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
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

              <div className="row mt-4">
                <Link to="/login" className="btn o flex-1">
                  Back to login
                </Link>
                <button type="submit" disabled={isLoading} className="btn flex-1">
                  {isLoading ? 'Sending...' : 'Send reset link'}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
