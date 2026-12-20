import React, { useEffect, useState } from 'react';
import { useApp } from '../../store/AppContext';
import { Paper } from '../../types';
import { redactAuthorInfo } from '../../services/anonymizer';

export const ReviewerBiddingPage: React.FC = () => {
  const {
    currentUser,
    activeConference,
    papers,
    bids,
    reviewFormConfig,
    simulatedCurrentDate,
    saveBids,
    addToast,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTrack, setSelectedTrack] = useState('All Tracks');
  const [activeTab, setActiveTab] = useState<'all' | 'want' | 'maybe' | 'no'>('all');
  const [abstractPaper, setAbstractPaper] = useState<Paper | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const confPapers = papers.filter((p) => p.conferenceId === activeConference.id);
  const confPaperIds = new Set(confPapers.map((p) => p.id));

  const buildBidsMap = () => {
    const map: Record<string, 'Want' | 'Maybe' | 'None'> = {};
    bids
      .filter((b) => b.reviewerId === currentUser?.id && confPaperIds.has(b.paperId))
      .forEach((b) => {
        map[b.paperId] = b.value;
      });
    return map;
  };

  // Initialize local draft bids from stored bids for this conference only.
  const [localBids, setLocalBids] = useState<Record<string, 'Want' | 'Maybe' | 'None'>>(buildBidsMap);

  useEffect(() => {
    setLocalBids(buildBidsMap());
    setSelectedTrack('All Tracks');
    setActiveTab('all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConference.id]);

  const biddingDeadline = activeConference.cfp?.deadlines?.bidding || '2026-11-25';
  const isBiddingClosed = simulatedCurrentDate > biddingDeadline;

  // Conflict detection (E4-US4)
  const getConflictReason = (paper: Paper): string | null => {
    if (!currentUser) return null;
    if (
      paper.authors.some((a) => a.email.toLowerCase() === currentUser.email.toLowerCase())
    ) {
      return 'Paper Author';
    }
    const myAffil = currentUser.affiliation.toLowerCase();
    const myCois = (currentUser.coiInstitutions || []).map((c: string) => c.toLowerCase());
    for (const coi of paper.coiList) {
      const lc = coi.toLowerCase();
      if (myAffil.includes(lc) || lc.includes(myAffil.split(' ')[0]) || myCois.some((m: string) => lc.includes(m) || m.includes(lc))) {
        return `Conflict of interest (${coi})`;
      }
    }
    return null;
  };

  const wantCount = Object.values(localBids).filter((v) => v === 'Want').length;
  const maybeCount = Object.values(localBids).filter((v) => v === 'Maybe').length;
  const noCount = Object.values(localBids).filter((v) => v === 'None').length;
  const totalBidded = wantCount + maybeCount + noCount;

  const tracks = ['All Tracks', ...(activeConference.cfp?.tracks || [])];

  const filteredPapers = confPapers.filter((paper) => {
    const choice = localBids[paper.id];
    if (selectedTrack !== 'All Tracks' && paper.track !== selectedTrack) return false;
    if (activeTab === 'want' && choice !== 'Want') return false;
    if (activeTab === 'maybe' && choice !== 'Maybe') return false;
    if (activeTab === 'no' && choice !== 'None') return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay = `${paper.id} ${paper.title} ${paper.track} ${paper.keywords.join(' ')} ${paper.abstract}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const handleSetChoice = (paperId: string, val: 'Want' | 'Maybe' | 'None') => {
    if (isBiddingClosed) return;
    setLocalBids((prev) => ({ ...prev, [paperId]: val }));
  };

  const handleConfirmSubmit = () => {
    if (!currentUser || isBiddingClosed) return;
    const entries = Object.entries(localBids)
      .filter(([paperId]) => confPaperIds.has(paperId))
      .map(([paperId, value]) => ({ paperId, value }));
    saveBids(currentUser.id, entries, activeConference.id);
    setConfirmOpen(false);
    addToast(
      'Bidding Finalized',
      `Recorded ${entries.length} paper bid preferences for ${activeConference.acronym}.`,
      'success'
    );
  };

  return (
    <div className="flex flex-col gap-6 max-w-[1400px] mx-auto w-full pb-20">
      {/* Header + Live Allocation Metrics Strip */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[12px] text-[#737685] mb-1">
            <span>
              {activeConference.acronym} {activeConference.year}
            </span>
            <span>&middot;</span>
            <span>Stage 1: Workload Allocation</span>
          </div>
          <h1 className="font-serif text-[28px] md:text-[36px] font-bold text-[#17233D] tracking-tight">
            Bid on papers
          </h1>
        </div>

        <div className="flex items-center gap-4 p-2 bg-white rounded-xl shadow-sm border border-[#E3E7EC]">
          <div className="px-4 py-1 border-r border-[#eceef0]">
            <p className="text-[11px] font-semibold text-[#737685] uppercase tracking-wider">Bidded</p>
            <p className="font-serif text-[18px] text-[#17233D] font-bold">
              {totalBidded}{' '}
              <span className="text-[13px] text-[#737685] font-normal">/ {confPapers.length} papers</span>
            </p>
          </div>
          <div className="px-4 py-1 border-r border-[#eceef0]">
            <p className="text-[11px] font-semibold text-[#737685] uppercase tracking-wider">
              Required Min
            </p>
            <p className="font-serif text-[18px] text-[#17233D] font-bold">3</p>
          </div>
          <div className="px-4 py-1 flex flex-col justify-center">
            <p className="text-[11px] font-semibold text-[#737685] uppercase tracking-wider mb-0.5">
              Bidding Status
            </p>
            {isBiddingClosed ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-[#ffdad6] text-[#93000a] text-[11px] font-semibold">
                Closed ({biddingDeadline})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-[#DCFCE7] text-[#15803D] text-[11px] font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-[#15803D]" />
                Eligible
              </span>
            )}
          </div>
        </div>
      </div>

      {isBiddingClosed && (
        <div className="rounded-xl bg-[#FEF3C7] border border-[#f59e0b]/40 px-5 py-3 text-[13px] text-[#92400e] flex items-center gap-2">
          <span className="material-symbols-outlined text-[20px]">lock</span>
          <span>
            Bidding closed on {biddingDeadline} (simulated date: {simulatedCurrentDate}). Preferences are now read-only.
          </span>
        </div>
      )}

      {/* Filter & Tabs Toolbar */}
      <div className="bg-white rounded-xl p-4 shadow-sm border border-[#E3E7EC] flex flex-col lg:flex-row gap-4 justify-between items-stretch lg:items-center">
        <div className="flex flex-1 flex-col sm:flex-row gap-3">
          <div className="relative flex-1 max-w-md">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-[#737685]">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter manuscripts by ID, title, or topic..."
              className="w-full pl-9 pr-4 py-2 text-[13px] rounded-lg border border-[#E3E7EC] bg-[#f8f9fb] focus:bg-white focus:outline-none focus:border-[#0045b7]"
            />
          </div>
          <select
            value={selectedTrack}
            onChange={(e) => setSelectedTrack(e.target.value)}
            className="sm:w-56 px-3 py-2 text-[13px] rounded-lg border border-[#E3E7EC] bg-white text-[#17233D]"
          >
            {tracks.map((tr) => (
              <option key={tr} value={tr}>
                {tr}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {([
            { id: 'all', label: `All (${confPapers.length})` },
            { id: 'want', label: `Want (${wantCount})` },
            { id: 'maybe', label: `Maybe (${maybeCount})` },
            { id: 'no', label: `No (${noCount})` },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-[#d1dcff] text-[#0045b7]'
                  : 'text-[#484f59] hover:bg-[#f2f4f6]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Papers Bidding Table */}
      <div className="bg-white rounded-xl border border-[#E3E7EC] shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#f8f9fb] border-b border-[#E3E7EC] text-[11px] font-semibold uppercase tracking-wider text-[#737685]">
                <th className="py-3.5 px-6">Paper ID</th>
                <th className="py-3.5 px-4">Title, Track &amp; Abstract Preview</th>
                <th className="py-3.5 px-4">Conflict Status</th>
                <th className="py-3.5 px-6 text-right">Bid Preference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E7EC] text-[13px]">
              {filteredPapers.map((paper) => {
                const coiReason = getConflictReason(paper);
                const choice = localBids[paper.id];
                const disabled = isBiddingClosed || Boolean(coiReason);
                return (
                  <tr
                    key={paper.id}
                    className={coiReason ? 'bg-[#ffdad6]/20' : 'hover:bg-[#f8f9fb] transition-colors'}
                  >
                    <td className="py-4 px-6 font-mono font-bold text-[#0045b7] align-top">
                      {paper.id}
                    </td>
                    <td className="py-4 px-4 max-w-xl">
                      <p className="font-semibold text-[#17233D]">{paper.title}</p>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        <span className="text-[11px] px-2 py-0.5 rounded bg-[#f2f4f6] text-[#434653] font-medium">
                          {paper.track}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAbstractPaper(paper)}
                          className="text-[12px] font-medium text-[#0045b7] hover:underline cursor-pointer"
                        >
                          Read Abstract
                        </button>
                      </div>
                    </td>
                    <td className="py-4 px-4 align-top">
                      {coiReason ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#ffdad6] text-[#93000a] text-[11px] font-semibold">
                          <span className="material-symbols-outlined text-[14px]">block</span>
                          <span>Excluded: {coiReason}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#DCFCE7] text-[#15803D] text-[11px] font-medium">
                          Clear
                        </span>
                      )}
                    </td>
                    <td className="py-4 px-6 text-right align-top whitespace-nowrap">
                      <div className="inline-flex rounded-lg border border-[#E3E7EC] bg-[#f8f9fb] p-0.5 gap-0.5">
                        {(['Want', 'Maybe', 'None'] as const).map((opt) => {
                          const active = choice === opt;
                          const label = opt === 'None' ? 'No' : opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              disabled={disabled}
                              onClick={() => handleSetChoice(paper.id, opt)}
                              className={`px-3 py-1 rounded-md text-[12px] font-semibold transition-all ${
                                disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
                              } ${
                                active
                                  ? opt === 'Want'
                                    ? 'bg-[#DCFCE7] text-[#15803D] shadow-2xs'
                                    : opt === 'Maybe'
                                    ? 'bg-[#FEF3C7] text-[#B45309] shadow-2xs'
                                    : 'bg-[#e6e8ea] text-[#17233D] shadow-2xs'
                                  : 'text-[#737685] hover:text-[#17233D]'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sticky Footer Action Bar */}
      <div className="fixed bottom-4 right-4 sm:right-8 z-30 bg-white border border-[#E3E7EC] rounded-xl shadow-xl px-5 py-3 flex items-center gap-4">
        <div className="text-[12px] text-[#434653]">
          <strong className="text-[#17233D]">{wantCount} Want</strong> &middot;{' '}
          <span>{maybeCount} Maybe</span> &middot; <span>{noCount} No</span>
        </div>
        <button
          type="button"
          disabled={isBiddingClosed}
          onClick={() => setConfirmOpen(true)}
          className="px-5 py-2 rounded-lg bg-[#2F5FD0] hover:bg-[#244DB0] disabled:opacity-50 text-white text-[13px] font-semibold shadow-sm cursor-pointer"
        >
          Confirm &amp; Submit Bids
        </button>
      </div>

      {/* Abstract Preview Modal */}
      {abstractPaper && (
        <div className="fixed inset-0 bg-[#17233D]/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 border border-[#E3E7EC] shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-[#E3E7EC] pb-3">
              <div>
                <span className="font-mono text-[11px] font-bold text-[#0045b7]">
                  {abstractPaper.id} &middot; Double-Blind Manuscript
                </span>
                <h3 className="font-serif text-[18px] font-bold text-[#17233D] mt-0.5">
                  {abstractPaper.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAbstractPaper(null)}
                className="text-[#737685] hover:text-[#17233D] cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <p className="text-[13px] text-[#191c1e] leading-relaxed">
              {reviewFormConfig.model === 'double-blind'
                ? redactAuthorInfo(abstractPaper.abstract, abstractPaper.authors)
                : abstractPaper.abstract}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {abstractPaper.keywords.map((kw) => (
                <span key={kw} className="px-2 py-0.5 rounded bg-[#f2f4f6] text-[11px] text-[#434653]">
                  {kw}
                </span>
              ))}
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setAbstractPaper(null)}
                className="px-4 py-2 rounded-lg bg-[#2F5FD0] text-white text-[13px] font-semibold cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Submit Bids Confirmation Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 bg-[#17233D]/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 border border-[#E3E7EC] shadow-2xl space-y-4">
            <h3 className="font-serif text-[20px] font-bold text-[#17233D]">Finalize Paper Bids</h3>
            <p className="text-[13px] text-[#434653] leading-relaxed">
              Submit <strong>{totalBidded} bid preferences</strong> ({wantCount} Want, {maybeCount} Maybe, {noCount} No) for automatic reviewer matching? Conflicting manuscripts are automatically excluded.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 rounded-lg border border-[#E3E7EC] text-[13px] text-[#434653] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmSubmit}
                className="px-5 py-2 rounded-lg bg-[#2F5FD0] text-white text-[13px] font-semibold cursor-pointer"
              >
                Submit Bids
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
