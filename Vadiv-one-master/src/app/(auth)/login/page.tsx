import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth";
import { ActionForm } from "@/components/client/ActionForm";
import { loginAction } from "../actions";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getCurrentUser()) redirect("/");
  const { next } = await searchParams;
  return (
    <div className="w-full max-w-sm">
      <h2 className="text-2xl font-semibold">Sign in</h2>
      <p className="mb-6 mt-1 text-sm text-ink-500">Use your VADIV ONE work account.</p>
      <ActionForm action={loginAction} submitLabel="Sign in" submitClass="btn-primary w-full">
        <input type="hidden" name="next" value={next ?? "/"} />
        <label className="block"><span className="label">Email</span><input className="input" name="email" type="email" autoComplete="username" required autoFocus /></label>
        <label className="block"><span className="label">Password</span><input className="input" name="password" type="password" autoComplete="current-password" required /></label>
      </ActionForm>
      <div className="mt-4 text-sm"><Link href="/forgot-password" className="link">Forgot password?</Link></div>
      <p className="mt-8 rounded-lg bg-tan-50 p-3 text-xs text-tan-700 dark:bg-tan-700/20 dark:text-tan-300">Demo environment: demo accounts and password are listed in the README.</p>
    </div>
  );
}
