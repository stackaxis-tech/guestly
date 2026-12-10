import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AdminShell, AdminLogin } from "./admin/AdminShell";
import { ActivityPage, AdminDashboard, AdminPaymentsPage, ClientsPage } from "./admin/AdminPages";
import { ClientDetailPage } from "./admin/ClientDetailPage";
import { AdminAuthProvider, useAdminAuth } from "./admin/lib";
import { NewClientPage } from "./admin/NewClientPage";
import { AppShell } from "./components/AppShell";
import { LogoMark } from "./components/brand/Logo";
import { Button } from "./components/ui";
import { ApiError } from "./lib/api";
import { isNative } from "./lib/platform";
import { applyTheme } from "./lib/theme";
import { useEffect } from "react";
import { AuthProvider, useAuth } from "./lib/auth";
import { PropertyProvider } from "./lib/property";
import { AuthPage } from "./pages/AuthPage";
import { RegisterPage } from "./pages/RegisterPage";
import { InvitePage } from "./pages/InvitePage";
import { ReservationsPage } from "./pages/ReservationsPage";
import { RoomsPage } from "./pages/RoomsPage";
import { SettingsPage, SettingsSectionPage } from "./pages/SettingsPage";
import { PreviewPage } from "./pages/preview/Preview";
import { CheckInPage } from "./pages/CheckInPage";
import { GuestDetailPage, GuestsPage } from "./pages/GuestsPage";
import { StayPage } from "./pages/StayPage";
import { InvoicePage, PublicInvoicePage } from "./pages/InvoicePage";
import { PublicReceiptPage } from "./pages/ReceiptPage";
import { ReportsPage } from "./pages/ReportsPage";
import { TodayPage } from "./pages/TodayPage";
import { PaymentResultPage } from "./pages/billing/PaymentResultPage";
import { TestCheckoutPage } from "./pages/billing/TestCheckoutPage";
import { StaffProfilePage } from "./pages/StaffProfilePage";
import { StaffPage } from "./pages/StaffPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

function Splash() {
  return (
    <div className="flex min-h-dvh items-center justify-center" role="status" aria-label="Loading Gustlog">
      <LogoMark size={44} className="animate-pulse" />
    </div>
  );
}

/* ---------- Hotel staff app ---------- */

function RequireRole({ roles, children }: { roles: string[]; children: React.ReactElement }) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }
  return children;
}

/** Shown when the app starts without a connection, instead of a sign-in screen that couldn't work. */
function Offline({ onRetry }: { onRetry: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <LogoMark size={44} />
      <h1 className="mt-5 font-display text-xl font-bold">Can’t reach Gustlog</h1>
      <p className="mt-2 max-w-xs text-sm text-muted">Check your internet connection. You’re still signed in.</p>
      <Button className="mt-6" onClick={onRetry}>
        Try again
      </Button>
    </main>
  );
}

function HotelApp() {
  const { status, retry } = useAuth();
  if (status === "loading") return <Splash />;
  if (status === "offline") return <Offline onRetry={retry} />;

  if (status === "signedOut") {
    return (
      <Routes>
        <Route path="/login" element={<AuthPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/invite/:token" element={<InvitePage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <PropertyProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<TodayPage />} />
          <Route path="rooms" element={<RoomsPage />} />
          <Route path="check-in" element={<RequireRole roles={["owner", "manager", "front_desk"]}><CheckInPage /></RequireRole>} />
          <Route path="reservations" element={<RequireRole roles={["owner", "manager", "front_desk"]}><ReservationsPage /></RequireRole>} />
          <Route path="stays/:stayId" element={<RequireRole roles={["owner", "manager", "front_desk"]}><StayPage /></RequireRole>} />
          <Route path="stays/:stayId/invoice" element={<RequireRole roles={["owner", "manager", "front_desk"]}><InvoicePage /></RequireRole>} />
          <Route path="guests" element={<RequireRole roles={["owner", "manager", "front_desk"]}><GuestsPage /></RequireRole>} />
          <Route path="guests/:guestId" element={<RequireRole roles={["owner", "manager", "front_desk"]}><GuestDetailPage /></RequireRole>} />
          <Route path="reports" element={<RequireRole roles={["owner", "manager"]}><ReportsPage /></RequireRole>} />
          <Route path="staff" element={<RequireRole roles={["owner", "manager"]}><StaffPage /></RequireRole>} />
          <Route path="profile" element={<StaffProfilePage />} />
          <Route path="preview/:concept?" element={<PreviewPage />} />
          <Route path="settings" element={<RequireRole roles={["owner", "manager"]}><SettingsPage /></RequireRole>} />
          <Route path="settings/:section" element={<RequireRole roles={["owner", "manager"]}><SettingsSectionPage /></RequireRole>} />
          {/* The old billing page now lives in Settings; keep the path for links already out there. */}
          <Route path="billing" element={<Navigate to="/settings/plan" replace />} />
          {/* The apps don't take plan payments (Google Play and App Store rules), so checkout is web only. */}
          {!isNative && (
            <>
              <Route path="billing/pay/:orderId" element={<RequireRole roles={["owner", "manager"]}><TestCheckoutPage /></RequireRole>} />
              <Route path="billing/result" element={<RequireRole roles={["owner", "manager"]}><PaymentResultPage /></RequireRole>} />
            </>
          )}
        </Route>
        {/* A signed-in user opening an invite (e.g. someone else's) is sent home. */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </PropertyProvider>
  );
}

/* ---------- Gustlog admin console ---------- */

function AdminApp() {
  const { status } = useAdminAuth();
  if (status === "loading") return <Splash />;
  if (status === "signedOut") return <AdminLogin />;
  return (
    <Routes>
      <Route path="/admin" element={<AdminShell />}>
        <Route index element={<AdminDashboard />} />
        <Route path="clients" element={<ClientsPage />} />
        <Route path="clients/new" element={<NewClientPage />} />
        <Route path="clients/:clientId" element={<ClientDetailPage />} />
        <Route path="payments" element={<AdminPaymentsPage />} />
        <Route path="activity" element={<ActivityPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  );
}

function Root() {
  const { pathname } = useLocation();
  const isDoc = pathname.startsWith("/i/") || pathname.startsWith("/p/");
  // Guest documents always show light; re-apply the theme when moving in or out of one.
  useEffect(() => applyTheme(), [isDoc]);
  // A guest's invoice link (/i/) and a client's payment receipt link (/p/) work without signing in.
  if (isDoc) {
    return (
      <Routes>
        <Route path="/i/:token" element={<PublicInvoicePage />} />
        <Route path="/p/:token" element={<PublicReceiptPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }
  // The super admin console is web-only.
  if (!isNative && (pathname === "/admin" || pathname.startsWith("/admin/"))) {
    return (
      <AdminAuthProvider>
        <AdminApp />
      </AdminAuthProvider>
    );
  }
  return (
    <AuthProvider>
      <HotelApp />
    </AuthProvider>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Root />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
