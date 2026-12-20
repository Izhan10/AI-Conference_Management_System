import { UserRole } from '../types';

export const getRoleHomeRoute = (role: UserRole): string => {
  switch (role) {
    case 'Admin':
      return '/admin/conferences';
    case 'Chair':
      return '/chair/dashboard';
    case 'Reviewer':
      return '/reviewer/dashboard';
    case 'Author':
    default:
      return '/author/dashboard';
  }
};
