import React from 'react';
import { PaperStatus, AssignmentStatus, ReviewRecommendation } from '../../types';

interface StatusPillProps {
  status:
    | PaperStatus
    | AssignmentStatus
    | ReviewRecommendation
    | 'Active'
    | 'Invited'
    | 'Declined'
    | 'Approved'
    | 'Rejected'
    | 'Pending'
    | string;
  className?: string;
}

export const StatusPill: React.FC<StatusPillProps> = ({ status, className = '' }) => {
  // Map statuses to clean, high-contrast, accessible visual styles
  const getStyle = () => {
    switch (status) {
      case 'Accepted':
      case 'Strong Accept':
      case 'Approved':
      case 'Published':
      case 'Active':
      case 'Completed':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'Weak Accept':
        return 'bg-teal-50 text-teal-700 border-teal-200';
      case 'Revision Required':
      case 'Revision':
      case 'Borderline':
      case 'Pending Approval':
      case 'Pending':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'Under Review':
      case 'Assigned':
      case 'Invited':
      case 'Submitted':
        return 'bg-indigo-50 text-indigo-700 border-indigo-200';
      case 'Camera Ready':
        return 'bg-purple-50 text-purple-700 border-purple-200';
      case 'Rejected':
      case 'Strong Reject':
      case 'Weak Reject':
      case 'Declined':
      case 'Overdue':
        return 'bg-rose-50 text-rose-700 border-rose-200';
      default:
        return 'bg-slate-50 text-slate-700 border-slate-200';
    }
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${getStyle()} ${className} whitespace-nowrap shrink-0`}
    >
      {status}
    </span>
  );
};
