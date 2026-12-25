'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { deleteTransaction } from '@/app/transaction/delete';
import { fetchHistoryTransactions } from '@/app/transaction/history';
import { formatTransactionDisplay } from '@/lib/formatTransaction';
import type { TransactionRecord } from '@/types/ledger';
import { ArrowLeft, Search, Trash2 } from 'lucide-react';
import Link from 'next/link';
import TransactionDetailsModal from './TransactionDetailsModal';

interface LoadedHistoryState {
  filter: string;
  transactions: TransactionRecord[];
  reversedIds: string[];
}

interface HistoryClientProps {
  initialTransactions?: TransactionRecord[];
  initialReversedIds?: string[];
}

function getMonthBounds(filter: string): { startIso: string; endIso: string } | undefined {
  if (!filter) return undefined;
  const [year, month] = filter.split('-');
  const start = new Date(Number(year), Number(month) - 1, 1, 0, 0, 0, 0);
  const end = new Date(Number(year), Number(month), 0, 23, 59, 59, 999);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return undefined;
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

export default function HistoryClient({
  initialTransactions,
  initialReversedIds,
}: HistoryClientProps) {
  const hasInitialData = initialTransactions !== undefined;
  const [loadedData, setLoadedData] = useState<LoadedHistoryState | null>(() =>
    hasInitialData
      ? {
          filter: '',
          transactions: initialTransactions,
          reversedIds: initialReversedIds || [],
        }
      : null
  );
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [monthFilter, setMonthFilter] = useState('');

  const [txToDelete, setTxToDelete] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedTx, setSelectedTx] = useState<TransactionRecord | null>(null);

  const requestSeqRef = useRef(0);
  const skipInitialFetchRef = useRef(hasInitialData);

  const refreshTransactions = useCallback(async (filter: string) => {
    const seq = ++requestSeqRef.current;
    setFetchError(null);
    try {
      const data = await fetchHistoryTransactions(filter, getMonthBounds(filter));
      if (seq === requestSeqRef.current) {
        setLoadedData({
          filter,
          transactions: data.transactions,
          reversedIds: data.reversedIds,
        });
      }
    } catch (error) {
      if (seq === requestSeqRef.current) {
        console.error('Error fetching transactions:', error);
        setFetchError(error instanceof Error ? error.message : 'Failed to load transactions.');
      }
    }
  }, []);

  useEffect(() => {
    if (skipInitialFetchRef.current && monthFilter === '') {
      skipInitialFetchRef.current = false;
      return;
    }
    skipInitialFetchRef.current = false;

    let cancelled = false;
    const seq = ++requestSeqRef.current;

    fetchHistoryTransactions(monthFilter, getMonthBounds(monthFilter))
      .then((data) => {
        if (!cancelled && seq === requestSeqRef.current) {
          setFetchError(null);
          setLoadedData({
            filter: monthFilter,
            transactions: data.transactions,
            reversedIds: data.reversedIds,
          });
        }
      })
      .catch((error) => {
        if (!cancelled && seq === requestSeqRef.current) {
          console.error('Error fetching transactions:', error);
          setFetchError(error instanceof Error ? error.message : 'Failed to load transactions.');
          setLoadedData((prev) => ({
            filter: monthFilter,
            transactions: prev?.transactions || [],
            reversedIds: prev?.reversedIds || [],
          }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [monthFilter]);

  const loading = (loadedData === null || loadedData.filter !== monthFilter) && !fetchError;

  const confirmDelete = async () => {
    if (!txToDelete) return;
    setIsDeleting(true);
    try {
      await deleteTransaction(txToDelete);
      await refreshTransactions(monthFilter);
      setTxToDelete(null);
      setSelectedTx(null);
    } catch (err: unknown) {
      console.error(err);
      alert('Failed to delete: ' + (err instanceof Error ? err.message : 'Unknown error'));
    } finally {
      setIsDeleting(false);
    }
  };

  const reversedIds = useMemo(
    () => new Set(loadedData?.reversedIds || []),
    [loadedData]
  );

  const filteredTransactions = useMemo(() => {
    const transactions = loadedData?.transactions || [];
    if (!searchQuery.trim()) return transactions;
    const searchLower = searchQuery.trim().toLowerCase();

    return transactions.filter((tx) => {
      const display = formatTransactionDisplay(tx);
      const allocNames = (tx.allocation_ledger || [])
        .map((l) => (Array.isArray(l.allocations) ? l.allocations[0]?.name : l.allocations?.name) || '')
        .join(' ');

      const haystack = [
        display.historyTitle,
        display.typeLabel,
        tx.description || '',
        display.personName,
        display.fromWallet,
        display.toWallet,
        allocNames,
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(searchLower);
    });
  }, [loadedData, searchQuery]);

  return (
    <div className="flex flex-col h-full min-h-screen bg-black">
      <header className="flex items-center gap-4 p-5 border-b border-neutral-900 sticky top-0 bg-black/80 backdrop-blur-md z-10">
        <Link
          href="/"
          className="p-2 -ml-2 bg-neutral-900 rounded-full active:scale-95 transition-transform"
        >
          <ArrowLeft size={20} />
        </Link>
        <h1 className="font-semibold text-lg flex-1">Transaction History</h1>
      </header>

      <div className="p-5 flex flex-col gap-5">
        <div className="flex gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-500" size={16} />
            <input
              type="text"
              placeholder="Search..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-neutral-900 rounded-xl pl-11 pr-4 py-3.5 text-sm outline-none focus:ring-1 focus:ring-neutral-700 transition-shadow"
            />
          </div>
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            style={{ colorScheme: 'dark' }}
            className="bg-neutral-900 rounded-xl px-4 py-3.5 text-sm text-neutral-300 outline-none w-[130px] border border-transparent focus:border-neutral-700"
          />
        </div>

        <div className="flex flex-col gap-3 pb-10">
          {fetchError ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <p className="text-red-400 text-sm font-medium">{fetchError}</p>
              <button
                type="button"
                onClick={() => void refreshTransactions(monthFilter)}
                className="px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-semibold text-white transition-colors active:scale-95"
              >
                Retry
              </button>
            </div>
          ) : loading ? (
            <div className="text-center py-10 text-neutral-500 text-sm font-medium">Loading...</div>
          ) : filteredTransactions.length === 0 ? (
            <div className="text-center py-10 text-neutral-500 text-sm font-medium">
              No transactions found.
            </div>
          ) : (
            filteredTransactions.map((tx) => {
              const display = formatTransactionDisplay(tx);
              const dateObj = new Date(tx.created_at);
              const dateStr = dateObj.toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              });
              const timeStr = dateObj.toLocaleTimeString('en-US', {
                hour: 'numeric',
                minute: '2-digit',
              });
              const canDelete = !display.isReversed && !reversedIds.has(tx.id);

              return (
                <div
                  key={tx.id}
                  onClick={() => setSelectedTx(tx)}
                  className="flex justify-between items-center bg-neutral-900/40 border border-neutral-800/80 rounded-3xl p-5 relative group overflow-hidden cursor-pointer hover:bg-neutral-800/40 transition-colors active:scale-95"
                >
                  <div className="flex flex-col gap-1 pr-4">
                    <span
                      className={`text-sm font-bold capitalize truncate max-w-[180px] tracking-wide ${
                        display.isReversed ? 'text-red-400' : 'text-white'
                      }`}
                    >
                      {display.historyTitle}
                    </span>
                    <span className="text-[10px] text-neutral-500 font-semibold tracking-wider uppercase">
                      {dateStr} • {timeStr}
                    </span>
                  </div>

                  <div className="flex items-center gap-4">
                    <span
                      className={`text-lg font-bold tracking-tight ${
                        display.isReversed ? 'text-red-500/60 line-through' : display.displayColor
                      }`}
                    >
                      {display.displaySign}₱
                      {display.displayAmount.toLocaleString('en-US', {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })}
                    </span>

                    {canDelete && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setTxToDelete(tx.id);
                        }}
                        className="text-neutral-600 hover:text-red-500 transition-colors p-2 -mr-2 active:scale-90"
                        title="Delete Transaction"
                      >
                        <Trash2 size={18} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {txToDelete && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-5 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-sm bg-neutral-900 border border-neutral-800 rounded-3xl p-6 flex flex-col gap-6 shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="text-center">
              <div className="w-16 h-16 bg-red-500/10 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
                <Trash2 className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-semibold mb-1 tracking-tight">Delete Transaction?</h3>
              <p className="text-neutral-400 text-xs px-2">
                This will automatically reverse its effect on your wallet and envelope balances. This
                action cannot be undone.
              </p>
            </div>

            <div className="flex gap-3 mt-2">
              <button
                type="button"
                onClick={() => setTxToDelete(null)}
                disabled={isDeleting}
                className="flex-1 py-3.5 rounded-xl font-semibold text-sm text-neutral-400 bg-neutral-800 hover:text-white transition-colors active:scale-95"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={isDeleting}
                className="flex-1 py-3.5 rounded-xl font-bold text-sm text-white bg-red-600 hover:bg-red-500 transition-colors active:scale-95"
              >
                {isDeleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      <TransactionDetailsModal
        tx={selectedTx}
        isAlreadyReversed={selectedTx ? reversedIds.has(selectedTx.id) : false}
        onClose={(deleted?: boolean) => {
          setSelectedTx(null);
          if (deleted) {
            void refreshTransactions(monthFilter);
          }
        }}
      />
    </div>
  );
}
