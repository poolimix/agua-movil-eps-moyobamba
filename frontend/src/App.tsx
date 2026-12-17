import { useState, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import type { RolUsuario } from './context/AuthContext';
import { DialogProvider } from './context/DialogContext';
import AguaTrackPreloader from './components/AguaTrackPreloader';

// Code-splitting por página para reducir el bundle inicial
const LoginPage = lazy(() => import('./pages/LoginPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const BeneficiariosPage = lazy(() => import('./pages/BeneficiariosPage'));
const ProgramacionesPage = lazy(() => import('./pages/ProgramacionesPage'));
const EntregasPage = lazy(() => import('./pages/EntregasPage'));
const CisternasPage = lazy(() => import('./pages/CisternasPage'));
const PersonalPage = lazy(() => import('./pages/PersonalPage'));
const MetasPage = lazy(() => import('./pages/MetasPage'));
const CalidadPage = lazy(() => import('./pages/CalidadPage'));
const ValesPage = lazy(() => import('./pages/ValesPage'));
const InformesOficialesPage = lazy(() => import('./pages/InformesOficialesPage'));
const PresupuestoPage = lazy(() => import('./pages/PresupuestoPage'));
const BalanceHidricoPage = lazy(() => import('./pages/BalanceHidricoPage'));
const ConfiguracionPage = lazy(() => import('./pages/ConfiguracionPage'));
const UsuariosPage = lazy(() => import('./pages/UsuariosPage'));
const PublicDashboardPage = lazy(() => import('./pages/PublicDashboardPage'));

function ProtectedRoute({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles?: RolUsuario[];
}) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (allowedRoles && allowedRoles.length > 0) {
    const rolActual = (user.rol || '').toUpperCase() as RolUsuario;
    if (rolActual !== 'SUPER_ADMIN' && !allowedRoles.includes(rolActual)) {
      return <Navigate to="/dashboard" replace />;
    }
  }
  return <>{children}</>;
}

const PageLoader = () => (
  <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0369a1', fontWeight: 700, fontSize: 14 }}>
    ⏳ Cargando módulo...
  </div>
);

function AppRoutes() {
  const { user } = useAuth();
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        {/* Rutas Públicas de Libre Acceso (Solo Visualización en Vivo - Sin Login) */}
        <Route path="/publico" element={<PublicDashboardPage />} />
        <Route path="/portal-publico" element={<PublicDashboardPage />} />
        <Route path="/monitoreo" element={<PublicDashboardPage />} />
        <Route path="/public/dashboard" element={<PublicDashboardPage />} />

        <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <LoginPage />} />
        <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
        <Route path="/metas" element={<ProtectedRoute><MetasPage /></ProtectedRoute>} />
        <Route path="/beneficiarios" element={<ProtectedRoute><BeneficiariosPage /></ProtectedRoute>} />
        <Route path="/vales" element={<ProtectedRoute><ValesPage /></ProtectedRoute>} />
        <Route path="/calidad" element={<ProtectedRoute><CalidadPage /></ProtectedRoute>} />
        <Route path="/programaciones" element={<ProtectedRoute><ProgramacionesPage /></ProtectedRoute>} />
        <Route path="/entregas" element={<ProtectedRoute><EntregasPage /></ProtectedRoute>} />
        <Route path="/informes" element={<ProtectedRoute allowedRoles={['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR']}><InformesOficialesPage /></ProtectedRoute>} />
        <Route path="/presupuesto" element={<ProtectedRoute allowedRoles={['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR']}><PresupuestoPage /></ProtectedRoute>} />
        <Route path="/balance" element={<ProtectedRoute allowedRoles={['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR']}><BalanceHidricoPage /></ProtectedRoute>} />
        <Route path="/cisternas" element={<ProtectedRoute><CisternasPage /></ProtectedRoute>} />
        <Route path="/personal" element={<ProtectedRoute allowedRoles={['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR']}><PersonalPage /></ProtectedRoute>} />
        <Route path="/configuracion" element={<ProtectedRoute allowedRoles={['SUPER_ADMIN', 'ADMIN']}><ConfiguracionPage /></ProtectedRoute>} />
        <Route path="/usuarios" element={<ProtectedRoute allowedRoles={['SUPER_ADMIN', 'ADMIN']}><UsuariosPage /></ProtectedRoute>} />
        <Route path="*" element={<Navigate to={user ? '/dashboard' : '/login'} replace />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  const [preloaderComplete, setPreloaderComplete] = useState(() => {
    try {
      return sessionStorage.getItem('aguatrack_preloader_seen') === '1';
    } catch {
      return false;
    }
  });

  const handlePreloaderDone = () => {
    try {
      sessionStorage.setItem('aguatrack_preloader_seen', '1');
    } catch {
      // ignore
    }
    setPreloaderComplete(true);
  };

  return (
    <DialogProvider>
      <AuthProvider>
        {!preloaderComplete && (
          <AguaTrackPreloader onComplete={handlePreloaderDone} />
        )}
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </DialogProvider>
  );
}
