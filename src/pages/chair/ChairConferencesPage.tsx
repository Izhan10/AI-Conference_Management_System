import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useWorkspace } from '../../hooks/useWorkspace';

export const ChairConferencesPage: React.FC = () => {
  const { roleConferences, activeConferenceId, switchConference, addToast } = useWorkspace();
  const navigate = useNavigate();

  return (
    <div className="space-y-space-xl">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md pb-space-md">
        <div>
          <span className="font-label-sm text-label-sm text-secondary uppercase tracking-wider font-semibold block mb-1">
            Conference Operations / Workspaces
          </span>
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
            Managed Conferences
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Switch between conferences where you currently hold the Chair role. Pending proposals are tracked in Conference Proposals.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/requests/new')}
          className="inline-flex items-center gap-1.5 h-9 px-space-md rounded bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container transition-colors shadow-sm cursor-pointer shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">add_box</span>
          <span>Propose Conference</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter">
        {roleConferences.map((conf) => {
          const isActive = conf.id === activeConferenceId;
          return (
            <div
              key={conf.id}
              className={`rounded-lg bg-surface-container-lowest p-space-xl shadow-sm transition-all flex flex-col justify-between border ${
                isActive ? 'border-primary ring-1 ring-primary' : 'border-outline-variant/30'
              }`}
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="font-code-sm text-code-sm bg-secondary-container text-on-secondary-container px-2 py-0.5 rounded font-semibold">
                      {conf.acronym} {conf.year}
                    </span>
                    <span
                      className={`font-label-sm text-label-sm px-2 py-0.5 rounded font-semibold uppercase tracking-wider ${
                        conf.status === 'Pending Approval'
                          ? 'bg-[#FEF3C7] text-[#B45309]'
                          : conf.status === 'Rejected'
                          ? 'bg-error-container text-on-error-container'
                          : 'bg-tertiary-container text-on-tertiary-container'
                      }`}
                    >
                      {conf.status}
                    </span>
                  </div>
                  {isActive && (
                    <span className="inline-flex items-center gap-1 font-label-sm text-label-sm text-primary font-semibold">
                      <span className="material-symbols-outlined text-[16px]">check_circle</span>
                      Active Context
                    </span>
                  )}
                </div>

                <h3 className="font-headline-sm text-headline-sm text-on-surface">{conf.name}</h3>
                <p className="font-body-sm text-body-sm text-on-surface-variant mt-1 line-clamp-2">
                  {conf.description}
                </p>

                <div className="mt-4 pt-3 border-t border-surface-container-low space-y-1.5 font-body-sm text-on-surface-variant">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[16px] text-secondary">calendar_today</span>
                    <span>{conf.dates}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[16px] text-secondary">location_on</span>
                    <span className="truncate">{conf.venue}</span>
                  </div>
                </div>
              </div>

              <div className="mt-space-lg pt-space-md border-t border-surface-container-low flex items-center justify-between gap-2">
                {!isActive ? (
                  <button
                    type="button"
                    onClick={() => {
                      switchConference(conf.id);
                      addToast('Context Switched', `${conf.acronym} ${conf.year} is now active.`, 'info');
                    }}
                    className="h-8 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 font-label-md text-label-md text-on-surface hover:bg-surface-container-low cursor-pointer"
                  >
                    Set Active Context
                  </button>
                ) : (
                  <span className="font-body-sm text-secondary">Currently active</span>
                )}

                <button
                  type="button"
                  onClick={() => {
                    switchConference(conf.id);
                    navigate('/chair/dashboard');
                  }}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container cursor-pointer"
                >
                  <span>Open Dashboard</span>
                  <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
