import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../store/AppContext';

export const AuthorCfpPage: React.FC = () => {
  const { activeConference, conferences } = useApp();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  // A non-member may open a read-only CFP target with ?conferenceId= without
  // changing the active workspace. Members without a target use the active
  // Author conference.
  const targetId = searchParams.get('conferenceId');
  const targetConference =
    (targetId &&
      conferences.find(
        (c) =>
          c.id === targetId && c.status !== 'Pending Approval' && c.status !== 'Rejected'
      )) ||
    activeConference;
  const activeConferenceResolved = targetConference;

  const cfp = activeConferenceResolved.cfp || {
    conferenceId: activeConferenceResolved.id,
    tracks: ['Machine Learning', 'Information Systems', 'Security', 'Software Engineering'],
    deadlines: {
      submission: '2026-11-15',
      bidding: '2026-11-25',
      review: '2026-12-05',
      notification: '2026-12-08',
      cameraReady: '2026-12-12',
    },
    rules: {
      allowedFileTypes: ['PDF'],
      maxFileSizeBytes: 10 * 1024 * 1024,
      maxAuthors: 6,
      paperTypes: ['Full Paper', 'Short Paper', 'Poster'],
      formattingInstructions: 'Use the conference template, A4, two columns.',
    },
    guidelines: activeConferenceResolved.description,
    published: true,
  };

  const maxFileMB = Math.round((cfp.rules.maxFileSizeBytes || 10 * 1024 * 1024) / (1024 * 1024));

  return (
    <div className="space-y-4">
      <h1>Call for papers</h1>
      <div className="mut">
        {activeConferenceResolved.acronym} {activeConferenceResolved.year} &middot;{' '}
        {activeConferenceResolved.name}
      </div>

      {(cfp.guidelines || activeConferenceResolved.description) && (
        <div className="card" style={{ marginTop: '14px' }}>
          <h2>Scope &amp; Overview</h2>
          <p className="text-[13px] text-[#434653] mt-2 leading-relaxed">
            {cfp.guidelines || activeConferenceResolved.description}
          </p>
        </div>
      )}

      <div className="card" style={{ marginTop: '14px' }}>
        <h2>Tracks</h2>
        <div className="row flex-wrap mt-2">
          {cfp.tracks.map((track) => (
            <span key={track} className="pill" style={{ flex: 'none' }}>
              {track}
            </span>
          ))}
        </div>
      </div>

      <div className="card">
        <h2>Important dates</h2>
        <div className="kv mt-2">
          <b>Submission deadline</b>
          <span>{cfp.deadlines.submission}</span>
          <b>Bidding closes</b>
          <span>{cfp.deadlines.bidding}</span>
          <b>Review deadline</b>
          <span>{cfp.deadlines.review}</span>
          <b>Author notification</b>
          <span>{cfp.deadlines.notification}</span>
          <b>Camera-ready deadline</b>
          <span>{cfp.deadlines.cameraReady}</span>
        </div>
      </div>

      <div className="card">
        <h2>Submission rules</h2>
        <div className="kv mt-2">
          <b>File type</b>
          <span>{cfp.rules.allowedFileTypes.join(', ')}</span>
          <b>Maximum file size</b>
          <span>{maxFileMB} MB</span>
          <b>Maximum authors</b>
          <span>{cfp.rules.maxAuthors} per paper</span>
          <b>Paper types</b>
          <span>{cfp.rules.paperTypes.join(', ')}</span>
          <b>Formatting</b>
          <span>{cfp.rules.formattingInstructions}</span>
        </div>
      </div>

      <div>
        <button
          type="button"
          className="btn"
          onClick={() =>
            navigate(
              activeConferenceResolved.id
                ? `/author/submit?conferenceId=${encodeURIComponent(activeConferenceResolved.id)}`
                : '/author/submit'
            )
          }
        >
          Submit paper
        </button>
      </div>
    </div>
  );
};
