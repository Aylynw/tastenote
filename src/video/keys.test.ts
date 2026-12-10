import { describe, expect, it } from "vitest";
import type { KeyLike } from "../board/uiState";
import { videoKey } from "./keys";

describe("videoKey", () => {
  const sel = { id: "m1", play: "blob:x" };
  it("maps Space, comma and period on a selected video card", () => {
    expect(videoKey({ key: " ", code: "Space" } as KeyLike, sel)).toBe("toggle");
    expect(videoKey({ key: "ㅡ", code: "Period" } as KeyLike, sel)).toBe("next");
    expect(videoKey({ key: ",", code: "Comma" } as KeyLike, sel)).toBe("prev");
  });
  it("ignores typing targets, repeats, cards without play and modifiers", () => {
    expect(videoKey({ key: " ", code: "Space", target: { tagName: "TEXTAREA" } } as KeyLike, sel)).toBeNull();
    expect(videoKey({ key: " ", code: "Space", repeat: true } as KeyLike, sel)).toBeNull();
    expect(videoKey({ key: " ", code: "Space" } as KeyLike, { id: "m2" })).toBeNull();
    expect(videoKey({ key: ".", code: "Period", metaKey: true } as KeyLike, sel)).toBeNull();
  });
  it("ignores every playback key while typing in a text field", () => {
    const ta = { tagName: "TEXTAREA" };
    expect(videoKey({ key: ",", code: "Comma", target: ta } as KeyLike, sel)).toBeNull();
    expect(videoKey({ key: ".", code: "Period", target: ta } as KeyLike, sel)).toBeNull();
  });
  it("leaves Space to a focused button but still steps frames", () => {
    expect(videoKey({ key: " ", code: "Space", target: { tagName: "BUTTON" } } as KeyLike, sel)).toBeNull();
    expect(videoKey({ key: ".", code: "Period", target: { tagName: "BUTTON" } } as KeyLike, sel)).toBe("next");
  });
  it("ignores keys while composing and with nothing selected", () => {
    expect(videoKey({ key: ".", code: "Period", isComposing: true } as KeyLike, sel)).toBeNull();
    expect(videoKey({ key: " ", code: "Space" } as KeyLike, null)).toBeNull();
  });
  it("falls back to key when code is missing", () => {
    expect(videoKey({ key: "." } as KeyLike, sel)).toBe("next");
  });
});
