import { Button } from '@/components/ui/button';
import { ApiStatus } from '@/features/system-status/api-status';

const EXAMPLE_ENTRIES = [
  { account: "Asha's wallet", debit: '₹500.00', credit: '' },
  { account: "Ravi's wallet", debit: '', credit: '₹500.00' },
];

export function LandingPage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b py-5">
        <p className="font-semibold">Digital Wallet</p>
        <ApiStatus />
      </header>

      <main className="grid flex-1 items-center gap-12 py-16 md:grid-cols-2">
        <div>
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Every rupee has two sides.
          </h1>
          <p className="mt-5 max-w-prose text-lg text-muted-foreground">
            A simulated INR wallet platform built around a double-entry ledger. Accounts, wallets
            and transfers are in development.
          </p>
          <Button asChild className="mt-8">
            <a href="/api/docs">Open API documentation</a>
          </Button>
        </div>

        <div className="rounded-lg border bg-card p-6">
          <table className="w-full text-sm tabular-nums">
            <caption className="pb-4 text-left text-muted-foreground">
              Example: how a ₹500 transfer is recorded
            </caption>
            <thead>
              <tr className="border-b text-left">
                <th scope="col" className="py-2 font-medium">
                  Account
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Debit
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Credit
                </th>
              </tr>
            </thead>
            <tbody>
              {EXAMPLE_ENTRIES.map((entry) => (
                <tr key={entry.account} className="border-b">
                  <th scope="row" className="py-3 text-left font-normal">
                    {entry.account}
                  </th>
                  <td className="py-3 text-right">{entry.debit}</td>
                  <td className="py-3 text-right">{entry.credit}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <th scope="row" className="pt-3 text-left">
                  Total
                </th>
                <td className="pt-3 text-right">₹500.00</td>
                <td className="pt-3 text-right">₹500.00</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </main>

      <footer className="border-t py-5 text-sm text-muted-foreground">
        All money on this platform is simulated.
      </footer>
    </div>
  );
}
