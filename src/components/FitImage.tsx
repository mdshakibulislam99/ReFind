import React, { useEffect, useState } from "react";
import { isAndroidApp } from "@/lib/runtime";

interface FitImageProps {
  src: string;
  alt: string;
  /**
   * "blur": subtle blurred copy of the same photo behind the centered uncropped image.
   * "neutral": clean neutral background behind the centered uncropped image (best for tiny thumbnails).
   */
  backdrop?: "blur" | "neutral";
  /** Container layout/sizing classes (defaults to filling parent). */
  className?: string;
  /** Additional classes applied to the foreground uncropped <img>. */
  imgClassName?: string;
  /** Optional padding inside the container around the uncropped photo (e.g. "p-1"). */
  paddingClassName?: string;
  /** Optional fallback element rendered if the image fails to load. */
  fallback?: React.ReactNode;
  referrerPolicy?: React.HTMLAttributeReferrerPolicy;
  loading?: "lazy" | "eager";
  title?: string;
  onClick?: React.MouseEventHandler<HTMLImageElement>;
  onError?: () => void;
}

export function FitImage({
  src,
  alt,
  backdrop = "blur",
  className = "h-full w-full",
  imgClassName = "",
  paddingClassName = "",
  fallback = null,
  referrerPolicy = "no-referrer",
  loading,
  title,
  onClick,
  onError,
}: FitImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed) {
    return fallback ? (
      <div
        className={`relative flex items-center justify-center overflow-hidden bg-[#EFEDE8] dark:bg-[#1D2424] ${className}`}
      >
        {fallback}
      </div>
    ) : null;
  }

  const handleError = () => {
    setFailed(true);
    onError?.();
  };

  return (
    <div
      className={`relative isolate overflow-hidden bg-[#EFEDE8] dark:bg-[#1D2424] ${className}`}
    >
      {backdrop === "blur" && !isAndroidApp && (
        <>
          <img
            src={src}
            alt=""
            aria-hidden="true"
            referrerPolicy={referrerPolicy}
            loading={loading}
            className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-xl saturate-125 dark:opacity-35"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-white/35 dark:bg-black/35"
          />
        </>
      )}
      <img
        src={src}
        alt={alt}
        title={title}
        referrerPolicy={referrerPolicy}
        loading={loading}
        decoding="async"
        onClick={onClick}
        onError={handleError}
        className={`relative z-[1] h-full w-full object-contain ${paddingClassName} ${imgClassName}`}
      />
    </div>
  );
}
