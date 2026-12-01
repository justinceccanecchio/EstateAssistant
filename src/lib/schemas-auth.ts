import { z } from "zod";

const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(200);
const password = z.string().min(10, "Use at least 10 characters.").max(200);
export const RoleSchema = z.enum(["owner", "admin", "pricer", "staff"]);

/** Where to go after signing in: same-site paths only (never another site or an API route). */
export function safeNext(v: unknown, fallback = "/dashboard") {
  // Browsers read a backslash as a slash and drop tabs and newlines, so "/\\evil.test" would leave the site.
  if (typeof v !== "string" || v.length >= 300 || !v.startsWith("/") || /[\\\u0000-\u001f\u007f]/.test(v)) return fallback;
  const url = new URL(v, "http://same-site.invalid");
  return url.origin === "http://same-site.invalid" && !url.pathname.startsWith("/api/") ? v : fallback;
}
const next = z.string().max(300).optional();

export const SignUpSchema = z.object({
  next,
  company: z.string().trim().min(2, "Enter your business name.").max(120),
  name: z.string().trim().min(1, "Enter your name.").max(120),
  email,
  password,
});
export const SignInSchema = z.object({ next, email, password: z.string().min(1, "Enter your password.").max(200) });
export const MagicSchema = z.object({ email });
export const TokenSchema = z.object({ token: z.string().min(10).max(200) });
export const AcceptInviteSchema = z.object({
  token: z.string().min(10).max(200),
  name: z.string().trim().min(1).max(120).optional(),
  password: password.optional(),
});
export const InviteSchema = z.object({ email, role: RoleSchema });
export const RoleChangeSchema = z.object({ role: RoleSchema });
export const SwitchSchema = z.object({ orgId: z.string().uuid() });
export const DemoSchema = z.object({ role: z.enum(["owner", "pricer", "staff"]).default("owner") });

export const AdminCreateSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(120),
  email,
  password,
});
/** Sent with an emailed link when the account already has a password (see AccountProof). */
export const LinkProofSchema = z.object({ currentPassword: z.string().min(1, "Enter your password.").max(200).optional(), newPassword: password.optional() });
export const ForgotSchema = z.object({ email, audience: z.enum(["admin", "customer"]).default("customer") });
export const ResetSchema = z.object({ token: z.string().min(10).max(200), password });
export const VerifyConsumeSchema = z.object({ token: z.string().min(10).max(200), admin: z.boolean().optional() });

export const GoogleCompleteSchema = z.object({
  company: z.string().trim().min(2, "Enter your business name.").max(120),
  name: z.string().trim().min(1, "Enter your name.").max(120),
});
export const GoogleLinkSchema = z.object({ password: z.string().min(1, "Enter your password.").max(200) });
export const GoogleLinkConfirmSchema = z.object({ token: z.string().min(10).max(200) });
