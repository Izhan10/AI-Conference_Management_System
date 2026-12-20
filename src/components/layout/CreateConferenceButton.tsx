import React from 'react';
import { useNavigate } from 'react-router-dom';

interface CreateConferenceButtonProps {
  className?: string;
  children?: React.ReactNode;
}

/**
 * Any non-Admin user can propose a conference. Proposals are created outside
 * the Chair workspace and do not grant Chair until an Admin approves them.
 */
export const CreateConferenceButton: React.FC<CreateConferenceButtonProps> = ({
  className,
  children,
}) => {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => navigate('/requests/new')}
      className={className}
    >
      {children ?? 'Propose New Conference'}
    </button>
  );
};
