'use server';

import { supabase } from "@/lib/supabase";
import { cleanPersonName } from "@/lib/formatTransaction";
import type {
  AllocationBalance,
  ProcessTransactionPayload,
  SourceSplitInput,
} from "@/types/ledger";
import { revalidatePath } from "next/cache";

export async function resolvePersonWallet(person_name: string, group_type: string) {
  const displayBase = cleanPersonName(person_name);
  const cleanName = displayBase.toLowerCase();
  if (!cleanName) {
    throw new Error('Person name is required.');
  }

  // 1. Check if it already exists in the target group
  const { data: groupWallets, error: groupErr } = await supabase
    .from('wallets')
    .select('id, name')
    .eq('group_type', group_type);
  if (groupErr) throw new Error(groupErr.message);

  const existing = groupWallets?.find((w) => cleanPersonName(w.name).toLowerCase() === cleanName);
  if (existing) return existing.id;

  // 2. Need to create a new one. Ensure global uniqueness by appending \u200B
  const { data: allWallets, error: allErr } = await supabase.from('wallets').select('name');
  if (allErr) throw new Error(allErr.message);

  const takenNames = new Set(allWallets?.map((w) => w.name) || []);

  let finalName = displayBase;
  while (takenNames.has(finalName)) {
    finalName += '\u200B';
  }

  const { data: newWallet, error } = await supabase
    .from('wallets')
    .insert([{ name: finalName, group_type }])
    .select('id')
    .single();
  if (error) throw new Error(error.message);

  return newWallet.id;
}

function validatePositiveSplits(
  items: SourceSplitInput[] | undefined,
  expectedCents: number,
  label: string
): Array<{ allocation_id: string; amount: number }> {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error(`${label} cannot be empty.`);
  }

  let sumCents = 0;
  const normalized: Array<{ allocation_id: string; amount: number }> = [];

  for (const item of items) {
    const val = Number(item.amount);
    if (!item.allocation_id) {
      throw new Error(`Invalid allocation selected in ${label}.`);
    }
    if (!Number.isFinite(val) || val <= 0) {
      throw new Error(`All amounts in ${label} must be strictly greater than 0.`);
    }
    const cents = Math.round(val * 100);
    if (cents <= 0) {
      throw new Error(`All amounts in ${label} must be at least ₱0.01.`);
    }
    sumCents += cents;
    normalized.push({ allocation_id: item.allocation_id, amount: cents / 100 });
  }

  if (sumCents !== expectedCents) {
    throw new Error(`${label} total must exactly equal the transaction amount.`);
  }

  return normalized;
}

function distributeByHareQuota(
  amountInCents: number,
  activeAllocs: AllocationBalance[]
): Array<{ id: string; name: string; cents: number }> {
  const totalPercentage = activeAllocs.reduce((sum, a) => sum + Number(a.target_percentage), 0);
  if (totalPercentage <= 0) {
    throw new Error('No active allocations found.');
  }

  let allocatedCents = 0;
  const cuts = activeAllocs.map((a) => {
    const exactCents = amountInCents * (Number(a.target_percentage) / totalPercentage);
    const floorCents = Math.floor(exactCents);
    const remainder = exactCents - floorCents;
    allocatedCents += floorCents;
    return { id: a.id, name: a.name, cents: floorCents, remainder };
  });

  cuts.sort((a, b) => b.remainder - a.remainder);

  const remainingCentsToDistribute = amountInCents - allocatedCents;
  for (let i = 0; i < remainingCentsToDistribute; i++) {
    if (cuts[i]) cuts[i].cents += 1;
  }

  return cuts.filter((c) => c.cents > 0).map(({ id, name, cents }) => ({ id, name, cents }));
}

async function insertLedgerOrRollback(
  table: 'wallet_ledger' | 'allocation_ledger',
  rows: Record<string, unknown>[],
  txId: string
) {
  if (rows.length === 0) return;
  const { error } = await supabase.from(table).insert(rows);
  if (error) {
    await supabase.from('transactions').delete().eq('id', txId);
    throw new Error(error.message);
  }
}

export async function processTransaction(payload: ProcessTransactionPayload) {
  const {
    type,
    amount,
    wallet_id,
    allocation_id,
    person_name,
    lend_sources,
    expense_sources,
    description,
    is_direct,
    parent_transaction_id,
  } = payload;

  const parsedAmount = Number(amount);
  const amountInCents = Math.round(parsedAmount * 100);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || amountInCents <= 0) {
    throw new Error('Transaction amount must be strictly greater than 0');
  }
  const cleanAmount = amountInCents / 100;

  let dbType: 'INCOME_SPLIT' | 'EXPENSE' | 'TRANSFER' | 'MANUAL_ADJUSTMENT' = 'TRANSFER';
  if (['LEND', 'BORROW', 'TRANSFER', 'SETTLE_DEBT', 'DEBT_COLLECTION'].includes(type)) {
    dbType = 'TRANSFER';
  } else if (type === 'INCOME_DIRECT' || type === 'ADJUST') {
    dbType = 'MANUAL_ADJUSTMENT';
  } else if (type === 'INCOME_SPLIT') {
    dbType = 'INCOME_SPLIT';
  } else if (type === 'EXPENSE') {
    dbType = 'EXPENSE';
  } else {
    throw new Error('Unsupported transaction type.');
  }

  // Pre-validate all inputs and load allocation rules BEFORE inserting transactions header
  let normalizedExpenseSources: Array<{ allocation_id: string; amount: number }> = [];
  let normalizedLendSources: Array<{ allocation_id: string; amount: number }> = [];
  let normalizedDestinations: Array<{ allocation_id: string; amount: number }> = [];
  let splitAllocs: AllocationBalance[] = [];

  if (type === 'INCOME_SPLIT' || type === 'INCOME_DIRECT') {
    if (!wallet_id) throw new Error('Destination wallet is required.');
    if (is_direct || type === 'INCOME_DIRECT') {
      if (!allocation_id) throw new Error('Destination envelope is required.');
    } else {
      const { data: allocs, error: allocErr } = await supabase.from('allocations').select('*');
      if (allocErr) throw new Error(allocErr.message);
      const activeAllocs = (allocs || []).filter((a) => Number(a.target_percentage) > 0);
      if (activeAllocs.length === 0) throw new Error('No active allocations found for splitting.');
      splitAllocs = activeAllocs;
    }
  } else if (type === 'EXPENSE') {
    if (!wallet_id) throw new Error('Source wallet is required.');
    normalizedExpenseSources = validatePositiveSplits(expense_sources, amountInCents, 'Source envelopes');
  } else if (type === 'LEND') {
    if (!wallet_id) throw new Error('Source wallet is required.');
    if (!cleanPersonName(person_name)) throw new Error('Borrower name is required.');
    normalizedLendSources = validatePositiveSplits(lend_sources, amountInCents, 'Source envelopes');
  } else if (type === 'BORROW') {
    if (!cleanPersonName(person_name)) throw new Error('Lender name is required.');
  } else if (type === 'DEBT_COLLECTION') {
    if (!wallet_id) throw new Error('Destination wallet is required.');
    if (!cleanPersonName(person_name)) throw new Error('Person name is required.');
    if (payload.destinations && payload.destinations.length > 0) {
      normalizedDestinations = validatePositiveSplits(
        payload.destinations,
        amountInCents,
        'Return envelopes'
      );
    }
  } else if (type === 'SETTLE_DEBT') {
    if (!wallet_id) throw new Error('Source wallet is required.');
    if (!allocation_id) throw new Error('Source envelope is required.');
    if (!cleanPersonName(person_name)) throw new Error('Person name is required.');
  } else if (type === 'ADJUST') {
    if (!wallet_id) throw new Error('Wallet to adjust is required.');
    const excludedIds = payload.excluded_allocation_ids || [];
    const { data: allocs, error: allocErr } = await supabase.from('allocations').select('*');
    if (allocErr) throw new Error(allocErr.message);
    const activeAllocs = (allocs || []).filter(
      (a) => Number(a.target_percentage) > 0 && !excludedIds.includes(a.id)
    );
    if (activeAllocs.length === 0) throw new Error('No active allocations found for adjustment.');
    splitAllocs = activeAllocs;
  } else if (type === 'TRANSFER') {
    if (!payload.from_id || !payload.to_id) throw new Error('Source and destination are required.');
    if (payload.from_id === payload.to_id) throw new Error('Source and destination must be different.');
    if (payload.transfer_type !== 'WALLET' && payload.transfer_type !== 'ENVELOPE') {
      throw new Error('Invalid transfer type.');
    }
  }

  // Server-side origin balance check (mitigates overdrafts; physical wallets & envelope transfers cannot go negative)
  if (type === 'TRANSFER' && payload.transfer_type === 'ENVELOPE' && payload.from_id) {
    const { data: aBal, error: aErr } = await supabase
      .from('allocation_balances')
      .select('balance')
      .eq('id', payload.from_id)
      .single();
    if (aErr || !aBal) throw new Error('Source envelope not found.');
    if (Math.round(Number(aBal.balance) * 100) < amountInCents) {
      throw new Error(`Insufficient funds. Envelope balance is ₱${aBal.balance}`);
    }
  } else if (
    ['EXPENSE', 'LEND', 'SETTLE_DEBT', 'ADJUST'].includes(type) ||
    (type === 'TRANSFER' && payload.transfer_type === 'WALLET')
  ) {
    const sourceWalletId = type === 'TRANSFER' ? payload.from_id : wallet_id;
    if (!sourceWalletId) throw new Error('Source wallet is required.');
    const { data: wBal, error: wErr } = await supabase
      .from('wallet_balances')
      .select('balance')
      .eq('id', sourceWalletId)
      .single();
    if (wErr || !wBal) throw new Error('Source wallet not found.');
    if (Math.round(Number(wBal.balance) * 100) < amountInCents) {
      throw new Error(`Insufficient funds. Your wallet balance is ₱${wBal.balance}`);
    }
  }

  // Resolve person wallet BEFORE inserting transaction header so failures do not leave orphans
  let personWalletId: string | null = null;
  if (type === 'LEND' || type === 'DEBT_COLLECTION') {
    personWalletId = await resolvePersonWallet(person_name || '', 'Utang Sakin (Receivable)');
  } else if (type === 'BORROW' || type === 'SETTLE_DEBT') {
    personWalletId = await resolvePersonWallet(person_name || '', 'Utang Ko (Payable)');
  }

  const insertPayload: Record<string, unknown> = { type: dbType, description: description || null };
  if (parent_transaction_id) insertPayload.parent_transaction_id = parent_transaction_id;

  const { data: tx, error: txError } = await supabase
    .from('transactions')
    .insert([insertPayload])
    .select('id')
    .single();

  if (txError || !tx) throw new Error(txError?.message || 'Failed to create transaction.');
  const txId = tx.id;

  let splitBreakdown: Array<{ name: string; amount: number }> | null = null;

  if (type === 'INCOME_SPLIT' || type === 'INCOME_DIRECT') {
    await insertLedgerOrRollback(
      'wallet_ledger',
      [{ transaction_id: txId, wallet_id, amount: cleanAmount }],
      txId
    );

    if (is_direct || type === 'INCOME_DIRECT') {
      await insertLedgerOrRollback(
        'allocation_ledger',
        [{ transaction_id: txId, allocation_id, amount: cleanAmount }],
        txId
      );
    } else {
      const cuts = distributeByHareQuota(amountInCents, splitAllocs);
      const ledgers = cuts.map((c) => ({
        transaction_id: txId,
        allocation_id: c.id,
        amount: c.cents / 100,
      }));
      await insertLedgerOrRollback('allocation_ledger', ledgers, txId);
      splitBreakdown = cuts.map((c) => ({ name: c.name, amount: c.cents / 100 }));
    }
  } else if (type === 'EXPENSE') {
    await insertLedgerOrRollback(
      'wallet_ledger',
      [{ transaction_id: txId, wallet_id, amount: -cleanAmount }],
      txId
    );
    await insertLedgerOrRollback(
      'allocation_ledger',
      normalizedExpenseSources.map((s) => ({
        transaction_id: txId,
        allocation_id: s.allocation_id,
        amount: -s.amount,
      })),
      txId
    );
  } else if (type === 'LEND') {
    await insertLedgerOrRollback(
      'wallet_ledger',
      [
        { transaction_id: txId, wallet_id, amount: -cleanAmount },
        { transaction_id: txId, wallet_id: personWalletId, amount: cleanAmount },
      ],
      txId
    );
    await insertLedgerOrRollback(
      'allocation_ledger',
      normalizedLendSources.map((s) => ({
        transaction_id: txId,
        allocation_id: s.allocation_id,
        amount: -s.amount,
      })),
      txId
    );
  } else if (type === 'BORROW') {
    await insertLedgerOrRollback(
      'wallet_ledger',
      [{ transaction_id: txId, wallet_id: personWalletId, amount: -cleanAmount }],
      txId
    );
  } else if (type === 'DEBT_COLLECTION') {
    await insertLedgerOrRollback(
      'wallet_ledger',
      [
        { transaction_id: txId, wallet_id: personWalletId, amount: -cleanAmount },
        { transaction_id: txId, wallet_id, amount: cleanAmount },
      ],
      txId
    );

    if (normalizedDestinations.length > 0) {
      await insertLedgerOrRollback(
        'allocation_ledger',
        normalizedDestinations.map((d) => ({
          transaction_id: txId,
          allocation_id: d.allocation_id,
          amount: d.amount,
        })),
        txId
      );
    } else if (allocation_id) {
      await insertLedgerOrRollback(
        'allocation_ledger',
        [{ transaction_id: txId, allocation_id, amount: cleanAmount }],
        txId
      );
    }
  } else if (type === 'SETTLE_DEBT') {
    await insertLedgerOrRollback(
      'wallet_ledger',
      [
        { transaction_id: txId, wallet_id: personWalletId, amount: cleanAmount },
        { transaction_id: txId, wallet_id, amount: -cleanAmount },
      ],
      txId
    );
    await insertLedgerOrRollback(
      'allocation_ledger',
      [{ transaction_id: txId, allocation_id, amount: -cleanAmount }],
      txId
    );
  } else if (type === 'ADJUST') {
    await insertLedgerOrRollback(
      'wallet_ledger',
      [{ transaction_id: txId, wallet_id, amount: -cleanAmount }],
      txId
    );
    const cuts = distributeByHareQuota(amountInCents, splitAllocs);
    const ledgers = cuts.map((c) => ({
      transaction_id: txId,
      allocation_id: c.id,
      amount: -(c.cents / 100),
    }));
    await insertLedgerOrRollback('allocation_ledger', ledgers, txId);
    splitBreakdown = cuts.map((c) => ({ name: c.name, amount: -(c.cents / 100) }));
  } else if (type === 'TRANSFER') {
    if (payload.transfer_type === 'WALLET') {
      await insertLedgerOrRollback(
        'wallet_ledger',
        [
          { transaction_id: txId, wallet_id: payload.from_id, amount: -cleanAmount },
          { transaction_id: txId, wallet_id: payload.to_id, amount: cleanAmount },
        ],
        txId
      );
    } else if (payload.transfer_type === 'ENVELOPE') {
      await insertLedgerOrRollback(
        'allocation_ledger',
        [
          { transaction_id: txId, allocation_id: payload.from_id, amount: -cleanAmount },
          { transaction_id: txId, allocation_id: payload.to_id, amount: cleanAmount },
        ],
        txId
      );
    }
  }

  revalidatePath('/');
  revalidatePath('/history');
  revalidatePath('/utang');
  revalidatePath('/transaction');
  return { success: true, splitBreakdown };
}
