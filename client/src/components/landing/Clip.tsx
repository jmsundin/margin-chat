import { useEffect, useRef, useState } from "react";

/** Recordings of the real app with a sample vault, in client/public/landing. mp4 rather than GIF: about a tenth of the size. */
export type ClipName = "askai" | "margin-note" | "map-view" | "vault-search" | "roadmap" | "explore";

function reducedMotion() {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/** A muted looping recording. With reduced motion it waits on its poster with controls. */
export function Clip({ name, label, className = "mk-clip" }: { name: ClipName; label: string; className?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [still] = useState(reducedMotion);
  useEffect(() => {
    const element = video.current;
    if (!element || still) return;
    // Plays only while on screen, so a long page doesn't decode every video at once.
    if (typeof IntersectionObserver === "undefined") { void element.play().catch(() => {}); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) void element.play().catch(() => {});
      else element.pause();
    }, { threshold: 0.25 });
    observer.observe(element);
    return () => observer.disconnect();
  }, [still, name]);
  return <video ref={video} key={name} className={className} src={`/landing/${name}.mp4`} poster={`/landing/${name}.jpg`}
    muted loop playsInline preload={still ? "none" : "metadata"} controls={still} aria-label={label} />;
}
