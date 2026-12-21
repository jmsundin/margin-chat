/**
 * Small line icons for the document header's + menu and ⋯ menu, so each action can be told apart
 * at a glance without reading its name. Drawn at 16 px in currentColor.
 */
type IconProps = { size?: number };
const PATHS = {
  document: "M4 2.5h5.5l2.5 2.5v8.5H4zM9.5 2.5V5H12",
  board: "M2.5 2.5h11v11h-11zM5 10.5l2-2.5 2 2 2.5-3.5",
  roadmap: "M3.5 12.5a1.2 1.2 0 1 0 0 .01M8 8a1.2 1.2 0 1 0 0 .01M12.5 3.5a1.2 1.2 0 1 0 0 .01M4.5 11.5l2.6-2.6M9 7l2.6-2.6",
  lesson: "M2.5 3.5h4a2 2 0 0 1 2 2v7.5a1.5 1.5 0 0 0-1.5-1.5h-4.5zM13.5 3.5h-4a2 2 0 0 0-1 .3M13.5 3.5v8h-4.5",
  upload: "M8 10.5V2.5M5 5.5l3-3 3 3M2.5 10.5v3h11v-3",
  plus: "M8 3v10M3 8h10",
  speaker: "M2.5 6v4h2.5l3.5 3V3L5 6zM11 5.5a3.5 3.5 0 0 1 0 5",
  map: "M4 4.5a1.5 1.5 0 1 0 0 .01M12 5.5a1.5 1.5 0 1 0 0 .01M6.5 12a1.5 1.5 0 1 0 0 .01M5.4 4.8l5.1.6M4.6 5.9l1.4 4.7M11 6.7l-3.4 4.2",
  history: "M2.5 8a5.5 5.5 0 1 0 1.8-4.1L2.5 5.5M2.5 2.5v3h3M8 5v3l2 1.3",
  fullScreen: "M2.5 6V2.5H6M13.5 6V2.5H10M2.5 10v3.5H6M13.5 10v3.5H10",
  exitFullScreen: "M6 2.5V6H2.5M10 2.5V6h3.5M6 13.5V10H2.5M10 13.5V10h3.5",
  pin: "M6 2.5h4M7 2.5v4L4.5 9h7L9 6.5v-4M8 9v4.5",
  rename: "M10.5 2.5l3 3-7.5 7.5H3v-3zM9 4l3 3",
  minimize: "M3 12.5h10",
  close: "M4 4l8 8M12 4l-8 8",
  restore: "M3 5.5h10v7H3zM3 8h10",
  ask: "M8 2.5l1.3 3.2 3.2 1.3-3.2 1.3L8 11.5 6.7 8.3 3.5 7l3.2-1.3zM12.5 11l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z",
  beside: "M2.5 3.5h11v9h-11zM8 3.5v9",
  folder: "M2.5 4.5h4l1.5 1.5h5.5v6.5h-11z",
  space: "M8 2.5l5.5 3-5.5 3-5.5-3zM2.5 8.5l5.5 3 5.5-3M2.5 11l5.5 3 5.5-3",
  group: "M2.5 3h5.5l5.5 5.5-5 5L3 8zM5.5 5.5a.6.6 0 1 0 0 .01",
  trash: "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9M7 7v4M9 7v4",
  cards: "M2.5 5h9v7.5h-9zM4.5 3h9v7.5",
  more: "M6 4l4 4-4 4",
  globe: "M8 2.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11M2.5 8h11M8 2.5c-1.8 1.6-2.6 3.4-2.6 5.5s.8 3.9 2.6 5.5M8 2.5c1.8 1.6 2.6 3.4 2.6 5.5s-.8 3.9-2.6 5.5",
} as const;
export type MenuIconName = keyof typeof PATHS;

export function MenuIcon({ name, size = 16 }: IconProps & { name: MenuIconName }) {
  return <svg className={`menu-icon is-${name}`} width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor"
    strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}
