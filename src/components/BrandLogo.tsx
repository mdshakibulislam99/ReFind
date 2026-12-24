import logo from "@/assets/images/refind-logo.png";
import mark from "@/assets/images/refind-mark.png";

export function BrandLogo({ large = false }: { large?: boolean }) {
  return (
    <>
      <img
        src={logo}
        alt="ReFind"
        className={`w-auto max-w-none shrink-0 dark:hidden ${large ? "h-8" : "h-7"}`}
      />
      <span
        className={`hidden shrink-0 items-center gap-2 whitespace-nowrap dark:inline-flex ${large ? "text-xl" : "text-[18px]"}`}
      >
        <span className="flex size-8 items-center justify-center rounded-lg bg-[#E6F4F1]">
          <img src={mark} alt="" className="h-5 w-auto" />
        </span>
        <span className="font-extrabold leading-none tracking-tight text-white">
          Re<span className="text-[#5BC7B5]">Find</span>
        </span>
      </span>
    </>
  );
}
