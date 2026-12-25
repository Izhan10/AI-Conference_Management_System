/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppProvider, useApp } from './store/AppContext';

// Layouts
import { PublicLayout } from './layouts/PublicLayout';
import { AuthorLayout } from './layouts/AuthorLayout';
import { ReviewerLayout } from './layouts/ReviewerLayout';
import { ChairLayout } from './layouts/ChairLayout';
import { AdminLayout } from './layouts/AdminLayout';
import { RequestsLayout } from './layouts/RequestsLayout';

// Public Pages
import { LoginPage } from './pages/public/LoginPage';
import { RegisterPage } from './pages/public/RegisterPage';
import { VerifyEmailPage } from './pages/public/VerifyEmailPage';
import { ForgotPasswordPage } from './pages/public/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/public/ResetPasswordPage';
import { TwoFactorPage } from './pages/public/TwoFactorPage';
import { SessionEndedPage } from './pages/public/SessionEndedPage';
import { InviteReviewerPage } from './pages/public/InviteReviewerPage';
import { InviteAcceptedPage } from './pages/public/InviteAcceptedPage';
import { CoAuthorInvitePage } from './pages/public/CoAuthorInvitePage';

// Author Pages
import { AuthorDashboardPage } from './pages/author/AuthorDashboardPage';
import { AuthorConferencesPage } from './pages/author/AuthorConferencesPage';
import { AuthorCfpPage } from './pages/author/AuthorCfpPage';
import { AuthorSubmitPage } from './pages/author/AuthorSubmitPage';
import { AuthorSubmitSuccessPage } from './pages/author/AuthorSubmitSuccessPage';
import { AuthorPaperDetailPage } from './pages/author/AuthorPaperDetailPage';
import { AuthorRevisePage } from './pages/author/AuthorRevisePage';
import { AuthorUpdatePage } from './pages/author/AuthorUpdatePage';
import { AuthorCameraReadyPage } from './pages/author/AuthorCameraReadyPage';
import { AuthorProgrammePage } from './pages/author/AuthorProgrammePage';
import { AuthorNotificationsPage } from './pages/author/AuthorNotificationsPage';
import { AuthorAccountPage } from './pages/author/AuthorAccountPage';

// Reviewer Pages
import { ReviewerDashboardPage } from './pages/reviewer/ReviewerDashboardPage';
import { ReviewerProfilePage } from './pages/reviewer/ReviewerProfilePage';
import { ReviewerBiddingPage } from './pages/reviewer/ReviewerBiddingPage';
import { ReviewerAssignedPage } from './pages/reviewer/ReviewerAssignedPage';
import { ReviewerPaperSummaryPage } from './pages/reviewer/ReviewerPaperSummaryPage';
import { ReviewerReviewFormPage } from './pages/reviewer/ReviewerReviewFormPage';
import { ReviewerReceiptPage } from './pages/reviewer/ReviewerReceiptPage';
import { ReviewerNotificationsPage } from './pages/reviewer/ReviewerNotificationsPage';
import { ReviewerInvitationsPage } from './pages/reviewer/ReviewerInvitationsPage';

// Chair Pages
import { ChairDashboardPage } from './pages/chair/ChairDashboardPage';
import { ChairCreateConferencePage } from './pages/chair/ChairCreateConferencePage';
import { ChairConferencesPage } from './pages/chair/ChairConferencesPage';
import { ChairCfpPage } from './pages/chair/ChairCfpPage';
import { ChairCommitteePage } from './pages/chair/ChairCommitteePage';
import { ChairPapersPage } from './pages/chair/ChairPapersPage';
import { ChairPaperDetailPage } from './pages/chair/ChairPaperDetailPage';
import { ChairAssignmentPage } from './pages/chair/ChairAssignmentPage';
import { ChairReviewSettingsPage } from './pages/chair/ChairReviewSettingsPage';
import { ChairDecisionsPage } from './pages/chair/ChairDecisionsPage';
import { ChairSessionsPage } from './pages/chair/ChairSessionsPage';
import { ChairAnnouncementsPage } from './pages/chair/ChairAnnouncementsPage';
import { ChairReportsPage } from './pages/chair/ChairReportsPage';
import { ChairNotificationsPage } from './pages/chair/ChairNotificationsPage';
import { ChairPendingApprovalPage } from './pages/chair/ChairPendingApprovalPage';

// Admin Pages
import { AdminConferenceApprovalsPage } from './pages/admin/AdminConferenceApprovalsPage';
import { AdminActivityPage } from './pages/admin/AdminActivityPage';
import { AdminAuditPage } from './pages/admin/AdminAuditPage';
import { AdminAccountPage } from './pages/admin/AdminAccountPage';

// Error Page
import { NotFoundPage } from './pages/NotFoundPage';

import { getRoleHomeRoute } from './utils/routes';

// Root redirect handler
const RootRedirect: React.FC = () => {
  const { currentUser } = useApp();

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={getRoleHomeRoute(currentUser.activeRole)} replace />;
};

// Holds route rendering until the initial `/auth/me` session check finishes so
// protected layouts never redirect an already signed-in user to /login.
const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { authReady } = useApp();

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f8f9fb] text-[#434653] text-sm">
        Checking your secure session...
      </div>
    );
  }

  return <>{children}</>;
};

export default function App() {
  return (
    <AppProvider>
      <HashRouter>
        <AuthGate>
          <Routes>
          {/* Index Route */}
          <Route path="/" element={<RootRedirect />} />

          {/* Public Routes */}
          <Route element={<PublicLayout />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/two-factor" element={<TwoFactorPage />} />
            <Route path="/session-ended" element={<SessionEndedPage />} />
            <Route path="/invite/co-author/:token" element={<CoAuthorInvitePage />} />
            <Route path="/invite/:token" element={<InviteReviewerPage />} />
            <Route path="/invite/:token/accepted" element={<InviteAcceptedPage />} />
          </Route>

          {/* Author Routes */}
          <Route path="/author" element={<AuthorLayout />}>
            <Route index element={<Navigate to="/author/dashboard" replace />} />
            <Route path="dashboard" element={<AuthorDashboardPage />} />
            <Route path="conferences" element={<AuthorConferencesPage />} />
            <Route path="cfp" element={<AuthorCfpPage />} />
            <Route path="submit" element={<AuthorSubmitPage />} />
            <Route path="submit/success" element={<AuthorSubmitSuccessPage />} />
            <Route path="papers/:id" element={<AuthorPaperDetailPage />} />
            <Route path="papers/:id/revise" element={<AuthorRevisePage />} />
            <Route path="papers/:id/update" element={<AuthorUpdatePage />} />
            <Route path="papers/:id/camera-ready" element={<AuthorCameraReadyPage />} />
            <Route path="programme" element={<AuthorProgrammePage />} />
            <Route path="notifications" element={<AuthorNotificationsPage />} />
            <Route path="account" element={<AuthorAccountPage />} />
          </Route>

          {/* Reviewer Routes */}
          <Route path="/reviewer" element={<ReviewerLayout />}>
            <Route index element={<Navigate to="/reviewer/dashboard" replace />} />
            <Route path="dashboard" element={<ReviewerDashboardPage />} />
            <Route path="invitations" element={<ReviewerInvitationsPage />} />
            <Route path="profile" element={<ReviewerProfilePage />} />
            <Route path="bidding" element={<ReviewerBiddingPage />} />
            <Route path="assigned" element={<ReviewerAssignedPage />} />
            <Route path="papers/:id/summary" element={<ReviewerPaperSummaryPage />} />
            <Route path="paper/:id" element={<ReviewerPaperSummaryPage />} />
            <Route path="papers/:id/review" element={<ReviewerReviewFormPage />} />
            <Route path="review/:id" element={<ReviewerReviewFormPage />} />
            <Route path="receipt/:reviewId" element={<ReviewerReceiptPage />} />
            <Route path="review-submitted/:reviewId" element={<ReviewerReceiptPage />} />
            <Route path="notifications" element={<ReviewerNotificationsPage />} />
            <Route path="account" element={<ReviewerProfilePage />} />
          </Route>

          {/* Chair Routes */}
          <Route path="/chair" element={<ChairLayout />}>
            <Route index element={<Navigate to="/chair/dashboard" replace />} />
            <Route path="dashboard" element={<ChairDashboardPage />} />
            <Route path="conferences" element={<ChairConferencesPage />} />
            <Route path="cfp" element={<ChairCfpPage />} />
            <Route path="committee" element={<ChairCommitteePage />} />
            <Route path="papers" element={<ChairPapersPage />} />
            <Route path="papers/:id" element={<ChairPaperDetailPage />} />
            <Route path="assignment" element={<ChairAssignmentPage />} />
            <Route path="review-settings" element={<ChairReviewSettingsPage />} />
            <Route path="decisions" element={<ChairDecisionsPage />} />
            <Route path="sessions" element={<ChairSessionsPage />} />
            <Route path="announcements" element={<ChairAnnouncementsPage />} />
            <Route path="reports" element={<ChairReportsPage />} />
            <Route path="notifications" element={<ChairNotificationsPage />} />
            <Route path="account" element={<AuthorAccountPage />} />
          </Route>

          {/* Conference Proposals (any non-Admin user; outside Chair guard) */}
          <Route path="/requests" element={<RequestsLayout />}>
            <Route index element={<ChairPendingApprovalPage />} />
            <Route path="new" element={<ChairCreateConferencePage />} />
          </Route>
          <Route path="/chair/create-conference" element={<Navigate to="/requests/new" replace />} />
          <Route path="/chair/pending-approval" element={<Navigate to="/requests" replace />} />

          {/* System Admin Routes */}
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<Navigate to="/admin/conferences" replace />} />
            <Route path="conferences" element={<AdminConferenceApprovalsPage />} />
            <Route path="approvals" element={<Navigate to="/admin/conferences" replace />} />
            <Route path="activity" element={<AdminActivityPage />} />
            <Route path="audit" element={<AdminAuditPage />} />
            <Route path="account" element={<AdminAccountPage />} />
          </Route>

          {/* Catch-all 404 Route */}
          <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </AuthGate>
      </HashRouter>
    </AppProvider>
  );
}
