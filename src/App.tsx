import React, { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthModal } from "@/components/AuthModal";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { ReportModal } from "@/components/ReportModal";
import { ToastProvider } from "@/components/ToastProvider";
import { RefindProvider } from "@/context/RefindContext";
import { CaseDetailPage } from "@/pages/CaseDetailPage";
import { DiscoverPage } from "@/pages/DiscoverPage";
import { MatchPage } from "@/pages/MatchPage";
import { MessagesPage } from "@/pages/MessagesPage";
import { MePage } from "@/pages/MePage";

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export function App() {
  return (
    <BrowserRouter>
      <RefindProvider>
        <ToastProvider>
          <ScrollToTop />
          <div className="flex min-h-screen flex-col pt-14 pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pt-16 md:pb-0">
            <Navbar />
            <main className="w-full flex-1">
              <Routes>
                <Route path="/" element={<DiscoverPage />} />
                <Route path="/match" element={<MatchPage />} />
                <Route path="/messages" element={<MessagesPage />} />
                <Route path="/messages/:reportId" element={<MessagesPage />} />
                <Route path="/me" element={<MePage />} />
                <Route path="/my-cases" element={<Navigate to="/me" replace />} />
                <Route path="/cases/:id" element={<CaseDetailPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </main>
            <Footer />
            <AuthModal />
            <ReportModal />
          </div>
        </ToastProvider>
      </RefindProvider>
    </BrowserRouter>
  );
}

export default App;
