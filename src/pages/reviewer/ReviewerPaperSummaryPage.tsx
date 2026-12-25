import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { mockAI, AIPaperSummary, AI_DISCLAIMER } from '../../services/mockAI';
import { downloadPdfReport } from '../../services/mockFiles';
import { getReviewVersion, redactAuthorInfo } from '../../services/anonymizer';
import { getReviewPdf } from '../../services/reviewPdfStore';
import { isServerRecordId } from '../../services/conferenceApi';
import { reviewerPaperFileUrl } from '../../services/paperApi';

const formatFileSize = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

export const ReviewerPaperSummaryPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { papers, activeConference, reviewFormConfig, addToast } = useApp();

  const paper = papers.find((p) => p.id === id && p.conferenceId === activeConference.id);
  const [isProcessingAI, setIsProcessingAI] = useState(false);
  const [summaryVisible, setSummaryVisible] = useState(true);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [aiSummary, setAiSummary] = useState<AIPaperSummary>(() => ({
    problem: paper
      ? `The manuscript "${paper.title}" investigates core scalability and reliability challenges within ${paper.track}.`
      : 'Evaluating core research problem.',
    method:
      'Structured methodological pipeline combining formal modeling with empirical benchmark ablations.',
    results:
      'Quantitative evaluations demonstrate consistent accuracy and latency improvements over baselines.',
    limitations:
      'Evaluation is scoped to standard benchmark suites and warrants broader stress-testing.',
    overallImpression:
      'Well-scoped technical submission aligned with the conference track; check empirical ablations carefully.',
    disclaimer: AI_DISCLAIMER,
  }));

  useEffect(() => {
    let cancelled = false;
    if (!paper) return;
    mockAI.summarizePaper(paper).then((res) => {
      if (!cancelled) setAiSummary(res);
    });
    return () => {
      cancelled = true;
    };
  }, [paper?.id]);

  if (!paper) return null;

  const mainFile = paper.files[paper.files.length - 1] || {
    name: `${paper.id}_manuscript.pdf`,
    size: 2450000,
    version: 1,
  };

  // Double-blind: reviewers only ever see the auto-generated anonymized copy.
  const isDoubleBlind = reviewFormConfig.model === 'double-blind';
  const reviewCopy = getReviewVersion(paper);
  const reviewPdf = isDoubleBlind ? getReviewPdf(reviewCopy.fileName) : undefined;
  // Server-backed reviewer copies are streamed only through the authorized
  // reviewer file endpoint; the original manuscript is never exposed here.
  const serverReviewFileUrl =
    isDoubleBlind && isServerRecordId(paper.id) && paper.files.length > 0
      ? reviewerPaperFileUrl(paper.id)
      : undefined;
  const hasReviewFile = Boolean(reviewPdf || serverReviewFileUrl);
  const displayFileName = isDoubleBlind ? reviewCopy.fileName : mainFile.name;
  const displayAbstract = isDoubleBlind ? redactAuthorInfo(paper.abstract, paper.authors) : paper.abstract;
  const displayVersion = isDoubleBlind ? reviewCopy.sourceVersion : mainFile.version;
  const displaySize = isDoubleBlind ? reviewCopy.size ?? reviewPdf?.blob.size : mainFile.size;

  const handleRegenerateAI = async () => {
    setIsProcessingAI(true);
    try {
      const fresh = await mockAI.summarizePaper(paper);
      setAiSummary(fresh);
      setSummaryVisible(true);
      addToast('AI Synthesis Updated', 'Generated structured manuscript breakdown.', 'success');
    } finally {
      setIsProcessingAI(false);
    }
  };

  const handleDownloadPdf = () => {
    if (isDoubleBlind) {
      if (reviewPdf || serverReviewFileUrl) {
        const link = document.createElement('a');
        link.href = reviewPdf ? reviewPdf.objectUrl : serverReviewFileUrl!;
        link.download = reviewCopy.fileName;
        link.rel = 'noopener';
        document.body.appendChild(link);
        link.click();
        link.remove();
        addToast('Manuscript PDF Downloaded', `${reviewCopy.fileName} downloaded.`, 'info');
        return;
      }
      addToast(
        'Anonymized PDF Unavailable',
        `${reviewCopy.fileName} is not available pending Chair review. The original manuscript is never shown to reviewers.`,
        'warning'
      );
      return;
    }

    downloadPdfReport(
      displayFileName,
      `${paper.id}: ${paper.title}`,
      `${activeConference.acronym} ${activeConference.year} | ${reviewFormConfig.model}`,
      ['Field', 'Manuscript Metadata'],
      [
        ['Conference', `${activeConference.acronym} ${activeConference.year}`],
        ['Track / Type', `${paper.track} (${paper.type})`],
        ['Review Policy', reviewFormConfig.model],
        [
          'Authors',
          reviewFormConfig.model === 'double-blind'
            ? '[Hidden under double-blind policy]'
            : paper.authors.map((a) => `${a.name} (${a.affiliation})`).join(', '),
        ],
        ['Keywords', paper.keywords.join(', ')],
        ['Abstract', displayAbstract],
      ]
    );
    addToast('Manuscript PDF Downloaded', `${displayFileName} downloaded.`, 'info');
  };

  const isSingleBlind = reviewFormConfig.model !== 'double-blind';

  return (
    <div className="flex flex-col gap-6 max-w-[1400px] mx-auto w-full pb-12">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-2 text-[12px] font-medium text-[#737685]">
        <Link to="/reviewer/assigned" className="hover:text-[#0045b7] flex items-center gap-1">
          <span className="material-symbols-outlined text-[16px]">article</span>
          <span>Assigned papers</span>
        </Link>
        <span>/</span>
        <span className="font-mono text-[#17233D]">{paper.id}</span>
        <span>/</span>
        <span className="text-[#0045b7] font-semibold">Manuscript &amp; AI Synthesis</span>
      </nav>

      {/* Header Section */}
      <section className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 pt-1">
        <div className="flex flex-col gap-1.5 max-w-4xl">
          <h1 className="font-serif text-[24px] md:text-[32px] font-bold text-[#17233D] tracking-tight leading-snug">
            {paper.title}
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#737685]">
            <span className="font-semibold text-[#17233D]">Paper ID: {paper.id}</span>
            <span className="w-1 h-1 rounded-full bg-[#c3c6d6]" />
            <span>Track: {paper.track}</span>
            <span className="w-1 h-1 rounded-full bg-[#c3c6d6]" />
            <span>{paper.type}</span>
            <span className="w-1 h-1 rounded-full bg-[#c3c6d6]" />
            <span className="text-[#0045b7] font-medium">
              Cycle: {activeConference.acronym} {activeConference.year}
            </span>
          </div>
          {isSingleBlind && (
            <p className="text-[12px] text-[#434653] mt-1">
              <strong>Authors (Single-Blind):</strong>{' '}
              {paper.authors.map((a) => `${a.name} (${a.affiliation})`).join(', ')}
            </p>
          )}
        </div>

        {/* Blind Review Badge */}
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#e6e8ea] text-[#434653] self-start shadow-sm shrink-0">
          <span className="material-symbols-outlined text-[16px] text-[#737685]">
            {isSingleBlind ? 'visibility' : 'lock'}
          </span>
          <span className="text-[11px] font-semibold tracking-wide">
            {isSingleBlind
              ? 'Single-blind review (authors visible)'
              : 'Authors hidden - double-blind review'}
          </span>
        </div>
      </section>

      {/* 5-Col / 7-Col Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Manuscript Details */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          <div className="bg-white rounded-xl border border-[#E3E7EC] p-6 shadow-sm flex flex-col gap-5">
            <div className="flex items-center justify-between pb-2 border-b border-[#E3E7EC]">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[#0045b7] text-[20px]">
                  description
                </span>
                <h2 className="font-serif text-[18px] font-bold text-[#17233D]">
                  Manuscript Overview
                </h2>
              </div>
              <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#d1dcff] text-[#0045b7]">
                Version {displayVersion}
              </span>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#737685]">
                Indexed Keywords
              </span>
              <div className="flex flex-wrap gap-1.5">
                {paper.keywords.map((kw) => (
                  <span
                    key={kw}
                    className="px-2.5 py-1 rounded-lg bg-[#f2f4f6] text-[#434653] text-[12px] font-medium"
                  >
                    {kw}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2 bg-[#f8f9fb] p-4 rounded-lg border border-[#E3E7EC]">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-bold text-[#17233D]">Abstract</h3>
                <span className="text-[11px] text-[#737685] font-mono">
                  {displayAbstract.split(/\s+/).length} words
                </span>
              </div>
              <p className="text-[13px] text-[#191c1e] leading-relaxed">{displayAbstract}</p>
            </div>

            {isDoubleBlind && (
              <div className="flex flex-col gap-1.5 bg-[#eef6ee] p-3 rounded-lg border border-[#cfe6cf]">
                <span className="text-[12px] font-bold text-[#15803D]">
                  Anonymized review copy (generated automatically)
                </span>
                <span className="text-[12px] text-[#434653]">
                  Removed before you received it: {reviewCopy.redactedItems.join(', ')}.
                </span>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 py-1">
              <div className="p-2.5 rounded-lg bg-[#f2f4f6] flex flex-col border border-[#E3E7EC]">
                <span className="text-[11px] text-[#737685]">Document</span>
                <span className="text-[12px] font-bold text-[#17233D] truncate" title={displayFileName}>
                  {displayFileName}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[#f2f4f6] flex flex-col border border-[#E3E7EC]">
                <span className="text-[11px] text-[#737685]">File Size</span>
                <span className="text-[12px] font-bold text-[#17233D]">
                  {formatFileSize(displaySize ?? mainFile.size)}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[#f2f4f6] flex flex-col border border-[#E3E7EC]">
                <span className="text-[11px] text-[#737685]">Track</span>
                <span className="text-[12px] font-bold text-[#17233D] truncate">
                  {paper.track}
                </span>
              </div>
            </div>

            {isDoubleBlind && !hasReviewFile && (
              <div className="flex items-start gap-2 bg-[#FEF3C7]/70 border border-[#f59e0b]/40 p-3 rounded-lg text-[12px] text-[#92400e]">
                <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">info</span>
                <span>
                  The anonymized review PDF ({reviewCopy.fileName}) is not available pending Chair review. The original
                  manuscript is never shown to reviewers.
                </span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={isDoubleBlind && !hasReviewFile}
                className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#e6e8ea] text-[#191c1e] hover:bg-[#d1dcff]/60 transition-all text-[13px] font-medium shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span className="material-symbols-outlined text-[18px] text-[#737685]">
                  download
                </span>
                <span>Download PDF</span>
              </button>
              {isDoubleBlind && hasReviewFile && (
                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#e6e8ea] text-[#191c1e] hover:bg-[#d1dcff]/60 transition-all text-[13px] font-medium shadow-sm cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px] text-[#737685]">visibility</span>
                  <span>Preview PDF</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleRegenerateAI}
                disabled={isProcessingAI}
                className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#2F5FD0] text-white hover:bg-[#244DB0] transition-all text-[13px] font-semibold shadow-sm cursor-pointer disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[18px]">
                  {isProcessingAI ? 'refresh' : 'auto_awesome'}
                </span>
                <span>{isProcessingAI ? 'Synthesising...' : 'Summarise with AI'}</span>
              </button>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#f2f4f6] border border-[#E3E7EC] flex items-start gap-3">
            <span className="material-symbols-outlined text-[#525e7b] text-[20px] mt-0.5">
              schedule
            </span>
            <div className="flex flex-col gap-0.5">
              <span className="text-[13px] font-semibold text-[#17233D]">
                Assigned Review Milestone
              </span>
              <p className="text-[12px] text-[#737685] leading-relaxed">
                Scores and qualitative remarks are due by{' '}
                <strong>{activeConference.cfp?.deadlines?.review || '2026-12-05'}</strong>.
              </p>
            </div>
          </div>
        </div>

        {/* Right Column: AI Manuscript Synthesis */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          <div className="bg-[#d1dcff]/40 border border-[#2f5fd0]/20 rounded-xl p-6 shadow-sm flex flex-col gap-4 relative overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#2f5fd0] text-white flex items-center justify-center shadow-sm">
                  <span className="material-symbols-outlined text-[18px]">auto_awesome</span>
                </div>
                <div>
                  <h2 className="font-serif text-[18px] font-bold text-[#17233D]">
                    AI Manuscript Synthesis
                  </h2>
                  <p className="text-[11px] text-[#0045b7] font-semibold uppercase tracking-wider">
                    Structured Technical Extraction
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate(`/reviewer/papers/${paper.id}/review`)}
                className="px-4 py-2 rounded-lg bg-[#2F5FD0] hover:bg-[#244DB0] text-white text-[13px] font-semibold shadow-sm cursor-pointer inline-flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[18px]">rate_review</span>
                <span>Proceed to Review Form</span>
              </button>
            </div>

            {summaryVisible && (
              <div className="grid grid-cols-1 gap-3">
                <div className="bg-white rounded-xl p-4 border border-[#E3E7EC]">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#0045b7] mb-1">
                    1. Core Problem &amp; Motivation
                  </p>
                  <p className="text-[13px] text-[#191c1e] leading-relaxed">
                    {aiSummary.problem}
                  </p>
                </div>

                <div className="bg-white rounded-xl p-4 border border-[#E3E7EC]">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#0045b7] mb-1">
                    2. Methodology &amp; Architecture
                  </p>
                  <p className="text-[13px] text-[#191c1e] leading-relaxed">
                    {aiSummary.method}
                  </p>
                </div>

                <div className="bg-white rounded-xl p-4 border border-[#E3E7EC]">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#15803D] mb-1">
                    3. Empirical Results &amp; Evaluation
                  </p>
                  <p className="text-[13px] text-[#191c1e] leading-relaxed">
                    {aiSummary.results}
                  </p>
                </div>

                <div className="bg-white rounded-xl p-4 border border-[#E3E7EC]">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#B45309] mb-1">
                    4. Notable Limitations &amp; Overall Impression
                  </p>
                  <p className="text-[13px] text-[#191c1e] leading-relaxed mb-2">
                    {aiSummary.limitations}
                  </p>
                  <p className="text-[12px] text-[#434653] italic">
                    {aiSummary.overallImpression}
                  </p>
                </div>

                <div className="p-3.5 rounded-lg bg-[#FEF3C7]/70 border border-[#f59e0b]/40 flex items-start gap-2 text-[12px] text-[#92400e]">
                  <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">
                    info
                  </span>
                  <span>
                    <strong>AI Advisory Disclaimer:</strong> {aiSummary.disclaimer}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {previewOpen && hasReviewFile && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Anonymized review PDF preview"
          onClick={() => setPreviewOpen(false)}
        >
          <div
            className="bg-white rounded-xl shadow-xl w-full max-w-5xl h-[85vh] flex flex-col overflow-hidden"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#E3E7EC]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-[#0045b7]">visibility</span>
                <h2 className="font-serif text-[16px] font-bold text-[#17233D] truncate">
                  Anonymized review copy &mdash; {reviewCopy.fileName}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                aria-label="Close preview"
                className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[#434653] hover:bg-[#e6e8ea] cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <iframe
              title={`Anonymized review PDF preview: ${reviewCopy.fileName}`}
              src={reviewPdf?.objectUrl ?? serverReviewFileUrl}
              className="flex-1 w-full bg-[#525659]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
