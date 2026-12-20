import React, { useState } from 'react';
import { useApp } from '../../store/AppContext';
import { Conference } from '../../types';
import { Search, Info, Mail, X, AlertTriangle } from 'lucide-react';

export const AdminConferenceApprovalsPage: React.FC = () => {
  const { conferences, users, adminApproveConference, adminRejectConference, addToast } = useApp();

  const requesterOf = (conf: Conference) =>
    users.find((u) => u.id === (conf.requesterId || conf.chairId));

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
  const [drawerConf, setDrawerConf] = useState<Conference | null>(null);
  const [rejectTarget, setRejectTarget] = useState<Conference | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState(false);

  const pendingCount = conferences.filter((c) => c.status === 'Pending Approval').length;
  const approvedCount = conferences.filter(
    (c) => c.status === 'Active' || c.status === 'Concluded'
  ).length;
  const rejectedCount = conferences.filter((c) => c.status === 'Rejected').length;

  const filtered = conferences.filter((c) => {
    if (statusFilter === 'PENDING' && c.status !== 'Pending Approval') return false;
    if (statusFilter === 'APPROVED' && c.status !== 'Active' && c.status !== 'Concluded') return false;
    if (statusFilter === 'REJECTED' && c.status !== 'Rejected') return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const req = users.find((u) => u.id === (c.requesterId || c.chairId));
      const hay = `${c.acronym} ${c.name} ${req?.name || ''} ${req?.email || ''} ${c.venue}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const presets = [
    'Incomplete track scope and duplicate proposal with existing symposium.',
    'Institutional domain mismatch and unverified conference steering board.',
    'Expected submissions and workshop schedule do not meet AICMS criteria.',
    'Requested dates conflict with existing flagship association calendar.',
  ];

  const handleConfirmReject = () => {
    if (!rejectTarget) return;
    if (!rejectReason.trim()) {
      setRejectError(true);
      return;
    }
    adminRejectConference(rejectTarget.id, rejectReason.trim());
    addToast(
      'Conference Rejected',
      `${rejectTarget.acronym} proposal rejected and the requester notified via email.`,
      'info'
    );
    setRejectTarget(null);
    setRejectReason('');
    setRejectError(false);
    setDrawerConf(null);
  };

  const renderBadge = (status: Conference['status']) => {
    if (status === 'Pending Approval') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#fef3c7] text-[#b45309] border border-[#fde68a]">
          PENDING APPROVAL
        </span>
      );
    }
    if (status === 'Rejected') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#fee2e2] text-[#b91c1c] border border-[#fecaca]">
          REJECTED
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#d1fae5] text-[#047857] border border-[#a7f3d0]">
        APPROVED
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">
          Conference approvals
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          New conference proposals from Authors, Reviewers, or Chairs wait here until you approve them.
        </p>
      </div>

      {/* Original Admin Info Notice */}
      <div className="bg-[#fefce8] border border-[#fef08a] rounded-xl px-4 py-3 flex items-start gap-3 text-slate-800 text-xs sm:text-sm">
        <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          A conference stays hidden until the administrator approves it. Approval grants the requester the Chair role for that conference. Reviewer invitations are handled by the Conference Chair.
        </p>
      </div>

      {/* 3 Left-Bar Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white rounded-xl border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <div className="w-1.5 h-14 rounded-full bg-[#d97706] shrink-0 my-auto" />
            <div>
              <span className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                PENDING
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 leading-none">
                  {pendingCount}
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-500">
                  {pendingCount === 1 ? 'request' : 'requests'}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <div className="w-1.5 h-14 rounded-full bg-[#059669] shrink-0 my-auto" />
            <div>
              <span className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                APPROVED
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 leading-none">
                  {approvedCount}
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-500">
                  {approvedCount === 1 ? 'conference' : 'conferences'}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-5 sm:p-6">
          <div className="flex items-start gap-4">
            <div className="w-1.5 h-14 rounded-full bg-[#2563eb] shrink-0 my-auto" />
            <div>
              <span className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                TOTAL REQUESTS
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 leading-none">
                  {conferences.length}
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-500">this cycle</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
        <div className="inline-flex p-1 rounded-xl bg-slate-100/90 border border-slate-200/80 text-xs font-semibold text-slate-600">
          {(
            [
              { id: 'ALL', label: `All (${conferences.length})` },
              { id: 'PENDING', label: `Pending (${pendingCount})` },
              { id: 'APPROVED', label: `Approved (${approvedCount})` },
              ...(rejectedCount > 0 ? [{ id: 'REJECTED', label: `Rejected (${rejectedCount})` }] : []),
            ] as { id: 'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatusFilter(t.id)}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                statusFilter === t.id ? 'bg-white text-slate-900 shadow-xs' : 'hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search conference code, title, chair..."
            className="w-full bg-white border border-slate-200/90 rounded-xl pl-9 pr-3 py-1.5 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-500 shadow-xs"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-[0_1px_4px_rgba(0,0,0,0.03)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-6">Conference</th>
                <th className="py-3.5 px-6">Requested By</th>
                <th className="py-3.5 px-6">Dates / Venue</th>
                <th className="py-3.5 px-6">Status</th>
                <th className="py-3.5 px-6 text-right">Decision / Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400 text-sm">
                    No conference proposals match current filters.
                  </td>
                </tr>
              ) : (
                filtered.map((conf) => {
                  const isPending = conf.status === 'Pending Approval';
                  return (
                    <tr
                      key={conf.id}
                      onClick={() => setDrawerConf(conf)}
                      className="group hover:bg-slate-50/80 transition-colors cursor-pointer"
                    >
                      <td className="py-4 px-6">
                        <div className="font-bold text-slate-900 group-hover:text-blue-600 transition-colors text-sm sm:text-base">
                          {conf.acronym} {conf.year}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 max-w-sm truncate">
                          {conf.name}
                        </div>
                      </td>
                      <td className="py-4 px-6">
                        <div className="font-semibold text-slate-800 text-xs sm:text-sm">
                          {requesterOf(conf)?.name || conf.chairName || 'Conference Requester'}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {requesterOf(conf)?.email || conf.chairEmail || '—'}
                        </div>
                      </td>
                      <td className="py-4 px-6">
                        <div className="text-xs sm:text-sm font-medium text-slate-700">
                          {conf.dates}
                        </div>
                        <div className="text-xs text-slate-500">{conf.venue}</div>
                      </td>
                      <td className="py-4 px-6">{renderBadge(conf.status)}</td>
                      <td
                        className="py-4 px-6 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isPending ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                adminApproveConference(conf.id);
                                addToast(
                                  'Conference Approved',
                                  `${conf.acronym} ${conf.year} is now live across Author, Reviewer & Chair portals.`,
                                  'success'
                                );
                              }}
                              className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold shadow-xs cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => setRejectTarget(conf)}
                              className="text-red-600 hover:text-red-700 hover:bg-red-50 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-col items-end">
                            <span className="text-xs text-slate-600 font-medium">
                              {conf.status === 'Rejected'
                                ? conf.rejectionReason || 'Rejected'
                                : 'Published to AICMS Portal'}
                            </span>
                            <span className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                              <Mail className="w-3 h-3" />
                              Requester notified
                            </span>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detail Slide-Over Drawer */}
      {drawerConf && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setDrawerConf(null)}
          />
          <div className="relative bg-white w-full max-w-lg h-full shadow-2xl border-l border-slate-200 flex flex-col z-10">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
                  Conference Proposal Dossier
                </span>
                <h3 className="text-lg font-bold text-slate-900">
                  {drawerConf.acronym} {drawerConf.year}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDrawerConf(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 overflow-y-auto flex-1 text-sm">
              <div>{renderBadge(drawerConf.status)}</div>
              <div>
                <p className="text-xs text-slate-400 uppercase font-bold">Full Title</p>
                <p className="font-semibold text-slate-900 mt-0.5">{drawerConf.name}</p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-slate-400 uppercase font-bold">Venue</p>
                  <p className="text-slate-800">{drawerConf.venue}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase font-bold">Dates</p>
                  <p className="text-slate-800">{drawerConf.dates}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase font-bold">Requested By</p>
                  <p className="text-slate-800">
                    {requesterOf(drawerConf)?.name || drawerConf.chairName || 'Conference Requester'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {requesterOf(drawerConf)?.email || drawerConf.chairEmail || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase font-bold">Contact Email</p>
                  <p className="text-slate-800">{drawerConf.contactEmail}</p>
                </div>
              </div>
              <div>
                <p className="text-xs text-slate-400 uppercase font-bold">Description &amp; Scope</p>
                <p className="text-slate-600 mt-1 leading-relaxed">{drawerConf.description}</p>
              </div>
            </div>
            <div className="p-5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
              {drawerConf.status === 'Pending Approval' && (
                <>
                  <button
                    type="button"
                    onClick={() => setRejectTarget(drawerConf)}
                    className="px-4 py-2 rounded-xl text-sm font-semibold text-rose-600 border border-rose-200 hover:bg-rose-50 cursor-pointer"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      adminApproveConference(drawerConf.id);
                      addToast(
                        'Conference Approved',
                        `${drawerConf.acronym} ${drawerConf.year} is now active.`,
                        'success'
                      );
                      setDrawerConf(null);
                    }}
                    className="px-5 py-2 rounded-xl text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                  >
                    Approve Conference
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setRejectTarget(null)}
          />
          <div className="relative bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full p-6 z-10 space-y-4">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-100">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Reject Conference Request</h3>
                  <p className="text-xs text-slate-500">
                    Target: {rejectTarget.acronym} {rejectTarget.year}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 uppercase">
                Common Reasons (Click to autofill)
              </label>
              {presets.map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setRejectReason(p);
                    setRejectError(false);
                  }}
                  className="w-full text-left text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                Rejection Reason <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => {
                  setRejectReason(e.target.value);
                  if (e.target.value.trim()) setRejectError(false);
                }}
                placeholder="Explain why this conference proposal is rejected..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800"
              />
              {rejectError && (
                <p className="text-xs text-rose-600 mt-1 font-medium">
                  A rejection reason is required before confirming.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReject}
                className="px-5 py-2 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
