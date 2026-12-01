/** The seeded demo company (local demo mode). */
export const DEFAULT_WORKSPACE_ID = "00000000-0000-4000-8000-000000000001";
export const DEFAULT_WORKSPACE_NAME = "Heritage Estate Services (demo)";
export const SESSION_COOKIE = "ea_session";
export const SESSION_DAYS = 30;
/** Holds a real session's token while someone explores the demo company, so Exit demo can restore it. */
export const RETURN_COOKIE = "ea_return_session";
export const DEMO_SESSION_HOURS = 8;
/** Holds state, nonce and PKCE values while someone is at Google. */
export const GOOGLE_FLOW_COOKIE = "ea_google_flow";
/** Points to a verified Google sign-in waiting for business setup or account proof. */
export const GOOGLE_PENDING_COOKIE = "ea_google_pending";
/** How long that waiting sign-in lasts: its record, its cookie and any emailed link all end together. */
export const GOOGLE_PENDING_MINUTES = 30;
