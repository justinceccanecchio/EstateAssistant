import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface PhotoStorage {
  readonly mode: "local" | "supabase";
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  remove(keys: string[]): Promise<void>;
}

/** Keys are generated server-side; this guard stops path traversal regardless. */
export function assertSafeKey(key: string) {
  if (!/^[a-zA-Z0-9/_.-]+$/.test(key) || key.includes("..") || key.startsWith("/")) {
    throw new Error("Invalid storage key");
  }
}

export class LocalPhotoStorage implements PhotoStorage {
  readonly mode = "local" as const;
  constructor(private root: string) {}
  private resolve(key: string) {
    assertSafeKey(key);
    return path.join(this.root, key);
  }
  async put(key: string, data: Buffer) {
    const file = this.resolve(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data);
  }
  async get(key: string) {
    try {
      return await fs.readFile(this.resolve(key));
    } catch {
      return null;
    }
  }
  async remove(keys: string[]) {
    await Promise.all(keys.map((k) => fs.rm(this.resolve(k), { force: true })));
  }
}

export const PHOTO_BUCKET = "item-photos";

export class SupabasePhotoStorage implements PhotoStorage {
  readonly mode = "supabase" as const;
  constructor(private client: SupabaseClient) {}
  async put(key: string, data: Buffer, contentType: string) {
    assertSafeKey(key);
    const { error } = await this.client.storage.from(PHOTO_BUCKET).upload(key, data, { contentType, upsert: true });
    if (error) throw new Error(`Photo upload failed: ${error.message}`);
  }
  async get(key: string) {
    assertSafeKey(key);
    const { data, error } = await this.client.storage.from(PHOTO_BUCKET).download(key);
    if (error || !data) return null;
    return Buffer.from(await data.arrayBuffer());
  }
  async remove(keys: string[]) {
    if (!keys.length) return;
    await this.client.storage.from(PHOTO_BUCKET).remove(keys);
  }
}
