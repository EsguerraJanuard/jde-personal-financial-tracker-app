'use server';

import { supabase } from '@/lib/supabase';
import { extractReversalTargetId } from '@/lib/formatTransaction';
import type { TransactionRecord } from '@/types/ledger';

export interface HistoryResponse {
  transactions: TransactionRecord[];
  reversedIds: string[];
}

export async function fetchHistoryTransactions(
  monthFilter: string,
  bounds?: { startIso: string; endIso: string }
): Promise<HistoryResponse> {
  let query = supabase
    .from('transactions')
    .select(`
      id, type, description, created_at,
      wallet_ledger ( amount, wallets ( name, group_type ) ),
      allocation_ledger ( amount, allocation_id, allocations ( name ) )
    `)
    .or('description.is.null,description.neq.Initial System Seeding')
    .order('created_at', { ascending: false });

  if (monthFilter) {
    if (bounds?.startIso && bounds?.endIso) {
      const start = new Date(bounds.startIso);
      const end = new Date(bounds.endIso);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        throw new Error('Invalid date filter range.');
      }
      query = query.gte('created_at', start.toISOString()).lte('created_at', end.toISOString());
    } else {
      const match = monthFilter.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
      if (!match) {
        throw new Error('Invalid month filter format.');
      }
      const year = Number(match[1]);
      const month = Number(match[2]);
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const mm = String(month).padStart(2, '0');
      const dd = String(lastDay).padStart(2, '0');
      const start = new Date(`${year}-${mm}-01T00:00:00+08:00`);
      const end = new Date(`${year}-${mm}-${dd}T23:59:59.999+08:00`);
      query = query.gte('created_at', start.toISOString()).lte('created_at', end.toISOString());
    }
  }

  const [{ data, error }, { data: reversals, error: revErr }] = await Promise.all([
    query,
    supabase.from('transactions').select('description').like('description', '[REVERSAL] %'),
  ]);

  if (error) throw new Error(error.message);
  if (revErr) throw new Error(revErr.message);

  const reversedIds = Array.from(
    new Set(
      (reversals || [])
        .map((r) => extractReversalTargetId(r.description))
        .filter((id): id is string => Boolean(id))
    )
  );

  return {
    transactions: (data || []) as unknown as TransactionRecord[],
    reversedIds,
  };
}
