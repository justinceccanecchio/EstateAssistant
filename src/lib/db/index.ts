import "server-only";
import path from "node:path";
import { env, isSupabaseConfigured } from "../env";
import { LocalPhotoStorage, SupabasePhotoStorage, type PhotoStorage } from "../storage";
import { LocalRepository } from "./local";
import type { Repository } from "./repository";
import { SupabaseRepository } from "./supabase";

interface Backend {
  repo: Repository;
  storage: PhotoStorage;
  seeded: Promise<void> | null;
}

const globalKey = Symbol.for("estate-assistant.backend");
type GlobalWithBackend = typeof globalThis & { [globalKey]?: Backend };

function createBackend(): Backend {
  if (isSupabaseConfigured()) {
    const repo = new SupabaseRepository(env.supabaseUrl, env.supabaseServiceKey);
    return { repo, storage: new SupabasePhotoStorage(repo.client), seeded: null };
  }
  const dir = path.resolve(env.dataDir);
  return { repo: new LocalRepository(dir), storage: new LocalPhotoStorage(path.join(dir, "photos")), seeded: null };
}

function backend(): Backend {
  const g = globalThis as GlobalWithBackend;
  if (!g[globalKey]) g[globalKey] = createBackend();
  return g[globalKey]!;
}

/**
 * Repository for the current environment. In local demo mode the demo sale
 * is seeded the first time the data file is created.
 */
export async function getRepo(): Promise<Repository> {
  const b = backend();
  if (b.repo instanceof LocalRepository && env.demoSeed) {
    const local = b.repo;
    b.seeded ??= (async () => {
      if (await local.isEmpty()) {
        const { seedDemoSale } = await import("./seed");
        await seedDemoSale(local);
      }
    })().catch((err) => {
      b.seeded = null;
      throw err;
    });
    await b.seeded;
  }
  return b.repo;
}

export function getStorage(): PhotoStorage {
  return backend().storage;
}

export function storageMode() {
  return backend().repo.mode;
}
