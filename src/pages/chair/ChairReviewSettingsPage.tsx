import React, { useEffect, useState } from 'react';
import { useApp } from '../../store/AppContext';
import { ReviewCriterion, ReviewFormConfig } from '../../types';

const splitOptions = (raw: string): string[] =>
  Array.from(
    new Set(
      raw
        .split(/\r?\n|,/)
        .map((entry) => entry.trim())
        .filter(Boolean)
    )
  );

const parseScore = (raw: string): number | undefined => {
  if (raw.trim() === '') return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const validateCriterion = (criterion: ReviewCriterion, index: number): string | null => {
  const label = (criterion.label ?? '').trim();
  if (!label) {
    return `Criterion ${index + 1} needs a label.`;
  }
  if (criterion.type === 'scale') {
    const min = criterion.minScore;
    const max = criterion.maxScore;
    if (
      typeof min !== 'number' ||
      typeof max !== 'number' ||
      !Number.isInteger(min) ||
      !Number.isInteger(max) ||
      min < 0 ||
      max > 100 ||
      min >= max
    ) {
      return `Criterion "${label}" needs a valid integer scale with minimum lower than maximum (0–100).`;
    }
  }
  if (criterion.type === 'choice') {
    const options = (criterion.options ?? []).map((option) => option.trim()).filter(Boolean);
    if (options.length < 2) {
      return `Criterion "${label}" needs at least two choices.`;
    }
  }
  return null;
};

const criterionSummary = (criterion: ReviewCriterion): string => {
  if (criterion.type === 'scale') {
    return `${criterion.minScore ?? 1}–${criterion.maxScore ?? 5} Scale`;
  }
  if (criterion.type === 'choice') {
    return 'Multiple Choice';
  }
  return 'Comment Field';
};

export const ChairReviewSettingsPage: React.FC = () => {
  const {
    reviewFormConfig,
    reviewFormConfigured,
    reviewFormLoading,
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
  const [minOverallScore, setMinOverallScore] = useState<number>(reviewFormConfig.minOverallScore);
  const [maxOverallScore, setMaxOverallScore] = useState<number>(reviewFormConfig.maxOverallScore);
  const [newLabel, setNewLabel] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newType, setNewType] = useState<ReviewCriterion['type']>('scale');
  const [newMinScore, setNewMinScore] = useState('1');
  const [newMaxScore, setNewMaxScore] = useState('5');
  const [newOptions, setNewOptions] = useState('Option 1\nOption 2');
  const [newRequired, setNewRequired] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    setModel(reviewFormConfig.model);
    setCriteria(
      reviewFormConfig.criteria.map((criterion) => ({
        ...criterion,
        ...(criterion.options ? { options: [...criterion.options] } : {}),
      }))
    );
    setMinOverallScore(reviewFormConfig.minOverallScore);
    setMaxOverallScore(reviewFormConfig.maxOverallScore);
    setFormError(null);
  }, [reviewFormConfig]);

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

  const updateCriterion = (id: string, patch: Partial<ReviewCriterion>) => {
    setCriteria((prev) =>
      prev.map((criterion) => (criterion.id === id ? { ...criterion, ...patch } : criterion))
    );
  };

  const handleTypeChange = (criterion: ReviewCriterion, type: ReviewCriterion['type']) => {
    if (type === 'scale') {
      updateCriterion(criterion.id, {
        type,
        minScore: criterion.minScore ?? 1,
        maxScore: criterion.maxScore ?? 5,
        options: undefined,
      });
    } else if (type === 'choice') {
      updateCriterion(criterion.id, {
        type,
        minScore: undefined,
        maxScore: undefined,
        options:
          criterion.options && criterion.options.length >= 2
            ? criterion.options
            : ['Option 1', 'Option 2'],
      });
    } else {
      updateCriterion(criterion.id, {
        type,
        minScore: undefined,
        maxScore: undefined,
        options: undefined,
      });
    }
  };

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
    const label = newLabel.trim();
    if (!label) return;
    const candidate: ReviewCriterion = {
      id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label,
      description: newDesc.trim(),
      type: newType,
      ...(newType === 'scale'
        ? {
            minScore: parseScore(newMinScore),
            maxScore: parseScore(newMaxScore),
          }
        : {}),
      ...(newType === 'choice' ? { options: splitOptions(newOptions) } : {}),
      required: newRequired,
    };
    const validationError = validateCriterion(candidate, criteria.length);
    if (validationError) {
      setFormError(validationError);
      addToast('Criterion Invalid', validationError, 'error');
      return;
    }
    setCriteria([...criteria, candidate]);
    setNewLabel('');
    setNewDesc('');
    setFormError(null);
  };

  const handleSaveConfig = async () => {
    setFormError(null);
    if (criteria.length === 0) {
      const message = 'Add at least one criterion before saving the review form.';
      setFormError(message);
      addToast('Review Form Invalid', message, 'error');
      return;
    }
    for (let index = 0; index < criteria.length; index += 1) {
      const validationError = validateCriterion(criteria[index], index);
      if (validationError) {
        setFormError(validationError);
        addToast('Review Form Invalid', validationError, 'error');
        return;
      }
    }
    if (
      !Number.isInteger(minOverallScore) ||
      !Number.isInteger(maxOverallScore) ||
      minOverallScore < 0 ||
      maxOverallScore > 100 ||
      minOverallScore >= maxOverallScore
    ) {
      const message = 'Overall evaluation needs a valid integer scale with minimum lower than maximum.';
      setFormError(message);
      addToast('Review Form Invalid', message, 'error');
      return;
    }

    setSaving(true);
    const result = await updateReviewFormConfig({
      conferenceId: activeConference.id,
      model,
      criteria: criteria.map((criterion, index) => ({
        ...criterion,
        label: criterion.label.trim(),
        description: (criterion.description ?? '').trim(),
        ...(criterion.type === 'scale'
          ? { minScore: criterion.minScore, maxScore: criterion.maxScore }
          : { minScore: undefined, maxScore: undefined }),
        ...(criterion.type === 'choice'
          ? {
              options: Array.from(
                new Set(
                  (criterion.options ?? []).map((option) => option.trim()).filter(Boolean)
                )
              ),
            }
          : { options: undefined }),
        sortOrder: index,
      })),
      minOverallScore,
      maxOverallScore,
    });
    setSaving(false);
    if (!result.success) {
      setFormError(result.error || 'Could not save the review form.');
    }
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
            onClick={() => void handleSaveConfig()}
            disabled={saving || reviewFormLoading}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded bg-primary text-on-primary font-label-md hover:bg-primary-container shadow-sm cursor-pointer disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[18px]">save</span>
            <span>{saving ? 'Saving...' : 'Save Settings'}</span>
          </button>
        </div>
      </div>

      {reviewFormLoading && (
        <div className="rounded-lg bg-surface-container-low border border-outline-variant/40 p-4 font-body-sm text-on-surface-variant">
          Loading the saved review form for {activeConference.acronym}...
        </div>
      )}

      {!reviewFormLoading && !reviewFormConfigured && (
        <div className="rounded-lg bg-surface-container-low border border-outline-variant/40 p-4 font-body-sm text-on-surface-variant">
          No review form has been saved for {activeConference.acronym} yet. Add at least one criterion
          and save to publish it to this conference’s Reviewers.
        </div>
      )}

      {formError && (
        <div className="rounded-lg bg-error-container border border-error/30 p-4 font-body-sm text-on-error-container">
          {formError}
        </div>
      )}

      {/* 4 Summary Cards matching review-settings.html */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter">
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Review Format</span>
          <div className="font-headline-sm text-on-surface mt-1 capitalize">{model.replace('-', ' ')}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Active identity visibility rule</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Scoring Rubric</span>
          <div className="font-headline-sm text-on-surface mt-1">
            {minOverallScore}–{maxOverallScore} Scale
          </div>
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
          {criteria.length === 0 && (
            <p className="font-body-sm text-secondary">No criteria have been added yet.</p>
          )}
          {criteria.map((c, idx) => (
            <div key={c.id} className="p-3 rounded bg-surface-container-lowest flex items-start justify-between gap-3">
              <div>
                <p className="font-title-md text-on-surface">
                  {idx + 1}. {c.label || 'Untitled criterion'}
                  {c.required ? ' *' : ' (optional)'}
                </p>
                {c.description && <p className="font-body-sm text-secondary">{c.description}</p>}
                {c.type === 'choice' && (
                  <p className="font-body-sm text-secondary">
                    Choices: {(c.options ?? []).join(', ') || 'None'}
                  </p>
                )}
              </div>
              <span className="font-code-sm text-primary whitespace-nowrap">
                {criterionSummary(c)}
              </span>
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
              Add, edit, reorder, or remove criteria rendered dynamically on Reviewer forms.
            </p>
          </div>
          <span className="px-2 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label-sm font-semibold">
            {criteria.length} Criteria
          </span>
        </div>

        <div className="space-y-3">
          {criteria.map((crit, index) => (
            <div
              key={crit.id}
              className="p-space-md rounded bg-surface-container-low space-y-3 border border-outline-variant/30"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex flex-col">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => handleMove(index, -1)}
                      className="text-secondary hover:text-primary disabled:opacity-30 cursor-pointer"
                      aria-label={`Move ${crit.label || 'criterion'} up`}
                    >
                      <span className="material-symbols-outlined text-[16px]">keyboard_arrow_up</span>
                    </button>
                    <button
                      type="button"
                      disabled={index === criteria.length - 1}
                      onClick={() => handleMove(index, 1)}
                      className="text-secondary hover:text-primary disabled:opacity-30 cursor-pointer"
                      aria-label={`Move ${crit.label || 'criterion'} down`}
                    >
                      <span className="material-symbols-outlined text-[16px]">keyboard_arrow_down</span>
                    </button>
                  </div>
                  <span className="font-code-sm text-secondary">#{index + 1}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-surface-container-lowest text-secondary font-label-sm">
                    {criterionSummary(crit)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemove(crit.id)}
                    className="text-secondary hover:text-error cursor-pointer"
                    aria-label={`Remove ${crit.label || 'criterion'}`}
                  >
                    <span className="material-symbols-outlined text-[18px]">delete</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="space-y-1 md:col-span-1">
                  <span className="font-label-sm text-secondary">Label</span>
                  <input
                    type="text"
                    value={crit.label}
                    onChange={(e) => updateCriterion(crit.id, { label: e.target.value })}
                    placeholder="Criterion label"
                    className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
                  />
                </label>
                <label className="space-y-1 md:col-span-2">
                  <span className="font-label-sm text-secondary">Comment / guidance field</span>
                  <input
                    type="text"
                    value={crit.description}
                    onChange={(e) => updateCriterion(crit.id, { description: e.target.value })}
                    placeholder="Guidance prompt shown to reviewers"
                    className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start">
                <label className="space-y-1">
                  <span className="font-label-sm text-secondary">Response type</span>
                  <select
                    value={crit.type}
                    onChange={(e) =>
                      handleTypeChange(crit, e.target.value as ReviewCriterion['type'])
                    }
                    className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
                  >
                    <option value="scale">Scale</option>
                    <option value="text">Comment field (free text)</option>
                    <option value="choice">Multiple choice</option>
                  </select>
                </label>

                {crit.type === 'scale' && (
                  <div className="grid grid-cols-2 gap-2 md:col-span-2">
                    <label className="space-y-1">
                      <span className="font-label-sm text-secondary">Minimum score</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={crit.minScore ?? ''}
                        onChange={(e) =>
                          updateCriterion(crit.id, { minScore: parseScore(e.target.value) })
                        }
                        className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-label-sm text-secondary">Maximum score</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={crit.maxScore ?? ''}
                        onChange={(e) =>
                          updateCriterion(crit.id, { maxScore: parseScore(e.target.value) })
                        }
                        className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
                      />
                    </label>
                  </div>
                )}

                {crit.type === 'choice' && (
                  <label className="space-y-1 md:col-span-2">
                    <span className="font-label-sm text-secondary">Choices (one per line)</span>
                    <textarea
                      rows={2}
                      value={(crit.options ?? []).join('\n')}
                      onChange={(e) =>
                        updateCriterion(crit.id, { options: e.target.value.split(/\r?\n/) })
                      }
                      className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
                    />
                  </label>
                )}

                {crit.type === 'text' && (
                  <div className="md:col-span-2 flex items-end">
                    <p className="font-body-sm text-on-surface-variant">
                      Reviewers will see a free-text comment field for this criterion.
                    </p>
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 font-body-sm text-on-surface-variant cursor-pointer">
                <input
                  type="checkbox"
                  checked={crit.required}
                  onChange={(e) => updateCriterion(crit.id, { required: e.target.checked })}
                />
                <span>Required before a Review can be submitted</span>
              </label>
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
              placeholder="Comment / guidance prompt for reviewers..."
              className="px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <label className="space-y-1">
              <span className="font-label-sm text-secondary">Response type</span>
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as ReviewCriterion['type'])}
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
              >
                <option value="scale">Scale</option>
                <option value="text">Comment field (free text)</option>
                <option value="choice">Multiple choice</option>
              </select>
            </label>
            {newType === 'scale' && (
              <>
                <label className="space-y-1">
                  <span className="font-label-sm text-secondary">Minimum score</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={newMinScore}
                    onChange={(e) => setNewMinScore(e.target.value)}
                    className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-label-sm text-secondary">Maximum score</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={newMaxScore}
                    onChange={(e) => setNewMaxScore(e.target.value)}
                    className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
                  />
                </label>
              </>
            )}
            {newType === 'choice' && (
              <label className="space-y-1 sm:col-span-2">
                <span className="font-label-sm text-secondary">Choices (one per line)</span>
                <textarea
                  rows={2}
                  value={newOptions}
                  onChange={(e) => setNewOptions(e.target.value)}
                  className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
                />
              </label>
            )}
            {newType === 'text' && (
              <p className="sm:col-span-2 font-body-sm text-on-surface-variant">
                Adds a free-text comment field to the Reviewer form.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 font-body-sm text-on-surface-variant cursor-pointer">
              <input
                type="checkbox"
                checked={newRequired}
                onChange={(e) => setNewRequired(e.target.checked)}
              />
              <span>Required</span>
            </label>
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
