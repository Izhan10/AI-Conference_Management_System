import React, { useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { AlertCircle } from 'lucide-react';

export const RegisterPage: React.FC = () => {
  const { registerUser } = useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Opened from a co-author invitation e-mail: ?email=...&coauthor=...
  const invitedEmail = searchParams.get('email') || '';
  const coAuthorToken = searchParams.get('coauthor');
  const isCoAuthorInvite = Boolean(coAuthorToken);

  const [name, setName] = useState('');
  const [email, setEmail] = useState(invitedEmail);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [affiliation, setAffiliation] = useState('');
  const [country, setCountry] = useState('Pakistan');
  const [interestsText, setInterestsText] = useState('Machine Learning, Distributed Systems');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !email || !affiliation) return;
    setError(null);

    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    const interests = interestsText
      .split(',')
      .map((i) => i.trim())
      .filter(Boolean);

    setIsSubmitting(true);
    try {
      const result = await registerUser(name, email, password, affiliation, country, interests);
      if (!result.success) {
        setError(result.error || 'Unable to create your account.');
        return;
      }
      // Registration never signs the user in: the account stays unverified
      // until the e-mail link is opened.
      setSubmitted(true);
    } finally {
      setIsSubmitting(false);
    }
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
            We sent a verification link to <b className="text-[#17233D]">{email}</b>. Open the link
            in that e-mail to activate your account. The link expires in 24 hours.
          </p>
          <div className="space-y-2 pt-2">
            {coAuthorToken && (
              <button
                type="button"
                className="btn w"
                onClick={() => navigate(`/invite/co-author/${encodeURIComponent(coAuthorToken)}`)}
              >
                Return to co-author invitation after verification
              </button>
            )}
            <button
              type="button"
              className="btn o w"
              onClick={() => navigate('/verify-email')}
            >
              Verification help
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
          {error && (
            <div className="mt-3 p-2.5 rounded-lg bg-[#ffdad6] border border-[#ba1a1a]/30 text-[#93000a] text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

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
            readOnly={isCoAuthorInvite}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ayesha.khan@university.edu"
          />

          <div className="row">
            <div>
              <label>Password</label>
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
              />
            </div>
            <div>
              <label>Confirm password</label>
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
              />
            </div>
          </div>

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
            You will start with the Author role. We e-mail a one-time link to verify your address
            before you can sign in.
          </p>

          <button type="submit" disabled={isSubmitting} className="btn w mt-2">
            {isSubmitting ? 'Creating account...' : 'Create account'}
          </button>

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
