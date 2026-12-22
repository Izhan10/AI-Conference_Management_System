import React, { useState, useEffect } from 'react';
import { useApp } from '../../store/AppContext';
import { CallForPapers } from '../../types';
import { exportToCsv } from '../../services/mockFiles';

export const ChairCfpPage: React.FC = () => {
  const { activeConference, updateCFP, addToast } = useApp();

  const buildInitialCfp = (): CallForPapers =>
    activeConference.cfp || {
      conferenceId: activeConference.id,
      tracks: [
        'Artificial Intelligence & Machine Learning',
        'Computer Vision & Multimedia',
        'Distributed & Cloud Systems',
        'Software Engineering & Security',
      ],
      deadlines: {
        submission: '2026-11-20',
        bidding: '2026-11-25',
        review: '2026-12-05',
        notification: '2026-12-15',
        cameraReady: '2026-12-28',
      },
      rules: {
        allowedFileTypes: ['application/pdf'],
        maxFileSizeBytes: 15 * 1024 * 1024,
        maxAuthors: 8,
        paperTypes: ['Full Paper', 'Short Paper', 'Poster'],
        formattingInstructions: 'IEEE 2-column format, maximum 8 pages excluding references.',
      },
      guidelines: 'All papers undergo double-blind peer review. Anonymize all author citations.',
      published: true,
    };

  const [activeTab, setActiveTab] = useState<'dates' | 'rules' | 'formatting' | 'tracks'>('dates');
  const [tracks, setTracks] = useState<string[]>(buildInitialCfp().tracks);
  const [newTrack, setNewTrack] = useState('');
  const [deadlines, setDeadlines] = useState(buildInitialCfp().deadlines);
  const [maxMb, setMaxMb] = useState<number>(
    Math.round(buildInitialCfp().rules.maxFileSizeBytes / (1024 * 1024))
  );
  const [maxAuthors, setMaxAuthors] = useState<number>(buildInitialCfp().rules.maxAuthors);
  const [paperTypesText, setPaperTypesText] = useState(buildInitialCfp().rules.paperTypes.join(', '));
  const [formatting, setFormatting] = useState(buildInitialCfp().rules.formattingInstructions);
  const [guidelines, setGuidelines] = useState(buildInitialCfp().guidelines);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    const c = buildInitialCfp();
    setTracks(c.tracks);
    setDeadlines(c.deadlines);
    setMaxMb(Math.round(c.rules.maxFileSizeBytes / (1024 * 1024)));
    setMaxAuthors(c.rules.maxAuthors);
    setPaperTypesText(c.rules.paperTypes.join(', '));
    setFormatting(c.rules.formattingInstructions);
    setGuidelines(c.guidelines);
    setValidationError(null);
  }, [activeConference.id]);

  const handleAddTrack = () => {
    if (!newTrack.trim() || tracks.includes(newTrack.trim())) return;
    setTracks([...tracks, newTrack.trim()]);
    setNewTrack('');
  };

  const handleRemoveTrack = (track: string) => {
    setTracks(tracks.filter((t) => t !== track));
  };

  const handleSave = async () => {
    setValidationError(null);
    const retainedTopics = activeConference.cfp?.trackTopics
      ? Object.fromEntries(
          Object.entries(activeConference.cfp.trackTopics).filter(([trackName]) =>
            tracks.includes(trackName)
          )
        )
      : undefined;

    const cfpPayload: CallForPapers = {
      conferenceId: activeConference.id,
      tracks,
      ...(retainedTopics && Object.keys(retainedTopics).length > 0
        ? { trackTopics: retainedTopics }
        : {}),
      deadlines,
      rules: {
        allowedFileTypes: ['application/pdf'],
        maxFileSizeBytes: maxMb * 1024 * 1024,
        maxAuthors,
        paperTypes: paperTypesText
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean),
        formattingInstructions: formatting,
      },
      guidelines,
      published: true,
    };

    const res = await updateCFP(activeConference.id, cfpPayload);
    if (!res.success) {
      setValidationError(res.error || 'Date order inconsistency detected.');
    }
  };

  const handleExportSchedule = () => {
    exportToCsv(
      `${activeConference.acronym}_CFP_Milestones.csv`,
      ['Milestone', 'Deadline (AoE)'],
      [
        ['Paper Submission Deadline', deadlines.submission],
        ['Reviewer Bidding Closes', deadlines.bidding],
        ['Peer Review Completion', deadlines.review],
        ['Author Notification', deadlines.notification],
        ['Camera-Ready Freeze', deadlines.cameraReady],
      ]
    );
    addToast('CFP Schedule Exported', 'Milestone deadlines downloaded.', 'success');
  };

  return (
    <div className="space-y-space-xl">
      {/* Header matching original call-for-papers.html */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md pb-space-md">
        <div>
          <span className="font-label-sm text-label-sm text-secondary uppercase tracking-wider font-semibold block mb-1">
            Conference Operations / Call for Papers
          </span>
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
            Call for Papers Configuration
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Configure submission deadlines, author guidelines, rules, and subject tracks for{' '}
            <strong className="text-on-surface">
              {activeConference.acronym} {activeConference.year}
            </strong>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm shrink-0">
          <button
            type="button"
            onClick={handleExportSchedule}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 text-on-surface font-label-md text-label-md hover:bg-surface-container-low cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">download</span>
            <span>Export Schedule</span>
          </button>
          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 text-on-surface font-label-md text-label-md hover:bg-surface-container-low cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">visibility</span>
            <span>{showPreview ? 'Hide Preview' : 'Preview Public Call Page'}</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">done_all</span>
            <span>Save Configuration</span>
          </button>
        </div>
      </div>

      {/* Validation Error Banner */}
      {validationError && (
        <div className="rounded-lg bg-error-container p-space-md text-on-error-container flex items-start gap-space-sm">
          <span className="material-symbols-outlined text-[20px] shrink-0">error</span>
          <div>
            <p className="font-title-md text-title-md">Chronological Deadline Invariant Failed</p>
            <p className="font-body-sm text-body-sm mt-0.5">{validationError}</p>
          </div>
        </div>
      )}

      {/* Live Preview Panel */}
      {showPreview && (
        <div className="rounded-lg bg-surface-container-low border border-primary/25 p-space-xl space-y-space-md">
          <div className="flex items-center justify-between pb-space-sm border-b border-surface-container-high">
            <div>
              <span className="font-label-sm text-primary uppercase font-semibold">
                Public Author Call Preview
              </span>
              <h2 className="font-headline-sm text-headline-sm text-on-surface">
                {activeConference.name} ({activeConference.acronym} {activeConference.year})
              </h2>
            </div>
            <span className="px-2.5 py-0.5 rounded bg-tertiary-container text-on-tertiary-container font-label-sm font-semibold">
              Published
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div>
              <h4 className="font-title-md text-on-surface mb-2">Tracks ({tracks.length})</h4>
              <ul className="list-disc list-inside space-y-1 text-on-surface-variant">
                {tracks.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
            <div className="space-y-1 font-code-sm text-on-surface">
              <p>Submission Deadline: {deadlines.submission}</p>
              <p>Reviewer Bidding: {deadlines.bidding}</p>
              <p>Review Completion: {deadlines.review}</p>
              <p>Notification Date: {deadlines.notification}</p>
              <p>Camera-Ready Due: {deadlines.cameraReady}</p>
            </div>
          </div>
        </div>
      )}

      {/* 4 Tabs matching original call-for-papers.html */}
      <div className="flex flex-wrap items-center gap-2 border-b border-surface-container-high pb-3">
        {[
          { id: 'dates' as const, label: 'Dates & Deadlines' },
          { id: 'rules' as const, label: 'Submission Rules' },
          { id: 'formatting' as const, label: 'Formatting & Referencing' },
          { id: 'tracks' as const, label: `Tracks (${tracks.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 rounded font-label-md text-label-md transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'bg-primary text-on-primary font-semibold'
                : 'bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'dates' && (
        <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-space-lg">
          <div className="flex items-start justify-between gap-4 border-b border-surface-container-low pb-space-md">
            <div className="flex items-start gap-3">
              <span className="material-symbols-outlined text-primary text-[22px] mt-0.5">
                calendar_month
              </span>
              <div>
                <h2 className="font-headline-sm text-headline-sm text-on-surface">
                  Core Review Milestones
                </h2>
                <p className="font-body-sm text-on-surface-variant mt-0.5">
                  Chronological order enforced: Submission &lt; Bidding &lt; Review &lt; Notification &lt; Camera-Ready.
                </p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded bg-secondary-container text-on-secondary-container font-code-sm shrink-0">
              AoE (UTC-12)
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-space-md">
            {[
              {
                key: 'submission' as const,
                title: 'Full Paper Submission Deadline',
                desc: 'Complete manuscript upload cut-off for all authors.',
              },
              {
                key: 'bidding' as const,
                title: 'Reviewer Bidding Closes',
                desc: 'Program Committee paper bidding window closes.',
              },
              {
                key: 'review' as const,
                title: 'Peer Review Completion Deadline',
                desc: 'Assigned reviewers must finalize ratings & reports.',
              },
              {
                key: 'notification' as const,
                title: 'Final Notification Date',
                desc: 'Decisions and review synthesis released to authors.',
              },
              {
                key: 'cameraReady' as const,
                title: 'Camera-Ready Deadline',
                desc: 'Final archival print bundle & presenter lock.',
              },
            ].map((m) => (
              <div key={m.key} className="p-space-md rounded-lg bg-surface-container-low space-y-2">
                <p className="font-title-md text-title-md text-on-surface">{m.title}</p>
                <p className="font-body-sm text-on-surface-variant">{m.desc}</p>
                <input
                  type="date"
                  value={deadlines[m.key]}
                  onChange={(e) => setDeadlines({ ...deadlines, [m.key]: e.target.value })}
                  className="w-full px-3 py-1.5 rounded border border-outline-variant/60 bg-surface-container-lowest font-code-sm text-on-surface"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'rules' && (
        <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-space-lg">
          <h2 className="font-headline-sm text-headline-sm text-on-surface">
            Submission Constraints &amp; Intake Rules
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-md">
            <div>
              <label className="block font-label-md text-on-surface mb-1">Max File Size (MB)</label>
              <input
                type="number"
                min={1}
                max={50}
                value={maxMb}
                onChange={(e) => setMaxMb(Number(e.target.value))}
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
              />
            </div>
            <div>
              <label className="block font-label-md text-on-surface mb-1">Max Co-Authors Allowed</label>
              <input
                type="number"
                min={1}
                max={25}
                value={maxAuthors}
                onChange={(e) => setMaxAuthors(Number(e.target.value))}
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
              />
            </div>
          </div>
          <div>
            <label className="block font-label-md text-on-surface mb-1">
              Allowed Paper Categories (comma-separated)
            </label>
            <input
              type="text"
              value={paperTypesText}
              onChange={(e) => setPaperTypesText(e.target.value)}
              className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
            />
          </div>
        </div>
      )}

      {activeTab === 'formatting' && (
        <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-space-lg">
          <h2 className="font-headline-sm text-headline-sm text-on-surface">
            Formatting &amp; Referencing Guidelines
          </h2>
          <div>
            <label className="block font-label-md text-on-surface mb-1">Formatting Instructions</label>
            <textarea
              rows={3}
              value={formatting}
              onChange={(e) => setFormatting(e.target.value)}
              className="w-full p-3 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
            />
          </div>
          <div>
            <label className="block font-label-md text-on-surface mb-1">
              Review Policy &amp; Ethical Guidelines
            </label>
            <textarea
              rows={4}
              value={guidelines}
              onChange={(e) => setGuidelines(e.target.value)}
              className="w-full p-3 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
            />
          </div>
        </div>
      )}

      {activeTab === 'tracks' && (
        <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-space-md">
          <h2 className="font-headline-sm text-headline-sm text-on-surface">
            Conference Subject Tracks ({tracks.length})
          </h2>
          <div className="space-y-2">
            {tracks.map((track) => (
              <div
                key={track}
                className="flex items-center justify-between p-3 rounded bg-surface-container-low"
              >
                <span className="font-title-md text-title-md text-on-surface">{track}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveTrack(track)}
                  className="text-secondary hover:text-error cursor-pointer"
                  aria-label={`Remove ${track}`}
                >
                  <span className="material-symbols-outlined text-[18px]">delete</span>
                </button>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 pt-2">
            <input
              type="text"
              value={newTrack}
              onChange={(e) => setNewTrack(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddTrack();
                }
              }}
              placeholder="Enter new track title..."
              className="flex-1 px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
            />
            <button
              type="button"
              onClick={handleAddTrack}
              className="h-9 px-4 rounded bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container cursor-pointer"
            >
              Add Track
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
