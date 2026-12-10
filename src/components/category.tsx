import type { Dictionary } from "@/i18n/id";
import type { EventCategory } from "@/lib/event-category";

const CATEGORY_TINTS: Record<EventCategory, string> = {
  sport: "bg-tint-sport-bg text-tint-sport-fg",
  food: "bg-tint-food-bg text-tint-food-fg",
  music: "bg-tint-music-bg text-tint-music-fg",
  learning: "bg-tint-learning-bg text-tint-learning-fg",
  outdoor: "bg-tint-outdoor-bg text-tint-outdoor-fg",
  community: "bg-tint-community-bg text-tint-community-fg",
  other: "bg-tint-other-bg text-tint-other-fg",
};

/** Kelas warna latar dan teks lembut sesuai kategori acara. */
export function categoryTintClass(category: EventCategory) {
  return CATEGORY_TINTS[category];
}

/** Nama kategori dalam bahasa aktif dari kamus aplikasi. */
export function categoryLabel(category: EventCategory, t: Dictionary) {
  return t.categories[category];
}

/** Cip kategori dengan label agar tidak hanya mengandalkan warna. */
export function CategoryChip({ category, t }: { category: EventCategory; t: Dictionary }) {
  return (
    <span
      className={`inline-flex h-6 max-w-full items-center rounded-full px-2.5 type-caption ${categoryTintClass(category)}`}
    >
      <span className="truncate">{categoryLabel(category, t)}</span>
    </span>
  );
}
