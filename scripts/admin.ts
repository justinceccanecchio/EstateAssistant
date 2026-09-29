/**
 * Manage platform-admin access from the server (uses the configured database).
 *
 *   npm run admin -- list
 *   npm run admin -- grant someone@example.com
 *   npm run admin -- revoke someone@example.com
 *
 * Granting never gives access by itself: the person must also confirm their
 * email address through a link sent by email. Revoking takes effect on their
 * next page load, including sessions that are already signed in.
 * Every change is recorded in the admin audit log (as "server command line").
 */
import { existsSync } from "node:fs";

for (const f of [".env.local", ".env"]) if (existsSync(f)) process.loadEnvFile(f);

async function main() {
  const [command, email] = process.argv.slice(2);
  const { grantPlatformAdmin, listPlatformAdmins, revokePlatformAdmin } = await import("../src/lib/admin/access");
  const { env } = await import("../src/lib/env");
  const actor = { userId: null, email: "server command line" };
  if (command === "list") {
    const admins = await listPlatformAdmins();
    if (!admins.length) console.log("No administrators.");
    for (const a of admins) console.log(`${a.status.padEnd(8)} ${a.email}${a.pendingReason ? `  (${a.pendingReason})` : ""}`);
    return;
  }
  if ((command === "grant" || command === "revoke") && email) {
    if (command === "grant") {
      const r = await grantPlatformAdmin(email, actor, env.appUrl);
      console.log(
        r.status === "active"
          ? `${r.email}: active (email already confirmed).`
          : `${r.email}: pending until they confirm their email.${r.emailed ? " A confirmation/invitation email was sent." : r.emailConfigured ? "" : " Email isn't configured on this server (RESEND_API_KEY), so nothing was sent."}`,
      );
    } else {
      await revokePlatformAdmin(email, actor);
      console.log(`${email}: revoked.`);
    }
    return;
  }
  console.log("Usage: npm run admin -- list | grant EMAIL | revoke EMAIL");
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
