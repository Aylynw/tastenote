# Tastenote

A macOS app for collecting motion-design references on an infinite canvas. You mark each reference with a like or a dislike and a one-line reason. Claude can then read the boards through a local MCP server.

- **Cards:** videos (with frame scrubbing), images, PSD and AI files (previewed through Quick Look), links, sticky notes, text, shapes, pen strokes, emoji and comments, joined with arrows and grouped in frames.
- **Likes, dislikes and reasons:** each card has a like, a dislike and a reason. A "Without a reason" queue walks you through the cards that still lack one.
- **Inbox:** files dropped into the iCloud Drive folder `Tastenote Inbox` show up on the canvas, ready to place. [docs/ios-shortcut.md](docs/ios-shortcut.md) builds an iPhone share-sheet shortcut that sends there.
- **Plain files:** everything is saved under `~/Assets/References/<board>/`. The original files stay as they are. Each one gets a `.md` beside it with the verdict, reason and source, and the board layout goes in `board.json`.
- **MCP:** a read-only stdio server with the tools `list_boards`, `get_board`, `get_reference`, `search_references` and `get_taste`. The app's MCP button gives you the line to paste into Claude Code or Claude Desktop.

## Install

Download the `.dmg` from [Releases](../../releases). It is built for Apple silicon.

The app is not signed with an Apple Developer ID. On first launch, macOS blocks it. To open it:

- Control-click the app and choose Open, or
- allow it in System Settings → Privacy & Security.

The MCP server runs on Node.js, which must be installed separately.

## Build from source

Requirements: macOS, Node.js, Rust (stable) and the [Tauri 2 prerequisites](https://tauri.app/start/prerequisites/).

```bash
npm install
npm run build:mcp
npm run tauri dev      # run
npm run tauri build    # .app and .dmg in src-tauri/target/release/bundle/
npm test               # unit tests
```

## Keys on the board

| Action | Keys |
| --- | --- |
| Move the board | two-finger scroll, Space+drag, or the Hand tool (H) |
| Zoom | pinch, or ⌘+scroll |
| Select with a box | drag on empty canvas (three-finger drag on a trackpad) |
| Undo, redo | ⌘Z, ⇧⌘Z |
| Duplicate | ⌘D |
| Search | ⌘K |
| Frame the selection | ⌥⌘G |

## Licence

[MIT](LICENSE)
