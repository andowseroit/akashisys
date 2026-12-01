import { useEffect, useState } from "react";

const WINTER_THEME_CLASS = "winter-theme";

export default function ChristmasVideoOverlay() {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateVisibility = () => {
      setEnabled(
        document.documentElement.classList.contains(WINTER_THEME_CLASS) &&
          !reducedMotion.matches,
      );
    };

    const themeObserver = new MutationObserver(updateVisibility);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    reducedMotion.addEventListener("change", updateVisibility);
    updateVisibility();

    return () => {
      themeObserver.disconnect();
      reducedMotion.removeEventListener("change", updateVisibility);
    };
  }, []);

  if (!enabled) return null;

  return (
    <video
      className="christmas-video-overlay"
      autoPlay
      muted
      loop
      playsInline
      preload="auto"
      aria-hidden="true"
      tabIndex={-1}
    >
      <source src="/snow/christmas-sparkle.webm" type="video/webm" />
    </video>
  );
}

