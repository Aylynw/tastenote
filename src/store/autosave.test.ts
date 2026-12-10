import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSaver, flushWithin } from "./useAutosave";

/** A save that stays open until `finish()` is called. */
function slowSave() {
  const calls: (() => void)[] = [];
  const save = vi.fn(() => new Promise<void>((r) => calls.push(r)));
  const finish = async () => {
    calls.shift()?.();
    await vi.advanceTimersByTimeAsync(0);
  };
  return { save, finish };
}

describe("createSaver", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("saves once, 500ms after the last of three schedules", async () => {
    const save = vi.fn(async () => {});
    const s = createSaver(save);
    s.schedule();
    await vi.advanceTimersByTimeAsync(200);
    s.schedule();
    await vi.advanceTimersByTimeAsync(200);
    s.schedule();
    await vi.advanceTimersByTimeAsync(499);
    expect(save).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("flush saves at once and clears the pending timer", async () => {
    const save = vi.fn(async () => {});
    const s = createSaver(save);
    s.schedule();
    await s.flush();
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("flush with nothing scheduled does not save", async () => {
    const save = vi.fn(async () => {});
    await createSaver(save).flush();
    expect(save).toHaveBeenCalledTimes(0);
  });

  it("a schedule during a save runs one more save after it", async () => {
    const { save, finish } = slowSave();
    const s = createSaver(save);
    s.schedule();
    await vi.advanceTimersByTimeAsync(500);
    expect(save).toHaveBeenCalledTimes(1);
    s.schedule();
    await vi.advanceTimersByTimeAsync(500);
    // The first save is still open: the second must wait, never interleave.
    expect(save).toHaveBeenCalledTimes(1);
    await finish();
    expect(save).toHaveBeenCalledTimes(2);
    await finish();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("flush during a save waits for it and the save it owes", async () => {
    const { save, finish } = slowSave();
    const s = createSaver(save);
    s.schedule();
    await vi.advanceTimersByTimeAsync(500);
    s.schedule();
    let done = false;
    const f = s.flush().then(() => (done = true));
    await finish();
    expect(save).toHaveBeenCalledTimes(2);
    expect(done).toBe(false);
    await finish();
    await f;
    expect(done).toBe(true);
  });

  it("cancel drops the pending save", async () => {
    const save = vi.fn(async () => {});
    const s = createSaver(save);
    s.schedule();
    s.cancel();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(0);
  });

  it("flush saves again after a timer save failed", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = true;
    const save = vi.fn(async () => {
      if (fail) throw new Error("disk");
    });
    const s = createSaver(save);
    s.schedule();
    await vi.advanceTimersByTimeAsync(500);
    expect(save).toHaveBeenCalledTimes(1);
    expect(err).toHaveBeenCalled();
    fail = false;
    await s.flush();
    expect(save).toHaveBeenCalledTimes(2);
    // Once it went through, nothing is owed.
    await s.flush();
    expect(save).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });

  it("a failed flush rejects and is retried by the next flush", async () => {
    let fail = true;
    const save = vi.fn(async () => {
      if (fail) throw new Error("disk");
    });
    const s = createSaver(save);
    s.schedule();
    await expect(s.flush()).rejects.toThrow("disk");
    await expect(s.flush()).rejects.toThrow("disk");
    fail = false;
    await s.flush();
    expect(save).toHaveBeenCalledTimes(3);
  });

  it("uses injected timers", () => {
    const set = vi.fn(() => 7 as unknown as ReturnType<typeof setTimeout>);
    const clear = vi.fn();
    const s = createSaver(async () => {}, 300, { set, clear });
    s.schedule();
    expect(set).toHaveBeenCalledWith(expect.any(Function), 300);
    s.schedule();
    expect(clear).toHaveBeenCalledWith(7);
  });
});

describe("save status", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reports a failed save, and clears it after the next save that goes through", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = true;
    const status = vi.fn();
    const s = createSaver(async () => {
      if (fail) throw new Error("disk");
    }, 500, undefined, status);
    s.schedule();
    await vi.advanceTimersByTimeAsync(500);
    expect(status).toHaveBeenLastCalledWith(true);
    fail = false;
    s.schedule();
    await vi.advanceTimersByTimeAsync(500);
    expect(status).toHaveBeenLastCalledWith(false);
    err.mockRestore();
  });
});

describe("flushWithin", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("is true when the flush finishes in time", async () => {
    await expect(flushWithin(async () => {}, 3000)).resolves.toBe(true);
    await expect(flushWithin(null, 3000)).resolves.toBe(true);
  });

  it("is false when the flush fails", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(flushWithin(() => Promise.reject(new Error("disk")), 3000)).resolves.toBe(false);
    err.mockRestore();
  });

  it("is false when the flush takes longer than the limit", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const p = flushWithin(() => new Promise<void>(() => {}), 3000);
    let done: boolean | undefined;
    void p.then((v) => (done = v));
    await vi.advanceTimersByTimeAsync(2999);
    expect(done).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(false);
    err.mockRestore();
  });
});
