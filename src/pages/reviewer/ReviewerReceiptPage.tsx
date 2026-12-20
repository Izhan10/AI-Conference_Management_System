import React from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { downloadPdfReport } from '../../services/mockFiles';

export const ReviewerReceiptPage: React.FC = () => {
  const { reviewId, id } = useParams<{ reviewId?: string; id?: string }>();
  const navigate = useNavigate();
  const { papers, reviews, currentUser, activeConference, addToast } = useApp();

  const lookupKey = reviewId || id || 'P-1014';
  const confPapers = papers.filter((p) => p.conferenceId === activeConference.id);
  const review = reviews.find(
    (r) =>
      (r.id === lookupKey || r.paperId === lookupKey) &&
      r.reviewerId === currentUser?.id &&
      confPapers.some((p) => p.id === r.paperId)
  );
  const paper = confPapers.find((p) => p.id === (review?.paperId || lookupKey));

  if (!paper) return null;

  const receiptHash = review?.receiptHash || `#AICMS-REV-${paper.id.replace('P-', '')}-89B7`;
  const scoreValues = review
    ? Object.values(review.scores).filter((v): v is number => typeof v === 'number')
    : [4, 5, 4, 5];
  const avgScore =
    scoreValues.length > 0
      ? (scoreValues.reduce((a, b) => a + b, 0) / scoreValues.length).toFixed(2)
      : '4.00';

  const handleDownloadReceipt = () => {
    downloadPdfReport(
      `AICMS_Review_Receipt_${paper.id}.pdf`,
      `AICMS Official Review Receipt (${receiptHash})`,
      `${activeConference.acronym} ${activeConference.year} | ${paper.id}`,
      ['Field', 'Recorded Value'],
      [
        ['Conference', `${activeConference.acronym} ${activeConference.year}`],
        ['Paper ID', paper.id],
        ['Manuscript Title', paper.title],
        ['Reviewer', currentUser?.name || 'Program Committee Member'],
        ['Overall Score', `${review?.overallScore || 4} / 5 (Criteria Avg: ${avgScore})`],
        ['Recommendation', review?.recommendation || 'Accept'],
        ['Timestamp', review?.updatedAt || new Date().toISOString()],
        ['Comments to Authors', review?.commentsForAuthors || 'Recorded in conference ledger.'],
      ]
    );
    addToast('Review Receipt Downloaded', `Receipt ${receiptHash}.pdf downloaded.`, 'success');
  };

  return (
    <div className="flex flex-col gap-6 max-w-[1000px] mx-auto w-full pb-16">
      <nav className="flex items-center gap-2 text-[12px] font-medium text-[#737685]">
        <Link to="/reviewer/assigned" className="hover:text-[#0045b7] flex items-center gap-1">
          <span className="material-symbols-outlined text-[16px]">article</span>
          <span>Assigned papers</span>
        </Link>
        <span>/</span>
        <span className="font-mono text-[#434653]">{paper.id}</span>
        <span>/</span>
        <span className="text-[#15803D] font-semibold">Submission Receipt</span>
      </nav>

      {/* Hero Success Banner */}
      <div className="bg-white rounded-2xl border border-[#E3E7EC] p-6 md:p-8 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="flex items-start gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#DCFCE7] text-[#15803D] flex items-center justify-center shrink-0 border border-[#15803D]/20">
            <span className="material-symbols-outlined text-[32px]">verified</span>
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider bg-[#DCFCE7] text-[#15803D]">
                Verified Submission
              </span>
              <span className="text-[12px] text-[#737685] font-mono">{receiptHash}</span>
            </div>
            <h1 className="font-serif text-[24px] md:text-[28px] font-bold text-[#17233D] tracking-tight">
              Evaluation Recorded &amp; Archived
            </h1>
            <p className="text-[13px] text-[#434653]">
              Your peer review evaluation for manuscript{' '}
              <strong className="text-[#17233D]">{paper.id}</strong> has been sealed on the conference ledger.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadReceipt}
            className="px-5 py-2.5 rounded-lg bg-[#2F5FD0] hover:bg-[#244DB0] text-white text-[13px] font-semibold shadow-sm flex items-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">download</span>
            <span>Download Review Receipt (PDF)</span>
          </button>
        </div>
      </div>

      {/* Receipt Ledger Breakdown */}
      <div className="bg-white rounded-xl border border-[#E3E7EC] p-6 shadow-sm space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-b border-[#E3E7EC] pb-5">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#737685]">
              Manuscript
            </span>
            <p className="text-[14px] font-bold text-[#17233D] mt-0.5">{paper.title}</p>
            <p className="text-[12px] text-[#737685]">{paper.track}</p>
          </div>
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#737685]">
              Recommendation &amp; Score
            </span>
            <p className="text-[14px] font-bold text-[#0045b7] mt-0.5">
              {review?.recommendation || 'Accept'} ({review?.overallScore || 4}/5)
            </p>
            <p className="text-[12px] text-[#737685]">Criteria Mean: {avgScore} / 5.00</p>
          </div>
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#737685]">
              Recorded Timestamp
            </span>
            <p className="text-[13px] font-semibold text-[#17233D] mt-0.5">
              {review?.updatedAt ? new Date(review.updatedAt).toLocaleString() : 'Just now'}
            </p>
            <p className="text-[12px] text-[#15803D]">Double-Blind Ledger Verified</p>
          </div>
        </div>

        <div className="space-y-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#737685]">
            Comments Recorded for Authors
          </span>
          <p className="text-[13px] text-[#191c1e] bg-[#f8f9fb] p-4 rounded-lg border border-[#E3E7EC] leading-relaxed">
            {review?.commentsForAuthors || 'Evaluation recorded.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate(`/reviewer/papers/${paper.id}/review`)}
            className="px-4 py-2 rounded-lg border border-[#E3E7EC] text-[13px] font-medium text-[#17233D] hover:bg-[#f0f4fc] cursor-pointer"
          >
            Edit Review (if before deadline)
          </button>
          <button
            type="button"
            onClick={() => navigate('/reviewer/dashboard')}
            className="px-5 py-2 rounded-lg bg-[#17233D] text-white text-[13px] font-semibold cursor-pointer"
          >
            Return to Reviewer Dashboard
          </button>
        </div>
      </div>
    </div>
  );
};
