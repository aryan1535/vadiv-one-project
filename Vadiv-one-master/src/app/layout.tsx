import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "VADIV ONE", description: "Integrated retail management for Vadiv Footwear" };

// Applies the saved theme before paint to avoid a flash.
const themeScript = `try{var t=localStorage.getItem('vadiv-theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>{children}</body>
    </html>
  );
}
