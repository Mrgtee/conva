import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Conva | Communication without barriers",
  description:
    "A bounded, institution-funded accessibility service for spoken English and BSL.",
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
