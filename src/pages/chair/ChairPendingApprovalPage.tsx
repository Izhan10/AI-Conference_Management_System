import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { isServerRecordId } from '../../services/conferenceApi';

/**
 * Requester-facing list of conference proposals and their governance status.
 * Pending proposals never grant the Chair role; rejected proposals show the
 * Administrator's reason and grant no membership; approved proposals grant
 * Chair membership for that conference only (R6).
 */
export const ChairPendingApprovalPage: React.FC = () => {
  const { currentUser, conferences, switchRole, availableRoles, addToast } = useApp();
  const navigate = useNavigate();

  const myRequests = currentUser
    ? conferences.filter((c) => isServerRecordId(c.id) && c.requesterId === currentUser.id)
    : [];

  const [selectedId, setSelectedId] = useState<string>(() => {
    const pending = myRequests.find((c) => c.status === 'Pending Approval');
    return pending?.id || myRequests[0]?.id || '';
  });

  const selected =
    myRequests.find((c) => c.id === selectedId) || myRequests[0] || null;

  const statusClasses = (status: string) => {
    if (status === 'Pending Approval') return 'bg-[#FEF3C7] text-[#B45309]';
    if (status === 'Rejected') return 'bg-[#ffdad6] text-[#93000a]';
    return 'bg-[#DCFCE7] text-[#15803D]';
  };

  const handleOpenChairWorkspace = () => {
    if (!availableRoles.includes('Chair')) {
      addToast('Chair Unavailable', 'You do not hold the Chair role yet.', 'error');
      return;
    }
    switchRole('Chair');
    navigate('/chair/dashboard');
  };

  return (
    <div className="max-w-4xl mx-auto py-4 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-semibold text-[#525e7b] uppercase tracking-wider">
            <span className="material-symbols-outlined text-[18px] text-[#0045b7]">school</span>
            <span>AICMS Core Platform</span>
            <span>/</span>
            <span>Conference Proposals</span>
          </div>
          <h1 className="text-2xl font-bold text-[#17233D] mt-1">My Conference Proposals</h1>
          <p className="text-sm text-[#525e7b] mt-1">
            Track Administrator review decisions for conferences you requested. Any Author, Reviewer,
            or Chair can propose a conference.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/requests/new')}
          className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-[#2f5fd0] hover:bg-[#244DB0] text-white text-xs font-semibold cursor-pointer shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">add_box</span>
          <span>Propose New Conference</span>
        </button>
      </div>

      {myRequests.length === 0 ? (
        <div className="rounded-xl bg-white border border-[#E3E7EC] shadow-sm p-10 text-center space-y-3">
          <div className="w-14 h-14 rounded-full bg-[#d1dcff] text-[#0045b7] flex items-center justify-center mx-auto">
            <span className="material-symbols-outlined text-[28px]">add_box</span>
          </div>
          <h2 className="text-lg font-semibold text-[#17233D]">No conference proposals yet</h2>
          <p className="text-sm text-[#525e7b] max-w-md mx-auto">
            Submit a conference charter for Administrator approval. You will not become Chair until
            the proposal is approved.
          </p>
          <button
            type="button"
            onClick={() => navigate('/requests/new')}
            className="mt-2 inline-flex items-center justify-center h-9 px-4 rounded-lg bg-[#2f5fd0] hover:bg-[#244DB0] text-white text-xs font-semibold cursor-pointer"
          >
            Propose a Conference
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          <div className="lg:col-span-2 space-y-2">
            {myRequests.map((conf) => {
              const isSelected = selected?.id === conf.id;
              return (
                <button
                  key={conf.id}
                  type="button"
                  onClick={() => setSelectedId(conf.id)}
                  className={`w-full text-left rounded-xl border p-4 transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[#2f5fd0] bg-[#f0f4fc]'
                      : 'border-[#E3E7EC] bg-white hover:bg-[#f8f9fb]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#17233D]">
                      {conf.acronym} {conf.year}
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wide whitespace-nowrap ${statusClasses(
                        conf.status
                      )}`}
                    >
                      {conf.status === 'Pending Approval' ? 'Pending Approval' : conf.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#525e7b] mt-1 truncate">{conf.name}</p>
                </button>
              );
            })}
          </div>

          {selected && (
            <div className="lg:col-span-3 rounded-xl bg-white border border-[#E3E7EC] shadow-sm p-6 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-[#E3E7EC] pb-3">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#737685]">
                    Registry Dossier
                  </span>
                  <h2 className="text-lg font-bold text-[#17233D] mt-0.5">
                    {selected.acronym} {selected.year} — {selected.name}
                  </h2>
                </div>
                <span
                  className={`text-[11px] px-2.5 py-1 rounded-full font-semibold whitespace-nowrap ${statusClasses(
                    selected.status
                  )}`}
                >
                  {selected.status}
                </span>
              </div>

              {selected.status === 'Pending Approval' && (
                <div className="rounded-lg bg-[#FEF3C7]/60 border border-[#F59E0B]/40 p-3 text-xs text-[#7c4a03]">
                  This proposal is awaiting System Administrator review. You do not hold the Chair
                  role for this conference while it is pending.
                </div>
              )}

              {selected.status === 'Rejected' && (
                <div className="rounded-lg bg-[#ffdad6]/60 border border-[#ba1a1a]/30 p-3 text-xs text-[#93000a]">
                  <p className="font-semibold">Proposal declined — no Chair role was granted.</p>
                  {selected.rejectionReason && (
                    <p className="mt-1">Reason: {selected.rejectionReason}</p>
                  )}
                </div>
              )}

              {selected.status !== 'Pending Approval' && selected.status !== 'Rejected' && (
                <div className="rounded-lg bg-[#DCFCE7]/60 border border-[#15803D]/30 p-3 text-xs text-[#14532d]">
                  Approved by the System Administrator. The Chair role is now available for{' '}
                  {selected.acronym} in your workspace.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#737685] block">
                    Requester
                  </span>
                  <span className="text-sm text-[#17233D]">{currentUser?.name}</span>
                </div>
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#737685] block">
                    Submitted Email
                  </span>
                  <span className="text-sm text-[#17233D] break-all">
                    {currentUser?.email}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#737685] block">
                    Venue &amp; Dates
                  </span>
                  <span className="text-sm text-[#17233D]">
                    {selected.venue} &middot; {selected.dates}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#737685] block">
                    Submitted
                  </span>
                  <span className="text-sm text-[#17233D]">
                    {selected.submittedAt
                      ? new Date(selected.submittedAt).toLocaleString()
                      : '—'}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-[#E3E7EC] flex flex-wrap items-center gap-2">
                {selected.status === 'Active' || selected.status === 'Concluded' ? (
                  <button
                    type="button"
                    onClick={handleOpenChairWorkspace}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#2f5fd0] hover:bg-[#244DB0] text-white text-xs font-semibold cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[18px]">workspaces</span>
                    <span>Open Chair Workspace</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('/requests/new')}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-[#E3E7EC] text-[#17233D] hover:bg-[#f2f4f6] text-xs font-semibold cursor-pointer"
                  >
                    Propose Another Conference
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
