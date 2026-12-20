import React, { useState } from 'react';
import { useApp } from '../../store/AppContext';
import { ReviewCriterion, ReviewFormConfig } from '../../types';

export const ChairReviewSettingsPage: React.FC = () => {
  const {
    reviewFormConfig,
    updateReviewFormConfig,
    assignments,
    assignmentConstraints,
    committee,
    papers,
    addToast,
    activeConference,
    activeConferenceId,
  } = useApp();

  const [model, setModel] = useState<ReviewFormConfig['model']>(reviewFormConfig.model);
  const [criteria, setCriteria] = useState<ReviewCriterion[]>(reviewFormConfig.criteria);
  const [newLabel, setNewLabel] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);

  const confPaperIds = new Set(
    papers.filter((p) => p.conferenceId === activeConferenceId).map((p) => p.id)
  );
  const progressList = assignments
    .filter((a) => confPaperIds.has(a.paperId))
    .map((a) => {
      const rev = committee.find((c) => c.userId === a.reviewerId || c.id === a.reviewerId);
      return {
        assignment: a,
        reviewer: rev,
        isOverdue: a.status === 'Overdue' || (a.status === 'Assigned' && a.id === 'asgn-9'),
      };
    });

  const handleMove = (index: number, dir: -1 | 1) => {
    const next = index + dir;
    if (next < 0 || next >= criteria.length) return;
    const copy = [...criteria];
    const tmp = copy[next];
    copy[next] = copy[index];
    copy[index] = tmp;
    setCriteria(copy);
  };

  const handleRemove = (id: string) => {
    setCriteria(criteria.filter((c) => c.id !== id));
  };

  const handleAddCriterion = () => {
    if (!newLabel.trim()) return;
    setCriteria([
      ...criteria,
      {
        id: `crit-${Date.now()}`,
        label: newLabel.trim(),
        description: newDesc.trim() || 'Evaluate this criterion on a 1–5 scale.',
        type: 'scale',
        minScore: 1,
        maxScore: 5,
        required: true,
      },
    ]);
    setNewLabel('');
    setNewDesc('');
  };

  const handleSaveConfig = () => {
    updateReviewFormConfig({
      conferenceId: activeConference.id,
      model,
      criteria,
      minOverallScore: 1,
      maxOverallScore: 5,
    });
  };

  return (
    <div className="space-y-space-xl">
      {/* Header matching original review-settings.html */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md pb-space-md">
        <div>
          <span className="font-label-sm text-label-sm text-secondary uppercase tracking-wider font-semibold block mb-1">
            Conference Operations / Review Settings
          </span>
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
            Review Settings
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Configure peer review forms, scoring rubrics, anonymity rules, and monitor overdue evaluations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm shrink-0">
          <button
            type="button"
            onClick={() => setPreviewOpen((p) => !p)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 text-on-surface font-label-md hover:bg-surface-container-low cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">visibility</span>
            <span>{previewOpen ? 'Hide Preview' : 'Preview Live Form'}</span>
          </button>
          <button
            type="button"
            onClick={handleSaveConfig}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded bg-primary text-on-primary font-label-md hover:bg-primary-container shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">save</span>
            <span>Save Settings</span>
          </button>
        </div>
      </div>

      {/* 4 Summary Cards matching review-settings.html */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter">
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Review Format</span>
          <div className="font-headline-sm text-on-surface mt-1 capitalize">{model.replace('-', ' ')}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Active identity visibility rule</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Scoring Rubric</span>
          <div className="font-headline-sm text-on-surface mt-1">1–5 Scale</div>
          <p className="font-body-sm text-on-surface-variant mt-1">{criteria.length} criteria dimensions</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Review Deadline</span>
          <div className="font-headline-sm text-on-surface mt-1 font-code-sm">
            {activeConference.cfp?.deadlines.review || '2026-12-05'}
          </div>
          <p className="font-body-sm text-on-surface-variant mt-1">Strict cutoff enforcement</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Quota per Reviewer</span>
          <div className="font-headline-sm text-on-surface mt-1">
            Max {assignmentConstraints.maxPapersPerReviewer} Papers
          </div>
          <p className="font-body-sm text-on-surface-variant mt-1">
            {assignmentConstraints.reviewersPerPaper} reviewers/paper target
          </p>
        </div>
      </div>

      {/* Review Format Selector */}
      <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-space-md">
        <div>
          <h2 className="font-headline-sm text-on-surface">Peer Review Identity Model</h2>
          <p className="font-body-sm text-on-surface-variant">
            Determines author and reviewer visibility across Reviewer and Chair workspaces.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-space-md">
          {[
            {
              id: 'double-blind' as const,
              title: 'Double-Blind Review',
              desc: 'Authors and reviewers remain mutually anonymous during evaluation.',
            },
            {
              id: 'single-blind' as const,
              title: 'Single-Blind Review',
              desc: 'Reviewers can view author names & affiliations; reviewers remain hidden.',
            },
            {
              id: 'open' as const,
              title: 'Open Review',
              desc: 'Identities and evaluation reports are signed and visible.',
            },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setModel(opt.id)}
              className={`p-space-md rounded-lg border text-left transition-all cursor-pointer ${
                model === opt.id
                  ? 'border-primary bg-surface-container-low ring-1 ring-primary'
                  : 'border-outline-variant/40 bg-surface-container-lowest hover:bg-surface-container-low/50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-title-md text-on-surface">{opt.title}</span>
                {model === opt.id && (
                  <span className="material-symbols-outlined text-primary text-[18px]">check_circle</span>
                )}
              </div>
              <p className="font-body-sm text-on-surface-variant mt-1">{opt.desc}</p>
            </button>
          ))}
        </div>
      </div>

      {previewOpen && (
        <div className="rounded-lg bg-surface-container-low border border-primary/25 p-space-xl space-y-3">
          <h3 className="font-headline-sm text-on-surface">
            Live Reviewer Evaluation Preview ({model})
          </h3>
          {criteria.map((c, idx) => (
            <div key={c.id} className="p-3 rounded bg-surface-container-lowest flex items-center justify-between">
              <div>
                <p className="font-title-md text-on-surface">
                  {idx + 1}. {c.label}
                </p>
                <p className="font-body-sm text-secondary">{c.description}</p>
              </div>
              <span className="font-code-sm text-primary">1–5 Scale</span>
            </div>
          ))}
        </div>
      )}

      {/* Configurable Rubric Dimensions */}
      <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-space-md">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-headline-sm text-on-surface">Review Form &amp; Scoring Rubrics</h2>
            <p className="font-body-sm text-on-surface-variant">
              Add, reorder, or remove scoring criteria rendered dynamically on Reviewer forms.
            </p>
          </div>
          <span className="px-2 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label-sm font-semibold">
            {criteria.length} Criteria
          </span>
        </div>

        <div className="space-y-2">
          {criteria.map((crit, index) => (
            <div
              key={crit.id}
              className="p-space-md rounded bg-surface-container-low flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                <div className="flex flex-col">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => handleMove(index, -1)}
                    className="text-secondary hover:text-primary disabled:opacity-30 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">keyboard_arrow_up</span>
                  </button>
                  <button
                    type="button"
                    disabled={index === criteria.length - 1}
                    onClick={() => handleMove(index, 1)}
                    className="text-secondary hover:text-primary disabled:opacity-30 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">keyboard_arrow_down</span>
                  </button>
                </div>
                <div>
                  <p className="font-title-md text-on-surface">{crit.label}</p>
                  <p className="font-body-sm text-on-surface-variant">{crit.description}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRemove(crit.id)}
                className="text-secondary hover:text-error cursor-pointer"
                aria-label={`Remove ${crit.label}`}
              >
                <span className="material-symbols-outlined text-[18px]">delete</span>
              </button>
            </div>
          ))}
        </div>

        <div className="p-space-md rounded border border-dashed border-outline-variant bg-surface-container-low/40 space-y-3">
          <span className="font-title-md text-on-surface block">Add Custom Evaluation Criterion</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Criterion label (e.g. Reproducibility)"
              className="px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
            />
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Guidance prompt for reviewers..."
              className="px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
            />
          </div>
          <button
            type="button"
            disabled={!newLabel.trim()}
            onClick={handleAddCriterion}
            className="h-8 px-4 rounded bg-secondary-container text-on-secondary-container font-label-md hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            + Add Criterion
          </button>
        </div>
      </div>

      {/* Review Progress & Overdue Reminders (E8-US2) */}
      <div className="rounded-lg bg-surface-container-lowest shadow-sm overflow-hidden">
        <div className="p-space-lg border-b border-surface-container-low">
          <h2 className="font-headline-sm text-on-surface">Review Progress &amp; Overdue Monitor</h2>
          <p className="font-body-sm text-on-surface-variant">
            Track assigned evaluations and send simulated reminders for pending or overdue submissions.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-container-low border-b border-surface-container-high font-label-sm text-secondary uppercase">
                <th className="px-space-lg py-3">Paper</th>
                <th className="px-space-md py-3">Assigned Reviewer</th>
                <th className="px-space-md py-3">Status</th>
                <th className="px-space-md py-3">Due Date</th>
                <th className="px-space-lg py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container-low text-xs">
              {progressList.map((item) => (
                <tr key={item.assignment.id} className="hover:bg-surface-container-low/60">
                  <td className="px-space-lg py-3 font-code-sm font-bold text-primary">
                    {item.assignment.paperId}
                  </td>
                  <td className="px-space-md py-3">
                    <p className="font-title-md text-on-surface">
                      {item.reviewer?.name || item.assignment.reviewerId}
                    </p>
                    <p className="font-body-sm text-secondary">{item.reviewer?.email}</p>
                  </td>
                  <td className="px-space-md py-3">
                    <span
                      className={`px-2 py-0.5 rounded font-label-sm font-semibold uppercase ${
                        item.assignment.status === 'Completed'
                          ? 'bg-tertiary-container text-on-tertiary-container'
                          : item.isOverdue
                          ? 'bg-error-container text-on-error-container'
                          : 'bg-secondary-container text-on-secondary-container'
                      }`}
                    >
                      {item.isOverdue && item.assignment.status !== 'Completed'
                        ? 'OVERDUE'
                        : item.assignment.status}
                    </span>
                  </td>
                  <td className="px-space-md py-3 font-code-sm text-secondary">
                    {activeConference.cfp?.deadlines.review || '2026-12-05'}
                  </td>
                  <td className="px-space-lg py-3 text-right">
                    {item.assignment.status !== 'Completed' ? (
                      <button
                        type="button"
                        onClick={() =>
                          addToast(
                            'Reminder Sent',
                            `Review reminder dispatched to ${item.reviewer?.name || 'Reviewer'} for ${item.assignment.paperId}.`,
                            'info'
                          )
                        }
                        className="h-8 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 font-label-md hover:bg-surface-container-low cursor-pointer"
                      >
                        Send Reminder
                      </button>
                    ) : (
                      <span className="font-label-sm text-primary font-semibold">Completed</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
