import React, { useEffect, useState } from "react";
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
import { ReportModal } from "@/components/ReportModal";
import { ToastProvider } from "@/components/ToastProvider";
import { RefindProvider, useRefind } from "@/context/RefindContext";
import { CaseDetailPage } from "@/pages/CaseDetailPage";
import { DiscoverPage } from "@/pages/DiscoverPage";
import { MatchPage } from "@/pages/MatchPage";
import { MessagesPage } from "@/pages/MessagesPage";
import { MePage } from "@/pages/MePage";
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
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { openAuthModal } = useRefind();
  const [onboardingDone, setOnboardingDone] = useState<boolean>(() =>
    hasCompletedOnboarding(),
  );

  const isOnboardingRoute = pathname === "/onboarding";
  const showOnboarding = isOnboardingRoute || (!onboardingDone && pathname === "/");
  const isMobileChatRoom =
    pathname.startsWith("/messages/") && pathname.length > "/messages/".length;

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
      className={`flex min-h-[100dvh] flex-col md:pt-16 md:pb-0 ${
        isMobileChatRoom
          ? "pt-0 pb-0"
          : "pt-14 pb-[calc(3.5rem+env(safe-area-inset-bottom))]"
      }`}
    >
      <Navbar />
      <main className="w-full flex-1">
        <Routes>
          <Route path="/" element={<DiscoverPage />} />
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
      <Footer />
      <AuthModal />
      <ReportModal />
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
