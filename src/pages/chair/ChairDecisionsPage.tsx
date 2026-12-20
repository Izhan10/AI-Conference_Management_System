import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { Modal } from '../../components/ui/Modal';
import { AIBadge } from '../../components/ui/AIBadge';
import {
  mockAI,
  AIReviewSynthesis,
  AIAcceptanceLikelihood,
  AIShortlistEntry,
  AI_DISCLAIMER,
} from '../../services/mockAI';
import { exportToCsv } from '../../services/mockFiles';
import { Paper } from '../../types';

export const ChairDecisionsPage: React.FC = () => {
  const {
    papers,
    reviews,
    recordDecision,
    requestReviewClarification,
    referToAreaChair,
    saveShortlist,
    activeConference,
    activeConferenceId,
  } = useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryPaper = searchParams.get('paper');

  const confPapers = useMemo(
    () => papers.filter((p) => p.conferenceId === activeConferenceId),
    [papers, activeConferenceId]
  );

  const [selectedPaperId, setSelectedPaperId] = useState<string>(
    queryPaper || confPapers[0]?.id || ''
  );
  const [synthesis, setSynthesis] = useState<AIReviewSynthesis | null>(null);
  const [likelihood, setLikelihood] = useState<AIAcceptanceLikelihood | null>(null);
  const [isAiLoading, setIsAiLoading] = useState(false);

  const [decisionModalOpen, setDecisionModalOpen] = useState(false);
  const [decisionType, setDecisionType] = useState<'Accept' | 'Reject' | 'Revision'>('Accept');
  const [chairNotes, setChairNotes] = useState('');

  const [shortlistModalOpen, setShortlistModalOpen] = useState(false);
  const [shortlistSize, setShortlistSize] = useState<number>(5);
  const [shortlistResults, setShortlistResults] = useState<AIShortlistEntry[] | null>(null);
  const [isShortlistLoading, setIsShortlistLoading] = useState(false);

  const [clarifyModalOpen, setClarifyModalOpen] = useState(false);
  const [clarifyMessage, setClarifyMessage] = useState(
    'Please review each other’s remarks regarding empirical baselines and clarify whether the evaluation warrants acceptance.'
  );

  const [areaChairModalOpen, setAreaChairModalOpen] = useState(false);
  const [areaChairName, setAreaChairName] = useState('Prof. Yoshua Bengio (Senior Area Chair)');
  const [areaChairNote, setAreaChairNote] = useState(
    'Divergent scores across technical novelty and evaluation; requesting senior arbitration.'
  );

  useEffect(() => {
    if (queryPaper && confPapers.some((p) => p.id === queryPaper)) {
      setSelectedPaperId(queryPaper);
    }
  }, [queryPaper, confPapers]);

  const selectedPaper = confPapers.find((p) => p.id === selectedPaperId) || confPapers[0];
  const paperReviews = selectedPaper
    ? reviews.filter((r) => r.paperId === selectedPaper.id && !r.isDraft)
    : [];

  const scores = paperReviews.map((r) => r.overallScore);
  const hasDisagreement = scores.length >= 2 && Math.max(...scores) - Math.min(...scores) >= 2;

  const acceptedCount = confPapers.filter(
    (p) => p.status === 'Accepted' || p.status === 'Camera Ready' || p.status === 'Published'
  ).length;
  const rejectedCount = confPapers.filter((p) => p.status === 'Rejected').length;
  const pendingDecisionCount = confPapers.length - acceptedCount - rejectedCount;

  const runAiAnalysis = async (paper: Paper) => {
    setIsAiLoading(true);
    const pRevs = reviews.filter((r) => r.paperId === paper.id && !r.isDraft);
    const [syn, like] = await Promise.all([
      mockAI.synthesizeReviews(pRevs),
      mockAI.predictAcceptanceLikelihood(pRevs),
    ]);
    setSynthesis(syn);
    setLikelihood(like);
    setIsAiLoading(false);
  };

  useEffect(() => {
    if (selectedPaper) {
      runAiAnalysis(selectedPaper);
    }
  }, [selectedPaper?.id]);

  const handleOpenDecision = (type: 'Accept' | 'Reject' | 'Revision') => {
    setDecisionType(type);
    if (type === 'Accept') {
      setChairNotes(
        'The program committee is pleased to accept this manuscript. Please address reviewer formatting comments in the camera-ready version.'
      );
    } else if (type === 'Revision') {
      setChairNotes(
        'The committee requests a revision addressing experimental baselines and ablation clarity as noted by reviewers.'
      );
    } else {
      setChairNotes(
        'While the problem is timely, the current evaluation does not provide sufficient empirical evidence against baselines.'
      );
    }
    setDecisionModalOpen(true);
  };

  const handleConfirmDecision = () => {
    if (!selectedPaper) return;
    recordDecision(selectedPaper.id, decisionType, chairNotes);
    setDecisionModalOpen(false);
  };

  const handleGenerateShortlist = async () => {
    setIsShortlistLoading(true);
    const list = await mockAI.generateShortlist(
      confPapers,
      shortlistSize,
      reviews.filter((r) => confPapers.some((p) => p.id === r.paperId))
    );
    setShortlistResults(list);
    setIsShortlistLoading(false);
  };

  const handleMoveShortlist = (index: number, dir: -1 | 1) => {
    if (!shortlistResults) return;
    const target = index + dir;
    if (target < 0 || target >= shortlistResults.length) return;
    const copy = [...shortlistResults];
    const tmp = copy[target];
    copy[target] = copy[index];
    copy[index] = tmp;
    setShortlistResults(copy);
  };

  const handleRemoveShortlist = (paperId: string) => {
    if (!shortlistResults) return;
    setShortlistResults(shortlistResults.filter((s) => s.paperId !== paperId));
  };

  const handleConfirmShortlist = () => {
    if (!shortlistResults) return;
    saveShortlist(shortlistResults.map((s) => s.paperId));
    setShortlistModalOpen(false);
  };

  const handleSendClarification = () => {
    if (!selectedPaper) return;
    requestReviewClarification(selectedPaper.id, clarifyMessage);
    setClarifyModalOpen(false);
  };

  const handleReferAreaChair = () => {
    if (!selectedPaper) return;
    referToAreaChair(selectedPaper.id, areaChairName, areaChairNote);
    setAreaChairModalOpen(false);
  };

  const handleExportDecisions = () => {
    exportToCsv(
      `${activeConference.acronym}_Decisions.csv`,
      ['Paper ID', 'Title', 'Track', 'Status', 'Decision', 'Shortlisted'],
      confPapers.map((p) => [
        p.id,
        p.title,
        p.track,
        p.status,
        p.decision?.recommendation || 'Pending',
        p.shortlisted ? 'Yes' : 'No',
      ])
    );
  };

  return (
    <div className="space-y-space-xl">
      {/* Header matching original decisions.html */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md pb-space-md">
        <div>
          <span className="font-label-sm text-label-sm text-secondary uppercase tracking-wider font-semibold block mb-1">
            Conference Operations / Decisions &amp; Notifications
          </span>
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">Decisions</h1>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Calibrate reviewer consensus scores, generate an editable shortlist, and record human-controlled final decisions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm shrink-0">
          <button
            type="button"
            onClick={handleExportDecisions}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 text-on-surface font-label-md hover:bg-surface-container-low cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">download</span>
            <span>Export Decision List (CSV)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShortlistModalOpen(true);
              handleGenerateShortlist();
            }}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded bg-primary text-on-primary font-label-md hover:bg-primary-container shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">checklist</span>
            <span>AI Shortlist Builder</span>
          </button>
        </div>
      </div>

      {/* 4 Summary Cards matching decisions.html */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter">
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Total Submissions</span>
          <div className="font-headline-lg text-on-surface mt-1">{confPapers.length}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Under committee review</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Accepted</span>
          <div className="font-headline-lg text-on-surface mt-1">{acceptedCount}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">
            {confPapers.length > 0 ? Math.round((acceptedCount / confPapers.length) * 100) : 0}% acceptance rate
          </p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Rejected</span>
          <div className="font-headline-lg text-on-surface mt-1">{rejectedCount}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Finalized rejections</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Decision Pending</span>
          <div className="font-headline-lg text-error mt-1">{pendingDecisionCount}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Awaiting final determination</p>
        </div>
      </div>

      {/* Manuscript Selector Bar */}
      {selectedPaper && (
        <>
          <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-md flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-1 min-w-[260px]">
              <label className="font-title-md text-on-surface whitespace-nowrap">Manuscript:</label>
              <select
                value={selectedPaper.id}
                onChange={(e) => setSelectedPaperId(e.target.value)}
                className="w-full max-w-xl px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest font-body-md font-semibold"
              >
                {confPapers.map((p) => {
                  const pRevs = reviews.filter((r) => r.paperId === p.id && !r.isDraft);
                  const pScores = pRevs.map((r) => r.overallScore);
                  const isDiv = pScores.length >= 2 && Math.max(...pScores) - Math.min(...pScores) >= 2;
                  return (
                    <option key={p.id} value={p.id}>
                      {p.id}: {p.title.slice(0, 48)}... [{p.status}] {p.shortlisted ? '★ Shortlisted' : ''}{' '}
                      {isDiv ? '⚠ Disagreement' : ''}
                    </option>
                  );
                })}
              </select>
            </div>
            <button
              type="button"
              disabled={isAiLoading}
              onClick={() => runAiAnalysis(selectedPaper)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-secondary-container text-on-secondary-container font-label-md hover:opacity-90 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">auto_awesome</span>
              <span>{isAiLoading ? 'Synthesizing...' : 'Re-Synthesize Reviews'}</span>
            </button>
          </div>

          {/* Disagreement Alert Banner (E8-US4) */}
          {hasDisagreement && (
            <div className="rounded-lg bg-error-container/50 border border-error/40 p-space-lg space-y-3">
              <div className="flex items-start gap-3">
                <span className="material-symbols-outlined text-error text-[22px] mt-0.5">warning</span>
                <div>
                  <h3 className="font-title-md text-on-surface">
                    Reviewer Disagreement Detected on {selectedPaper.id}
                  </h3>
                  <p className="font-body-sm text-on-surface-variant mt-0.5">
                    Scores span from <strong>{Math.min(...scores)}/5</strong> to{' '}
                    <strong>{Math.max(...scores)}/5</strong>. Resolve divergence before publishing decision.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-error/20">
                <button
                  type="button"
                  onClick={() => setClarifyModalOpen(true)}
                  className="h-8 px-3 rounded bg-surface-container-lowest border border-outline-variant/60 font-label-md text-on-surface hover:bg-surface-container-low cursor-pointer"
                >
                  Ask Reviewers for Clarification
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/chair/assignment?paper=${selectedPaper.id}`)}
                  className="h-8 px-3 rounded bg-surface-container-lowest border border-outline-variant/60 font-label-md text-on-surface hover:bg-surface-container-low cursor-pointer"
                >
                  Assign Tie-Breaker Reviewer
                </button>
                <button
                  type="button"
                  onClick={() => setAreaChairModalOpen(true)}
                  className="h-8 px-3 rounded bg-surface-container-lowest border border-outline-variant/60 font-label-md text-on-surface hover:bg-surface-container-low cursor-pointer"
                >
                  Refer to Senior Area Chair
                </button>
              </div>
            </div>
          )}

          {/* Main 12-Col Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-xl items-start">
            <div className="lg:col-span-8 space-y-space-lg">
              {/* AI Synthesis Card */}
              <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-surface-container-low">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[20px]">psychology</span>
                    <h2 className="font-headline-sm text-on-surface">AI Review Synthesis</h2>
                    <AIBadge label="Advisory Only" />
                  </div>
                  <span className="font-body-sm text-secondary italic">{AI_DISCLAIMER}</span>
                </div>

                {isAiLoading ? (
                  <p className="font-body-md text-secondary py-6 text-center">
                    Synthesizing review evaluations...
                  </p>
                ) : synthesis ? (
                  <div className="space-y-4 text-xs">
                    <div>
                      <h4 className="font-title-md text-on-surface mb-1">Consensus Positive Points</h4>
                      <ul className="list-disc list-inside space-y-1 text-on-surface-variant">
                        {synthesis.positivePoints.map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h4 className="font-title-md text-error mb-1">Major Concerns</h4>
                      <ul className="list-disc list-inside space-y-1 text-on-surface-variant">
                        {synthesis.majorConcerns.map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h4 className="font-title-md text-on-surface mb-1">Minor Clarifications</h4>
                      <ul className="list-disc list-inside space-y-1 text-secondary">
                        {synthesis.minorConcerns.map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="p-3 rounded bg-surface-container-low text-on-surface-variant italic">
                      &ldquo;{synthesis.summaryText}&rdquo;
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Individual Reviews */}
              <div className="space-y-3">
                <h3 className="font-label-sm text-secondary uppercase tracking-wider font-semibold">
                  Individual Review Submissions ({paperReviews.length})
                </h3>
                {paperReviews.length === 0 ? (
                  <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-lg text-xs text-secondary italic">
                    No finalized reviews submitted for {selectedPaper.id} yet.
                  </div>
                ) : (
                  paperReviews.map((rev, idx) => (
                    <div
                      key={rev.id}
                      className="rounded-lg bg-surface-container-lowest shadow-sm p-space-lg space-y-3 text-xs"
                    >
                      <div className="flex items-center justify-between border-b border-surface-container-low pb-2">
                        <span className="font-title-md text-on-surface">
                          Reviewer #{idx + 1} ({rev.reviewerName})
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-code-sm font-bold text-primary">
                            Score: {rev.overallScore}/5
                          </span>
                          <span className="px-2 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label-sm font-semibold">
                            {rev.recommendation}
                          </span>
                        </div>
                      </div>
                      <p className="font-body-md text-on-surface-variant leading-relaxed">
                        {rev.commentsForAuthors}
                      </p>
                      {rev.confidentialCommentsForChair && (
                        <div className="p-2.5 rounded bg-error-container/35 text-on-error-container">
                          <strong>Chair confidential note:</strong> {rev.confidentialCommentsForChair}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Right Column (4 cols): Advisory Likelihood + Final Binding Decision */}
            <div className="lg:col-span-4 space-y-space-lg">
              <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-lg space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-label-sm text-secondary uppercase font-semibold">
                    Acceptance Likelihood
                  </span>
                  <AIBadge label="Advisory Only" />
                </div>
                {likelihood && (
                  <div className="space-y-2.5">
                    <div className="flex items-baseline justify-between">
                      <span className="font-headline-lg text-on-surface">{likelihood.score}%</span>
                      <span className="font-title-md text-primary">{likelihood.label}</span>
                    </div>
                    <div className="w-full bg-surface-container-low rounded-full h-2 overflow-hidden">
                      <div className="bg-primary h-2 rounded-full" style={{ width: `${likelihood.score}%` }} />
                    </div>
                    <p className="font-body-sm text-on-surface-variant leading-relaxed">
                      {likelihood.reasoning}
                    </p>
                    <p className="font-body-sm text-secondary italic">
                      Confidence: {likelihood.confidence} &middot; {AI_DISCLAIMER}
                    </p>
                  </div>
                )}
              </div>

              <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-lg space-y-4 border border-primary/20">
                <div>
                  <span className="font-label-sm text-primary uppercase font-semibold">
                    Chair Final Determination
                  </span>
                  <h3 className="font-headline-sm text-on-surface mt-0.5">
                    Decision for {selectedPaper.id}
                  </h3>
                  <p className="font-body-sm text-on-surface-variant mt-1">
                    Current Status: <strong>{selectedPaper.status}</strong>. Recording a decision notifies the author and logs an audit entry.
                  </p>
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => handleOpenDecision('Accept')}
                    className="w-full h-10 rounded bg-tertiary-container text-on-tertiary-container font-label-md font-semibold hover:brightness-95 transition-all cursor-pointer"
                  >
                    Accept Manuscript
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenDecision('Revision')}
                    className="w-full h-10 rounded bg-secondary-container text-on-secondary-container font-label-md font-semibold hover:brightness-95 transition-all cursor-pointer"
                  >
                    Request Revision
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenDecision('Reject')}
                    className="w-full h-10 rounded bg-error-container text-on-error-container font-label-md font-semibold hover:brightness-95 transition-all cursor-pointer"
                  >
                    Reject Manuscript
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Decision Confirm Modal */}
      {selectedPaper && (
        <Modal
          isOpen={decisionModalOpen}
          onClose={() => setDecisionModalOpen(false)}
          title={`Confirm Decision: ${decisionType.toUpperCase()} (${selectedPaper.id})`}
          subtitle="Releases decision status and feedback to submitting author."
          maxWidth="lg"
          footer={
            <>
              <button
                type="button"
                onClick={() => setDecisionModalOpen(false)}
                className="h-9 px-4 rounded bg-surface-container-lowest border border-outline-variant/50 font-label-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDecision}
                className="h-9 px-4 rounded bg-primary text-on-primary font-label-md cursor-pointer"
              >
                Publish Decision
              </button>
            </>
          }
        >
          <div className="space-y-3 text-xs">
            <div className="p-3 rounded bg-surface-container-low">
              <p className="font-title-md text-on-surface">{selectedPaper.title}</p>
              <p className="text-secondary mt-0.5">
                Authors: {selectedPaper.authors.map((a) => a.name).join(', ')}
              </p>
            </div>
            <label className="block font-label-md text-on-surface">Chair Meta-Review Notes *</label>
            <textarea
              rows={4}
              value={chairNotes}
              onChange={(e) => setChairNotes(e.target.value)}
              className="w-full p-2.5 rounded border border-outline-variant/60 bg-white"
            />
          </div>
        </Modal>
      )}

      {/* Clarification Modal */}
      {selectedPaper && (
        <Modal
          isOpen={clarifyModalOpen}
          onClose={() => setClarifyModalOpen(false)}
          title={`Request Reviewer Clarification (${selectedPaper.id})`}
          subtitle="Dispatches confidential inquiry notifications and emails to assigned reviewers."
          maxWidth="md"
          footer={
            <>
              <button
                type="button"
                onClick={() => setClarifyModalOpen(false)}
                className="h-9 px-4 rounded bg-surface-container-lowest border border-outline-variant/50 font-label-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSendClarification}
                className="h-9 px-4 rounded bg-primary text-on-primary font-label-md cursor-pointer"
              >
                Send Inquiry
              </button>
            </>
          }
        >
          <textarea
            rows={4}
            value={clarifyMessage}
            onChange={(e) => setClarifyMessage(e.target.value)}
            className="w-full p-2.5 text-xs rounded border border-outline-variant/60 bg-white"
          />
        </Modal>
      )}

      {/* Refer to Senior Area Chair Modal */}
      {selectedPaper && (
        <Modal
          isOpen={areaChairModalOpen}
          onClose={() => setAreaChairModalOpen(false)}
          title={`Refer ${selectedPaper.id} to Senior Area Chair`}
          subtitle="Escalates divergent evaluation dossier to a Senior Area Chair for arbitration."
          maxWidth="md"
          footer={
            <>
              <button
                type="button"
                onClick={() => setAreaChairModalOpen(false)}
                className="h-9 px-4 rounded bg-surface-container-lowest border border-outline-variant/50 font-label-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleReferAreaChair}
                className="h-9 px-4 rounded bg-primary text-on-primary font-label-md cursor-pointer"
              >
                Confirm Escalation
              </button>
            </>
          }
        >
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-label-md text-on-surface mb-1">Senior Area Chair</label>
              <input
                type="text"
                value={areaChairName}
                onChange={(e) => setAreaChairName(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-white"
              />
            </div>
            <div>
              <label className="block font-label-md text-on-surface mb-1">Escalation Rationale</label>
              <textarea
                rows={3}
                value={areaChairNote}
                onChange={(e) => setAreaChairNote(e.target.value)}
                className="w-full p-2.5 rounded border border-outline-variant/60 bg-white"
              />
            </div>
          </div>
        </Modal>
      )}

      {/* Editable Shortlist Modal (E8-US6) */}
      <Modal
        isOpen={shortlistModalOpen}
        onClose={() => setShortlistModalOpen(false)}
        title="Editable AI Shortlist"
        subtitle="Generate, reorder, or remove candidates prior to saving the conference shortlist."
        maxWidth="2xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setShortlistModalOpen(false)}
              className="h-9 px-4 rounded bg-surface-container-lowest border border-outline-variant/50 font-label-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmShortlist}
              className="h-9 px-4 rounded bg-primary text-on-primary font-label-md cursor-pointer"
            >
              Save Editable Shortlist
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold">Shortlist Size:</span>
            <input
              type="number"
              min={1}
              max={confPapers.length}
              value={shortlistSize}
              onChange={(e) => setShortlistSize(Number(e.target.value))}
              className="w-20 px-2 py-1 rounded border border-outline-variant/60 bg-white font-code-sm"
            />
            <button
              type="button"
              disabled={isShortlistLoading}
              onClick={handleGenerateShortlist}
              className="h-8 px-3 rounded bg-secondary-container text-on-secondary-container font-label-md cursor-pointer"
            >
              {isShortlistLoading ? 'Generating...' : 'Regenerate AI Candidates'}
            </button>
          </div>

          {shortlistResults && (
            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {shortlistResults.map((item, idx) => (
                <div
                  key={item.paperId}
                  className="p-3 rounded-lg bg-surface-container-low flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-full bg-primary text-on-primary flex items-center justify-center font-bold text-xs shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="font-title-md text-on-surface truncate">
                        {item.paperId}: {item.title}
                      </p>
                      <p className="font-body-sm text-secondary mt-0.5">
                        Avg Score: {item.averageScore}/5 &middot; {item.rationale}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveShortlist(idx, -1)}
                      className="p-1 text-secondary hover:text-primary disabled:opacity-30 cursor-pointer"
                      title="Move up"
                    >
                      <span className="material-symbols-outlined text-[16px]">arrow_upward</span>
                    </button>
                    <button
                      type="button"
                      disabled={idx === shortlistResults.length - 1}
                      onClick={() => handleMoveShortlist(idx, 1)}
                      className="p-1 text-secondary hover:text-primary disabled:opacity-30 cursor-pointer"
                      title="Move down"
                    >
                      <span className="material-symbols-outlined text-[16px]">arrow_downward</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveShortlist(item.paperId)}
                      className="p-1 text-secondary hover:text-error cursor-pointer"
                      title="Remove from shortlist"
                    >
                      <span className="material-symbols-outlined text-[16px]">close</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
