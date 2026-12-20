import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useApp } from '../../store/AppContext';

export const ForgotPasswordPage: React.FC = () => {
  const { addToast } = useApp();
  const navigate = useNavigate();

  const [method, setMethod] = useState<'email' | 'app'>('email');
  const [email, setEmail] = useState('author@university.edu');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    addToast(
      'Recovery Request Dispatched',
      `Password reset instructions prepared for ${email} via ${
        method === 'email' ? 'Email link' : 'Authenticator app'
      }.`,
      'success'
    );
    navigate(`/reset-password?email=${encodeURIComponent(email)}`);
  };

  return (
    <div className="w-full max-w-[440px] mx-auto">
      <div className="hero">
        <div className="logo">AICMS</div>
        <p className="text-[13px] text-[#434653]">Submit, track and present your papers.</p>
      </div>

      <div className="card box">
        <h2>Reset your password</h2>
        <p className="mut">Verify your identity to set a new password.</p>

        <form onSubmit={handleSubmit}>
          <div className="row mt-3">
            <button
              type="button"
              onClick={() => setMethod('email')}
              className={`role flex-1 text-left ${method === 'email' ? 'on' : ''}`}
            >
              <div>
                <b>Email link</b>
                <div className="mut">We send you a reset link</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setMethod('app')}
              className={`role flex-1 text-left ${method === 'app' ? 'on' : ''}`}
            >
              <div>
                <b>Authenticator app</b>
                <div className="mut">Use your 6-digit code</div>
              </div>
            </button>
          </div>

          <label>Email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />

          <div className="row mt-4">
            <Link to="/login" className="btn o flex-1">
              Back to login
            </Link>
            <button type="submit" className="btn flex-1">
              Continue
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
