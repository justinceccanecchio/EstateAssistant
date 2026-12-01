/** What the sign-in pages say after a Google sign-in. Only these fixed messages are ever shown. */
const NOTICES = {
  canceled: { tone: "info", text: "Google sign-in was canceled. Nothing changed. You can try again or sign in another way." },
  provider_error: { tone: "error", text: "Google couldn't complete the sign-in. Please try again, or sign in another way." },
  expired: { tone: "error", text: "That Google sign-in expired or was started in another tab. Please try again." },
  unavailable: { tone: "error", text: "Google sign-in isn't set up on this site yet. Please use your email instead." },
  email_unverified: { tone: "error", text: "Google hasn't confirmed the email on this account, so it can't be used to sign in here." },
  no_company: { tone: "error", text: "This account isn't part of a company yet. Ask for an invite." },
  other_google: { tone: "error", text: "This account is already connected to a different Google account. Use that Google account, or sign in another way." },
  no_admin_access: { tone: "error", text: "This Google account doesn't have admin access." },
  admin_confirm: { tone: "info", text: "Google confirmed who you are, but admin access needs a separate step: we've emailed you a link to confirm your address. After confirming, choose Continue with Google again." },
  admin_email_unavailable: { tone: "error", text: "Google confirmed who you are, but admin access also needs a confirmation link by email, and email isn't set up on this server yet. An administrator needs to add an email provider." },
} as const;

export type GoogleNoticeCode = keyof typeof NOTICES;

export const googleNotice = (code: unknown) => (typeof code === "string" && Object.hasOwn(NOTICES, code) ? NOTICES[code as GoogleNoticeCode] : null);
