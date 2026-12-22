import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { Modal } from '../../components/ui/Modal';

export const ChairCreateConferencePage: React.FC = () => {
  const { createConference, addToast, currentUser } = useApp();
  const navigate = useNavigate();

  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);

  const [name, setName] = useState('International Conference on Autonomous Robotics & Perception');
  const [acronym, setAcronym] = useState('ICARP');
  const [series, setSeries] = useState('IEEE / ACM Robotics & Automation Joint Series');
  const [description, setDescription] = useState(
    'Premier global forum for embodied AI, spatial perception, autonomous vehicle navigation, and robotic manipulation systems.'
  );
  const [tracks, setTracks] = useState<string[]>([
    'Embodied AI & Foundation Models',
    'Autonomous Navigation & SLAM',
    'Sensor Fusion & Spatial Perception',
    'Robotic Manipulation & Grasping',
  ]);
  const [newTrackInput, setNewTrackInput] = useState('');

  const [venue, setVenue] = useState('Convention Center, Islamabad & Hybrid Virtual');
  const [website, setWebsite] = useState('https://icarp2027.cust.edu.pk');
  const [contactEmail, setContactEmail] = useState('chair@icarp2027.org');
  const [year, setYear] = useState<number>(2027);
  const [dates, setDates] = useState('November 12–14, 2027');
  const [format, setFormat] = useState<'hybrid' | 'in-person' | 'virtual'>('hybrid');

  const [submissionDeadline, setSubmissionDeadline] = useState('2027-06-15');
  const [biddingDeadline, setBiddingDeadline] = useState('2027-06-25');
  const [reviewDeadline, setReviewDeadline] = useState('2027-07-20');
  const [notificationDeadline, setNotificationDeadline] = useState('2027-08-05');
  const [cameraReadyDeadline, setCameraReadyDeadline] = useState('2027-08-25');

  const [guidelinesModalOpen, setGuidelinesModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleAddTrack = () => {
    if (!newTrackInput.trim()) return;
    if (!tracks.includes(newTrackInput.trim())) {
      setTracks([...tracks, newTrackInput.trim()]);
    }
    setNewTrackInput('');
  };

  const handleRemoveTrack = (trackToRemove: string) => {
    if (tracks.length <= 1) {
      addToast('Minimum Track Required', 'At least one track must be defined.', 'warning');
      return;
    }
    setTracks(tracks.filter((t) => t !== trackToRemove));
  };

  const handleSubmitCharter = async () => {
    if (!name.trim() || !acronym.trim() || !contactEmail.trim()) {
      addToast('Validation Failed', 'Provide conference full title, acronym, and secretariat email.', 'warning');
      return;
    }

    if (
      !(
        submissionDeadline < biddingDeadline &&
        biddingDeadline < reviewDeadline &&
        reviewDeadline < notificationDeadline &&
        notificationDeadline < cameraReadyDeadline
      )
    ) {
      addToast(
        'Deadline Order Error',
        'Dates must strictly follow: Submission < Bidding < Review < Notification < Camera-Ready.',
        'error'
      );
      setCurrentStep(2);
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await createConference({
        name: name.trim(),
        acronym: acronym.trim(),
        description: description.trim(),
        venue: venue.trim(),
        website: website.trim() || `https://${acronym.toLowerCase().replace(/[^a-z0-9]/g, '')}.org`,
        contactEmail: contactEmail.trim(),
        year,
        dates: dates.trim(),
        cfp: {
          conferenceId: '',
          tracks,
          deadlines: {
            submission: submissionDeadline,
            bidding: biddingDeadline,
            review: reviewDeadline,
            notification: notificationDeadline,
            cameraReady: cameraReadyDeadline,
          },
          rules: {
            allowedFileTypes: ['application/pdf'],
            maxFileSizeBytes: 15 * 1024 * 1024,
            maxAuthors: 8,
            paperTypes: ['Full Paper', 'Short Paper', 'Poster'],
            formattingInstructions: 'Double-blind PDF manuscript, up to 8 pages excluding references.',
          },
          guidelines: 'All submissions undergo strict double-blind peer review.',
          published: false,
        },
      });
      if (created) navigate('/requests');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-space-xl pb-space-2xl">
      {/* Original create-conference.html header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md pb-space-md border-b border-surface-container-high">
        <div>
          <div className="flex items-center gap-2 font-label-sm text-label-sm text-secondary uppercase tracking-wider mb-1">
            <span>AICMS Portal</span>
            <span>/</span>
            <span>Governance</span>
            <span>/</span>
            <span className="text-primary font-semibold">New Conference Charter</span>
          </div>
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
            Create Academic Conference
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Define conference metadata, review timelines, and submit your charter for Administrator approval.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm shrink-0">
          <button
            type="button"
            onClick={() => navigate('/requests')}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/40 text-on-surface font-label-md text-label-md hover:bg-surface-container-low cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">arrow_back</span>
            <span>My Requests</span>
          </button>
          <button
            type="button"
            onClick={() => addToast('Draft Saved', 'Conference charter draft stored locally.', 'info')}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/40 text-on-surface font-label-md text-label-md hover:bg-surface-container-low cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">save</span>
            <span>Save Draft</span>
          </button>
          <button
            type="button"
            onClick={() => setGuidelinesModalOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/40 text-on-surface font-label-md text-label-md hover:bg-surface-container-low cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">help_outline</span>
            <span>Charter Guidelines</span>
          </button>
        </div>
      </div>

      {/* 3-Step Horizontal Stepper matching original create-conference.html */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-space-md">
        {[
          { step: 1 as const, label: 'Step 01', title: 'Basic Information', sub: 'Metadata, series ID, subject tracks' },
          { step: 2 as const, label: 'Step 02', title: 'Dates & Venue', sub: 'Review cycles, location logistics' },
          { step: 3 as const, label: 'Step 03 • Final', title: 'Review & Submit', sub: 'Approval queue & dispatch policy' },
        ].map((item) => {
          const isCurrent = currentStep === item.step;
          const isDone = currentStep > item.step;
          return (
            <button
              key={item.step}
              type="button"
              onClick={() => setCurrentStep(item.step)}
              className={`p-space-md rounded-lg text-left transition-all cursor-pointer border ${
                isCurrent
                  ? 'bg-primary text-on-primary border-primary shadow-md'
                  : 'bg-surface-container-lowest text-on-surface border-outline-variant/40 hover:bg-surface-container-low'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span
                  className={`font-label-sm text-label-sm uppercase tracking-wider ${
                    isCurrent ? 'text-on-primary/80' : 'text-secondary'
                  }`}
                >
                  {item.label}
                </span>
                {isDone && (
                  <span className="material-symbols-outlined text-[16px] text-on-tertiary-container">
                    check_circle
                  </span>
                )}
              </div>
              <p className="font-title-md text-title-md">{item.title}</p>
              <p
                className={`font-body-sm text-body-sm mt-0.5 truncate ${
                  isCurrent ? 'text-on-primary/80' : 'text-on-surface-variant'
                }`}
              >
                {item.sub}
              </p>
            </button>
          );
        })}
      </div>

      {/* Notice of Administrative Protocol */}
      <div className="rounded-lg bg-surface-container-low border border-outline-variant/30 p-space-md flex items-start gap-space-md">
        <span className="material-symbols-outlined text-primary text-[22px] shrink-0 mt-0.5">
          verified_user
        </span>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-title-md text-title-md text-on-surface">
              Notice of Administrative Protocol
            </span>
            <span className="font-label-sm text-label-sm bg-secondary-container text-on-secondary-container px-2 py-0.5 rounded uppercase font-semibold">
              Institutional Gate · SLA 24–48 Business Hours
            </span>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-1 leading-relaxed">
            Your conference charter will be queued for System Administrator approval. New conferences remain hidden from public Author and Reviewer views until verified.
          </p>
        </div>
      </div>

      {/* STEP 1 */}
      {currentStep === 1 && (
        <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-space-lg">
          <div className="border-b border-surface-container-low pb-space-md">
            <h2 className="font-headline-sm text-headline-sm text-on-surface">
              Core Metadata &amp; Subject Taxonomies
            </h2>
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
              Define official naming, steering body, and primary CFP submission tracks.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-space-md">
            <div className="sm:col-span-2">
              <label className="block font-label-md text-label-md text-on-surface mb-1">
                Conference Full Name *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md text-on-surface"
              />
            </div>
            <div>
              <label className="block font-label-md text-label-md text-on-surface mb-1">
                Acronym *
              </label>
              <input
                type="text"
                value={acronym}
                onChange={(e) => setAcronym(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest font-code-sm text-on-surface uppercase"
              />
            </div>
          </div>

          <div>
            <label className="block font-label-md text-label-md text-on-surface mb-1">
              Affiliated Series / Steering Board
            </label>
            <input
              type="text"
              value={series}
              onChange={(e) => setSeries(e.target.value)}
              className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md text-on-surface"
            />
          </div>

          <div>
            <label className="block font-label-md text-label-md text-on-surface mb-1">
              Scope &amp; Charter Description
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md text-on-surface"
            />
          </div>

          <div>
            <label className="block font-label-md text-label-md text-on-surface mb-1.5">
              Subject Tracks &amp; Taxonomies ({tracks.length})
            </label>
            <div className="flex items-center gap-2 mb-3">
              <input
                type="text"
                value={newTrackInput}
                onChange={(e) => setNewTrackInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddTrack();
                  }
                }}
                placeholder="Add subject track..."
                className="flex-1 px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
              />
              <button
                type="button"
                onClick={handleAddTrack}
                className="h-9 px-4 rounded bg-secondary-container text-on-secondary-container font-label-md text-label-md hover:opacity-90 cursor-pointer"
              >
                + Add Track
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {tracks.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-surface-container-low text-on-surface font-label-md text-label-md border border-outline-variant/30"
                >
                  <span>{t}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveTrack(t)}
                    className="text-secondary hover:text-error cursor-pointer"
                    aria-label={`Remove ${t}`}
                  >
                    <span className="material-symbols-outlined text-[15px]">close</span>
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="flex justify-end pt-space-md border-t border-surface-container-low">
            <button
              type="button"
              onClick={() => setCurrentStep(2)}
              className="inline-flex items-center gap-1.5 h-10 px-5 rounded bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container cursor-pointer"
            >
              <span>Continue to Dates &amp; Venue</span>
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </button>
          </div>
        </div>
      )}

      {/* STEP 2 */}
      {currentStep === 2 && (
        <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-space-lg">
          <div className="border-b border-surface-container-low pb-space-md">
            <h2 className="font-headline-sm text-headline-sm text-on-surface">
              Timeline &amp; Venue Logistics
            </h2>
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
              Set chronological peer review dates and conference delivery venue.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-md">
            <div>
              <label className="block font-label-md text-label-md text-on-surface mb-1">Venue / Host City *</label>
              <input
                type="text"
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
              />
            </div>
            <div>
              <label className="block font-label-md text-label-md text-on-surface mb-1">Event Dates *</label>
              <input
                type="text"
                value={dates}
                onChange={(e) => setDates(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-space-md">
            <div>
              <label className="block font-label-md text-label-md text-on-surface mb-1">Edition Year *</label>
              <input
                type="number"
                min={2026}
                max={2032}
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
              />
            </div>
            <div>
              <label className="block font-label-md text-label-md text-on-surface mb-1">Delivery Format</label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as 'hybrid' | 'in-person' | 'virtual')}
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
              >
                <option value="hybrid">Hybrid Format</option>
                <option value="in-person">In-Person Only</option>
                <option value="virtual">Virtual Only</option>
              </select>
            </div>
            <div>
              <label className="block font-label-md text-label-md text-on-surface mb-1">Secretariat Email *</label>
              <input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
              />
            </div>
          </div>

          <div>
            <label className="block font-label-md text-label-md text-on-surface mb-1">Official Website URL</label>
            <input
              type="url"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
            />
          </div>

          <div className="p-space-md rounded-lg bg-surface-container-low border border-outline-variant/30 space-y-3">
            <p className="font-label-sm text-label-sm text-secondary uppercase tracking-wider font-semibold">
              Sequential CFP Milestones (Submission &lt; Bidding &lt; Review &lt; Notification &lt; Camera Ready)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              {[
                { label: '1. Submission', val: submissionDeadline, set: setSubmissionDeadline },
                { label: '2. Bidding Closes', val: biddingDeadline, set: setBiddingDeadline },
                { label: '3. Reviews Due', val: reviewDeadline, set: setReviewDeadline },
                { label: '4. Notification', val: notificationDeadline, set: setNotificationDeadline },
                { label: '5. Camera Ready', val: cameraReadyDeadline, set: setCameraReadyDeadline },
              ].map((d) => (
                <div key={d.label}>
                  <span className="block font-label-sm text-label-sm text-secondary mb-1">{d.label}</span>
                  <input
                    type="date"
                    value={d.val}
                    onChange={(e) => d.set(e.target.value)}
                    className="w-full px-2 py-1.5 rounded border border-outline-variant/60 bg-surface-container-lowest font-code-sm"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between pt-space-md border-t border-surface-container-low">
            <button
              type="button"
              onClick={() => setCurrentStep(1)}
              className="h-9 px-4 rounded bg-surface-container-lowest border border-outline-variant/40 text-on-surface font-label-md text-label-md hover:bg-surface-container-low cursor-pointer"
            >
              &larr; Back to Step 1
            </button>
            <button
              type="button"
              onClick={() => setCurrentStep(3)}
              className="inline-flex items-center gap-1.5 h-10 px-5 rounded bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container cursor-pointer"
            >
              <span>Review &amp; Submit</span>
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </button>
          </div>
        </div>
      )}

      {/* STEP 3 matching original create-conference.html split view */}
      {currentStep === 3 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-xl items-start">
          <div className="lg:col-span-7 space-y-space-lg">
            <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-surface-container-low">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-[18px]">dataset</span>
                  <h3 className="font-title-md text-title-md text-on-surface">Core Metadata</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCurrentStep(1)}
                  className="font-label-md text-label-md text-primary hover:underline cursor-pointer"
                >
                  Edit Step 1
                </button>
              </div>
              <div>
                <span className="font-label-sm text-label-sm text-secondary uppercase">Conference Full Name</span>
                <p className="font-title-md text-on-surface mt-0.5">{name}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded bg-surface-container-low">
                  <span className="font-label-sm text-label-sm text-secondary uppercase">Acronym &amp; Edition</span>
                  <p className="font-code-sm text-on-surface mt-0.5 font-semibold">
                    {acronym} {year}
                  </p>
                </div>
                <div className="p-3 rounded bg-surface-container-low">
                  <span className="font-label-sm text-label-sm text-secondary uppercase">Affiliated Series</span>
                  <p className="font-body-md text-on-surface mt-0.5">{series}</p>
                </div>
              </div>
              <div>
                <span className="font-label-sm text-label-sm text-secondary uppercase block mb-1.5">
                  Subject Tracks &amp; Taxonomies ({tracks.length})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {tracks.map((t) => (
                    <span
                      key={t}
                      className="px-2 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label-sm text-label-sm"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-surface-container-low">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-[18px]">event_available</span>
                  <h3 className="font-title-md text-title-md text-on-surface">Timeline &amp; Venue Logistics</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCurrentStep(2)}
                  className="font-label-md text-label-md text-primary hover:underline cursor-pointer"
                >
                  Edit Step 2
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded bg-surface-container-low">
                  <span className="font-label-sm text-secondary uppercase">Submission Window</span>
                  <p className="font-code-sm text-on-surface font-semibold mt-0.5">{submissionDeadline}</p>
                </div>
                <div className="p-3 rounded bg-surface-container-low">
                  <span className="font-label-sm text-secondary uppercase">Review Deadline</span>
                  <p className="font-code-sm text-on-surface font-semibold mt-0.5">{reviewDeadline}</p>
                </div>
                <div className="p-3 rounded bg-surface-container-low">
                  <span className="font-label-sm text-secondary uppercase">Venue &amp; Format</span>
                  <p className="font-body-md text-on-surface mt-0.5">
                    {venue} ({format})
                  </p>
                </div>
                <div className="p-3 rounded bg-surface-container-low">
                  <span className="font-label-sm text-secondary uppercase">Event Dates</span>
                  <p className="font-body-md text-on-surface mt-0.5">{dates}</p>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-space-lg">
            {/* Dark Navy Conference Register Preview card */}
            <div className="rounded-lg bg-[#17233D] text-white p-space-xl shadow-lg">
              <div className="flex items-center justify-between pb-3 border-b border-white/15 mb-4">
                <span className="font-code-sm text-on-primary-container">#CONF-PREVIEW</span>
                <span className="px-2 py-0.5 rounded bg-[#FEF3C7] text-[#B45309] font-label-sm text-label-sm uppercase font-semibold">
                  Pending Approval
                </span>
              </div>
              <h3 className="font-headline-md text-headline-md text-white">
                {acronym} {year}
              </h3>
              <p className="font-body-md text-white/80 mt-1">{name}</p>
              <div className="mt-4 pt-3 border-t border-white/15 font-body-sm text-on-primary/80 space-y-1">
                <p>Proposed by: {currentUser?.name || 'Conference Requester'}</p>
                <p>Dates: {dates}</p>
                <p>Venue: {venue}</p>
              </div>
            </div>

            <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-surface-container-low">
                <h3 className="font-title-md text-title-md text-on-surface">Pre-Submission Audit</h3>
                <span className="font-label-sm bg-tertiary-container text-on-tertiary-container px-2 py-0.5 rounded font-semibold">
                  Verified
                </span>
              </div>
              <ul className="space-y-2 font-body-sm text-on-surface-variant">
                <li className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[16px] text-primary">check_circle</span>
                  <span>Chronological deadlines validated across 5 stages</span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[16px] text-primary">check_circle</span>
                  <span>Double-blind submission defaults prepared</span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[16px] text-primary">check_circle</span>
                  <span>Routes directly to System Administrator approval queue</span>
                </li>
              </ul>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleSubmitCharter}
                className="w-full h-11 rounded bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container transition-colors flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[18px]">send</span>
                <span>{isSubmitting ? 'Submitting Charter...' : 'Submit for Admin Approval'}</span>
              </button>
              <button
                type="button"
                onClick={() => setCurrentStep(2)}
                className="w-full h-9 rounded bg-surface-container-low text-on-surface font-label-md text-label-md hover:bg-surface-container cursor-pointer"
              >
                &larr; Back to Step 2
              </button>
            </div>
          </div>
        </div>
      )}

      <Modal
        isOpen={guidelinesModalOpen}
        onClose={() => setGuidelinesModalOpen(false)}
        title="Conference Charter Guidelines"
        subtitle="Administrative approval requirements for AICMS venues."
      >
        <div className="space-y-3 text-xs text-on-surface-variant leading-relaxed">
          <p>
            Every newly proposed conference enters <strong>Pending Approval</strong> status until reviewed by the System Administrator.
          </p>
          <ul className="list-disc list-inside space-y-1">
            <li>Conference dates and five CFP milestones must maintain strict chronological ordering.</li>
            <li>Once approved by the System Administrator, the conference becomes visible in Author and Reviewer portals.</li>
          </ul>
          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setGuidelinesModalOpen(false)}
              className="h-9 px-4 rounded bg-primary text-on-primary font-label-md cursor-pointer"
            >
              Understood
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
