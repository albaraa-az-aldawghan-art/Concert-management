/* الغلاف الجذري للتطبيق: اللغة والاتجاه والخط ومزوّدات الحالة (المصادقة وإعدادات النظام والتنبيهات). */

import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";
import "./theme-dark.css";
import { Providers } from "./providers";
import SplashScreen from "@/components/SplashScreen";
import { themeInitScript } from "@/lib/theme";

export const metadata: Metadata = {
  title: "الفريج — نظام إدارة الفعاليات",
  description: "نظام الفريج المتكامل لإدارة الفعاليات والحفلات",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "الفريج",
  },
};

export const viewport: Viewport = {
  themeColor: "#1C2D50",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // لغة عربية بأرقام لاتينية؛ عرض حقول الرقم والتاريخ مضمون عبر LatinInput،
    // ولا نعتمد على هذه اللغة وحدها لتنسيق عناصر المتصفح الأصلية.
    // suppressHydrationWarning: سكربت الوضع الداكن يضيف الصنف dark قبل ربط React
    <html lang="ar-SA-u-ca-gregory-nu-latn" dir="rtl" className="h-full" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@300;400;500;600;700;800&display=swap" rel="stylesheet" />
        <link rel="apple-touch-icon" href="/logo.jpg" />
        <Script id="theme-init" strategy="beforeInteractive">{themeInitScript}</Script>
      </head>
      <body className="h-full bg-slate-50 antialiased">
        <SplashScreen />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
