import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { AuthModal } from "@/components/AuthModal";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { ReportModal } from "@/components/ReportModal";
import { ToastProvider } from "@/components/ToastProvider";
import { RefindProvider } from "@/context/RefindContext";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "ReFind — Community Lost & Found",
  description:
    "Recover lost belongings and reunite found items using AI photo matching, area search, and private ownership verification.",
  openGraph: {
    title: "ReFind — Community Lost & Found",
    description:
      "Recover lost belongings and reunite found items using AI photo matching, area search, and private ownership verification.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${jetbrainsMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full bg-white text-[#18181B] dark:bg-[#0E1111] dark:text-zinc-100">
        <RefindProvider>
          <ToastProvider>
            <div className="flex min-h-screen flex-col pb-14 md:pb-0">
              <Navbar />
              <main className="w-full flex-1">{children}</main>
              <Footer />
            </div>
            <AuthModal />
            <ReportModal />
          </ToastProvider>
        </RefindProvider>
      </body>
    </html>
  );
}
