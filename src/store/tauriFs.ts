import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { AppState, BoardFs, Entry, Imported } from "./fs";

export function tauriFs(root: string): BoardFs {
  return {
    list: (rel) => invoke<Entry[]>("list_dir", { rel }),
    readText: (rel) => invoke<string | null>("read_text", { rel }),
    writeText: (rel, text) => invoke<void>("write_text", { rel, text }),
    async copyUrl(url, rel) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`fetch ${url}: ${res.status}`);
      const bytes = Array.from(new Uint8Array(await res.arrayBuffer()));
      await invoke<void>("write_bytes", { rel, bytes });
    },
    importFile: (board, path) => invoke<Imported>("import_file", { board, path }),
    importBytes: (board, name, bytes) => invoke<Imported>("import_bytes", { board, name, bytes: Array.from(bytes) }),
    savePastedImage: (board, which) => invoke<Imported>("save_pasteboard_image", { board, which }),
    makePreview: (board, file) => invoke<boolean>("make_preview", { board, file }),
    psdSize: (board, file) => invoke<[number, number] | null>("psd_size", { board, file }),
    async readRange(rel, offset, length) {
      return new Uint8Array(await invoke<number[]>("read_range", { rel, offset, length }));
    },
    rename: (from, to) => invoke<void>("rename_path", { from, to }),
    renameBoard: (from, to) => invoke<void>("rename_board", { from, to }),
    trashBoard: (name) => invoke<void>("trash_board", { name }),
    fileUrl: (rel) => convertFileSrc(`${root}/${rel}`),
    async readState() {
      try {
        const text = await invoke<string | null>("app_state_read");
        const v = text ? JSON.parse(text) : {};
        return v && typeof v === "object" && !Array.isArray(v) ? (v as AppState) : {};
      } catch {
        return {};
      }
    },
    writeState: (s) => invoke<void>("app_state_write", { text: JSON.stringify(s) }),
  };
}
