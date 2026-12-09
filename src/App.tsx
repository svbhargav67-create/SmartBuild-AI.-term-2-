import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes, Navigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { PublicNavbar } from '@/components/layout/PublicNavbar';
import { PublicFooter } from '@/components/layout/PublicFooter';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { AuthProvider } from '@/features/auth/AuthContext';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import { RegisterPage } from '@/features/auth/pages/RegisterPage';
import { ForgotPasswordPage } from '@/features/auth/pages/ForgotPasswordPage';
import { ResetPasswordPage } from '@/features/auth/pages/ResetPasswordPage';
import { AccountWorkspacePage } from '@/features/auth/pages/AccountWorkspacePage';
import { PricingPage, AboutPage, ContactPage } from '@/features/public/PublicPages';

// Route-level code splitting keeps Three.js isolated to `/` and reduces initial JS payload
const LandingPage = lazy(() =>
  import('@/features/landing/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const IntelligenceDashboardPage = lazy(() =>
  import('@/features/intelligence/IntelligenceDashboardPage').then((m) => ({
    default: m.IntelligenceDashboardPage,
  }))
);
const WorkspaceDashboardPage = lazy(() =>
  import('@/features/workspace/pages/WorkspaceDashboardPage').then((m) => ({
    default: m.WorkspaceDashboardPage,
  }))
);
const OrganizationManagementPage = lazy(() =>
  import('@/features/workspace/pages/OrganizationManagementPage').then((m) => ({
    default: m.OrganizationManagementPage,
  }))
);
const ComplaintsPage = lazy(() =>
  import('@/features/workspace/pages/ComplaintsPage').then((m) => ({
    default: m.ComplaintsPage,
  }))
);
const MaintenancePage = lazy(() =>
  import('@/features/workspace/pages/MaintenancePage').then((m) => ({
    default: m.MaintenancePage,
  }))
);
const VisitorsPage = lazy(() =>
  import('@/features/workspace/pages/VisitorsPage').then((m) => ({
    default: m.VisitorsPage,
  }))
);
const FinancePage = lazy(() =>
  import('@/features/workspace/pages/FinancePage').then((m) => ({
    default: m.FinancePage,
  }))
);
const PlatformAdminPage = lazy(() =>
  import('@/features/saas/pages/PlatformAdminPage').then((m) => ({
    default: m.PlatformAdminPage,
  }))
);
const OrganizationSubscriptionPage = lazy(() =>
  import('@/features/saas/pages/OrganizationSubscriptionPage').then((m) => ({
    default: m.OrganizationSubscriptionPage,
  }))
);

function RouteLoadingFallback() {
  return (
    <main className="flex min-h-[60vh] items-center justify-center px-4 pt-24 text-sm text-slate-400">
      <Loader2 className="mr-2 h-4 w-4 animate-spin text-sky-400" />
      <span>Loading view...</span>
    </main>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <div className="flex min-h-screen flex-col bg-obsidian-950 text-slate-100">
          <PublicNavbar />
          <div className="flex-1">
            <ErrorBoundary>
              <Suspense fallback={<RouteLoadingFallback />}>
                <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/intelligence" element={<IntelligenceDashboardPage />} />
              <Route path="/pricing" element={<PricingPage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route
                path="/account"
                element={
                  <ProtectedRoute>
                    <AccountWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/workspace"
                element={
                  <ProtectedRoute>
                    <WorkspaceDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/workspace/organization"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'platform_super_admin',
                      'organization_owner',
                      'building_manager',
                    ]}
                  >
                    <OrganizationManagementPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/workspace/complaints"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'platform_super_admin',
                      'organization_owner',
                      'building_manager',
                      'maintenance_staff',
                      'resident',
                      'student',
                    ]}
                  >
                    <ComplaintsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/workspace/maintenance"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'platform_super_admin',
                      'organization_owner',
                      'building_manager',
                      'maintenance_staff',
                    ]}
                  >
                    <MaintenancePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/workspace/visitors"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'platform_super_admin',
                      'organization_owner',
                      'building_manager',
                      'security_guard',
                      'resident',
                      'student',
                    ]}
                  >
                    <VisitorsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/workspace/finance"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'platform_super_admin',
                      'organization_owner',
                      'finance_manager',
                      'resident',
                      'student',
                    ]}
                  >
                    <FinancePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/workspace/subscription"
                element={
                  <ProtectedRoute
                    allowedRoles={['platform_super_admin', 'organization_owner']}
                  >
                    <OrganizationSubscriptionPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/platform"
                element={
                  <ProtectedRoute allowedRoles={['platform_super_admin']}>
                    <PlatformAdminPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </ErrorBoundary>
          </div>
          <PublicFooter />
        </div>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
