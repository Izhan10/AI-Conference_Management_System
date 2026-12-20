import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { getRoleHomeRoute } from '../../utils/routes';
import { Users, ArrowRight, AlertCircle } from 'lucide-react';

export const LoginPage: React.FC = () => {
  const { login, demoLogin, addToast } = useApp();
  const navigate = useNavigate();

  const [email, setEmail] = useState('author@university.edu');
  const [password, setPassword] = useState('password');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const demoChips = [
    { label: 'Author', email: 'author@university.edu', role: 'Author', desc: 'Dr. Elena Rostova' },
    { label: 'Multi-Role', email: 'multi@university.edu', role: 'Author + Reviewer + Chair', desc: 'Prof. Tariq Mahmood' },
    { label: 'Chair', email: 'chair@university.edu', role: 'Chair', desc: 'Dr. Arshad Ali' },
    { label: 'Reviewer', email: 'reviewer@university.edu', role: 'Reviewer', desc: 'Dr. Marcus Vance' },
    { label: 'Admin', email: 'admin@aicms.org', role: 'Admin', desc: 'System Administrator' },
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    setTimeout(() => {
      const result = login(email, password);
      setIsLoading(false);

      if (!result.success) {
        setError(result.error || 'Authentication failed.');
        return;
      }

      if (result.requires2FA) {
        navigate('/two-factor');
        return;
      }

      navigate(getRoleHomeRoute(result.role || 'Author'));
    }, 300);
  };

  const handleDemoClick = (chipEmail: string, role: string) => {
    const preferredRole =
      role === 'Admin'
        ? 'Admin'
        : role.includes('Chair')
        ? 'Chair'
        : role.includes('Reviewer')
        ? 'Reviewer'
        : 'Author';
    demoLogin(chipEmail, preferredRole);
    navigate(getRoleHomeRoute(preferredRole));
  };

  const handleSocialSignIn = (provider: string) => {
    demoLogin('author@university.edu');
    addToast('Single Sign-On', `Authenticated via ${provider} as Dr. Elena Rostova.`, 'success');
    navigate('/author/dashboard');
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

          <label>Email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@university.edu"
          />

          <label>Password</label>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />

          <p className="mt-2.5">
            <Link to="/forgot-password" className="link text-xs">
              Forgot password?
            </Link>
          </p>

          <button type="submit" disabled={isLoading} className="btn w mt-2">
            {isLoading ? 'Signing in...' : 'Log in'}
          </button>

          <div className="sep">or</div>

          <div className="row">
            <button type="button" onClick={() => handleSocialSignIn('Microsoft')} className="btn o s">
              Microsoft
            </button>
            <button type="button" onClick={() => handleSocialSignIn('Google')} className="btn o s">
              Google
            </button>
            <button type="button" onClick={() => handleSocialSignIn('Institutional EduID')} className="btn o s">
              Other
            </button>
          </div>

          <p className="mut text-center mt-4">
            New here?{' '}
            <Link to="/register" className="link">
              Register
            </Link>
          </p>
        </form>
      </div>

      {/* One-Click Demo Personas Bar */}
      <div className="card p-4">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[#17233D] mb-2.5">
          <Users className="w-3.5 h-3.5 text-[#0045b7]" />
          <span>Quick Demo Login (1-Click Persona Switch)</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {demoChips.map((chip) => (
            <button
              key={chip.email}
              type="button"
              onClick={() => handleDemoClick(chip.email, chip.role)}
              className="p-2 rounded-lg bg-[#f8f9fb] border border-[#E3E7EC] hover:border-[#2f5fd0] hover:bg-[#f0f4fc] text-left transition-all group cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#17233D] group-hover:text-[#0045b7]">
                  {chip.label}
                </span>
                <ArrowRight className="w-3 h-3 text-[#737685] group-hover:text-[#0045b7]" />
              </div>
              <p className="text-[10px] text-[#434653] truncate m-0">{chip.desc}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
