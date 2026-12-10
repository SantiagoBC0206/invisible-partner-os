import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { AlertTriangle, Database } from 'lucide-react';
import { queryClient } from '@/lib/queryClient';
import { queryCachePersister } from '@/lib/offline';
import { isSupabaseConfigured } from '@/lib/supabase';
import { ToastProvider, Spinner } from '@/components/ui';
import { AuthProvider, useAuth } from '@/features/auth/AuthProvider';
import { WorkspaceProvider } from '@/features/auth/WorkspaceProvider';
import { ThemeProvider } from '@/lib/theme';
import { LoginPage } from '@/features/auth/LoginPage';
import { ForgotPasswordPage, ResetPasswordPage } from '@/features/auth/ResetPasswordPage';
import { MfaGate } from '@/features/auth/MfaGate';
import { AppShell } from '@/components/layout';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { SalesPage } from '@/features/sales/SalesPage';
import { FinancePage } from '@/features/finance/FinancePage';
import { InvestmentsPage } from '@/features/investments/InvestmentsPage';
import { PaymentsPage } from '@/features/payments/PaymentsPage';
import { CreatorsPage } from '@/features/creators/CreatorsPage';
import { CreatorDetailPage } from '@/features/creators/CreatorDetailPage';
import { PartnershipsPage } from '@/features/partnerships/PartnershipsPage';
import { PartnershipDetailPage } from '@/features/partnerships/PartnershipDetailPage';
import { ProductsPage } from '@/features/products/ProductsPage';
import { CurrencyPage } from '@/features/currency/CurrencyPage';
import { DocumentsPage } from '@/features/documents/DocumentsPage';
import { DocumentPrintPage } from '@/features/documents/DocumentPrintPage';
import { SettingsPage } from '@/features/settings/SettingsPage';

function Protected() {
  const { session, loading, mfaRequired, mfaEvaluated } = useAuth();
  const location = useLocation();

  if (loading || (session && !mfaEvaluated)) {
    return <div className="flex min-h-dvh items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  }
  if (!session) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }
  if (mfaRequired) {
    return <MfaGate />;
  }
  return (
    <WorkspaceProvider>
      <AppShell />
    </WorkspaceProvider>
  );
}

function SetupNotice() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink-50 p-6">
      <div className="card max-w-lg p-6">
        <div className="flex items-center gap-2 text-ink-900">
          <Database className="h-5 w-5" />
          <h1 className="text-lg font-semibold">Falta conectar Supabase</h1>
        </div>
        <p className="mt-3 text-sm text-ink-600">
          Crea un archivo <code className="kbd">.env</code> a partir de <code className="kbd">.env.example</code> con
          <code className="kbd">VITE_SUPABASE_URL</code> y <code className="kbd">VITE_SUPABASE_ANON_KEY</code>, luego reinicia el servidor.
        </p>
        <div className="mt-4 flex gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          Las claves se leen del proyecto de Supabase; nunca uses la service role key en el frontend.
        </div>
      </div>
    </div>
  );
}

const basename = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';

export function App() {
  if (!isSupabaseConfigured) return <SetupNotice />;

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister: queryCachePersister,
        maxAge: 24 * 60 * 60 * 1000,
        buster: 'ipo-2.0'
      }}
    >
      <ToastProvider>
        <ThemeProvider>
          <AuthProvider>
            <BrowserRouter basename={basename}>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/recuperar" element={<ForgotPasswordPage />} />
                <Route path="/restablecer" element={<ResetPasswordPage />} />
                <Route element={<Protected />}>
                  <Route index element={<DashboardPage />} />
                  <Route path="/ventas" element={<SalesPage />} />
                  <Route path="/finanzas" element={<FinancePage />} />
                  <Route path="/inversiones" element={<InvestmentsPage />} />
                  <Route path="/pagos" element={<PaymentsPage />} />
                  <Route path="/liquidaciones" element={<Navigate to="/pagos" replace />} />
                  <Route path="/liquidaciones/:id" element={<Navigate to="/pagos" replace />} />
                  <Route path="/creadores" element={<CreatorsPage />} />
                  <Route path="/creadores/:id" element={<CreatorDetailPage />} />
                  <Route path="/asociaciones" element={<PartnershipsPage />} />
                  <Route path="/asociaciones/:id" element={<PartnershipDetailPage />} />
                  <Route path="/productos" element={<ProductsPage />} />
                  <Route path="/divisas" element={<CurrencyPage />} />
                  <Route path="/documentos" element={<DocumentsPage />} />
                  <Route path="/documentos/:id/imprimir" element={<DocumentPrintPage />} />
                  <Route path="/configuracion" element={<SettingsPage />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </BrowserRouter>
          </AuthProvider>
        </ThemeProvider>
      </ToastProvider>
    </PersistQueryClientProvider>
  );
}
