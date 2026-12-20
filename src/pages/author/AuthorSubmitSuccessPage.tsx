import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

export const AuthorSubmitSuccessPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const paperId = searchParams.get('id') || 'P-1071';
  const navigate = useNavigate();

  return (
    <div className="card text-center max-w-[460px] mx-auto my-8 space-y-3">
      <div className="ok-ic">✓</div>
      <h1>Submission confirmed</h1>
      <p className="mut">Your paper ID is</p>
      <div className="pid">{paperId}</div>
      <p className="text-[13px] text-[#434653]">A confirmation email has been sent to your Mock Email Outbox.</p>
      <div className="row justify-center pt-2">
        <button type="button" className="btn" onClick={() => navigate('/author/dashboard')}>
          View my papers
        </button>
        <button type="button" className="btn o" onClick={() => navigate('/author/submit')}>
          Submit another paper
        </button>
      </div>
    </div>
  );
};
