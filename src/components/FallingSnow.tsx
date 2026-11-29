import { useMemo } from "react";

export default function FallingSnow() {
  const flakes = useMemo(() => Array.from({ length: 28 }, (_, i) => ({
    id: i,
    image: i % 2 === 0 ? "/snow/snowflake-a.webp" : "/snow/snowflake-b.webp",
    left: `${Math.random() * 100}%`,
    size: `${26 + Math.random() * 38}px`,
    duration: `${9 + Math.random() * 17}s`,
    delay: `${Math.random() * -24}s`,
    drift: `${-45 + Math.random() * 90}px`,
    opacity: 0.42 + Math.random() * 0.5,
  })), []);

  return <div className="winter-snow" aria-hidden="true">{flakes.map((flake) => <img key={flake.id} src={flake.image} alt="" style={{ left: flake.left, width: flake.size, height: flake.size, animationDuration: flake.duration, animationDelay: flake.delay, ["--snow-drift" as string]: flake.drift, opacity: flake.opacity }} />)}</div>;
}
