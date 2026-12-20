import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';

export const ReviewerInvitationsPage: React.FC = () => {
  const { invitations, conferences, currentUser, respondToInvitation, addToast } = useApp();
  const navigate = useNavigate();
  const [declineToken, setDeclineToken] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState(
    'Competing review commitments during the evaluation window.'
  );

  const myInvitations = invitations.filter(
    (inv) => inv.email.toLowerCase() === currentUser?.email.toLowerCase()
  );

  return (
    <div className="flex flex-col gap-6 max-w-[1200px] mx-auto w-full">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[12px] text-[#737685] mb-1">
            <span>Peer Review Console</span>
            <span>&middot;</span>
            <span className="text-[#0045b7] font-medium">Program Committee</span>
          </div>
          <h1 className="font-serif text-[28px] md:text-[36px] font-bold text-[#17233D] tracking-tight">
            Review Invitations
          </h1>
          <p className="text-[13px] text-[#434653] mt-1">
            Accepting a Chair invitation immediately activates your Reviewer credentials for bidding and evaluation.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/invite/tok-cambridge-adams-774')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#E3E7EC] bg-white hover:bg-[#f0f4fc] text-[#0045b7] text-[13px] font-semibold shadow-sm cursor-pointer"
        >
          <span className="material-symbols-outlined text-[18px]">open_in_new</span>
          <span>Preview Invitation Letter View</span>
        </button>
      </div>

      {myInvitations.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#E3E7EC] p-8 text-center text-[13px] text-[#737685]">
          No invitations are currently addressed to {currentUser?.email}. You can preview the standalone invitation screen using the button above.
        </div>
      ) : (
        <div className="space-y-4">
          {myInvitations.map((inv) => {
            const conf = conferences.find((c) => c.id === inv.conferenceId);
            return (
              <div
                key={inv.id}
                className="bg-white rounded-xl border border-[#E3E7EC] p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-[#f2f4f6] text-[#434653]">
                      {inv.token}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                        inv.status === 'Accepted'
                          ? 'bg-[#DCFCE7] text-[#15803D]'
                          : inv.status === 'Declined'
                          ? 'bg-[#FEE2E2] text-[#DC2626]'
                          : 'bg-[#FEF3C7] text-[#B45309]'
                      }`}
                    >
                      {inv.status}
                    </span>
                  </div>
                  <h2 className="font-serif text-[18px] font-bold text-[#17233D]">
                    {conf ? `${conf.acronym} ${conf.year}: ${conf.name}` : 'Program Committee Invitation'}
                  </h2>
                  <p className="text-[12px] text-[#737685]">
                    Addressed to {inv.name || inv.email} &middot; Sent{' '}
                    {new Date(inv.invitedAt).toLocaleDateString()}
                  </p>
                  {inv.declineReason && (
                    <p className="text-[12px] text-[#ba1a1a]">Decline note: {inv.declineReason}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => navigate(`/invite/${inv.token}`)}
                    className="px-3.5 py-2 rounded-lg border border-[#E3E7EC] text-[#17233D] hover:bg-[#f2f4f6] text-[12px] font-semibold cursor-pointer"
                  >
                    Open Full Letter
                  </button>
                  {inv.status === 'Pending' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setDeclineToken(inv.token)}
                        className="px-3.5 py-2 rounded-lg border border-[#E3E7EC] text-[#ba1a1a] hover:bg-[#ffdad6]/40 text-[12px] font-semibold cursor-pointer"
                      >
                        Decline
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          respondToInvitation(inv.token, 'Accepted');
                          addToast(
                            'Invitation Accepted',
                            'Your Reviewer role is active immediately.',
                            'success'
                          );
                        }}
                        className="px-4 py-2 rounded-lg bg-[#2F5FD0] hover:bg-[#244DB0] text-white text-[12px] font-semibold cursor-pointer"
                      >
                        Accept Invitation
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Decline Reason Modal */}
      {declineToken && (
        <div className="fixed inset-0 bg-[#17233D]/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 border border-[#E3E7EC] shadow-2xl space-y-4">
            <h3 className="font-serif text-[18px] font-bold text-[#17233D]">
              Decline Invitation
            </h3>
            <p className="text-[12px] text-[#434653]">
              Provide an optional reason for the Program Chair:
            </p>
            <textarea
              rows={3}
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              className="w-full p-3 text-[13px] rounded-lg border border-[#E3E7EC]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeclineToken(null)}
                className="px-4 py-2 rounded-lg border border-[#E3E7EC] text-[12px] font-medium text-[#434653] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  respondToInvitation(declineToken, 'Declined', declineReason);
                  addToast('Invitation Declined', 'Program Chair has been notified.', 'info');
                  setDeclineToken(null);
                }}
                className="px-4 py-2 rounded-lg bg-[#ba1a1a] text-white text-[12px] font-semibold cursor-pointer"
              >
                Confirm Decline
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
