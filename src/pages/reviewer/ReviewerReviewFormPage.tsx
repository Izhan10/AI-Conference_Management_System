import React, { useState, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { ReviewRecommendation } from '../../types';

export const ReviewerReviewFormPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const {
    currentUser,
    papers,
    reviews,
    reviewFormConfig,
    activeConference,
    simulatedCurrentDate,
    saveReview,
    addToast,
  } = useApp();

  const confPapers = papers.filter((p) => p.conferenceId === activeConference.id);
  const paper = id ? confPapers.find((p) => p.id === id) : confPapers[0];
  const paperId = paper?.id || '';
  const existing = paperId
    ? reviews.find((r) => r.paperId === paperId && r.reviewerId === currentUser?.id)
    : undefined;

  const criteria = reviewFormConfig.criteria || [];

  const [scores, setScores] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    criteria.forEach((c) => {
      const val = existing?.scores?.[c.id];
      initial[c.id] = typeof val === 'number' ? val : 4;
    });
    return initial;
  });

  const [overallScore, setOverallScore] = useState<number>(existing?.overallScore || 4);
  const [confidence, setConfidence] = useState<number>(existing?.confidenceScore || 4);
  const [recommendation, setRecommendation] = useState<ReviewRecommendation>(
    existing?.recommendation || 'Accept'
  );
  const [commentsToAuthor, setCommentsToAuthor] = useState(existing?.commentsForAuthors || '');
  const [confidentialComments, setConfidentialComments] = useState(
    existing?.confidentialCommentsForChair || ''
  );
  const [conflictDeclared, setConflictDeclared] = useState(false);
  const [attestation, setAttestation] = useState(Boolean(existing && !existing.isDraft));
  const [confidentialityCheck, setConfidentialityCheck] = useState(
    Boolean(existing && !existing.isDraft)
  );
  const [ethicsCheck, setEthicsCheck] = useState(Boolean(existing && !existing.isDraft));

  const [formError, setFormError] = useState<string | null>(null);
  const [rubricOpen, setRubricOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const checkboxRef = useRef<HTMLDivElement>(null);

  if (!paper) return null;

  const reviewDeadline = activeConference.cfp?.deadlines?.review || '2026-12-05';
  const isLockedAfterSubmit = Boolean(
    existing && !existing.isDraft && simulatedCurrentDate > reviewDeadline
  );

  const scoreLabels: Record<number, string> = {
    1: '1 - Poor / Inadequate',
    2: '2 - Below Average / Significant Flaws',
    3: '3 - Average / Meets Baseline',
    4: '4 - Very Good / Strong Contribution',
    5: '5 - Excellent / Outstanding',
  };

  const handleSaveDraft = () => {
    if (!currentUser) return;
    const res = saveReview({
      paperId: paper.id,
      reviewerId: currentUser.id,
      reviewerName: currentUser.name,
      scores,
      overallScore,
      confidenceScore: confidence,
      recommendation,
      commentsForAuthors: commentsToAuthor,
      confidentialCommentsForChair: conflictDeclared
        ? `[COI Flagged] ${confidentialComments}`
        : confidentialComments,
      attestationAccepted: attestation && confidentialityCheck && ethicsCheck,
      editHistory: existing?.editHistory || [],
      isDraft: true,
    });
    if (!res.success) {
      setFormError(res.error || 'Unable to save draft.');
      return;
    }
    addToast('Draft Saved', 'Review draft stored locally.', 'info');
  };

  const handlePreSubmit = () => {
    setFormError(null);
    if (!commentsToAuthor.trim()) {
      setFormError('Constructive comments to the authors are required before submission.');
      return;
    }
    if (!attestation || !confidentialityCheck || !ethicsCheck) {
      setFormError('Please confirm all three integrity declarations below before submitting.');
      checkboxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmSubmit = () => {
    if (!currentUser) return;
    const res = saveReview({
      paperId: paper.id,
      reviewerId: currentUser.id,
      reviewerName: currentUser.name,
      scores,
      overallScore,
      confidenceScore: confidence,
      recommendation,
      commentsForAuthors: commentsToAuthor.trim(),
      confidentialCommentsForChair: conflictDeclared
        ? `[COI Flagged] ${confidentialComments.trim()}`
        : confidentialComments.trim(),
      attestationAccepted: true,
      editHistory: existing?.editHistory || [],
      isDraft: false,
    });
    setConfirmOpen(false);
    if (!res.success) {
      setFormError(res.error || 'Review submission locked.');
      return;
    }
    addToast('Review Submitted', `Evaluation for ${paper.id} recorded successfully.`, 'success');
    navigate(`/reviewer/receipt/${paper.id}`);
  };

  return (
    <div className="flex flex-col gap-6 max-w-[1100px] mx-auto w-full pb-16">
      {/* Breadcrumb & Rubric Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex items-center gap-2 text-[12px] font-medium text-[#737685]">
          <Link to="/reviewer/assigned" className="hover:text-[#0045b7] flex items-center gap-1">
            <span className="material-symbols-outlined text-[16px]">article</span>
            <span>Assigned papers</span>
          </Link>
          <span>/</span>
          <Link to={`/reviewer/papers/${paper.id}/summary`} className="hover:text-[#0045b7] font-mono">
            {paper.id}
          </Link>
          <span>/</span>
          <span className="text-[#0045b7] font-semibold">Evaluation Form</span>
        </nav>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setRubricOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#E3E7EC] text-[12px] font-semibold text-[#17233D] hover:bg-[#f0f4fc] cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px] text-[#0045b7]">rule</span>
            <span>Scoring Rubric</span>
          </button>
          <Link
            to={`/reviewer/papers/${paper.id}/summary`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#d1dcff]/60 text-[12px] font-semibold text-[#0045b7] hover:bg-[#d1dcff]"
          >
            <span className="material-symbols-outlined text-[16px]">auto_awesome</span>
            <span>AI Paper Summary</span>
          </Link>
        </div>
      </div>

      {/* Manuscript Banner */}
      <div className="bg-white rounded-xl border border-[#E3E7EC] p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="font-mono text-[11px] font-bold text-[#0045b7]">
              {paper.id} &middot; {paper.track}
            </span>
            <h1 className="font-serif text-[22px] md:text-[26px] font-bold text-[#17233D] mt-1">
              {paper.title}
            </h1>
          </div>
          <span className="px-2.5 py-1 rounded bg-[#e6e8ea] text-[#434653] text-[11px] font-semibold capitalize">
            {reviewFormConfig.model}
          </span>
        </div>
      </div>

      {isLockedAfterSubmit && (
        <div className="rounded-xl bg-[#ffdad6]/60 border border-[#ba1a1a]/30 p-4 text-[13px] text-[#93000a] flex items-center gap-2">
          <span className="material-symbols-outlined text-[20px]">lock</span>
          <span>
            This submitted review is locked because the review deadline ({reviewDeadline}) has passed.
          </span>
        </div>
      )}

      {formError && (
        <div className="rounded-xl bg-[#ffdad6] border border-[#ba1a1a]/40 p-4 text-[13px] text-[#93000a] flex items-center gap-2">
          <span className="material-symbols-outlined text-[20px]">error</span>
          <span>{formError}</span>
        </div>
      )}

      {/* Dynamic Evaluation Rubric Criteria */}
      <div className="bg-white rounded-xl border border-[#E3E7EC] p-6 shadow-sm space-y-5">
        <div className="border-b border-[#E3E7EC] pb-3">
          <h2 className="font-serif text-[18px] font-bold text-[#17233D]">
            1. Structured Scoring Criteria ({activeConference.acronym} Rubric)
          </h2>
          <p className="text-[12px] text-[#737685] mt-0.5">
            Rate each criterion configured by the Program Chair (1 = Poor to 5 = Excellent).
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {criteria.map((c) => {
            const val = scores[c.id] || 4;
            return (
              <div key={c.id} className="p-4 rounded-xl bg-[#f8f9fb] border border-[#E3E7EC] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-bold text-[#17233D]">{c.label}</span>
                  <span className="font-mono text-[13px] font-bold text-[#0045b7]">
                    {val} / {c.maxScore || 5}
                  </span>
                </div>
                {c.description && <p className="text-[11px] text-[#737685]">{c.description}</p>}
                <div className="flex gap-1.5 pt-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={isLockedAfterSubmit}
                      onClick={() => setScores((prev) => ({ ...prev, [c.id]: n }))}
                      className={`flex-1 py-1.5 rounded-md text-[12px] font-semibold transition-all cursor-pointer ${
                        val === n
                          ? 'bg-[#2F5FD0] text-white shadow-sm'
                          : 'bg-white border border-[#E3E7EC] text-[#434653] hover:bg-[#f0f4fc]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#E3E7EC]">
          <div>
            <label className="block text-[12px] font-semibold text-[#17233D] mb-1.5">
              Overall Evaluation Score (1&ndash;5)
            </label>
            <select
              disabled={isLockedAfterSubmit}
              value={overallScore}
              onChange={(e) => setOverallScore(Number(e.target.value))}
              className="w-full px-3 py-2 text-[13px] rounded-lg border border-[#E3E7EC] bg-white"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {scoreLabels[n]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#17233D] mb-1.5">
              Reviewer Confidence
            </label>
            <select
              disabled={isLockedAfterSubmit}
              value={confidence}
              onChange={(e) => setConfidence(Number(e.target.value))}
              className="w-full px-3 py-2 text-[13px] rounded-lg border border-[#E3E7EC] bg-white"
            >
              <option value={5}>5 - Expert in exact sub-area</option>
              <option value={4}>4 - High confidence in evaluation</option>
              <option value={3}>3 - Fairly confident</option>
              <option value={2}>2 - Willing to defend, outside core specialty</option>
              <option value={1}>1 - Educated guess</option>
            </select>
          </div>
        </div>
      </div>

      {/* Recommendation Selection */}
      <div className="bg-white rounded-xl border border-[#E3E7EC] p-6 shadow-sm space-y-4">
        <h2 className="font-serif text-[18px] font-bold text-[#17233D]">
          2. Overall Recommendation
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          {(['Strong Accept', 'Accept', 'Weak Accept', 'Weak Reject', 'Reject'] as const).map(
            (rec) => (
              <button
                key={rec}
                type="button"
                disabled={isLockedAfterSubmit}
                onClick={() => setRecommendation(rec)}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  recommendation === rec
                    ? 'border-[#2F5FD0] bg-[#d1dcff]/40 text-[#0045b7] font-bold shadow-xs'
                    : 'border-[#E3E7EC] bg-white text-[#434653] hover:bg-[#f8f9fb]'
                }`}
              >
                <span className="text-[12px] block">{rec}</span>
              </button>
            )
          )}
        </div>
      </div>

      {/* Written Critique & Confidential Chair Remarks */}
      <div className="bg-white rounded-xl border border-[#E3E7EC] p-6 shadow-sm space-y-4">
        <h2 className="font-serif text-[18px] font-bold text-[#17233D]">
          3. Detailed Evaluation Comments
        </h2>

        <div>
          <label className="block text-[12px] font-semibold text-[#17233D] mb-1">
            Comments to Authors (visible to authors once Chair releases decisions) *
          </label>
          <textarea
            rows={5}
            disabled={isLockedAfterSubmit}
            value={commentsToAuthor}
            onChange={(e) => setCommentsToAuthor(e.target.value)}
            placeholder="Summarize strengths, technical weaknesses, missing baselines, and actionable clarity suggestions..."
            className="w-full p-3 text-[13px] rounded-lg border border-[#E3E7EC] bg-white"
          />
        </div>

        <div>
          <label className="block text-[12px] font-semibold text-[#17233D] mb-1">
            Confidential Comments to Program Chair (never shown to authors)
          </label>
          <textarea
            rows={3}
            disabled={isLockedAfterSubmit}
            value={confidentialComments}
            onChange={(e) => setConfidentialComments(e.target.value)}
            placeholder="Optional notes for Chair meta-review, ethics concerns, or tie-breaker context..."
            className="w-full p-3 text-[13px] rounded-lg border border-[#E3E7EC] bg-[#f8f9fb]"
          />
        </div>

        <label className="flex items-center gap-2 text-[13px] text-[#434653] cursor-pointer">
          <input
            type="checkbox"
            disabled={isLockedAfterSubmit}
            checked={conflictDeclared}
            onChange={(e) => setConflictDeclared(e.target.checked)}
          />
          <span>Flag a potential newly discovered conflict of interest for the Chair</span>
        </label>
      </div>

      {/* Integrity Attestations */}
      <div
        ref={checkboxRef}
        className="bg-white rounded-xl border border-[#E3E7EC] p-6 shadow-sm space-y-3"
      >
        <h2 className="font-serif text-[16px] font-bold text-[#17233D]">
          4. Integrity Declarations
        </h2>
        <label className="flex items-start gap-2.5 text-[13px] text-[#434653] cursor-pointer">
          <input
            type="checkbox"
            disabled={isLockedAfterSubmit}
            checked={attestation}
            onChange={(e) => setAttestation(e.target.checked)}
            className="mt-0.5"
          />
          <span>I personally evaluated this manuscript without delegating confidential materials.</span>
        </label>
        <label className="flex items-start gap-2.5 text-[13px] text-[#434653] cursor-pointer">
          <input
            type="checkbox"
            disabled={isLockedAfterSubmit}
            checked={confidentialityCheck}
            onChange={(e) => setConfidentialityCheck(e.target.checked)}
            className="mt-0.5"
          />
          <span>I will preserve strict confidentiality of unpublished ideas and results.</span>
        </label>
        <label className="flex items-start gap-2.5 text-[13px] text-[#434653] cursor-pointer">
          <input
            type="checkbox"
            disabled={isLockedAfterSubmit}
            checked={ethicsCheck}
            onChange={(e) => setEthicsCheck(e.target.checked)}
            className="mt-0.5"
          />
          <span>This evaluation adheres to COPE academic peer review standards.</span>
        </label>
      </div>

      {/* Footer Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={() => navigate('/reviewer/assigned')}
          className="px-4 py-2 rounded-lg border border-[#E3E7EC] text-[13px] font-medium text-[#434653] hover:bg-white cursor-pointer"
        >
          &larr; Back to Assigned Papers
        </button>

        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={isLockedAfterSubmit}
            onClick={handleSaveDraft}
            className="px-4 py-2 rounded-lg border border-[#E3E7EC] bg-white hover:bg-[#f0f4fc] text-[#17233D] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
          >
            Save Draft
          </button>
          <button
            type="button"
            disabled={isLockedAfterSubmit}
            onClick={handlePreSubmit}
            className="px-6 py-2.5 rounded-lg bg-[#2F5FD0] hover:bg-[#244DB0] text-white text-[13px] font-semibold shadow-sm cursor-pointer disabled:opacity-50"
          >
            Submit Final Review
          </button>
        </div>
      </div>

      {/* Rubric Modal */}
      {rubricOpen && (
        <div className="fixed inset-0 bg-[#17233D]/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 border border-[#E3E7EC] shadow-2xl space-y-3">
            <h3 className="font-serif text-[20px] font-bold text-[#17233D]">
              Scoring Scale Anchor Reference
            </h3>
            <div className="space-y-2 text-[13px] text-[#434653]">
              <p><strong>5 - Excellent:</strong> Breakthrough clarity, complete proofs, reproducible artifacts.</p>
              <p><strong>4 - Very Good:</strong> Solid novelty and strong empirical support; minor edits only.</p>
              <p><strong>3 - Borderline / Average:</strong> Incremental contribution or needs additional ablations.</p>
              <p><strong>2 - Weak:</strong> Significant gaps in evaluation or unclear technical claims.</p>
              <p><strong>1 - Reject:</strong> Fundamental methodological flaw or out of scope.</p>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setRubricOpen(false)}
                className="px-4 py-2 rounded-lg bg-[#2F5FD0] text-white text-[13px] font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Submit Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 bg-[#17233D]/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 border border-[#E3E7EC] shadow-2xl space-y-4">
            <h3 className="font-serif text-[20px] font-bold text-[#17233D]">
              Confirm Final Review Submission
            </h3>
            <p className="text-[13px] text-[#434653] leading-relaxed">
              Submit evaluation for <strong>{paper.id}</strong> with score{' '}
              <strong>{overallScore}/5 ({recommendation})</strong>? Once the review deadline passes, submitted evaluations cannot be edited.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 rounded-lg border border-[#E3E7EC] text-[13px] text-[#434653] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmSubmit}
                className="px-5 py-2 rounded-lg bg-[#2F5FD0] text-white text-[13px] font-semibold cursor-pointer"
              >
                Confirm &amp; Seal Review
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
