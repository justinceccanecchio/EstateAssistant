import { z } from "zod";

const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(200);
const password = z.string().min(10, "Use at least 10 characters.").max(200);
export const RoleSchema = z.enum(["owner", "admin", "pricer", "staff"]);

export const SignUpSchema = z.object({
  company: z.string().trim().min(2, "Enter your company name.").max(120),
  name: z.string().trim().min(1, "Enter your name.").max(120),
  email,
  password,
});
export const SignInSchema = z.object({ email, password: z.string().min(1, "Enter your password.").max(200) });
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
