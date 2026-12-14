import { supabase } from "@/lib/supabase";
import { OFFSET_ALLOCATION_IDS, cleanPersonName } from "@/lib/formatTransaction";
import type { AllocationBalance, DebtorSummary, WalletBalance } from "@/types/ledger";
import TransactionForm from "@/components/TransactionForm";

export const revalidate = 0;

export default async function TransactionPage() {
  const [
    { data: walletsRaw },
    { data: allocationsRaw },
  ] = await Promise.all([
    supabase.from('wallet_balances').select('*').order('name'),
    supabase.from('allocation_balances').select('*').order('name'),
  ]);

  const wallets = (walletsRaw || []) as WalletBalance[];
  const allocations = (allocationsRaw || []) as AllocationBalance[];

  const physicalWallets = wallets.filter((w) => w.group_type === 'Frequent');

  // Extract Utang Sakin (Receivable) wallets for debtor suggestions and autocomplete
  const utangSakinWallets = wallets.filter((w) => w.group_type === 'Utang Sakin (Receivable)');

  // Active debtors (currently have unpaid balance > 0), sorted by balance descending
  const activeDebtors: DebtorSummary[] = utangSakinWallets
    .filter((w) => Number(w.balance) > 0)
    .sort((a, b) => Number(b.balance) - Number(a.balance))
    .map((w) => ({
      id: w.id,
      name: cleanPersonName(w.name),
      balance: Number(w.balance),
    }));

  // All existing debtor contact names (including settled ones) for autocomplete
  const allContacts = Array.from(
    new Set(utangSakinWallets.map((w) => cleanPersonName(w.name)))
  ).filter(Boolean);

  const visibleAllocations = allocations.filter(
    (a) => !(OFFSET_ALLOCATION_IDS as readonly string[]).includes(a.id)
  );

  return (
    <main className="flex-1 w-full max-w-md mx-auto min-h-screen flex flex-col bg-black">
      <TransactionForm
        wallets={physicalWallets}
        allocations={visibleAllocations}
        debtors={activeDebtors}
        contacts={allContacts}
      />
    </main>
  );
}
