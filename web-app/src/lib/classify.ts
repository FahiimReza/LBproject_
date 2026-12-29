// Keyword guesser (English, Banglish and Bangla) standing in for the classifier of the Python prototype.
// Keys are matched against category slugs (substring), so UUID ids work too. Returns a category id, or null when the text is unclear (the UI then shows tap-to-clarify chips).
const KEYWORDS: Record<string, string[]> = {
  plumbing: ['plumb', 'pipe', 'leak', ' tap', 'faucet', 'sink', 'toilet', 'commode', 'drain', 'pani', 'পাইপ', 'প্লাম্বার', 'পানি'],
  electrical: ['electric', 'wiring', 'socket', 'switch', ' fan', 'light', 'fuse', 'mcb', 'current', 'বিদ্যুৎ', 'ইলেকট্রি', 'বাতি'],
  appliance: ['fridge', 'refrigerator', ' ac ', 'aircon', 'washing', 'microwave', ' tv', 'freezer', 'ফ্রিজ', 'এসি'],
  carpentry: ['carpent', 'wood', 'door', 'wardrobe', 'furniture', 'almari', 'cabinet', 'কাঠ', 'দরজা'],
  painting: ['paint', 'putty', 'colour', 'color', 'রং'],
  masonry: ['mason', 'tile', 'plaster', 'brick', 'cement', 'raj mistri', 'রাজমিস্ত্রি', 'টাইলস'],
  welding: ['weld', 'grill', 'gate', 'iron', 'metal', 'গ্রিল'],
  cleaning: ['clean', 'sanitation', 'sweep', 'mop', 'পরিষ্কার'],
  moving: ['moving', ' shift', 'truck', 'pickup', 'basa bodol', 'বাসা বদল'],
  labor: ['helper', 'labour', 'labor', 'kuli', 'carry', 'শ্রমিক', 'হেল্পার'],
};

export function guessCategoryId(text: string, cats: { id: string; slug: string }[]): string | null {
  const q = ` ${text.toLowerCase()} `;
  const scores = Object.entries(KEYWORDS)
    .map(([key, words]) => [key, words.filter((w) => q.includes(w)).length] as const)
    .sort((a, b) => b[1] - a[1]);
  if (!(scores[0][1] > 0 && scores[0][1] > scores[1][1])) return null;
  return cats.find((c) => c.slug.includes(scores[0][0]))?.id ?? null;
}
