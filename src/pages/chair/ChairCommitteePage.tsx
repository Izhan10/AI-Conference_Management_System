import React, { useEffect, useState } from 'react';
import { useApp } from '../../store/AppContext';
import { Drawer } from '../../components/ui/Drawer';
import { CommitteeMember } from '../../types';
import { exportToCsv } from '../../services/mockFiles';
import { getApiErrorMessage } from '../../services/api';
import {
  isServerRecordId,
  listServerInvitations,
  searchServerUsers,
  type ServerInvitationDto,
  type ServerUserSummary,
} from '../../services/conferenceApi';

export const ChairCommitteePage: React.FC = () => {
  const { committee, inviteReviewer, users, activeConference, addToast } = useApp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | CommitteeMember['status']>('ALL');
  const [roleFilter, setRoleFilter] = useState<'ALL' | CommitteeMember['role']>('ALL');
  const [inviteDrawerOpen, setInviteDrawerOpen] = useState(false);
  const [selectedMember, setSelectedMember] = useState<CommitteeMember | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [userQuery, setUserQuery] = useState('');
  const [serverUserMatches, setServerUserMatches] = useState<ServerUserSummary[]>([]);
  const [serverInvitations, setServerInvitations] = useState<ServerInvitationDto[]>([]);
  const [invitationsLoading, setInvitationsLoading] = useState(false);

  useEffect(() => {
    if (!isServerRecordId(activeConference.id)) {
      setServerInvitations([]);
      setInvitationsLoading(false);
      return;
    }
    let cancelled = false;
    setInvitationsLoading(true);
    listServerInvitations(activeConference.id)
      .then(({ invitations }) => {
        if (!cancelled) setServerInvitations(invitations);
      })
      .catch((error) => {
        if (cancelled) return;
        setServerInvitations([]);
        addToast(
          'Invitations Load Failed',
          getApiErrorMessage(error, 'Could not load reviewer invitations for this conference.'),
          'warning'
        );
      })
      .finally(() => {
        if (!cancelled) setInvitationsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeConference.id, addToast]);

  useEffect(() => {
    const query = userQuery.trim();
    if (query.length < 2) {
      setServerUserMatches([]);
      return;
    }
    let cancelled = false;
    searchServerUsers(query)
      .then((result) => {
        if (!cancelled) setServerUserMatches(result.users);
      })
      .catch(() => {
        if (!cancelled) setServerUserMatches([]);
      });
    return () => {
      cancelled = true;
    };
  }, [userQuery]);

  const confCommittee = committee.filter((m) => m.conferenceId === activeConference.id);
  const acceptedCount = confCommittee.filter((m) => m.status === 'Active').length;
  const invitedCount = confCommittee.filter((m) => m.status === 'Invited').length;
  const declinedCount = confCommittee.filter((m) => m.status === 'Declined').length;

  const filtered = confCommittee.filter((m) => {
    if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
    if (roleFilter !== 'ALL' && m.role !== roleFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const hay = `${m.name} ${m.email} ${m.affiliation} ${m.topics.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const matchedRegisteredUsers = (() => {
    const seen = new Set<string>();
    return [...serverUserMatches, ...users]
      .filter((u) => {
        if (seen.has(u.email.toLowerCase())) return false;
        seen.add(u.email.toLowerCase());
        return userQuery.trim();
      })
      .map(({ id, name, email }) => ({ id, name, email }));
  })();

  const refreshServerInvitations = async () => {
    if (!isServerRecordId(activeConference.id)) return;
    try {
      const { invitations } = await listServerInvitations(activeConference.id);
      setServerInvitations(invitations);
    } catch (error) {
      addToast(
        'Invitations Refresh Failed',
        getApiErrorMessage(error, 'Could not refresh reviewer invitations for this conference.'),
        'warning'
      );
    }
  };

  const handleSendInvite = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inviteEmail.trim()) return;
    const result = await inviteReviewer(inviteEmail.trim(), inviteName.trim() || undefined);
    if (!result.sent) return;
    setInviteEmail('');
    setInviteName('');
    setUserQuery('');
    setInviteDrawerOpen(false);
    await refreshServerInvitations();
  };

  const handleExportCommittee = () => {
    exportToCsv(
      `${activeConference.acronym}_Program_Committee.csv`,
      ['Name', 'Email', 'Affiliation', 'Role', 'Status', 'Assigned Papers', 'Completed Reviews'],
      confCommittee.map((m) => [
        m.name,
        m.email,
        m.affiliation,
        m.role,
        m.status,
        m.assignedCount,
        m.completedReviews,
      ])
    );
    addToast('Committee Exported', 'Program Committee CSV downloaded.', 'success');
  };

  const handleBatchReminder = () => {
    addToast(
      'Batch Reminder Sent',
      `Invitation & review reminders dispatched to ${invitedCount + acceptedCount} committee members via Mock Outbox.`,
      'info'
    );
  };

  return (
    <div className="space-y-space-xl">
      {/* Header matching original program-committee.html */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md pb-space-md">
        <div>
          <span className="font-label-sm text-label-sm text-secondary uppercase tracking-wider font-semibold block mb-1">
            Conference Operations / Program Committee
          </span>
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
            Program Committee &amp; Reviewer Pool
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Manage committee members, track invitation responses, and inspect reviewer paper assignments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm shrink-0">
          <button
            type="button"
            onClick={handleExportCommittee}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 text-on-surface font-label-md text-label-md hover:bg-surface-container-low cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">download</span>
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handleBatchReminder}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 text-on-surface font-label-md text-label-md hover:bg-surface-container-low cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">mark_email_unread</span>
            <span>Batch Reminder</span>
          </button>
          <button
            type="button"
            onClick={() => setInviteDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">person_add</span>
            <span>Invite Reviewers</span>
          </button>
        </div>
      </div>

      {/* 4 Stat Cards matching program-committee.html */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter">
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="font-label-md text-secondary uppercase">Total Pool</span>
            <span className="material-symbols-outlined text-secondary text-[18px]">groups</span>
          </div>
          <div className="font-headline-lg text-on-surface">{confCommittee.length}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Area Chairs &amp; Reviewers</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="font-label-md text-secondary uppercase">Accepted</span>
            <span className="material-symbols-outlined text-primary text-[18px]">check_circle</span>
          </div>
          <div className="font-headline-lg text-on-surface">{acceptedCount}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">
            {confCommittee.length > 0 ? Math.round((acceptedCount / confCommittee.length) * 100) : 0}% response rate
          </p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="font-label-md text-secondary uppercase">Invited / Pending</span>
            <span className="material-symbols-outlined text-secondary text-[18px]">outgoing_mail</span>
          </div>
          <div className="font-headline-lg text-on-surface">{invitedCount}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Awaiting invitation response</p>
        </div>
        <div className="rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="font-label-md text-secondary uppercase">Declined</span>
            <span className="material-symbols-outlined text-error text-[18px]">cancel</span>
          </div>
          <div className="font-headline-lg text-on-surface">{declinedCount}</div>
          <p className="font-body-sm text-on-surface-variant mt-1">Replacement candidates ready</p>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-lg bg-surface-container-lowest shadow-sm p-space-md flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <span className="material-symbols-outlined text-secondary text-[18px] absolute left-3 top-1/2 -translate-y-1/2">
              search
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reviewer, email, affiliation..."
              className="w-full pl-9 pr-3 py-1.5 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | CommitteeMember['status'])}
            className="px-3 py-1.5 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
          >
            <option value="ALL">All Statuses</option>
            <option value="Active">Accepted / Active</option>
            <option value="Invited">Invited</option>
            <option value="Declined">Declined</option>
          </select>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'ALL' | CommitteeMember['role'])}
            className="px-3 py-1.5 rounded border border-outline-variant/60 bg-surface-container-lowest text-body-md"
          >
            <option value="ALL">All Roles</option>
            <option value="Chair">Chair</option>
            <option value="Track Chair">Track Chair</option>
            <option value="PC Member">PC Member</option>
            <option value="Reviewer">Reviewer</option>
          </select>
        </div>

        <span className="font-body-sm text-secondary">
          Showing {filtered.length} of {confCommittee.length} reviewers
        </span>
      </div>

      {/* Table matching program-committee.html */}
      <div className="rounded-lg bg-surface-container-lowest shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-container-low border-b border-surface-container-high font-label-sm text-secondary uppercase">
                <th className="px-space-lg py-3">Reviewer Name &amp; Affiliation</th>
                <th className="px-space-md py-3">Role</th>
                <th className="px-space-md py-3">Areas of Interest</th>
                <th className="px-space-md py-3">Status</th>
                <th className="px-space-md py-3">Assigned Papers</th>
                <th className="px-space-lg py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container-low text-xs">
              {filtered.map((m) => {
                const initials = m.name
                  .split(' ')
                  .filter(Boolean)
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase();
                return (
                  <tr key={m.id} className="hover:bg-surface-container-low/60 transition-colors">
                    <td className="px-space-lg py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-secondary-container text-on-secondary-container font-bold text-xs flex items-center justify-center shrink-0">
                          {initials}
                        </div>
                        <div>
                          <p className="font-title-md text-on-surface">{m.name}</p>
                          <p className="font-body-sm text-secondary">
                            {m.affiliation} &middot; {m.email}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-space-md py-3.5 font-medium text-on-surface">{m.role}</td>
                    <td className="px-space-md py-3.5">
                      <div className="flex flex-wrap gap-1 max-w-xs">
                        {m.topics.slice(0, 2).map((t) => (
                          <span
                            key={t}
                            className="px-2 py-0.5 rounded bg-surface-container-low text-on-surface-variant font-label-sm"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-space-md py-3.5">
                      <span
                        className={`px-2 py-0.5 rounded font-label-sm font-semibold uppercase ${
                          m.status === 'Active'
                            ? 'bg-tertiary-container text-on-tertiary-container'
                            : m.status === 'Declined'
                            ? 'bg-error-container text-on-error-container'
                            : 'bg-secondary-container text-on-secondary-container'
                        }`}
                      >
                        {m.status === 'Active' ? 'Accepted' : m.status}
                      </span>
                    </td>
                    <td className="px-space-md py-3.5 font-code-sm text-on-surface tabular-nums">
                      {m.assignedCount} papers ({m.completedReviews} done)
                    </td>
                    <td className="px-space-lg py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedMember(m)}
                        className="font-label-md text-primary hover:underline cursor-pointer"
                      >
                        View Profile
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {isServerRecordId(activeConference.id) && (
        <div className="rounded-lg bg-surface-container-lowest shadow-sm overflow-hidden">
          <div className="p-space-lg border-b border-surface-container-low flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-headline-sm text-on-surface">Reviewer Invitation Responses</h2>
              <p className="font-body-sm text-on-surface-variant mt-1">
                Every invitation sent for {activeConference.acronym}, including invitations to people
                who have not registered yet.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refreshServerInvitations()}
              className="h-8 px-3 rounded bg-surface-container-lowest border border-outline-variant/50 font-label-md hover:bg-surface-container-low cursor-pointer"
            >
              Refresh
            </button>
          </div>
          <div className="overflow-x-auto">
            {invitationsLoading ? (
              <p className="p-space-lg font-body-sm text-secondary">Loading invitations...</p>
            ) : serverInvitations.length === 0 ? (
              <p className="p-space-lg font-body-sm text-secondary">
                No reviewer invitations have been sent for this conference.
              </p>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-surface-container-low border-b border-surface-container-high font-label-sm text-secondary uppercase">
                    <th className="px-space-lg py-3">Invitee</th>
                    <th className="px-space-md py-3">Status</th>
                    <th className="px-space-md py-3">Sent</th>
                    <th className="px-space-md py-3">Responded</th>
                    <th className="px-space-lg py-3">Decline Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container-low text-xs">
                  {serverInvitations.map((invitation) => {
                    const expired =
                      invitation.status === 'PENDING' &&
                      new Date(invitation.expiresAt).getTime() <= Date.now();
                    const label = expired
                      ? 'Expired'
                      : invitation.status === 'PENDING'
                        ? 'Pending'
                        : invitation.status === 'ACCEPTED'
                          ? 'Accepted'
                          : invitation.status === 'DECLINED'
                            ? 'Declined'
                            : invitation.status === 'REVOKED'
                              ? 'Revoked'
                              : 'Expired';
                    return (
                      <tr key={invitation.id} className="hover:bg-surface-container-low/60">
                        <td className="px-space-lg py-3.5">
                          <p className="font-title-md text-on-surface">
                            {invitation.name || invitation.email}
                          </p>
                          {invitation.name && (
                            <p className="font-body-sm text-secondary">{invitation.email}</p>
                          )}
                        </td>
                        <td className="px-space-md py-3.5">
                          <span
                            className={`px-2 py-0.5 rounded font-label-sm font-semibold uppercase ${
                              label === 'Accepted'
                                ? 'bg-tertiary-container text-on-tertiary-container'
                                : label === 'Declined'
                                  ? 'bg-error-container text-on-error-container'
                                  : label === 'Pending'
                                    ? 'bg-secondary-container text-on-secondary-container'
                                    : 'bg-surface-container-high text-secondary'
                            }`}
                          >
                            {label}
                          </span>
                        </td>
                        <td className="px-space-md py-3.5 font-code-sm text-secondary">
                          {new Date(invitation.invitedAt).toLocaleDateString()}
                        </td>
                        <td className="px-space-md py-3.5 font-code-sm text-secondary">
                          {invitation.respondedAt
                            ? new Date(invitation.respondedAt).toLocaleDateString()
                            : '—'}
                        </td>
                        <td className="px-space-lg py-3.5 text-on-surface-variant">
                          {invitation.declineReason || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Invite Reviewer Drawer */}
      <Drawer
        isOpen={inviteDrawerOpen}
        onClose={() => setInviteDrawerOpen(false)}
        title="Invite Reviewer to Program Committee"
        subtitle="Generates an invitation token and delivers an actionable link to the Mock Email Outbox."
        footer={
          <>
            <button
              type="button"
              onClick={() => setInviteDrawerOpen(false)}
              className="h-9 px-4 rounded bg-surface-container-lowest border border-outline-variant/50 font-label-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleSendInvite()}
              disabled={!inviteEmail.trim()}
              className="h-9 px-4 rounded bg-primary text-on-primary font-label-md hover:bg-primary-container disabled:opacity-50 cursor-pointer"
            >
              Dispatch Invitation
            </button>
          </>
        }
      >
        <form onSubmit={handleSendInvite} className="space-y-4 text-xs">
          <div className="p-3 rounded-lg bg-surface-container-low border border-outline-variant/30 space-y-1">
            <p className="font-title-md text-on-surface">Invitation Lifecycle (Direct Activation)</p>
            <p className="font-body-sm text-on-surface-variant">
              When the invited researcher opens the link and clicks Accept, their Reviewer role is immediately activated for{' '}
              {activeConference.acronym}.
            </p>
          </div>

          <div>
            <label className="block font-label-md text-on-surface mb-1">
              Search Existing Users (Optional)
            </label>
            <input
              type="text"
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
              placeholder="Search registered users..."
              className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-white"
            />
            {matchedRegisteredUsers.length > 0 && (
              <div className="mt-1 border border-outline-variant/40 rounded max-h-36 overflow-y-auto divide-y divide-surface-container-low bg-white">
                {matchedRegisteredUsers.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setInviteEmail(u.email);
                      setInviteName(u.name);
                      setUserQuery('');
                    }}
                    className="w-full text-left p-2 hover:bg-surface-container-low flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <p className="font-semibold text-on-surface">{u.name}</p>
                      <p className="font-code-sm text-secondary">{u.email}</p>
                    </div>
                    <span className="font-label-sm text-primary font-semibold">Select</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block font-label-md text-on-surface mb-1">Candidate Email *</label>
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="candidate@university.edu"
              className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-white"
            />
          </div>

          <div>
            <label className="block font-label-md text-on-surface mb-1">Candidate Name</label>
            <input
              type="text"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              placeholder="e.g. Prof. Alan Turing"
              className="w-full px-3 py-2 rounded border border-outline-variant/60 bg-white"
            />
          </div>
        </form>
      </Drawer>

      {/* Member Dossier Drawer */}
      <Drawer
        isOpen={Boolean(selectedMember)}
        onClose={() => setSelectedMember(null)}
        title="Committee Member Profile"
        subtitle="Workload, expertise areas, and conflict-of-interest declarations."
        footer={
          <button
            type="button"
            onClick={() => setSelectedMember(null)}
            className="h-9 px-4 rounded bg-primary text-on-primary font-label-md cursor-pointer"
          >
            Close Profile
          </button>
        }
      >
        {selectedMember && (
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-lg bg-surface-container-low">
              <h3 className="font-headline-sm text-on-surface">{selectedMember.name}</h3>
              <p className="font-code-sm text-secondary mt-0.5">{selectedMember.email}</p>
              <p className="font-body-md text-on-surface mt-1">{selectedMember.affiliation}</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded bg-surface-container-low">
                <span className="font-label-sm text-secondary uppercase">Assigned Papers</span>
                <p className="font-headline-sm text-on-surface mt-0.5">{selectedMember.assignedCount}</p>
              </div>
              <div className="p-3 rounded bg-surface-container-low">
                <span className="font-label-sm text-secondary uppercase">Completed Reviews</span>
                <p className="font-headline-sm text-on-surface mt-0.5">{selectedMember.completedReviews}</p>
              </div>
            </div>
            <div>
              <h4 className="font-label-sm text-secondary uppercase mb-1.5">Areas of Interest</h4>
              <div className="flex flex-wrap gap-1.5">
                {selectedMember.topics.map((t) => (
                  <span key={t} className="px-2 py-0.5 rounded bg-secondary-container text-on-secondary-container">
                    {t}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <h4 className="font-label-sm text-secondary uppercase mb-1.5">Declared COI Institutions</h4>
              {selectedMember.coiInstitutions.length === 0 ? (
                <p className="text-secondary italic">None declared.</p>
              ) : (
                <ul className="list-disc list-inside space-y-1 text-on-surface-variant">
                  {selectedMember.coiInstitutions.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
