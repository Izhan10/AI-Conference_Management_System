import React, { useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useApp } from '../../store/AppContext';

export const RegisterPage: React.FC = () => {
  const { registerUser } = useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Opened from a co-author invitation e-mail: ?email=...&coauthor=...
  const invitedEmail = searchParams.get('email') || '';
  const isCoAuthorInvite = Boolean(searchParams.get('coauthor'));

  const [name, setName] = useState('');
  const [email, setEmail] = useState(invitedEmail);
  const [affiliation, setAffiliation] = useState('');
  const [country, setCountry] = useState('Pakistan');
  const [interestsText, setInterestsText] = useState('Machine Learning, Distributed Systems');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !email || !affiliation) return;

    const interests = interestsText
      .split(',')
      .map((i) => i.trim())
      .filter(Boolean);

    registerUser(name, email, affiliation, country, interests);
    setSubmitted(true);
  };

  if (submitted) {
    return (
      <div className="w-full max-w-[440px] mx-auto">
        <div className="hero">
          <div className="logo">AICMS</div>
          <p className="text-[13px] text-[#434653]">Submit, track and present your papers.</p>
        </div>
        <div className="card box text-center space-y-3">
          <div className="ok-ic">@</div>
          <h2>Check your email</h2>
          <p className="text-[13px] text-[#434653] leading-relaxed">
            We sent a verification link to <b className="text-[#17233D]">{email}</b> (available in the Mock Email Outbox). Click the link to activate your account.
          </p>
          <div className="space-y-2 pt-2">
            <button
              type="button"
              className="btn w"
              onClick={() => navigate(`/verify-email?email=${encodeURIComponent(email)}`)}
            >
              Go to Verification Page
            </button>
            <button type="button" className="btn o w" onClick={() => navigate('/login')}>
              Back to login
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-[480px] mx-auto">
      <div className="hero">
        <div className="logo">AICMS</div>
        <p className="text-[13px] text-[#434653]">Submit, track and present your papers.</p>
      </div>

      <div className="card box">
        <h2>Create your account</h2>

        {isCoAuthorInvite && (
          <div className="alert g">
            You were added as a co-author on a paper. Register with <b>{invitedEmail || 'the invited e-mail address'}</b> and
            the paper will be linked to your account automatically.
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <label>Full name</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Dr. Ayesha Khan"
          />

          <label>Email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ayesha.khan@university.edu"
          />

          <div className="row">
            <div>
              <label>Affiliation</label>
              <input
                type="text"
                required
                value={affiliation}
                onChange={(e) => setAffiliation(e.target.value)}
                placeholder="CUST Islamabad"
              />
            </div>
            <div>
              <label>Country</label>
              <input
                type="text"
                required
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="Pakistan"
              />
            </div>
          </div>

          <label>Research interests</label>
          <textarea
            rows={2}
            value={interestsText}
            onChange={(e) => setInterestsText(e.target.value)}
          />

          <p className="mut mt-2">
            You will start with the Author role. We email a link to verify your address.
          </p>

          <button type="submit" className="btn w mt-2">
            Create account
          </button>

          <div className="sep">or sign up with</div>
          <div className="row">
            <button type="button" onClick={() => navigate('/login')} className="btn o s">
              Microsoft
            </button>
            <button type="button" onClick={() => navigate('/login')} className="btn o s">
              Google
            </button>
            <button type="button" onClick={() => navigate('/login')} className="btn o s">
              Other
            </button>
          </div>

          <p className="mut text-center mt-4">
            Already have an account?{' '}
            <Link to="/login" className="link">
              Log in
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
};
