import Link from "next/link";
import { ActionForm } from "@/components/client/ActionForm";
import { resetPasswordAction } from "../actions";

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <div className="w-full max-w-sm">
      <h2 className="mb-6 text-2xl font-semibold">Choose a new password</h2>
      <ActionForm action={resetPasswordAction} submitLabel="Update password" submitClass="btn-primary w-full">
        <input type="hidden" name="token" value={token ?? ""} />
        <label className="block"><span className="label">New password (min 10 chars, letters + numbers)</span><input className="input" name="password" type="password" required minLength={10} /></label>
        <label className="block"><span className="label">Confirm password</span><input className="input" name="confirm" type="password" required /></label>
      </ActionForm>
      <div className="mt-4 text-sm"><Link href="/login" className="link">Back to sign in</Link></div>
    </div>
  );
}
