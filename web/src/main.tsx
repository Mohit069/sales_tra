import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider, useRouteError, Link } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './styles.css';
import { AppLayout } from './components/Layout';
import { ConfirmHost, PageLoader, Button } from './components/ui';
import { Toaster } from './lib/toast';
import { ApiError } from './lib/api';
import { LoginPage } from './pages/Account';

const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.DashboardPage })));
const Catalogue = lazy(() => import('./pages/Catalogue').then((m) => ({ default: m.CataloguePage })));
const DocumentEditor = lazy(() => import('./pages/DocumentEditor').then((m) => ({ default: m.DocumentEditorPage })));
const DocumentView = lazy(() => import('./pages/DocumentView').then((m) => ({ default: m.DocumentViewPage })));
const DocumentsList = lazy(() => import('./pages/DocumentsList').then((m) => ({ default: m.DocumentsListPage })));
const Clients = lazy(() => import('./pages/Clients').then((m) => ({ default: m.ClientsPage })));
const ClientDetail = lazy(() => import('./pages/Clients').then((m) => ({ default: m.ClientDetailPage })));
const Reports = lazy(() => import('./pages/Reports').then((m) => ({ default: m.ReportsPage })));
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));
const ProductsAdmin = lazy(() => import('./pages/ProductsAdmin').then((m) => ({ default: m.ProductsAdminPage })));
const ProductEdit = lazy(() => import('./pages/ProductsAdmin').then((m) => ({ default: m.ProductEditPage })));
const Portal = lazy(() => import('./pages/Portal').then((m) => ({ default: m.PortalPage })));
const Enquiries = lazy(() => import('./pages/Enquiries').then((m) => ({ default: m.EnquiriesPage })));
const PublicDocument = lazy(() => import('./pages/PublicDocument').then((m) => ({ default: m.PublicDocumentPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (n, e) => !(e instanceof ApiError && [401, 403, 404].includes(e.status)) && n < 2,
      refetchOnWindowFocus: false,
    },
  },
});

function RouteError() {
  const error = useRouteError() as Error;
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="display text-[24px]">Something went wrong</h1>
      <p className="max-w-md text-[14px] text-muted">{error?.message || 'This page could not be displayed.'}</p>
      <div className="flex gap-2">
        <Button onClick={() => window.location.reload()}>Reload</Button>
        <Link to="/staff"><Button variant="primary">Go to dashboard</Button></Link>
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-center">
      <div className="eyebrow">404</div>
      <h1 className="display text-[26px]">Page not found</h1>
      <Link to="/" className="text-[14px] text-accent-dark hover:text-ink">Back to Artizia →</Link>
    </div>
  );
}

const S = (el: React.ReactNode) => <Suspense fallback={<PageLoader />}>{el}</Suspense>;

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/p/:token', element: S(<PublicDocument />), errorElement: <RouteError /> },
  /* public client page — no sign-in */
  { path: '/', element: S(<Portal />), errorElement: <RouteError /> },
  /* staff area — sign-in required */
  {
    element: <AppLayout />,
    errorElement: <RouteError />,
    children: [
      { path: 'staff', element: S(<Dashboard />) },
      { path: 'enquiries', element: S(<Enquiries />) },
      { path: 'catalogue', element: S(<Catalogue />) },
      { path: 'documents/new', element: S(<DocumentEditor />) },
      { path: 'documents/:id', element: S(<DocumentView />) },
      { path: 'documents/:id/edit', element: S(<DocumentEditor />) },
      { path: 'proformas', element: S(<DocumentsList type="proforma" />) },
      { path: 'invoices', element: S(<DocumentsList type="invoice" />) },
      { path: 'clients', element: S(<Clients />) },
      { path: 'clients/:id', element: S(<ClientDetail />) },
      { path: 'reports', element: S(<Reports />) },
      { path: 'settings', element: S(<Settings />) },
      { path: 'admin/products', element: S(<ProductsAdmin />) },
      { path: 'admin/products/new', element: S(<ProductEdit />) },
      { path: 'admin/products/:id', element: S(<ProductEdit />) },
    ],
  },
  { path: '*', element: <NotFound /> },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
      <ConfirmHost />
    </QueryClientProvider>
  </StrictMode>,
);
