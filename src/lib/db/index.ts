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
  /** Which configuration this backend was built for (data dir or Supabase URL). */
  key: string;
}

const globalKey = Symbol.for("estate-assistant.backend");
type GlobalWithBackend = typeof globalThis & { [globalKey]?: Backend };

function createBackend(): Backend {
  if (isSupabaseConfigured()) {
    const repo = new SupabaseRepository(env.supabaseUrl, env.supabaseServiceKey);
    return { repo, storage: new SupabasePhotoStorage(repo.client), seeded: null, key: configKey() };
  }
  if (process.env.VERCEL && process.env.ALLOW_TEMPORARY_STORAGE?.trim() !== "true") {
    // On Vercel the local file store lives in /tmp, which is wiped between requests: customer data would silently disappear.
    throw new Error("Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for this deployment (local file storage is not kept on Vercel).");
  }
  const dir = path.resolve(env.dataDir);
  return { repo: new LocalRepository(dir), storage: new LocalPhotoStorage(path.join(dir, "photos")), seeded: null, key: configKey() };
}

function configKey() {
  return isSupabaseConfigured() ? `supabase:${env.supabaseUrl}` : `local:${path.resolve(env.dataDir)}`;
}

function isOutdated(repo: Repository) {
  const proto = (isSupabaseConfigured() ? SupabaseRepository : LocalRepository).prototype as unknown as Record<string, unknown>;
  return Object.getOwnPropertyNames(proto).some((m) => typeof proto[m] === "function" && typeof (repo as unknown as Record<string, unknown>)[m] !== "function");
}

function backend(): Backend {
  const g = globalThis as GlobalWithBackend;
  // One shared instance per process: route bundles each load their own copy of
  // these classes, so identity checks would create competing writers. In
  // development only, recreate it when a hot reload added repository methods.
  const current = g[globalKey];
  if (!current || current.key !== configKey() || (process.env.NODE_ENV === "development" && isOutdated(current.repo))) g[globalKey] = createBackend();
  return g[globalKey]!;
}

/**
 * Repository for the current environment. In local demo mode the demo sale
 * company is seeded the first time the data file is created.
 */
export async function getRepo(): Promise<Repository> {
  const b = backend();
  if (b.repo instanceof LocalRepository && env.demoSeed) {
    const local = b.repo;
    b.seeded ??= (async () => {
      if (await local.isEmpty()) {
        const { seedDemoCompany } = await import("./seed-company");
        await seedDemoCompany(local);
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
