'use server';

import { supabase } from "@/lib/supabase";
import { extractReversalTargetId } from "@/lib/formatTransaction";
import { revalidatePath } from "next/cache";

export async function deleteTransaction(transactionId: string) {
  if (!transactionId) throw new Error('Invalid transaction ID.');

  // 1. Fetch the original transaction and its ledgers
  const { data: tx, error: fetchError } = await supabase
    .from('transactions')
    .select('*, wallet_ledger(*), allocation_ledger(*)')
    .eq('id', transactionId)
    .single();

  if (fetchError || !tx) throw new Error('Transaction not found');
  if (tx.description === 'Initial System Seeding') {
    throw new Error('Cannot delete initial system seeding');
  }
  if (tx.description?.startsWith('[REVERSAL]')) {
    throw new Error('Cannot delete a reversal transaction');
  }

  // 2. Verify transaction hasn't already been reversed
  const { data: existingReversal, error: revCheckErr } = await supabase
    .from('transactions')
    .select('id')
    .like('description', `[REVERSAL] ${transactionId}%`)
    .limit(1);

  if (revCheckErr) throw new Error(revCheckErr.message);
  if (existingReversal && existingReversal.length > 0) {
    throw new Error('This transaction has already been reversed.');
  }

  // 3. Block deleting a parent loan if any active (un-reversed) child settlements exist
  const { data: children, error: childErr } = await supabase
    .from('transactions')
    .select('id, description')
    .eq('parent_transaction_id', transactionId);

  if (childErr) throw new Error(childErr.message);

  const nonReversalChildren = (children || []).filter(
    (c) => !c.description?.startsWith('[REVERSAL]')
  );

  if (nonReversalChildren.length > 0) {
    const childReversalIds = new Set<string>();
    (children || []).forEach((c) => {
      const targetId = extractReversalTargetId(c.description);
      if (targetId) childReversalIds.add(targetId);
    });

    const hasActiveSettlement = nonReversalChildren.some((c) => !childReversalIds.has(c.id));
    if (hasActiveSettlement) {
      throw new Error(
        'Cannot delete a loan with active settlement payments. Delete the settlement payment(s) first.'
      );
    }
  }

  // 4. Insert Reversal Transaction Header (Embedding ID to prevent duplicate reversals)
  const insertPayload: Record<string, unknown> = {
    type: tx.type,
    description: `[REVERSAL] ${transactionId} ${tx.description || tx.type}`,
  };

  if (tx.parent_transaction_id) {
    insertPayload.parent_transaction_id = tx.parent_transaction_id;
  }

  const { data: revTx, error: revError } = await supabase
    .from('transactions')
    .insert([insertPayload])
    .select('id')
    .single();

  if (revError || !revTx) throw new Error(revError?.message || 'Failed to create reversal.');
  const revTxId = revTx.id;

  // 5. Counter-balance Wallet Ledger (rollback header on failure)
  if (tx.wallet_ledger && tx.wallet_ledger.length > 0) {
    const revWalletLedger = tx.wallet_ledger.map((l: { wallet_id: string; amount: number | string }) => ({
      transaction_id: revTxId,
      wallet_id: l.wallet_id,
      amount: -Number(l.amount),
    }));
    const { error: wlErr } = await supabase.from('wallet_ledger').insert(revWalletLedger);
    if (wlErr) {
      await supabase.from('transactions').delete().eq('id', revTxId);
      throw new Error(wlErr.message);
    }
  }

  // 6. Counter-balance Allocation Ledger (rollback header on failure)
  if (tx.allocation_ledger && tx.allocation_ledger.length > 0) {
    const revAllocLedger = tx.allocation_ledger.map(
      (l: { allocation_id: string; amount: number | string }) => ({
        transaction_id: revTxId,
        allocation_id: l.allocation_id,
        amount: -Number(l.amount),
      })
    );
    const { error: alErr } = await supabase.from('allocation_ledger').insert(revAllocLedger);
    if (alErr) {
      await supabase.from('transactions').delete().eq('id', revTxId);
      throw new Error(alErr.message);
    }
  }

  revalidatePath('/');
  revalidatePath('/history');
  revalidatePath('/utang');
  revalidatePath('/transaction');
}
