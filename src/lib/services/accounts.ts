import "server-only";
import { TRIAL_DAYS } from "@/config/plans";
import { DEFAULT_ASSUMPTIONS, DEFAULT_COMMISSION_PCT } from "@/config/estimates";
import type { RequestContext } from "../auth/context";
import { DEFAULT_WORKSPACE_ID } from "../auth/constants";
import { hashPassword, hashToken, newToken, verifyPassword } from "../auth/crypto";
import { ROLE_LABELS } from "../auth/permissions";
import { planFor, seatUsage } from "../billing/entitlements";
import { getRepo } from "../db";
import { sendLinkEmail, type EmailResult } from "../email";
import { env, isDemoMode } from "../env";
import { ServiceError } from "../errors";
import type { Membership, Role, User, Workspace } from "../types";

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

function isAdminEmail(email: string) {
  return env.platformAdminEmails.includes(email);
}

export async function getUserByEmail(email: string): Promise<User | null> {
  const repo = await getRepo();
  const [user] = await repo.selectRows("users", { match: { email: normalizeEmail(email) }, limit: 1 });
  return user ?? null;
}

export function defaultCompanySettings(): Workspace["settings"] {
  return { commission_pct: DEFAULT_COMMISSION_PCT, default_fees: [], assumptions: DEFAULT_ASSUMPTIONS };
}

/** New company on a free trial, with the signer-up as owner. */
export async function signUp(input: { company: string; name: string; email: string; password: string }) {
  const repo = await getRepo();
  const email = normalizeEmail(input.email);
  if (await getUserByEmail(email)) throw new ServiceError("An account with this email already exists. Sign in instead.", 409);
  const user = await repo.insertRow("users", {
    email,
    name: input.name.trim(),
    password_hash: await hashPassword(input.password),
    is_platform_admin: isAdminEmail(email),
    last_login_at: null,
  });
  const company = await repo.createWorkspace({
    name: input.company.trim(),
    plan: "trial",
    subscription_status: "trialing",
    trial_ends_at: new Date(Date.now() + TRIAL_DAYS * 86_400_000).toISOString(),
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
  await repo.insertRow("login_tokens", { user_id: user.id, token_hash: hashToken(token), expires_at: new Date(Date.now() + 15 * 60_000).toISOString(), used_at: null });
  const result = await sendLinkEmail({
    to: user.email,
    subject: "Your EstateAssistant sign-in link",
    intro: "Use this link to sign in. It works once and expires in 15 minutes.",
    action: "Sign in",
    link: `${origin}/magic?token=${token}`,
  });
  return { ...result, known: true };
}

export async function consumeMagicLink(token: string): Promise<{ user: User; orgId: string }> {
  const repo = await getRepo();
  const [row] = await repo.selectRows("login_tokens", { match: { token_hash: hashToken(token) }, limit: 1 });
  if (!row || row.used_at || row.expires_at < new Date().toISOString()) throw new ServiceError("This sign-in link has expired or was already used. Request a new one.", 400);
  await repo.updateRow("login_tokens", row.id, { used_at: new Date().toISOString() });
  const user = await repo.getRow("users", row.user_id);
  if (!user) throw new ServiceError("Account not found.", 400);
  return { user, orgId: await defaultOrgFor(user.id) };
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
    throw new ServiceError(`Your ${planFor(company).name} plan includes ${seats.limit} team members (including pending invites). Upgrade or remove someone first.`, 402);
  // Replace any earlier pending invite for the same email.
  for (const old of await listPendingInvites(company.id)) if (old.email === email) await repo.deleteRows("invites", { id: old.id });
  const token = newToken();
  const invite = await repo.insertRow("invites", {
    org_id: company.id,
    email,
    role: input.role,
    token_hash: hashToken(token),
    invited_by: ctx.userId ?? "",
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
      is_platform_admin: isAdminEmail(invite.email),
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
export async function isDemoCompanyId(orgId: string) {
  const repo = await getRepo();
  return Boolean((await repo.getWorkspace(orgId))?.is_demo);
}
