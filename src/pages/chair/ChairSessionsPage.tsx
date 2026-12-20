import React, { useEffect, useState } from 'react';
import { useApp } from '../../store/AppContext';
import { Modal } from '../../components/ui/Modal';
import { mockAI } from '../../services/mockAI';
import { SessionItem } from '../../types';

export const ChairSessionsPage: React.FC = () => {
  const { programme, saveProgramme, papers, activeConference, currentUser, addToast } = useApp();

  const confPapers = papers.filter((p) => p.conferenceId === activeConference.id);
  const hasConfProgramme = Boolean(activeConference.id) && programme.conferenceId === activeConference.id;
  const isPublished = hasConfProgramme && programme.isPublished;

  const [sessions, setSessions] = useState<SessionItem[]>(() =>
    hasConfProgramme ? programme.sessions : []
  );
  const [selectedDay, setSelectedDay] = useState<string>('ALL');

  // Reset the local editor when switching conferences or when the saved
  // programme for this conference changes.
  useEffect(() => {
    setSessions(
      activeConference.id && programme.conferenceId === activeConference.id
        ? programme.sessions
        : []
    );
    setSelectedDay('ALL');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConference.id, programme]);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [newSessionModalOpen, setNewSessionModalOpen] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newDay, setNewDay] = useState('Day 1 - Nov 15');
  const [newStart, setNewStart] = useState('14:00');
  const [newEnd, setNewEnd] = useState('15:30');
  const [newRoom, setNewRoom] = useState('Auditorium A');
  const [newCapacity, setNewCapacity] = useState(120);

  const days = ['ALL', ...Array.from(new Set(sessions.map((s) => s.day)))];

  // Full time-interval overlap + room & author clash detection (E9-US3)
  const clashes: string[] = [];
  for (let i = 0; i < sessions.length; i++) {
    const s1 = sessions[i];
    if (s1.endTime <= s1.startTime) {
      clashes.push(`Invalid time range on "${s1.title}": end time (${s1.endTime}) must follow start time (${s1.startTime}).`);
    }
    for (let j = i + 1; j < sessions.length; j++) {
      const s2 = sessions[j];
      const overlaps = s1.day === s2.day && s1.startTime < s2.endTime && s2.startTime < s1.endTime;
      if (overlaps) {
        if (s1.room === s2.room) {
          clashes.push(
            `Room collision on ${s1.day}: "${s1.title}" (${s1.startTime}-${s1.endTime}) and "${s2.title}" (${s2.startTime}-${s2.endTime}) both use ${s1.room}.`
          );
        }
        const s1Authors = s1.paperIds.flatMap(
          (pid) => confPapers.find((p) => p.id === pid)?.authors.map((a) => a.name) || []
        );
        const s2Authors = s2.paperIds.flatMap(
          (pid) => confPapers.find((p) => p.id === pid)?.authors.map((a) => a.name) || []
        );
        const common = Array.from(new Set(s1Authors.filter((name) => s2Authors.includes(name))));
        if (common.length > 0) {
          clashes.push(
            `Author schedule clash on ${s1.day}: ${common.join(', ')} scheduled in overlapping sessions.`
          );
        }
      }
    }
  }

  const displayedSessions = selectedDay === 'ALL' ? sessions : sessions.filter((s) => s.day === selectedDay);

  const handleAiGroup = async () => {
    setIsAiLoading(true);
    const suggested = await mockAI.groupSessions(confPapers, activeConference.cfp?.tracks || []);
    setSessions(suggested);
    setSelectedDay('ALL');
    setIsAiLoading(false);
    addToast('AI Thematic Grouping Ready', 'Suggested clash-free conference sessions generated.', 'success');
  };

  const handleMovePaper = (paperId: string, targetSessionId: string) => {
    setSessions((prev) =>
      prev.map((s) =>
        s.id === targetSessionId
          ? { ...s, paperIds: s.paperIds.includes(paperId) ? s.paperIds : [...s.paperIds, paperId] }
          : { ...s, paperIds: s.paperIds.filter((pid) => pid !== paperId) }
      )
    );
  };

  const handleAddSession = () => {
    if (!newTitle.trim()) return;
    if (newEnd <= newStart) {
      addToast('Invalid Time Slot', 'End time must be strictly after start time.', 'error');
      return;
    }
    setSessions([
      ...sessions,
      {
        id: `SES-${Date.now().toString().slice(-4)}`,
        title: newTitle.trim(),
        day: newDay,
        startTime: newStart,
        endTime: newEnd,
        room: newRoom,
        track: activeConference.cfp?.tracks[0] || 'General Track',
        capacity: newCapacity,
        chairName: currentUser?.name || 'Conference Chair',
        paperIds: [],
      },
    ]);
    setNewSessionModalOpen(false);
    setNewTitle('');
  };

  const handlePublish = () => {
    const res = saveProgramme(sessions, true);
    if (!res.success) {
      addToast('Publication Blocked', res.clashes[0] || 'Resolve schedule clashes first.', 'error');
    }
  };

  const scheduledPaperCount = new Set(sessions.flatMap((s) => s.paperIds)).size;

  return (
    <div className="space-y-space-xl">
      {/* Header matching original sessions-programme.html */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md pb-space-md">
        <div>
          <span className="font-label-sm text-label-sm text-secondary uppercase tracking-wider font-semibold block mb-1">
            Conference Operations / Sessions &amp; Programme
          </span>
          <div className="flex items-center gap-3">
            <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
              Sessions &amp; Programme
            </h1>
            {isPublished && (
              <span className="px-2.5 py-0.5 rounded bg-tertiary-container text-on-tertiary-container font-label-sm font-semibold uppercase">
                Published Live
              </span>
            )}
          </div>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Curate conference timetable, assign presentations to halls, resolve overlapping clashes, and publish programme.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm shrink-0">
          <button
            type="button"
            disabled={isAiLoading}
            onClick={handleAiGroup}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-secondary-container text-on-secondary-container font-label-md hover:opacity-90 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">auto_awesome</span>
            <span>{isAiLoading ? 'Grouping...' : 'AI Suggest Grouping'}</span>
          </button>
          <button
            type="button"
            onClick={() => setNewSessionModalOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 text-on-surface font-label-md hover:bg-surface-container-low cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">add</span>
            <span>Create Session</span>
          </button>
          <button
            type="button"
            disabled={clashes.length > 0}
            onClick={handlePublish}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded bg-primary text-on-primary font-label-md hover:bg-primary-container shadow-sm cursor-pointer disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[18px]">publish</span>
            <span>Publish Programme</span>
          </button>
        </div>
      </div>

      {/* 4 Summary Cards matching sessions-programme.html */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter">
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Scheduled Papers</span>
          <div className="font-headline-lg text-on-surface mt-1">{scheduledPaperCount}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Assigned to session slots</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Active Sessions</span>
          <div className="font-headline-lg text-on-surface mt-1">{sessions.length}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Across {days.length - 1} conference days</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Parallel Rooms</span>
          <div className="font-headline-lg text-on-surface mt-1">
            {new Set(sessions.map((s) => s.room)).size}
          </div>
          <p className="font-body-sm text-on-surface-variant mt-1">Allocated physical halls</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Schedule Conflicts</span>
          <div className={`font-headline-lg mt-1 ${clashes.length > 0 ? 'text-error' : 'text-on-surface'}`}>
            {clashes.length} Conflicts
          </div>
          <p className="font-body-sm text-on-surface-variant mt-1">
            {clashes.length === 0 ? 'Clean — Ready to publish' : 'Fix clashes to unlock publish'}
          </p>
        </div>
      </div>

      {/* Clash Status Banner */}
      {clashes.length > 0 ? (
        <div className="rounded-lg bg-error-container p-space-md text-on-error-container space-y-1 text-xs">
          <div className="flex items-center gap-2 font-title-md">
            <span className="material-symbols-outlined text-[20px]">error</span>
            <span>Schedule Collisions Detected ({clashes.length}) — Publication Blocked</span>
          </div>
          <ul className="list-disc list-inside space-y-0.5 pl-1">
            {clashes.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="rounded-lg bg-tertiary-container p-space-md text-on-tertiary-container flex items-center gap-2 text-xs font-medium">
          <span className="material-symbols-outlined text-[18px]">verified</span>
          <span>Overlap Check Passed: Zero room or author collisions detected across sessions.</span>
        </div>
      )}

      {/* Day Filter Tabs matching sessions-programme.html */}
      <div className="flex flex-wrap items-center gap-2">
        {days.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setSelectedDay(d)}
            className={`px-4 py-1.5 rounded font-label-md cursor-pointer ${
              selectedDay === d
                ? 'bg-primary text-on-primary font-semibold'
                : 'bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low'
            }`}
          >
            {d === 'ALL' ? 'All Days' : d}
          </button>
        ))}
      </div>

      {/* Sessions Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter">
        {displayedSessions.map((session) => (
          <div
            key={session.id}
            className="rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-4 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-surface-container-low">
                <div>
                  <span className="font-code-sm bg-secondary-container text-on-secondary-container px-2 py-0.5 rounded font-semibold">
                    {session.id}
                  </span>
                  <h3 className="font-headline-sm text-on-surface mt-1.5">{session.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSessions(sessions.filter((s) => s.id !== session.id))}
                  className="text-secondary hover:text-error cursor-pointer"
                  aria-label="Delete session"
                >
                  <span className="material-symbols-outlined text-[18px]">delete</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-secondary mt-3">
                <span>
                  <strong className="text-on-surface">{session.day}</strong>
                </span>
                <span className="font-code-sm">
                  {session.startTime} – {session.endTime}
                </span>
                <span>
                  {session.room} (Cap: {session.capacity})
                </span>
              </div>

              {session.aiReason && (
                <p className="mt-2.5 p-2.5 rounded bg-surface-container-low font-body-sm text-on-surface-variant">
                  <strong>AI Grouping Suggestion:</strong> {session.aiReason}
                </p>
              )}

              <div className="mt-4 space-y-2">
                <span className="font-label-sm text-secondary uppercase block">
                  Scheduled Papers ({session.paperIds.length})
                </span>
                {session.paperIds.length === 0 ? (
                  <p className="font-body-sm text-secondary italic">No papers assigned yet.</p>
                ) : (
                  session.paperIds.map((pid) => {
                    const p = confPapers.find((item) => item.id === pid);
                    return (
                      <div
                        key={pid}
                        className="p-2.5 rounded bg-surface-container-low flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-title-md text-on-surface truncate">
                            {pid}: {p?.title || 'Manuscript'}
                          </p>
                          <p className="font-body-sm text-secondary truncate">
                            {p?.authors.map((a) => a.name).join(', ')}
                          </p>
                        </div>
                        <select
                          value={session.id}
                          onChange={(e) => handleMovePaper(pid, e.target.value)}
                          className="px-2 py-1 rounded border border-outline-variant/60 bg-surface-container-lowest font-code-sm shrink-0"
                        >
                          {sessions.map((target) => (
                            <option key={target.id} value={target.id}>
                              {target.id}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add Session Modal */}
      <Modal
        isOpen={newSessionModalOpen}
        onClose={() => setNewSessionModalOpen(false)}
        title="Create Presentation Session"
        subtitle="Specify time slot, conference hall, and seating capacity."
        maxWidth="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setNewSessionModalOpen(false)}
              className="h-9 px-4 rounded bg-surface-container-lowest border border-outline-variant/50 font-label-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleAddSession}
              className="h-9 px-4 rounded bg-primary text-on-primary font-label-md cursor-pointer"
            >
              Save Session
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-label-md mb-1">Session Title *</label>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Oral Session: Distributed Consensus"
              className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-label-md mb-1">Day</label>
              <select
                value={newDay}
                onChange={(e) => setNewDay(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-white"
              >
                <option value="Day 1 - Nov 15">Day 1 - Nov 15</option>
                <option value="Day 2 - Nov 16">Day 2 - Nov 16</option>
                <option value="Day 3 - Nov 17">Day 3 - Nov 17</option>
              </select>
            </div>
            <div>
              <label className="block font-label-md mb-1">Room / Hall</label>
              <input
                type="text"
                value={newRoom}
                onChange={(e) => setNewRoom(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-white"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-label-md mb-1">Start</label>
              <input
                type="time"
                value={newStart}
                onChange={(e) => setNewStart(e.target.value)}
                className="w-full px-2 py-2 rounded border border-outline-variant/60 bg-white"
              />
            </div>
            <div>
              <label className="block font-label-md mb-1">End</label>
              <input
                type="time"
                value={newEnd}
                onChange={(e) => setNewEnd(e.target.value)}
                className="w-full px-2 py-2 rounded border border-outline-variant/60 bg-white"
              />
            </div>
            <div>
              <label className="block font-label-md mb-1">Capacity</label>
              <input
                type="number"
                min={20}
                max={1000}
                value={newCapacity}
                onChange={(e) => setNewCapacity(Number(e.target.value))}
                className="w-full px-2 py-2 rounded border border-outline-variant/60 bg-white"
              />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};
