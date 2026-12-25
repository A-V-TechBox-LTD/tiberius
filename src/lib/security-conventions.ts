/**
 * Security conventions for the webapp.
 *
 * Pre-push checklist — every box must pass:
 * [ ] All client input validated with zod
 * [ ] Drizzle query builder only — no string SQL concatenation
 * [ ] Every query has .limit()
 * [ ] No secrets in code or NEXT_PUBLIC_ vars
 * [ ] All mutating routes verify ownership
 * [ ] Only needed fields returned — no full DB rows with sensitive columns
 * [ ] HTTP security headers present in next.config.ts
 * [ ] No stack traces, file paths, or DB errors surfaced to client
 * [ ] Container runs as non-root user
 * [ ] No console.log of sensitive data
 */

export const SECURITY_CONVENTIONS = {
  maxQueryLimit: 100,
  sessionCookie: "webapp-user-session",
  formerAdminCookie: "webapp-admin-session",   // administrators had their own until v0.1.232: still read, so nobody is signed out by the update
  loginRateLimit: { limit: 10, windowMs: 60_000 },
} as const;
