export type Clip = {
  id: string;
  label: string;
  src: string;
  source: string;
  author: string;
  license: string;
  sha256: string;
  review: "source-labelled-unreviewed";
};
const author = "Nathanael Farley";
const license = "https://creativecommons.org/licenses/by/4.0/";
export const clips: readonly Clip[] = [
  {
    id: "one",
    label: "One",
    src: "/signs/one.webm",
    source:
      "https://commons.wikimedia.org/wiki/File:BSL_1_with_lip_pattern_one.webm",
    author,
    license,
    sha256: "c04ffd98d70df928bc1a85e8b8dd9f20f69eb7605b1e45c2cb74eb37129c203b",
    review: "source-labelled-unreviewed",
  },
  {
    id: "two",
    label: "Two",
    src: "/signs/two.webm",
    source:
      "https://commons.wikimedia.org/wiki/File:BSL_V%40DistalSternumhigh-PalmBack_with_lip_pattern_of_%27two%27.webm",
    author,
    license,
    sha256: "ee3a1e621e3b92b788b6f343cde2f75af8ba0553e63320bb747b324287834c30",
    review: "source-labelled-unreviewed",
  },
  {
    id: "three",
    label: "Three",
    src: "/signs/three.webm",
    source:
      "https://commons.wikimedia.org/wiki/File:BSL_6%40DistalSternumhigh-PalmBack_with_lip_pattern_of_%27three%27.webm",
    author,
    license,
    sha256: "db3bb973fac73c6d97f28b97d5546e3fad85cc0bb3484c8ff296204349a26df3",
    review: "source-labelled-unreviewed",
  },
];
const exact = new Map<string, string>([
  ["one", "one"],
  ["1", "one"],
  ["two", "two"],
  ["2", "two"],
  ["three", "three"],
  ["3", "three"],
]);
export function matchStandaloneNumber(text: string): Clip | null {
  // Only accept a complete standalone utterance. No token extraction, no sign concatenation.
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .trim();
  const key = exact.get(normalized);
  return clips.find((c) => c.id === key) ?? null;
}
