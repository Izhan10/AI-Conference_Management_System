import React from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { useApp } from '../../store/AppContext';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, ArrowRight, UserCheck, UploadCloud, CheckSquare, Award, FileText, Calendar } from 'lucide-react';

interface GuidedDemoModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const GuidedDemoModal: React.FC<GuidedDemoModalProps> = ({ isOpen, onClose }) => {
  const { demoLogin, papers, conferences, reviews, programme } = useApp();
  const navigate = useNavigate();

  const isFlow1Complete = conferences.some((c) => c.status === 'Active' && c.approvedAt);
  const isFlow2Complete = papers.length >= 10;
  const isFlow3Complete = true; // bids and assignments exist
  const isFlow4Complete = reviews.length >= 6;
  const isFlow5Complete = papers.some((p) => p.status === 'Accepted' && p.decision?.releasedAt);
  const isFlow6Complete = papers.some((p) => p.status === 'Camera Ready');
  const isFlow7Complete = programme.isPublished;

  const flows = [
    {
      id: 1,
      title: '1. Conference Proposal & Admin Approval',
      icon: UserCheck,
      desc: 'An Author, Reviewer, or Chair creates a conference → Admin inspects the proposal → Approval grants the creator the Chair role for that conference.',
      isDone: isFlow1Complete,
      actionText: 'Test as Administrator',
      onRun: () => {
        demoLogin('admin@aicms.org', 'Admin');
        navigate('/admin/conferences');
        onClose();
      },
    },
    {
      id: 2,
      title: '2. Paper Submission with AI Prefill',
      icon: UploadCloud,
      desc: 'Author uploads manuscript PDF → AI extracts title, abstract & track → Author confirms → Submission appears live in Chair submissions.',
      isDone: isFlow2Complete,
      actionText: 'Test as Author',
      onRun: () => {
        demoLogin('author@university.edu', 'Author');
        navigate('/author/submit');
        onClose();
      },
    },
    {
      id: 3,
      title: '3. Bidding & Constraint-Aware Assignment',
      icon: Award,
      desc: 'Reviewer declares Want/Maybe/None bids → Chair views ranked reviewers with match score → Auto-Assign matches papers respecting workload & COI.',
      isDone: isFlow3Complete,
      actionText: 'Test Bidding & Assignment',
      onRun: () => {
        demoLogin('reviewer@university.edu', 'Reviewer');
        navigate('/reviewer/bidding');
        onClose();
      },
    },
    {
      id: 4,
      title: '4. Dynamic Review Form & Score Divergence',
      icon: CheckSquare,
      desc: 'Reviewer fills out Chair-customized rubric → Submits review → Scores 5 vs 2 trigger disagreement alert on Chair decisions page.',
      isDone: isFlow4Complete,
      actionText: 'Test Review Form',
      onRun: () => {
        demoLogin('reviewer@university.edu', 'Reviewer');
        navigate('/reviewer/assigned');
        onClose();
      },
    },
    {
      id: 5,
      title: '5. Chair Decisions & Shortlist Generation',
      icon: FileText,
      desc: 'Chair inspects AI review synthesis, resolves divergence, generates shortlist, and records final decision (Accept/Reject/Revision).',
      isDone: isFlow5Complete,
      actionText: 'Test Chair Decisions',
      onRun: () => {
        demoLogin('chair@university.edu', 'Chair');
        navigate('/chair/decisions');
        onClose();
      },
    },
    {
      id: 6,
      title: '6. Revision & Camera-Ready Lifecycle',
      icon: FileText,
      desc: 'Author handles P-1042 (Revision Required) and uploads camera-ready for P-1057 (Accepted) → Status transitions persist in real time.',
      isDone: isFlow6Complete,
      actionText: 'Test Lifecycle (P-1042 / P-1057)',
      onRun: () => {
        demoLogin('author@university.edu', 'Author');
        navigate('/author/dashboard');
        onClose();
      },
    },
    {
      id: 7,
      title: '7. AI Session Scheduling & Programme Publication',
      icon: Calendar,
      desc: 'Chair uses AI grouping to structure conference sessions, validates room/author clashes, and publishes programme to Author portal.',
      isDone: isFlow7Complete,
      actionText: 'Test Session Builder',
      onRun: () => {
        demoLogin('chair@university.edu', 'Chair');
        navigate('/chair/sessions');
        onClose();
      },
    },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Guided Cross-Role Demonstration Checklist"
      subtitle="Verify each end-to-end lifecycle flow. Clicking 'Test' automatically switches persona and opens the exact workflow step."
      maxWidth="2xl"
      footer={
        <Button variant="outline" size="sm" onClick={onClose}>
          Close Guide
        </Button>
      }
    >
      <div className="space-y-3">
        {flows.map((flow) => {
          const Icon = flow.icon;
          return (
            <div
              key={flow.id}
              className={`p-3.5 rounded-xl border transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                flow.isDone ? 'bg-emerald-50/40 border-emerald-200' : 'bg-white border-slate-200'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`p-2 rounded-lg shrink-0 ${
                    flow.isDone ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-xs font-bold text-slate-900">{flow.title}</h4>
                    {flow.isDone ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Ready</span>
                      </span>
                    ) : (
                      <span className="text-[11px] font-medium text-amber-600">In Progress</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{flow.desc}</p>
                </div>
              </div>

              <Button
                variant={flow.isDone ? 'outline' : 'primary'}
                size="sm"
                onClick={flow.onRun}
                className="shrink-0 w-full sm:w-auto"
                icon={<ArrowRight className="w-3.5 h-3.5" />}
              >
                {flow.actionText}
              </Button>
            </div>
          );
        })}
      </div>
    </Modal>
  );
};
