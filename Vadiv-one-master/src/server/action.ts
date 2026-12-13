import "server-only";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { safeMessage } from "./errors";

export type ActionState = { ok?: boolean; error?: string; message?: string; data?: unknown } | null;

/** Wrap a server action body: converts thrown errors to a safe message and revalidates pages. */
export async function run(fn: () => Promise<string | void | { message?: string; data?: unknown }>, revalidate: string | string[] = "/"): Promise<ActionState> {
  try {
    const r = await fn();
    for (const p of Array.isArray(revalidate) ? revalidate : [revalidate]) revalidatePath(p, "layout");
    if (typeof r === "string") return { ok: true, message: r };
    return { ok: true, message: r?.message ?? "Saved", data: r?.data };
  } catch (e) {
    unstable_rethrow(e); // let redirect()/notFound() through
    return { ok: false, error: safeMessage(e) };
  }
}

// FormData helpers
export const str = (f: FormData, k: string) => (f.get(k) as string | null)?.trim() ?? "";
export const optStr = (f: FormData, k: string) => str(f, k) || null;
export const int = (f: FormData, k: string, d = 0) => {
  const v = str(f, k);
  if (v === "") return d;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${k} must be a number`);
  return Math.trunc(n);
};
export const num = (f: FormData, k: string, d = 0) => {
  const v = str(f, k);
  const n = v === "" ? d : Number(v);
  if (!Number.isFinite(n)) throw new Error(`${k} must be a number`);
  return n;
};
export const bool = (f: FormData, k: string) => f.get(k) === "on" || f.get(k) === "true";
export const date = (f: FormData, k: string) => {
  const v = str(f, k);
  return v ? new Date(`${v}T00:00:00+05:30`) : null;
};
