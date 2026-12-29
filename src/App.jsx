import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import TitleBar from './components/TitleBar.jsx';
import Sidebar from './components/Sidebar.jsx';
import LoginPage from './pages/LoginPage.jsx';
import Dashboard from './pages/Dashboard.jsx';
import TaxiPage from './pages/TaxiPage.jsx';
import TripsPage from './pages/TripsPage.jsx';
import TripLogPage from './pages/TripLogPage.jsx';
import AdminTripLog from './pages/AdminTripLog.jsx';
import AdminUsers from './pages/AdminUsers.jsx';
import AdminTariffs from './pages/AdminTariffs.jsx';
import AdminPayments from './pages/AdminPayments.jsx';
import AdminWeeklyClosing from './pages/AdminWeeklyClosing.jsx';
import AdminPaintjob from './pages/AdminPaintjob.jsx';
import PaintjobPage from './pages/PaintjobPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import OverlayPage from './pages/OverlayPage.jsx';
import UpdatesPage from './pages/UpdatesPage.jsx';
import TowCalculatorPage from './pages/TowCalculatorPage.jsx';
import AdminTowPrices from './pages/AdminTowPrices.jsx';
import LiveMapPage from './pages/LiveMapPage.jsx';
import AdminExams from './pages/AdminExams.jsx';
import AdminInvoiceBooks from './pages/AdminInvoiceBooks.jsx';
import AdminCash from './pages/AdminCash.jsx';
import FleetPage from './pages/FleetPage.jsx';
import RidePrompt from './components/RidePrompt.jsx';
import { TaxiMeterProvider } from './context/TaxiMeterContext.jsx';
import { LiveMapProvider } from './context/LiveMapContext.jsx';
import { Dialog, Spinner } from './components/ui.jsx';
import { RefreshCw } from 'lucide-react';

function RankChangeBanner() {
  const { rankChanged, logout } = useAuth();
  if (!rankChanged) return null;

  return (
    <Dialog
      title="Rang változás!"
      actions={
        <button onClick={() => { logout(); window.location.reload(); }} className="btn btn-primary">
          <RefreshCw size={15} /> Újraindítás
        </button>
      }
    >
      <p className="mt-3 text-muted">A Discord rangod megváltozott:</p>
      <p className="mt-1 text-lg font-semibold">{rankChanged.newRank}</p>
      <p className="mt-4 text-sm text-muted">
        Az alkalmazás újraindítása szükséges a változások érvénybe lépéséhez.
      </p>
    </Dialog>
  );
}

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="flex items-center justify-center h-screen text-muted">Betöltés...</div>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function RequireAdmin({ children }) {
  const { user, loading, isAdmin } = useAuth();
  if (loading) return null;
  if (!user || !isAdmin()) return <Navigate to="/" replace />;
  return children;
}

function RequirePermission({ permission, children }) {
  const { user, loading, hasPermission } = useAuth();
  if (loading) return null;
  if (!user || !hasPermission(permission)) return <Navigate to="/" replace />;
  return children;
}

// Csak az adott részleg (TAXI / VONTATÁS) tagjai érhetik el
function RequireDivision({ division, children }) {
  const { user, loading, hasDivision } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (!hasDivision(division)) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  const { user, loading } = useAuth();

  // Overlay route: no layout
  if (window.location.hash === '#overlay' || window.location.hash.startsWith('#/overlay')) {
    return <Routes><Route path="/overlay" element={<OverlayPage />} /></Routes>;
  }

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center gap-3 bg-ground text-sm text-muted">
        <Spinner size={18} />
        <p>SCKK Manager betöltése...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="app-shell flex h-screen flex-col overflow-hidden bg-ground">
        <TitleBar />
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </div>
    );
  }

  return (
    <TaxiMeterProvider key={user.id}>
      <LiveMapProvider>
      <div className="app-shell flex h-screen flex-col overflow-hidden bg-ground">
        <RankChangeBanner />
        <RidePrompt />
        <TitleBar />
        <div className="flex min-h-0 flex-1">
          <Sidebar />
          <main className="min-w-0 flex-1 overflow-y-auto px-[clamp(16px,2.6vw,40px)] py-[clamp(16px,3.5vh,32px)]">
            <Routes>
              <Route path="/" element={<RequireAuth><Dashboard /></RequireAuth>} />
              <Route path="/map" element={<RequireAuth><LiveMapPage /></RequireAuth>} />
              <Route path="/taxi" element={<RequireDivision division="TAXI"><TaxiPage /></RequireDivision>} />
              <Route path="/tow" element={<RequireDivision division="VONTATÁS"><TowCalculatorPage /></RequireDivision>} />
              <Route path="/trips" element={<RequireAuth><TripsPage /></RequireAuth>} />
              <Route path="/triplog" element={<RequireAuth><TripLogPage /></RequireAuth>} />
              <Route path="/paintjob" element={<RequireAuth><PaintjobPage /></RequireAuth>} />
              <Route path="/profile" element={<RequireAuth><ProfilePage /></RequireAuth>} />
              <Route path="/updates" element={<RequireAuth><UpdatesPage /></RequireAuth>} />
              <Route path="/admin/users" element={<RequireAdmin><AdminUsers /></RequireAdmin>} />
              <Route path="/admin/tariffs" element={<RequireAdmin><AdminTariffs /></RequireAdmin>} />
              <Route path="/admin/tow-prices" element={<RequireAdmin><AdminTowPrices /></RequireAdmin>} />
              <Route path="/admin/payments" element={<RequireAdmin><AdminPayments /></RequireAdmin>} />
              <Route path="/admin/weekly-closing" element={<RequireAdmin><AdminWeeklyClosing /></RequireAdmin>} />
              <Route path="/admin/paintjob" element={<RequireAdmin><AdminPaintjob /></RequireAdmin>} />
              <Route path="/admin/triplog" element={<RequireAdmin><AdminTripLog /></RequireAdmin>} />
              <Route path="/overlay" element={<OverlayPage />} />
              <Route path="/admin/exams" element={<RequirePermission permission="can_manage_exams"><AdminExams /></RequirePermission>} />
              <Route path="/admin/invoice-books" element={<RequirePermission permission="can_manage_invoices"><AdminInvoiceBooks /></RequirePermission>} />
              <Route path="/admin/cash" element={<RequirePermission permission="can_manage_cash"><AdminCash /></RequirePermission>} />
              <Route path="/admin/fleet" element={<RequirePermission permission="can_edit_vehicles"><FleetPage /></RequirePermission>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      </div>
      </LiveMapProvider>
    </TaxiMeterProvider>
  );
}
