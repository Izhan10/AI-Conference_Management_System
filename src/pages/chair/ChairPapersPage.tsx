import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';

export const ChairPapersPage: React.FC = () => {
  const { papers, reviews, assignments, assignmentConstraints, activeConferenceId } = useApp();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [trackFilter, setTrackFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const confPapers = useMemo(
    () => papers.filter((p) => p.conferenceId === activeConferenceId),
    [papers, activeConferenceId]
  );

  const tracks = useMemo(() => ['ALL', ...Array.from(new Set(confPapers.map((p) => p.track)))], [confPapers]);
  const statuses = useMemo(() => ['ALL', ...Array.from(new Set(confPapers.map((p) => p.status)))], [confPapers]);

  const fullyAssignedCount = confPapers.filter(
    (p) => assignments.filter((a) => a.paperId === p.id).length >= assignmentConstraints.reviewersPerPaper
  ).length;
  const deficitCount = confPapers.length - fullyAssignedCount;
  const decidedCount = confPapers.filter(
    (p) => p.status === 'Accepted' || p.status === 'Rejected' || p.status === 'Camera Ready' || p.status === 'Published'
  ).length;
  const acceptedCount = confPapers.filter(
    (p) => p.status === 'Accepted' || p.status === 'Camera Ready' || p.status === 'Published'
  ).length;

  const filtered = useMemo(() => {
    return confPapers.filter((p) => {
      if (trackFilter !== 'ALL' && p.track !== trackFilter) return false;
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${p.id} ${p.title} ${p.track} ${p.keywords.join(' ')} ${p.authors
          .map((a) => `${a.name} ${a.affiliation}`)
          .join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [confPapers, trackFilter, statusFilter, search]);

  return (
    <div className="space-y-space-xl">
      {/* Header matching original papers.html */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md pb-space-md">
        <div>
          <span className="font-label-sm text-label-sm text-secondary uppercase tracking-wider font-semibold block mb-1">
            Conference Operations / Papers
          </span>
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">Papers</h1>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Browse submitted manuscripts, check reviewer coverage, and open each paper&apos;s decision status.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm shrink-0">
          <button
            type="button"
            onClick={() => navigate('/chair/decisions')}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 text-on-surface font-label-md text-label-md hover:bg-surface-container-low cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">gavel</span>
            <span>Go to Decisions</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/chair/assignment')}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">assignment_ind</span>
            <span>Assign Reviewers</span>
          </button>
        </div>
      </div>

      {/* 4 Stat Cards matching papers.html */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter">
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="font-label-md text-secondary uppercase">Submissions</span>
            <span className="material-symbols-outlined text-secondary text-[18px]">description</span>
          </div>
          <div className="font-headline-lg text-on-surface">{confPapers.length}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Total conference intake</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="font-label-md text-secondary uppercase">Fully Assigned</span>
            <span className="material-symbols-outlined text-primary text-[18px]">check_circle</span>
          </div>
          <div className="font-headline-lg text-on-surface">{fullyAssignedCount}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">
            Papers with &ge; {assignmentConstraints.reviewersPerPaper} reviewers
          </p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="font-label-md text-secondary uppercase">Pending Assignments</span>
            <span className="material-symbols-outlined text-error text-[18px]">error</span>
          </div>
          <div className="font-headline-lg text-on-surface">{deficitCount}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Papers needing coverage</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="font-label-md text-secondary uppercase">Decisions Made</span>
            <span className="material-symbols-outlined text-secondary text-[18px]">gavel</span>
          </div>
          <div className="font-headline-lg text-on-surface">{decidedCount}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">
            {acceptedCount} Accepted &middot; {decidedCount - acceptedCount} Rejected
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-md flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <span className="material-symbols-outlined text-secondary text-[18px] absolute left-3 top-1/2 -translate-y-1/2">
              search
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, ID, author, or keyword..."
              className="w-full pl-9 pr-3 py-1.5 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
            />
          </div>

          <select
            value={trackFilter}
            onChange={(e) => setTrackFilter(e.target.value)}
            className="px-3 py-1.5 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
          >
            {tracks.map((t) => (
              <option key={t} value={t}>
                {t === 'ALL' ? 'All Tracks' : t}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
          >
            {statuses.map((s) => (
              <option key={s} value={s}>
                {s === 'ALL' ? 'All Statuses' : s}
              </option>
            ))}
          </select>
        </div>

        <span className="font-body-sm text-secondary">
          Showing {filtered.length} of {confPapers.length} papers
        </span>
      </div>

      {/* Table matching papers.html */}
      <div className="rounded-lg bg-surface-container-lowest shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-container-low border-b border-surface-container-high font-label-sm text-secondary uppercase">
                <th className="px-space-lg py-3">Paper</th>
                <th className="px-space-md py-3">Track</th>
                <th className="px-space-md py-3">Status</th>
                <th className="px-space-md py-3">Avg. Score</th>
                <th className="px-space-lg py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container-low text-xs">
              {filtered.map((p) => {
                const pRevs = reviews.filter((r) => r.paperId === p.id && !r.isDraft);
                const pAsgns = assignments.filter((a) => a.paperId === p.id);
                const avg =
                  pRevs.length > 0
                    ? `${(pRevs.reduce((s, r) => s + r.overallScore, 0) / pRevs.length).toFixed(1)} /5`
                    : '—';
                const needsAssign = pAsgns.length < assignmentConstraints.reviewersPerPaper;
                return (
                  <tr
                    key={p.id}
                    onClick={() => navigate(`/chair/papers/${p.id}`)}
                    className="hover:bg-surface-container-low/60 transition-colors cursor-pointer"
                  >
                    <td className="px-space-lg py-3.5 max-w-lg">
                      <div className="flex items-center gap-2">
                        <span className="font-code-sm text-primary font-bold">{p.id}</span>
                        <span className="font-title-md text-on-surface line-clamp-1">{p.title}</span>
                      </div>
                      <p className="font-body-sm text-secondary mt-0.5">
                        {p.authors.map((a) => a.name).join(', ')} ({p.authors[0]?.affiliation})
                      </p>
                    </td>
                    <td className="px-space-md py-3.5 text-on-surface-variant">{p.track}</td>
                    <td className="px-space-md py-3.5">
                      <span
                        className={`px-2 py-0.5 rounded font-label-sm font-semibold uppercase ${
                          p.status === 'Accepted' || p.status === 'Camera Ready' || p.status === 'Published'
                            ? 'bg-tertiary-container text-on-tertiary-container'
                            : p.status === 'Rejected'
                            ? 'bg-error-container text-on-error-container'
                            : 'bg-secondary-container text-on-secondary-container'
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="px-space-md py-3.5 font-code-sm text-on-surface tabular-nums">
                      {avg} ({pRevs.length}/{pAsgns.length} rev)
                    </td>
                    <td
                      className="px-space-lg py-3.5 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => navigate(`/chair/papers/${p.id}`)}
                          className="font-label-md text-primary hover:underline cursor-pointer"
                        >
                          Inspect
                        </button>
                        {needsAssign ? (
                          <button
                            type="button"
                            onClick={() => navigate(`/chair/assignment?paper=${p.id}`)}
                            className="font-label-md text-primary hover:underline cursor-pointer"
                          >
                            Assign
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => navigate(`/chair/decisions?paper=${p.id}`)}
                            className="font-label-md text-primary hover:underline cursor-pointer"
                          >
                            View Decision
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
