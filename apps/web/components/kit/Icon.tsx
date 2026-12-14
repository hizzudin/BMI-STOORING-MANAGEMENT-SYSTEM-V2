// One outline icon set in one stroke weight (ui.md 7.5 Icon, DEC-82). Drawn for this app; never copied from the artboards.
const PATHS = {
  dashboard: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
  spk: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  breakdown: 'M12 3l9 16H3zM12 10v4M12 17v.5',
  schedule: 'M5 5h14v15H5zM5 9h14M9 3v4M15 3v4',
  approvals: 'M5 12l4 4 10-10',
  inventory: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  vehicles: 'M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-.1M17 19a2 2 0 1 0 0-.1',
  documents: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7',
  invoices: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  customers:
    'M8 11a3 3 0 1 0 0-.1M3 20c0-3 2.5-5 5-5s5 2 5 5M16 11a3 3 0 1 0 0-.1M14 15c3 0 6 2 6 5',
  reports: 'M5 20V10M11 20V4M17 20v-7',
  settings:
    'M12 9a3 3 0 1 0 0 .1M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2',
  users: 'M9 11a4 4 0 1 0 0-.1M2 21c0-4 3-7 7-7s7 3 7 7M17 7a3 3 0 0 1 0 6M22 21c0-3-2-5-4-6',
  audit: 'M12 8v5l3 2M12 3a9 9 0 1 0 .1 0',
  setup: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  expand: 'M9 6l6 6-6 6',
  back: 'M15 6l-6 6 6 6M9 12h11',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  wrench: 'M15 4a5 5 0 0 0-5 7L4 17l3 3 6-6a5 5 0 0 0 7-5l-3 3-3-1-1-3z',
  tyre: 'M12 3a9 9 0 1 0 .1 0M12 8a4 4 0 1 0 .1 0',
  clock: 'M12 3a9 9 0 1 0 .1 0M12 7v5l3 2',
  alert: 'M12 3l9 16H3zM12 9v5M12 17v.5',
  route: 'M6 19a2 2 0 1 0 0-.1M18 7a2 2 0 1 0 0-.1M8 19h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7',
  cart: 'M3 4h2l2 11h11l2-8H6M9 20a1 1 0 1 0 0-.1M17 20a1 1 0 1 0 0-.1',
  box: 'M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10',
  download: 'M12 3v12M7 10l5 5 5-5M5 20h14',
  camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 17a3.5 3.5 0 1 0 0-.1',
  check: 'M5 12l5 5 9-10',
  upload: 'M12 16V4M7 9l5-5 5 5M5 20h14',
  eye: 'M2 12c2.5-4.5 6-7 10-7s7.5 2.5 10 7c-2.5 4.5-6 7-10 7s-7.5-2.5-10-7zM12 15a3 3 0 1 0 0-.1',
  previous: 'M15 6l-6 6 6 6',
  next: 'M9 6l6 6-6 6',
  minus: 'M5 12h14',
  // TASK-204: Start work and Resume (play), Pause (pause), as on the step artboards.
  play: 'M8 5v14l11-7z',
  pause: 'M8 5v14M16 5v14',
  // TASK-207: the generic module icon (DEC-159), Move step up and down, the drag handle.
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  swap: 'M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  print: 'M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z',
  // TASK-304: the rack of a part on the stock card.
  pin: 'M12 21c-4-5-6-8-6-11a6 6 0 0 1 12 0c0 3-2 6-6 11zM14 10a2 2 0 1 1-4 0a2 2 0 1 1 4 0',
  grip: 'M9 6v.5M15 6v.5M9 12v.5M15 12v.5M9 18v.5M15 18v.5',
} as const;

export type IconName = keyof typeof PATHS;

/** DEC-159: a registry row's icon is data; a name the kit does not draw reads as no icon. */
export const isIconName = (name: string | null): name is IconName =>
  name !== null && Object.hasOwn(PATHS, name);

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
