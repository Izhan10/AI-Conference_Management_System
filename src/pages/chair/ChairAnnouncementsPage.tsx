import React, { useState } from 'react';
import { useApp } from '../../store/AppContext';
import { AIBadge } from '../../components/ui/AIBadge';
import { mockAI, AI_DISCLAIMER } from '../../services/mockAI';

export const ChairAnnouncementsPage: React.FC = () => {
  const { announcements, sendAnnouncement, activeConference, activeConferenceId, papers, committee, emails } = useApp();

  const confAnnouncements = announcements.filter((a) => a.conferenceId === activeConferenceId);
  const confEmails = emails.filter((e) => e.conferenceId === activeConferenceId);
  const confPapers = papers.filter((p) => p.conferenceId === activeConferenceId);
  const confCommittee = committee.filter((c) => c.conferenceId === activeConferenceId);

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [audience, setAudience] = useState<'All' | 'Authors' | 'Reviewers' | 'Committee'>('Authors');
  const [topicPrompt, setTopicPrompt] = useState('Camera-Ready Submissions Deadline & Formatting Guidelines');
  const [isAiLoading, setIsAiLoading] = useState(false);

  const handleAiDraft = async () => {
    setIsAiLoading(true);
    const draft = await mockAI.draftAnnouncement(topicPrompt, audience, activeConference.name);
    setTitle(`${activeConference.acronym}: ${topicPrompt}`);
    setContent(draft);
    setIsAiLoading(false);
  };

  const handleBroadcast = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    sendAnnouncement(title.trim(), content.trim(), audience);
    setTitle('');
    setContent('');
  };

  return (
    <div className="space-y-space-xl">
      {/* Header matching original announcements.html */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md pb-space-md">
        <div>
          <span className="font-label-sm text-label-sm text-secondary uppercase tracking-wider font-semibold block mb-1">
            Conference Operations / Announcements &amp; Broadcasts
          </span>
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
            Announcements
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Compose targeted conference broadcasts, draft messages with AI assistance, and monitor delivery history.
          </p>
        </div>
      </div>

      {/* 4 Summary Cards matching announcements.html */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter">
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Dispatched Broadcasts</span>
          <div className="font-headline-lg text-on-surface mt-1">{confAnnouncements.length}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Campaigns recorded</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Emails in Outbox</span>
          <div className="font-headline-lg text-on-surface mt-1">{confEmails.length}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Simulated delivery log</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Author Submissions</span>
          <div className="font-headline-lg text-on-surface mt-1">{confPapers.length}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Active author cohorts</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <span className="font-label-md text-secondary uppercase">Committee Pool</span>
          <div className="font-headline-lg text-on-surface mt-1">{confCommittee.length}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Verified reviewers &amp; chairs</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-xl items-start">
        <div className="lg:col-span-7 rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-space-md">
          <div className="flex items-center justify-between pb-3 border-b border-surface-container-low">
            <h2 className="font-headline-sm text-on-surface">New Broadcast Message</h2>
            <button
              type="button"
              disabled={isAiLoading}
              onClick={handleAiDraft}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded bg-secondary-container text-on-secondary-container font-label-md hover:opacity-90 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">auto_awesome</span>
              <span>{isAiLoading ? 'Drafting...' : 'AI Draft Message'}</span>
            </button>
          </div>

          <div className="p-space-md rounded-lg bg-surface-container-low space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-title-md text-on-surface">AI Drafting Prompt</span>
              <AIBadge label="Editable Draft" />
            </div>
            <input
              type="text"
              value={topicPrompt}
              onChange={(e) => setTopicPrompt(e.target.value)}
              placeholder="Enter announcement topic..."
              className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
            />
            <p className="font-body-sm text-secondary italic">{AI_DISCLAIMER}</p>
          </div>

          <form onSubmit={handleBroadcast} className="space-y-4">
            <div>
              <label className="block font-label-md text-on-surface mb-1.5">Target Cohort *</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['All', 'Authors', 'Reviewers', 'Committee'] as const).map((aud) => (
                  <button
                    key={aud}
                    type="button"
                    onClick={() => setAudience(aud)}
                    className={`py-2 rounded font-label-md border cursor-pointer ${
                      audience === aud
                        ? 'bg-primary text-on-primary border-primary'
                        : 'bg-surface-container-lowest text-on-surface border-outline-variant/50 hover:bg-surface-container-low'
                    }`}
                  >
                    {aud}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block font-label-md text-on-surface mb-1">Broadcast Subject Line *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Camera-Ready Submission Reminder"
                className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
              />
            </div>

            <div>
              <label className="block font-label-md text-on-surface mb-1">Message Body *</label>
              <textarea
                rows={6}
                required
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Write or refine your broadcast message..."
                className="w-full p-3 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
              />
            </div>

            <button
              type="submit"
              className="w-full h-10 rounded bg-primary text-on-primary font-label-md hover:bg-primary-container shadow-sm cursor-pointer flex items-center justify-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]">send</span>
              <span>Send &amp; Deliver Broadcast</span>
            </button>
          </form>
        </div>

        <div className="lg:col-span-5 rounded-lg bg-surface-container-lowest shadow-sm p-space-xl space-y-3">
          <h3 className="font-headline-sm text-on-surface">
            Delivery &amp; Audit History ({confAnnouncements.length})
          </h3>
          <div className="space-y-3">
            {confAnnouncements.map((ann) => (
              <div key={ann.id} className="p-space-md rounded bg-surface-container-low space-y-1.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-title-md text-on-surface">{ann.title}</p>
                  <span className="px-2 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label-sm uppercase shrink-0">
                    {ann.targetAudience}
                  </span>
                </div>
                <p className="font-body-sm text-on-surface-variant whitespace-pre-wrap leading-relaxed">
                  {ann.content}
                </p>
                <div className="pt-1.5 border-t border-surface-container-high flex justify-between font-body-sm text-secondary">
                  <span>{new Date(ann.sentAt).toLocaleDateString()}</span>
                  <span>By {ann.sentBy}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
