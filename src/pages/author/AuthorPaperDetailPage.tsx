import React from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { PaperStatus } from '../../types';
import { getReviewVersion } from '../../services/anonymizer';

export const AuthorPaperDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { papers, reviews, reviewFormConfig, activeConference, coAuthorInvitations, getSubmissionUpdateWindow } = useApp();

  const paper =
    papers.find((p) => p.id === id && p.conferenceId === activeConference.id) ||
    (!id ? papers.find((p) => p.conferenceId === activeConference.id) : undefined);
  if (!paper) {
    return (
      <div className="card space-y-3">
        <h2>Paper not found</h2>
        <button type="button" className="btn s" onClick={() => navigate('/author/dashboard')}>
          &larr; Back to My papers
        </button>
      </div>
    );
  }

  const paperReviews = reviews.filter((r) => r.paperId === paper.id && !r.isDraft);

  const stageSteps = ['Submitted', 'Under review', 'Decision', 'Camera ready', 'Published'];
  const getStepIndex = (status: PaperStatus) => {
    if (status === 'Submitted') return 1;
    if (status === 'Under Review') return 2;
    if (status === 'Revision Required' || status === 'Accepted' || status === 'Rejected') return 3;
    if (status === 'Camera Ready') return 4;
    if (status === 'Published') return 5;
    return 1;
  };

  const activeStepCount = getStepIndex(paper.status);
  const updateWindow = getSubmissionUpdateWindow(paper.id);
  const canShowUpdateNotice = paper.status === 'Submitted' || paper.status === 'Under Review';
  const isPendingCoAuthor = (email: string) =>
    coAuthorInvitations.some(
      (inv) =>
        inv.paperId === paper.id && inv.status === 'Pending' && inv.email.toLowerCase() === email.toLowerCase()
    );

  const getPillClass = (status: PaperStatus) => {
    if (status === 'Accepted' || status === 'Camera Ready' || status === 'Published') return 'pill ok';
    if (status === 'Rejected') return 'pill er';
    return 'pill wn';
  };

  return (
    <div className="space-y-4">
      <button type="button" className="back" onClick={() => navigate('/author/dashboard')}>
        &larr; My papers
      </button>

      <div className="row items-center justify-between" style={{ marginTop: '6px' }}>
        <h1 style={{ flex: 4 }}>{paper.title}</h1>
        <span className={getPillClass(paper.status)} style={{ flex: 'none' }}>
          {paper.status}
        </span>
      </div>

      <div className="mut">
        {paper.id} &middot; {paper.track} &middot; {paper.type}
      </div>

      {/* 5-Stage Lifecycle Stepper */}
      <div className="steps">
        {stageSteps.map((label, idx) => (
          <div key={label} className={idx < activeStepCount ? 'on' : ''}>
            {label}
          </div>
        ))}
      </div>

      {/* Required Action Callouts */}
      {paper.status === 'Revision Required' && (
        <div className="alert flex flex-wrap items-center justify-between gap-2">
          <span>Required action: Upload a revised version before the revision cutoff.</span>
          <button
            type="button"
            className="btn s"
            onClick={() => navigate(`/author/papers/${paper.id}/revise`)}
          >
            Submit revised version
          </button>
        </div>
      )}

      {canShowUpdateNotice &&
        (updateWindow.open ? (
          <div className="alert g flex flex-wrap items-center justify-between gap-2">
            <span>
              You can still update this submission until <b>{updateWindow.deadline || 'the submission deadline'}</b>.
            </span>
            <button
              type="button"
              className="btn s"
              onClick={() => navigate(`/author/papers/${paper.id}/update`)}
            >
              Update submission
            </button>
          </div>
        ) : (
          <div className="alert">Updates are closed. {updateWindow.reason}</div>
        ))}

      {paper.status === 'Accepted' && (
        <div className="alert g flex flex-wrap items-center justify-between gap-2">
          <span>
            Paper accepted! Camera-ready upload is open.
          </span>
          <button
            type="button"
            className="btn s"
            onClick={() => navigate(`/author/papers/${paper.id}/camera-ready`)}
          >
            Upload camera-ready
          </button>
        </div>
      )}

      {/* Abstract & File Card */}
      <div className="card space-y-2">
        <h2>Manuscript summary</h2>
        <p className="text-[13px] text-[#434653] leading-relaxed">{paper.abstract}</p>
        <div className="kv pt-2">
          <b>Manuscript file</b>
          <span>
            {paper.files[paper.files.length - 1]?.name || 'manuscript.pdf'} (v
            {paper.files[paper.files.length - 1]?.version || paper.versionHistory.length || 1})
          </span>
          <b>Authors</b>
          <span>
            {paper.authors
              .map(
                (a) =>
                  `${a.name} (${a.affiliation})${isPendingCoAuthor(a.email) ? ' - invitation sent, not registered yet' : ''}`
              )
              .join(', ')}
          </span>
          {reviewFormConfig.model === 'double-blind' && (
            <>
              <b>Review copy</b>
              <span>{getReviewVersion(paper).fileName} (anonymized automatically, shown to reviewers)</span>
            </>
          )}
          <b>Keywords</b>
          <span>{paper.keywords.join(', ') || 'None listed'}</span>
        </div>
      </div>

      {/* Reviews & Decision Card (Strict Double-Blind & Confidential Comments Hidden) */}
      <div className="card space-y-3">
        <h2>Reviews and decision</h2>
        {paperReviews.length === 0 ? (
          <p className="mut">
            Reviews have not yet been finalized or released by the Program Chair.
          </p>
        ) : (
          <div className="space-y-3">
            {paperReviews.map((rev, idx) => {
              const recLabel =
                rev.recommendation ||
                (rev.overallScore >= 4
                  ? 'Accept'
                  : rev.overallScore === 3
                  ? 'Weak Accept'
                  : 'Weak Reject');
              return (
                <div key={rev.id} className="pt-2 border-t border-[#E3E7EC] first:border-t-0 first:pt-0">
                  <p className="m-0">
                    <b>
                      Reviewer {idx + 1} &middot; {recLabel} ({rev.overallScore}/5)
                    </b>
                  </p>
                  <p className="mut mt-1">{rev.commentsForAuthors}</p>
                </div>
              );
            })}
          </div>
        )}

        <div className="pt-2 border-t border-[#E3E7EC]">
          <p>
            <b>Decision:</b>{' '}
            <span className={getPillClass(paper.status)}>
              {paper.decision?.recommendation || paper.status}
            </span>
          </p>
          {paper.decision?.chairNotes && <p className="mut">{paper.decision.chairNotes}</p>}
          <p className="mut text-[11px]">
            Reviewer identities follow the conference blind review model ({reviewFormConfig.model}). Confidential comments to the Chair are never shown here.
          </p>
        </div>
      </div>
    </div>
  );
};
