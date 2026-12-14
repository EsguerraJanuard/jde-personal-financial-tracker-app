'use server';

import { supabase } from '@/lib/supabase';
import { OFFSET_ALLOCATION_IDS } from '@/lib/formatTransaction';
import { revalidatePath } from 'next/cache';

export interface AllocationUpdateInput {
  id: string;
  name: string;
  target_percentage: number;
}

export interface NewAllocationInput {
  name: string;
  target_percentage: number;
}

export async function saveSettings({
  updates,
  newEnvelopes,
  pinnedWalletIds,
  newWallets,
}: {
  updates: AllocationUpdateInput[];
  newEnvelopes: NewAllocationInput[];
  pinnedWalletIds: string[];
  newWallets?: { name: string }[];
}) {
  if (!Array.isArray(pinnedWalletIds) || pinnedWalletIds.length < 1 || pinnedWalletIds.length > 3) {
    throw new Error('Select between 1 and 3 pinned wallets.');
  }

  const { data: existingAllocs, error: fetchAllocErr } = await supabase
    .from('allocations')
    .select('id, name, target_percentage');
  if (fetchAllocErr) throw new Error(fetchAllocErr.message);

  const validExisting = (existingAllocs || []).filter(
    (a) => !(OFFSET_ALLOCATION_IDS as readonly string[]).includes(a.id)
  );
  const updateMap = new Map(updates.map((u) => [u.id, u]));

  const resultingEnvelopes: Array<{ name: string; target_percentage: number }> = [];

  for (const env of validExisting) {
    const upd = updateMap.get(env.id);
    const name = (upd ? upd.name : env.name).trim();
    const pct = Number(upd ? upd.target_percentage : env.target_percentage);
    if (!name) throw new Error('All envelope names are required.');
    if (!Number.isFinite(pct) || pct < 0) {
      throw new Error('Envelope percentages must be 0 or greater.');
    }
    resultingEnvelopes.push({ name, target_percentage: Math.round(pct * 100) / 100 });
  }

  for (const env of newEnvelopes || []) {
    const name = (env.name || '').trim();
    const pct = Number(env.target_percentage);
    if (!name) throw new Error('All new envelope names are required.');
    if (!Number.isFinite(pct) || pct < 0) {
      throw new Error('Envelope percentages must be 0 or greater.');
    }
    resultingEnvelopes.push({ name, target_percentage: Math.round(pct * 100) / 100 });
  }

  const totalPctBasisPoints = resultingEnvelopes.reduce(
    (sum, e) => sum + Math.round(e.target_percentage * 100),
    0
  );
  if (totalPctBasisPoints !== 10000) {
    throw new Error('Total distribution percentage must equal exactly 100%.');
  }

  const seenEnvNames = new Set(
    (existingAllocs || [])
      .filter((a) => (OFFSET_ALLOCATION_IDS as readonly string[]).includes(a.id))
      .map((a) => a.name.trim().toLowerCase())
  );
  for (const e of resultingEnvelopes) {
    const lower = e.name.toLowerCase();
    if (seenEnvNames.has(lower)) {
      throw new Error(`Duplicate envelope name: "${e.name}"`);
    }
    seenEnvNames.add(lower);
  }

  const trimmedNewWallets = (newWallets || []).map((w) => ({ name: (w.name || '').trim() }));
  if (trimmedNewWallets.some((w) => !w.name)) {
    throw new Error('All new wallet names are required.');
  }

  if (trimmedNewWallets.length > 0) {
    const { data: existingWallets, error: wFetchErr } = await supabase
      .from('wallets')
      .select('name');
    if (wFetchErr) throw new Error(wFetchErr.message);
    const seenWallets = new Set((existingWallets || []).map((w) => w.name.trim().toLowerCase()));
    for (const w of trimmedNewWallets) {
      const lower = w.name.toLowerCase();
      if (seenWallets.has(lower)) {
        throw new Error(`Wallet "${w.name}" already exists.`);
      }
      seenWallets.add(lower);
    }
  }

  // 1. Update existing envelope percentages and names
  for (const env of updates) {
    const pct = Math.round(Number(env.target_percentage) * 100) / 100;
    const { error } = await supabase
      .from('allocations')
      .update({ target_percentage: pct, name: env.name.trim() })
      .eq('id', env.id);
    if (error) throw new Error(error.message);
  }

  // 2. Insert brand new envelopes
  if (newEnvelopes && newEnvelopes.length > 0) {
    const formattedNew = newEnvelopes.map((e) => ({
      name: e.name.trim(),
      target_percentage: Math.round(Number(e.target_percentage) * 100) / 100,
    }));
    const { error } = await supabase.from('allocations').insert(formattedNew);
    if (error) throw new Error(error.message);
  }

  // 3. Insert brand new wallets
  if (trimmedNewWallets.length > 0) {
    const formattedWallets = trimmedNewWallets.map((w) => ({
      name: w.name,
      group_type: 'Frequent',
      is_pinned: false,
    }));
    const { error } = await supabase.from('wallets').insert(formattedWallets);
    if (error) throw new Error(error.message);
  }

  // 4. Update pinned wallets status
  const { error: resetError } = await supabase
    .from('wallets')
    .update({ is_pinned: false })
    .neq('id', '00000000-0000-0000-0000-000000000000');
  if (resetError) throw new Error(resetError.message);

  const { error: pinError } = await supabase
    .from('wallets')
    .update({ is_pinned: true })
    .in('id', pinnedWalletIds);
  if (pinError) throw new Error(pinError.message);

  revalidatePath('/');
  revalidatePath('/settings');
  revalidatePath('/transaction');
  revalidatePath('/utang');
  return { success: true };
}
