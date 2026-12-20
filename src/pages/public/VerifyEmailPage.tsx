import React, { useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { useApp } from '../../store/AppContext';

export const VerifyEmailPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const emailParam = searchParams.get('email') || '';
  const { verifyEmailToken, addToast } = useApp();
  const navigate = useNavigate();

  const [email, setEmail] = useState(emailParam || 'author@university.edu');
  const [isVerified, setIsVerified] = useState(false);

  const handleVerify = () => {
    if (!email) return;
    verifyEmailToken(email);
    setIsVerified(true);
  };

  const handleResend = () => {
    addToast(
      'Verification Link Re-dispatched',
      `Check the Mock Email Outbox for activation link sent to ${email}.`,
      'info'
    );
  };

  return (
    <div className="w-full max-w-[440px] mx-auto">
      <div className="hero">
        <div className="logo">AICMS</div>
        <p className="text-[13px] text-[#434653]">Submit, track and present your papers.</p>
      </div>

      <div className="card box">
        <h2>{isVerified ? 'Email verified' : 'Check your email'}</h2>
        <div className="ok-ic">{isVerified ? '✓' : '@'}</div>

        {isVerified ? (
          <div className="space-y-3 text-center">
            <p className="text-[13px] text-[#434653]">
              Your email <b className="text-[#17233D]">{email}</b> has been verified and activated.
            </p>
            <button type="button" className="btn w" onClick={() => navigate('/login')}>
              Proceed to Log in
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-[13px] text-[#434653]">
              We sent a verification link to <b className="text-[#17233D]">{email}</b>. Click the button below or the link in your Mock Email Outbox to activate your account.
            </p>
            <label>Account email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@university.edu"
            />
            <button type="button" className="btn w mt-2" onClick={handleVerify}>
              Verify &amp; Activate Account
            </button>
            <div className="row mt-2">
              <button type="button" className="btn o flex-1" onClick={handleResend}>
                Resend email
              </button>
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
