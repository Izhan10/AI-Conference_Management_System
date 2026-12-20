import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWorkspace } from '../../hooks/useWorkspace';
import { UserRole } from '../../types';
import { getRoleHomeRoute } from '../../utils/routes';

const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  Author: 'Submissions, CFP & camera-ready uploads',
  Reviewer: 'Assigned papers & evaluation rubric',
  Chair: 'Conference operations & decisions',
  Admin: 'System administration',
};

const ROLE_COLOR_CLASSES: Record<UserRole, string> = {
  Author: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Reviewer: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Chair: 'bg-amber-50 text-amber-800 border-amber-200',
  Admin: 'bg-purple-50 text-purple-700 border-purple-200',
};

interface RoleSwitcherProps {
  variant?: 'author' | 'reviewer' | 'chair' | 'topbar';
  accountPath?: string;
}

/**
 * Lists only roles the user actually holds via Active conference memberships
 * (Admin is system-only and is never mixed with conference roles). Switching
 * selects the last-used/first conference held in the target role.
 */
export const RoleSwitcher: React.FC<RoleSwitcherProps> = ({ variant = 'topbar', accountPath }) => {
  const { currentUser, activeRole, availableRoles, switchRoleAndGo, isAdmin } = useWorkspace();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  if (!currentUser || isAdmin) return null;

  const canSwitch = availableRoles.length > 1;

  const handleSelect = (role: UserRole) => {
    setOpen(false);
    switchRoleAndGo(role);
  };

  return (
    <div className="relative" ref={ref}>
      {variant === 'author' && (
        <button
          type="button"
          className="chip"
          onClick={() => canSwitch && setOpen((prev) => !prev)}
          aria-expanded={open}
        >
          {activeRole} {canSwitch ? '▾' : ''}
        </button>
      )}

      {variant === 'reviewer' && (
        <button
          type="button"
          onClick={() => canSwitch && setOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#d1dcff] text-[#0045b7] text-[13px] font-semibold hover:bg-[#bac6e8] transition-colors cursor-pointer"
          aria-expanded={open}
          aria-haspopup="true"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#0045b7]" />
          <span>{activeRole}</span>
          {canSwitch && (
            <span className="material-symbols-outlined text-[16px]">arrow_drop_down</span>
          )}
        </button>
      )}

      {variant === 'chair' && (
        <button
          type="button"
          onClick={() => canSwitch && setOpen((prev) => !prev)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-secondary-container text-on-secondary-container font-label-sm text-label-sm font-semibold hover:opacity-90 cursor-pointer"
        >
          <span>{activeRole}</span>
          {canSwitch && (
            <span className="material-symbols-outlined text-[15px]">expand_more</span>
          )}
        </button>
      )}

      {variant === 'topbar' && (
        <button
          type="button"
          onClick={() => canSwitch && setOpen(!open)}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-all ${
            ROLE_COLOR_CLASSES[activeRole]
          }`}
        >
          <span>{activeRole}</span>
          {canSwitch && <span className="ml-0.5 opacity-70">▾</span>}
        </button>
      )}

      {open && canSwitch && (
        <>
          {variant === 'topbar' && (
            <div className="fixed inset-0 z-[60]" onClick={() => setOpen(false)} />
          )}
          <div
            className={
              variant === 'author'
                ? 'absolute right-0 mt-2 w-56 bg-white rounded-lg border border-[#E3E7EC] shadow-[0_4px_16px_-2px_rgba(23,35,61,0.12)] py-1.5 z-[60]'
                : variant === 'reviewer'
                ? 'absolute right-0 mt-2 w-64 bg-white rounded-lg border border-[#E3E7EC] shadow-[0_4px_16px_-2px_rgba(23,35,61,0.12)] py-1.5 z-[60]'
                : variant === 'chair'
                ? 'absolute right-0 mt-2 w-52 bg-white rounded-lg border border-[#E3E7EC] shadow-[0_4px_16px_-2px_rgba(23,35,61,0.12)] py-1.5 z-[60]'
                : 'absolute right-0 mt-1.5 w-48 rounded-xl bg-white shadow-xl border border-slate-200 py-1 z-[70]'
            }
          >
            <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#737685]">
              {variant === 'author'
                ? `Switch Role (${availableRoles.length} active)`
                : variant === 'reviewer'
                ? 'Select Active Role'
                : 'Switch Workspace Role'}
            </div>
            {availableRoles.map((role) => {
              const isCurrent = activeRole === role;
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => handleSelect(role)}
                  className={`w-full text-left px-3 py-2 flex items-start justify-between gap-2 cursor-pointer ${
                    isCurrent
                      ? 'bg-[#f0f4fc] text-[#0045b7] font-semibold'
                      : 'text-[#17233D] hover:bg-[#f2f4f6]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs flex items-center gap-1.5">
                      <span>{role}</span>
                      {isCurrent && variant === 'reviewer' && (
                        <span className="text-[10px] px-1.5 py-0.2 bg-[#d1dcff] text-[#0045b7] rounded">
                          Current
                        </span>
                      )}
                    </div>
                    {variant === 'reviewer' && (
                      <p className="text-[11px] text-[#737685] font-normal leading-tight mt-0.5">
                        {ROLE_DESCRIPTIONS[role]}
                      </p>
                    )}
                  </div>
                  {isCurrent && (
                    <span className="text-xs text-[#0045b7] shrink-0">✓</span>
                  )}
                </button>
              );
            })}
            {variant === 'author' && accountPath && (
              <>
                <div className="border-t border-[#E3E7EC] my-1" />
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    navigate(accountPath);
                  }}
                  className="w-full text-left px-3 py-1.5 text-xs text-[#434653] hover:text-[#0045b7] hover:bg-[#f0f4fc] cursor-pointer"
                >
                  Account &amp; Security Settings
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};

interface ConferenceSwitcherProps {
  variant?: 'select' | 'reviewer' | 'chair' | 'topbar';
}

/**
 * Conference switcher limited to conferences held in the active role.
 * Selecting a conference updates the shared active workspace context.
 */
export const ConferenceSwitcher: React.FC<ConferenceSwitcherProps> = ({ variant = 'topbar' }) => {
  const {
    roleConferences,
    activeConference,
    activeConferenceId,
    switchConference,
    goToCreateRequest,
  } = useWorkspace();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  if (variant === 'select') {
    return (
      <div className="dc">
        Default conference
        <b>
          {activeConference.id
            ? `${activeConference.acronym} ${activeConference.year}`
            : 'No conference joined'}
        </b>
        <select
          aria-label="Switch conference"
          value={activeConferenceId}
          disabled={roleConferences.length === 0}
          onChange={(e) => switchConference(e.target.value)}
          className="mt-2 w-full bg-white border border-[#E3E7EC] rounded px-2 py-1 text-[11px] font-medium text-[#17233D] disabled:opacity-60"
        >
          {roleConferences.length === 0 ? (
            <option value="">No conferences held in this role</option>
          ) : (
            roleConferences.map((c) => (
              <option key={c.id} value={c.id}>
                {c.acronym} {c.year} ({c.status})
              </option>
            ))
          )}
        </select>
      </div>
    );
  }

  if (variant === 'topbar') {
    return (
      <div className="relative" ref={ref}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-2 px-2.5 py-1 rounded-md text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200/80 transition-colors border border-slate-200/70"
        >
          <span className="truncate max-w-[140px] sm:max-w-[200px]">
            {activeConference.id ? activeConference.acronym : 'No conference'}
          </span>
          <span className={`text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}>
            ▾
          </span>
        </button>
        {open && (
          <>
            <div className="fixed inset-0 z-[60]" onClick={() => setOpen(false)} />
            <div className="absolute left-0 mt-1.5 w-80 max-w-[calc(100vw-2rem)] rounded-xl bg-white shadow-2xl border border-slate-200/90 py-1.5 z-[70] text-xs ring-1 ring-black/5">
              <div className="px-3.5 py-1.5 font-bold text-slate-400 uppercase text-[10px] tracking-wider border-b border-slate-100 mb-1 flex items-center justify-between">
                <span>Select Conference</span>
                <span className="text-[10px] font-normal text-slate-400 lowercase">
                  held in {activeConference.id ? 'this role' : 'your roles'}: {roleConferences.length}
                </span>
              </div>
              <div className="max-h-64 overflow-y-auto py-0.5">
                {roleConferences.length === 0 ? (
                  <p className="px-3.5 py-3 text-[11px] text-slate-500">
                    You do not hold a conference in this role yet.
                  </p>
                ) : (
                  roleConferences.map((conf) => (
                    <button
                      key={conf.id}
                      type="button"
                      onClick={() => {
                        switchConference(conf.id);
                        setOpen(false);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 flex flex-col transition-colors cursor-pointer ${
                        conf.id === activeConferenceId
                          ? 'bg-indigo-50/80 font-semibold text-indigo-700 border-l-2 border-indigo-600'
                          : 'hover:bg-slate-50 text-slate-700 border-l-2 border-transparent'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-xs">{conf.acronym}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-mono">
                          {conf.year}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500 truncate font-normal mt-0.5">
                        {conf.name}
                      </span>
                    </button>
                  ))
                )}
              </div>
              <div className="p-2 border-t border-slate-100 bg-slate-50/80 rounded-b-xl">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    goToCreateRequest();
                  }}
                  className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs shadow-2xs transition-colors cursor-pointer"
                >
                  <span>+ Propose New Conference</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  if (variant === 'reviewer') {
    return (
      <div className="relative hidden lg:block ml-2" ref={ref}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#E3E7EC] bg-[#f8f9fb] hover:bg-[#eceef0] text-[12px] font-medium text-[#191c1e] cursor-pointer"
        >
          <span className="material-symbols-outlined text-[15px] text-[#0045b7]">event</span>
          <span>
            {activeConference.id
              ? `${activeConference.acronym} ${activeConference.year}`
              : 'No conference'}
          </span>
          <span className="material-symbols-outlined text-[15px] text-[#737685]">expand_more</span>
        </button>
        {open && (
          <div className="absolute left-0 mt-2 w-72 bg-white rounded-lg border border-[#E3E7EC] shadow-xl py-1.5 z-[60]">
            <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#737685]">
              Active Conference
            </div>
            {roleConferences.length === 0 ? (
              <p className="px-3 py-2 text-[12px] text-[#737685]">
                No conferences held in the Reviewer role yet.
              </p>
            ) : (
              roleConferences.map((conf) => (
                <button
                  key={conf.id}
                  type="button"
                  onClick={() => {
                    switchConference(conf.id);
                    setOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 text-[12px] flex items-center justify-between cursor-pointer ${
                    conf.id === activeConferenceId
                      ? 'bg-[#f0f4fc] text-[#0045b7] font-semibold'
                      : 'text-[#191c1e] hover:bg-[#f2f4f6]'
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate">
                      {conf.acronym} {conf.year}
                    </p>
                    <p className="text-[11px] text-[#737685] truncate">{conf.name}</p>
                  </div>
                  {conf.id === activeConferenceId && (
                    <span className="material-symbols-outlined text-[16px] text-[#0045b7]">
                      check
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
        )}
      </div>
    );
  }

  // chair
  return (
    <div className="relative min-w-0" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-space-sm min-w-0 px-2 py-1 rounded hover:bg-surface-container-low transition-colors cursor-pointer text-left"
      >
        <span className="font-title-md text-title-md text-on-surface truncate max-w-[180px] sm:max-w-[380px] lg:max-w-[500px]">
          {activeConference.id
            ? `${activeConference.acronym} ${activeConference.year}: ${activeConference.name}`
            : 'No conferences held in Chair role'}
        </span>
        <span className="material-symbols-outlined text-[18px] text-on-surface-variant shrink-0">
          expand_more
        </span>
      </button>
      {open && (
        <div className="absolute left-0 mt-2 w-80 sm:w-96 rounded-lg bg-white border border-[#E3E7EC] shadow-[0_4px_16px_-2px_rgba(23,35,61,0.12)] py-2 z-[60]">
          <div className="px-3 py-1.5 flex items-center justify-between border-b border-[#E3E7EC] mb-1">
            <span className="font-label-sm text-label-sm text-[#525e7b] uppercase tracking-wider font-semibold">
              Switch Active Conference
            </span>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                goToCreateRequest();
              }}
              className="text-[11px] font-semibold text-[#0045b7] hover:underline cursor-pointer"
            >
              + Create New
            </button>
          </div>
          <div className="max-h-72 overflow-y-auto">
            {roleConferences.length === 0 ? (
              <p className="px-3 py-3 text-xs text-on-surface-variant">
                No conferences held in the Chair role yet.
              </p>
            ) : (
              roleConferences.map((conf) => (
                <button
                  key={conf.id}
                  type="button"
                  onClick={() => {
                    switchConference(conf.id);
                    setOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 flex items-start justify-between gap-2 transition-colors cursor-pointer ${
                    conf.id === activeConferenceId
                      ? 'bg-[#f0f4fc] text-[#0045b7]'
                      : 'text-[#17233D] hover:bg-[#f2f4f6]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold">
                        {conf.acronym} {conf.year}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold uppercase bg-[#DCFCE7] text-[#15803D]">
                        {conf.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-on-surface-variant truncate mt-0.5">
                      {conf.name}
                    </p>
                  </div>
                  {conf.id === activeConferenceId && (
                    <span className="material-symbols-outlined text-[18px] text-primary shrink-0">
                      check
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
