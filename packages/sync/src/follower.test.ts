import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncStatus } from "./engine";
import { HubFollower } from "./follower";

const status = (state: SyncStatus["state"], extra: Partial<SyncStatus> = {}): SyncStatus => ({
  state,
  live: false,
  rejected: [],
  ...extra,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function follower(results: (string | null)[]) {
  const found: string[] = [];
  const searching: boolean[] = [];
  const search = vi.fn(async () => results.shift() ?? null);
  const follow = new HubFollower<string>({
    search,
    onFound: (url) => found.push(url),
    onSearching: (now) => searching.push(now),
  });
  return { follow, search, found, searching };
}

describe("HubFollower", () => {
  it("looks for the hub once it has been unreachable for a while, then follows it", async () => {
    const { follow, search, found, searching } = follower(["http://10.0.0.9:8080"]);
    follow.update(status("syncing"));
    follow.update(status("offline"));
    // More failures don't start more searches.
    follow.update(status("offline"));
    await vi.advanceTimersByTimeAsync(4999);
    expect(search).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(search).toHaveBeenCalledTimes(1);
    expect(found).toEqual(["http://10.0.0.9:8080"]);
    expect(searching).toEqual([true, false]);
  });

  it("keeps looking every 20 s while the hub stays lost", async () => {
    const { follow, search, found } = follower([null, null, "http://10.0.0.9:8080"]);
    follow.update(status("offline"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(search).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(19_999);
    expect(search).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(search).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(found).toEqual(["http://10.0.0.9:8080"]);
    // Found: no more searches until it's lost again.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(search).toHaveBeenCalledTimes(3);
  });

  it("stops looking when the hub answers again", async () => {
    const { follow, search } = follower([null]);
    follow.update(status("offline"));
    await vi.advanceTimersByTimeAsync(5000);
    follow.update(status("idle"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(search).toHaveBeenCalledTimes(1);
    // Answering before the first search: none at all.
    const quiet = follower([]);
    quiet.follow.update(status("offline"));
    quiet.follow.update(status("syncing"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(quiet.search).not.toHaveBeenCalled();
  });

  it("looks when another hub at the old address doesn't know this device", async () => {
    const { follow, search } = follower([]);
    follow.update(status("error", { stoppedBy: "unauthorized" }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(search).toHaveBeenCalledTimes(1);
    // Other errors (a version mismatch, a refused event) aren't about where the hub is.
    const other = follower([]);
    other.follow.update(status("error", { stoppedBy: "version" }));
    other.follow.update(status("error", { error: "boom" }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(other.search).not.toHaveBeenCalled();
  });

  it("does nothing after it is stopped, even mid-search", async () => {
    let finish: (url: string) => void = () => {};
    const found: string[] = [];
    const follow = new HubFollower<string>({
      search: () => new Promise((resolve) => (finish = resolve)),
      onFound: (url) => found.push(url),
    });
    follow.update(status("offline"));
    await vi.advanceTimersByTimeAsync(5000);
    follow.stop();
    finish("http://10.0.0.9:8080");
    await vi.advanceTimersByTimeAsync(60_000);
    follow.update(status("offline"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(found).toEqual([]);
  });

  it("treats a failed search as not found", async () => {
    const search = vi.fn(async () => {
      throw new Error("browse failed");
    });
    const follow = new HubFollower<string>({ search, onFound: () => {} });
    follow.update(status("offline"));
    await vi.advanceTimersByTimeAsync(25_000);
    expect(search).toHaveBeenCalledTimes(2);
    follow.stop();
  });
});
