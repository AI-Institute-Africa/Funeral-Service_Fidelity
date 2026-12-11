import { QueryClientProvider } from '@tanstack/react-query'
import { lazy } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AccountLayout } from '@/components/layout/AccountLayout'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { ChemaWalletLayout } from '@/components/layout/ChemaWalletLayout'
import { HomeLayout } from '@/components/layout/HomeLayout'
import { PortalLayout } from '@/components/layout/PortalLayout'
import { paths } from '@/config/routes'
import { myTasksPermission } from '@/config/site'
import { AuthProvider, RequireAuth, useAuth } from '@/features/auth'
import { CartDrawer } from '@/features/marketplace'
import { HomePage } from '@/features/home/HomePage'
import { queryClient } from '@/lib/query-client'
import { ErrorBoundary } from './ErrorBoundary'
import { NotFoundPage } from './NotFoundPage'
import { RouteEffects } from './RouteEffects'

const PortalOverviewPage = lazy(() => import('@/features/admin/OverviewPage'))
const StaffHomePage = lazy(() => import('@/features/admin/StaffHomePage'))
const PortalRequestsPage = lazy(() => import('@/features/admin/RequestsPage'))
const PortalOrdersPage = lazy(() => import('@/features/admin/OrdersPage'))
const PortalCustomersPage = lazy(() => import('@/features/admin/CustomersPage'))
const PortalProvidersPage = lazy(() => import('@/features/admin/ProvidersPage'))
const PortalMessagingPage = lazy(() => import('@/features/alerts/MessagingPage'))
const PortalActivityPage = lazy(() => import('@/features/admin/ActivityPage'))
const PortalOperationsPage = lazy(() => import('@/features/operations/OperationsPage'))
const PortalPolicyImportPage = lazy(() => import('@/features/operations/PolicyImportPage'))
const PortalConsentPage = lazy(() => import('@/features/admin/ConsentRegisterPage'))
const ConsentPage = lazy(() => import('@/features/consent/ConsentPage'))
const UnsubscribePage = lazy(() => import('@/features/consent/UnsubscribePage'))
const PrivacyCentrePage = lazy(() => import('@/features/consent/PrivacyCentrePage'))
const PortalUsersPage = lazy(() => import('@/features/admin/UsersPage'))
const PortalAuditPage = lazy(() => import('@/features/admin/AuditPage'))
const PortalFuneralCasesPage = lazy(() => import('@/features/operations/AdminCasesPage'))
const FuneralFeedbackPage = lazy(() => import('@/features/funeral-feedback/FuneralFeedbackPage'))
const PortalAssetsInventoryPage = lazy(() => import('@/features/operations/AssetInventoryPage'))
const PortalFleetPage = lazy(() => import('@/features/operations/FleetManagementPage'))
const PortalMyTasksPage = lazy(() => import('@/features/operations/MyTasksPage'))
const PortalStaffPage = lazy(() => import('@/features/admin/StaffPage'))
const AccountFuneralCasesPage = lazy(() => import('@/features/operations/FuneralCasesPage'))
const LoginPage = lazy(() => import('@/features/account/LoginPage'))
const SignupPage = lazy(() => import('@/features/account/SignupPage'))
const DashboardPage = lazy(() => import('@/features/account/DashboardPage'))
const PolicyPage = lazy(() => import('@/features/account/PolicyPage'))
const RequestsPage = lazy(() => import('@/features/account/RequestsPage'))
const ProfilePage = lazy(() => import('@/features/account/ProfilePage'))
const MemorialPage = lazy(() => import('@/features/memorials/MemorialPage'))
const MemorialsPage = lazy(() => import('@/features/memorials/MemorialsPage'))
const MemorialEditorPage = lazy(() => import('@/features/memorials/MemorialEditorPage'))
const FamilyHistoryPage = lazy(() => import('@/features/family-history/FamilyHistoryPage'))
const FuneralRecordsPage = lazy(() => import('@/features/funeral-records/FuneralRecordsPage'))
const FuneralRecordPage = lazy(() => import('@/features/funeral-records/FuneralRecordPage'))
const FuneralStreamingPage = lazy(() => import('@/features/funeral-streaming/FuneralStreamingPage'))
const FuneralStreamingDetailPage = lazy(() => import('@/features/funeral-streaming/FuneralStreamingDetailPage'))
const ExhumationCoveragePage = lazy(() => import('@/features/exhumation-coverage/ExhumationCoveragePage'))
const ExhumationCoverageDetailPage = lazy(() => import('@/features/exhumation-coverage/ExhumationCoverageDetailPage'))
const ChemaDashboardPage = lazy(() => import('@/features/chema-wallet/ChemaDashboardPage'))
const ChemaCasePage = lazy(() => import('@/features/chema-wallet/ChemaCasePage'))
const ContributePage = lazy(() => import('@/features/chema-wallet/ContributePage'))
const CemeteriesPage = lazy(() => import('@/features/cemeteries/CemeteriesPage'))
const EstatePage = lazy(() => import('@/features/estate/EstatePage'))
const AlertsPage = lazy(() => import('@/features/alerts/AlertsPage'))
const AftercarePage = lazy(() => import('@/features/aftercare/AftercarePage'))
const ProcessionPage = lazy(() => import('@/features/procession/ProcessionPage'))
const AssistantPage = lazy(() => import('@/features/assistant/AssistantPage'))
const DigitalServicesPage = lazy(() => import('@/features/digital-services/DigitalServicesPage'))
const AboutPage = lazy(() => import('@/features/about/AboutPage'))
const FuneralIntakePage = lazy(() => import('@/features/operations/IntakePage'))
const MarketplacePage = lazy(() => import('@/features/marketplace/MarketplacePage'))
const ProductPage = lazy(() => import('@/features/marketplace/ProductPage'))
const CheckoutPage = lazy(() => import('@/features/marketplace/CheckoutPage'))
const OrdersPage = lazy(() => import('@/features/marketplace/OrdersPage'))
const OrderPage = lazy(() => import('@/features/marketplace/OrderPage'))

export function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <BrowserRouter>
            <RouteEffects />
            <CartDrawer />
            <Routes>
              <Route path="/funeral-feedback" element={<FuneralFeedbackPage />} />
              <Route element={<HomeLayout />}>
                <Route index element={<HomePage />} />
                <Route path={`${paths.memorials}/:slug`} element={<MemorialPage />} />
                <Route path={`${paths.contribute}/:token`} element={<ContributePage />} />
                <Route path={paths.about} element={<AboutPage />} />
                <Route path={paths.consent} element={<ConsentPage />} />
                <Route path={paths.consentUnsubscribe} element={<UnsubscribePage />} />
                <Route path={paths.funeralSupport} element={<FuneralIntakePage />} />
                <Route path={paths.cemeteries} element={<CemeteriesPage />} />
                <Route path={paths.assistant} element={<AssistantPage />} />
                <Route path={paths.digitalServices} element={<DigitalServicesPage />} />
                <Route path={paths.marketplace} element={<MarketplacePage />} />
                <Route path={`${paths.marketplace}/:id`} element={<ProductPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>

              <Route element={<AuthLayout />}>
                <Route path={paths.login} element={<LoginPage />} />
                <Route path={paths.signup} element={<SignupPage />} />
              </Route>

              <Route element={<RequireAuth roles={['customer']} />}>
                <Route element={<HomeLayout />}>
                  <Route path={paths.checkout} element={<CheckoutPage />} />
                </Route>
                <Route element={<AccountLayout />}>
                  <Route path={paths.account} element={<DashboardPage />} />
                  <Route path={paths.accountPolicy} element={<PolicyPage />} />
                  <Route path={paths.accountRequests} element={<RequestsPage />} />
                  <Route path={paths.accountFuneralCases} element={<AccountFuneralCasesPage />} />
                  <Route path={paths.accountFamilyHistory} element={<FamilyHistoryPage />} />
                  <Route path={paths.accountMemorials} element={<MemorialsPage />} />
                  <Route path={`${paths.accountMemorials}/:id`} element={<MemorialEditorPage />} />
                  <Route path={paths.accountFuneralRecords} element={<FuneralRecordsPage />} />
                  <Route path={`${paths.accountFuneralRecords}/:id`} element={<FuneralRecordPage />} />
                  <Route path={paths.accountFuneralStreaming} element={<FuneralStreamingPage />} />
                  <Route path={`${paths.accountFuneralStreaming}/:id`} element={<FuneralStreamingDetailPage />} />
                  <Route path={paths.accountExhumationCoverage} element={<ExhumationCoveragePage />} />
                  <Route path={`${paths.accountExhumationCoverage}/:id`} element={<ExhumationCoverageDetailPage />} />
                  <Route path={paths.accountEstate} element={<EstatePage />} />
                  <Route path={paths.accountAftercare} element={<AftercarePage />} />
                  <Route path={paths.accountAlerts} element={<AlertsPage />} />
                  <Route path={paths.accountProcession} element={<ProcessionPage />} />
                  <Route path={paths.accountOrders} element={<OrdersPage />} />
                  <Route path={`${paths.accountOrders}/:id`} element={<OrderPage />} />
                  <Route path={paths.accountProfile} element={<ProfilePage />} />
                  <Route path={paths.accountPrivacy} element={<PrivacyCentrePage />} />
                </Route>
              </Route>

              <Route element={<RequireAuth roles={['customer', 'staff', 'admin']} />}>
                <Route element={<ChemaWalletLayout />}>
                  <Route path={paths.accountChemaWallet} element={<ChemaDashboardPage />} />
                  <Route path={`${paths.accountChemaWallet}/:id`} element={<ChemaCasePage />} />
                </Route>
              </Route>

              <Route element={<RequireAuth roles={['provider', 'staff', 'admin']} />}>
                <Route element={<PortalLayout />}>
                  <Route path={paths.provider} element={<PortalHomePage />} />
                  <Route element={<RequireAuth roles={['provider', 'admin']} />}>
                    <Route path={paths.portalRequests} element={<PortalRequestsPage />} />
                    <Route path={paths.portalOrders} element={<PortalOrdersPage />} />
                  </Route>
                  <Route element={<RequireAuth roles={['staff', 'admin']} />}>
                    <Route element={<RequireAuth permission={{ module: 'contacts', actions: ['view', 'limited'] }} />}>
                      <Route path={paths.portalCustomers} element={<PortalCustomersPage />} />
                    </Route>
                    <Route element={<RequireAuth permission={{ module: 'fleet', actions: ['view', 'limited'] }} />}>
                      <Route path={paths.portalProviders} element={<PortalProvidersPage />} />
                      <Route path={paths.portalFleet} element={<PortalFleetPage />} />
                      <Route path={paths.portalAssetsInventory} element={<PortalAssetsInventoryPage />} />
                    </Route>
                    <Route element={<RequireAuth permission={{ module: 'cases', actions: ['view', 'limited'] }} />}>
                      <Route path={paths.portalActivity} element={<PortalActivityPage />} />
                    </Route>
                    <Route element={<RequireAuth permission={myTasksPermission} />}>
                      <Route path={paths.portalTasks} element={<PortalMyTasksPage />} />
                    </Route>
                    <Route element={<RequireAuth permission={{ module: 'admin', actions: ['edit'] }} />}>
                      <Route path={paths.portalMessaging} element={<PortalMessagingPage />} />
                    </Route>
                    <Route element={<RequireAuth permission={{ module: 'cases', actions: ['view', 'limited', 'dashboard'] }} />}>
                      <Route path={paths.portalOperations} element={<PortalOperationsPage />} />
                    </Route>
                    <Route element={<RequireAuth permission={{ module: 'contacts', actions: ['edit'] }} />}>
                      <Route path={paths.portalPolicyImport} element={<PortalPolicyImportPage />} />
                    </Route>
                    <Route element={<RequireAuth permission={{ module: 'cases', actions: ['view'] }} />}>
                      <Route path={paths.portalFuneralCases} element={<PortalFuneralCasesPage />} />
                    </Route>
                    <Route element={<RequireAuth permission={{ module: 'consent', actions: ['view', 'dashboard'] }} />}>
                      <Route path={paths.portalConsent} element={<PortalConsentPage />} />
                    </Route>
                    <Route element={<RequireAuth permission={{ module: 'admin', actions: ['view'] }} />}>
                      <Route path={paths.portalUsers} element={<PortalUsersPage />} />
                      <Route path={paths.portalStaff} element={<PortalStaffPage />} />
                      <Route path={paths.portalAudit} element={<PortalAuditPage />} />
                    </Route>
                  </Route>
                </Route>
              </Route>
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  )
}

function PortalHomePage() {
  const { user } = useAuth()
  return user?.role === 'staff' ? <StaffHomePage /> : <PortalOverviewPage />
}
