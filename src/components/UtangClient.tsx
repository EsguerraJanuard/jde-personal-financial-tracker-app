'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, CheckCircle, X, AlertCircle } from 'lucide-react';
import { processTransaction } from '@/app/transaction/actions';
import type { AllocationBalance, LoanRecord, WalletBalance } from '@/types/ledger';

interface UtangClientProps {
  receivables: LoanRecord[];
  payables: LoanRecord[];
  physicalWallets: WalletBalance[];
  allocations: AllocationBalance[];
}

export default function UtangClient({
  receivables,
  payables,
  physicalWallets,
  allocations,
}: UtangClientProps) {
  const [activeTab, setActiveTab] = useState<'LENT' | 'BORROWED'>('LENT');
  const [selectedLoan, setSelectedLoan] = useState<LoanRecord | null>(null);
  const [amount, setAmount] = useState('');
  const [walletId, setWalletId] = useState('');
  const [envelopeId, setEnvelopeId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState('');

  const activeList = activeTab === 'LENT' ? receivables : payables;

  const isKuyaERException = selectedLoan?.person_name?.toLowerCase() === 'kuya er';

  const handleOpenModal = (loan: LoanRecord) => {
    setSelectedLoan(loan);
    setAmount(loan.remaining.toString());
    setWalletId(physicalWallets[0]?.id || '');
    setEnvelopeId(allocations[0]?.id || '');
    setError('');
    setShowConfirm(false);
  };

  const numAmount = Number(amount || 0);
  const hasKnownDestinations =
    activeTab === 'LENT' && Boolean(selectedLoan?.defaultDestinations?.length);

  const displayDestinations = useMemo(() => {
    if (!hasKnownDestinations || !selectedLoan || !Number.isFinite(numAmount) || numAmount <= 0) {
      return [];
    }

    const totalDefault = selectedLoan.defaultDestinations.reduce(
      (sum, d) => sum + Number(d.amount),
      0
    );
    if (totalDefault <= 0) return [];

    const amountInCents = Math.round(numAmount * 100);
    const cuts = selectedLoan.defaultDestinations.map((d) => {
      const exactCents = amountInCents * (Number(d.amount) / totalDefault);
      const floorCents = Math.floor(exactCents);
      return {
        allocation_id: d.allocation_id,
        cents: floorCents,
        remainder: exactCents - floorCents,
      };
    });

    const allocatedCents = cuts.reduce((sum, c) => sum + c.cents, 0);
    const sorted = [...cuts].sort((a, b) => b.remainder - a.remainder);
    const remainingCentsToDistribute = amountInCents - allocatedCents;
    for (let i = 0; i < remainingCentsToDistribute; i++) {
      if (sorted[i]) sorted[i].cents += 1;
    }

    return sorted
      .filter((c) => c.cents > 0)
      .map((c) => ({
        allocation_id: c.allocation_id,
        amount: c.cents / 100,
      }));
  }, [hasKnownDestinations, selectedLoan, numAmount]);

  const validateSettlement = (): string | null => {
    if (!selectedLoan) return 'No loan selected.';
    if (!amount || !Number.isFinite(numAmount) || numAmount <= 0) {
      return 'Enter a valid amount.';
    }
    if (Math.round(numAmount * 100) > Math.round(selectedLoan.remaining * 100)) {
      return 'Cannot settle more than the remaining balance.';
    }
    if (!walletId) return 'Please select a physical wallet.';
    if (!hasKnownDestinations && !isKuyaERException && !envelopeId) {
      return 'Please select an envelope.';
    }
    return null;
  };

  const handleSettle = async () => {
    if (!selectedLoan) return;
    const validationError = validateSettlement();
    if (validationError) {
      setError(validationError);
      return;
    }

    setIsSubmitting(true);
    setError('');

    const type = activeTab === 'LENT' ? 'DEBT_COLLECTION' : 'SETTLE_DEBT';

    try {
      await processTransaction({
        type,
        amount: Math.round(numAmount * 100) / 100,
        person_name: selectedLoan.person_name,
        wallet_id: walletId,
        allocation_id: hasKnownDestinations || isKuyaERException ? undefined : envelopeId,
        destinations: hasKnownDestinations ? displayDestinations : undefined,
        parent_transaction_id: selectedLoan.id,
        description: `${type === 'DEBT_COLLECTION' ? 'Collected from' : 'Paid to'} ${selectedLoan.person_name}`,
      });

      setSelectedLoan(null);
      setShowConfirm(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Settlement failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatMoney = (val: number) =>
    val.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  const showTargetEnvelopeSelect = !isKuyaERException && !hasKnownDestinations;

  return (
    <main className="flex-1 w-full max-w-md mx-auto flex flex-col h-screen bg-black">
      {/* Header */}
      <header className="flex items-center gap-4 p-5 border-b border-neutral-900 sticky top-0 bg-black/80 backdrop-blur-md z-10">
        <Link
          href="/"
          className="p-2 -ml-2 text-neutral-500 hover:text-white transition-colors active:scale-95 bg-neutral-900/50 rounded-full"
        >
          <ChevronLeft size={20} />
        </Link>
        <h1 className="text-lg font-bold tracking-tight">Debt Tracker</h1>
      </header>

      {/* Tabs */}
      <div className="flex p-4 gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('LENT')}
          className={`flex-1 py-3 rounded-2xl text-sm font-bold tracking-wider transition-colors ${
            activeTab === 'LENT'
              ? 'bg-green-500/10 text-green-400 border border-green-500/20'
              : 'bg-neutral-900 text-neutral-500 border border-neutral-800'
          }`}
        >
          LENT OUT
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('BORROWED')}
          className={`flex-1 py-3 rounded-2xl text-sm font-bold tracking-wider transition-colors ${
            activeTab === 'BORROWED'
              ? 'bg-red-500/10 text-red-400 border border-red-500/20'
              : 'bg-neutral-900 text-neutral-500 border border-neutral-800'
          }`}
        >
          BORROWED
        </button>
      </div>

      {/* List Itemization */}
      <div className="flex-1 overflow-y-auto px-4 pb-32 flex flex-col gap-3">
        {activeList.length === 0 ? (
          <div className="text-center text-neutral-500 mt-10 text-sm font-medium">
            No active {activeTab === 'LENT' ? 'receivables' : 'payables'}.
          </div>
        ) : (
          activeList.map((loan) => {
            const date = new Date(loan.date).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            });
            return (
              <div
                key={loan.id}
                onClick={() => handleOpenModal(loan)}
                className="bg-neutral-900/50 border border-neutral-800 rounded-2xl p-4 flex flex-col gap-3 cursor-pointer hover:bg-neutral-800 transition-colors active:scale-95"
              >
                <div className="flex justify-between items-start">
                  <div className="flex flex-col">
                    <span className="font-bold text-white text-base capitalize">
                      {loan.person_name}
                    </span>
                    <span className="text-[11px] text-neutral-500 uppercase tracking-widest">
                      {date} • {loan.description}
                    </span>
                  </div>
                  <div className="flex flex-col items-end">
                    <span
                      className={`text-lg font-bold tracking-tight ${
                        activeTab === 'LENT' ? 'text-green-400' : 'text-red-400'
                      }`}
                    >
                      ₱{formatMoney(loan.remaining)}
                    </span>
                  </div>
                </div>

                {loan.settled > 0 && (
                  <div className="flex justify-between items-center text-xs border-t border-neutral-800 pt-2 mt-1">
                    <span className="text-neutral-500 font-medium">
                      Principal: ₱{formatMoney(loan.principal)}
                    </span>
                    <span className="text-neutral-400 font-medium border border-neutral-700 bg-neutral-800/50 px-2 py-0.5 rounded-md">
                      Settled: ₱{formatMoney(loan.settled)}
                    </span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Centered Explicit Settlement Routing Modal */}
      {selectedLoan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto bg-neutral-900 border border-neutral-800 rounded-3xl p-6 flex flex-col gap-6 animate-in zoom-in-95 duration-200 shadow-2xl relative">
            <div className="flex justify-between items-start">
              <div className="flex flex-col">
                <h3 className="text-xl font-bold tracking-tight text-white capitalize">
                  {activeTab === 'LENT'
                    ? `Collect from ${selectedLoan.person_name}`
                    : `Pay ${selectedLoan.person_name}`}
                </h3>
                <span className="text-sm text-neutral-400">
                  Remaining Balance:{' '}
                  <b className="text-white">₱{formatMoney(selectedLoan.remaining)}</b>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLoan(null)}
                className="p-2 -mt-2 -mr-2 text-neutral-500 hover:text-white bg-neutral-800/50 rounded-full active:scale-95 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <label className="text-[10px] text-neutral-500 font-bold uppercase tracking-widest pl-1">
                  Amount to Settle
                </label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400 font-bold">
                    ₱
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    value={amount}
                    onChange={(e) => {
                      setAmount(e.target.value);
                      setError('');
                    }}
                    className="w-full bg-black border border-neutral-800 rounded-2xl py-4 pl-8 pr-4 text-white font-bold tracking-tight focus:outline-none focus:border-neutral-600 transition-colors"
                    placeholder="0.00"
                  />
                </div>
              </div>

              <div className={`grid ${showTargetEnvelopeSelect ? 'grid-cols-2' : 'grid-cols-1'} gap-3`}>
                <div className="flex flex-col gap-2">
                  <label className="text-[10px] text-neutral-500 font-bold uppercase tracking-widest pl-1">
                    Target Wallet
                  </label>
                  <select
                    value={walletId}
                    onChange={(e) => setWalletId(e.target.value)}
                    className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-sm text-white font-medium focus:outline-none focus:border-neutral-600 appearance-none"
                  >
                    <option value="" disabled>
                      Select Wallet
                    </option>
                    {physicalWallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} (₱{formatMoney(Number(w.balance || 0))})
                      </option>
                    ))}
                  </select>
                </div>

                {showTargetEnvelopeSelect && (
                  <div className="flex flex-col gap-2">
                    <label className="text-[10px] text-neutral-500 font-bold uppercase tracking-widest pl-1">
                      Target Envelope
                    </label>
                    <select
                      value={envelopeId}
                      onChange={(e) => setEnvelopeId(e.target.value)}
                      className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-sm text-white font-medium focus:outline-none focus:border-neutral-600 appearance-none"
                    >
                      <option value="" disabled>
                        Select Envelope
                      </option>
                      {allocations.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} (₱{formatMoney(Number(a.balance || 0))})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {hasKnownDestinations && (
                <div className="flex flex-col gap-2">
                  <label className="text-[10px] text-neutral-500 font-bold uppercase tracking-widest pl-1">
                    Returning To Original Envelopes (Auto)
                  </label>
                  <div className="flex flex-col gap-2 bg-black rounded-xl p-3 border border-neutral-800">
                    {displayDestinations.map((dest, idx) => {
                      const allocName =
                        allocations.find((a) => a.id === dest.allocation_id)?.name || 'Unknown';
                      return (
                        <div key={idx} className="flex justify-between items-center text-sm font-medium">
                          <span className="text-neutral-400">{allocName}</span>
                          <span className="text-green-400">
                            +₱{dest.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {error && (
              <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-sm p-3 rounded-xl flex items-center gap-2">
                <AlertCircle size={16} /> {error}
              </div>
            )}

            {!showConfirm ? (
              <button
                type="button"
                onClick={() => {
                  const validationError = validateSettlement();
                  if (validationError) {
                    setError(validationError);
                    return;
                  }
                  setError('');
                  setShowConfirm(true);
                }}
                disabled={isSubmitting}
                className={`w-full py-4 rounded-2xl font-bold tracking-wide flex items-center justify-center gap-2 transition-all active:scale-95 ${
                  activeTab === 'LENT'
                    ? 'bg-green-600 hover:bg-green-500 text-white'
                    : 'bg-red-600 hover:bg-red-500 text-white'
                } disabled:opacity-50 disabled:pointer-events-none`}
              >
                <CheckCircle size={18} /> Review {activeTab === 'LENT' ? 'Collection' : 'Payment'}
              </button>
            ) : (
              <div className="flex flex-col gap-3 mt-2 animate-in fade-in zoom-in-95 duration-200">
                <div className="bg-black/50 border border-neutral-800 rounded-xl p-4 text-center">
                  <p className="text-xs text-neutral-400 font-medium mb-1">Are you sure?</p>
                  <p className="text-sm font-bold text-white">
                    {activeTab === 'LENT' ? 'Collecting' : 'Paying'} ₱
                    {numAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setShowConfirm(false)}
                    disabled={isSubmitting}
                    className="flex-1 py-3.5 rounded-xl font-semibold text-sm text-neutral-400 bg-neutral-800 hover:text-white transition-colors active:scale-95"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSettle}
                    disabled={isSubmitting}
                    className={`flex-1 py-3.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-colors active:scale-95 ${
                      activeTab === 'LENT'
                        ? 'bg-green-600 hover:bg-green-500 text-white'
                        : 'bg-red-600 hover:bg-red-500 text-white'
                    }`}
                  >
                    {isSubmitting ? '...' : 'Confirm'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
