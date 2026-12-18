import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check, Search } from "lucide-react";
import onboardingHandoverWallet from "@/assets/images/onboarding_handover_wallet_1797620243393.jpg";
import onboardingHeadphonesScan from "@/assets/images/onboarding_headphones_clean_1797620406364.jpg";
import onboardingHoldingKeys from "@/assets/images/onboarding_holding_keys_1797620245672.jpg";
import { useRefind } from "@/context/RefindContext";

export const ONBOARDING_COMPLETED_KEY = "refind_onboarding_completed_v1";

export function hasCompletedOnboarding(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(ONBOARDING_COMPLETED_KEY) === "1";
  } catch {
    return true;
  }
}

export function markOnboardingCompleted(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ONBOARDING_COMPLETED_KEY, "1");
  } catch {
    // ignore storage errors
  }
}

interface OnboardingSlide {
  id: "discover" | "photo" | "reunite";
  image: string;
  imageAlt: string;
  objectPosition: string;
  headlineLine1: string;
  headlineLine2Prefix: string;
  headlineUnderline: string;
  headlineLine2Suffix: string;
  description: string;
  ctaLabel: string;
}

const SLIDES: OnboardingSlide[] = [
  {
    id: "discover",
    image: onboardingHandoverWallet,
    imageAlt: "A finder returning a brown leather wallet to its smiling owner outdoors",
    objectPosition: "object-[50%_28%]",
    headlineLine1: "Find what",
    headlineLine2Prefix: "ma",
    headlineUnderline: "tters",
    headlineLine2Suffix: ".",
    description: "Search nearby lost and found reports.",
    ctaLabel: "Next",
  },
  {
    id: "photo",
    image: onboardingHeadphonesScan,
    imageAlt: "Matte black over-ear headphones on a wooden cafe table ready for visual matching",
    objectPosition: "object-[50%_54%]",
    headlineLine1: "Find it with",
    headlineLine2Prefix: "a ",
    headlineUnderline: "photo",
    headlineLine2Suffix: ".",
    description: "Upload an item photo and look for visual matches nearby.",
    ctaLabel: "Next",
  },
  {
    id: "reunite",
    image: onboardingHoldingKeys,
    imageAlt: "A smiling community member holding up found car and house keys",
    objectPosition: "object-[50%_20%]",
    headlineLine1: "Help someone",
    headlineLine2Prefix: "get it ",
    headlineUnderline: "back",
    headlineLine2Suffix: ".",
    description: "Report a found item and connect with its owner.",
    ctaLabel: "Get started",
  },
];

function BrandMark() {
  return (
    <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-400">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-5 w-5"
          aria-hidden="true"
        >
          <path d="M12 21s-6.2-5.4-6.2-10.2a6.2 6.2 0 1 1 12.4 0C18.2 15.6 12 21 12 21Z" />
          <circle cx="12" cy="10.5" r="2.3" />
        </svg>
      </span>
      <span className="text-[21px] font-bold tracking-tight text-[#18181B] dark:text-white">
        ReFind
      </span>
    </div>
  );
}

function TealBrushUnderline() {
  return (
    <svg
      viewBox="0 0 120 14"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="pointer-events-none absolute -bottom-1.5 left-0 h-2.5 w-full text-[#0F766E] dark:text-teal-400"
    >
      <path
        d="M3 10.5C28 4.2 78 2.2 117 6.8"
        stroke="currentColor"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SlidePhotoVisual({ slide }: { slide: OnboardingSlide }) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#E6F4F1] dark:bg-[#13201F]">
      {!imgFailed ? (
        <img
          src={slide.image}
          alt={slide.imageAlt}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`h-full w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${slide.objectPosition}`}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#E6F4F1] via-[#F4FAF8] to-[#D6ECE7] p-8 text-center dark:from-[#0B2E2B] dark:via-[#122020] dark:to-[#0E1111]">
          <span className="text-sm font-medium text-[#0F766E] dark:text-teal-300">
            {slide.headlineLine1} {slide.headlineLine2Prefix}
            {slide.headlineUnderline}
            {slide.headlineLine2Suffix}
          </span>
        </div>
      )}

      {/* Slide-specific sharp vector overlays */}
      {slide.id === "discover" && (
        <svg
          viewBox="0 0 64 36"
          fill="none"
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[53%] h-8 w-14 -translate-x-1/2 -translate-y-full text-[#0F766E] drop-shadow-[0_1px_6px_rgba(255,255,255,0.9)] md:top-[58%]"
        >
          <path
            d="M14 28L8 16"
            stroke="currentColor"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <path
            d="M32 23V6"
            stroke="currentColor"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <path
            d="M50 28L56 16"
            stroke="currentColor"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
        </svg>
      )}

      {slide.id === "photo" && (
        <div className="pointer-events-none absolute inset-x-[10%] bottom-[22%] top-[33%] md:inset-x-[10%] md:bottom-[23%] md:top-[32%]">
          <span className="absolute left-0 top-0 h-8 w-8 rounded-tl-xl border-l-[3px] border-t-[3px] border-white/95 drop-shadow-[0_1px_4px_rgba(0,0,0,0.3)]" />
          <span className="absolute right-0 top-0 h-8 w-8 rounded-tr-xl border-r-[3px] border-t-[3px] border-white/95 drop-shadow-[0_1px_4px_rgba(0,0,0,0.3)]" />
          <span className="absolute bottom-0 left-0 h-8 w-8 rounded-bl-xl border-b-[3px] border-l-[3px] border-white/95 drop-shadow-[0_1px_4px_rgba(0,0,0,0.3)]" />
          <span className="absolute bottom-0 right-0 h-8 w-8 rounded-br-xl border-b-[3px] border-r-[3px] border-white/95 drop-shadow-[0_1px_4px_rgba(0,0,0,0.3)]" />

          <div className="absolute -bottom-3 -right-1 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#E6F4F1]/95 px-3.5 py-1.5 text-sm font-semibold text-[#0F766E] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.32)] backdrop-blur-sm">
            <Search className="h-3.5 w-3.5 stroke-[2.5]" />
            <span>AI Match</span>
          </div>
        </div>
      )}

      {slide.id === "reunite" && (
        <div className="pointer-events-none absolute left-[24%] top-[33%] md:left-[23%] md:top-[30%]">
          <svg
            viewBox="0 0 40 32"
            fill="none"
            aria-hidden="true"
            className="absolute -left-5 -top-6 h-7 w-9 text-[#0F766E] drop-shadow-[0_1px_6px_rgba(255,255,255,0.9)]"
          >
            <path
              d="M8 25L3 15"
              stroke="currentColor"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <path
              d="M21 19L19 5"
              stroke="currentColor"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <path
              d="M33 22L38 14"
              stroke="currentColor"
              strokeWidth="4"
              strokeLinecap="round"
            />
          </svg>
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-[#0F766E] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.28)]">
            <Check className="h-6 w-6 stroke-[3]" />
          </span>
        </div>
      )}

      {/* Soft top & bottom fade blends for seamless integration */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-white via-white/70 to-transparent md:hidden dark:from-[#0E1111] dark:via-[#0E1111]/70"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-white via-white/80 to-transparent md:hidden dark:from-[#0E1111] dark:via-[#0E1111]/80"
      />
    </div>
  );
}

interface OnboardingPageProps {
  onComplete?: (options?: { openSignIn?: boolean }) => void;
}

export function OnboardingPage({ onComplete }: OnboardingPageProps) {
  const navigate = useNavigate();
  const { openAuthModal } = useRefind();
  const [step, setStep] = useState(0);
  const touchStartXRef = useRef<number | null>(null);

  const slide = SLIDES[step];
  const isLastStep = step === SLIDES.length - 1;

  const finish = (openSignIn = false) => {
    markOnboardingCompleted();
    if (onComplete) {
      onComplete({ openSignIn });
    } else {
      navigate("/", { replace: true });
      if (openSignIn) {
        window.setTimeout(() => openAuthModal("signin"), 60);
      }
    }
  };

  const handleNext = () => {
    if (isLastStep) {
      finish(false);
    } else {
      setStep((s) => Math.min(SLIDES.length - 1, s + 1));
    }
  };

  const handlePrev = () => {
    setStep((s) => Math.max(0, s - 1));
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        setStep((s) => (s < SLIDES.length - 1 ? s + 1 : s));
      } else if (e.key === "ArrowLeft") {
        setStep((s) => (s > 0 ? s - 1 : s));
      } else if (e.key === "Escape") {
        finish(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const delta = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(delta) < 48) return;
    if (delta < 0) handleNext();
    else handlePrev();
  };

  return (
    <div
      className="flex min-h-[100dvh] w-full flex-col bg-white text-[#18181B] dark:bg-[#0E1111] dark:text-zinc-100"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Clean Top Bar */}
      <header className="relative z-20 mx-auto flex h-16 w-full max-w-6xl shrink-0 items-center justify-between px-5 sm:px-8 md:h-20">
        <BrandMark />

        {isLastStep ? (
          <button
            type="button"
            onClick={() => finish(true)}
            className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-xl px-2 text-sm font-semibold text-[#0F766E] transition-colors hover:text-[#0D5E57] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] dark:text-teal-400 dark:hover:text-teal-300"
          >
            Sign in
          </button>
        ) : (
          <button
            type="button"
            onClick={() => finish(false)}
            className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-xl px-2 text-sm font-medium text-[#52525B] transition-colors hover:text-[#18181B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] dark:text-zinc-400 dark:hover:text-white"
          >
            Skip
          </button>
        )}
      </header>

      {/* Main Content — Edge-to-edge Mobile, Expansive 2-Column Desktop */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col md:grid md:grid-cols-12 md:items-center md:gap-12 md:px-8 md:pb-12 md:pt-2 lg:gap-16">
        {/* Visual Column */}
        <div
          key={`media-${slide.id}`}
          className="relative -mt-16 h-[56dvh] min-h-[340px] max-h-[520px] w-full shrink-0 animate-[fadeIn_200ms_cubic-bezier(0.16,1,0.3,1)] motion-reduce:animate-none md:col-span-6 md:mt-0 md:h-[min(74dvh,640px)] md:max-h-none md:overflow-hidden md:rounded-[28px] md:shadow-[0_24px_70px_-24px_rgba(15,118,110,0.22)] dark:md:shadow-[0_24px_70px_-24px_rgba(0,0,0,0.6)]"
        >
          <SlidePhotoVisual slide={slide} />
        </div>

        {/* Copy & Controls Column */}
        <div className="relative z-10 -mt-3 flex flex-1 flex-col justify-between px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2 md:col-span-6 md:mt-0 md:justify-center md:px-0 md:pb-0 md:pt-0">
          <div
            key={`copy-${slide.id}`}
            className="animate-[fadeIn_200ms_cubic-bezier(0.16,1,0.3,1)] motion-reduce:animate-none"
          >
            <p className="tabular-nums mb-3 hidden text-xs font-medium text-[#71717A] md:block dark:text-zinc-400">
              Step {step + 1} of {SLIDES.length}
            </p>

            <h1 className="text-balance text-[36px] font-extrabold leading-[1.08] tracking-[-0.03em] text-[#18181B] sm:text-[42px] md:text-[46px] lg:text-[54px] dark:text-white">
              <span className="block">{slide.headlineLine1}</span>
              <span className="block">
                {slide.headlineLine2Prefix}
                <span className="relative inline-block">
                  {slide.headlineUnderline}
                  <TealBrushUnderline />
                </span>
                {slide.headlineLine2Suffix}
              </span>
            </h1>

            <p className="mt-4 max-w-[34ch] text-[16px] leading-[1.5] text-[#52525B] md:mt-5 md:max-w-[38ch] md:text-[18px] dark:text-zinc-400">
              {slide.description}
            </p>
          </div>

          <div className="mt-8 space-y-5 md:mt-10 md:space-y-6">
            {/* Step Progress Dots */}
            <div
              role="tablist"
              aria-label="Onboarding steps"
              className="flex items-center justify-center gap-2.5 md:justify-start"
            >
              {SLIDES.map((s, idx) => {
                const active = idx === step;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-label={`Step ${idx + 1}: ${s.headlineLine1} ${s.headlineLine2Prefix}${s.headlineUnderline}${s.headlineLine2Suffix}`}
                    onClick={() => setStep(idx)}
                    className={`flex h-6 items-center justify-center rounded-full p-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
                      active ? "" : "hover:opacity-80"
                    }`}
                  >
                    <span
                      className={`block h-2.5 w-2.5 rounded-full transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                        active
                          ? "scale-110 bg-[#0F766E] dark:bg-teal-400"
                          : "bg-[#D4D4D8] dark:bg-zinc-700"
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-3 md:max-w-sm">
              {step > 0 && (
                <button
                  type="button"
                  onClick={handlePrev}
                  aria-label="Previous step"
                  className="hidden h-[52px] w-[52px] shrink-0 items-center justify-center rounded-2xl border border-[#E4E1D8] bg-white text-[#52525B] transition hover:bg-[#F8F7F4] hover:text-[#18181B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] md:inline-flex dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-300 dark:hover:bg-[#1D2424]"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
              )}

              <button
                type="button"
                onClick={handleNext}
                className="inline-flex h-[52px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-[#0F766E] px-6 text-[16px] font-semibold text-white transition hover:bg-[#0D5E57] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <span>{slide.ctaLabel}</span>
                <ArrowRight className="h-4.5 w-4.5 shrink-0" />
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default OnboardingPage;
