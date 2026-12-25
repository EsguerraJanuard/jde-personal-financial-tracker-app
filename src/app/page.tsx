import { supabase } from "@/lib/supabase";
import { OFFSET_ALLOCATION_IDS, extractReversalTargetId } from "@/lib/formatTransaction";
import type { AllocationBalance, TransactionRecord, WalletBalance } from "@/types/ledger";
import DashboardClient from "@/components/DashboardClient";

export const revalidate = 0;

export default async function Home() {
  // Parallelize top-level database queries for maximum performance
  const [
    { data: walletsRaw },
    { data: allocationsRaw },
    { data: recentTransactionsRaw },
    { data: reversalsRaw },
  ] = await Promise.all([
    supabase.from("wallet_balances").select("*").order("name"),
    supabase.from("allocation_balances").select("*").order("name"),
    supabase
      .from('transactions')
      .select(`
        id, type, description, created_at,
        wallet_ledger ( amount, wallets ( name, group_type ) ),
        allocation_ledger ( amount, allocation_id, allocations ( name ) )
      `)
      .or('description.is.null,description.neq.Initial System Seeding')
      .order('created_at', { ascending: false })
      .limit(3),
    supabase.from('transactions').select('description').like('description', '[REVERSAL] %'),
  ]);

  const wallets = (walletsRaw || []) as WalletBalance[];
  const allocations = (allocationsRaw || []) as AllocationBalance[];
  const recentTransactions = (recentTransactionsRaw || []) as unknown as TransactionRecord[];

  const physicalWallets = wallets.filter((w) => w.group_type === 'Frequent');

  // DYNAMIC DEBT CLASSIFICATION
  const debtWallets = wallets.filter((w) =>
    ['Utang Sakin (Receivable)', 'Utang Ko (Payable)'].includes(w.group_type)
  );
  const receivables = debtWallets.filter((w) => Number(w.balance) > 0);
  const payables = debtWallets.filter((w) => Number(w.balance) < 0);

  const totalPhysical = physicalWallets.reduce((sum, w) => sum + Number(w.balance), 0);
  const totalReceivables = receivables.reduce((sum, w) => sum + Number(w.balance), 0);
  const totalPayables = payables.reduce((sum, w) => sum + Number(w.balance), 0);

  const totalMoney = totalPhysical + totalReceivables;

  const validAllocations = allocations.filter(
    (a) => !(OFFSET_ALLOCATION_IDS as readonly string[]).includes(a.id)
  );

  const reversedIds = Array.from(
    new Set(
      (reversalsRaw || [])
        .map((r) => extractReversalTargetId(r.description))
        .filter((id): id is string => Boolean(id))
    )
  );

  return (
    <DashboardClient
      physicalWallets={physicalWallets}
      allocations={validAllocations}
      totalMoney={totalMoney}
      totalReceivables={totalReceivables}
      totalPayables={totalPayables}
      recentTransactions={recentTransactions}
      reversedIds={reversedIds}
    />
  );
}
