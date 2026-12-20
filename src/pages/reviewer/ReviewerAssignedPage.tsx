import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';

export const ReviewerAssignedPage: React.FC = () => {
  const { currentUser, activeConference, assignments, papers, reviews, simulatedCurrentDate, addToast } =
    useApp();
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTrack, setSelectedTrack] = useState('All Tracks');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'submitted'>('all');
  const [guidelinesOpen, setGuidelinesOpen] = useState(false);

  const myPapers = assignments
    .filter((a) => a.reviewerId === currentUser?.id)
    .map((a) => ({
      assignment: a,
      paper: papers.find((p) => p.id === a.paperId && p.conferenceId === activeConference.id),
      review: reviews.find((r) => r.paperId === a.paperId && r.reviewerId === currentUser?.id),
    }))
    .filter((item) => Boolean(item.paper));

  const tracks = ['All Tracks', ...(activeConference.cfp?.tracks || [])];
  const reviewDeadline = activeConference.cfp?.deadlines?.review || '2026-12-05';
  const isOverdue = simulatedCurrentDate > reviewDeadline;

  const filtered = myPapers.filter(({ paper, review }) => {
    if (!paper) return false;
    const isSubmitted = Boolean(review && !review.isDraft);
    if (statusFilter === 'pending' && isSubmitted) return false;
    if (statusFilter === 'submitted' && !isSubmitted) return false;
    if (selectedTrack !== 'All Tracks' && paper.track !== selectedTrack) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay = `${paper.id} ${paper.title} ${paper.track} ${paper.keywords.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="flex flex-col gap-6 max-w-[1400px] mx-auto w-full">
      {/* Header & Bulk Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[12px] text-[#737685] mb-1 font-semibold uppercase tracking-wider">
            <span>Docket Allocation</span>
            <span>&bull;</span>
            <span className="text-[#0045b7]">
              {activeConference.acronym} {activeConference.year} Evaluation Docket
            </span>
          </div>
          <h1 className="font-serif text-[28px] md:text-[36px] font-bold text-[#17233D] tracking-tight">
            Assigned Papers
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setGuidelinesOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-[#E3E7EC] text-[#17233D] hover:bg-[#f0f4fc] hover:border-[#0045b7] text-[13px] font-medium shadow-sm transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px] text-[#0045b7]">policy</span>
            <span>Review Guidelines</span>
          </button>
          <button
            type="button"
            onClick={() =>
              addToast(
                'Manuscript Packet Ready',
                `Prepared ZIP bundle with ${filtered.length} assigned PDF(s) for offline reading.`,
                'success'
              )
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2F5FD0] hover:bg-[#244DB0] text-white text-[13px] font-semibold shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">folder_zip</span>
            <span>Download All (.zip)</span>
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-xl p-4 shadow-sm border border-[#E3E7EC] flex flex-col lg:flex-row gap-4 items-stretch lg:items-center justify-between">
        <div className="flex flex-1 flex-col sm:flex-row gap-3 items-center">
          <div className="relative w-full sm:max-w-md">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-[#737685]">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search paper ID, title, or keywords..."
              className="w-full pl-9 pr-4 py-2 text-[13px] rounded-lg border border-[#E3E7EC] bg-[#f8f9fb] focus:bg-white focus:outline-none focus:border-[#0045b7]"
            />
          </div>
          <select
            value={selectedTrack}
            onChange={(e) => setSelectedTrack(e.target.value)}
            className="w-full sm:w-56 px-3 py-2 text-[13px] rounded-lg border border-[#E3E7EC] bg-white text-[#17233D]"
          >
            {tracks.map((tr) => (
              <option key={tr} value={tr}>
                {tr}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          {([
            { id: 'all', label: 'All Assigned' },
            { id: 'pending', label: 'Pending' },
            { id: 'submitted', label: 'Submitted' },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatusFilter(t.id)}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold cursor-pointer ${
                statusFilter === t.id
                  ? 'bg-[#d1dcff] text-[#0045b7]'
                  : 'text-[#484f59] hover:bg-[#f2f4f6]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Papers Table */}
      <div className="bg-white rounded-xl border border-[#E3E7EC] shadow-sm overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-[13px] text-[#737685]">
            No assigned papers match your current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#f8f9fb] border-b border-[#E3E7EC] text-[11px] font-semibold uppercase tracking-wider text-[#737685]">
                  <th className="py-3.5 px-6">Paper ID</th>
                  <th className="py-3.5 px-4">Manuscript &amp; Keywords</th>
                  <th className="py-3.5 px-4">Track</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-6 text-right">Evaluation Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E7EC] text-[13px]">
                {filtered.map(({ paper, review }) => {
                  if (!paper) return null;
                  const isSubmitted = Boolean(review && !review.isDraft);
                  const isDraft = Boolean(review && review.isDraft);
                  return (
                    <tr key={paper.id} className="hover:bg-[#f8f9fb] transition-colors">
                      <td className="py-4 px-6 font-mono font-bold text-[#0045b7]">{paper.id}</td>
                      <td className="py-4 px-4 max-w-md">
                        <button
                          type="button"
                          onClick={() => navigate(`/reviewer/papers/${paper.id}/summary`)}
                          className="font-semibold text-[#17233D] hover:text-[#0045b7] text-left cursor-pointer"
                        >
                          {paper.title}
                        </button>
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {paper.keywords.slice(0, 3).map((kw) => (
                            <span
                              key={kw}
                              className="px-2 py-0.5 rounded bg-[#f2f4f6] text-[#434653] text-[11px]"
                            >
                              {kw}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-4 px-4 text-[12px] text-[#434653]">{paper.track}</td>
                      <td className="py-4 px-4">
                        {isSubmitted ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-[#15803D] text-[11px] font-semibold">
                            Submitted ({review?.overallScore}/5)
                          </span>
                        ) : isDraft ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#B45309] text-[11px] font-semibold">
                            Draft Saved
                          </span>
                        ) : isOverdue ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#ffdad6] text-[#93000a] text-[11px] font-semibold">
                            OVERDUE
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#d1dcff] text-[#0045b7] text-[11px] font-semibold">
                            Pending Review
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-6 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => navigate(`/reviewer/papers/${paper.id}/summary`)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E3E7EC] hover:bg-[#f0f4fc] text-[#17233D] text-[12px] font-medium cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[16px] text-[#0045b7]">
                            auto_awesome
                          </span>
                          <span>Details &amp; AI</span>
                        </button>
                        {isSubmitted ? (
                          <button
                            type="button"
                            onClick={() => navigate(`/reviewer/receipt/${paper.id}`)}
                            className="px-3.5 py-1.5 rounded-lg bg-[#e6e8ea] hover:bg-[#d1dcff] text-[#0045b7] text-[12px] font-semibold cursor-pointer"
                          >
                            Receipt
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => navigate(`/reviewer/papers/${paper.id}/review`)}
                            className="px-3.5 py-1.5 rounded-lg bg-[#2F5FD0] hover:bg-[#244DB0] text-white text-[12px] font-semibold cursor-pointer"
                          >
                            {isDraft ? 'Resume Review' : 'Write Review'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Review Guidelines Modal */}
      {guidelinesOpen && (
        <div className="fixed inset-0 bg-[#17233D]/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 border border-[#E3E7EC] shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#E3E7EC] pb-3">
              <h3 className="font-serif text-[20px] font-bold text-[#17233D]">
                COPE &amp; Peer Review Guidelines
              </h3>
              <button
                type="button"
                onClick={() => setGuidelinesOpen(false)}
                className="text-[#737685] hover:text-[#17233D] cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <ul className="space-y-2 text-[13px] text-[#434653] list-disc pl-5">
              <li>Do not attempt to deanonymize authors under Double-Blind evaluation.</li>
              <li>Treat all manuscripts and supplementary artifacts as strictly confidential.</li>
              <li>Verify any AI-generated paper summary points directly against the manuscript text.</li>
              <li>Declare immediate conflicts of interest if affiliation overlaps emerge.</li>
            </ul>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setGuidelinesOpen(false)}
                className="px-5 py-2 rounded-lg bg-[#2F5FD0] text-white text-[13px] font-semibold cursor-pointer"
              >
                Understood
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
