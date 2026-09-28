/**
 * Seed the demo sale into Supabase (or the local store if Supabase isn't
 * configured). Usage: npm run db:seed
 * Safe to run more than once: it skips if a demo sale already exists.
 */
import { existsSync } from "node:fs";

for (const f of [".env.local", ".env"]) if (existsSync(f)) process.loadEnvFile(f);

async function main() {
  const { getRepo } = await import("../src/lib/db");
  const { seedDemoSale } = await import("../src/lib/db/seed");
  const { DEFAULT_WORKSPACE_ID } = await import("../src/lib/auth/context");
  const repo = await getRepo();
  const existing = (await repo.listSales(DEFAULT_WORKSPACE_ID)).find((s) => s.is_demo);
  if (existing) {
    console.log(`Demo sale already exists (${existing.id}) in ${repo.mode} storage.`);
    return;
  }
  const sale = await seedDemoSale(repo);
  console.log(`Seeded "${sale.name}" (${sale.id}) into ${repo.mode} storage.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
