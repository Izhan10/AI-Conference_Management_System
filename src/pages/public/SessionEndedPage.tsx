import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock } from 'lucide-react';

export const SessionEndedPage: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="w-full max-w-[440px] mx-auto">
      <div className="hero">
        <div className="logo">AICMS</div>
        <p className="text-[13px] text-[#434653]">Submit, track and present your papers.</p>
      </div>

      <div className="card box text-center space-y-3">
        <div className="mx-auto w-12 h-12 rounded-full bg-[#FEF3C7] text-[#B45309] flex items-center justify-center">
          <Clock className="w-6 h-6" />
        </div>
        <h2>Session ended</h2>
        <p className="text-[13px] text-[#434653] leading-relaxed">
          You were automatically logged out after 5 minutes of inactivity to protect double-blind review confidentiality.
        </p>
        <button type="button" className="btn w mt-2" onClick={() => navigate('/login')}>
          Log back in
        </button>
      </div>
    </div>
  );
};
