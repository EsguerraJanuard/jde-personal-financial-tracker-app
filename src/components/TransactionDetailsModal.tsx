import { X, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { deleteTransaction } from '@/app/transaction/delete';
import {
  OFFSET_ALLOCATION_IDS,
  formatReversalDescription,
  formatTransactionDisplay,
} from '@/lib/formatTransaction';
import type { TransactionRecord } from '@/types/ledger';

interface TransactionDetailsModalProps {
  tx: TransactionRecord | null;
  isAlreadyReversed?: boolean;
  onClose: (deleted?: boolean) => void;
}

export default function TransactionDetailsModal({
  tx,
  isAlreadyReversed = false,
  onClose,
}: TransactionDetailsModalProps) {
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  if (!tx) return null;

  const dateObj = new Date(tx.created_at);
  const dateStr = dateObj.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  const timeStr = dateObj.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

  const display = formatTransactionDisplay(tx);

  const validAllocations =
    tx.allocation_ledger?.filter(
      (l) => !l.allocation_id || !(OFFSET_ALLOCATION_IDS as readonly string[]).includes(l.allocation_id)
    ) || [];

  const handleConfirmDelete = async () => {
    setIsDeleting(true);
    try {
      await deleteTransaction(tx.id);
      setShowConfirmDelete(false);
      onClose(true);
    } catch (err: unknown) {
      alert('Failed to delete: ' + (err instanceof Error ? err.message : 'Unknown error'));
      setIsDeleting(false);
    }
  };

  const canDelete = !display.isReversed && !isAlreadyReversed;
  const headerTitle = formatReversalDescription(tx.description) || display.typeLabel;

  return (
    <>
      <div className="fixed inset-0 z-[120] flex items-center justify-center p-5 bg-black/80 backdrop-blur-md">
        <div className="w-full max-w-sm bg-neutral-900 border border-neutral-800 rounded-3xl p-6 flex flex-col gap-6 shadow-2xl animate-in zoom-in-95 duration-200 relative overflow-hidden">
          {/* Header */}
          <div className="flex justify-between items-start">
            <div className="flex flex-col">
              <h3
                className={`text-lg font-bold tracking-tight capitalize ${
                  display.isReversed ? 'text-red-500' : 'text-white'
                }`}
              >
                {headerTitle}
              </h3>
              <span className="text-[11px] text-neutral-500 font-semibold tracking-wider uppercase">
                {dateStr} • {timeStr}
              </span>
            </div>
            <div className="flex items-center gap-2 -mt-2 -mr-2">
              {canDelete && (
                <button
                  type="button"
                  onClick={() => setShowConfirmDelete(true)}
                  className="p-2 text-neutral-500 hover:text-red-500 transition-colors bg-neutral-800/50 rounded-full active:scale-90"
                >
                  <Trash2 size={18} />
                </button>
              )}
              <button
                type="button"
                onClick={() => onClose()}
                className="p-2 text-neutral-500 hover:text-white transition-colors bg-neutral-800/50 rounded-full active:scale-90"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Amount Box */}
          <div className="bg-black/50 rounded-2xl p-5 flex flex-col items-center justify-center gap-1 border border-neutral-800/50">
            <span className="text-[10px] text-neutral-500 uppercase tracking-widest font-bold">
              {display.isReversed
                ? 'Reversed Amount'
                : isAlreadyReversed
                  ? 'Total Amount (Reversed)'
                  : 'Total Amount'}
            </span>
            <span
              className={`text-3xl font-bold tracking-tight ${
                display.isReversed ? 'text-red-500/50 line-through' : display.displayColor
              }`}
            >
              {display.displaySign}₱
              {display.displayAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </span>
          </div>

          {/* Details List */}
          <div className="flex flex-col gap-3 px-2">
            <div className="flex justify-between text-sm">
              <span className="text-neutral-500 font-medium">Type</span>
              <span className="font-semibold text-white">{display.typeLabel}</span>
            </div>

            {display.personName && (
              <div className="flex justify-between text-sm">
                <span className="text-neutral-500 font-medium">{display.personLabel}</span>
                <span className="font-semibold text-neutral-200 capitalize">{display.personName}</span>
              </div>
            )}

            {display.fromWallet && (
              <div className="flex justify-between text-sm">
                <span className="text-neutral-500 font-medium">From Wallet</span>
                <span className="font-semibold text-neutral-200">{display.fromWallet}</span>
              </div>
            )}

            {display.toWallet && (
              <div className="flex justify-between text-sm">
                <span className="text-neutral-500 font-medium">{display.toWalletLabel}</span>
                <span className="font-semibold text-neutral-200">{display.toWallet}</span>
              </div>
            )}
          </div>

          {/* Envelopes Breakdown */}
          {validAllocations.length > 0 && (
            <div className="bg-neutral-800/30 rounded-2xl p-4 flex flex-col gap-3 border border-neutral-800/50">
              <h4 className="text-[10px] text-neutral-400 uppercase tracking-widest font-bold">
                Envelope Breakdown
              </h4>
              <div className="flex flex-col gap-2.5 max-h-[160px] overflow-y-auto pr-2">
                {validAllocations.map((l, idx) => {
                  const amt = Number(l.amount);
                  const isPositive = amt > 0;
                  const allocName = Array.isArray(l.allocations)
                    ? l.allocations[0]?.name
                    : l.allocations?.name;
                  return (
                    <div key={idx} className="flex justify-between items-center text-sm">
                      <span className="font-medium text-neutral-300">{allocName || 'Unknown'}</span>
                      <span className={`font-bold ${isPositive ? 'text-green-400' : 'text-neutral-200'}`}>
                        {isPositive ? '+' : '-'}₱
                        {Math.abs(amt).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* CONFIRM DELETE OVERLAY MODAL */}
      {showConfirmDelete && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-5 bg-black/90 backdrop-blur-sm">
          <div className="w-full max-w-sm bg-neutral-900 border border-neutral-800 rounded-3xl p-6 flex flex-col gap-6 shadow-2xl animate-in zoom-in-95 duration-200">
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
                onClick={() => setShowConfirmDelete(false)}
                disabled={isDeleting}
                className="flex-1 py-3.5 rounded-xl font-semibold text-sm text-neutral-400 bg-neutral-800 hover:text-white transition-colors active:scale-95"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="flex-1 py-3.5 rounded-xl font-bold text-sm text-white bg-red-600 hover:bg-red-500 transition-colors active:scale-95"
              >
                {isDeleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
