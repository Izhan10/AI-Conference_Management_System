import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { getApiErrorMessage } from '../../services/api';
import {
  getServerInvitationByToken,
  isServerInvitationToken,
  type PublicInvitationDto,
} from '../../services/conferenceApi';

export const InviteAcceptedPage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { invitations, conferences, currentUser, addToast, activeConference } = useApp();

  const isServerToken = isServerInvitationToken(token);
  const stateInvitation = (
    location.state as { invitation?: PublicInvitationDto } | null
  )?.invitation;
  const [serverInvitation, setServerInvitation] = useState<PublicInvitationDto | null>(
    stateInvitation ?? null
  );
  const [loading, setLoading] = useState(isServerToken && !stateInvitation);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    // The one-time invitation token is consumed by acceptance, so the normal
    // confirmation flow carries the accepted summary in navigation state.
    if (!isServerToken || !token || stateInvitation) return;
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
  }, [isServerToken, token, stateInvitation]);

  const prototypeInvitation = invitations.find((i) => i.token === token) || {
    id: 'inv-temp',
    token: token || 'tok-cambridge-adams-774',
    email: 'reviewer@university.edu',
    name: 'Dr. Marcus Vance',
    conferenceId: 'conf-isrdai-2026',
    status: 'Accepted' as const,
    invitedBy: 'user-chair',
    invitedAt: '2026-11-01T10:00:00Z',
  };
  const prototypeConference =
    conferences.find((c) => c.id === prototypeInvitation.conferenceId) || activeConference;

  const invitation =
    isServerToken && serverInvitation
      ? {
          email: serverInvitation.email,
          name: serverInvitation.name,
          conferenceId: serverInvitation.conferenceId,
        }
      : prototypeInvitation;
  const display =
    isServerToken && serverInvitation
      ? {
          acronym: serverInvitation.conferenceAcronym,
          year: serverInvitation.conferenceYear,
          name: serverInvitation.conferenceName,
          track:
            conferences.find((c) => c.id === serverInvitation.conferenceId)?.cfp?.tracks?.[0] ||
            'Program Committee',
        }
      : {
          acronym: prototypeConference.acronym,
          year: prototypeConference.year,
          name: prototypeConference.name,
          track: prototypeConference.cfp?.tracks?.[0] || 'Main Research Track',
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
            {loading ? 'Verifying your reviewer invitation…' : loadError}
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

  const handleCompleteRegistration = () => {
    if (currentUser) {
      if (currentUser.activeRole !== 'Reviewer') {
        addToast(
          'Reviewer Workspace Unavailable',
          'Sign in with the invited reviewer account to configure its expertise and COI profile.',
          'info'
        );
        navigate('/login');
        return;
      }
      navigate('/reviewer/profile');
      return;
    }
    addToast(
      'Sign In Required',
      `Sign in with ${invitation.email} (or create an account with that e-mail) to complete your reviewer profile.`,
      'info'
    );
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-[#f8f9fb] flex items-center justify-center p-4 md:p-8 font-sans">
      <div className="max-w-[800px] w-full bg-white rounded-2xl border border-[#E3E7EC] shadow-[0_4px_24px_-2px_rgba(23,35,61,0.08)] overflow-hidden">
        {/* Top Header Strip */}
        <div className="bg-[#17233D] px-8 py-6 text-white flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#2f5fd0] text-white flex items-center justify-center font-bold">
              <span className="material-symbols-outlined text-[24px]">verified</span>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#d1dcff]">
                Candidate Response
              </p>
              <h1 className="font-serif text-[20px] font-bold text-white">
                Invitation Accepted
              </h1>
            </div>
          </div>

          <span className="px-3 py-1 rounded-full bg-[#DCFCE7] text-[#15803D] text-[12px] font-semibold flex items-center gap-1.5 shadow-sm">
            <span className="w-2 h-2 rounded-full bg-[#15803D]" />
            Reviewer Role Active
          </span>
        </div>

        {/* 3-Step Progress Tracker */}
        <div className="p-8 border-b border-[#E3E7EC] bg-[#f8f9fb]">
          <div className="flex items-center justify-between max-w-xl mx-auto relative">
            <div className="flex flex-col items-center relative z-10">
              <div className="w-9 h-9 rounded-full bg-[#DCFCE7] text-[#15803D] border-2 border-[#15803D] flex items-center justify-center font-semibold text-[13px] shadow-sm">
                <span className="material-symbols-outlined text-[18px]">check</span>
              </div>
              <span className="text-[12px] font-semibold text-[#17233D] mt-2">Invitation Sent</span>
              <span className="text-[11px] text-[#737685]">Completed</span>
            </div>

            <div className="flex-1 h-0.5 bg-[#15803D] -mt-5 mx-2" />

            <div className="flex flex-col items-center relative z-10">
              <div className="w-9 h-9 rounded-full bg-[#DCFCE7] text-[#15803D] border-2 border-[#15803D] flex items-center justify-center font-semibold text-[13px] shadow-sm">
                <span className="material-symbols-outlined text-[18px]">check</span>
              </div>
              <span className="text-[12px] font-semibold text-[#17233D] mt-2">Accepted</span>
              <span className="text-[11px] text-[#737685]">Confirmed</span>
            </div>

            <div className="flex-1 h-0.5 bg-[#2f5fd0] -mt-5 mx-2" />

            <div className="flex flex-col items-center relative z-10">
              <div className="w-9 h-9 rounded-full bg-[#2f5fd0] text-white border-2 border-[#2f5fd0] flex items-center justify-center font-semibold text-[13px] shadow-sm">
                3
              </div>
              <span className="text-[12px] font-semibold text-[#0045b7] mt-2">Account Setup</span>
              <span className="text-[11px] font-semibold text-[#2f5fd0]">
                Step 3 of 3 (Active)
              </span>
            </div>
          </div>
        </div>

        {/* Summary Card Info */}
        <div className="p-8 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-5 rounded-xl bg-[#f8f9fb] border border-[#E3E7EC]">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#737685]">
                Conference &amp; Track
              </span>
              <p className="text-[14px] font-bold text-[#17233D] mt-0.5">
                {display.acronym} {display.year}
              </p>
              <p className="text-[12px] text-[#484f59]">
                Track: {display.track}
              </p>
            </div>
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#737685]">
                Designated Reviewer
              </span>
              <p className="text-[14px] font-bold text-[#17233D] mt-0.5">
                {invitation.name || invitation.email}
              </p>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#15803D]">
                <span className="material-symbols-outlined text-[14px]">verified</span>
                Verified Scholar
              </span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#f0f4fc] border border-[#2f5fd0]/20 flex items-start gap-3">
            <span className="material-symbols-outlined text-[#2f5fd0] text-[22px] shrink-0 mt-0.5">
              shield_with_heart
            </span>
            <div>
              <h3 className="text-[13px] font-semibold text-[#17233D]">
                Invitation link verified. Direct onboarding active.
              </h3>
              <p className="text-[12px] text-[#434653] mt-0.5 leading-relaxed">
                No administrator approval is required for invited reviewers. Your Reviewer role is active immediately so you can configure topic expertise, declare conflicts of interest, and bid on manuscripts.
              </p>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-8 py-5 border-t border-[#E3E7EC] bg-[#f8f9fb] flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() =>
                addToast(
                  'Confirmation Dispatched',
                  `Confirmation email queued for ${invitation.email} in Outbox.`,
                  'info'
                )
              }
              className="px-4 py-2 rounded-lg border border-[#E3E7EC] text-[#17233D] hover:bg-white text-[13px] font-medium transition-colors cursor-pointer"
            >
              Email Confirmation
            </button>
            <button
              type="button"
              onClick={() =>
                addToast('Support Desk', 'Program Chair Desk contact: chair@university.edu', 'info')
              }
              className="px-4 py-2 rounded-lg border border-[#E3E7EC] text-[#737685] hover:bg-white hover:text-[#17233D] text-[13px] font-medium transition-colors cursor-pointer"
            >
              Support
            </button>
          </div>

          <button
            type="button"
            onClick={handleCompleteRegistration}
            className="w-full sm:w-auto px-6 py-2.5 rounded-lg bg-[#2f5fd0] hover:bg-[#244DB0] text-white text-[13px] font-semibold transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Complete Reviewer Profile</span>
            <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
          </button>
        </div>
      </div>
    </div>
  );
};
