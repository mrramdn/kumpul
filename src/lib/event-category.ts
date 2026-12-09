// Penentuan kategori acara berdasarkan kata kunci Bahasa Indonesia dan Inggris pada judul, deskripsi, dan penyelenggara.

export type EventCategory = "sport" | "food" | "music" | "learning" | "outdoor" | "community" | "other";

type MatchableCategory = Exclude<EventCategory, "other">;

// Urutan dipakai sebagai pemecah seri: kategori kegiatan spesifik didahulukan daripada komunitas umum.
const CATEGORY_KEYWORDS: { category: MatchableCategory; patterns: RegExp[] }[] = [
  {
    category: "sport",
    patterns: [
      /\bfutsal\b/,
      /\bolahraga\b/,
      /\b(?:ber)?lari\b/,
      /\bjogging\b/,
      /\bmarat(?:h)?on\b/,
      /\bsepak\s*bola\b/,
      /\b(?:football|soccer)\b/,
      /\bbulu\s*tangkis\b/,
      /\bbadminton\b/,
      /\byoga\b/,
      /\bpilates\b/,
      /\b(?:ber)?sepeda\b/,
      /\bgowes\b/,
      /\bcycling\b/,
      /\bbasket(?:ball)?\b/,
      /\bvoli\b/,
      /\bvolleyball\b/,
      /\bten(?:n)?is\b/,
      /\bpadel\b/,
      /\brenang\b/,
      /\bswimming\b/,
      /\bsenam\b/,
      /\b(?:gym|fitness|workout|sport|sports)\b/,
    ],
  },
  {
    category: "food",
    patterns: [
      /\b(?:me)?masak\b/,
      /\bcooking\b/,
      /\bkuliner\b/,
      /\bculinary\b/,
      /\bmakan(?:-makan)?\b/,
      /\b(?:dinner|lunch|brunch|breakfast)\b/,
      /\bsarapan\b/,
      /\b(?:ngopi|kopi|coffee|barista)\b/,
      /\bkue\b/,
      /\b(?:baking|bakery|pastry)\b/,
      /\broti\b/,
      /\b(?:teh|tea)\b/,
      /\b(?:cicip|tasting)\b/,
      /\b(?:warung|kafe|cafe)\b/,
      /\b(?:buka bersama|bukber|potluck)\b/,
      /\b(?:food|dapur|resep)\b/,
    ],
  },
  {
    category: "music",
    patterns: [
      /\bmusik\b/,
      /\bmusic\b/,
      /\bkaraoke\b/,
      /\bpaduan\s+suara\b/,
      /\bchoir\b/,
      /\bkonser\b/,
      /\bconcert\b/,
      /\bband\b/,
      /\bakustik\b/,
      /\bacoustic\b/,
      /\bgitar\b/,
      /\bguitar\b/,
      /\bpiano\b/,
      /\b(?:me)?nyanyi\b/,
      /\bsinging\b/,
      /\bjam(?:ming|\s+session)\b/,
      /\borkestra\b/,
      /\borchestra\b/,
      /\bgamelan\b/,
      /\bangklung\b/,
      /\b(?:gig|resital|recital)\b/,
    ],
  },
  {
    category: "outdoor",
    patterns: [
      /\b(?:pendakian|mendaki|dakian)\b/,
      /\bhik(?:e|ing)\b/,
      /\btrekking\b/,
      /\b(?:ber)?kemah\b/,
      /\bcamp(?:ing)?\b/,
      /\balam\b/,
      /\bnature\b/,
      /\btaman\b/,
      /\bpark\b/,
      /\bjalan\s+foto\b/,
      /\bphoto\s*walk\b/,
      /\bgunung\b/,
      /\bmountain\b/,
      /\bpantai\b/,
      /\bbeach\b/,
      /\bhutan\b/,
      /\bforest\b/,
      /\bkebun\b/,
      /\bgarden\b/,
      /\bpiknik\b/,
      /\bpicnic\b/,
      /\bjalan\s+(?:pagi|santai)\b/,
      /\boutdoors?\b/,
      /\bsusur\b/,
    ],
  },
  {
    category: "learning",
    patterns: [
      /\bkelas\b/,
      /\bclass\b/,
      /\bworkshop\b/,
      /\blokakarya\b/,
      /\bbelajar\b/,
      /\bstudy\b/,
      /\bdiskusi\b/,
      /\bdiscussion\b/,
      /\bbuku\b/,
      /\bbook\b/,
      /\b(?:mem)?baca\b/,
      /\breading\b/,
      /\bkode\b/,
      /\bcod(?:e|ing)\b/,
      /\b(?:pemrograman|programming)\b/,
      /\b(?:seminar|webinar)\b/,
      /\bpelatihan\b/,
      /\btraining\b/,
      /\bkursus\b/,
      /\bcourse\b/,
      /\btalk\s*show\b/,
      /\bmeetup\b/,
      /\b(?:docker|linux|javascript|typescript|python)\b/,
      /\b(?:desain|design)\b/,
      /\bmenulis\b/,
      /\bwriting\b/,
      /\bsharing\s+session\b/,
      /\bsesi\s+berbagi\b/,
    ],
  },
  {
    category: "community",
    patterns: [
      /\barisan\b/,
      /\breuni(?:on)?\b/,
      /\bkerja\s+bakti\b/,
      /\bgotong\s+royong\b/,
      /\bwarga\b/,
      /\b(?:rt|rw)\b/,
      /\bkeluarga\b/,
      /\bfamily\b/,
      /\bkomunitas\b/,
      /\bcommunity\b/,
      /\bsilaturahmi\b/,
      /\bhalal\s*bihalal\b/,
      /\bkumpul\b/,
      /\bnongkrong\b/,
      /\bhangout\b/,
      /\bkopdar\b/,
      /\bgathering\b/,
      /\bdonor\s+darah\b/,
      /\b(?:bakti\s+sosial|baksos)\b/,
      /\b(?:relawan|volunteer)\b/,
      /\bsyukuran\b/,
      /\bpengajian\b/,
      /\btetangga\b/,
      /\balumni\b/,
    ],
  },
];

function countMatches(text: string, patterns: RegExp[]) {
  let count = 0;
  for (const pattern of patterns) {
    if (pattern.test(text)) count += 1;
  }
  return count;
}

/** Mengelompokkan acara ke kategori visual berdasarkan kata kunci pada judul, deskripsi, dan penyelenggara. */
export function eventCategory(input: { title: string; description: string; host: string }): EventCategory {
  const title = input.title.toLowerCase();
  const description = input.description.toLowerCase();
  const host = input.host.toLowerCase();

  let best: EventCategory = "other";
  let bestScore = 0;

  for (const { category, patterns } of CATEGORY_KEYWORDS) {
    // Judul diberi bobot terbesar agar topik utama tidak kalah oleh nama komunitas penyelenggara.
    const score =
      countMatches(title, patterns) * 4 + countMatches(description, patterns) * 2 + countMatches(host, patterns);
    if (score > bestScore) {
      bestScore = score;
      best = category;
    }
  }

  return best;
}
