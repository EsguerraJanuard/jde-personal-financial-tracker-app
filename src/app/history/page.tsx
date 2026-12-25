import HistoryClient from "@/components/HistoryClient";
import { fetchHistoryTransactions } from "@/app/transaction/history";

export const metadata = { title: "Transaction History" };
export const revalidate = 0;

export default async function HistoryPage() {
  const initialData = await fetchHistoryTransactions('');

  return (
    <HistoryClient
      initialTransactions={initialData.transactions}
      initialReversedIds={initialData.reversedIds}
    />
  );
}
