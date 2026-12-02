interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export interface TtlCache {
  getOrFetch<T>(key: string, ttlMs: number, fetcher: () => Promise<T>): Promise<T>;
  invalidatePrefix(prefix: string): void;
  clear(): void;
}

export function createTtlCache(): TtlCache {
  const store = new Map<string, CacheEntry<unknown>>();
  const inflight = new Map<string, Promise<unknown>>();

  return {
    async getOrFetch<T>(
      key: string,
      ttlMs: number,
      fetcher: () => Promise<T>
    ): Promise<T> {
      const now = Date.now();
      const cached = store.get(key);
      if (cached && cached.expiresAt > now) {
        return cached.value as T;
      }

      const existingPromise = inflight.get(key);
      if (existingPromise) {
        return existingPromise as Promise<T>;
      }

      const promise = fetcher()
        .then((value) => {
          store.set(key, { value, expiresAt: Date.now() + ttlMs });
          return value;
        })
        .finally(() => {
          inflight.delete(key);
        });

      inflight.set(key, promise);
      return promise;
    },

    invalidatePrefix(prefix: string): void {
      for (const key of store.keys()) {
        if (key.startsWith(prefix)) {
          store.delete(key);
        }
      }
      for (const key of inflight.keys()) {
        if (key.startsWith(prefix)) {
          inflight.delete(key);
        }
      }
    },

    clear(): void {
      store.clear();
      inflight.clear();
    },
  };
}

const globalForGoogleCache = globalThis as unknown as {
  googleApiCache: TtlCache | undefined;
};

export const googleApiCache: TtlCache =
  globalForGoogleCache.googleApiCache ?? createTtlCache();

if (process.env.NODE_ENV !== "production") {
  globalForGoogleCache.googleApiCache = googleApiCache;
}

export const GOOGLE_CACHE_TTL_MS = 90_000;
