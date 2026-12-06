import type { ReactNode } from "react";
import "./globals.css";

export const metadata = { title: "소싱레이더", description: "쇼피 소싱 반자동화" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
