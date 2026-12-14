'use server';

import { supabase } from "@/lib/supabase";
import { cleanPersonName, extractReversalTargetId } from "@/lib/formatTransaction";
import type { TransactionRecord } from "@/types/ledger";

export interface LendEntry {
  transaction_id: string;
  person: string;
  amount: number; // outstanding amount currently owed
  originalAmount: number;
  returnedAmount: number;
  date: string;
  isSettled: boolean;
  note?: string;
}

export interface EnvelopeDetail {
  id: string;
  name: string;
  currentBalance: number;
  target_percentage: number;
  totalOutstandingLent: number;
  supposedBalance: number;
  activeLends: LendEntry[];
  settledLends: LendEntry[];
}

export async function getEnvelopeDetail(allocationId: string): Promise<EnvelopeDetail | null> {
  // 1. Fetch envelope balance and transactions in parallel
  const [
    { data: envelope, error: envErr },
    { data: allTxsRaw, error: txErr },
  ] = await Promise.all([
    supabase
      .from('allocation_balances')
      .select('id, name, target_percentage, balance')
      .eq('id', allocationId)
      .single(),
    supabase
      .from('transactions')
      .select(`
        id, type, parent_transaction_id, description, created_at,
        wallet_ledger ( amount, wallet_id, wallets ( name, group_type ) ),
        allocation_ledger ( amount, allocation_id )
      `)
      .order('created_at', { ascending: false }),
  ]);

  if (envErr || !envelope) return null;

  const currentBalance = Number(envelope.balance || 0);
  const targetPercentage = Number(envelope.target_percentage || 0);
  const allTxs = (allTxsRaw || []) as unknown as TransactionRecord[];

  if (txErr || allTxs.length === 0) {
    return {
      id: envelope.id,
      name: envelope.name,
      currentBalance,
      target_percentage: targetPercentage,
      totalOutstandingLent: 0,
      supposedBalance: currentBalance,
      activeLends: [],
      settledLends: [],
    };
  }

  // Track all reversed transaction IDs so reversed loans/settlements are excluded
  const reversedTxIds = new Set<string>();
  allTxs.forEach((tx) => {
    const targetId = extractReversalTargetId(tx.description);
    if (targetId) reversedTxIds.add(targetId);
  });

  const validTxs = allTxs.filter(
    (tx) => !tx.description?.startsWith('[REVERSAL]') && !reversedTxIds.has(tx.id)
  );

  const allLends: LendEntry[] = [];

  validTxs.forEach((tx) => {
    // Check if transaction is a LEND: wallet_ledger has positive entry in Utang Sakin
    const personLedger = tx.wallet_ledger?.find((l) => {
      const w = Array.isArray(l.wallets) ? l.wallets[0] : l.wallets;
      return w?.group_type === 'Utang Sakin (Receivable)' && Number(l.amount) > 0;
    });

    if (!personLedger) return;

    const walletInfo = Array.isArray(personLedger.wallets)
      ? personLedger.wallets[0]
      : personLedger.wallets;
    const personName = cleanPersonName(walletInfo?.name) || 'Unknown';

    // Aggregate all debits from this envelope for this loan (handles duplicate row splits)
    const matchingAllocEntries = (tx.allocation_ledger || []).filter(
      (al) => al.allocation_id === allocationId && Number(al.amount) < 0
    );

    if (matchingAllocEntries.length === 0) return;

    const originalDebitedCents = matchingAllocEntries.reduce(
      (sum, al) => sum + Math.round(Math.abs(Number(al.amount)) * 100),
      0
    );

    // Find valid (un-reversed) settlements that returned money to this envelope for this loan
    const settlements = validTxs.filter((s) => s.parent_transaction_id === tx.id);
    const returnedCents = settlements.reduce((sum, s) => {
      const returnedForEnv = (s.allocation_ledger || [])
        .filter((al) => al.allocation_id === allocationId && Number(al.amount) > 0)
        .reduce((acc, al) => acc + Math.round(Number(al.amount) * 100), 0);
      return sum + returnedForEnv;
    }, 0);

    const outstandingCents = Math.max(0, originalDebitedCents - returnedCents);
    const isSettled = outstandingCents === 0;

    allLends.push({
      transaction_id: tx.id,
      person: personName,
      amount: isSettled ? 0 : outstandingCents / 100,
      originalAmount: originalDebitedCents / 100,
      returnedAmount: returnedCents / 100,
      date: tx.created_at,
      isSettled,
      note: tx.description || '',
    });
  });

  const activeLends = allLends.filter((l) => !l.isSettled);
  const settledLends = allLends.filter((l) => l.isSettled);

  const totalOutstandingLentCents = activeLends.reduce(
    (sum, l) => sum + Math.round(l.amount * 100),
    0
  );
  const totalOutstandingLent = totalOutstandingLentCents / 100;
  const supposedBalance =
    (Math.round(currentBalance * 100) + totalOutstandingLentCents) / 100;

  return {
    id: envelope.id,
    name: envelope.name,
    currentBalance,
    target_percentage: targetPercentage,
    totalOutstandingLent,
    supposedBalance,
    activeLends,
    settledLends,
  };
}
