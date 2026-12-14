'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Eye, EyeOff, Plus, ChevronDown, ChevronUp, Settings, ArrowRight } from 'lucide-react';
import { formatTransactionDisplay } from '@/lib/formatTransaction';
import type { AllocationBalance, TransactionRecord, WalletBalance } from '@/types/ledger';
import TransactionDetailsModal from './TransactionDetailsModal';
import EnvelopeDetailModal from './EnvelopeDetailModal';

interface DashboardClientProps {
  physicalWallets: WalletBalance[];
  allocations: AllocationBalance[];
  totalMoney: number;
  totalReceivables: number;
  totalPayables: number;
  recentTransactions: TransactionRecord[];
  reversedIds?: string[];
}

export default function DashboardClient({
  physicalWallets,
  allocations,
  totalMoney,
  totalReceivables,
  totalPayables,
  recentTransactions,
  reversedIds = [],
}: DashboardClientProps) {
  const [show, setShow] = useState(true);
  const [showAllWallets, setShowAllWallets] = useState(false);
  const [selectedTx, setSelectedTx] = useState<TransactionRecord | null>(null);
  const [selectedEnvelope, setSelectedEnvelope] = useState<{
    id: string;
    name: string;
    balance?: number;
  } | null>(null);

  const reversedSet = useMemo(() => new Set(reversedIds), [reversedIds]);

  const visibleAllocations = allocations
    .filter((a) => Number(a.target_percentage) > 0 || Number(a.balance || 0) !== 0)
    .sort((a, b) => {
      const aIsSchool = a.id === '806ce394-6312-4aac-9fda-5cced33ca4cf';
      const bIsSchool = b.id === '806ce394-6312-4aac-9fda-5cced33ca4cf';
      if (aIsSchool && !bIsSchool) return -1;
      if (!aIsSchool && bIsSchool) return 1;
      return a.name.localeCompare(b.name);
    });

  const formatMoney = (amount: number) => {
    if (!show) return '****';
    return amount.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  };

  const totalPhysical = physicalWallets.reduce((sum, w) => sum + Number(w.balance), 0);

  const sortedWallets = [...physicalWallets].sort((a, b) => {
    const aPinned =
      a.is_pinned !== undefined && a.is_pinned !== null
        ? a.is_pinned
        : ['Maribank', 'Cash', 'GCash'].includes(a.name);
    const bPinned =
      b.is_pinned !== undefined && b.is_pinned !== null
        ? b.is_pinned
        : ['Maribank', 'Cash', 'GCash'].includes(b.name);
    if (aPinned === bPinned) {
      return Number(b.balance) - Number(a.balance);
    }
    return aPinned ? -1 : 1;
  });

  const displayedWallets = showAllWallets ? sortedWallets : sortedWallets.slice(0, 3);

  return (
    <main className="flex-1 w-full max-w-md mx-auto p-5 flex flex-col gap-8 pb-32 relative">
      {/* Settings Icon */}
      <div className="absolute top-6 right-6">
        <Link href="/settings" className="text-neutral-500 hover:text-white transition-colors active:scale-95">
          <Settings size={20} />
        </Link>
      </div>

      {/* 2-Column Prominent Header */}
      <header className="pt-8 pb-2">
        <div className="grid grid-cols-2 gap-4">
          <div className="flex flex-col items-center gap-1">
            <div className="text-[11px] text-neutral-500 uppercase tracking-widest font-medium flex items-center gap-1.5 ml-4">
              Total Balance
              <button
                type="button"
                onClick={() => setShow(!show)}
                className="text-neutral-500 hover:text-neutral-300 transition-colors p-1 -m-1"
              >
                {show ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
            </div>
            <div className="text-3xl font-semibold tracking-tight">₱{formatMoney(totalMoney)}</div>
          </div>
          <div className="flex flex-col items-center gap-1">
            <div className="text-[11px] text-neutral-500 uppercase tracking-widest font-medium">In Wallets</div>
            <div className="text-3xl font-semibold tracking-tight text-white">₱{formatMoney(totalPhysical)}</div>
          </div>
        </div>
      </header>

      {/* Wallets Summary */}
      <section>
        <div className="flex justify-between items-end mb-3 px-1">
          <h2 className="text-[12px] font-medium text-neutral-500 uppercase tracking-widest">Wallets</h2>
          {sortedWallets.length > 3 && (
            <button
              type="button"
              onClick={() => setShowAllWallets(!showAllWallets)}
              className="text-[10px] uppercase tracking-widest font-bold text-neutral-400 flex items-center gap-1 hover:text-white transition-colors"
            >
              {showAllWallets ? 'Show Less' : 'Show More'}
              {showAllWallets ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
          )}
        </div>
        <div className="grid grid-cols-3 gap-3">
          {displayedWallets.map((w) => (
            <div
              key={w.id}
              className="bg-neutral-900/80 border border-neutral-800 rounded-2xl p-4 flex flex-col justify-center items-center text-center"
            >
              <div className="text-xs text-neutral-400 mb-1 font-medium">{w.name}</div>
              <div className="text-base font-semibold">₱{formatMoney(Number(w.balance))}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Allocations Summary */}
      <section>
        <h2 className="text-[12px] font-medium text-neutral-500 mb-3 uppercase tracking-widest pl-1">
          Envelopes
        </h2>
        <div className="grid grid-cols-2 gap-3">
          {visibleAllocations.map((alloc) => {
            const bal = Number(alloc.balance || 0);
            const isFullRow = alloc.name.toLowerCase().includes('school allowance');
            return (
              <button
                key={alloc.id}
                type="button"
                onClick={() => setSelectedEnvelope({ id: alloc.id, name: alloc.name, balance: bal })}
                className={`flex justify-between items-center bg-neutral-900/80 border border-neutral-800 rounded-2xl p-4 transition-colors active:bg-neutral-800 cursor-pointer text-left ${
                  isFullRow ? 'col-span-2' : ''
                }`}
              >
                <div className="truncate pr-2">
                  <div className="text-sm font-medium text-neutral-200 truncate">{alloc.name}</div>
                </div>
                <div className={`text-base font-semibold flex-shrink-0 ${bal < 0 ? 'text-red-400' : ''}`}>
                  {bal < 0 && show ? '-' : ''}₱{formatMoney(Math.abs(bal))}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Debt Summary */}
      <section>
        <h2 className="text-[12px] font-medium text-neutral-500 mb-3 uppercase tracking-widest pl-1">
          Debt Tracker
        </h2>
        <div className="flex gap-3">
          <Link
            href="/utang"
            className="flex-1 bg-neutral-900/80 border border-neutral-800 rounded-2xl p-4 flex flex-col gap-1 active:bg-neutral-800 transition-colors"
          >
            <div className="text-xs text-neutral-400 font-medium">Lent</div>
            <div className="text-lg font-semibold text-green-400">
              {show ? '+' : ''}₱{formatMoney(totalReceivables)}
            </div>
          </Link>
          <Link
            href="/utang"
            className="flex-1 bg-neutral-900/80 border border-neutral-800 rounded-2xl p-4 flex flex-col gap-1 active:bg-neutral-800 transition-colors"
          >
            <div className="text-xs text-neutral-400 font-medium">Borrowed</div>
            <div className="text-lg font-semibold text-red-400">
              {show ? '-' : ''}₱{formatMoney(Math.abs(totalPayables))}
            </div>
          </Link>
        </div>
      </section>

      {/* Recent Transactions Preview */}
      {recentTransactions && recentTransactions.length > 0 && (
        <section>
          <div className="flex justify-between items-end mb-3 px-1">
            <h2 className="text-[12px] font-medium text-neutral-500 uppercase tracking-widest">
              Recent Activity
            </h2>
            <Link
              href="/history"
              className="text-[10px] uppercase tracking-widest font-bold text-neutral-400 hover:text-white transition-colors flex items-center gap-1"
            >
              View All <ArrowRight size={10} />
            </Link>
          </div>
          <div className="flex flex-col gap-2">
            {recentTransactions.map((tx) => {
              const display = formatTransactionDisplay(tx);
              const date = new Date(tx.created_at).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
              });

              return (
                <div
                  key={tx.id}
                  onClick={() => setSelectedTx(tx)}
                  className="flex justify-between items-center bg-neutral-900/50 border border-neutral-800 rounded-2xl p-4 cursor-pointer hover:bg-neutral-800/80 transition-colors active:scale-95"
                >
                  <div className="flex flex-col">
                    <span
                      className={`text-sm font-bold capitalize truncate max-w-[200px] ${
                        display.isReversed ? 'text-red-400' : 'text-white'
                      }`}
                    >
                      {display.isReversed ? `[REVERSAL] ${display.typeLabel}` : display.typeLabel}
                    </span>
                    <span className="text-[10px] text-neutral-500 font-medium truncate max-w-[200px]">
                      {date}
                      {display.subtitle ? ` • ${display.subtitle}` : ''}
                    </span>
                  </div>
                  <span
                    className={`text-base font-semibold ${
                      display.isReversed ? 'text-red-500/60 line-through' : display.displayColor
                    }`}
                  >
                    {show
                      ? `${display.displaySign}₱${display.displayAmount.toLocaleString('en-US', {
                          minimumFractionDigits: 0,
                          maximumFractionDigits: 2,
                        })}`
                      : '****'}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Floating Action Button */}
      <Link
        href="/transaction"
        className="fixed bottom-8 right-6 w-16 h-16 bg-white text-black rounded-full flex items-center justify-center shadow-[0_0_20px_rgba(255,255,255,0.15)] active:scale-90 transition-transform z-50"
      >
        <Plus size={32} />
      </Link>

      <TransactionDetailsModal
        tx={selectedTx}
        isAlreadyReversed={selectedTx ? reversedSet.has(selectedTx.id) : false}
        onClose={() => setSelectedTx(null)}
      />
      <EnvelopeDetailModal
        allocationId={selectedEnvelope?.id ?? null}
        allocationName={selectedEnvelope?.name}
        initialBalance={selectedEnvelope?.balance}
        showBalances={show}
        onClose={() => setSelectedEnvelope(null)}
      />
    </main>
  );
}
