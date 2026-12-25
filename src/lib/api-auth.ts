import * as auth from "./auth";

// The session checks of the pages (auth.ts), for API routes: without a session they answer 401, never the login page
const SIGNED_OUT = "/api/auth/signed-out";
export const requireAdmin = () => auth.requireAdmin(SIGNED_OUT, SIGNED_OUT);
export const requireUser = () => auth.requireUser(SIGNED_OUT);
