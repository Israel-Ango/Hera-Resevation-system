import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth, homePath } from '@/auth/AuthContext';
import { RequireAuth } from '@/auth/guards';
import { AppLayout } from '@/components/layout/AppLayout';
import { Spinner } from '@/components/ui';
import LoginPage from '@/pages/Login';
import ChangePasswordPage from '@/pages/ChangePassword';
import AdminDashboard from '@/pages/AdminDashboard';
import ReceptionDashboard from '@/pages/ReceptionDashboard';
import ReservationsPage from '@/pages/Reservations';
import NewReservationPage from '@/pages/NewReservation';
import EditReservationPage from '@/pages/EditReservation';
import ReservationDetailPage from '@/pages/ReservationDetail';
import AvailabilityPage from '@/pages/Availability';
import GuestsPage from '@/pages/Guests';
import GuestDetailPage from '@/pages/GuestDetail';
import RoomsPage from '@/pages/Rooms';
import StaffPage from '@/pages/Staff';
import ReportsPage from '@/pages/Reports';
import ActivityLogsPage from '@/pages/ActivityLogs';
import SettingsPage from '@/pages/Settings';
import NotFoundPage from '@/pages/NotFound';

// Pages available to both roles, mounted under /admin and /reception.
const shared = (
  <>
    <Route path="reservations" element={<ReservationsPage />} />
    <Route path="reservations/new" element={<NewReservationPage />} />
    <Route path="reservations/:id" element={<ReservationDetailPage />} />
    <Route path="reservations/:id/edit" element={<EditReservationPage />} />
    <Route path="availability" element={<AvailabilityPage />} />
    <Route path="guests" element={<GuestsPage />} />
    <Route path="guests/:id" element={<GuestDetailPage />} />
    <Route path="*" element={<NotFoundPage />} />
  </>
);

function Home() {
  const { user, loading } = useAuth();
  if (loading) return <Spinner className="min-h-screen" />;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.mustChangePassword ? '/change-password' : homePath(user)} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/change-password" element={<RequireAuth><ChangePasswordPage /></RequireAuth>} />
      <Route path="/admin" element={<RequireAuth role="Administrator"><AppLayout /></RequireAuth>}>
        <Route index element={<AdminDashboard />} />
        <Route path="rooms" element={<RoomsPage />} />
        <Route path="staff" element={<StaffPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="logs" element={<ActivityLogsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        {shared}
      </Route>
      <Route path="/reception" element={<RequireAuth role="Receptionist"><AppLayout /></RequireAuth>}>
        <Route index element={<ReceptionDashboard />} />
        {shared}
      </Route>
      <Route path="*" element={<Home />} />
    </Routes>
  );
}
