import { matchStandaloneNumber, type Clip } from "./catalogue.ts";
import type { GeneratedSign } from "./signstream.ts";

export type ReferenceEmbed = {
  id: string;
  label: string;
  slug: string;
  videoRef: string;
  author: string;
  source: string;
};
export type SignOutput =
  | { kind: "local"; clip: Clip }
  | { kind: "reference"; embed: ReferenceEmbed }
  | GeneratedSign;

// Public, publisher-provided embed references. No videos are scraped, downloaded,
// repackaged or placed behind a paywall. Source credits remain visible.
const entries = [
  ["hello", "Hello", "hhwsjrciuw", "Exeter Deaf Academy"],
  ["thank-you", "Thank you", "ei2g1ey6gn", "National Deaf Children’s Society"],
  ["goodbye", "Goodbye", "dhtn9bexl9", "National Deaf Children’s Society"],
  ["good-morning", "Good morning", "cura5oatez", "Exeter Deaf Academy"],
  ["please", "Please", "d7o2o7xqck", "National Deaf Children’s Society"],
  ["sorry", "Sorry", "hg9me1ujmk", "Exeter Deaf Academy"],
  ["yes", "Yes", "rpik2iyo7g", "Exeter Deaf Academy"],
  ["no", "No", "ivkequag3s", "Exeter Deaf Academy"],
  ["hello-how-are-you", "Hello, how are you?", "vgdsguk2xl", "Sam Simon"],
  ["welcome", "Welcome", "epoyfedxmh", "National Deaf Children’s Society"],
] as const;
export const references: readonly ReferenceEmbed[] = entries.map(
  ([slug, label, videoRef, author]) => ({
    id: slug,
    label,
    slug,
    videoRef,
    author,
    source: `https://www.signbsl.com/sign/${slug}#${videoRef}`,
  }),
);
function normalize(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}
const exact = new Map(references.map((r) => [normalize(r.label), r]));
exact.set(
  "hello how are you",
  references.find((r) => r.id === "hello-how-are-you")!,
);
exact.set(
  "thanks",
  references.find((r) => r.id === "thank-you")!,
);
export function resolveSignOutput(text: string): SignOutput | null {
  const local = matchStandaloneNumber(text);
  if (local) return { kind: "local", clip: local };
  const embed = exact.get(normalize(text));
  return embed ? { kind: "reference", embed } : null;
}
export function embedDocument(embed: ReferenceEmbed): string {
  // Only static allowlisted publisher IDs, not arbitrary transcript content.
  const trusted = references.find(
    (r) => r.videoRef === embed.videoRef && r.slug === embed.slug,
  );
  if (!trusted) throw new Error("Unapproved embed");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><style>body{margin:0;font-family:Arial;background:#fbf7f1;color:#3b241a}blockquote{margin:0;padding:8px}a{color:#704734}</style></head><body><blockquote class="signbsldata-embed" data-vidref="${trusted.videoRef}" data-sd-theme="light"><a href="https://www.signbsl.com/sign/${trusted.slug}" target="_blank" rel="noreferrer">Watch the British Sign Language reference for ${trusted.label}</a></blockquote><script async src="https://embed.signbsl.com/widgets.js" charset="utf-8"></script></body></html>`;
}
