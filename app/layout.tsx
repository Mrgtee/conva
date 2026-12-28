import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Conva | Communication without barriers",
  description:
    "Convert English speech or text into British Sign Language and captions, with organisations sponsoring signing through Stellar.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
