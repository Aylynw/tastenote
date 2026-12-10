const PATHS = {
  select: "M5 3.5l13.5 6.8-6 1.7-1.8 6z",
  hand: "M8 13V6.5a1.5 1.5 0 013 0V11M11 11V4.8a1.5 1.5 0 013 0V11M14 11V6.3a1.5 1.5 0 013 0V14c0 3.9-2.6 6.5-6 6.5-2.4 0-3.9-1.1-5.3-3.3l-2-3.3a1.4 1.4 0 012.3-1.6L8 14",
  text: "M5 5h14M12 5v14M9 19h6",
  frame: "M8 3v18M16 3v18M3 8h18M3 16h18",
  memo: "M4 4h16v10l-6 6H4zM14 20v-6h6",
  pen: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  connector: "M3 18h6a3 3 0 003-3V9a3 3 0 013-3h5M17.5 3.5L20 6l-2.5 2.5",
  shape: "M4.5 4.5h15v15h-15z",
  emoji: "M12 3a9 9 0 100 18 9 9 0 000-18zM8.3 14.3c1 1.4 2.3 2.1 3.7 2.1s2.7-.7 3.7-2.1M9 9.3v1.2M15 9.3v1.2",
  comment: "M4 5h16v11h-9.5L5 20v-4H4z",
  sidebar: "M3.5 5h17v14h-17zM9 5v14",
  sidebarR: "M3.5 5h17v14h-17zM15 5v14",
  back: "M14.5 5.5L8 12l6.5 6.5",
  fwd: "M9.5 5.5L16 12l-6.5 6.5",
  share: "M12 3.5v11M8 7.5l4-4 4 4M5 11v8.5h14V11",
  mcp: "M9 3.5v4M15 3.5v4M6.5 7.5h11v4a5.5 5.5 0 01-11 0zM12 17v3.5",
  plus: "M12 5v14M5 12h14",
  search: "M10.5 4a6.5 6.5 0 110 13 6.5 6.5 0 010-13zM15.5 15.5L20 20",
  check: "M5 12.5l4.5 4.5L19 7.5",
  chev: "M6.5 9.5L12 15l5.5-5.5",
  more: "M6 12h.01M12 12h.01M18 12h.01",
  crop: "M7 3v14h14M3 7h14v14",
  link: "M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1",
  inbox: "M3.5 13.5l2.5-8h12l2.5 8v5h-17zM3.5 13.5h5l1 2h5l1-2h5",
  like: "M12 20s-7.5-4.4-7.5-10A4.3 4.3 0 0112 7.3 4.3 4.3 0 0119.5 10c0 5.6-7.5 10-7.5 10z",
  // Thumbs-down, not an X: an X reads as close or delete (surface.html, V.icons.dislike).
  dislike: "M16.5 3.5h3.5v10h-3.5M16.5 13.5l-3.6 6.6a1.9 1.9 0 01-3.5-1.4l.9-3.7H5.4a1.9 1.9 0 01-1.9-2.2l1.2-6.2a1.9 1.9 0 011.9-1.6h9.9z",
  caretR: "M9.5 6.5L15 12l-5.5 5.5",
  video: "M3.5 5.5h17v13h-17zM10 9v6l5-3z",
  image: "M3.5 5.5h17v13h-17zM3.5 15.5l5-4.5 4 3.5 3-2.5 4.5 3.5M15.5 9.2h.01",
  file: "M6 3.5h8l4 4v13H6zM14 3.5v4h4",
  board: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  return (
    <svg className={`ic ${className}`.trim()} viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
