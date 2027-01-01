import React, { useEffect, useRef, useState } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { AuthModal } from "@/components/AuthModal";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { ToastProvider } from "@/components/ToastProvider";
import { RefindProvider, useRefind } from "@/context/RefindContext";
import { CaseDetailPage } from "@/pages/CaseDetailPage";
import { DiscoverPage } from "@/pages/DiscoverPage";
import { MatchPage } from "@/pages/MatchPage";
import { MessagesPage } from "@/pages/MessagesPage";
import { MePage } from "@/pages/MePage";
import { ReportPage } from "@/pages/ReportPage";
import {
  OnboardingPage,
  hasCompletedOnboarding,
} from "@/pages/OnboardingPage";

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function AuthRouteRedirect({ mode }: { mode: "signin" | "signup" | "forgot" }) {
  const { user, openAuthModal } = useRefind();

  useEffect(() => {
    if (user.isGuest) {
      openAuthModal(mode);
    }
  }, [mode, openAuthModal, user.isGuest]);

  return <Navigate to={user.isGuest ? "/" : "/me"} replace />;
}

function AppShell() {
  const location = useLocation();
  const { pathname } = location;
  const navigate = useNavigate();
  const { openAuthModal, reportModalOpen, closeReportModal } = useRefind();
  const [onboardingDone, setOnboardingDone] = useState<boolean>(() =>
    hasCompletedOnboarding(),
  );
  const reportRouteOpenedRef = useRef(false);
  const reportReturnToRef = useRef("/");

  const isOnboardingRoute = pathname === "/onboarding";
  const showOnboarding = isOnboardingRoute || (!onboardingDone && pathname === "/");
  const isReportRoute = pathname === "/report";
  const isMobileChatRoom =
    pathname.startsWith("/messages/") && pathname.length > "/messages/".length;

  useEffect(() => {
    if (reportModalOpen && !reportRouteOpenedRef.current) {
      if (isReportRoute) {
        reportRouteOpenedRef.current = true;
        return;
      }

      reportReturnToRef.current = `${pathname}${location.search}${location.hash}`;
      reportRouteOpenedRef.current = true;
      navigate("/report", {
        state: { reportReturnTo: reportReturnToRef.current },
      });
      return;
    }

    if (reportModalOpen && reportRouteOpenedRef.current && !isReportRoute) {
      reportRouteOpenedRef.current = false;
      closeReportModal();
      return;
    }

    if (!reportModalOpen && reportRouteOpenedRef.current) {
      reportRouteOpenedRef.current = false;
      if (isReportRoute) {
        navigate(reportReturnToRef.current || "/", { replace: true });
      }
    }
  }, [
    closeReportModal,
    isReportRoute,
    location.hash,
    location.search,
    navigate,
    pathname,
    reportModalOpen,
  ]);

  const handleOnboardingComplete = (options?: { openSignIn?: boolean }) => {
    setOnboardingDone(true);
    if (pathname !== "/") {
      navigate("/", { replace: true });
    }
    if (options?.openSignIn) {
      window.setTimeout(() => openAuthModal("signin"), 60);
    }
  };

  if (showOnboarding) {
    return (
      <>
        <OnboardingPage onComplete={handleOnboardingComplete} />
        <AuthModal />
      </>
    );
  }

  return (
    <div
      className={`flex min-h-[100dvh] flex-col ${
        isReportRoute
          ? ""
          : `md:pt-16 md:pb-0 ${
              isMobileChatRoom
                ? "pt-0 pb-0"
                : "pt-14 pb-[calc(3.5rem+env(safe-area-inset-bottom))]"
            }`
      }`}
    >
      {!isReportRoute && <Navbar />}
      <main className="w-full flex-1">
        <Routes>
          <Route path="/" element={<DiscoverPage />} />
          <Route path="/report" element={<ReportPage />} />
          <Route
            path="/onboarding"
            element={<OnboardingPage onComplete={handleOnboardingComplete} />}
          />
          <Route path="/match" element={<MatchPage />} />
          <Route path="/messages" element={<MessagesPage />} />
          <Route path="/messages/:reportId" element={<MessagesPage />} />
          <Route path="/me" element={<MePage />} />
          <Route path="/my-cases" element={<Navigate to="/me" replace />} />
          <Route path="/login" element={<AuthRouteRedirect mode="signin" />} />
          <Route
            path="/register"
            element={<AuthRouteRedirect mode="signup" />}
          />
          <Route path="/signup" element={<AuthRouteRedirect mode="signup" />} />
          <Route
            path="/forgot-password"
            element={<AuthRouteRedirect mode="forgot" />}
          />
          <Route
            path="/reset-password"
            element={<AuthRouteRedirect mode="forgot" />}
          />
          <Route path="/cases/:id" element={<CaseDetailPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {!isReportRoute && <Footer />}
      <AuthModal />
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <RefindProvider>
        <ToastProvider>
          <ScrollToTop />
          <AppShell />
        </ToastProvider>
      </RefindProvider>
    </BrowserRouter>
  );
}

export default App;
