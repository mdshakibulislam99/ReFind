import {
  Backpack,
  BookOpen,
  Coffee,
  Dumbbell,
  Gem,
  Glasses,
  HeartPulse,
  IdCard,
  KeyRound,
  LayoutGrid,
  PawPrint,
  Shirt,
  Smartphone,
  Umbrella,
  Wallet,
  Watch,
  X,
} from "lucide-react";
import { ModalFrame } from "@/components/ModalFrame";
import { ITEM_CATEGORIES, type ItemCategory } from "@/types/refind";

export function getCategoryIcon(id: ItemCategory | "all") {
  switch (id) {
    case "documents":
      return IdCard;
    case "electronics":
      return Smartphone;
    case "wallets":
      return Wallet;
    case "bags":
      return Backpack;
    case "keysAndIds":
      return KeyRound;
    case "eyewear":
      return Glasses;
    case "clothing":
      return Shirt;
    case "jewelry":
      return Gem;
    case "drinkware":
      return Coffee;
    case "umbrellas":
      return Umbrella;
    case "books":
      return BookOpen;
    case "sports":
      return Dumbbell;
    case "pets":
      return PawPrint;
    case "medical":
      return HeartPulse;
    case "accessories":
      return Watch;
    case "all":
    default:
      return LayoutGrid;
  }
}

interface CategoryPickerModalProps {
  open: boolean;
  value: ItemCategory | null;
  accentTone?: "lost" | "found";
  onClose: () => void;
  onSelect: (category: ItemCategory) => void;
}

export function CategoryPickerModal({
  open,
  value,
  accentTone = "found",
  onClose,
  onSelect,
}: CategoryPickerModalProps) {
  const isLost = accentTone === "lost";

  return (
    <ModalFrame
      open={open}
      onClose={onClose}
      ariaLabel="Choose item category"
      maxWidthClassName="max-w-md"
      roundedClassName="rounded-[24px]"
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#18181B] dark:text-white">
              Select Category
            </h3>
            <p className="mt-0.5 text-xs text-[#71717A] dark:text-zinc-400">
              Choose the closest match for your item
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close categories"
            className="rounded-lg p-1 text-[#71717A] transition hover:bg-[#F8F7F4] hover:text-[#18181B] dark:hover:bg-[#1D2424] dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          {ITEM_CATEGORIES.map((cat) => {
            const Icon = getCategoryIcon(cat.id);
            const active = value === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  onSelect(cat.id);
                  onClose();
                }}
                className={`flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-center text-[11px] transition ${
                  active
                    ? isLost
                      ? "border-[#D44800]/45 bg-[#FFF1EB] font-semibold text-[#D44800] dark:border-orange-700 dark:bg-[#2E160B] dark:text-orange-300"
                      : "border-[#0F766E]/45 bg-[#E6F4F1] font-semibold text-[#0F766E] dark:border-teal-700 dark:bg-[#0B2E2B] dark:text-teal-300"
                    : "border-[#ECE9E1] bg-[#FBFBF9] font-medium text-[#52525B] hover:border-[#D8D4C8] hover:bg-[#F5F4F0] hover:text-[#18181B] dark:border-[#232B2B] dark:bg-[#111616] dark:text-zinc-400 dark:hover:bg-[#1B2222] dark:hover:text-zinc-100"
                }`}
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                <span className="max-w-full truncate">{cat.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>
    </ModalFrame>
  );
}
