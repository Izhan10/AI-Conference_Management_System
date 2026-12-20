import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { exportToCsv, downloadPdfReport } from '../../services/mockFiles';

export const ChairDashboardPage: React.FC = () => {
  const {
    papers,
    reviews,
    assignments,
    assignmentConstraints,
    committee,
    activityFeed,
    activeConference,
    activeConferenceId,
    addToast,
  } = useApp();
  const navigate = useNavigate();

  const [exportsMenuOpen, setExportsMenuOpen] = useState(false);
  const exportsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (exportsRef.current && !exportsRef.current.contains(e.target as Node)) {
        setExportsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const displayPapers = papers.filter((p) => p.conferenceId === activeConferenceId);

  const totalSubmissions = displayPapers.length;
  const paperIds = new Set(displayPapers.map((p) => p.id));
  const confAssignments = assignments.filter((a) => paperIds.has(a.paperId));
  const confReviews = reviews.filter((r) => paperIds.has(r.paperId) && !r.isDraft);

  const requiredTotal = Math.max(
    confAssignments.length,
    totalSubmissions * assignmentConstraints.reviewersPerPaper
  );
  const reviewPct = requiredTotal > 0 ? Math.min(100, Math.round((confReviews.length / requiredTotal) * 100)) : 0;

  const deficitPapers = displayPapers.filter((p) => {
    const assignedCount = confAssignments.filter((a) => a.paperId === p.id).length;
    return assignedCount < assignmentConstraints.reviewersPerPaper;
  });

  const acceptedPapers = displayPapers.filter(
    (p) => p.status === 'Accepted' || p.status === 'Camera Ready' || p.status === 'Published'
  ).length;
  const rejectedPapers = displayPapers.filter((p) => p.status === 'Rejected').length;
  const decidedCount = acceptedPapers + rejectedPapers;

  const divergentPapers = displayPapers.filter((p) => {
    const pRevs = confReviews.filter((r) => r.paperId === p.id);
    if (pRevs.length < 2) return false;
    const sc = pRevs.map((r) => r.overallScore);
    return Math.max(...sc) - Math.min(...sc) >= 2;
  });

  const confCommittee = committee.filter((c) => c.conferenceId === activeConferenceId);
  const activeReviewers = confCommittee.filter((c) => c.status === 'Active');
  const pendingInvites = confCommittee.filter((c) => c.status === 'Invited');
  const confActivity = activityFeed.filter((evt) => evt.conferenceId === activeConferenceId);

  const trackMap: Record<string, number> = {};
  displayPapers.forEach((p) => {
    trackMap[p.track] = (trackMap[p.track] || 0) + 1;
  });

  const handleExportCsv = () => {
    exportToCsv(
      `${activeConference.acronym.replace(/\s+/g, '_')}_summary_${Date.now()}.csv`,
      ['Paper ID', 'Title', 'Track', 'Status', 'Reviews Filed', 'Decision'],
      displayPapers.map((p) => [
        p.id,
        p.title,
        p.track,
        p.status,
        confReviews.filter((r) => r.paperId === p.id).length,
        p.decision?.recommendation || 'Pending',
      ])
    );
    setExportsMenuOpen(false);
    addToast('Summary Exported', 'Conference summary CSV downloaded.', 'success');
  };

  const handleDownloadBriefingPdf = () => {
    downloadPdfReport(
      `${activeConference.acronym.replace(/\s+/g, '_')}_Chair_Briefing.pdf`,
      `${activeConference.acronym} ${activeConference.year} — Chair Briefing`,
      `${activeConference.name} | Status: ${activeConference.status}`,
      ['Paper ID', 'Track', 'Status', 'Reviews', 'Decision'],
      displayPapers.map((p) => [
        p.id,
        p.track,
        p.status,
        `${confReviews.filter((r) => r.paperId === p.id).length}/${assignmentConstraints.reviewersPerPaper}`,
        p.decision?.recommendation || 'Pending',
      ])
    );
    setExportsMenuOpen(false);
    addToast('Chair Briefing Ready', 'PDF executive briefing downloaded.', 'success');
  };

  return (
    <div className="space-y-space-xl">
      {/* Header matching original dashboard.html */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md pb-space-md">
        <div>
          <div className="flex items-center gap-space-sm mb-1">
            <span className="font-label-sm text-label-sm text-secondary uppercase tracking-wider font-semibold">
              Conference Operations / Dashboard
            </span>
            <span className="font-label-sm text-label-sm bg-tertiary-container text-on-tertiary-container px-2 py-0.5 rounded font-semibold uppercase tracking-wider">
              {activeConference.status === 'Active' ? 'Live Track' : activeConference.status}
            </span>
          </div>
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
            Conference Overview
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Real-time lifecycle progress, critical milestones, and pending editorial actions for{' '}
            <strong className="text-on-surface font-semibold">
              {activeConference.acronym} {activeConference.year}
            </strong>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm shrink-0">
          <button
            type="button"
            onClick={() => navigate('/requests/new')}
            className="inline-flex items-center gap-1.5 h-9 px-space-md rounded bg-surface-container-lowest border border-outline-variant/50 text-on-surface font-label-md text-label-md hover:bg-surface-container-low transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">add_box</span>
            <span>Propose Conference</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/chair/papers')}
            className="inline-flex items-center gap-1.5 h-9 px-space-md rounded bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container transition-colors shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">article</span>
            <span>Manage Submissions</span>
          </button>

          <div className="relative" ref={exportsRef}>
            <button
              type="button"
              onClick={() => setExportsMenuOpen((o) => !o)}
              className="inline-flex items-center justify-center w-9 h-9 rounded bg-surface-container-lowest border border-outline-variant/40 text-on-surface-variant hover:bg-surface-container-low transition-colors cursor-pointer"
              aria-label="Conference Exports"
            >
              <span className="material-symbols-outlined text-[20px]">more_horiz</span>
            </button>

            {exportsMenuOpen && (
              <div className="absolute right-0 mt-2 w-64 rounded-lg bg-white border border-[#E3E7EC] shadow-[0_4px_16px_-2px_rgba(23,35,61,0.12)] py-1.5 z-50">
                <div className="px-space-md py-1 border-b border-[#E3E7EC] mb-1">
                  <span className="font-label-sm text-label-sm text-secondary uppercase tracking-wider">
                    Conference Exports
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="w-full text-left flex items-center gap-space-sm px-space-md py-2 font-body-md text-body-md text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-secondary text-[18px]">table_view</span>
                  <span>Export Summary Report (.csv)</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadBriefingPdf}
                  className="w-full text-left flex items-center gap-space-sm px-space-md py-2 font-body-md text-body-md text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-secondary text-[18px]">picture_as_pdf</span>
                  <span>Download Chair Briefing PDF</span>
                </button>
                <div className="my-1 border-t border-surface-container-low" />
                <button
                  type="button"
                  onClick={() => {
                    setExportsMenuOpen(false);
                    navigate('/chair/reports');
                  }}
                  className="w-full text-left flex items-center gap-space-sm px-space-md py-2 font-body-md text-body-md text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-secondary text-[18px]">inventory_2</span>
                  <span>Open Full Reports Console</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4 Primary KPI Cards matching original dashboard.html */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter">
        <div
          onClick={() => navigate('/chair/papers')}
          className="rounded-lg bg-surface-container-lowest p-space-lg flex flex-col justify-between shadow-sm hover:shadow-md transition-shadow cursor-pointer"
        >
          <div>
            <div className="flex items-center justify-between mb-space-sm">
              <span className="font-label-md text-label-md text-secondary font-medium uppercase tracking-wide">
                Submissions
              </span>
              <span className="material-symbols-outlined text-secondary text-[18px]">upload_file</span>
            </div>
            <div className="font-headline-lg text-headline-lg text-on-surface font-semibold tracking-tight">
              {totalSubmissions}
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
              {displayPapers.length} active manuscripts &middot; {Object.keys(trackMap).length} tracks
            </p>
          </div>
          <div className="pt-space-md mt-space-md flex items-center justify-between border-t border-surface-container-low">
            <span className="font-code-sm text-code-sm text-secondary bg-surface-container-low px-1.5 py-0.5 rounded">
              All Tracks
            </span>
            <span className="inline-flex items-center font-label-md text-label-md text-primary font-medium">
              View details
              <span className="material-symbols-outlined text-[16px] ml-0.5">arrow_forward</span>
            </span>
          </div>
        </div>

        <div
          onClick={() => navigate('/chair/review-settings')}
          className="rounded-lg bg-surface-container-lowest p-space-lg flex flex-col justify-between shadow-sm hover:shadow-md transition-shadow cursor-pointer"
        >
          <div>
            <div className="flex items-center justify-between mb-space-sm">
              <span className="font-label-md text-label-md text-secondary font-medium uppercase tracking-wide">
                Reviews Completed
              </span>
              <span className="material-symbols-outlined text-secondary text-[18px]">rate_review</span>
            </div>
            <div className="font-headline-lg text-headline-lg text-on-surface font-semibold tracking-tight">
              {confReviews.length}{' '}
              <span className="text-secondary font-normal text-headline-sm">/ {requiredTotal}</span>
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
              {reviewPct}% overall completion &middot; {Math.max(0, requiredTotal - confReviews.length)} pending
            </p>
          </div>
          <div className="pt-space-md mt-space-md flex items-center justify-between border-t border-surface-container-low">
            <div className="w-24 bg-surface-container-high h-1.5 rounded-full overflow-hidden">
              <div className="bg-primary h-full rounded-full" style={{ width: `${reviewPct}%` }} />
            </div>
            <span className="inline-flex items-center font-label-md text-label-md text-primary font-medium">
              View details
              <span className="material-symbols-outlined text-[16px] ml-0.5">arrow_forward</span>
            </span>
          </div>
        </div>

        <div
          onClick={() => navigate('/chair/assignment')}
          className="rounded-lg bg-surface-container-lowest p-space-lg flex flex-col justify-between shadow-sm hover:shadow-md transition-shadow relative overflow-hidden cursor-pointer"
        >
          <div>
            <div className="flex items-center justify-between mb-space-sm">
              <span className="font-label-md text-label-md text-secondary font-medium uppercase tracking-wide">
                Pending Assignments
              </span>
              <span className="material-symbols-outlined text-error text-[18px]">error_outline</span>
            </div>
            <div className="font-headline-lg text-headline-lg text-on-surface font-semibold tracking-tight">
              {deficitPapers.length}
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
              Papers with &lt; {assignmentConstraints.reviewersPerPaper} assigned reviewers
            </p>
          </div>
          <div className="pt-space-md mt-space-md flex items-center justify-between border-t border-surface-container-low">
            <span
              className={`font-label-sm text-label-sm px-2 py-0.5 rounded font-semibold uppercase tracking-wider ${
                deficitPapers.length > 0
                  ? 'bg-error-container text-on-error-container'
                  : 'bg-tertiary-container text-on-tertiary-container'
              }`}
            >
              {deficitPapers.length > 0 ? 'Action needed' : 'Fully assigned'}
            </span>
            <span className="inline-flex items-center font-label-md text-label-md text-primary font-medium">
              View details
              <span className="material-symbols-outlined text-[16px] ml-0.5">arrow_forward</span>
            </span>
          </div>
        </div>

        <div
          onClick={() => navigate('/chair/decisions')}
          className="rounded-lg bg-surface-container-lowest p-space-lg flex flex-col justify-between shadow-sm hover:shadow-md transition-shadow cursor-pointer"
        >
          <div>
            <div className="flex items-center justify-between mb-space-sm">
              <span className="font-label-md text-label-md text-secondary font-medium uppercase tracking-wide">
                Decisions Made
              </span>
              <span className="material-symbols-outlined text-secondary text-[18px]">gavel</span>
            </div>
            <div className="font-headline-lg text-headline-lg text-on-surface font-semibold tracking-tight">
              {decidedCount}{' '}
              <span className="text-secondary font-normal text-headline-sm">/ {totalSubmissions}</span>
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
              {acceptedPapers} Accepted &middot; {rejectedPapers} Rejected
            </p>
          </div>
          <div className="pt-space-md mt-space-md flex items-center justify-between border-t border-surface-container-low">
            <span className="font-body-sm text-body-sm text-secondary">
              Target: {activeConference.cfp?.deadlines.notification || '2026-12-15'}
            </span>
            <span className="inline-flex items-center font-label-md text-label-md text-primary font-medium">
              View details
              <span className="material-symbols-outlined text-[16px] ml-0.5">arrow_forward</span>
            </span>
          </div>
        </div>
      </div>

      {/* Main 12-Col Grid: Next Steps (Left 7) + Operations & Track Breakdown (Right 5) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-xl items-start">
        <div className="lg:col-span-7 flex flex-col gap-space-md">
          <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl">
            <div className="flex items-center justify-between pb-space-md mb-space-lg border-b border-surface-container-low">
              <div>
                <div className="flex items-center gap-space-sm">
                  <h2 className="font-headline-sm text-headline-sm text-on-surface">Next steps</h2>
                  <span className="font-label-sm text-label-sm bg-error-container text-on-error-container px-2 py-0.5 rounded font-semibold uppercase tracking-wider">
                    {(deficitPapers.length > 0 ? 1 : 0) + (divergentPapers.length > 0 ? 1 : 0) + 1} actions
                  </span>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                  Key milestones requiring chair intervention
                </p>
              </div>
              <span className="font-code-sm text-code-sm text-secondary">
                {activeConference.acronym} {activeConference.year}
              </span>
            </div>

            <div className="flex flex-col gap-space-md">
              <div className="p-space-md rounded bg-surface-container-low hover:bg-surface-container transition-colors flex items-start justify-between gap-space-md">
                <div className="flex items-start gap-space-md min-w-0">
                  <div className="mt-0.5 w-6 h-6 rounded bg-surface-container-lowest flex items-center justify-center shrink-0 text-error">
                    <span className="material-symbols-outlined text-[16px]">priority_high</span>
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-title-md text-title-md text-on-surface">
                      Assign remaining reviewers ({deficitPapers.length} submissions under quota)
                    </span>
                    <span className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                      Required quota: {assignmentConstraints.reviewersPerPaper} reviewers/paper &middot; Max{' '}
                      {assignmentConstraints.maxPapersPerReviewer} per reviewer
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/chair/assignment')}
                  className="shrink-0 inline-flex items-center justify-center h-8 px-3 rounded bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container transition-colors shadow-sm cursor-pointer"
                >
                  Assign Reviewers
                </button>
              </div>

              {divergentPapers.length > 0 && (
                <div className="p-space-md rounded bg-surface-container-low hover:bg-surface-container transition-colors flex items-start justify-between gap-space-md">
                  <div className="flex items-start gap-space-md min-w-0">
                    <div className="mt-0.5 w-6 h-6 rounded bg-surface-container-lowest flex items-center justify-center shrink-0 text-error">
                      <span className="material-symbols-outlined text-[16px]">warning</span>
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="font-title-md text-title-md text-on-surface">
                        Arbitrate score disagreements ({divergentPapers.map((p) => p.id).join(', ')})
                      </span>
                      <span className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                        Spread &ge; 2.0 points between reviewers; clarify or assign tie-breaker.
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(`/chair/decisions?paper=${divergentPapers[0].id}`)}
                    className="shrink-0 inline-flex items-center justify-center h-8 px-3 rounded bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container transition-colors shadow-sm cursor-pointer"
                  >
                    Open Decisions
                  </button>
                </div>
              )}

              <div className="p-space-md rounded bg-surface-container-low hover:bg-surface-container transition-colors flex items-start justify-between gap-space-md">
                <div className="flex items-start gap-space-md min-w-0">
                  <div className="mt-0.5 w-6 h-6 rounded bg-surface-container-lowest flex items-center justify-center shrink-0 text-secondary">
                    <span className="material-symbols-outlined text-[16px]">group_add</span>
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-title-md text-title-md text-on-surface">
                      Monitor Program Committee onboarding ({activeReviewers.length} active,{' '}
                      {pendingInvites.length} invited)
                    </span>
                    <span className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                      Invite domain experts and dispatch batch review reminders.
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/chair/committee')}
                  className="shrink-0 inline-flex items-center justify-center h-8 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 text-on-surface font-label-md text-label-md hover:bg-surface-container-high transition-colors cursor-pointer"
                >
                  Committee Pool
                </button>
              </div>

              <div className="p-space-md rounded bg-surface-container-low hover:bg-surface-container transition-colors flex items-start justify-between gap-space-md">
                <div className="flex items-start gap-space-md min-w-0">
                  <div className="mt-0.5 w-6 h-6 rounded bg-surface-container-lowest flex items-center justify-center shrink-0 text-secondary">
                    <span className="material-symbols-outlined text-[16px]">event_note</span>
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-title-md text-title-md text-on-surface">
                      Finalize Sessions &amp; Publish Conference Programme
                    </span>
                    <span className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                      Resolve room &amp; presenter overlaps across parallel sessions.
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/chair/sessions')}
                  className="shrink-0 inline-flex items-center justify-center h-8 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 text-on-surface font-label-md text-label-md hover:bg-surface-container-high transition-colors cursor-pointer"
                >
                  Schedule Builder
                </button>
              </div>
            </div>
          </div>

          {/* Submissions by Track */}
          <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl">
            <div className="flex items-center justify-between mb-space-md">
              <h3 className="font-headline-sm text-headline-sm text-on-surface">Submissions by Track</h3>
              <span className="font-code-sm text-code-sm text-secondary">{displayPapers.length} Papers</span>
            </div>
            <div className="space-y-3">
              {Object.entries(trackMap).map(([track, count]) => {
                const pct = Math.round((count / Math.max(1, displayPapers.length)) * 100);
                return (
                  <div key={track} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-on-surface truncate max-w-[320px]">{track}</span>
                      <span className="font-code-sm text-secondary font-semibold tabular-nums">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full bg-surface-container-low rounded-full h-2 overflow-hidden">
                      <div className="bg-primary h-2 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column (5 cols): Recent Activity & Quick Actions */}
        <div className="lg:col-span-5 flex flex-col gap-space-md">
          <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl">
            <div className="flex items-center justify-between pb-space-md mb-space-md border-b border-surface-container-low">
              <h2 className="font-headline-sm text-headline-sm text-on-surface">Recent activity</h2>
              <button
                type="button"
                onClick={() => navigate('/chair/notifications')}
                className="font-label-md text-label-md text-primary hover:underline cursor-pointer"
              >
                Notifications
              </button>
            </div>
            <div className="space-y-3">
              {confActivity.slice(0, 5).map((evt) => (
                <div
                  key={evt.id}
                  className="p-3 rounded bg-surface-container-low/70 flex items-start gap-3"
                >
                  <span className="material-symbols-outlined text-secondary text-[18px] mt-0.5 shrink-0">
                    {evt.type === 'decision'
                      ? 'gavel'
                      : evt.type === 'review'
                      ? 'rate_review'
                      : evt.type === 'assignment'
                      ? 'assignment_ind'
                      : 'description'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-body-md text-body-md text-on-surface leading-snug">
                      {evt.description}
                    </p>
                    <p className="font-body-sm text-body-sm text-secondary mt-0.5">
                      {evt.user} &middot; {new Date(evt.timestamp).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl">
            <h3 className="font-headline-sm text-headline-sm text-on-surface mb-space-md">
              Conference Governance &amp; Deadlines
            </h3>
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between p-2.5 rounded bg-surface-container-low">
                <span className="text-secondary font-medium">Submission Cutoff</span>
                <span className="font-code-sm text-on-surface font-semibold">
                  {activeConference.cfp?.deadlines.submission || '2026-11-20'}
                </span>
              </div>
              <div className="flex justify-between p-2.5 rounded bg-surface-container-low">
                <span className="text-secondary font-medium">Reviewer Bidding Closes</span>
                <span className="font-code-sm text-on-surface font-semibold">
                  {activeConference.cfp?.deadlines.bidding || '2026-11-25'}
                </span>
              </div>
              <div className="flex justify-between p-2.5 rounded bg-surface-container-low">
                <span className="text-secondary font-medium">Peer Reviews Due</span>
                <span className="font-code-sm text-on-surface font-semibold">
                  {activeConference.cfp?.deadlines.review || '2026-12-05'}
                </span>
              </div>
              <div className="flex justify-between p-2.5 rounded bg-surface-container-low">
                <span className="text-secondary font-medium">Notification Date</span>
                <span className="font-code-sm text-on-surface font-semibold">
                  {activeConference.cfp?.deadlines.notification || '2026-12-15'}
                </span>
              </div>
            </div>
            <div className="mt-space-md pt-space-md border-t border-surface-container-low flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => navigate('/chair/cfp')}
                className="font-label-md text-label-md text-primary hover:underline cursor-pointer"
              >
                Edit CFP Schedule &rarr;
              </button>
              <button
                type="button"
                onClick={() => navigate('/chair/announcements')}
                className="font-label-md text-label-md text-primary hover:underline cursor-pointer"
              >
                Broadcast Update &rarr;
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
