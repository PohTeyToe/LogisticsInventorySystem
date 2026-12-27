import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, HashRouter, Routes, Route, useLocation } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import ErrorBoundary from './components/shared/ErrorBoundary';
import { PageNotLoaded } from './lib/pageNotLoaded';
import AccountsOnly from './components/shared/AccountsOnly';
import DemoGate from './components/shared/DemoGate';
import ProtectedRoute from './components/shared/ProtectedRoute';
import Layout from './components/layout/Layout';
import UserSession from './contexts/UserSession';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';
import Register from './pages/Register';
import { onePressOneStep } from './lib/onePress';
import { SAMPLE_BUILD } from './lib/demo';
import NotFound from './pages/NotFound';
import styles from './App.module.css';

/** A page whose file did not arrive can only be had by loading the app again, and the boundary has to know that. */
const page = <T,>(load: () => Promise<T>) => () => load().catch((error: unknown) => { throw new PageNotLoaded('The page could not be loaded', { cause: error }); });

const Inventory = lazy(page(() => import('./pages/Inventory')));
const Categories = lazy(page(() => import('./pages/Categories')));
const Warehouses = lazy(page(() => import('./pages/Warehouses')));
const Suppliers = lazy(page(() => import('./pages/Suppliers')));
const PurchaseOrders = lazy(page(() => import('./pages/PurchaseOrders')));
const StockMovements = lazy(page(() => import('./pages/StockMovements')));
const CsvImport = lazy(page(() => import('./pages/CsvImport')));
const Reports = lazy(page(() => import('./pages/Reports')));
const Analytics = lazy(page(() => import('./pages/Analytics')));
const Settings = lazy(page(() => import('./pages/Settings')));
const AuditLog = lazy(page(() => import('./pages/AuditLog')));

// The sample build runs from any plain web server, which knows no page but the first.
const Router = SAMPLE_BUILD ? HashRouter : BrowserRouter;

function PageLoader() {
  return <p className={styles.loading} role="status">Loading the page...</p>;
}

/** React keeps one boundary for all of these pages, so it has to be told which one is open. */
function Page({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  return <ErrorBoundary page={pathname}><Suspense fallback={<PageLoader />}>{children}</Suspense></ErrorBoundary>;
}

function Protected({ children }: { children: React.ReactNode }) {
  return <ProtectedRoute>{children}</ProtectedRoute>;
}

export default function App() {
  useEffect(onePressOneStep, []);
  return (
    <Router>
      <AuthProvider>
        <DemoGate><UserSession>
          <Routes>
            {/* Public routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />

            {/* Protected routes */}
            <Route element={<Protected><Layout /></Protected>}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/inventory" element={<Page><Inventory /></Page>} />
              <Route path="/categories" element={<Page><Categories /></Page>} />
              <Route path="/warehouses" element={<Page><Warehouses /></Page>} />
              <Route path="/suppliers" element={<Page><Suppliers /></Page>} />
              <Route path="/purchase-orders" element={<Page><PurchaseOrders /></Page>} />
              <Route path="/stock-movements" element={<Page><StockMovements /></Page>} />
              <Route path="/import" element={<Page><CsvImport /></Page>} />
              <Route path="/reports" element={<Page><Reports /></Page>} />
              <Route path="/analytics" element={<Page><Analytics /></Page>} />
              <Route path="/settings" element={<Page><Settings /></Page>} />
              <Route path="/audit-log" element={
                <AccountsOnly title="Audit Log" reason="The audit history shows who changed what, so only accounts can read it.">
                  <Page><AuditLog /></Page>
                </AccountsOnly>
              } />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </UserSession></DemoGate>
      </AuthProvider>
    </Router>
  );
}
