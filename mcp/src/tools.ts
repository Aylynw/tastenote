// Tool names and descriptions, shared with the app so both show the same text. No dependencies.
export const TOOLS: { name: string; description: string }[] = [
  { name: "list_boards", description: "List every board in the Tastenote References folder with its card count and how many cards are liked, disliked or lack a reason." },
  { name: "get_board", description: "Get all cards of one board (with linked cards and the indices of memos wired to them) plus its frames and memos (with the files each memo connects to)." },
  { name: "get_reference", description: "Get one card with its raw markdown, and optionally a downscaled preview image of it." },
  { name: "get_taste", description: "Summarize the reasons behind liked and disliked cards, for one board or all boards, and count cards that have no reason." },
  { name: "search_references", description: "Find cards across all boards whose file name, reason, note or source contains the query, optionally only liked or disliked ones." },
];
