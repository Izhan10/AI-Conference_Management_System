import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';

export const ReviewerDashboardPage: React.FC = () => {
  const {
    currentUser,
    activeConference,
    reviewFormConfig,
    assignments,
    papers,
    reviews,
    invitations,
    simulatedCurrentDate,
    respondToInvitation,
    addToast,
  } = useApp();
  const navigate = useNavigate();

  const [viewMode, setViewMode] = useState<'v2' | 'v1'>('v2');
  const [filterStatus, setFilterStatus] = useState<'all' | 'pending' | 'completed'>('all');

  const myAssignments = assignments.filter(
    (a) =>
      a.reviewerId === currentUser?.id &&
      papers.some((p) => p.id === a.paperId && p.conferenceId === activeConference.id)
  );

  const assignedPapers = myAssignments
    .map((a) => {
      const p = papers.find((x) => x.id === a.paperId);
      const r = reviews.find((rev) => rev.paperId === a.paperId && rev.reviewerId === currentUser?.id);
      return { assignment: a, paper: p, review: r };
    })
    .filter((item) => Boolean(item.paper));

  const totalCount = assignedPapers.length;
  const completedCount = assignedPapers.filter((x) => x.review && !x.review.isDraft).length;
  const pendingCount = totalCount - completedCount;

  const reviewDeadline = activeConference.cfp?.deadlines?.review || '2026-12-05';
  const daysLeft = Math.ceil(
    (new Date(reviewDeadline).getTime() - new Date(simulatedCurrentDate).getTime()) /
      (1000 * 60 * 60 * 24)
  );
  const isOverdue = daysLeft < 0 && pendingCount > 0;

  const pendingInvitations = invitations.filter(
    (inv) =>
      inv.email.toLowerCase() === currentUser?.email.toLowerCase() &&
      inv.status === 'Pending' &&
      inv.conferenceId === activeConference.id
  );

  const filteredList = assignedPapers.filter((item) => {
    const isDone = Boolean(item.review && !item.review.isDraft);
    if (filterStatus === 'pending') return !isDone;
    if (filterStatus === 'completed') return isDone;
    return true;
  });

  return (
    <div className="flex flex-col gap-6 max-w-[1400px] mx-auto w-full">
      {/* Header Bar with V2 / V1 Layout Switch */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[12px] text-[#737685] mb-1">
            <span>Peer Review Console</span>
            <span>&middot;</span>
            <span className="text-[#0045b7] font-medium">
              {activeConference.acronym} {activeConference.year} Regular Track
            </span>
          </div>
          <h1 className="font-serif text-[28px] md:text-[36px] font-bold text-[#17233D] tracking-tight">
            Reviewer Dashboard
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-white border border-[#E3E7EC] p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => setViewMode('v2')}
              className={`px-3 py-1.5 rounded-md text-[12px] font-semibold transition-colors cursor-pointer ${
                viewMode === 'v2'
                  ? 'bg-[#2F5FD0] text-white'
                  : 'text-[#484f59] hover:text-[#17233D]'
              }`}
            >
              V2 Cards
            </button>
            <button
              type="button"
              onClick={() => setViewMode('v1')}
              className={`px-3 py-1.5 rounded-md text-[12px] font-semibold transition-colors cursor-pointer ${
                viewMode === 'v1'
                  ? 'bg-[#2F5FD0] text-white'
                  : 'text-[#484f59] hover:text-[#17233D]'
              }`}
            >
              V1 Compact Table
            </button>
          </div>
          <button
            type="button"
            onClick={() => navigate('/reviewer/bidding')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2F5FD0] hover:bg-[#244DB0] text-white text-[13px] font-semibold shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">how_to_vote</span>
            <span>Open Bidding</span>
          </button>
        </div>
      </div>

      {/* Deadline Alert Banner */}
      {isOverdue ? (
        <div className="rounded-xl bg-[#ffdad6]/50 border border-[#ba1a1a]/30 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="material-symbols-outlined text-[#ba1a1a] text-[22px]">warning</span>
            <div>
              <p className="text-[13px] font-bold text-[#93000a]">
                OVERDUE &mdash; Review deadline passed ({reviewDeadline})
              </p>
              <p className="text-[12px] text-[#434653]">
                You have {pendingCount} unsubmitted review(s). Submitted reviews are now locked against edits.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('/reviewer/assigned')}
            className="px-3.5 py-1.5 rounded-lg bg-[#ba1a1a] text-white text-[12px] font-semibold cursor-pointer"
          >
            Resolve Overdue Reviews
          </button>
        </div>
      ) : (
        <div className="rounded-xl bg-[#d1dcff]/40 border border-[#2f5fd0]/20 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="material-symbols-outlined text-[#0045b7] text-[22px]">schedule</span>
            <div>
              <p className="text-[13px] font-bold text-[#17233D]">
                Evaluation Window Active &middot; {daysLeft} day{daysLeft === 1 ? '' : 's'} remaining
              </p>
              <p className="text-[12px] text-[#434653]">
                Reviews close on <strong>{reviewDeadline}</strong>. AI manuscript synthesis is available on all assigned submissions.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('/reviewer/assigned')}
            className="px-3.5 py-1.5 rounded-lg bg-white border border-[#E3E7EC] text-[#0045b7] hover:bg-[#f0f4fc] text-[12px] font-semibold cursor-pointer"
          >
            View Docket
          </button>
        </div>
      )}

      {/* Pending Invitation Widget */}
      {pendingInvitations.length > 0 && (
        <div className="bg-white rounded-xl border border-[#E3E7EC] p-5 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#d1dcff] text-[#0045b7] flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">mail</span>
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#0045b7]">
                New Committee Invitation
              </span>
              <p className="text-[14px] font-bold text-[#17233D]">
                {pendingInvitations.length} pending Program Committee invitation
                {pendingInvitations.length === 1 ? '' : 's'} for {activeConference.acronym}{' '}
                {activeConference.year}
              </p>
              <p className="text-[12px] text-[#737685]">
                Accept directly to activate your Reviewer role for this conference &mdash; no
                separate admin approval required.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/reviewer/invitations')}
              className="px-3.5 py-2 rounded-lg border border-[#E3E7EC] text-[#17233D] hover:bg-[#f2f4f6] text-[12px] font-semibold cursor-pointer"
            >
              Inspect Details
            </button>
            <button
              type="button"
              onClick={() => {
                respondToInvitation(pendingInvitations[0].token, 'Accepted');
                addToast('Invitation Accepted', 'Committee role updated immediately.', 'success');
              }}
              className="px-4 py-2 rounded-lg bg-[#2F5FD0] hover:bg-[#244DB0] text-white text-[12px] font-semibold cursor-pointer"
            >
              Accept Invitation
            </button>
          </div>
        </div>
      )}

      {/* V2 3-Metric Strip */}
      {viewMode === 'v2' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white rounded-xl border border-[#E3E7EC] p-5 shadow-sm flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-[#737685]">
                Assigned Manuscripts
              </span>
              <span className="material-symbols-outlined text-[#0045b7] text-[20px]">article</span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-serif text-[32px] font-bold text-[#17233D]">{totalCount}</span>
              <span className="text-[12px] text-[#737685]">papers in cycle</span>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#E3E7EC] p-5 shadow-sm flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-[#737685]">
                Pending Evaluations
              </span>
              <span className="material-symbols-outlined text-[#b45309] text-[20px]">
                pending_actions
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-serif text-[32px] font-bold text-[#17233D]">{pendingCount}</span>
              <span className="text-[12px] text-[#737685]">
                {isOverdue ? 'overdue' : `due ${reviewDeadline}`}
              </span>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#E3E7EC] p-5 shadow-sm flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-[#737685]">
                Completed Reviews
              </span>
              <span className="material-symbols-outlined text-[#15803D] text-[20px]">
                check_circle
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-serif text-[32px] font-bold text-[#17233D]">
                {completedCount}
              </span>
              <span className="text-[12px] text-[#15803D] font-semibold">
                {totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0}% complete
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Evaluation Queue Table */}
      <div className="bg-white rounded-xl border border-[#E3E7EC] shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E3E7EC] flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-serif text-[18px] font-bold text-[#17233D]">
            {viewMode === 'v2' ? 'Active Evaluation Queue' : 'Reviewer Workload Ledger (V1 View)'}
          </h2>
          <div className="flex items-center gap-1.5">
            {(['all', 'pending', 'completed'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilterStatus(tab)}
                className={`px-3 py-1 rounded-md text-[12px] font-semibold capitalize cursor-pointer ${
                  filterStatus === tab
                    ? 'bg-[#d1dcff] text-[#0045b7]'
                    : 'text-[#737685] hover:bg-[#f2f4f6]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {filteredList.length === 0 ? (
          <div className="p-8 text-center text-[13px] text-[#737685]">
            No assigned papers match this status filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#f8f9fb] border-b border-[#E3E7EC] text-[11px] font-semibold uppercase tracking-wider text-[#737685]">
                  <th className="py-3 px-6">Paper ID</th>
                  <th className="py-3 px-4">Manuscript Title &amp; Track</th>
                  <th className="py-3 px-4">Review Status</th>
                  <th className="py-3 px-4">Blind Model</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E7EC] text-[13px]">
                {filteredList.map(({ paper, review }) => {
                  if (!paper) return null;
                  const isSubmitted = Boolean(review && !review.isDraft);
                  const isDraft = Boolean(review && review.isDraft);
                  return (
                    <tr key={paper.id} className="hover:bg-[#f8f9fb] transition-colors">
                      <td className="py-3.5 px-6 font-mono font-semibold text-[#0045b7]">
                        {paper.id}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-[#17233D]">{paper.title}</p>
                        <p className="text-[12px] text-[#737685]">
                          {paper.track} &middot; {paper.keywords.slice(0, 3).join(', ')}
                        </p>
                      </td>
                      <td className="py-3.5 px-4">
                        {isSubmitted ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-[#15803D] text-[11px] font-semibold">
                            Submitted ({review?.overallScore}/5)
                          </span>
                        ) : isDraft ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#B45309] text-[11px] font-semibold">
                            Draft Saved
                          </span>
                        ) : isOverdue ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#ffdad6] text-[#93000a] text-[11px] font-semibold">
                            OVERDUE
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#d1dcff] text-[#0045b7] text-[11px] font-semibold">
                            Pending Review
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-[12px] text-[#434653] capitalize">
                        {reviewFormConfig.model}
                      </td>
                      <td className="py-3.5 px-6 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => navigate(`/reviewer/papers/${paper.id}/summary`)}
                          className="px-3 py-1.5 rounded-lg border border-[#E3E7EC] hover:bg-[#f0f4fc] text-[#17233D] text-[12px] font-medium cursor-pointer"
                        >
                          AI Summary
                        </button>
                        {isSubmitted ? (
                          <button
                            type="button"
                            onClick={() => navigate(`/reviewer/receipt/${paper.id}`)}
                            className="px-3 py-1.5 rounded-lg bg-[#e6e8ea] hover:bg-[#d1dcff] text-[#0045b7] text-[12px] font-semibold cursor-pointer"
                          >
                            View Receipt
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => navigate(`/reviewer/papers/${paper.id}/review`)}
                            className="px-3 py-1.5 rounded-lg bg-[#2F5FD0] hover:bg-[#244DB0] text-white text-[12px] font-semibold cursor-pointer"
                          >
                            {isDraft ? 'Resume Review' : 'Evaluate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
