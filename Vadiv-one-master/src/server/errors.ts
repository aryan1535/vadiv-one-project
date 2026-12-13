/** An error whose message is safe to show to the user. Anything else is logged and replaced with a generic message. */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserError";
  }
}
export class AuthzError extends UserError {
  constructor(message = "You do not have permission to perform this action") {
    super(message);
    this.name = "AuthzError";
  }
}

export function safeMessage(e: unknown): string {
  if (e instanceof UserError) return e.message;
  // Prisma unique constraint violation
  if (typeof e === "object" && e && "code" in e && (e as { code: string }).code === "P2002") {
    const target = (e as { meta?: { target?: string[] | string } }).meta?.target;
    return `A record with this ${Array.isArray(target) ? target.join(", ") : target ?? "value"} already exists`;
  }
  if (e instanceof Error && e.name === "ZodError") {
    const issues = (e as unknown as { issues: { path: (string | number)[]; message: string }[] }).issues;
    return issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
  }
  console.error("[VADIV] Unexpected error:", e);
  return "Something went wrong. The error has been logged.";
}
