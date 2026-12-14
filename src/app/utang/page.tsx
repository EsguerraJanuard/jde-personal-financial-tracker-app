import { supabase } from "@/lib/supabase";
import {
  OFFSET_ALLOCATION_IDS,
  cleanPersonName,
  extractReversalTargetId,
} from "@/lib/formatTransaction";
import type {
  AllocationBalance,
  DefaultDestination,
  LoanRecord,
  TransactionRecord,
  WalletBalance,
} from "@/types/ledger";
import UtangClient from "@/components/UtangClient";

export const revalidate = 0;

export default async function UtangPage() {
  const [
    { data: walletsRaw },
    { data: allocsRaw },
    { data: allTxsRaw },
  ] = await Promise.all([
    supabase.from('wallet_balances').select('*').order('name'),
    supabase.from('allocation_balances').select('*').order('name'),
    supabase
      .from('transactions')
      .select(`
        id, type, parent_transaction_id, description, created_at,
        wallet_ledger ( amount, wallet_id, wallets ( name, group_type ) ),
        allocation_ledger ( amount, allocation_id )
      `)
      .order('created_at', { ascending: false }),
  ]);

  const wallets = (walletsRaw || []) as WalletBalance[];
  const allocs = (allocsRaw || []) as AllocationBalance[];
  const allTxs = (allTxsRaw || []) as unknown as TransactionRecord[];

  const physicalWallets = wallets.filter((w) => w.group_type === 'Frequent');
  const visibleAllocations = allocs.filter(
    (a) => !(OFFSET_ALLOCATION_IDS as readonly string[]).includes(a.id)
  );

  // Exclude reversed transactions and [REVERSAL] records from debt calculations
  const reversedTxIds = new Set<string>();
  allTxs.forEach((tx) => {
    const targetId = extractReversalTargetId(tx.description);
    if (targetId) reversedTxIds.add(targetId);
  });

  const validTxs = allTxs.filter(
    (tx) => !tx.description?.startsWith('[REVERSAL]') && !reversedTxIds.has(tx.id)
  );

  const activeReceivables: LoanRecord[] = [];
  const activePayables: LoanRecord[] = [];

  validTxs.forEach((tx) => {
    const personLedger = tx.wallet_ledger?.find((l) => {
      const w = Array.isArray(l.wallets) ? l.wallets[0] : l.wallets;
      return (
        w?.group_type === 'Utang Sakin (Receivable)' ||
        w?.group_type === 'Utang Ko (Payable)'
      );
    });

    if (!personLedger) return;

    const walletInfo = Array.isArray(personLedger.wallets)
      ? personLedger.wallets[0]
      : personLedger.wallets;
    const personName = cleanPersonName(walletInfo?.name);
    const groupType = walletInfo?.group_type;
    const ledgerAmount = Number(personLedger.amount);

    const isLend = groupType === 'Utang Sakin (Receivable)' && ledgerAmount > 0;
    const isBorrow = groupType === 'Utang Ko (Payable)' && ledgerAmount < 0;

    if (!isLend && !isBorrow) return;

    const principalCents = Math.round(Math.abs(ledgerAmount) * 100);
    const linkedSettlements = validTxs.filter((s) => s.parent_transaction_id === tx.id);

    const settledCents = linkedSettlements.reduce((sum, sTx) => {
      const sLedger = sTx.wallet_ledger?.find((l) => {
        if (personLedger.wallet_id && l.wallet_id) {
          return l.wallet_id === personLedger.wallet_id;
        }
        const sw = Array.isArray(l.wallets) ? l.wallets[0] : l.wallets;
        return cleanPersonName(sw?.name) === personName && sw?.group_type === groupType;
      });
      return sum + (sLedger ? Math.round(Math.abs(Number(sLedger.amount)) * 100) : 0);
    }, 0);

    const remainingCents = principalCents - settledCents;

    if (remainingCents > 0) {
      let defaultDestinations: DefaultDestination[] = [];
      if (isLend && tx.allocation_ledger) {
        const remainingByAllocCents = new Map<string, number>();

        tx.allocation_ledger.forEach((al) => {
          const amt = Number(al.amount);
          if (
            al.allocation_id &&
            amt < 0 &&
            !(OFFSET_ALLOCATION_IDS as readonly string[]).includes(al.allocation_id)
          ) {
            const prev = remainingByAllocCents.get(al.allocation_id) || 0;
            remainingByAllocCents.set(
              al.allocation_id,
              prev + Math.round(Math.abs(amt) * 100)
            );
          }
        });

        // Subtract prior valid partial settlements per envelope to avoid Hare Quota drift
        linkedSettlements.forEach((sTx) => {
          sTx.allocation_ledger?.forEach((al) => {
            const amt = Number(al.amount);
            if (al.allocation_id && amt > 0 && remainingByAllocCents.has(al.allocation_id)) {
              const prev = remainingByAllocCents.get(al.allocation_id) || 0;
              remainingByAllocCents.set(
                al.allocation_id,
                Math.max(0, prev - Math.round(amt * 100))
              );
            }
          });
        });

        defaultDestinations = Array.from(remainingByAllocCents.entries())
          .filter(([, cents]) => cents > 0)
          .map(([allocation_id, cents]) => ({
            allocation_id,
            amount: cents / 100,
          }));
      }

      const loanRecord: LoanRecord = {
        id: tx.id,
        person_name: personName || 'Unknown',
        description: tx.description || (isLend ? 'Lent Money' : 'Borrowed Money'),
        date: tx.created_at,
        principal: principalCents / 100,
        settled: settledCents / 100,
        remaining: remainingCents / 100,
        defaultDestinations,
      };

      if (isLend) activeReceivables.push(loanRecord);
      else if (isBorrow) activePayables.push(loanRecord);
    }
  });

  return (
    <UtangClient
      receivables={activeReceivables}
      payables={activePayables}
      physicalWallets={physicalWallets}
      allocations={visibleAllocations}
    />
  );
}
