export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen md:grid-cols-2">
      <div className="hidden flex-col justify-between bg-[#10251a] p-10 text-white md:flex">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-md bg-tan-500 text-lg font-black text-[#10251a]">V</div>
          <div><div className="font-bold tracking-wide">VADIV ONE</div><div className="text-xs uppercase tracking-widest text-tan-300">Vadiv Footwear</div></div>
        </div>
        <div>
          <h1 className="max-w-md text-3xl font-semibold leading-tight">One system for every pair — from the workshop in Jalna to every franchise counter.</h1>
          <p className="mt-4 max-w-md text-sm text-stone-300">Inventory, POS, franchise operations, purchasing, HR, finance and demand planning on a single shared ledger.</p>
        </div>
        <div className="text-xs text-stone-400">Handcrafted men&apos;s footwear · Kolhapuris · Loafers · Boots</div>
      </div>
      <div className="flex items-center justify-center p-6">{children}</div>
    </div>
  );
}
