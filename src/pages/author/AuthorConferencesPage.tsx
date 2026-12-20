import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { useWorkspace } from '../../hooks/useWorkspace';

export const AuthorConferencesPage: React.FC = () => {
  const {
    conferences,
    activeConferenceId,
    setActiveConferenceId,
    papers,
    currentUser,
    addToast,
  } = useApp();
  const { roleConferences, goToCreateRequest } = useWorkspace();
  const navigate = useNavigate();

  // The catalogue is the only place non-members can discover open conferences.
  const visibleConferences = conferences.filter(
    (c) => c.status !== 'Pending Approval' && c.status !== 'Rejected'
  );

  const [selectedId, setSelectedId] = useState(activeConferenceId || visibleConferences[0]?.id || '');
  const selectedIsHeld = roleConferences.some((c) => c.id === selectedId);

  const handleSetDefault = () => {
    if (!selectedIsHeld) {
      addToast(
        'Not an Author of this conference yet',
        'Submit a paper to an open conference to join it as an Author.',
        'info'
      );
      return;
    }
    setActiveConferenceId(selectedId);
    const chosen = conferences.find((c) => c.id === selectedId);
    addToast(
      'Default Conference Updated',
      `${chosen?.acronym || 'Conference'} ${chosen?.year || ''} is now your default workspace conference.`,
      'success'
    );
  };

  return (
    <div className="space-y-4">
      <h1>Conferences</h1>
      <p className="mut">
        Browse open conferences to read their Call for Papers or submit a paper. Submitting a paper
        automatically joins that conference as an Author.
      </p>

      <div className="card space-y-3">
        {visibleConferences.map((conf) => {
          const isHeld = roleConferences.some((c) => c.id === conf.id);
          const isDefault = isHeld && conf.id === activeConferenceId;
          const isSelected = conf.id === selectedId;
          const paperCount = papers.filter(
            (p) =>
              p.conferenceId === conf.id &&
              (p.authorId === currentUser?.id ||
                p.authors.some((a) => a.email.toLowerCase() === currentUser?.email.toLowerCase()))
          ).length;

          return (
            <div
              key={conf.id}
              onClick={() => setSelectedId(conf.id)}
              className={`p-3.5 rounded-lg border cursor-pointer transition-colors flex flex-wrap items-center justify-between gap-3 ${
                isSelected
                  ? 'border-[#2f5fd0] bg-[#f0f4fc]'
                  : 'border-[#E3E7EC] bg-white hover:bg-[#f8f9fb]'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <b className="text-[14px] text-[#17233D]">
                    {conf.acronym} {conf.year} &mdash; {conf.name}
                  </b>
                  {isDefault && <span className="pill ok">Default</span>}
                  {isHeld && !isDefault && <span className="pill ok">Author</span>}
                  {conf.status === 'Concluded' && <span className="pill">Completed</span>}
                  {conf.status === 'Active' && !isDefault && !isHeld && (
                    <span className="pill ok">Open</span>
                  )}
                </div>
                <div className="mut mt-0.5">
                  {conf.venue} &middot; {conf.dates}
                  {isHeld ? ` · ${paperCount} paper(s) submitted by you` : ' · Not joined yet'}
                </div>
              </div>

              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className="btn o s"
                  onClick={() => {
                    navigate(`/author/cfp?conferenceId=${encodeURIComponent(conf.id)}`);
                  }}
                >
                  Call for papers
                </button>
                <button
                  type="button"
                  className="btn s"
                  onClick={() => {
                    if (conf.status === 'Concluded') {
                      if (isHeld) {
                        setActiveConferenceId(conf.id);
                        navigate('/author/programme');
                      } else {
                        navigate(`/author/cfp?conferenceId=${encodeURIComponent(conf.id)}`);
                      }
                    } else {
                      navigate(`/author/submit?conferenceId=${encodeURIComponent(conf.id)}`);
                    }
                  }}
                >
                  {conf.status === 'Concluded'
                    ? isHeld
                      ? 'View programme'
                      : 'View CFP'
                    : 'Submit paper'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <button type="button" className="btn o" onClick={handleSetDefault}>
          Set as default
        </button>
        <button type="button" className="btn" onClick={goToCreateRequest}>
          + Propose New Conference
        </button>
      </div>
    </div>
  );
};
