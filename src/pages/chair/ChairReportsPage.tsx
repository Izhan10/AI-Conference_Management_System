import React, { useState, useMemo } from 'react';
import { useApp } from '../../store/AppContext';
import { exportToCsv, downloadPdfReport } from '../../services/mockFiles';

export const ChairReportsPage: React.FC = () => {
  const { papers, reviews, assignments, committee, activeConference, activeConferenceId, addToast } = useApp();

  const [reportType, setReportType] = useState<
    'submissions' | 'assignments' | 'reviews' | 'decisions' | 'workload' | 'tracks'
  >('submissions');

  const confPapers = useMemo(
    () => papers.filter((p) => p.conferenceId === activeConferenceId),
    [papers, activeConferenceId]
  );
  const confPaperIds = useMemo(() => new Set(confPapers.map((p) => p.id)), [confPapers]);
  const confAssignments = useMemo(
    () => assignments.filter((a) => confPaperIds.has(a.paperId)),
    [assignments, confPaperIds]
  );

  const acceptedCount = confPapers.filter(
    (p) => p.status === 'Accepted' || p.status === 'Camera Ready' || p.status === 'Published'
  ).length;
  const acceptanceRate =
    confPapers.length > 0 ? ((acceptedCount / confPapers.length) * 100).toFixed(1) : '0.0';

  const finalizedReviews = reviews.filter(
    (r) => !r.isDraft && confPaperIds.has(r.paperId)
  );
  const meanScore =
    finalizedReviews.length > 0
      ? (finalizedReviews.reduce((s, r) => s + r.overallScore, 0) / finalizedReviews.length).toFixed(2)
      : '—';

  const uniqueInstitutions = new Set(
    confPapers.flatMap((p) => p.authors.map((a) => a.affiliation)).filter(Boolean)
  ).size;

  const reportData = useMemo(() => {
    switch (reportType) {
      case 'submissions':
        return {
          title: 'Submissions Summary Report',
          headers: ['Paper ID', 'Title', 'Track', 'Type', 'Primary Author', 'Status', 'Submitted Date'],
          rows: confPapers.map((p) => [
            p.id,
            p.title,
            p.track,
            p.type,
            p.authors[0]?.name || 'N/A',
            p.status,
            new Date(p.submittedAt).toLocaleDateString(),
          ]),
        };
      case 'assignments':
        return {
          title: 'Reviewer Assignments Audit Report',
          headers: ['Assignment ID', 'Paper ID', 'Reviewer Name', 'Status', 'Assigned Date', 'COI Overridden'],
          rows: confAssignments.map((a) => {
            const rev = committee.find(
              (c) =>
                c.conferenceId === activeConferenceId &&
                (c.userId === a.reviewerId || c.id === a.reviewerId)
            );
            return [
              a.id,
              a.paperId,
              rev?.name || a.reviewerId,
              a.status,
              new Date(a.assignedAt).toLocaleDateString(),
              a.conflictOverridden ? 'Yes' : 'No',
            ];
          }),
        };
      case 'reviews':
        return {
          title: 'Peer Review Scores & Recommendations Report',
          headers: ['Review ID', 'Paper ID', 'Reviewer', 'Score (1-5)', 'Confidence', 'Recommendation', 'Submitted'],
          rows: finalizedReviews.map((r) => [
            r.id,
            r.paperId,
            r.reviewerName,
            r.overallScore,
            `${r.confidenceScore}/5`,
            r.recommendation,
            r.submittedAt ? new Date(r.submittedAt).toLocaleDateString() : 'N/A',
          ]),
        };
      case 'decisions':
        return {
          title: 'Official Editorial Decisions Report',
          headers: ['Paper ID', 'Title', 'Track', 'Decision', 'Released Date'],
          rows: confPapers
            .filter((p) => p.decision?.releasedAt)
            .map((p) => [
              p.id,
              p.title,
              p.track,
              p.decision?.recommendation || p.status,
              new Date(p.decision?.releasedAt || '').toLocaleDateString(),
            ]),
        };
      case 'workload':
        return {
          title: 'Program Committee Workload Report',
          headers: ['Member Name', 'Email', 'Affiliation', 'Role', 'Assigned', 'Completed', 'Status'],
          rows: committee.filter((c) => c.conferenceId === activeConferenceId).map((c) => [
            c.name,
            c.email,
            c.affiliation,
            c.role,
            c.assignedCount,
            c.completedReviews,
            c.status,
          ]),
        };
      case 'tracks':
      default: {
        const trackStats: Record<string, { count: number; accepted: number }> = {};
        confPapers.forEach((p) => {
          if (!trackStats[p.track]) trackStats[p.track] = { count: 0, accepted: 0 };
          trackStats[p.track].count++;
          if (p.status === 'Accepted' || p.status === 'Camera Ready' || p.status === 'Published') {
            trackStats[p.track].accepted++;
          }
        });
        return {
          title: 'Conference Track Yield Statistics',
          headers: ['Track Name', 'Total Submissions', 'Accepted', 'Acceptance Rate'],
          rows: Object.entries(trackStats).map(([t, stats]) => [
            t,
            stats.count,
            stats.accepted,
            `${Math.round((stats.accepted / Math.max(1, stats.count)) * 100)}%`,
          ]),
        };
      }
    }
  }, [
    reportType,
    confPapers,
    confAssignments,
    finalizedReviews,
    committee,
    activeConferenceId,
  ]);

  const handleExportCsv = () => {
    exportToCsv(
      `${activeConference.acronym}_${reportType}_report_${Date.now()}.csv`,
      reportData.headers,
      reportData.rows
    );
    addToast('CSV Report Exported', `${reportData.title} downloaded.`, 'success');
  };

  const handleExportPdf = () => {
    downloadPdfReport(
      `${activeConference.acronym}_${reportType}_report.pdf`,
      `${activeConference.acronym} ${activeConference.year} — ${reportData.title}`,
      `${activeConference.name} | Chair Analytics Desk`,
      reportData.headers,
      reportData.rows
    );
    addToast('PDF Executive Report Downloaded', `${reportData.title} PDF saved.`, 'success');
  };

  return (
    <div className="space-y-space-xl">
      {/* Header matching original reports.html */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md pb-space-md">
        <div>
          <span className="font-label-sm text-label-sm text-secondary uppercase tracking-wider font-semibold block mb-1">
            Conference Operations / Reports &amp; Analytics
          </span>
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
            Reports &amp; Analytics
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Comprehensive conference metrics, review completion statistics, track yield analytics, and CSV/PDF exports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm shrink-0">
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 text-on-surface font-label-md hover:bg-surface-container-low cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>
            <span>Export PDF Executive Brief</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded bg-primary text-on-primary font-label-md hover:bg-primary-container shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">table_view</span>
            <span>Export Full Raw CSV</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Cards matching reports.html */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter">
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Overall Acceptance Rate</span>
          <div className="font-headline-lg text-on-surface mt-1">{acceptanceRate}%</div>
          <p className="font-body-sm text-on-surface-variant mt-1">
            {acceptedCount} accepted / {confPapers.length} submissions
          </p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Mean Review Score</span>
          <div className="font-headline-lg text-on-surface mt-1">{meanScore} / 5</div>
          <p className="font-body-sm text-on-surface-variant mt-1">
            Across {finalizedReviews.length} completed reviews
          </p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Review Completion</span>
          <div className="font-headline-lg text-on-surface mt-1">
            {confAssignments.length > 0
              ? Math.round((finalizedReviews.length / confAssignments.length) * 100)
              : 0}
            %
          </div>
          <p className="font-body-sm text-on-surface-variant mt-1">
            {finalizedReviews.length} of {confAssignments.length} assignments
          </p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Participating Institutions</span>
          <div className="font-headline-lg text-on-surface mt-1">{uniqueInstitutions}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Distinct submitting affiliations</p>
        </div>
      </div>

      {/* Report Tab Selector */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'submissions' as const, label: 'Submissions Data' },
          { id: 'assignments' as const, label: 'Reviewer Assignments' },
          { id: 'reviews' as const, label: 'Review Scores' },
          { id: 'decisions' as const, label: 'Final Decisions' },
          { id: 'workload' as const, label: 'Committee Workload' },
          { id: 'tracks' as const, label: 'Track Statistics' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setReportType(tab.id)}
            className={`px-4 py-2 rounded font-label-md transition-colors cursor-pointer ${
              reportType === tab.id
                ? 'bg-primary text-on-primary font-semibold'
                : 'bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Data Preview Table */}
      <div className="rounded-lg bg-surface-container-lowest shadow-sm overflow-hidden">
        <div className="p-space-lg border-b border-surface-container-low flex items-center justify-between">
          <div>
            <h2 className="font-headline-sm text-on-surface">{reportData.title}</h2>
            <p className="font-body-sm text-on-surface-variant">
              Computed from unified store &middot; {reportData.rows.length} records
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-container-low border-b border-surface-container-high font-label-sm text-secondary uppercase">
                {reportData.headers.map((h) => (
                  <th key={h} className="px-space-md py-3 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container-low text-xs">
              {reportData.rows.length === 0 ? (
                <tr>
                  <td colSpan={reportData.headers.length} className="px-space-lg py-8 text-center text-secondary">
                    No records available for this view.
                  </td>
                </tr>
              ) : (
                reportData.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-surface-container-low/60">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-space-md py-2.5 text-on-surface max-w-xs truncate">
                        {String(cell)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
