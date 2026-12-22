import React, { useState } from 'react';
import { useApp } from '../../store/AppContext';

export const ReviewerProfilePage: React.FC = () => {
  const { currentUser, updateUserProfile } = useApp();
  const [saveError, setSaveError] = useState<string | null>(null);

  const [name, setName] = useState(currentUser?.name || '');
  const [affiliation, setAffiliation] = useState(currentUser?.affiliation || '');
  const [country, setCountry] = useState(currentUser?.country || '');
  const [interests, setInterests] = useState<string[]>(currentUser?.interests || []);
  const [primaryTrack, setPrimaryTrack] = useState(
    currentUser?.interests?.[0] || 'Machine Learning & Distributed AI'
  );
  const [cois, setCois] = useState<string[]>(currentUser?.coiInstitutions || []);
  const [newInterest, setNewInterest] = useState('');
  const [newCoi, setNewCoi] = useState('');
  const [interestsModalOpen, setInterestsModalOpen] = useState(false);

  if (!currentUser) return null;

  const suggestedInterests = [
    'Large Language Models',
    'Distributed Training',
    'Federated Learning',
    'Computer Vision',
    'Network Security',
    'Differential Privacy',
    'Formal Verification',
  ];

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    const res = await updateUserProfile({
      name: name.trim(),
      affiliation: affiliation.trim(),
      country: country.trim(),
      interests,
      coiInstitutions: cois,
    });
    if (!res.success) {
      setSaveError(res.error || 'Unable to save your reviewer profile.');
    }
  };

  return (
    <div className="flex flex-col gap-6 max-w-[1100px] mx-auto w-full pb-14">
      <div>
        <div className="flex items-center gap-1.5 text-[12px] text-[#737685] mb-1">
          <span>Peer Review Console</span>
          <span>&middot;</span>
          <span className="text-[#0045b7] font-medium">Scholar Identity &amp; Matching</span>
        </div>
        <h1 className="font-serif text-[28px] md:text-[36px] font-bold text-[#17233D] tracking-tight">
          Reviewer Profile &amp; Conflicts of Interest
        </h1>
      </div>

      <form onSubmit={handleSaveProfile} className="space-y-6">
        {/* Identity Card */}
        <div className="bg-white rounded-xl border border-[#E3E7EC] p-6 shadow-sm space-y-4">
          <h2 className="font-serif text-[18px] font-bold text-[#17233D] border-b border-[#E3E7EC] pb-3">
            Academic Identity
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-[12px] font-semibold text-[#17233D] mb-1">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full px-3 py-2 text-[13px] rounded-lg border border-[#E3E7EC] bg-white"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#17233D] mb-1">
                Affiliation / Institution
              </label>
              <input
                type="text"
                value={affiliation}
                onChange={(e) => setAffiliation(e.target.value)}
                required
                className="w-full px-3 py-2 text-[13px] rounded-lg border border-[#E3E7EC] bg-white"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#17233D] mb-1">Country</label>
              <input
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full px-3 py-2 text-[13px] rounded-lg border border-[#E3E7EC] bg-white"
              />
            </div>
          </div>
        </div>

        {/* Expertise & Tracks Card */}
        <div className="bg-white rounded-xl border border-[#E3E7EC] p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-[#E3E7EC] pb-3">
            <h2 className="font-serif text-[18px] font-bold text-[#17233D]">
              Expertise &amp; Topic Interests
            </h2>
            <button
              type="button"
              onClick={() => setInterestsModalOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-[#d1dcff] text-[#0045b7] text-[12px] font-semibold hover:bg-[#bac6e8] cursor-pointer"
            >
              + Suggested Topics
            </button>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#17233D] mb-1">
              Primary Expertise Area
            </label>
            <select
              value={primaryTrack}
              onChange={(e) => setPrimaryTrack(e.target.value)}
              className="w-full px-3 py-2 text-[13px] rounded-lg border border-[#E3E7EC] bg-white"
            >
              <option>Machine Learning &amp; Distributed AI</option>
              <option>Information Systems &amp; Knowledge Graphs</option>
              <option>Cybersecurity, Privacy &amp; Trust</option>
              <option>Software Engineering &amp; Verification</option>
            </select>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#17233D] mb-2">
              Topic Tags (used by Chair assignment match scorer)
            </label>
            <div className="flex flex-wrap gap-2 mb-3">
              {interests.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#f0f4fc] border border-[#2f5fd0]/20 text-[#0045b7] text-[12px] font-medium"
                >
                  <span>{tag}</span>
                  <button
                    type="button"
                    onClick={() => setInterests((prev) => prev.filter((x) => x !== tag))}
                    className="hover:text-[#ba1a1a] cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2 max-w-md">
              <input
                type="text"
                value={newInterest}
                onChange={(e) => setNewInterest(e.target.value)}
                placeholder="Add topic tag..."
                className="flex-1 px-3 py-1.5 text-[13px] rounded-lg border border-[#E3E7EC]"
              />
              <button
                type="button"
                onClick={() => {
                  if (newInterest.trim() && !interests.includes(newInterest.trim())) {
                    setInterests((prev) => [...prev, newInterest.trim()]);
                    setNewInterest('');
                  }
                }}
                className="px-4 py-1.5 rounded-lg border border-[#E3E7EC] text-[12px] font-semibold text-[#17233D] hover:bg-[#f2f4f6] cursor-pointer"
              >
                Add Tag
              </button>
            </div>
          </div>
        </div>

        {/* COI Declaration Card */}
        <div className="bg-white rounded-xl border border-[#E3E7EC] p-6 shadow-sm space-y-4">
          <div className="border-b border-[#E3E7EC] pb-3">
            <h2 className="font-serif text-[18px] font-bold text-[#17233D]">
              Institutional Conflicts of Interest (COI)
            </h2>
            <p className="text-[12px] text-[#737685] mt-0.5">
              Manuscripts from listed institutions or collaborators are automatically flagged and excluded during bidding and reviewer assignment.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {cois.length === 0 ? (
              <span className="text-[12px] text-[#737685]">No external conflict institutions declared.</span>
            ) : (
              cois.map((c) => (
                <span
                  key={c}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#ffdad6]/50 text-[#93000a] text-[12px] font-medium"
                >
                  <span>{c}</span>
                  <button
                    type="button"
                    onClick={() => setCois((prev) => prev.filter((x) => x !== c))}
                    className="font-bold cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              ))
            )}
          </div>

          <div className="flex gap-2 max-w-md">
            <input
              type="text"
              value={newCoi}
              onChange={(e) => setNewCoi(e.target.value)}
              placeholder="e.g. MIT, Stanford AI Lab..."
              className="flex-1 px-3 py-1.5 text-[13px] rounded-lg border border-[#E3E7EC]"
            />
            <button
              type="button"
              onClick={() => {
                if (newCoi.trim() && !cois.includes(newCoi.trim())) {
                  setCois((prev) => [...prev, newCoi.trim()]);
                  setNewCoi('');
                }
              }}
              className="px-4 py-1.5 rounded-lg border border-[#E3E7EC] text-[12px] font-semibold text-[#17233D] hover:bg-[#f2f4f6] cursor-pointer"
            >
              Declare COI
            </button>
          </div>
        </div>

        {saveError && (
          <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
            {saveError}
          </div>
        )}

        <div className="flex justify-end gap-3">
          <button
            type="submit"
            className="px-6 py-2.5 rounded-lg bg-[#2F5FD0] hover:bg-[#244DB0] text-white text-[13px] font-semibold shadow-sm cursor-pointer"
          >
            Save Expertise &amp; COI Profile
          </button>
        </div>
      </form>

      {/* Suggested Topics Modal */}
      {interestsModalOpen && (
        <div className="fixed inset-0 bg-[#17233D]/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 border border-[#E3E7EC] shadow-2xl space-y-4">
            <h3 className="font-serif text-[18px] font-bold text-[#17233D]">
              Select Suggested Expertise Topics
            </h3>
            <div className="flex flex-wrap gap-2">
              {suggestedInterests.map((s) => {
                const selected = interests.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() =>
                      setInterests((prev) =>
                        selected ? prev.filter((x) => x !== s) : [...prev, s]
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold cursor-pointer ${
                      selected
                        ? 'bg-[#2F5FD0] text-white'
                        : 'bg-[#f2f4f6] text-[#434653] hover:bg-[#d1dcff]'
                    }`}
                  >
                    {selected ? '✓ ' : '+ '}
                    {s}
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setInterestsModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-[#2F5FD0] text-white text-[13px] font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
