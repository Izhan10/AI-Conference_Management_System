import React from 'react';
import { getReviewVersion } from '../../services/anonymizer';
import { useParams, useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { downloadSamplePdf } from '../../services/mockFiles';
import { getOriginalPdf } from '../../services/reviewPdfStore';

export const ChairPaperDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { papers, reviews, assignments, committee, activeConferenceId } = useApp();

  const paper = papers.find((p) => p.id === id && p.conferenceId === activeConferenceId);

  if (!paper) {
    return (
      <div className="rounded-lg bg-surface-container-lowest p-space-xl text-center space-y-3">
        <p className="font-title-md text-on-surface">Manuscript not found.</p>
        <button
          type="button"
          onClick={() => navigate('/chair/papers')}
          className="h-9 px-4 rounded bg-primary text-on-primary font-label-md cursor-pointer"
        >
          Back to Papers
        </button>
      </div>
    );
  }

  const paperReviews = reviews.filter((r) => r.paperId === paper.id && !r.isDraft);
  const paperAssignments = assignments.filter((a) => a.paperId === paper.id);
  const scores = paperReviews.map((r) => r.overallScore);
  const hasDisagreement = scores.length >= 2 && Math.max(...scores) - Math.min(...scores) >= 2;

  const reviewVersion = getReviewVersion(paper);

  const handleDownloadPdf = () => {
    const currentFile = paper.files[paper.files.length - 1];
    const fileName = currentFile?.name || `${paper.id}_manuscript.pdf`;
    const storedOriginal = currentFile
      ? getOriginalPdf(paper.id, currentFile.version || 1)
      : undefined;
    if (storedOriginal) {
      const link = document.createElement('a');
      link.href = storedOriginal.objectUrl;
      link.download = fileName;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      return;
    }
    downloadSamplePdf(fileName, paper.title);
  };

  return (
    <div className="space-y-space-xl">
      <div>
        <button
          type="button"
          onClick={() => navigate('/chair/papers')}
          className="inline-flex items-center gap-1 font-label-md text-secondary hover:text-primary mb-2 cursor-pointer"
        >
          <span className="material-symbols-outlined text-[16px]">arrow_back</span>
          <span>Back to Papers</span>
        </button>

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="font-code-sm bg-secondary-container text-on-secondary-container px-2 py-0.5 rounded font-semibold">
                {paper.id}
              </span>
              <span className="font-label-sm bg-primary text-on-primary px-2 py-0.5 rounded uppercase font-semibold">
                {paper.status}
              </span>
              <span className="font-body-sm text-secondary">{paper.type}</span>
            </div>
            <h1 className="font-headline-lg text-headline-lg text-on-surface">{paper.title}</h1>
            <p className="font-body-md text-secondary mt-1">
              Track: <strong className="text-on-surface">{paper.track}</strong> &middot; Submitted{' '}
              {new Date(paper.submittedAt).toLocaleDateString()}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-space-sm shrink-0">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 text-on-surface font-label-md hover:bg-surface-container-low cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">download</span>
              <span>Download PDF</span>
            </button>
            <button
              type="button"
              onClick={() => navigate(`/chair/decisions?paper=${paper.id}`)}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded bg-primary text-on-primary font-label-md hover:bg-primary-container cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">gavel</span>
              <span>Record Decision</span>
            </button>
          </div>
        </div>
      </div>

      {hasDisagreement && (
        <div className="rounded-lg bg-error-container/50 border border-error/30 p-space-md flex items-start justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <span className="material-symbols-outlined text-error text-[20px] mt-0.5">warning</span>
            <div>
              <p className="font-title-md text-on-surface">
                Score Disagreement Detected ({Math.min(...scores)}/5 to {Math.max(...scores)}/5)
              </p>
              <p className="font-body-sm text-on-surface-variant">
                Reviewer divergence exceeds 2.0 points. Arbitrate in Decisions Cockpit before releasing notification.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate(`/chair/decisions?paper=${paper.id}`)}
            className="h-8 px-3 rounded bg-primary text-on-primary font-label-md shrink-0 cursor-pointer"
          >
            Arbitrate
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-xl items-start">
        <div className="lg:col-span-8 space-y-space-lg">
          <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-2">
            <h2 className="font-headline-sm text-on-surface">Files</h2>
            <p className="font-body-sm text-on-surface-variant">
              Original manuscript (Chair only): <strong>{paper.files[paper.files.length - 1]?.name || 'not available'}</strong>
            </p>
            <p className="font-body-sm text-on-surface-variant">
              Anonymized review copy (shown to reviewers): <strong>{reviewVersion.fileName}</strong>
              {reviewVersion.size ? ` (${Math.max(1, Math.round(reviewVersion.size / 1024))} KB)` : ''}
            </p>
            {reviewVersion.authorBlockFound === false && (
              <div
                role="alert"
                className="rounded-lg bg-error-container/50 border border-error/30 p-3 flex items-start gap-2"
              >
                <span className="material-symbols-outlined text-error text-[20px] shrink-0">warning</span>
                <p className="font-body-sm font-semibold text-on-surface">
                  {reviewVersion.warning || 'Author block not found, check manually'}
                </p>
              </div>
            )}
          </div>

          <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-4">
            <h2 className="font-headline-sm text-on-surface">Manuscript Abstract</h2>
            <p className="font-body-md text-on-surface-variant leading-relaxed whitespace-pre-wrap">
              {paper.abstract}
            </p>
            <div>
              <span className="font-label-sm text-secondary uppercase block mb-1.5">Keywords</span>
              <div className="flex flex-wrap gap-1.5">
                {paper.keywords.map((kw) => (
                  <span
                    key={kw}
                    className="px-2.5 py-0.5 rounded bg-surface-container-low text-on-surface font-label-sm"
                  >
                    {kw}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-4">
            <div className="flex items-center justify-between border-b border-surface-container-low pb-3">
              <h2 className="font-headline-sm text-on-surface">
                Submitted Peer Reviews ({paperReviews.length})
              </h2>
              <span className="font-code-sm text-secondary">Chair Confidential View</span>
            </div>

            {paperReviews.length === 0 ? (
              <p className="font-body-md text-secondary italic py-4">
                No finalized reviews submitted yet.
              </p>
            ) : (
              <div className="space-y-4">
                {paperReviews.map((rev, idx) => (
                  <div key={rev.id} className="p-space-md rounded-lg bg-surface-container-low space-y-3">
                    <div className="flex items-center justify-between border-b border-surface-container-high pb-2">
                      <div>
                        <span className="font-title-md text-on-surface">
                          Reviewer #{idx + 1} ({rev.reviewerName})
                        </span>
                        <span className="font-code-sm text-secondary ml-2">
                          Confidence: {rev.confidenceScore}/5
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-code-sm font-bold text-primary">
                          Score: {rev.overallScore}/5
                        </span>
                        <span className="px-2 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label-sm font-semibold">
                          {rev.recommendation}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      {Object.entries(rev.scores).map(([k, val]) => (
                        <div key={k} className="p-2 rounded bg-surface-container-lowest">
                          <span className="font-label-sm text-secondary block truncate">{k}</span>
                          <span className="font-title-md text-on-surface">{val}/5</span>
                        </div>
                      ))}
                    </div>

                    <div>
                      <span className="font-label-sm text-secondary uppercase block mb-1">
                        Comments for Authors
                      </span>
                      <p className="font-body-md text-on-surface bg-surface-container-lowest p-3 rounded">
                        {rev.commentsForAuthors}
                      </p>
                    </div>

                    {rev.confidentialCommentsForChair && (
                      <div className="p-3 rounded bg-error-container/40 text-on-error-container">
                        <span className="font-label-sm uppercase font-semibold block mb-0.5">
                          Confidential Comments for Chair
                        </span>
                        <p className="font-body-md">{rev.confidentialCommentsForChair}</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 space-y-space-lg">
          <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-lg space-y-3">
            <h3 className="font-title-md text-on-surface">Authors &amp; Affiliations</h3>
            <div className="space-y-2">
              {paper.authors.map((a, i) => (
                <div key={i} className="p-2.5 rounded bg-surface-container-low text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-title-md text-on-surface">{a.name}</span>
                    {a.isCorresponding && (
                      <span className="px-1.5 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label-sm">
                        Corresponding
                      </span>
                    )}
                  </div>
                  <p className="text-secondary mt-0.5">{a.affiliation}</p>
                  <p className="font-code-sm text-secondary">{a.email}</p>
                </div>
              ))}
            </div>
            <div className="pt-2 border-t border-surface-container-low">
              <span className="font-label-sm text-secondary uppercase block mb-1">Declared COIs</span>
              <div className="flex flex-wrap gap-1">
                {paper.coiList.map((c) => (
                  <span key={c} className="px-2 py-0.5 rounded bg-error-container/50 text-on-error-container text-xs">
                    {c}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-lg space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-title-md text-on-surface">Assigned Reviewers</h3>
              <button
                type="button"
                onClick={() => navigate(`/chair/assignment?paper=${paper.id}`)}
                className="font-label-md text-primary hover:underline cursor-pointer"
              >
                Manage
              </button>
            </div>
            {paperAssignments.length === 0 ? (
              <p className="font-body-sm text-secondary italic">None assigned yet.</p>
            ) : (
              <div className="space-y-2">
                {paperAssignments.map((asgn) => {
                  const rev = committee.find((c) => c.userId === asgn.reviewerId || c.id === asgn.reviewerId);
                  return (
                    <div
                      key={asgn.id}
                      className="p-2.5 rounded bg-surface-container-low flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-title-md text-on-surface">{rev?.name || asgn.reviewerId}</p>
                        <p className="font-body-sm text-secondary">{rev?.affiliation || 'PC Member'}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label-sm">
                        {asgn.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-lg space-y-3">
            <h3 className="font-title-md text-on-surface">Version History</h3>
            <div className="space-y-2">
              {paper.versionHistory.map((vh, i) => (
                <div key={i} className="p-2.5 rounded bg-surface-container-low text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-code-sm font-bold text-primary">
                      v{vh.version} &middot; {vh.status}
                    </span>
                    <span className="font-body-sm text-secondary">
                      {new Date(vh.timestamp).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="font-body-sm text-on-surface-variant mt-0.5">{vh.note}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
