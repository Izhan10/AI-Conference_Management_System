import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppContext';
import { useWorkspace } from '../../hooks/useWorkspace';
import { isServerRecordId } from '../../services/conferenceApi';
import { isDeadlinePassed } from '../../utils/deadlines';
import { PaperStatus } from '../../types';

export const AuthorDashboardPage: React.FC = () => {
  const {
    currentUser,
    activeConference,
    activeConferenceId,
    setActiveConferenceId,
    papers,
    simulatedCurrentDate,
    withdrawPaper,
    getSubmissionUpdateWindow,
    addToast,
  } = useApp();
  const { roleConferences } = useWorkspace();
  const navigate = useNavigate();

  const [withdrawConfirmId, setWithdrawConfirmId] = useState<string | null>(null);

  const myPapers = papers.filter((p) => {
    const matchesAuthor =
      p.authorId === currentUser?.id ||
      p.authors.some((a) => a.email.toLowerCase() === currentUser?.email.toLowerCase());
    return matchesAuthor && p.conferenceId === activeConferenceId;
  });

  const deadlineOptions = {
    useRealDate: isServerRecordId(activeConference.id),
    simulatedDate: simulatedCurrentDate,
  };
  const cameraDeadline = activeConference.cfp?.deadlines?.cameraReady || '';
  const isCameraWindowOpen = !isDeadlinePassed(cameraDeadline, deadlineOptions);

  const actionRequiredCount = myPapers.filter(
    (p) => p.status === 'Revision Required' || (p.status === 'Accepted' && isCameraWindowOpen)
  ).length;

  const getStatusPillClass = (status: PaperStatus) => {
    if (status === 'Accepted' || status === 'Camera Ready' || status === 'Published') return 'pill ok';
    if (status === 'Revision Required' || status === 'Under Review') return 'pill wn';
    if (status === 'Rejected') return 'pill er';
    return 'pill';
  };

  const submissionDeadline = activeConference.cfp?.deadlines?.submission || '';
  const updatesOpen = !isDeadlinePassed(submissionDeadline, deadlineOptions);
  const underReviewCount = myPapers.filter((p) => p.status === 'Under Review').length;
  const decidedCount = myPapers.filter((p) =>
    ['Accepted', 'Rejected', 'Camera Ready', 'Published'].includes(p.status)
  ).length;

  const getRequiredAction = (status: PaperStatus) => {
    if ((status === 'Submitted' || status === 'Under Review') && updatesOpen && submissionDeadline) {
      return `Can be updated until ${submissionDeadline}`;
    }
    if (status === 'Revision Required') return 'Revision required before deadline';
    if (status === 'Accepted') return isCameraWindowOpen ? 'Camera-ready upload open' : 'Camera-ready window closed';
    if (status === 'Camera Ready') return 'Awaiting publication';
    if (status === 'Rejected') return 'Review feedback';
    return 'No action required';
  };

  const getActionLabel = (status: PaperStatus) => {
    if (status === 'Revision Required') return 'Submit revised PDF';
    if (status === 'Accepted' && isCameraWindowOpen) return 'Upload camera-ready';
    return 'View';
  };

  const getActionTarget = (paperId: string, status: PaperStatus) => {
    if (status === 'Revision Required') return `/author/papers/${paperId}/revise`;
    if (status === 'Accepted' && isCameraWindowOpen) return `/author/papers/${paperId}/camera-ready`;
    return `/author/papers/${paperId}`;
  };

  return (
    <div className="space-y-4">
      <h1>My papers</h1>

      <div className="row items-center justify-between" style={{ marginBottom: '12px' }}>
        <div className="mut" style={{ flex: 3 }}>
          {activeConference.acronym} {activeConference.year} &middot; submit, track and update your papers here
        </div>
        <button
          type="button"
          className="btn"
          style={{ flex: 'none' }}
          onClick={() => navigate('/author/submit')}
        >
          + Submit paper
        </button>
      </div>

      {/* Summary for the selected conference only */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        {[
          { label: 'Papers submitted', value: String(myPapers.length), note: `${activeConference.acronym} ${activeConference.year}` },
          { label: 'Under review', value: String(underReviewCount), note: 'Waiting for reviewers' },
          { label: 'Decided', value: String(decidedCount), note: `${actionRequiredCount} need action` },
          {
            label: 'Submission deadline',
            value: submissionDeadline || 'Not set',
            note: updatesOpen ? 'Deadline not passed' : 'Deadline passed',
          },
          {
            label: 'Updates open',
            value: updatesOpen ? 'Yes' : 'No',
            note: updatesOpen ? 'Paper updates are open' : 'Paper updates are closed',
          },
        ].map((stat) => (
          <div key={stat.label} className="card">
            <div className="mut">{stat.label}</div>
            <div className="text-[22px] font-bold text-[#17233D] leading-tight">{stat.value}</div>
            <div className="mut">{stat.note}</div>
          </div>
        ))}
      </div>

      {/* Conferences (current and past) */}
      <div className="card">
        <h2>My Author conferences (current and past)</h2>
        <div className="space-y-2.5 mt-3">
          {roleConferences.map((conf) => {
            const confPaperCount = papers.filter(
              (p) =>
                p.conferenceId === conf.id &&
                (p.authorId === currentUser?.id ||
                  p.authors.some((a) => a.email.toLowerCase() === currentUser?.email.toLowerCase()))
            ).length;
            const isCurrent = conf.id === activeConferenceId;
            return (
              <div
                key={conf.id}
                className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E3E7EC] first:border-t-0 first:pt-0"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <b className="text-[13px] text-[#17233D]">
                      {conf.acronym} {conf.year} &mdash; {conf.name}
                    </b>
                    {isCurrent && <span className="pill ok">Default</span>}
                    {conf.status === 'Concluded' && <span className="pill">Completed</span>}
                  </div>
                  <div className="mut">
                    {conf.status === 'Concluded'
                      ? `Ended · past conference · ${confPaperCount} paper(s)`
                      : `Open · ${confPaperCount} paper(s)`}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {!isCurrent && (
                    <button
                      type="button"
                      className="btn o s"
                      onClick={() => {
                        setActiveConferenceId(conf.id);
                        addToast('Conference Selected', `Active context: ${conf.name}`, 'info');
                      }}
                    >
                      Open
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn o s"
                    onClick={() => {
                      if (conf.status === 'Concluded') {
                        setActiveConferenceId(conf.id);
                        navigate('/author/programme');
                      } else {
                        navigate(`/author/submit?conferenceId=${encodeURIComponent(conf.id)}`);
                      }
                    }}
                  >
                    {conf.status === 'Concluded' ? 'View programme' : 'Submit paper'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {actionRequiredCount > 0 && (
        <div className="alert">
          {actionRequiredCount} paper{actionRequiredCount === 1 ? '' : 's'} need your action.
        </div>
      )}

      {/* Papers Table */}
      <div className="card">
        {myPapers.length === 0 ? (
          <div className="py-6 text-center space-y-2">
            <p className="mut">
              You have not submitted any manuscripts to {activeConference.acronym} {activeConference.year} yet.
            </p>
            <button type="button" className="btn s" onClick={() => navigate('/author/submit')}>
              + Submit your first paper
            </button>
          </div>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>ID</th>
                <th>Paper</th>
                <th>Status</th>
                <th>Required action</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {myPapers.map((paper) => (
                <tr key={paper.id}>
                  <td className="font-mono font-semibold text-[#0045b7]">{paper.id}</td>
                  <td>
                    <button
                      type="button"
                      className="link text-left"
                      onClick={() => navigate(`/author/papers/${paper.id}`)}
                    >
                      {paper.title}
                    </button>
                    <div className="mut">{paper.track} &middot; {paper.type}</div>
                  </td>
                  <td>
                    <span className={getStatusPillClass(paper.status)}>{paper.status}</span>
                  </td>
                  <td>{getRequiredAction(paper.status)}</td>
                  <td>
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <button
                        type="button"
                        className="btn s"
                        onClick={() => navigate(getActionTarget(paper.id, paper.status))}
                      >
                        {getActionLabel(paper.status)}
                      </button>
                      {(paper.status === 'Submitted' || paper.status === 'Under Review') &&
                        getSubmissionUpdateWindow(paper.id).open && (
                          <button
                            type="button"
                            className="btn o s"
                            onClick={() => navigate(`/author/papers/${paper.id}/update`)}
                          >
                            Update
                          </button>
                        )}
                      {paper.status !== 'Published' &&
                        paper.status !== 'Camera Ready' && (
                          <button
                            type="button"
                            className="btn o s"
                            onClick={() => setWithdrawConfirmId(paper.id)}
                          >
                            Withdraw
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Withdraw Confirmation Modal */}
      {withdrawConfirmId && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="card max-w-md w-full space-y-3 shadow-2xl">
            <h2>Withdraw submission {withdrawConfirmId}?</h2>
            <p className="mut">
              Withdrawing removes the manuscript from peer review evaluation for {activeConference.acronym} {activeConference.year}. This action is recorded in the conference ledger.
            </p>
            <div className="row justify-end pt-2">
              <button
                type="button"
                className="btn o s"
                onClick={() => setWithdrawConfirmId(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn s bg-[#ba1a1a] border-[#ba1a1a] hover:bg-[#93000a] text-white"
                style={{ background: '#ba1a1a', borderColor: '#ba1a1a' }}
                onClick={() => {
                  withdrawPaper(withdrawConfirmId);
                  addToast('Submission Withdrawn', `Paper ${withdrawConfirmId} has been withdrawn.`, 'info');
                  setWithdrawConfirmId(null);
                }}
              >
                Confirm Withdraw
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
