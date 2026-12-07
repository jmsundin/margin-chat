import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { canvasPlaceLinks } from "../lib/canvasDotField";
import { placeTightness } from "../lib/canvasDotField";
import type { LibrarySection } from "../lib/exploreLibrary";
import type { DocumentSimilarity } from "../lib/similarityBlocks";
import { bendPoint, layoutSpace, NOTE_SPACING, type SpaceLayout, type SpaceNote, type SpaceSection } from "../lib/space3d";

/**
 * The Map in 3D (Layout → 3D): themes, topics and blocks of notes as glowing places in space,
 * placed by meaning, with each block's notes around their hub note. Drag to turn, scroll or pinch
 * to zoom, right-drag (two fingers) to move; a name flies you there, a dot opens its note.
 *
 * Names follow the same ladder as the Canvas: far out only the big places are named (bigger names
 * for bigger places), closer in the places inside them, and close to a block every note's title.
 * Names never overlap: the bigger thing keeps its name.
 */
export default function ExploreSpace({ root, target, flyRequest, links, titleOf, selectedId, similarity, onFollow, onOpenNote }: {
  root: LibrarySection; target: LibrarySection; flyRequest: number; links: Array<{ sourceId: string; targetId: string }>;
  titleOf: (id: string) => string; selectedId?: string | null; similarity?: DocumentSimilarity;
  onFollow: (ids: string[]) => void; onOpenNote: (id: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => layoutSpace(root, similarity), [root, similarity]);
  const tightness = useMemo(() => placeTightness(layout.sections.map((section) => ({ id: section.id, memberIds: section.allIds })), similarity), [layout, similarity]);
  const [failed, setFailed] = useState(false);
  const [moved, setMoved] = useState(false);
  const engine = useRef<Engine | null>(null);
  const callbacks = useRef({ onFollow, onOpenNote, titleOf });
  callbacks.current = { onFollow, onOpenNote, titleOf };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let made: Engine;
    try { made = createEngine(host, callbacks, () => setMoved(true)); } catch { setFailed(true); return; }
    engine.current = made;
    return () => { made.dispose(); engine.current = null; };
  }, []);
  useEffect(() => { engine.current?.setScene(layout, links, tightness); }, [layout, links, tightness]);
  useEffect(() => { engine.current?.select(selectedId ?? null); }, [selectedId, layout]);
  // On first draw, and whenever a crumb is picked, fly to that section.
  const flown = useRef<number | null>(null);
  useEffect(() => {
    const first = flown.current === null;
    if (!first && flown.current === flyRequest) return;
    flown.current = flyRequest;
    engine.current?.flyTo(target.id === root.id ? null : target.id, !first);
  }, [flyRequest, target.id, root.id, layout]);

  return <div ref={hostRef} className="explore-space" data-graph-ui="true">
    {failed ? <p className="explore-library-empty">3D needs WebGL, which this browser has turned off. Tiles, Clusters and Canvas still work.</p> : null}
    {!failed && !moved ? <p className="explore-space-hint" aria-hidden="true">Drag to turn · scroll to zoom · right-drag to move · tap a name to go there</p> : null}
  </div>;
}

interface Engine {
  setScene: (layout: SpaceLayout, links: Array<{ sourceId: string; targetId: string }>, tightness: Map<string, number>) => void;
  flyTo: (sectionId: string | null, animate: boolean) => void;
  select: (noteId: string | null) => void;
  dispose: () => void;
}

type Callbacks = React.MutableRefObject<{ onFollow: (ids: string[]) => void; onOpenNote: (id: string) => void; titleOf: (id: string) => string }>;

const FOV = 50;
const CURVE_STEPS = 10;
const MAX_NOTE_TITLES = 160;

function glowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  // The same soft fall-off as the Canvas's place lights: strongest at the heart, gone at the edge.
  gradient.addColorStop(0, "rgba(255,255,255,1)"); gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient; context.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}
function dotTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff"; context.beginPath(); context.arc(32, 32, 28, 0, Math.PI * 2); context.fill();
  return new THREE.CanvasTexture(canvas);
}

function createEngine(host: HTMLDivElement, callbacks: Callbacks, onMoved: () => void): Engine {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.domElement.className = "explore-space-canvas";
  host.prepend(renderer.domElement);
  const overlay = document.createElement("div");
  overlay.className = "explore-space-labels";
  host.append(overlay);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 100000);
  const scene = new THREE.Scene();
  const controls = new OrbitControls(camera, host);
  controls.enableDamping = true; controls.dampingFactor = 0.09; controls.zoomToCursor = true; controls.screenSpacePanning = true;
  controls.rotateSpeed = 0.7; controls.zoomSpeed = 1.1;

  // Colours come from the app's CSS (theme colours, var(--…)), resolved once each.
  const probe = document.createElement("span");
  probe.style.display = "none"; host.append(probe);
  const colours = new Map<string, THREE.Color>();
  const colourOf = (value: string) => {
    let found = colours.get(value);
    if (!found) {
      probe.style.color = ""; probe.style.color = value;
      const match = getComputedStyle(probe).color.match(/[\d.]+/g);
      found = match ? new THREE.Color(+match[0] / 255, +match[1] / 255, +match[2] / 255) : new THREE.Color(0.6, 0.6, 0.65);
      colours.set(value, found);
    }
    return found;
  };
  const glow = glowTexture(), dot = dotTexture();

  let width = 1, height = 1;
  let layout: SpaceLayout = { sections: [], notes: [], radius: 100 };
  let sectionById = new Map<string, SpaceSection>(), noteById = new Map<string, SpaceNote>();
  let group = new THREE.Group();
  scene.add(group);
  const materials: { top: THREE.LineBasicMaterial[]; inner: THREE.LineBasicMaterial[]; spokes: THREE.LineBasicMaterial[]; notes: THREE.LineBasicMaterial[] } = { top: [], inner: [], spokes: [], notes: [] };
  let topRadius = 100, leafRadius = 20;
  const selectedRing = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
  selectedRing.visible = false; scene.add(selectedRing);

  /* ---------- the scene ---------- */
  const curveLines = (pairs: Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3]>, colour: THREE.Color | null, colourPerPair?: THREE.Color[]) => {
    const positions = new Float32Array(pairs.length * CURVE_STEPS * 6);
    const colourData = colourPerPair ? new Float32Array(pairs.length * CURVE_STEPS * 6) : null;
    let at = 0;
    pairs.forEach(([a, b, bend], index) => {
      const curve = new THREE.QuadraticBezierCurve3(a, bend, b);
      const points = curve.getPoints(CURVE_STEPS);
      for (let step = 0; step < CURVE_STEPS; step++) {
        for (const point of [points[step], points[step + 1]]) {
          positions[at] = point.x; positions[at + 1] = point.y; positions[at + 2] = point.z;
          if (colourData && colourPerPair) { const c = colourPerPair[index]; colourData[at] = c.r; colourData[at + 1] = c.g; colourData[at + 2] = c.b; }
          at += 3;
        }
      }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    if (colourData) geometry.setAttribute("color", new THREE.BufferAttribute(colourData, 3));
    const material = new THREE.LineBasicMaterial({ color: colour ?? 0xffffff, vertexColors: Boolean(colourData), transparent: true, opacity: 0.3, depthWrite: false });
    return { lines: new THREE.LineSegments(geometry, material), material };
  };
  const vec = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.y, p.z);

  const setScene: Engine["setScene"] = (next, links, tightness) => {
    layout = next;
    sectionById = new Map(next.sections.map((section) => [section.id, section]));
    noteById = new Map(next.notes.map((note) => [note.id, note]));
    disposeGroup(group); scene.remove(group);
    group = new THREE.Group(); scene.add(group);
    materials.top = []; materials.inner = []; materials.spokes = []; materials.notes = [];
    labels.clear(); overlay.textContent = "";
    const median = (values: number[]) => values.length ? [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] : 20;
    topRadius = median(next.sections.filter((section) => section.depth === 1).map((section) => section.radius));
    leafRadius = median(next.sections.filter((section) => section.noteIds.length).map((section) => section.radius));
    const topColour = (id: string) => colourOf(sectionById.get(id)?.color ?? "var(--muted)");

    // A faint light at each place's heart, as on the Canvas at Topics and Blocks: small and brighter when its
    // notes are closer in meaning, faint when loose. Only the places at the level you are looking at glow
    // (see updateGlows), so lights never stack into haze.
    glows = [];
    for (const section of next.sections) {
      const t = tightness.get(section.id) ?? 0.5;
      const material = new THREE.SpriteMaterial({ map: glow, color: colourOf(section.color), transparent: true, opacity: 0,
        depthWrite: false, depthTest: false, blending: THREE.NormalBlending, fog: false });
      const sprite = new THREE.Sprite(material);
      sprite.position.copy(vec(section));
      sprite.renderOrder = -1;
      const size = section.radius * 2 * (0.55 + 0.25 * t);
      sprite.scale.set(size, size, 1);
      group.add(sprite);
      glows.push({ material, section, strength: 0.08 + 0.34 * t });
    }

    // Every note as a dot in its theme's colour; hubs a little bigger.
    for (const hubs of [false, true]) {
      const list = next.notes.filter((note) => (note.parentId === null) === hubs);
      if (!list.length) continue;
      const positions = new Float32Array(list.length * 3), colourData = new Float32Array(list.length * 3);
      list.forEach((note, index) => {
        positions.set([note.x, note.y, note.z], index * 3);
        const c = topColour(note.topId).clone().lerp(new THREE.Color(1, 1, 1), 0.25);
        colourData.set([c.r, c.g, c.b], index * 3);
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute("color", new THREE.BufferAttribute(colourData, 3));
      group.add(new THREE.Points(geometry, new THREE.PointsMaterial({ size: hubs ? 6 : 4, map: dot, vertexColors: true, transparent: true, alphaTest: 0.4, sizeAttenuation: true })));
    }

    // Inside a block, each note's curve to the note it hangs off.
    const spokePairs: Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3]> = [], spokeColours: THREE.Color[] = [];
    for (const note of next.notes) {
      const parent = note.parentId ? noteById.get(note.parentId) : undefined;
      const section = sectionById.get(note.sectionId);
      if (!parent || !section) continue;
      spokePairs.push([vec(parent), vec(note), vec(bendPoint(parent, note, parent, 0.18))]);
      spokeColours.push(topColour(note.topId));
    }
    if (spokePairs.length) { const made = curveLines(spokePairs, null, spokeColours); materials.spokes.push(made.material); group.add(made.lines); }

    // Between places: curves joining places whose notes link, thicker (brighter) for more links.
    const centre = new THREE.Vector3();
    for (const depth of [1, 2]) {
      const places = next.sections.filter((section) => section.depth === depth);
      const placeLinks = canvasPlaceLinks(places.map((section) => ({ id: section.id, conversationIds: section.allIds })), links);
      for (const link of placeLinks) {
        const a = sectionById.get(link.sourceId)!, b = sectionById.get(link.targetId)!;
        const made = curveLines([[vec(a), vec(b), vec(bendPoint(a, b, centre, 0.25))]], new THREE.Color(0.66, 0.62, 0.95));
        made.material.userData.strength = Math.min(1, 0.45 + Math.log2(1 + link.count) * 0.2);
        (depth === 1 ? materials.top : materials.inner).push(made.material);
        group.add(made.lines);
      }
    }

    // Close in, the real links between notes.
    const notePairs: Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3]> = [];
    for (const link of links.slice(0, 4000)) {
      const a = noteById.get(link.sourceId), b = noteById.get(link.targetId);
      if (!a || !b || a.parentId === b.id || b.parentId === a.id) continue;
      notePairs.push([vec(a), vec(b), vec(bendPoint(a, b, centre, 0.2))]);
    }
    if (notePairs.length) { const made = curveLines(notePairs, new THREE.Color(0.75, 0.72, 0.98)); materials.notes.push(made.material); group.add(made.lines); }
    selectedNote = selectedNote && noteById.has(selectedNote) ? selectedNote : null;
    placeSelected();
    kick();
  };

  /* ---------- labels ---------- */
  const labels = new Map<string, HTMLButtonElement>();
  const labelFor = (key: string, text: string, className: string, data: Record<string, string>) => {
    let element = labels.get(key);
    if (!element) {
      element = document.createElement("button");
      element.type = "button"; element.className = className; element.textContent = text; element.tabIndex = -1;
      for (const [name, value] of Object.entries(data)) element.dataset[name] = value;
      overlay.append(element); labels.set(key, element);
    }
    return element;
  };
  const projected = new THREE.Vector3();
  const project = (p: { x: number; y: number; z: number }) => {
    projected.set(p.x, p.y, p.z).project(camera);
    return { x: (projected.x + 1) / 2 * width, y: (1 - projected.y) / 2 * height, behind: projected.z > 1 || projected.z < -1 };
  };
  const pixelsPerUnit = (p: { x: number; y: number; z: number }) => {
    const distance = camera.position.distanceTo(projected.set(p.x, p.y, p.z));
    return height / 2 / (Math.max(0.01, distance) * Math.tan(THREE.MathUtils.degToRad(FOV) / 2));
  };
  let shownNotes: Array<{ id: string; x: number; y: number }> = [];
  /** The place you flew to or are in: places outside it step back, so its own names read first. */
  let focusId: string | null = null;
  const inFocus = (section: SpaceSection | undefined) => !focusId || Boolean(section && (section.id === focusId || section.path.includes(focusId)));
  const updateLabels = () => {
    const focusDistance = camera.position.distanceTo(controls.target);
    type Candidate = { key: string; text: string; className: string; data: Record<string, string>; x: number; y: number; size: number; priority: number; alpha: number; colour?: string };
    const candidates: Candidate[] = [];
    const screenRadius = new Map<string, number>();
    for (const section of layout.sections) screenRadius.set(section.id, section.radius * pixelsPerUnit(section));
    const viewMax = Math.max(width, height);
    for (const section of layout.sections) {
      const sr = screenRadius.get(section.id)!;
      const parentId = section.path[section.path.length - 2];
      const parentSr = parentId ? screenRadius.get(parentId) ?? 0 : Infinity;
      // A place is named once its parent is open enough to tell its places apart, and until you are inside it.
      if (sr < 12 || sr > viewMax * 1.1 || (parentId && parentSr < 220)) continue;
      // Once its notes are titled, a block's name steps back.
      if (section.noteIds.length && sr > 170 && section.depth > 1) continue;
      const inside = inFocus(section);
      if (!inside && section.depth > 1) continue;
      const point = project(section);
      if (point.behind || point.x < -80 || point.y < -40 || point.x > width + 80 || point.y > height + 40) continue;
      const size = Math.round(Math.min(30, Math.max(12, (section.depth === 1 ? 11 : 10) + Math.log2(section.count + 1) * (section.depth === 1 ? 2.6 : 1.8))));
      const distance = camera.position.distanceTo(vec(section));
      candidates.push({ key: `s:${section.id}`, text: section.label, className: `explore-space-name is-depth-${Math.min(section.depth, 3)}`, data: { section: section.id },
        x: point.x, y: point.y, size, priority: (inside ? 1000 : 0) + sr, alpha: Math.max(0.4, Math.min(1, 1.5 - 0.5 * distance / focusDistance)) * (inside ? 1 : 0.45), colour: section.color });
    }
    // Close to a block, every note gets its title, nearest first.
    const notes: Array<{ note: SpaceNote; x: number; y: number; distance: number }> = [];
    shownNotes = [];
    for (const note of layout.notes) {
      const point = project(note);
      if (point.behind || point.x < -20 || point.y < -20 || point.x > width + 20 || point.y > height + 20) continue;
      shownNotes.push({ id: note.id, x: point.x, y: point.y });
      if ((screenRadius.get(note.sectionId) ?? 0) < 150 || !inFocus(sectionById.get(note.sectionId))) continue;
      notes.push({ note, x: point.x, y: point.y, distance: camera.position.distanceTo(vec(note)) });
    }
    notes.sort((a, b) => a.distance - b.distance);
    for (const { note, x, y, distance } of notes.slice(0, MAX_NOTE_TITLES)) {
      candidates.push({ key: `n:${note.id}`, text: callbacks.current.titleOf(note.id), className: `explore-space-title${note.parentId === null ? " is-hub" : ""}`, data: { note: note.id },
        x, y: y + 12, size: note.parentId === null ? 14 : 12.5, priority: (note.parentId === null ? 600 : 500) - distance / focusDistance * 100,
        alpha: Math.max(0.45, Math.min(1, 1.6 - 0.6 * distance / focusDistance)) });
    }
    if (hovered && !candidates.some((candidate) => candidate.key === `n:${hovered}`)) {
      const note = noteById.get(hovered), point = note && project(note);
      if (note && point && !point.behind) candidates.push({ key: `n:${note.id}`, text: callbacks.current.titleOf(note.id), className: "explore-space-title", data: { note: note.id }, x: point.x, y: point.y + 12, size: 12.5, priority: 5000, alpha: 1 });
    }
    candidates.sort((a, b) => b.priority - a.priority);
    const taken: Array<{ left: number; top: number; right: number; bottom: number }> = [];
    const visible = new Set<string>();
    for (const candidate of candidates) {
      // Long names wrap to two lines at most (see .explore-space-labels), so their box is narrower and taller.
      const oneLine = candidate.text.length * candidate.size * 0.56 + 8, wrapAt = candidate.size * 15;
      const halfWidth = Math.min(oneLine, wrapAt) / 2, halfHeight = candidate.size * (oneLine > wrapAt ? 1.25 : 0.65);
      const box = { left: candidate.x - halfWidth, right: candidate.x + halfWidth, top: candidate.y - halfHeight, bottom: candidate.y + halfHeight };
      if (taken.some((other) => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top)) continue;
      taken.push(box); visible.add(candidate.key);
      const element = labelFor(candidate.key, candidate.text, candidate.className, candidate.data);
      element.style.transform = `translate(${candidate.x.toFixed(1)}px, ${candidate.y.toFixed(1)}px) translate(-50%, -50%)`;
      element.style.fontSize = `${candidate.size}px`;
      element.style.opacity = candidate.alpha.toFixed(2);
      if (candidate.colour) element.style.setProperty("--section", candidate.colour);
      element.hidden = false; element.tabIndex = 0;
      element.classList.toggle("is-selected", candidate.data.note === selectedNote);
    }
    for (const [key, element] of labels) if (!visible.has(key)) {
      if (key.startsWith("n:") && labels.size > 600) { element.remove(); labels.delete(key); continue; }
      element.hidden = true; element.tabIndex = -1;
    }
  };

  /* ---------- place lights that hand over as you zoom ---------- */
  let glows: Array<{ material: THREE.SpriteMaterial; section: SpaceSection; strength: number }> = [];
  const updateGlows = () => {
    for (const { material, section, strength } of glows) {
      const sr = section.radius * pixelsPerUnit(section);
      // In as a place becomes big enough to see; out once the places inside it take over (a block keeps
      // its light until its notes are titled).
      const fadeIn = fade((sr - 6) / 24);
      const fadeOut = section.noteIds.length ? fade((400 - sr) / 220) : fade((300 - sr) / 120);
      const parentId = section.path[section.path.length - 2];
      const parent = parentId ? sectionById.get(parentId) : undefined;
      const parentOpen = parent ? fade((parent.radius * pixelsPerUnit(parent) - 180) / 120) : 1;
      material.opacity = strength * fadeIn * fadeOut * parentOpen;
      material.visible = material.opacity > 0.004;
    }
  };

  /* ---------- lines that come and go with zoom ---------- */
  const fade = (value: number) => Math.max(0, Math.min(1, value));
  const updateLines = () => {
    const distance = camera.position.distanceTo(controls.target);
    const far = fade((distance - topRadius * 2.2) / (topRadius * 2.5));
    const middle = fade((distance - leafRadius * 4) / (leafRadius * 4)) * fade((topRadius * 7 - distance) / (topRadius * 3));
    const near = fade((leafRadius * 14 - distance) / (leafRadius * 8));
    for (const material of materials.top) material.opacity = 0.42 * far * (material.userData.strength ?? 1);
    for (const material of materials.inner) material.opacity = 0.36 * middle * (material.userData.strength ?? 1);
    for (const material of materials.spokes) material.opacity = 0.05 + 0.5 * near;
    for (const material of materials.notes) material.opacity = 0.32 * near;
    for (const material of [...materials.top, ...materials.inner, ...materials.notes]) material.visible = material.opacity > 0.01;
  };

  /* ---------- camera ---------- */
  const fitDistance = (radius: number) => {
    const vertical = THREE.MathUtils.degToRad(FOV) / 2, horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
    return radius / Math.sin(Math.min(vertical, horizontal)) * 1.04;
  };
  let flight: { from: THREE.Vector3; to: THREE.Vector3; fromDistance: number; toDistance: number; start: number; duration: number } | null = null;
  const flyTo: Engine["flyTo"] = (sectionId, animate) => {
    const section = sectionId ? sectionById.get(sectionId) : undefined;
    focusId = section?.id ?? null;
    const to = section ? vec(section) : new THREE.Vector3();
    // Balls packed in a ball leave room at the edge, so fit a little inside the outer radius.
    const toDistance = fitDistance((section ? section.radius : layout.radius) * 0.8);
    controls.maxDistance = fitDistance(layout.radius) * 3;
    controls.minDistance = NOTE_SPACING * 1.5;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!animate || reduce || camera.position.lengthSq() === 0) {
      if (camera.position.lengthSq() === 0) camera.position.set(0, toDistance * 0.35, toDistance);
      const direction = camera.position.clone().sub(controls.target).normalize();
      controls.target.copy(to); camera.position.copy(to).addScaledVector(direction, toDistance);
      flight = null; kick(); return;
    }
    flight = { from: controls.target.clone(), to, fromDistance: camera.position.distanceTo(controls.target), toDistance, start: performance.now(), duration: 750 };
    kick();
  };
  const stepFlight = () => {
    if (!flight) return false;
    const t = Math.min(1, (performance.now() - flight.start) / flight.duration);
    const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    const direction = camera.position.clone().sub(controls.target).normalize();
    controls.target.lerpVectors(flight.from, flight.to, eased);
    // Out a little then in: the distance follows a gentle arc in log space.
    const distance = Math.exp(Math.log(flight.fromDistance) * (1 - eased) + Math.log(flight.toDistance) * eased);
    camera.position.copy(controls.target).addScaledVector(direction, distance);
    if (t >= 1) flight = null;
    return true;
  };

  /* ---------- where you are, for the breadcrumbs ---------- */
  let userMoved = false;
  const follow = () => {
    const distance = camera.position.distanceTo(controls.target);
    let best: SpaceSection | null = null;
    for (const section of layout.sections) {
      if (controls.target.distanceTo(vec(section)) > section.radius) continue;
      if (section.radius < distance * 0.25) continue;
      if (!best || section.depth > best.depth) best = section;
    }
    focusId = best?.id ?? null;
    kick();
    callbacks.current.onFollow(best ? best.path : []);
  };

  /* ---------- selection and hover ---------- */
  let selectedNote: string | null = null, hovered: string | null = null;
  const placeSelected = () => {
    const note = selectedNote ? noteById.get(selectedNote) : undefined;
    selectedRing.visible = Boolean(note);
    if (note) { selectedRing.position.set(note.x, note.y, note.z); selectedRing.scale.set(9, 9, 1); }
  };
  const nearestNote = (x: number, y: number, reach = 14) => {
    let best: string | null = null, distance = reach * reach;
    for (const note of shownNotes) { const d = (note.x - x) ** 2 + (note.y - y) ** 2; if (d < distance) { distance = d; best = note.id; } }
    return best;
  };

  /* ---------- frames, on demand ---------- */
  let frame = 0, extra = 0;
  const tick = () => {
    frame = 0;
    const flying = stepFlight();
    const damping = controls.update();
    camera.near = Math.max(0.5, camera.position.distanceTo(controls.target) / 200);
    camera.updateProjectionMatrix();
    updateLines();
    updateGlows();
    renderer.render(scene, camera);
    updateLabels();
    if (flying || damping || extra-- > 0) frame = requestAnimationFrame(tick);
    else if (userMoved) { userMoved = false; follow(); }
  };
  function kick() { extra = Math.max(extra, 2); if (!frame) frame = requestAnimationFrame(tick); }
  controls.addEventListener("change", kick);
  controls.addEventListener("start", () => { flight = null; userMoved = true; onMoved(); });

  // A tap (not a drag) on a name flies there; on a dot or a note's title opens the note.
  let down: { x: number; y: number; target: EventTarget | null } | null = null;
  const onPointerDown = (event: PointerEvent) => { down = { x: event.clientX, y: event.clientY, target: event.target }; };
  const onPointerUp = (event: PointerEvent) => {
    if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) { down = null; return; }
    const element = down.target instanceof Element ? down.target.closest<HTMLElement>("[data-section], [data-note]") : null;
    down = null;
    const rect = host.getBoundingClientRect();
    if (element) activate(element.dataset.section ?? null, element.dataset.note ?? null);
    else activate(null, nearestNote(event.clientX - rect.left, event.clientY - rect.top));
  };
  const activate = (sectionId: string | null, noteId: string | null) => {
    if (noteId) { callbacks.current.onOpenNote(noteId); return; }
    const section = sectionId ? sectionById.get(sectionId) : undefined;
    if (section) { flyTo(section.id, true); callbacks.current.onFollow(section.path); onMoved(); }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const element = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-section], [data-note]") : null;
    if (!element) return;
    event.preventDefault();
    activate(element.dataset.section ?? null, element.dataset.note ?? null);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (event.buttons) return;
    const rect = host.getBoundingClientRect();
    // Over a place's name, the name wins: no note title pops up on top of it.
    const overName = event.target instanceof Element && event.target.closest("[data-section]");
    const next = overName ? null : nearestNote(event.clientX - rect.left, event.clientY - rect.top);
    host.style.cursor = next ? "pointer" : "";
    if (next !== hovered) { hovered = next; kick(); }
  };
  host.addEventListener("pointerdown", onPointerDown, true);
  host.addEventListener("pointerup", onPointerUp, true);
  host.addEventListener("pointermove", onPointerMove);
  host.addEventListener("keydown", onKeyDown);

  const resize = () => {
    width = Math.max(1, host.clientWidth); height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height; camera.updateProjectionMatrix();
    kick();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host); resize();

  return {
    setScene, flyTo,
    select: (noteId) => { selectedNote = noteId && noteById.has(noteId) ? noteId : null; placeSelected(); kick(); },
    dispose: () => {
      cancelAnimationFrame(frame); observer.disconnect(); controls.dispose();
      host.removeEventListener("pointerdown", onPointerDown, true); host.removeEventListener("pointerup", onPointerUp, true);
      host.removeEventListener("pointermove", onPointerMove); host.removeEventListener("keydown", onKeyDown);
      disposeGroup(group); glow.dispose(); dot.dispose(); (selectedRing.material as THREE.Material).dispose();
      renderer.dispose(); renderer.domElement.remove(); overlay.remove(); probe.remove();
    },
  };
}

function disposeGroup(group: THREE.Group) {
  group.traverse((object) => {
    const item = object as THREE.Mesh;
    item.geometry?.dispose();
    const material = item.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(material)) material.forEach((one) => one.dispose()); else material?.dispose();
  });
}
