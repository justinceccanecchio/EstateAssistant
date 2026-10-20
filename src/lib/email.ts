import "server-only";
import { env, isDemoMode, isEmailConfigured } from "./env";

export interface EmailResult {
  delivered: boolean;
  /** Demo mode only: the link to show on screen when no email provider is configured. */
  demoLink?: string;
}

/**
 * Send a transactional email through Resend when configured. In local demo
 * mode without a provider, the link is returned so the UI can show it
 * (clearly labeled) instead of silently dropping it.
 */
/**
 * Development/test transport: store messages in the local data file instead
 * of sending them (EMAIL_TRANSPORT=outbox). Only allowed with local storage,
 * never on a shared Supabase deployment.
 */
export const isOutboxTransport = () => process.env.EMAIL_TRANSPORT?.trim() === "outbox" && isDemoMode();

/** Can this server deliver email (so an emailed link proves someone owns the address)? */
export const canDeliverEmail = () => isEmailConfigured() || isOutboxTransport();

export async function sendLinkEmail(opts: { to: string; subject: string; intro: string; link: string; action: string }): Promise<EmailResult> {
  // An explicit test transport always wins, so tests never send real email even if a key is present.
  if (isOutboxTransport()) {
    const { getRepo } = await import("./db");
    await (await getRepo()).insertRow("email_outbox", { to: opts.to, subject: opts.subject, link: opts.link });
    return { delivered: true };
  }
  if (!isEmailConfigured()) {
    if (isDemoMode()) {
      console.info(`[email:demo] ${opts.subject} → ${opts.to}: ${opts.link}`);
      return { delivered: false, demoLink: opts.link };
    }
    throw new Error("Email isn't configured on this server (set RESEND_API_KEY).");
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.resendApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.emailFrom,
      to: [opts.to],
      subject: opts.subject,
      text: `${opts.intro}\n\n${opts.action}: ${opts.link}\n\nIf you didn't expect this email, you can ignore it.`,
      html: `<p>${escapeHtml(opts.intro)}</p><p><a href="${escapeHtml(opts.link)}">${escapeHtml(opts.action)}</a></p><p style="color:#78716c;font-size:12px">If you didn't expect this email, you can ignore it.</p>`,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Email could not be sent (${res.status}).`);
  return { delivered: true };
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
