import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AuthModal } from "@/components/AuthModal";
import { Navbar } from "@/components/Navbar";
import { ReportModal } from "@/components/ReportModal";
import { RefindProvider } from "@/context/RefindContext";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ReFind — Community Lost & Found",
  description:
    "Recover lost belongings and reunite found items using AI photo matching, area search, and private ownership verification.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <RefindProvider>
          <div className="flex min-h-screen flex-col pb-20 lg:pb-0">
            <Navbar />
            <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
              {children}
            </main>
          </div>
          <AuthModal />
          <ReportModal />
        </RefindProvider>
      </body>
    </html>
  );
}
