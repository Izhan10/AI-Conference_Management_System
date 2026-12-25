import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { Modal } from '../../components/ui/Modal';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { CommitteeMember } from '../../types';
import { exportToCsv } from '../../services/mockFiles';
import { isServerRecordId } from '../../services/conferenceApi';

const reviewerIdentityIds = (member: CommitteeMember): string[] =>
  Array.from(new Set([member.id, member.userId].filter((id): id is string => Boolean(id))));

const reviewerMatchesId = (member: CommitteeMember, reviewerId: string): boolean =>
  reviewerIdentityIds(member).includes(reviewerId);

export const ChairAssignmentPage: React.FC = () => {
  const {
    papers,
    committee,
    bids,
    assignments,
    assignmentConstraints,
    updateAssignmentConstraints,
    assignReviewer,
    unassignReviewer,
    refreshServerAssignments,
    autoAssignReviewers,
    activeConference,
    activeConferenceId,
    addToast,
  } = useApp();

  const [searchParams] = useSearchParams();
  const queryPaper = searchParams.get('paper');

  const confPapers = useMemo(
    () => papers.filter((p) => p.conferenceId === activeConferenceId),
    [papers, activeConferenceId]
  );

  const [selectedPaperId, setSelectedPaperId] = useState<string>(
    queryPaper || confPapers[0]?.id || ''
  );
  const [overrideModalOpen, setOverrideModalOpen] = useState(false);
  const [candidateToOverride, setCandidateToOverride] = useState<CommitteeMember | null>(null);
  const [overrideReason, setOverrideReason] = useState(
    'Senior researcher with distinct department firewall and no direct collaboration in past 48 months.'
  );
  const [autoAssignConfirmOpen, setAutoAssignConfirmOpen] = useState(false);
  const [autoAssignWarnings, setAutoAssignWarnings] = useState<string[]>([]);

  const [revPerPaper, setRevPerPaper] = useState<number>(assignmentConstraints.reviewersPerPaper);
  const [maxPerRev, setMaxPerRev] = useState<number>(assignmentConstraints.maxPapersPerReviewer);

  useEffect(() => {
    if (queryPaper && confPapers.some((p) => p.id === queryPaper)) {
      setSelectedPaperId(queryPaper);
    }
  }, [queryPaper, confPapers]);

  useEffect(() => {
    if (isServerRecordId(activeConferenceId)) {
      void refreshServerAssignments(activeConferenceId);
    }
    // Refresh when the active conference changes; the context action is stable for this request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConferenceId]);

  const selectedPaper = confPapers.find((p) => p.id === selectedPaperId) || confPapers[0];

  const currentAssigned = useMemo(() => {
    if (!selectedPaper) return [];
    return assignments.filter((a) => a.paperId === selectedPaper.id);
  }, [assignments, selectedPaper]);

  const activeReviewers = useMemo(
    () => committee.filter((c) => c.status === 'Active' && c.conferenceId === activeConferenceId),
    [committee, activeConferenceId]
  );

  const fullyAssignedCount = confPapers.filter(
    (p) => assignments.filter((a) => a.paperId === p.id).length >= assignmentConstraints.reviewersPerPaper
  ).length;
  const deficitCount = confPapers.length - fullyAssignedCount;

  const reviewersOverLimit = useMemo(() => {
    const paperConference = new Map(papers.map((paper) => [paper.id, paper.conferenceId]));
    return committee
      .filter((member) => member.conferenceId === activeConferenceId)
      .map((member) => {
        const reviewerIds = new Set(reviewerIdentityIds(member));
        const load = assignments.filter(
          (assignment) =>
            reviewerIds.has(assignment.reviewerId) &&
            paperConference.get(assignment.paperId) === member.conferenceId
        ).length;
        return { name: member.name, load, max: assignmentConstraints.maxPapersPerReviewer };
      })
      .filter((reviewer) => reviewer.load > reviewer.max);
  }, [committee, assignments, papers, activeConferenceId, assignmentConstraints.maxPapersPerReviewer]);

  const rankedReviewers = useMemo(() => {
    if (!selectedPaper) return [];
    const paperConference = new Map(papers.map((paper) => [paper.id, paper.conferenceId]));

    return activeReviewers
      .map((rev) => {
        const revId = rev.userId || rev.id;
        const userBid = bids.find((b) => b.reviewerId === revId && b.paperId === selectedPaper.id);
        const isAssigned = currentAssigned.some((a) => reviewerMatchesId(rev, a.reviewerId));
        const hasConflict = rev.coiInstitutions.some((inst) => selectedPaper.coiList.includes(inst));
        const currentLoad = assignments.filter(
          (assignment) =>
            reviewerMatchesId(rev, assignment.reviewerId) &&
            paperConference.get(assignment.paperId) === selectedPaper.conferenceId
        ).length;
        const isFull = currentLoad >= assignmentConstraints.maxPapersPerReviewer;

        let score = 50;
        const reasons: string[] = [];

        if (userBid?.value === 'Want') {
          score += 35;
          reasons.push('Bid: Want (+35)');
        } else if (userBid?.value === 'Maybe') {
          score += 15;
          reasons.push('Bid: Maybe (+15)');
        } else if (userBid?.value === 'None') {
          score -= 20;
          reasons.push('Bid: None (-20)');
        }

        if (rev.topics.includes(selectedPaper.track)) {
          score += 25;
          reasons.push(`Track Match (+25)`);
        }

        if (isFull) {
          score -= 40;
          reasons.push(`Quota Full (${currentLoad}/${assignmentConstraints.maxPapersPerReviewer})`);
        } else {
          score -= currentLoad * 5;
          reasons.push(`Load: ${currentLoad} papers`);
        }

        const matchPct = Math.min(99, Math.max(10, score));
        return {
          member: rev,
          revId,
          matchPct,
          reasons: reasons.join(' · '),
          userBid: userBid?.value || 'No Bid',
          isAssigned,
          hasConflict,
          currentLoad,
          isFull,
        };
      })
      .sort((a, b) => b.matchPct - a.matchPct);
  }, [activeReviewers, bids, currentAssigned, selectedPaper, assignments, assignmentConstraints, papers]);

  const handleSaveConstraints = () => {
    const nextConstraints = {
      reviewersPerPaper: Math.max(1, Math.min(6, revPerPaper)),
      maxPapersPerReviewer: Math.max(1, Math.min(12, maxPerRev)),
    };
    setRevPerPaper(nextConstraints.reviewersPerPaper);
    setMaxPerRev(nextConstraints.maxPapersPerReviewer);
    setAutoAssignWarnings([]);
    updateAssignmentConstraints(nextConstraints);
  };

  const handleAssignClick = (candidate: (typeof rankedReviewers)[0]) => {
    if (!selectedPaper || candidate.isFull || candidate.isAssigned) return;
    if (candidate.hasConflict) {
      setCandidateToOverride(candidate.member);
      setOverrideModalOpen(true);
      return;
    }
    assignReviewer(selectedPaper.id, candidate.revId);
  };

  const handleConfirmOverride = () => {
    if (!candidateToOverride || !selectedPaper) return;
    if (!overrideReason.trim()) {
      addToast('Override Reason Required', 'Document COI firewall reason before assigning.', 'error');
      return;
    }
    const revId = candidateToOverride.userId || candidateToOverride.id;
    const assigned = assignReviewer(selectedPaper.id, revId, true, overrideReason.trim());
    if (!assigned) return;
    setOverrideModalOpen(false);
    setCandidateToOverride(null);
  };

  const handleRunAutoAssign = () => {
    const result = autoAssignReviewers();
    setAutoAssignConfirmOpen(false);
    setAutoAssignWarnings(result.warnings);

    if (result.warnings.length > 0) {
      addToast(
        'AI Matching Completed with Warnings',
        `Assigned ${result.assignedCount} review slots. ${result.warnings.length} paper${
          result.warnings.length === 1 ? '' : 's'
        } could not be fully staffed.`,
        'warning'
      );
      return;
    }

    addToast(
      'AI Matching Completed',
      `Assigned ${result.assignedCount} review slots respecting COI & workload constraints.`,
      'success'
    );
  };

  const handleExportMatrix = () => {
    const confPaperIds = new Set(confPapers.map((p) => p.id));
    exportToCsv(
      `${activeConference.acronym}_Assignment_Matrix.csv`,
      ['Paper ID', 'Reviewer ID', 'Status', 'COI Overridden', 'Override Reason'],
      assignments
        .filter((a) => confPaperIds.has(a.paperId))
        .map((a) => [
          a.paperId,
          a.reviewerId,
          a.status,
          a.conflictOverridden ? 'Yes' : 'No',
          a.conflictReason || '',
        ])
    );
    addToast('Matrix Exported', 'Assignment matrix CSV downloaded.', 'success');
  };

  return (
    <div className="space-y-space-xl">
      {/* Header matching original reviewer-assignment.html */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md pb-space-md">
        <div>
          <span className="font-label-sm text-label-sm text-secondary uppercase tracking-wider font-semibold block mb-1">
            {activeConference.acronym} {activeConference.year} / Program Committee / Reviewer Assignment
          </span>
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
            Reviewer Assignment
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Automated bidding-based matching, semantic affinity scoring, and conflict-of-interest checks with manual override.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm shrink-0">
          <button
            type="button"
            onClick={handleExportMatrix}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 text-on-surface font-label-md hover:bg-surface-container-low cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">file_download</span>
            <span>Export Assignment Matrix (CSV)</span>
          </button>
          <button
            type="button"
            onClick={() => setAutoAssignConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded bg-primary text-on-primary font-label-md hover:bg-primary-container shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">auto_awesome</span>
            <span>Run AI Matching Engine</span>
          </button>
        </div>
      </div>

      {/* 4 Stat Cards matching reviewer-assignment.html */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter">
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Total Required</span>
          <div className="font-headline-lg text-on-surface mt-1">
            {confPapers.length * assignmentConstraints.reviewersPerPaper}
          </div>
          <p className="font-body-sm text-on-surface-variant mt-1">
            {assignmentConstraints.reviewersPerPaper} reviewers &times; {confPapers.length} papers
          </p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Fully Assigned</span>
          <div className="font-headline-lg text-on-surface mt-1">
            {fullyAssignedCount} / {confPapers.length}
          </div>
          <p className="font-body-sm text-on-surface-variant mt-1">Meets minimum quota</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Pending / Deficit</span>
          <div className="font-headline-lg text-error mt-1">{deficitCount}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Papers requiring intervention</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Active Pool</span>
          <div className="font-headline-lg text-on-surface mt-1">{activeReviewers.length}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">
            Max {assignmentConstraints.maxPapersPerReviewer} papers / reviewer
          </p>
        </div>
      </div>

      {/* Editable Constraints Bar (E7-US4) */}
      <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-md flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-[18px]">tune</span>
            <label className="font-title-md text-on-surface">Reviewers / Paper:</label>
            <input
              type="number"
              min={1}
              max={6}
              value={revPerPaper}
              onChange={(e) => setRevPerPaper(Number(e.target.value))}
              className="w-16 px-2 py-1 rounded border border-outline-variant/60 bg-surface-container-lowest font-code-sm text-center"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="font-title-md text-on-surface">Max Papers / Reviewer:</label>
            <input
              type="number"
              min={1}
              max={12}
              value={maxPerRev}
              onChange={(e) => setMaxPerRev(Number(e.target.value))}
              className="w-16 px-2 py-1 rounded border border-outline-variant/60 bg-surface-container-lowest font-code-sm text-center"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={handleSaveConstraints}
          className="h-8 px-4 rounded bg-secondary-container text-on-secondary-container font-label-md hover:opacity-90 cursor-pointer"
        >
          Apply Constraints
        </button>
      </div>

      {reviewersOverLimit.length > 0 && (
        <div className="rounded-lg bg-[#FEF3C7]/60 border border-[#F59E0B]/40 p-space-md text-xs">
          <div className="flex items-start gap-3">
            <span className="material-symbols-outlined text-[#B45309] text-[20px] shrink-0">warning</span>
            <div>
              <p className="font-title-md text-on-surface">Reviewer workload exceeds the saved limit</p>
              <p className="font-body-sm text-on-surface-variant mt-1">
                No assignments were removed. Over the current {assignmentConstraints.maxPapersPerReviewer}-paper limit:{' '}
                <span className="font-semibold text-on-surface">
                  {reviewersOverLimit.map((reviewer) => `${reviewer.name} (${reviewer.load}/${reviewer.max})`).join(', ')}
                </span>
              </p>
            </div>
          </div>
        </div>
      )}

      {autoAssignWarnings.length > 0 && (
        <div className="rounded-lg bg-[#FEF3C7]/60 border border-[#F59E0B]/40 p-space-md text-xs">
          <div className="flex items-start gap-3">
            <span className="material-symbols-outlined text-[#B45309] text-[20px] shrink-0">warning</span>
            <div>
              <p className="font-title-md text-on-surface">Auto-assignment incomplete</p>
              <ul className="list-disc pl-4 mt-1 space-y-1 font-body-sm text-on-surface-variant">
                {autoAssignWarnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Split Panel: Paper + Current Slots (Left 4) / Ranked Candidate Table (Right 8) */}
      {selectedPaper && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-xl items-start">
          <div className="lg:col-span-4 space-y-space-lg">
            <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-lg space-y-3">
              <label className="font-label-sm text-secondary uppercase block">Target Manuscript</label>
              <select
                value={selectedPaper.id}
                onChange={(e) => setSelectedPaperId(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest font-body-md font-semibold"
              >
                {confPapers.map((p) => {
                  const cnt = assignments.filter((a) => a.paperId === p.id).length;
                  return (
                    <option key={p.id} value={p.id}>
                      {p.id}: {p.title.slice(0, 38)}... ({cnt}/{assignmentConstraints.reviewersPerPaper})
                    </option>
                  );
                })}
              </select>

              <div className="pt-3 border-t border-surface-container-low space-y-2 text-xs">
                <p className="font-title-md text-on-surface">{selectedPaper.title}</p>
                <p className="font-body-sm text-primary font-semibold">{selectedPaper.track}</p>
                <div>
                  <span className="font-label-sm text-secondary uppercase block mb-1">
                    Declared Institutional COIs
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {selectedPaper.coiList.map((c) => (
                      <span
                        key={c}
                        className="px-2 py-0.5 rounded bg-error-container text-on-error-container font-label-sm"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-lg space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-title-md text-on-surface">
                  Assigned Reviewers ({currentAssigned.length}/{assignmentConstraints.reviewersPerPaper})
                </h3>
                {currentAssigned.length >= assignmentConstraints.reviewersPerPaper && (
                  <span className="px-2 py-0.5 rounded bg-tertiary-container text-on-tertiary-container font-label-sm font-semibold">
                    Quota Met
                  </span>
                )}
              </div>

              {currentAssigned.length === 0 ? (
                <p className="font-body-sm text-secondary italic">No reviewers assigned yet.</p>
              ) : (
                <div className="space-y-2">
                  {currentAssigned.map((asgn) => {
                    const rev = committee.find((c) => c.userId === asgn.reviewerId || c.id === asgn.reviewerId);
                    return (
                      <div
                        key={asgn.id}
                        className="p-2.5 rounded bg-surface-container-low flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-title-md text-on-surface truncate">{rev?.name || asgn.reviewerId}</p>
                          <p className="font-body-sm text-secondary truncate">{rev?.affiliation}</p>
                          {asgn.conflictOverridden && (
                            <span className="text-[10px] font-semibold text-error block">
                              COI Overridden: {asgn.conflictReason}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => unassignReviewer(asgn.id)}
                          className="text-secondary hover:text-error cursor-pointer shrink-0"
                          title="Unassign reviewer"
                        >
                          <span className="material-symbols-outlined text-[18px]">close</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-8 rounded-lg bg-surface-container-lowest shadow-sm overflow-hidden">
            <div className="p-space-lg border-b border-surface-container-low">
              <h2 className="font-headline-sm text-on-surface">
                Ranked Candidates for {selectedPaper.id}
              </h2>
              <p className="font-body-sm text-on-surface-variant">
                Ranked by reviewer bids, track synergy, workload headroom, and COI clearance.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-surface-container-low border-b border-surface-container-high font-label-sm text-secondary uppercase">
                    <th className="px-space-md py-3">Rank &amp; Reviewer</th>
                    <th className="px-space-md py-3">Affinity</th>
                    <th className="px-space-md py-3">Bid / Load</th>
                    <th className="px-space-md py-3">Rationale &amp; COI</th>
                    <th className="px-space-md py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container-low text-xs">
                  {rankedReviewers.map((item, idx) => (
                    <tr key={item.revId} className="hover:bg-surface-container-low/60">
                      <td className="px-space-md py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-code-sm text-secondary font-bold">#{idx + 1}</span>
                          <div>
                            <p className="font-title-md text-on-surface">{item.member.name}</p>
                            <p className="font-body-sm text-secondary">{item.member.affiliation}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-space-md py-3 font-code-sm font-bold text-primary">
                        {item.matchPct}%
                      </td>
                      <td className="px-space-md py-3">
                        <span className="px-2 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label-sm font-semibold">
                          {item.userBid}
                        </span>
                        <span className="block font-code-sm text-secondary mt-0.5">
                          {item.currentLoad}/{assignmentConstraints.maxPapersPerReviewer} load
                        </span>
                      </td>
                      <td className="px-space-md py-3 max-w-xs">
                        <p className="font-body-sm text-on-surface-variant">{item.reasons}</p>
                        {item.hasConflict && (
                          <span className="inline-flex items-center gap-1 font-label-sm text-error font-semibold mt-0.5">
                            <span className="material-symbols-outlined text-[14px]">block</span>
                            Institutional COI Blocked
                          </span>
                        )}
                      </td>
                      <td className="px-space-md py-3 text-right">
                        {item.isAssigned ? (
                          <span className="px-2.5 py-1 rounded bg-tertiary-container text-on-tertiary-container font-label-sm font-semibold">
                            Assigned
                          </span>
                        ) : item.isFull ? (
                          <button
                            type="button"
                            disabled
                            title={`${item.member.name} is at the ${assignmentConstraints.maxPapersPerReviewer}-paper limit.`}
                            className="h-8 px-3 rounded bg-surface-container text-secondary font-label-md cursor-not-allowed opacity-70"
                          >
                            Quota full ({item.currentLoad}/{assignmentConstraints.maxPapersPerReviewer})
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleAssignClick(item)}
                            className={`h-8 px-3 rounded font-label-md cursor-pointer ${
                              item.hasConflict
                                ? 'bg-error-container text-on-error-container hover:opacity-90'
                                : 'bg-primary text-on-primary hover:bg-primary-container'
                            }`}
                          >
                            {item.hasConflict ? 'Override COI' : 'Assign'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* COI Override Modal */}
      <Modal
        isOpen={overrideModalOpen}
        onClose={() => setOverrideModalOpen(false)}
        title="Conflict of Interest (COI) Override Declaration"
        subtitle="Confirming an assignment with a declared conflict requires recording an audit reason."
        maxWidth="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setOverrideModalOpen(false)}
              className="h-9 px-4 rounded bg-surface-container-lowest border border-outline-variant/50 font-label-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmOverride}
              className="h-9 px-4 rounded bg-primary text-on-primary font-label-md cursor-pointer"
            >
              Confirm Override &amp; Assign
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <label className="block font-label-md text-on-surface">Mandatory Firewall Justification *</label>
          <textarea
            rows={3}
            value={overrideReason}
            onChange={(e) => setOverrideReason(e.target.value)}
            className="w-full p-2.5 rounded border border-outline-variant/60 bg-white"
          />
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={autoAssignConfirmOpen}
        onClose={() => setAutoAssignConfirmOpen(false)}
        onConfirm={handleRunAutoAssign}
        title="Run AI Matching Engine"
        message={`Automatically fill paper slots up to ${assignmentConstraints.reviewersPerPaper} reviewers/paper while respecting max load (${assignmentConstraints.maxPapersPerReviewer}) and avoiding COIs.`}
        confirmLabel="Run Matching Engine"
        variant="primary"
      />
    </div>
  );
};
