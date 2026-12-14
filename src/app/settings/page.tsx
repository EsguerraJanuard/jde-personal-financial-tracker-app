import { supabase } from "@/lib/supabase";
import { OFFSET_ALLOCATION_IDS } from "@/lib/formatTransaction";
import type { AllocationBalance, WalletBalance } from "@/types/ledger";
import SettingsClient from "@/components/SettingsClient";

export const revalidate = 0;

export default async function SettingsPage() {
  const [
    { data: allocationsRaw },
    { data: walletsRaw },
  ] = await Promise.all([
    supabase.from('allocations').select('*').order('name'),
    supabase.from('wallets').select('*').order('name'),
  ]);

  const allocations = (allocationsRaw || []) as AllocationBalance[];
  const wallets = (walletsRaw || []) as WalletBalance[];

  const validAllocations = allocations.filter(
    (a) => !(OFFSET_ALLOCATION_IDS as readonly string[]).includes(a.id)
  );
  const physicalWallets = wallets.filter((w) => w.group_type === 'Frequent');

  return <SettingsClient allocations={validAllocations} wallets={physicalWallets} />;
}
