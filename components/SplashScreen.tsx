"use client";

/* شاشة البداية عند فتح التطبيق. */
import { useEffect, useState } from "react";
import Image from "next/image";

export default function SplashScreen() {
  const [visible, setVisible] = useState(false);
  const [fadeOut, setFadeOut] = useState(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem("splashShown")) return;
    } catch {
      // Some mobile browsers block storage in private sessions.
      return;
    }

    const showTimer = setTimeout(() => setVisible(true), 0);
    const fadeTimer = setTimeout(() => setFadeOut(true), 2000);
    const hideTimer = setTimeout(() => {
      setVisible(false);
      try { sessionStorage.setItem("splashShown", "1"); } catch { /* Storage is optional. */ }
    }, 2600);

    return () => {
      clearTimeout(showTimer);
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#1C2D50",
        opacity: fadeOut ? 0 : 1,
        transition: "opacity 0.6s ease-in-out",
        pointerEvents: "all",
      }}
    >
      <Image
        src="/logo.jpg"
        width={200}
        height={200}
        unoptimized
        alt="الفريج"
        style={{
          width: 200,
          height: 200,
          objectFit: "contain",
          borderRadius: 24,
        }}
      />
    </div>
  );
}
