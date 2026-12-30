import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { getApiErrorMessage } from '../../services/api';
import {
  getServerInvitationByToken,
  isServerInvitationToken,
  type PublicInvitationDto,
} from '../../services/conferenceApi';

const SERVER_STATUS_TO_UI: Record<PublicInvitationDto['status'], string> = {
  PENDING: 'Pending',
  ACCEPTED: 'Accepted',
  DECLINED: 'Declined',
  EXPIRED: 'Expired',
  REVOKED: 'Revoked',
};

export const InviteReviewerPage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { invitations, conferences, currentUser, respondToInvitation } = useApp();

  const isServerToken = isServerInvitationToken(token);
  const [serverInvitation, setServerInvitation] = useState<PublicInvitationDto | null>(null);
  const [loading, setLoading] = useState(isServerToken);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!isServerToken || !token) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    getServerInvitationByToken(token)
      .then(({ invitation }) => {
        if (!cancelled) setServerInvitation(invitation);
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(
            getApiErrorMessage(error, 'This invitation link is invalid, expired, or unavailable.')
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isServerToken, token]);

  // Prototype invitations live in localStorage; server invitations are fetched
  // from the public token endpoint and never synthesized from a fallback.
  const prototypeInvitation = invitations.find((i) => i.token === token) || {
    id: 'inv-temp',
    token: token || 'tok-cambridge-adams-774',
    email: 'reviewer@university.edu',
    name: 'Dr. Marcus Vance',
    conferenceId: 'conf-isrdai-2026',
    status: 'Pending' as const,
    invitedBy: 'user-chair',
    invitedAt: '2026-11-01T10:00:00Z',
  };
  const prototypeConference =
    conferences.find((c) => c.id === prototypeInvitation.conferenceId) || conferences[0];

  const invitation = isServerToken && serverInvitation
    ? {
        id: serverInvitation.id,
        token: token || '',
        email: serverInvitation.email,
        name: serverInvitation.name ?? undefined,
        conferenceId: serverInvitation.conferenceId,
        status: SERVER_STATUS_TO_UI[serverInvitation.status],
        invitedAt: serverInvitation.invitedAt,
      }
    : prototypeInvitation;
  const display =
    isServerToken && serverInvitation
      ? {
          acronym: serverInvitation.conferenceAcronym,
          name: serverInvitation.conferenceName,
          year: serverInvitation.conferenceYear,
          reviewDeadline: serverInvitation.reviewDeadline,
          tracks:
            conferences.find((c) => c.id === serverInvitation.conferenceId)?.cfp?.tracks || [],
        }
      : {
          acronym: prototypeConference.acronym,
          name: prototypeConference.name,
          year: prototypeConference.year,
          reviewDeadline: prototypeConference.cfp?.deadlines?.review || null,
          tracks: prototypeConference.cfp?.tracks || [],
        };

  const [acceptModalOpen, setAcceptModalOpen] = useState(false);
  const [declineModalOpen, setDeclineModalOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState(
    'Heavy teaching workload and conflicting grant deadlines.'
  );
  const [declineConfirmed, setDeclineConfirmed] = useState(
    invitation.status === 'Declined' || invitation.status === 'Expired' || invitation.status === 'Revoked'
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (acceptModalOpen) setAcceptModalOpen(false);
        if (declineModalOpen && !declineConfirmed) setDeclineModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [acceptModalOpen, declineModalOpen, declineConfirmed]);

  const inviteReturnPath = `/invite/${encodeURIComponent(token || '')}`;
  const authParams = () => {
    const params = new URLSearchParams({
      returnTo: inviteReturnPath,
      email: invitation.email,
    });
    return params.toString();
  };
  const goToLogin = () => navigate(`/login?${authParams()}`);
  const goToRegister = () => {
    const params = new URLSearchParams({
      returnTo: inviteReturnPath,
      email: invitation.email,
      invite: token || '',
    });
    navigate(`/register?${params.toString()}`);
  };

  const handleConfirmAccept = async () => {
    if (!currentUser) {
      setAcceptModalOpen(false);
      goToLogin();
      return;
    }
    const ok = await respondToInvitation(invitation.token, 'Accepted');
    if (!ok) return;
    setAcceptModalOpen(false);
    if (serverInvitation) {
      setServerInvitation({ ...serverInvitation, status: 'ACCEPTED' });
    }
    navigate(`/invite/${invitation.token}/accepted`, {
      state: serverInvitation
        ? { invitation: { ...serverInvitation, status: 'ACCEPTED' as const } }
        : undefined,
    });
  };

  const handleConfirmDecline = async () => {
    if (!currentUser) {
      setDeclineModalOpen(false);
      goToLogin();
      return;
    }
    const ok = await respondToInvitation(invitation.token, 'Declined', declineReason);
    if (!ok) return;
    if (serverInvitation) {
      setServerInvitation({ ...serverInvitation, status: 'DECLINED' });
    }
    setDeclineConfirmed(true);
  };

  if (loading || loadError) {
    return (
      <div className="min-h-screen bg-[#f8f9fb] flex items-center justify-center p-4 md:p-8 font-sans">
        <div className="max-w-md w-full bg-white rounded-2xl border border-[#E3E7EC] p-8 text-center shadow-sm space-y-4">
          <span className="material-symbols-outlined text-[40px] text-[#0045b7]">
            {loading ? 'hourglass_top' : 'link_off'}
          </span>
          <h1 className="font-serif text-[22px] font-bold text-[#17233D]">
            {loading ? 'Loading Invitation' : 'Invitation Unavailable'}
          </h1>
          <p className="text-[13px] text-[#434653]">
            {loading
              ? 'Verifying your reviewer invitation link…'
              : loadError}
          </p>
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="px-4 py-2 rounded-lg bg-[#17233D] text-white text-[12px] font-semibold cursor-pointer"
          >
            Return to Sign In
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8f9fb] flex items-center justify-center p-4 md:p-8 font-sans">
      <div className="max-w-[1200px] w-full min-h-[660px] bg-white rounded-2xl border border-[#E3E7EC] shadow-[0_4px_24px_-2px_rgba(23,35,61,0.08)] overflow-hidden grid grid-cols-1 lg:grid-cols-12 relative">
        {/* Left Column: Dark Navy Brand Panel */}
        <div className="lg:col-span-5 bg-[#17233D] text-white p-8 md:p-10 flex flex-col justify-between relative overflow-hidden">
          <div className="absolute -right-20 -bottom-20 w-80 h-80 rounded-full bg-[#2f5fd0]/20 blur-3xl pointer-events-none" />
          <div className="absolute -left-10 -top-10 w-60 h-60 rounded-full bg-[#0045b7]/30 blur-2xl pointer-events-none" />

          <div className="relative z-10">
            <div className="flex items-center gap-2 mb-6">
              <span className="font-serif text-[26px] font-bold tracking-tight text-white">
                AICMS
              </span>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white/10 text-[#d1dcff]">
                Reviewer Portal
              </span>
            </div>

            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-[#d1dcff] text-[12px] font-mono">
                <span className="w-2 h-2 rounded-full bg-[#2f5fd0]" />
                Ref: {invitation.token} / Blind Review
              </div>

              <h1 className="font-serif text-[28px] md:text-[32px] font-bold leading-tight text-white pt-2">
                Program Committee Invitation
              </h1>

              <p className="text-[14px] text-slate-300 leading-relaxed">
                {display.acronym} {display.year}: {display.name}
              </p>
            </div>
          </div>

          <div className="relative z-10 py-8 space-y-3">
            <div className="flex items-center justify-between p-3 rounded-lg bg-white/5 border border-white/10">
              <span className="text-[12px] text-slate-300">Evaluation Cycle</span>
              <span className="text-[13px] font-semibold text-white">Round I (Main Track)</span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg bg-white/5 border border-white/10">
              <span className="text-[12px] text-slate-300">Integrity Standard</span>
              <span className="text-[13px] font-semibold text-[#DCFCE7] flex items-center gap-1">
                <span className="material-symbols-outlined text-[16px]">verified</span>
                COPE Aligned
              </span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg bg-white/5 border border-white/10">
              <span className="text-[12px] text-slate-300">Review Deadline</span>
              <span className="text-[13px] font-semibold text-[#FEF3C7]">
                {display.reviewDeadline || 'Published in Call for Papers'}
              </span>
            </div>
          </div>

          <div className="relative z-10 pt-4 border-t border-white/10 flex items-center justify-between text-[12px] text-slate-400">
            <span>Verified Scholar Docket</span>
            <span>Direct Access Token</span>
          </div>
        </div>

        {/* Right Column: Invitation Letter Card */}
        <div className="lg:col-span-7 p-8 md:p-12 flex flex-col justify-between relative bg-white">
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E3E7EC] pb-4">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#737685]">
                  Confidential Peer Review Request
                </span>
                <h2 className="font-serif text-[20px] font-bold text-[#17233D] mt-0.5">
                  Tracks:{' '}
                  {display.tracks.length
                    ? display.tracks.slice(0, 2).join(' & ')
                    : 'Program Committee Tracks'}
                </h2>
              </div>
              <span
                className={`px-2.5 py-1 rounded text-[11px] font-semibold uppercase tracking-wide ${
                  invitation.status === 'Accepted'
                    ? 'bg-[#DCFCE7] text-[#15803D]'
                    : invitation.status === 'Declined'
                    ? 'bg-[#FEE2E2] text-[#DC2626]'
                    : 'bg-[#FEF3C7] text-[#B45309]'
                }`}
              >
                {invitation.status === 'Pending' ? 'Action Required' : invitation.status}
              </span>
            </div>

            <div className="space-y-4 text-[14px] text-[#434653] leading-relaxed">
              <p>
                Dear <strong className="text-[#17233D]">{invitation.name || invitation.email}</strong>,
              </p>
              <p>
                On behalf of the Program Committee for{' '}
                <strong>
                  {display.acronym} {display.year}
                </strong>
                , we are pleased to invite you to serve as a Peer Reviewer for the upcoming evaluation cycle. Your expertise is critical to upholding technical rigor across participating tracks.
              </p>

              <div className="bg-[#f8f9fb] p-4 rounded-xl border border-[#E3E7EC] space-y-2 text-[13px]">
                <div className="flex items-center gap-2 text-[#17233D] font-semibold">
                  <span className="material-symbols-outlined text-[#0045b7] text-[18px]">
                    fact_check
                  </span>
                  <span>Commitment Overview</span>
                </div>
                <ul className="space-y-1.5 text-[#484f59] pl-6 list-disc">
                  <li>Review allocation: 3 to 4 manuscripts maximum</li>
                  <li>Strict double-blind integrity and conflict-of-interest screening</li>
                  <li>
                    Review window closes:{' '}
                    <strong>{display.reviewDeadline || 'Published in Call for Papers'}</strong>
                  </li>
                  <li>Direct reviewer role activation upon invitation acceptance</li>
                </ul>
              </div>
            </div>
          </div>

          <div className="pt-8 mt-6 border-t border-[#E3E7EC] flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => {
                  if (!currentUser && invitation.status === 'Pending') {
                    goToLogin();
                    return;
                  }
                  navigate('/login');
                }}
                className="text-[13px] font-medium text-[#737685] hover:text-[#17233D] cursor-pointer"
              >
                &larr; Return to Sign In
              </button>
              {!currentUser && invitation.status === 'Pending' && (
                <button
                  type="button"
                  onClick={goToRegister}
                  className="text-[13px] font-semibold text-[#0045b7] hover:underline cursor-pointer"
                >
                  New to AICMS? Create Account
                </button>
              )}
            </div>

            {invitation.status === 'Pending' ? (
              <div className="flex items-center gap-3 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    if (!currentUser) {
                      goToLogin();
                      return;
                    }
                    setDeclineModalOpen(true);
                  }}
                  className="flex-1 sm:flex-none px-5 py-2.5 rounded-lg border border-[#E3E7EC] text-[#ba1a1a] hover:bg-[#ffdad6]/40 text-[13px] font-semibold transition-colors cursor-pointer"
                >
                  Decline Invitation
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!currentUser) {
                      goToLogin();
                      return;
                    }
                    setAcceptModalOpen(true);
                  }}
                  className="flex-1 sm:flex-none px-6 py-2.5 rounded-lg bg-[#2f5fd0] hover:bg-[#244DB0] text-white text-[13px] font-semibold shadow-sm transition-colors cursor-pointer"
                >
                  Accept Review Invitation
                </button>
              </div>
            ) : (
              <p className="text-[12px] font-medium text-[#737685]">
                This invitation has already been {invitation.status.toLowerCase()}.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Accept Confirmation Modal */}
      {acceptModalOpen && (
        <div className="fixed inset-0 bg-[#17233D]/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 border border-[#E3E7EC] shadow-2xl space-y-4">
            <h3 className="font-serif text-[20px] font-bold text-[#17233D]">
              Confirm Reviewer Acceptance
            </h3>
            <p className="text-[13px] text-[#434653] leading-relaxed">
              Accepting this invitation activates your Reviewer permissions immediately for{' '}
              <strong>
                {display.acronym} {display.year}
              </strong>{' '}
              and records your commitment in the Program Committee ledger.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAcceptModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-[#E3E7EC] text-[13px] font-medium text-[#434653] hover:bg-[#f2f4f6] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmAccept}
                className="px-5 py-2 rounded-lg bg-[#2f5fd0] hover:bg-[#244DB0] text-white text-[13px] font-semibold cursor-pointer"
              >
                Confirm &amp; Activate
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Decline Modal */}
      {declineModalOpen && (
        <div className="fixed inset-0 bg-[#17233D]/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 border border-[#E3E7EC] shadow-2xl space-y-4">
            {!declineConfirmed ? (
              <>
                <h3 className="font-serif text-[20px] font-bold text-[#17233D]">
                  Decline Invitation
                </h3>
                <p className="text-[13px] text-[#434653]">
                  Please share a brief reason so the Program Chair can update committee coverage.
                </p>
                <textarea
                  rows={3}
                  value={declineReason}
                  onChange={(e) => setDeclineReason(e.target.value)}
                  className="w-full p-3 text-[13px] rounded-lg border border-[#E3E7EC] focus:outline-none focus:border-[#0045b7]"
                />
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setDeclineModalOpen(false)}
                    className="px-4 py-2 rounded-lg border border-[#E3E7EC] text-[13px] font-medium text-[#434653] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDecline}
                    className="px-5 py-2 rounded-lg bg-[#ba1a1a] text-white text-[13px] font-semibold cursor-pointer"
                  >
                    Confirm Decline
                  </button>
                </div>
              </>
            ) : (
              <div className="text-center space-y-4 py-2">
                <span className="material-symbols-outlined text-[40px] text-[#737685]">
                  mail_off
                </span>
                <h3 className="font-serif text-[20px] font-bold text-[#17233D]">
                  Invitation Declined
                </h3>
                <p className="text-[13px] text-[#434653] leading-relaxed">
                  Thank you for updating the Program Committee. Your decision has been recorded.
                </p>
                <div className="flex justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDeclineModalOpen(false);
                      setDeclineConfirmed(false);
                    }}
                    className="text-[13px] font-medium text-[#0045b7] hover:underline cursor-pointer"
                  >
                    Back to invitation
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="px-4 py-1.5 rounded-lg bg-[#17233D] text-white text-[12px] font-semibold cursor-pointer"
                  >
                    Return to Login
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
