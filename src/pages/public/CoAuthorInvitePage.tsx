import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useApp } from '../../store/AppContext';
import { getApiErrorMessage } from '../../services/api';
import {
  getServerCoAuthorInvitation,
  respondServerCoAuthorInvitation,
  type ServerCoAuthorInvitation,
} from '../../services/paperApi';

export const CoAuthorInvitePage: React.FC = () => {
  const { token = '' } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { currentUser, logout, coAuthorInvitations, addToast } = useApp();
  const isServerToken = /^[A-Za-z0-9_-]{43}$/.test(token);
  const [serverInvitation, setServerInvitation] = useState<ServerCoAuthorInvitation | null>(null);
  const [loading, setLoading] = useState(isServerToken);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [isAccepting, setIsAccepting] = useState(false);
  const automaticAcceptanceAttempted = useRef(false);

  const localInvitation = !isServerToken
    ? coAuthorInvitations.find((invitation) => invitation.token === token)
    : undefined;
  const email = serverInvitation?.email ?? localInvitation?.email;
  const invitePath = `/invite/co-author/${encodeURIComponent(token)}`;

  useEffect(() => {
    if (!isServerToken || !token) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    getServerCoAuthorInvitation(token)
      .then(({ invitation }) => {
        if (!cancelled) setServerInvitation(invitation);
      })
      .catch((cause) => {
        if (!cancelled) {
          setError(getApiErrorMessage(cause, 'This co-author invitation is invalid or unavailable.'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isServerToken, token]);

  const acceptInvitation = async () => {
    if (!currentUser || !email || currentUser.email.toLowerCase() !== email.toLowerCase()) {
      setError(`Sign in with ${email || 'the invited e-mail address'} to accept this invitation.`);
      return;
    }
    if (!isServerToken) {
      if (localInvitation?.status === 'Registered') setAccepted(true);
      else setError('This local invitation is not available for acceptance.');
      return;
    }

    setIsAccepting(true);
    setError(null);
    try {
      await respondServerCoAuthorInvitation(token);
      setAccepted(true);
      addToast('Co-author Invitation Accepted', 'The paper is now linked to your Author workspace.', 'success');
    } catch (cause) {
      setError(getApiErrorMessage(cause, 'Could not accept this co-author invitation.'));
    } finally {
      setIsAccepting(false);
    }
  };

  useEffect(() => {
    if (
      !loading &&
      serverInvitation?.status === 'PENDING' &&
      currentUser &&
      currentUser.email.toLowerCase() === serverInvitation.email.toLowerCase() &&
      !automaticAcceptanceAttempted.current
    ) {
      automaticAcceptanceAttempted.current = true;
      void acceptInvitation();
    }
  }, [loading, serverInvitation, currentUser]);

  const paperId = serverInvitation?.paperId ?? localInvitation?.paperId;
  const paperTitle = serverInvitation?.paperTitle;
  const invitationAlreadyAccepted =
    serverInvitation?.status === 'ACCEPTED' &&
    serverInvitation.acceptedById === currentUser?.id;
  const localInvitationLinked =
    localInvitation?.status === 'Registered' &&
    currentUser?.email.toLowerCase() === email?.toLowerCase();

  if (loading) {
    return (
      <div className="w-full max-w-[480px] mx-auto">
        <div className="hero">
          <div className="logo">AICMS</div>
          <p className="text-[13px] text-[#434653]">Paper co-author invitation</p>
        </div>
        <div className="card box text-center">Loading invitation…</div>
      </div>
    );
  }

  if (error && !email) {
    return (
      <div className="w-full max-w-[480px] mx-auto">
        <div className="hero">
          <div className="logo">AICMS</div>
          <p className="text-[13px] text-[#434653]">Paper co-author invitation</p>
        </div>
        <div className="card box space-y-3">
          <div className="err flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <Link className="btn o w text-center" to="/login">Return to sign in</Link>
        </div>
      </div>
    );
  }

  if (!email) {
    return (
      <div className="w-full max-w-[480px] mx-auto">
        <div className="hero">
          <div className="logo">AICMS</div>
          <p className="text-[13px] text-[#434653]">Paper co-author invitation</p>
        </div>
        <div className="card box space-y-3">
          <div className="err flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>This co-author invitation could not be found.</span>
          </div>
          <Link className="btn o w text-center" to="/login">Return to sign in</Link>
        </div>
      </div>
    );
  }

  const completed = accepted || invitationAlreadyAccepted || localInvitationLinked;
  const registeredElsewhere = serverInvitation?.status === 'ACCEPTED' && !invitationAlreadyAccepted;
  const accountMismatch = currentUser && currentUser.email.toLowerCase() !== email.toLowerCase();
  const registrationUrl = `/register?email=${encodeURIComponent(email)}&coauthor=${encodeURIComponent(token)}`;
  const loginUrl = `/login?returnTo=${encodeURIComponent(invitePath)}`;

  return (
    <div className="w-full max-w-[480px] mx-auto">
      <div className="hero">
        <div className="logo">AICMS</div>
        <p className="text-[13px] text-[#434653]">Paper co-author invitation</p>
      </div>
      <div className="card box space-y-4">
        <h2>{completed ? 'Paper linked to your account' : 'You’re invited to co-author'}</h2>
        {paperTitle && (
          <p className="text-sm text-[#434653]">
            {serverInvitation?.paperReference}: <b className="text-[#17233D]">{paperTitle}</b>
          </p>
        )}
        <p className="text-[13px] text-[#434653] leading-relaxed">
          Invitation for <b className="text-[#17233D]">{email}</b>
          {serverInvitation?.conferenceName ? ` · ${serverInvitation.conferenceName}` : ''}.
        </p>

        {completed ? (
          <div className="space-y-3">
            <div className="alert g flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Your account details are linked to the paper and you have Author access for this conference.</span>
            </div>
            {paperId && (
              <button type="button" className="btn w" onClick={() => navigate(`/author/papers/${paperId}`)}>
                View paper
              </button>
            )}
          </div>
        ) : registeredElsewhere ? (
          <div className="alert y">This invitation has already been accepted by the invited account.</div>
        ) : accountMismatch ? (
          <div className="space-y-3">
            <div className="alert y">
              You are signed in as {currentUser.email}. Accept this invitation with the invited account.
            </div>
            <button type="button" className="btn w" onClick={() => void logout()}>
              Sign out and continue
            </button>
          </div>
        ) : currentUser ? (
          <div className="space-y-3">
            {error && <div className="err">{error}</div>}
            <button type="button" className="btn w" onClick={() => void acceptInvitation()} disabled={isAccepting}>
              {isAccepting ? 'Linking paper…' : 'Accept invitation'}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <Link className="btn w block text-center" to={loginUrl}>Sign in to accept</Link>
            <Link className="btn o w block text-center" to={registrationUrl}>
              Register with this e-mail
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};
