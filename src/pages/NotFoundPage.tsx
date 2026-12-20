import React from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useApp } from '../store/AppContext';
import { Button } from '../components/ui/Button';
import { AlertCircle, ArrowLeft, Home } from 'lucide-react';

export const NotFoundPage: React.FC = () => {
  const navigate = useNavigate();
  const { currentUser } = useApp();

  const getHomeRoute = () => {
    if (!currentUser) return '/login';
    switch (currentUser.activeRole) {
      case 'Admin':
        return '/admin/approvals';
      case 'Chair':
        return '/chair/dashboard';
      case 'Reviewer':
        return '/reviewer/dashboard';
      case 'Author':
      default:
        return '/author/dashboard';
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4 border border-slate-200">
          <AlertCircle className="w-8 h-8 text-slate-500" />
        </div>
        <h1 className="text-4xl font-extrabold text-slate-900 tracking-tight">404</h1>
        <h2 className="text-lg font-semibold text-slate-700 mt-2">Page Not Found</h2>
        <p className="mt-2 text-sm text-slate-500 max-w-sm mx-auto">
          The requested page does not exist or has been moved within the AICMS system.
        </p>

        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Button variant="secondary" onClick={() => navigate(-1)}>
            <ArrowLeft className="w-4 h-4 mr-1.5" />
            Go Back
          </Button>
          <Button variant="primary" onClick={() => navigate(getHomeRoute())}>
            <Home className="w-4 h-4 mr-1.5" />
            Return to Dashboard
          </Button>
        </div>
      </div>
    </div>
  );
};
