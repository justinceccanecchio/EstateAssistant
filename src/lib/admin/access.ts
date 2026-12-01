import "server-only";
import { getRepo } from "../db";
import { canDeliverEmail, sendLinkEmail } from "../email";
import { env, isGoogleConfigured } from "../env";
import { ServiceError } from "../errors";
import type { PlatformAdmin, User } from "../types";

/**
 * Platform-admin access (the internal EstateAssistant dashboard) — separate
 * from customer-company roles, which never grant it. A user is a platform
 * admin only when BOTH hold, checked on every request:
 *   1. their email has a grant that isn't revoked (made in the dashboard, by
 *      `npm run admin`, or listed in PLATFORM_ADMIN_EMAILS), and
 *   2. they proved they own that email (a link actually delivered by email).
 *      Google's email_verified is a different thing and never counts here.
 * Revoking a grant therefore takes effect immediately, even for open sessions.
 * The legacy users.is_platform_admin flag is ignored.
 */

export const normalizeEmail = (e: string) => e.trim().toLowerCase();
const configured = () => env.platformAdminEmails.map(normalizeEmail);

export interface Actor {
  userId: string | null;
  email: string;
}

export async function audit(actor: Actor, action: string, targetType: string, targetId: string | null, details: Record<string, unknown> = {}) {
  const repo = await getRepo();
  await repo.insertRow("admin_audit", { admin_user_id: actor.userId, admin_email: actor.email, action, target_type: targetType, target_id: targetId, details });
}

async function grantRow(email: string): Promise<PlatformAdmin | null> {
  const repo = await getRepo();
  const [row] = await repo.selectRows("platform_admins", { match: { email: normalizeEmail(email) }, limit: 1 });
  return row ?? null;
}

/** Is this email approved for admin access (whether or not it's verified yet)? */
export async function isApprovedAdminEmail(email: string) {
  const row = await grantRow(email);
  if (row) return row.status !== "revoked";
  return configured().includes(normalizeEmail(email));
}

/** The access check used for every request. Activates a pending grant the first time a verified owner shows up. */
export async function isPlatformAdminUser(user: Pick<User, "id" | "email" | "email_verified_at">): Promise<boolean> {
  if (!user.email_verified_at) return false;
  const email = normalizeEmail(user.email);
  const repo = await getRepo();
  const row = await grantRow(email);
  if (row?.status === "revoked") return false;
  if (!row && !configured().includes(email)) return false;
  if (!row) {
    await repo.insertRow("platform_admins", { email, user_id: user.id, status: "active", granted_by: "PLATFORM_ADMIN_EMAILS setting", granted_at: new Date().toISOString(), activated_at: new Date().toISOString(), revoked_at: null, revoked_by: null });
    await audit({ userId: user.id, email }, "admin_activated", "platform_admin", email, { via: "verified email" });
  } else if (row.status !== "active" || row.user_id !== user.id) {
    await repo.updateRow("platform_admins", row.id, { status: "active", user_id: user.id, activated_at: row.activated_at ?? new Date().toISOString() });
    await audit({ userId: user.id, email }, "admin_activated", "platform_admin", email, { via: "verified email" });
  }
  return true;
}

export interface AdminListing {
  email: string;
  status: "active" | "pending" | "revoked";
  /** Why a pending grant isn't active yet, in plain words. */
  pendingReason: string | null;
  userName: string | null;
  grantedBy: string | null;
  grantedAt: string | null;
  activatedAt: string | null;
  revokedAt: string | null;
}

export async function listPlatformAdmins(): Promise<AdminListing[]> {
  const repo = await getRepo();
  const rows = await repo.selectRows("platform_admins", { order: { field: "created_at", ascending: true } });
  const emails = [...new Set([...rows.map((r) => r.email), ...configured()])];
  const users = await repo.selectRows("users", { in: { field: "email", values: emails } });
  const googleUsers = new Set(isGoogleConfigured() ? (await repo.selectRows("external_identities", { in: { field: "user_id", values: users.map((u) => u.id) } })).map((i) => i.user_id) : []);
  return emails.map((email) => {
    const row = rows.find((r) => r.email === email) ?? null;
    const user = users.find((u) => u.email === email) ?? null;
    const status: AdminListing["status"] = row?.status === "revoked" ? "revoked" : user?.email_verified_at ? "active" : "pending";
    return {
      email,
      status,
      pendingReason: status !== "pending" ? null : !user ? "No account yet — waiting for sign-up and email verification" : googleUsers.has(user.id) ? "Signs in with Google — admin access still needs the emailed confirmation link" : "Account exists — waiting for email verification",
      userName: user?.name ?? null,
      grantedBy: row?.granted_by ?? "PLATFORM_ADMIN_EMAILS setting",
      grantedAt: row?.granted_at ?? null,
      activatedAt: status === "active" ? (row?.activated_at ?? null) : null,
      revokedAt: row?.revoked_at ?? null,
    };
  });
}

/** Grant admin access to an email. Active at once only if that account's email is already verified. */
export async function grantPlatformAdmin(emailInput: string, actor: Actor, origin: string) {
  const email = normalizeEmail(emailInput);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ServiceError("Enter a valid email address.");
  const repo = await getRepo();
  const [user] = await repo.selectRows("users", { match: { email }, limit: 1 });
  const verified = Boolean(user?.email_verified_at);
  const row = await grantRow(email);
  const fields = {
    status: (verified ? "active" : "pending") as PlatformAdmin["status"],
    user_id: verified ? user!.id : null,
    granted_by: actor.email,
    granted_at: new Date().toISOString(),
    activated_at: verified ? new Date().toISOString() : null,
    revoked_at: null,
    revoked_by: null,
  };
  if (row) await repo.updateRow("platform_admins", row.id, fields);
  else await repo.insertRow("platform_admins", { email, ...fields });

  // Tell them how to finish: verify an existing account, or create one with this address.
  let emailed = false;
  if (!verified && canDeliverEmail()) {
    if (user) {
      const { sendVerificationEmail } = await import("../services/accounts");
      emailed = (await sendVerificationEmail(user, origin, "admin")).delivered;
    } else {
      emailed = (
        await sendLinkEmail({
          to: email,
          subject: "You've been given EstateAssistant admin access",
          intro: "Create your EstateAssistant account with this email address. After you confirm the address from the email we send you, the Admin dashboard will appear.",
          action: "Create your account",
          link: `${origin}/signup?next=${encodeURIComponent("/admin")}`,
        })
      ).delivered;
    }
  }
  await audit(actor, "grant_admin", "platform_admin", email, { result: fields.status, emailed });
  return { email, status: fields.status, emailed, emailConfigured: canDeliverEmail() };
}

export async function revokePlatformAdmin(emailInput: string, actor: Actor) {
  const email = normalizeEmail(emailInput);
  if (email === normalizeEmail(actor.email)) throw new ServiceError("You can't remove your own access. Ask another administrator.");
  const repo = await getRepo();
  const row = await grantRow(email);
  const fields = { status: "revoked" as const, revoked_at: new Date().toISOString(), revoked_by: actor.email };
  if (row) await repo.updateRow("platform_admins", row.id, fields);
  else if (configured().includes(email)) await repo.insertRow("platform_admins", { email, user_id: null, granted_by: "PLATFORM_ADMIN_EMAILS setting", granted_at: new Date().toISOString(), activated_at: null, ...fields });
  else throw new ServiceError("That email doesn't have admin access.", 404);
  await audit(actor, "revoke_admin", "platform_admin", email);
  return { email, status: "revoked" as const };
}
