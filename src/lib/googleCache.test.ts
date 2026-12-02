import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createTtlCache } from "./googleCache";

describe("Seam A: Google API TTL Cache (src/lib/googleCache.ts)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T14:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns cached value within TTL without calling fetcher again", async () => {
    const cache = createTtlCache();
    const fetcher = vi.fn().mockResolvedValue(["event-1"]);

    const first = await cache.getOrFetch("userA:calendar", 90_000, fetcher);
    vi.advanceTimersByTime(45_000);
    const second = await cache.getOrFetch("userA:calendar", 90_000, fetcher);

    expect(first).toEqual(["event-1"]);
    expect(second).toEqual(["event-1"]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("re-fetches after TTL expires", async () => {
    const cache = createTtlCache();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(["event-1"])
      .mockResolvedValueOnce(["event-2"]);

    const first = await cache.getOrFetch("userA:calendar", 90_000, fetcher);
    vi.advanceTimersByTime(90_001);
    const second = await cache.getOrFetch("userA:calendar", 90_000, fetcher);

    expect(first).toEqual(["event-1"]);
    expect(second).toEqual(["event-2"]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("deduplicates concurrent in-flight requests for the same key", async () => {
    const cache = createTtlCache();
    let resolveFetch!: (value: string[]) => void;
    const fetcher = vi.fn().mockImplementation(
      () =>
        new Promise<string[]>((resolve) => {
          resolveFetch = resolve;
        })
    );

    const p1 = cache.getOrFetch("userA:tasks", 90_000, fetcher);
    const p2 = cache.getOrFetch("userA:tasks", 90_000, fetcher);

    resolveFetch(["task-1"]);
    const [r1, r2] = await Promise.all([p1, p2]);

    expect(r1).toEqual(["task-1"]);
    expect(r2).toEqual(["task-1"]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("invalidates only keys matching the given prefix", async () => {
    const cache = createTtlCache();
    const calFetcher = vi.fn().mockResolvedValue(["cal-1"]);
    const tasksFetcher = vi
      .fn()
      .mockResolvedValueOnce(["task-1"])
      .mockResolvedValueOnce(["task-2"]);

    await cache.getOrFetch("calendar:userA", 90_000, calFetcher);
    await cache.getOrFetch("tasks:userA", 90_000, tasksFetcher);

    cache.invalidatePrefix("tasks:");

    const calAfter = await cache.getOrFetch("calendar:userA", 90_000, calFetcher);
    const tasksAfter = await cache.getOrFetch("tasks:userA", 90_000, tasksFetcher);

    expect(calAfter).toEqual(["cal-1"]);
    expect(calFetcher).toHaveBeenCalledTimes(1);
    expect(tasksAfter).toEqual(["task-2"]);
    expect(tasksFetcher).toHaveBeenCalledTimes(2);
  });

  it("does not cache rejected fetches", async () => {
    const cache = createTtlCache();
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error("Google 500"))
      .mockResolvedValueOnce(["recovered"]);

    await expect(
      cache.getOrFetch("userA:calendar", 90_000, fetcher)
    ).rejects.toThrow("Google 500");

    const second = await cache.getOrFetch("userA:calendar", 90_000, fetcher);
    expect(second).toEqual(["recovered"]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
