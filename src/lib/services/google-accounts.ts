import "server-only";
import { isApprovedAdminEmail, isPlatformAdminUser } from "../admin/access";
import { GOOGLE_PENDING_MINUTES } from "../auth/constants";
import { hashToken, newToken, verifyPassword } from "../auth/crypto";
import type { GoogleClaims } from "../auth/google";
import type { GoogleNoticeCode } from "../auth/google-notices";
import { can } from "../auth/permissions";
import { getRepo } from "../db";
import { canDeliverEmail, sendLinkEmail } from "../email";
import { ServiceError } from "../errors";
import { safeNext } from "../schemas-auth";
import type { PendingIdentity, User } from "../types";
import { acceptInvite, checkRateLimit, defaultCompanySettings, EMAIL_NOT_CONFIGURED_MESSAGE, getUserByEmail, listPendingInvites, lookupInvite, sendVerificationEmail } from "./accounts";

/**
 * What a verified Google sign-in leads to. Google proves who someone is at
 * Google; it never proves control of an existing account, and it never counts
 * as confirming an email for admin access. Google's email_verified only lets a
 * new address be used here; users.email_verified_at stays for delivered links, so
 * grants and revocations in lib/admin/access.ts hold.
 */
export type GoogleOutcome =
  | { kind: "session"; userId: string; orgId: string | null; redirect: string }
  | { kind: "pending"; token: string; expiresAt: string; redirect: "/signup/google" | "/signin/link-google" }
  | { kind: "notice"; code: GoogleNoticeCode; audience: Audience };

type Audience = PendingIdentity["audience"];

const pendingExpiry = () => new Date(Date.now() + GOOGLE_PENDING_MINUTES * 60_000).toISOString();
const MAX_PASSWORD_TRIES = 5;

async function createPending(claims: GoogleClaims & { email: string }, purpose: PendingIdentity["purpose"], next: string, audience: Audience, linkUserId: string | null): Promise<{ token: string; expiresAt: string }> {
  const repo = await getRepo();
  // One at a time per Google identity, and abandoned ones don't linger with someone's email.
  await repo.deleteRows("pending_identities", { provider: "google", subject: claims.subject });
  for (const old of await repo.selectRows("pending_identities", { lt: { field: "expires_at", value: new Date().toISOString() }, limit: 50 })) await repo.deleteRows("pending_identities", { id: old.id });
  const token = newToken();
  const expiresAt = pendingExpiry();
  await repo.insertRow("pending_identities", {
    token_hash: hashToken(token),
    purpose,
    provider: "google",
    subject: claims.subject,
    email: claims.email,
    name: claims.name || claims.email.split("@")[0],
    next,
    audience,
    link_user_id: linkUserId,
    proof_token_hash: null,
    attempts: 0,
    expires_at: expiresAt,
  });
  return { token, expiresAt };
}

/** The waiting sign-in behind this browser's cookie, if it's still valid. */
export async function loadPending(token: string | undefined, purpose: PendingIdentity["purpose"]): Promise<PendingIdentity | null> {
  if (!token) return null;
  const repo = await getRepo();
  const [row] = await repo.selectRows("pending_identities", { match: { token_hash: hashToken(token) }, limit: 1 });
  return row && row.purpose === purpose && row.expires_at > new Date().toISOString() ? row : null;
}

const inviteTokenFrom = (next: string) => /^\/invite\/([^/?#]+)/.exec(next)?.[1] ?? null;

/** An invite in the destination, addressed to this email. */
async function matchingInvite(next: string, email: string) {
  const token = inviteTokenFrom(next);
  if (!token) return null;
  const found = await lookupInvite(token);
  return found?.invite.email === email ? token : null;
}

/** Where a known account goes. Admin access is checked here as everywhere, and a company is never created. */
async function sessionFor(user: User, next: string, audience: Audience, origin: string): Promise<GoogleOutcome> {
  const repo = await getRepo();
  const isAdmin = await isPlatformAdminUser(user);
  const [membership] = await repo.selectRows("memberships", { match: { user_id: user.id }, order: { field: "created_at", ascending: true }, limit: 1 });
  const approved = !isAdmin && (await isApprovedAdminEmail(user.email));

  if (audience === "admin" && !isAdmin) return approved ? confirmAdminEmail(user, origin) : { kind: "notice", code: "no_admin_access", audience };
  if (membership) return { kind: "session", userId: user.id, orgId: membership.org_id, redirect: next };

  const invite = await matchingInvite(next, user.email);
  if (invite) {
    const { orgId } = await acceptInvite(invite, { userId: user.id });
    return { kind: "session", userId: user.id, orgId, redirect: "/dashboard" };
  }
  if (isAdmin) return { kind: "session", userId: user.id, orgId: null, redirect: next.startsWith("/admin") ? next : "/admin" };
  if (approved) return confirmAdminEmail(user, origin);
  return { kind: "notice", code: "no_company", audience };
}

/** An approved address still needs a delivered link before it can be an admin. */
async function confirmAdminEmail(user: User, origin: string): Promise<GoogleOutcome> {
  if (!canDeliverEmail()) return { kind: "notice", code: "admin_email_unavailable", audience: "admin" };
  try {
    await sendVerificationEmail(user, origin, "admin");
    return { kind: "notice", code: "admin_confirm", audience: "admin" };
  } catch (err) {
    console.error("admin confirmation email failed", err);
    return { kind: "notice", code: "admin_email_unavailable", audience: "admin" };
  }
}

/** Decide what a validated Google sign-in means. Only the subject identifies a returning user. */
export async function resolveGoogleSignIn(claims: GoogleClaims, next: string, audience: Audience, origin: string): Promise<GoogleOutcome> {
  const repo = await getRepo();
  const [identity] = await repo.selectRows("external_identities", { match: { provider: "google", subject: claims.subject }, limit: 1 });
  if (identity) {
    const user = await repo.getRow("users", identity.user_id);
    if (!user) return { kind: "notice", code: "provider_error", audience };
    await repo.updateRow("external_identities", identity.id, { last_login_at: new Date().toISOString(), ...(claims.email ? { email: claims.email } : {}) });
    return sessionFor(user, next, audience, origin);
  }

  const { email } = claims;
  if (!email || !claims.emailVerified) return { kind: "notice", code: "email_unverified", audience };
  const verified = { ...claims, email };

  const existing = await getUserByEmail(email);
  if (existing) {
    const [other] = await repo.selectRows("external_identities", { match: { user_id: existing.id, provider: "google" }, limit: 1 });
    if (other) return { kind: "notice", code: "other_google", audience };
    return { kind: "pending", ...(await createPending(verified, "link", next, audience, existing.id)), redirect: "/signin/link-google" };
  }

  // A new person who doesn't need a business of their own: an invited teammate or an approved admin.
  const approved = await isApprovedAdminEmail(email);
  if (audience === "admin" && !approved) return { kind: "notice", code: "no_admin_access", audience };
  if (approved || (await matchingInvite(next, email))) {
    const account = await repo.createGoogleAccount({ subject: claims.subject, email, name: verified.name || email.split("@")[0], company: null });
    if (!account.userId) return { kind: "pending", ...(await createPending(verified, "link", next, audience, (await getUserByEmail(email))?.id ?? null)), redirect: "/signin/link-google" };
    return sessionFor((await repo.getRow("users", account.userId))!, next, audience, origin);
  }
  return { kind: "pending", ...(await createPending(verified, "setup", next, audience, null)), redirect: "/signup/google" };
}

/** The short business-setup step for a new customer. Safe to submit twice. */
export async function completeGoogleSetup(token: string | undefined, input: { company: string; name: string }, origin: string): Promise<GoogleOutcome> {
  const pending = await loadPending(token, "setup");
  if (!pending) throw new ServiceError("That Google sign-in expired. Please choose Continue with Google again.", 400, { code: "expired" });
  const repo = await getRepo();
  const account = await repo.createGoogleAccount({
    subject: pending.subject,
    email: pending.email,
    name: input.name,
    company: { name: input.company, settings: defaultCompanySettings() },
  });
  if (account.outcome === "email_taken") {
    // Someone signed up with this email since; it now needs proof like any existing account.
    const existing = await getUserByEmail(pending.email);
    if (!existing) throw new ServiceError("Please choose Continue with Google again.", 409, { code: "expired" });
    await repo.updateRow("pending_identities", pending.id, { purpose: "link", link_user_id: existing.id });
    return { kind: "pending", token: token!, expiresAt: pending.expires_at, redirect: "/signin/link-google" };
  }
  await repo.deleteRows("pending_identities", { id: pending.id });
  if (account.outcome === "existing") return sessionFor((await repo.getRow("users", account.userId))!, pending.next, pending.audience, origin);
  return { kind: "session", userId: account.userId, orgId: account.orgId, redirect: pending.next === "/dashboard" ? "/projects/new" : safeNext(pending.next, "/projects/new") };
}

/** Add the identity to the account using the given write. Safe to repeat; refuses if the account has a different Google account. */
async function attachIdentity(pending: PendingIdentity, user: User, link: (row: { user_id: string; subject: string; email: string }) => Promise<boolean>) {
  const repo = await getRepo();
  if (await link({ user_id: user.id, subject: pending.subject, email: pending.email })) return;
  const [same] = await repo.selectRows("external_identities", { match: { provider: "google", subject: pending.subject, user_id: user.id }, limit: 1 });
  if (same) return;
  await repo.deleteRows("pending_identities", { id: pending.id });
  throw new ServiceError("This account is already connected to a different Google account.", 409);
}

async function finishLink(pending: PendingIdentity, user: User, origin: string): Promise<GoogleOutcome> {
  await (await getRepo()).deleteRows("pending_identities", { id: pending.id });
  return sessionFor(user, pending.next, pending.audience, origin);
}

async function linkingAccount(token: string | undefined) {
  const pending = await loadPending(token, "link");
  if (!pending?.link_user_id) throw new ServiceError("That Google sign-in expired. Please choose Continue with Google again.", 400, { code: "expired" });
  const user = await (await getRepo()).getRow("users", pending.link_user_id);
  if (!user) throw new ServiceError("That Google sign-in expired. Please choose Continue with Google again.", 400, { code: "expired" });
  return { pending, user };
}

/** Prove control of the existing account with its password, then link. */
export async function linkWithPassword(token: string | undefined, password: string, origin: string): Promise<GoogleOutcome> {
  const repo = await getRepo();
  const { pending, user } = await linkingAccount(token);
  // Counted on the record as well, so the limit holds across server instances.
  if (pending.attempts >= MAX_PASSWORD_TRIES) {
    await repo.deleteRows("pending_identities", { id: pending.id });
    throw new ServiceError("Too many attempts. Please choose Continue with Google again, or reset your password.", 429, { code: "expired" });
  }
  await repo.updateRow("pending_identities", pending.id, { attempts: pending.attempts + 1 });
  if (!(await verifyPassword(password, user.password_hash))) throw new ServiceError("That password isn't correct.", 401);
  // Holding both the Google account and the password shows this is one person, so nothing else changes.
  await attachIdentity(pending, user, (row) => repo.linkExternalIdentity({ ...row, provider: "google" }));
  return finishLink(pending, user, origin);
}

/** Prove control of the existing account's mailbox. The link only works in this browser. */
export async function sendLinkProof(token: string | undefined, origin: string): Promise<{ expiresAt: string }> {
  const { pending, user } = await linkingAccount(token);
  if (!canDeliverEmail()) throw new ServiceError(EMAIL_NOT_CONFIGURED_MESSAGE, 503);
  checkRateLimit(`google-link:${pending.id}`, 3);
  const repo = await getRepo();
  const proof = newToken();
  const expiresAt = pendingExpiry();
  await repo.updateRow("pending_identities", pending.id, { proof_token_hash: hashToken(proof), expires_at: expiresAt });
  await sendLinkEmail({
    to: user.email,
    subject: "Connect Google to your EstateAssistant account",
    intro: `Use this link to connect your Google sign-in to your EstateAssistant account. It works once, only in the browser where you asked for it, and expires in ${GOOGLE_PENDING_MINUTES} minutes. ${user.email_verified_at || !user.password_hash ? "" : "Connecting this way removes the account's current password and signs out every device. "}If this wasn't you, ignore this email and nothing changes.`,
    action: "Connect Google",
    link: `${origin}/signin/link-google?proof=${proof}`,
  });
  return { expiresAt };
}

/** Team members or invites the person finishing a claim should check. */
async function hasOthersToReview(userId: string, orgId: string | null) {
  if (!orgId) return false;
  const repo = await getRepo();
  const [membership] = await repo.selectRows("memberships", { match: { user_id: userId, org_id: orgId }, limit: 1 });
  if (!membership || !can(membership.role, "members")) return false;
  const members = await repo.countRows("memberships", { match: { org_id: orgId } });
  return members > 1 || (await listPendingInvites(orgId)).length > 0;
}

/**
 * Finish linking from the emailed link. On a confirmed account the password stays:
 * confirming already required the mailbox owner to know or replace it (see
 * confirmAccount in ./accounts). On a never-confirmed account, whoever set the password may not own this mailbox,
 * so the claim ends their access: the password, sessions and one-time links go, all
 * in one transaction with the link. Someone who knows the password keeps it by using
 * the password route instead. Business data stays, and people the earlier holder may
 * have added can't be told apart from real teammates, so the owner is sent to review them.
 */
export async function confirmLinkProof(token: string | undefined, proof: string, origin: string): Promise<GoogleOutcome> {
  const { pending, user } = await linkingAccount(token);
  if (!pending.proof_token_hash || pending.proof_token_hash !== hashToken(proof)) throw new ServiceError("This link has expired or was opened in a different browser. Please choose Continue with Google again.", 400, { code: "expired" });
  const repo = await getRepo();
  await attachIdentity(pending, user, (row) => repo.claimAccountWithGoogle(row));
  const outcome = await finishLink(pending, (await repo.getRow("users", user.id)) ?? user, origin);
  if (!user.email_verified_at && outcome.kind === "session" && pending.audience === "customer" && (await hasOthersToReview(user.id, outcome.orgId))) return { ...outcome, redirect: "/team?review=access" };
  return outcome;
}
