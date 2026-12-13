import Link from "next/link";
import { ActionForm } from "@/components/client/ActionForm";
import { forgotPasswordAction } from "../actions";

export default function ForgotPage() {
  return (
    <div className="w-full max-w-sm">
      <h2 className="text-2xl font-semibold">Forgot password</h2>
      <p className="mb-6 mt-1 text-sm text-ink-500">We&apos;ll send a reset link valid for 30 minutes.</p>
      <ActionForm action={forgotPasswordAction} submitLabel="Send reset link" submitClass="btn-primary w-full">
        <label className="block"><span className="label">Email</span><input className="input" name="email" type="email" required /></label>
      </ActionForm>
      <div className="mt-4 text-sm"><Link href="/login" className="link">Back to sign in</Link></div>
    </div>
  );
}
