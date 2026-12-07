import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { GraphViewport } from "../lib/graphInteractions";
import { mergedDotRadius, mergeScreenDots, placeCurve, type CanvasDot, type CanvasDotLink, type CanvasDotPlace } from "../lib/canvasDotField";

/** Far out, more dots than this on screen merge into bigger ones. */
const MERGE_ABOVE = 350;
const MERGE_CELL = 11;
const DOT_RADIUS = 1.9;

/** CSS colors (including var(...)) as [r, g, b], read once from the page. */
function useColorReader(host: React.RefObject<HTMLElement | null>) {
  const cache = useRef(new Map<string, [number, number, number]>());
  return useCallback((color: string): [number, number, number] => {
    const known = cache.current.get(color);
    if (known) return known;
    let rgb: [number, number, number] = [150, 140, 130];
    const element = host.current;
    if (element) {
      const probe = document.createElement("span");
      probe.style.color = color;
      probe.style.display = "none";
      element.appendChild(probe);
      const match = getComputedStyle(probe).color.match(/[\d.]+/g);
      probe.remove();
      if (match && match.length >= 3) rgb = [Number(match[0]), Number(match[1]), Number(match[2])];
    }
    cache.current.set(color, rgb);
    return rgb;
  }, [host]);
}

/**
 * Draws the zoomed-out Canvas as dots: every note a dot in its place's color, a faint light at each
 * place's heart (brighter where its notes are closer in meaning), and, at the topics level, curves
 * between topics whose notes link. It follows the camera outside React, like the boxes' names.
 */
export default function CanvasDotField({ dots, places, colorOf, tightness, links, viewport, subscribeCamera, liveCamera }: {
  dots: CanvasDot[];
  places: CanvasDotPlace[];
  /** The place a dot belongs to at this level, by the dot. */
  colorOf: (dot: CanvasDot) => { placeId: string; color: string };
  /** 0 (loosest) to 1 (tightest), by place id. */
  tightness: ReadonlyMap<string, number>;
  links: CanvasDotLink[];
  viewport: GraphViewport;
  subscribeCamera?: (listener: (viewport: GraphViewport) => void) => () => void;
  liveCamera?: () => GraphViewport;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rgbOf = useColorReader(hostRef);
  const propsRef = useRef({ dots, places, colorOf, tightness, links });
  propsRef.current = { dots, places, colorOf, tightness, links };
  const frameRef = useRef(0);
  const cameraRef = useRef(viewport);

  const draw = useCallback(() => {
    frameRef.current = 0;
    const canvas = canvasRef.current, host = hostRef.current;
    if (!canvas || !host) return;
    const width = host.clientWidth, height = host.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    }
    const context = canvas.getContext("2d");
    if (!context) return;
    const camera = cameraRef.current;
    const { dots: allDots, places: allPlaces, colorOf: placeOf, tightness: tight, links: allLinks } = propsRef.current;
    const toScreen = (x: number, y: number) => ({ x: camera.x + x * camera.scale, y: camera.y + y * camera.scale });
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const margin = 60;
    const onScreen = (x: number, y: number, pad = margin) => x > -pad && y > -pad && x < width + pad && y < height + pad;

    // The light at each place's heart: small and bright for a tight place, faint for a loose one.
    const screenPlaces = new Map<string, { x: number; y: number; radius: number }>();
    for (const place of allPlaces) {
      const center = toScreen(place.x, place.y), radius = place.radius * camera.scale;
      screenPlaces.set(place.id, { ...center, radius });
      if (!onScreen(center.x, center.y, radius * 2)) continue;
      const t = tight.get(place.id) ?? 0.5;
      const [r, g, b] = rgbOf(place.color);
      const glow = radius * (0.55 + 0.25 * t);
      const gradient = context.createRadialGradient(center.x, center.y, 0, center.x, center.y, glow);
      gradient.addColorStop(0, `rgba(${r},${g},${b},${(0.08 + 0.34 * t).toFixed(3)})`);
      gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
      context.fillStyle = gradient;
      context.beginPath(); context.arc(center.x, center.y, glow, 0, Math.PI * 2); context.fill();
    }

    // Curves between linked topics, under the dots, thicker for more links.
    if (allLinks.length) {
      context.lineCap = "round";
      for (const link of allLinks) {
        const a = screenPlaces.get(link.sourceId), b = screenPlaces.get(link.targetId);
        if (!a || !b) continue;
        const curve = placeCurve(a, b);
        if (!onScreen(curve.x1, curve.y1, width) && !onScreen(curve.x2, curve.y2, width)) continue;
        // A curve to a far place fades, so a few long links don't slash across the whole screen.
        const span = Math.hypot(curve.x2 - curve.x1, curve.y2 - curve.y1), reach = Math.max(width, height) * 0.45;
        const alpha = span <= reach ? 0.3 : Math.max(0.06, 0.3 * reach / span);
        context.strokeStyle = `rgba(160,150,235,${alpha.toFixed(3)})`;
        context.lineWidth = Math.min(6, 1 + Math.log2(1 + link.count) * 1.1);
        context.beginPath(); context.moveTo(curve.x1, curve.y1); context.quadraticCurveTo(curve.cx, curve.cy, curve.x2, curve.y2); context.stroke();
      }
    }

    // The notes themselves; merged into bigger dots when too many are on screen to tell apart.
    const points: { x: number; y: number; placeId: string; color: string }[] = [];
    for (const dot of allDots) {
      const point = toScreen(dot.x, dot.y);
      if (!onScreen(point.x, point.y, 12)) continue;
      const { placeId, color } = placeOf(dot);
      points.push({ ...point, placeId, color });
    }
    const merged = points.length > MERGE_ABOVE ? mergeScreenDots(points, MERGE_CELL) : null;
    const fill = (color: string, alpha: number) => { const [r, g, b] = rgbOf(color); return `rgba(${r},${g},${b},${alpha})`; };
    if (merged) {
      for (const dot of merged) {
        context.fillStyle = fill(dot.color, 0.85);
        context.beginPath(); context.arc(dot.x, dot.y, mergedDotRadius(dot.count), 0, Math.PI * 2); context.fill();
      }
    } else {
      for (const point of points) {
        context.fillStyle = fill(point.color, 0.88);
        context.beginPath(); context.arc(point.x, point.y, DOT_RADIUS, 0, Math.PI * 2); context.fill();
      }
    }
  }, [rgbOf]);

  const schedule = useCallback((camera: GraphViewport) => {
    cameraRef.current = camera;
    if (!frameRef.current) frameRef.current = window.requestAnimationFrame(draw);
  }, [draw]);
  // Each commit draws for the camera as it is now.
  useLayoutEffect(() => {
    cameraRef.current = liveCamera?.() ?? viewport;
    draw();
  });
  useEffect(() => subscribeCamera?.(schedule), [subscribeCamera, schedule]);
  useEffect(() => () => window.cancelAnimationFrame(frameRef.current), []);
  useEffect(() => {
    const host = hostRef.current;
    if (!host || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => draw());
    observer.observe(host);
    return () => observer.disconnect();
  }, [draw]);
  return <div ref={hostRef} className="canvas-dot-field" aria-hidden="true"><canvas ref={canvasRef} /></div>;
}
