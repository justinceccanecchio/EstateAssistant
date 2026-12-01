import "server-only";
import { DEFAULT_ASSUMPTIONS, DEFAULT_COMMISSION_PCT } from "@/config/estimates";
import type { RequestContext } from "../auth/context";
import { DEFAULT_WORKSPACE_ID } from "../auth/constants";
import { hashPassword, hashToken, newToken, verifyPassword } from "../auth/crypto";
import { ROLE_LABELS } from "../auth/permissions";
import { planName, seatUsage } from "../billing/entitlements";
import { getRepo } from "../db";
import { canDeliverEmail, sendLinkEmail, type EmailResult } from "../email";
import { isDemoMode } from "../env";
import { ServiceError } from "../errors";
import type { LoginToken, Membership, Role, User, Workspace } from "../types";

const normalizeEmail = (e: string) => e.trim().toLowerCase();

/* Simple in-process rate limit for sign-in attempts (per email + client). */
const attempts = new Map<string, { count: number; reset: number }>();
export function checkRateLimit(key: string, max = 8, windowMs = 10 * 60_000) {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.reset < now) {
    attempts.set(key, { count: 1, reset: now + windowMs });
    return;
  }
  entry.count += 1;
  if (entry.count > max) throw new ServiceError("Too many attempts. Wait a few minutes and try again.", 429);
}

export async function getUserByEmail(email: string): Promise<User | null> {
  const repo = await getRepo();
  const [user] = await repo.selectRows("users", { match: { email: normalizeEmail(email) }, limit: 1 });
  return user ?? null;
}

export function defaultCompanySettings(): Workspace["settings"] {
  return { commission_pct: DEFAULT_COMMISSION_PCT, default_fees: [], assumptions: DEFAULT_ASSUMPTIONS };
}

/** New company on the free start (first 25 items free, no expiry), with the signer-up as owner. */
export async function signUp(input: { company: string; name: string; email: string; password: string }) {
  const repo = await getRepo();
  const email = normalizeEmail(input.email);
  if (await getUserByEmail(email)) throw new ServiceError("An account with this email already exists. Sign in instead.", 409);
  const user = await repo.insertRow("users", {
    email,
    name: input.name.trim(),
    password_hash: await hashPassword(input.password),
    is_platform_admin: false, // legacy flag, never used for access (see lib/admin/access.ts)
    email_verified_at: null,
    last_login_at: null,
  });
  const company = await repo.createWorkspace({
    name: input.company.trim(),
    plan: "trial",
    subscription_status: "trialing",
    trial_ends_at: null,
    settings: defaultCompanySettings(),
  });
  await repo.insertRow("memberships", { org_id: company.id, user_id: user.id, role: "owner" });
  return { user, company };
}

export async function signInWithPassword(email: string, password: string): Promise<{ user: User; orgId: string }> {
  const user = await getUserByEmail(email);
  // Same message whether the email exists or not.
  if (!user || !(await verifyPassword(password, user.password_hash))) throw new ServiceError("Email or password is incorrect.", 401);
  return { user, orgId: await defaultOrgFor(user.id) };
}

export async function defaultOrgFor(userId: string): Promise<string> {
  const repo = await getRepo();
  const memberships = await repo.selectRows("memberships", { match: { user_id: userId }, order: { field: "created_at", ascending: true } });
  if (!memberships.length) throw new ServiceError("This account isn't part of a company yet. Ask for an invite.", 403);
  return memberships[0].org_id;
}

export async function requestMagicLink(email: string, origin: string): Promise<EmailResult & { known: boolean }> {
  const repo = await getRepo();
  const user = await getUserByEmail(email);
  if (!user) return { delivered: false, known: false };
  const token = newToken();
  const row = await repo.insertRow("login_tokens", { user_id: user.id, token_hash: hashToken(token), expires_at: new Date(Date.now() + 15 * 60_000).toISOString(), used_at: null, purpose: "login", email_delivered: false });
  const result = await sendLinkEmail({
    to: user.email,
    subject: "Your EstateAssistant sign-in link",
    intro: "Use this link to sign in. It works once and expires in 15 minutes.",
    action: "Sign in",
    link: `${origin}/magic?token=${token}`,
  });
  // Only a link that really went to the inbox proves the person owns the address.
  if (result.delivered) await repo.updateRow("login_tokens", row.id, { email_delivered: true });
  return { ...result, known: true };
}

export async function consumeMagicLink(token: string, proof: AccountProof = {}): Promise<{ user: User; orgId: string }> {
  const repo = await getRepo();
  const [row] = await repo.selectRows("login_tokens", { match: { token_hash: hashToken(token) }, limit: 1 });
  if (!row || (row.purpose ?? "login") !== "login" || row.used_at || row.expires_at < new Date().toISOString()) throw new ServiceError("This sign-in link has expired or was already used. Request a new one.", 400);
  let user = await repo.getRow("users", row.user_id);
  if (!user) throw new ServiceError("Account not found.", 400);
  // A link that never reached an inbox (local demo only) signs in but proves nothing.
  if (row.email_delivered) user = await confirmAccount(user, row, proof);
  else await repo.updateRow("login_tokens", row.id, { used_at: new Date().toISOString() });
  return { user, orgId: await defaultOrgFor(user.id) };
}

/* ------------------------- Email verification ------------------------- */

/**
 * What email_verified_at promises: the person with this mailbox also controls the
 * account's password. A delivered link only proves the mailbox, and anyone can sign up
 * with someone else's address, so an unconfirmed password may belong to a stranger.
 * The link holder must either know that password or replace it, which removes the
 * stranger's access. Platform-admin access and Google linking both rely on this.
 */
export interface AccountProof {
  currentPassword?: string;
  newPassword?: string;
}

/** Sent when a link is valid but needs an AccountProof. The link is not used up. */
export const ACCOUNT_PROOF_REQUIRED = 428;

async function confirmAccount(user: User, link: Pick<LoginToken, "id">, proof: AccountProof): Promise<User> {
  const repo = await getRepo();
  const markLinkUsed = () => repo.updateRow("login_tokens", link.id, { used_at: new Date().toISOString() });
  if (user.email_verified_at) {
    await markLinkUsed();
    return user;
  }
  if (user.password_hash) {
    if (proof.newPassword) {
      await markLinkUsed();
      return replacePassword(user, proof.newPassword);
    }
    if (!proof.currentPassword) throw new ServiceError("This account already has a password. Enter it, or choose a new one.", ACCOUNT_PROOF_REQUIRED);
    checkRateLimit(`confirm-account:${link.id}`, 5);
    if (!(await verifyPassword(proof.currentPassword, user.password_hash))) throw new ServiceError("That password isn't correct. If you don't know it, choose a new one.", 401);
  }
  await markLinkUsed();
  return repo.updateRow("users", user.id, { email_verified_at: new Date().toISOString() });
}

/**
 * Set a new password from a delivered link: ends every session and other one-time link.
 * The address is confirmed last, so a failure partway never leaves old access on a confirmed account.
 */
async function replacePassword(user: User, password: string): Promise<User> {
  const repo = await getRepo();
  const updated = await repo.updateRow("users", user.id, { password_hash: await hashPassword(password) });
  await repo.deleteRows("sessions", { user_id: user.id });
  const now = new Date().toISOString();
  for (const old of await repo.selectRows("login_tokens", { match: { user_id: user.id, used_at: null } })) await repo.updateRow("login_tokens", old.id, { used_at: now });
  return user.email_verified_at ? updated : repo.updateRow("users", user.id, { email_verified_at: now });
}

export const EMAIL_NOT_CONFIGURED_MESSAGE = "Email isn't set up on this server yet, so addresses can't be verified. An administrator needs to add an email provider (RESEND_API_KEY).";

/** Email a one-time link that confirms this user owns their address (24 hours). */
export async function sendVerificationEmail(user: Pick<User, "id" | "email">, origin: string, reason: "account" | "admin" = "account") {
  if (!canDeliverEmail()) throw new ServiceError(EMAIL_NOT_CONFIGURED_MESSAGE, 503);
  const repo = await getRepo();
  const token = newToken();
  const row = await repo.insertRow("login_tokens", { user_id: user.id, token_hash: hashToken(token), expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(), used_at: null, purpose: "verify_email", email_delivered: false });
  const result = await sendLinkEmail({
    to: user.email,
    subject: reason === "admin" ? "Confirm your email to turn on EstateAssistant admin access" : "Confirm your EstateAssistant email address",
    intro: reason === "admin" ? "Confirm this email address to turn on your EstateAssistant admin access. The link works once and expires in 24 hours." : "Confirm this email address for your EstateAssistant account. The link works once and expires in 24 hours.",
    action: "Confirm my email",
    link: `${origin}${reason === "admin" ? "/admin/verify" : "/verify-email"}?token=${token}`,
  });
  if (result.delivered) await repo.updateRow("login_tokens", row.id, { email_delivered: true });
  return { delivered: result.delivered };
}

export async function consumeEmailVerification(token: string, proof: AccountProof = {}): Promise<User> {
  const repo = await getRepo();
  const [row] = await repo.selectRows("login_tokens", { match: { token_hash: hashToken(token) }, limit: 1 });
  if (!row || row.purpose !== "verify_email" || row.used_at || row.expires_at < new Date().toISOString()) throw new ServiceError("This link has expired or was already used. Send yourself a new one.", 400);
  if (!row.email_delivered) throw new ServiceError("This link can't confirm your email. Send yourself a new one.", 400);
  const user = await repo.getRow("users", row.user_id);
  if (!user) throw new ServiceError("Account not found.", 400);
  return confirmAccount(user, row, proof);
}

/* ----------------------------- Team ----------------------------- */

export interface MemberView {
  user_id: string;
  name: string;
  email: string;
  role: Role;
  joined_at: string;
}

export async function listMembers(orgId: string): Promise<MemberView[]> {
  const repo = await getRepo();
  const memberships = await repo.selectRows("memberships", { match: { org_id: orgId }, order: { field: "created_at", ascending: true } });
  const users = await repo.selectRows("users", { in: { field: "id", values: memberships.map((m) => m.user_id) } });
  return memberships.flatMap((m) => {
    const u = users.find((x) => x.id === m.user_id);
    return u ? [{ user_id: u.id, name: u.name, email: u.email, role: m.role, joined_at: m.created_at }] : [];
  });
}

export async function listPendingInvites(orgId: string) {
  const repo = await getRepo();
  const now = new Date().toISOString();
  return (await repo.selectRows("invites", { match: { org_id: orgId, accepted_at: null } })).filter((i) => i.expires_at > now);
}

export async function createInvite(ctx: RequestContext, company: Workspace, input: { email: string; role: Role }, origin: string) {
  const repo = await getRepo();
  const email = normalizeEmail(input.email);
  if (input.role === "owner") throw new ServiceError("Invite as admin, then transfer ownership.");
  if (input.role === "admin" && ctx.role !== "owner") throw new ServiceError("Only an owner can invite admins.", 403);
  const members = await listMembers(company.id);
  if (members.some((m) => m.email === email)) throw new ServiceError(`${email} is already on your team.`, 409);
  const seats = await seatUsage(company);
  if (seats.members + seats.pending >= seats.limit)
    throw new ServiceError(`Your ${planName(company)} plan includes ${seats.limit} team members (including pending invites). Upgrade or remove someone first.`, 402);
  // Replace any earlier pending invite for the same email.
  for (const old of await listPendingInvites(company.id)) if (old.email === email) await repo.deleteRows("invites", { id: old.id });
  const token = newToken();
  const invite = await repo.insertRow("invites", {
    org_id: company.id,
    email,
    role: input.role,
    token_hash: hashToken(token),
    invited_by: ctx.userId ?? null,
    expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    accepted_at: null,
  });
  const email_result = await sendLinkEmail({
    to: email,
    subject: `${ctx.name ?? "A teammate"} invited you to ${company.name} on EstateAssistant`,
    intro: `You've been invited to join ${company.name} as ${ROLE_LABELS[input.role]}. The invite expires in 7 days.`,
    action: "Accept invite",
    link: `${origin}/invite/${token}`,
  });
  await repo.logActivity({ workspace_id: company.id, sale_id: null, item_id: null, type: "invite_sent", message: `Invited ${email} as ${ROLE_LABELS[input.role]}`, metadata: { by: ctx.userId } });
  return { invite, ...email_result };
}

export async function lookupInvite(token: string) {
  const repo = await getRepo();
  const [invite] = await repo.selectRows("invites", { match: { token_hash: hashToken(token) }, limit: 1 });
  if (!invite || invite.accepted_at || invite.expires_at < new Date().toISOString()) return null;
  const company = await repo.getWorkspace(invite.org_id);
  return company ? { invite, company } : null;
}

/** Accept an invite as an existing signed-in user, or by creating an account. */
export async function acceptInvite(token: string, as: { userId: string } | { name: string; password: string }): Promise<{ user: User; orgId: string }> {
  const repo = await getRepo();
  const found = await lookupInvite(token);
  if (!found) throw new ServiceError("This invite has expired or was already used. Ask for a new one.", 400);
  const { invite } = found;
  let user: User | null;
  if ("userId" in as) {
    user = await repo.getRow("users", as.userId);
    if (!user) throw new ServiceError("Account not found.", 400);
  } else {
    user = await getUserByEmail(invite.email);
    if (user) throw new ServiceError("An account with this email already exists — sign in first, then open the invite link again.", 409);
    user = await repo.insertRow("users", {
      email: invite.email,
      name: as.name.trim(),
      password_hash: await hashPassword(as.password),
      is_platform_admin: false,
      email_verified_at: null,
      last_login_at: null,
    });
  }
  const existing = await repo.selectRows("memberships", { match: { org_id: invite.org_id, user_id: user.id }, limit: 1 });
  if (!existing.length) await repo.insertRow("memberships", { org_id: invite.org_id, user_id: user.id, role: invite.role });
  await repo.updateRow("invites", invite.id, { accepted_at: new Date().toISOString() });
  await repo.logActivity({ workspace_id: invite.org_id, sale_id: null, item_id: null, type: "member_joined", message: `${user.name} joined as ${ROLE_LABELS[invite.role]}`, metadata: {} });
  return { user, orgId: invite.org_id };
}

async function membershipFor(orgId: string, userId: string): Promise<Membership> {
  const repo = await getRepo();
  const [m] = await repo.selectRows("memberships", { match: { org_id: orgId, user_id: userId }, limit: 1 });
  if (!m) throw new ServiceError("That person isn't on this team.", 404);
  return m;
}

export async function changeRole(ctx: RequestContext, userId: string, role: Role) {
  const repo = await getRepo();
  const target = await membershipFor(ctx.workspaceId, userId);
  if ((target.role === "owner" || role === "owner") && ctx.role !== "owner") throw new ServiceError("Only an owner can change ownership.", 403);
  if (target.role === "owner" && role !== "owner") {
    const owners = (await repo.selectRows("memberships", { match: { org_id: ctx.workspaceId, role: "owner" } })).length;
    if (owners <= 1) throw new ServiceError("A company needs at least one owner. Make someone else an owner first.");
  }
  await repo.updateRow("memberships", target.id, { role });
  await repo.logActivity({ workspace_id: ctx.workspaceId, sale_id: null, item_id: null, type: "role_changed", message: `Role changed to ${ROLE_LABELS[role]}`, metadata: { user_id: userId, by: ctx.userId } });
}

export async function removeMember(ctx: RequestContext, userId: string) {
  const repo = await getRepo();
  const target = await membershipFor(ctx.workspaceId, userId);
  if (target.role === "owner") {
    if (ctx.role !== "owner") throw new ServiceError("Only an owner can remove an owner.", 403);
    const owners = (await repo.selectRows("memberships", { match: { org_id: ctx.workspaceId, role: "owner" } })).length;
    if (owners <= 1) throw new ServiceError("A company needs at least one owner.");
  }
  await repo.deleteRows("memberships", { id: target.id });
  // Sign them out of this company everywhere.
  await repo.deleteRows("sessions", { user_id: userId, org_id: ctx.workspaceId });
  await repo.logActivity({ workspace_id: ctx.workspaceId, sale_id: null, item_id: null, type: "member_removed", message: "Team member removed", metadata: { user_id: userId, by: ctx.userId } });
}

export async function revokeInvite(ctx: RequestContext, inviteId: string) {
  const repo = await getRepo();
  const invite = await repo.getRow("invites", inviteId);
  if (!invite || invite.org_id !== ctx.workspaceId) throw new ServiceError("Invite not found.", 404);
  await repo.deleteRows("invites", { id: invite.id });
}

export async function companiesFor(userId: string) {
  const repo = await getRepo();
  const memberships = await repo.selectRows("memberships", { match: { user_id: userId } });
  const companies = await Promise.all(memberships.map((m) => repo.getWorkspace(m.org_id)));
  return memberships.flatMap((m, i) => (companies[i] ? [{ id: m.org_id, name: companies[i]!.name, role: m.role }] : []));
}

/* ----------------------------- Demo ----------------------------- */

export const DEMO_USERS = {
  owner: { email: "owner@heritage-demo.test", name: "Dana Whitfield (demo)", role: "owner" as Role },
  pricer: { email: "pricer@heritage-demo.test", name: "Marco Ruiz (demo)", role: "pricer" as Role },
  staff: { email: "staff@heritage-demo.test", name: "Priya Shah (demo)", role: "staff" as Role },
};

/** Local demo mode only: sign in as a demo user without a password. */
export async function demoUser(role: keyof typeof DEMO_USERS = "owner"): Promise<{ user: User; orgId: string }> {
  if (!isDemoMode()) throw new ServiceError("The demo company is only available where the database is local.", 403);
  const user = await getUserByEmail(DEMO_USERS[role].email);
  if (!user) throw new ServiceError("The demo company hasn't been set up yet. Restart the app to seed it.", 400);
  return { user, orgId: DEFAULT_WORKSPACE_ID };
}

/** Is this company the demo company (sample data)? */
export async function isDemoCompanyId(orgId: string | null) {
  if (!orgId) return false;
  const repo = await getRepo();
  return Boolean((await repo.getWorkspace(orgId))?.is_demo);
}

/* ------------------------- Platform-admin accounts ------------------------- */

/**
 * Create an account for an approved admin email. No company is created.
 * Entering an approved address never grants access by itself: the account is
 * unusable for admin work until the address is confirmed from an emailed link.
 * An existing account is reused as-is (its password and data are never changed here);
 * the password typed here is ignored, so its emailed link asks for the existing one or a replacement.
 */
export async function createAdminAccount(input: { name: string; email: string; password: string }, origin: string) {
  const { isApprovedAdminEmail } = await import("../admin/access");
  const repo = await getRepo();
  const email = normalizeEmail(input.email);
  if (!(await isApprovedAdminEmail(email))) throw new ServiceError("This email address isn't approved for EstateAssistant admin access.", 403);
  const existing = await getUserByEmail(email);
  if (existing) {
    if (!existing.email_verified_at && canDeliverEmail()) await sendVerificationEmail(existing, origin, "admin");
    return { status: "exists" as const, verified: Boolean(existing.email_verified_at), emailConfigured: canDeliverEmail() };
  }
  const user = await repo.insertRow("users", {
    email,
    name: input.name.trim(),
    password_hash: await hashPassword(input.password),
    is_platform_admin: false,
    email_verified_at: null,
    last_login_at: null,
  });
  if (!canDeliverEmail()) return { status: "created" as const, verified: false, emailConfigured: false, userId: user.id };
  await sendVerificationEmail(user, origin, "admin");
  return { status: "created" as const, verified: false, emailConfigured: true, userId: user.id };
}

/** Admin sign-in: correct password, confirmed email and an approved, unrevoked grant. */
export async function adminSignIn(emailInput: string, password: string, origin: string): Promise<{ user: User; orgId: string | null }> {
  const { isApprovedAdminEmail, isPlatformAdminUser } = await import("../admin/access");
  const user = await getUserByEmail(emailInput);
  if (!user || !(await verifyPassword(password, user.password_hash))) throw new ServiceError("Email or password is incorrect.", 401);
  if (!user.email_verified_at) {
    if (!(await isApprovedAdminEmail(user.email))) throw new ServiceError("This account doesn't have admin access.", 403);
    if (!canDeliverEmail()) throw new ServiceError(`Confirm your email before signing in. ${EMAIL_NOT_CONFIGURED_MESSAGE}`, 403, { code: "email_not_configured" });
    await sendVerificationEmail(user, origin, "admin");
    throw new ServiceError("Confirm your email before signing in. We've sent you a new confirmation link.", 403, { code: "unverified" });
  }
  if (!(await isPlatformAdminUser(user))) throw new ServiceError("This account doesn't have admin access.", 403);
  // Keep a company session if they also belong to one; otherwise an admin-only session.
  const repo = await getRepo();
  const [membership] = await repo.selectRows("memberships", { match: { user_id: user.id }, order: { field: "created_at", ascending: true }, limit: 1 });
  return { user, orgId: membership?.org_id ?? null };
}

/* ----------------------------- Password reset ----------------------------- */

/**
 * Email a one-time reset link (30 minutes). The response never reveals
 * whether an account exists.
 */
export async function requestPasswordReset(emailInput: string, origin: string, audience: "admin" | "customer") {
  if (!canDeliverEmail()) throw new ServiceError(EMAIL_NOT_CONFIGURED_MESSAGE, 503, { code: "email_not_configured" });
  const user = await getUserByEmail(emailInput);
  if (!user) return { ok: true };
  const repo = await getRepo();
  const token = newToken();
  const row = await repo.insertRow("login_tokens", { user_id: user.id, token_hash: hashToken(token), expires_at: new Date(Date.now() + 30 * 60_000).toISOString(), used_at: null, purpose: "reset_password", email_delivered: false });
  const result = await sendLinkEmail({
    to: user.email,
    subject: "Reset your EstateAssistant password",
    intro: "Use this link to choose a new password. It works once and expires in 30 minutes. If you didn't ask for this, you can ignore this email.",
    action: "Choose a new password",
    link: `${origin}${audience === "admin" ? "/admin/reset" : "/reset-password"}?token=${token}`,
  });
  if (result.delivered) await repo.updateRow("login_tokens", row.id, { email_delivered: true });
  return { ok: true };
}

/** Set a new password from a reset link. Signs the account out everywhere. */
export async function resetPassword(token: string, password: string): Promise<User> {
  const repo = await getRepo();
  const [row] = await repo.selectRows("login_tokens", { match: { token_hash: hashToken(token) }, limit: 1 });
  if (!row || row.purpose !== "reset_password" || !row.email_delivered || row.used_at || row.expires_at < new Date().toISOString())
    throw new ServiceError("This reset link has expired or was already used. Ask for a new one.", 400);
  await repo.updateRow("login_tokens", row.id, { used_at: new Date().toISOString() });
  const user = await repo.getRow("users", row.user_id);
  if (!user) throw new ServiceError("Account not found.", 400);
  // The link reached their inbox and the old password is gone, which also confirms the address.
  return replacePassword(user, password);
}
