import React, { useState } from 'react';
import { useApp } from '../../store/AppContext';

export const AuthorProgrammePage: React.FC = () => {
  const { programme, papers, activeConference, currentUser } = useApp();
  const [selectedDay, setSelectedDay] = useState<string>('All');
  const [selectedTrack, setSelectedTrack] = useState<string>('All');

  const confPapers = papers.filter((p) => p.conferenceId === activeConference.id);
  const hasConfProgramme =
    Boolean(activeConference.id) && programme.conferenceId === activeConference.id;
  const sessions = hasConfProgramme ? programme.sessions || [] : [];
  const isPublished = hasConfProgramme && programme.isPublished;
  const days = ['All', ...Array.from(new Set(sessions.map((s) => s.day)))];
  const tracks = ['All', ...Array.from(new Set(sessions.map((s) => s.track)))];

  const myPaperIds = new Set(
    confPapers
      .filter(
        (p) =>
          p.authorId === currentUser?.id ||
          p.authors.some((a) => a.email.toLowerCase() === currentUser?.email.toLowerCase())
      )
      .map((p) => p.id)
  );

  const visibleSessions = sessions.filter((s) => {
    if (selectedDay !== 'All' && s.day !== selectedDay) return false;
    if (selectedTrack !== 'All' && s.track !== selectedTrack) return false;
    return true;
  });

  return (
    <div className="space-y-4">
      <h1>Conference Programme</h1>
      <div className="mut">
        {activeConference.acronym} {activeConference.year} &middot;{' '}
        {isPublished
          ? `Published by the Conference Chair${
              programme.publishedAt
                ? ` on ${new Date(programme.publishedAt).toLocaleDateString()}`
                : ''
            }`
          : 'Draft preview (awaiting Chair final publication)'}
      </div>

      {/* Filters */}
      <div className="row flex-wrap items-center gap-3 mt-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[#434653]">Day:</span>
          {days.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setSelectedDay(d)}
              className={`btn s ${selectedDay === d ? '' : 'o'}`}
              style={{ flex: 'none' }}
            >
              {d}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[#434653]">Track:</span>
          <select
            value={selectedTrack}
            onChange={(e) => setSelectedTrack(e.target.value)}
            style={{ width: 'auto', minWidth: '160px' }}
          >
            {tracks.map((tr) => (
              <option key={tr} value={tr}>
                {tr}
              </option>
            ))}
          </select>
        </div>
      </div>

      {!isPublished && (
        <div className="alert">
          Note: The Program Chair has not finalized programme publication yet. Schedule slots shown below reflect the current draft.
        </div>
      )}

      {visibleSessions.length === 0 ? (
        <div className="card">
          <p className="mut">No programme sessions match your filter selection.</p>
        </div>
      ) : (
        visibleSessions.map((session) => (
          <div key={session.id} className="card" style={{ marginTop: '14px' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2>{session.title}</h2>
              <span className="pill">{session.track}</span>
            </div>
            <div className="mut" style={{ marginBottom: '10px' }}>
              {session.day}, {session.startTime}&ndash;{session.endTime} &middot; {session.room} &middot; Chair:{' '}
              {session.chairName}
            </div>

            {session.paperIds.map((pid, idx) => {
              const p = confPapers.find((x) => x.id === pid);
              if (!p) return null;
              const isMine = myPaperIds.has(p.id);
              const [sh, sm] = session.startTime.split(':').map(Number);
              const mins = sh * 60 + sm + idx * 20;
              const slotTime = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(
                mins % 60
              ).padStart(2, '0')}`;

              return (
                <div key={p.id} className={`slot ${isMine ? 'me' : ''}`}>
                  <b>{p.title}</b>
                  <div className="mut">
                    {isMine ? 'Your paper · ' : ''}
                    {slotTime} &middot; {p.authors.map((a) => a.name).join(', ')}
                  </div>
                </div>
              );
            })}
          </div>
        ))
      )}
    </div>
  );
};
