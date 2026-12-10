export function boardRowState(id: string, openId: string): "open" | "closed" {
  return id === openId ? "open" : "closed";
}

export const trashTitle = (name: string) => `Move “${name}” to the Trash?`;

export function trashBody(cards: number, files: number): string {
  const n = (k: number, one: string) => `${k} ${k === 1 ? one : `${one}s`}`;
  return `${n(cards, "card")} and ${n(files, "file")}. You can put it back from the Trash in Finder.`;
}

export function renameErrorText(e: "empty" | "exists" | "missing"): string {
  return e === "missing" ? "That board is no longer on disk." : createErrorText(e);
}

export function createErrorText(e: "empty" | "exists"): string {
  return e === "exists" ? "A board with that name already exists." : "Name the board.";
}
