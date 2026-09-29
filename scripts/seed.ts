/**
 * Seed the demo company (users, sales, sold history) into Supabase, or the
 * local store if Supabase isn't configured. Usage: npm run db:seed
 * Safe to run more than once: it skips if the demo company already exists.
 */
import { existsSync } from "node:fs";

for (const f of [".env.local", ".env"]) if (existsSync(f)) process.loadEnvFile(f);

async function main() {
  const { getRepo } = await import("../src/lib/db");
  const { seedDemoCompany } = await import("../src/lib/db/seed-company");
  const repo = await getRepo();
  const created = await seedDemoCompany(repo);
  console.log(created ? `Seeded the demo company into ${repo.mode} storage.` : `The demo company already exists in ${repo.mode} storage.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
