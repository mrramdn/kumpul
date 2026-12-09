import { MARK_END, MARK_START } from "@/lib/search";

type Segment = {
  value: string;
  highlighted: boolean;
};

/** Memecah potongan teks pada penanda MARK_START/MARK_END menjadi teks biasa dan teks tersorot. */
function splitHighlighted(text: string): Segment[] {
  const segments: Segment[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const start = text.indexOf(MARK_START, cursor);
    if (start === -1) {
      const rest = text.slice(cursor).replaceAll(MARK_END, "");
      if (rest) segments.push({ value: rest, highlighted: false });
      break;
    }

    if (start > cursor) {
      const before = text.slice(cursor, start).replaceAll(MARK_END, "");
      if (before) segments.push({ value: before, highlighted: false });
    }

    const contentStart = start + MARK_START.length;
    const end = text.indexOf(MARK_END, contentStart);
    if (end === -1) {
      const rest = text.slice(contentStart).replaceAll(MARK_START, "");
      if (rest) segments.push({ value: rest, highlighted: true });
      break;
    }

    const matched = text.slice(contentStart, end).replaceAll(MARK_START, "");
    if (matched) segments.push({ value: matched, highlighted: true });
    cursor = end + MARK_END.length;
  }

  return segments;
}

/** Menampilkan potongan teks hasil pencarian dengan kata yang cocok disorot secara aman sebagai teks React. */
export function HighlightedText({ text, className }: { text: string; className?: string }) {
  const segments = splitHighlighted(text);

  return (
    <span className={className}>
      {segments.map((segment, index) =>
        segment.highlighted ? (
          <mark key={index} className="rounded bg-primary/15 px-0.5 font-medium text-foreground">
            {segment.value}
          </mark>
        ) : (
          segment.value
        ),
      )}
    </span>
  );
}
