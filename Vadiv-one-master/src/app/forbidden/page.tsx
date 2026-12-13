import Link from "next/link";
export default async function Forbidden({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { p } = await searchParams;
  return (
    <div className="grid min-h-screen place-items-center p-6 text-center">
      <div>
        <h1 className="text-2xl font-semibold">Access denied</h1>
        <p className="mt-2 text-sm text-ink-500">Your role does not include {p ? <code>{p}</code> : "this permission"}. Ask an administrator if you need access.</p>
        <Link href="/" className="btn-primary mt-6">Go to dashboard</Link>
      </div>
    </div>
  );
}
