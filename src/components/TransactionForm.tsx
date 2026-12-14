'use client';

import { useState, useRef, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { processTransaction } from '@/app/transaction/actions';
import type {
  AllocationBalance,
  DebtorSummary,
  ProcessTransactionPayload,
  WalletBalance,
} from '@/types/ledger';
import { ArrowLeft, ChevronDown, AlertCircle, X, Zap } from 'lucide-react';
import Link from 'next/link';

interface SelectFieldProps {
  value: string;
  onChange: (e: ChangeEvent<HTMLSelectElement>) => void;
  children: ReactNode;
}

function SelectField({ value, onChange, children }: SelectFieldProps) {
  return (
    <div className="relative">
      <select
        value={value}
        onChange={onChange}
        className="w-full bg-neutral-900 rounded-xl p-4 pr-12 text-sm font-medium outline-none appearance-none border border-transparent focus:border-neutral-700 transition-colors cursor-pointer"
      >
        {children}
      </select>
      <ChevronDown
        className="absolute right-4 top-1/2 -translate-y-1/2 text-neutral-500 pointer-events-none"
        size={18}
      />
    </div>
  );
}

interface SourceRow {
  id: number;
  allocation_id: string;
  amount: string;
}

interface TransactionFormProps {
  wallets: WalletBalance[];
  allocations: AllocationBalance[];
  debtors?: DebtorSummary[];
  contacts?: string[];
}

export default function TransactionForm({
  wallets,
  allocations,
  debtors = [],
  contacts = [],
}: TransactionFormProps) {
  const [tab, setTab] = useState<'INCOME' | 'EXPENSE' | 'LEND' | 'BORROW' | 'TRANSFER' | 'ADJUST'>(
    'INCOME'
  );
  const [loading, setLoading] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Refs for scrolling to errors and generating unique pure row keys
  const amountRef = useRef<HTMLDivElement>(null);
  const personRef = useRef<HTMLDivElement>(null);
  const lendSourceRef = useRef<HTMLDivElement>(null);
  const expenseSourceRef = useRef<HTMLDivElement>(null);
  const adjustRef = useRef<HTMLDivElement>(null);
  const nextRowIdRef = useRef(3);
  const getNextRowId = () => nextRowIdRef.current++;

  // Form State
  const [amount, setAmount] = useState('');
  const [expenseFirstManual, setExpenseFirstManual] = useState(false);
  const [lendFirstManual, setLendFirstManual] = useState(false);
  const [description, setDescription] = useState('');
  const [isDirect, setIsDirect] = useState(false);

  const [walletId, setWalletId] = useState(wallets[0]?.id || '');
  const [allocationId, setAllocationId] = useState(allocations[0]?.id || '');

  // Lend Specific
  const [personName, setPersonName] = useState('');
  const [lendSources, setLendSources] = useState<SourceRow[]>([
    { id: 1, allocation_id: allocations[0]?.id || '', amount: '' },
  ]);

  // Expense Specific
  const [expenseSources, setExpenseSources] = useState<SourceRow[]>([
    { id: 2, allocation_id: allocations[0]?.id || '', amount: '' },
  ]);

  // Transfer Specific
  const [transferType, setTransferType] = useState<'WALLET' | 'ENVELOPE'>('WALLET');
  const [transferToWalletId, setTransferToWalletId] = useState(
    wallets[1]?.id || wallets[0]?.id || ''
  );
  const [transferToAllocId, setTransferToAllocId] = useState(
    allocations[1]?.id || allocations[0]?.id || ''
  );

  // Adjust Specific
  const [excludedAllocIds, setExcludedAllocIds] = useState<string[]>([]);

  const remainingLend =
    (Math.round(Number(amount || 0) * 100) -
      lendSources.reduce((sum, s) => sum + Math.round(Number(s.amount || 0) * 100), 0)) /
    100;
  const remainingExpense =
    (Math.round(Number(amount || 0) * 100) -
      expenseSources.reduce((sum, s) => sum + Math.round(Number(s.amount || 0) * 100), 0)) /
    100;

  const adjustEligibleAllocations = allocations.filter(
    (a) => Number(a.target_percentage) > 0
  );

  // Non-blocking warning if an envelope balance will dip negative (allowed per personal envelope policy)
  const hasNegativeEnvelopeWarning = (sources: SourceRow[]) => {
    const totalsByAlloc = new Map<string, number>();
    for (const s of sources) {
      const amt = Number(s.amount || 0);
      if (s.allocation_id && Number.isFinite(amt) && amt > 0) {
        totalsByAlloc.set(
          s.allocation_id,
          (totalsByAlloc.get(s.allocation_id) || 0) + Math.round(amt * 100)
        );
      }
    }
    for (const [allocId, takeCents] of totalsByAlloc.entries()) {
      const alloc = allocations.find((a) => a.id === allocId);
      const balCents = Math.round(Number(alloc?.balance || 0) * 100);
      if (takeCents > balCents) return true;
    }
    return false;
  };

  // Auto-select sufficient wallet and envelope(s) for a given lend amount
  const autoSelectForLend = (targetAmount: number, overrideWalletId?: string) => {
    const targetCents = Math.round(targetAmount * 100);
    if (!Number.isFinite(targetAmount) || targetCents <= 0) return;

    // 1. Wallet selection: Pick wallet with sufficient funds (or highest balance)
    const effectiveWalletId = overrideWalletId ?? walletId;
    const currentW = wallets.find((w) => w.id === effectiveWalletId);
    if (!currentW || Math.round(Number(currentW.balance || 0) * 100) < targetCents) {
      const sufficientWallets = wallets
        .filter((w) => Math.round(Number(w.balance || 0) * 100) >= targetCents)
        .sort((a, b) => Number(b.balance || 0) - Number(a.balance || 0));

      if (sufficientWallets.length > 0) {
        setWalletId(sufficientWallets[0].id);
      } else {
        const highestW = [...wallets].sort(
          (a, b) => Number(b.balance || 0) - Number(a.balance || 0)
        )[0];
        if (highestW) {
          setWalletId(highestW.id);
        }
      }
    }

    // 2. Envelope selection in integer cents:
    const cleanStr = (targetCents / 100).toString();
    const sufficientEnvelopes = allocations
      .filter((a) => Math.round(Number(a.balance || 0) * 100) >= targetCents)
      .sort((a, b) => Number(b.balance || 0) - Number(a.balance || 0));

    if (sufficientEnvelopes.length > 0) {
      const currentEnvSufficient = sufficientEnvelopes.find(
        (a) => a.id === lendSources[0]?.allocation_id
      );
      const chosenEnv = currentEnvSufficient || sufficientEnvelopes[0];

      setLendSources([
        {
          id: getNextRowId(),
          allocation_id: chosenEnv.id,
          amount: cleanStr,
        },
      ]);
      setLendFirstManual(false);
    } else {
      const positiveEnvelopes = allocations
        .filter((a) => Math.round(Number(a.balance || 0) * 100) > 0)
        .sort((a, b) => Number(b.balance || 0) - Number(a.balance || 0));

      let remainingCents = targetCents;
      const newSources: SourceRow[] = [];

      for (const env of positiveEnvelopes) {
        if (remainingCents <= 0) break;
        const envBalCents = Math.round(Number(env.balance || 0) * 100);
        const takeCents = Math.min(envBalCents, remainingCents);
        if (takeCents > 0) {
          newSources.push({
            id: getNextRowId(),
            allocation_id: env.id,
            amount: (takeCents / 100).toString(),
          });
          remainingCents -= takeCents;
        }
      }

      if (newSources.length > 0) {
        if (remainingCents > 0) {
          const lastIdx = newSources.length - 1;
          const lastCents = Math.round(Number(newSources[lastIdx].amount) * 100);
          newSources[lastIdx].amount = ((lastCents + remainingCents) / 100).toString();
        }
        setLendSources(newSources);
        setLendFirstManual(false);
      } else {
        setLendSources([
          {
            id: getNextRowId(),
            allocation_id: allocations[0]?.id || '',
            amount: cleanStr,
          },
        ]);
        setLendFirstManual(false);
      }
    }
  };

  // Max amount handler
  const handleMaxAmount = () => {
    let max = 0;
    let selectedWalletForLend = walletId;

    if (tab === 'EXPENSE') {
      const w = wallets.find((wItem) => wItem.id === walletId);
      max = Math.max(0, Number(w?.balance || 0));
    } else if (tab === 'LEND') {
      const sortedW = [...wallets].sort(
        (a, b) => Number(b.balance || 0) - Number(a.balance || 0)
      );
      const bestW = sortedW[0];
      max = Math.max(0, Number(bestW?.balance || 0));
      if (bestW) {
        selectedWalletForLend = bestW.id;
        if (bestW.id !== walletId) {
          setWalletId(bestW.id);
        }
      }
    } else if (tab === 'TRANSFER') {
      if (transferType === 'WALLET') {
        const w = wallets.find((wItem) => wItem.id === walletId);
        max = Math.max(0, Number(w?.balance || 0));
      } else {
        const a = allocations.find((aItem) => aItem.id === allocationId);
        max = Math.max(0, Number(a?.balance || 0));
      }
    } else if (tab === 'ADJUST') {
      const w = wallets.find((wItem) => wItem.id === walletId);
      max = Math.max(0, Number(w?.balance || 0));
    }

    if (max > 0) {
      const val = (Math.round(max * 100) / 100).toString();
      setAmount(val);
      setErrors((prev) => ({ ...prev, amount: '' }));

      if (tab === 'LEND') {
        autoSelectForLend(Number(val), selectedWalletForLend);
      } else if (tab === 'EXPENSE' && expenseSources.length === 1 && !expenseFirstManual) {
        setExpenseSources([{ ...expenseSources[0], amount: val }]);
      }
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const newErrors: Record<string, string> = {};
    const parsedAmount = Number(amount);

    if (!amount || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      newErrors.amount = 'Please enter a valid amount';
      amountRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    if (tab !== 'BORROW' && tab !== 'TRANSFER' && !walletId) {
      newErrors.amount = 'No wallet available';
    }

    if (tab === 'INCOME' && isDirect && !allocationId) {
      newErrors.amount = 'No envelope available';
    }

    if (tab === 'LEND') {
      if (!personName.trim()) {
        newErrors.personName = 'Required';
        if (!newErrors.amount) {
          personRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
      const hasInvalidLendRow = lendSources.some((s) => {
        const v = Number(s.amount);
        return !s.allocation_id || !Number.isFinite(v) || v <= 0;
      });
      if (hasInvalidLendRow) {
        newErrors.lendSource = 'Each envelope amount must be greater than 0';
        if (!newErrors.amount && !newErrors.personName) {
          lendSourceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      } else if (parsedAmount > 0 && Math.round(remainingLend * 100) !== 0) {
        newErrors.lendSource = 'Remaining balance must be exactly 0';
        if (!newErrors.amount && !newErrors.personName) {
          lendSourceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    }

    if (tab === 'BORROW') {
      if (!personName.trim()) {
        newErrors.personName = 'Required';
        if (!newErrors.amount) {
          personRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    }

    if (tab === 'EXPENSE') {
      const hasInvalidExpenseRow = expenseSources.some((s) => {
        const v = Number(s.amount);
        return !s.allocation_id || !Number.isFinite(v) || v <= 0;
      });
      if (hasInvalidExpenseRow) {
        newErrors.expenseSource = 'Each envelope amount must be greater than 0';
        if (!newErrors.amount) {
          expenseSourceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      } else if (parsedAmount > 0 && Math.round(remainingExpense * 100) !== 0) {
        newErrors.expenseSource = 'Remaining balance must be exactly 0';
        if (!newErrors.amount) {
          expenseSourceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    }

    if (tab === 'TRANSFER') {
      if (transferType === 'WALLET' && (!walletId || !transferToWalletId || walletId === transferToWalletId)) {
        newErrors.transfer = 'Source and destination wallets must be different';
      }
      if (
        transferType === 'ENVELOPE' &&
        (!allocationId || !transferToAllocId || allocationId === transferToAllocId)
      ) {
        newErrors.transfer = 'Source and destination envelopes must be different';
      }
    }

    if (tab === 'ADJUST') {
      const includedActive = adjustEligibleAllocations.filter(
        (a) => !excludedAllocIds.includes(a.id)
      );
      if (includedActive.length === 0) {
        newErrors.adjust = 'Keep at least one active split envelope selected';
        if (!newErrors.amount) {
          adjustRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setShowConfirm(true);
  };

  const [successData, setSuccessData] = useState<{
    type: string;
    amount: number;
    splitBreakdown: Array<{ name: string; amount: number }> | null;
  } | null>(null);

  const confirmTransaction = async () => {
    setLoading(true);
    setShowConfirm(false);

    const type: ProcessTransactionPayload['type'] =
      tab === 'INCOME' ? (isDirect ? 'INCOME_DIRECT' : 'INCOME_SPLIT') : tab;

    try {
      const res = await processTransaction({
        type,
        amount: Number(amount),
        wallet_id: walletId,
        allocation_id: allocationId,
        person_name: personName.trim(),
        lend_sources:
          tab === 'LEND'
            ? lendSources.map((s) => ({ allocation_id: s.allocation_id, amount: Number(s.amount) }))
            : [],
        expense_sources:
          tab === 'EXPENSE'
            ? expenseSources.map((s) => ({
                allocation_id: s.allocation_id,
                amount: Number(s.amount),
              }))
            : [],
        excluded_allocation_ids: tab === 'ADJUST' ? excludedAllocIds : undefined,
        description,
        is_direct: isDirect,
        transfer_type: tab === 'TRANSFER' ? transferType : undefined,
        from_id:
          tab === 'TRANSFER' ? (transferType === 'WALLET' ? walletId : allocationId) : undefined,
        to_id:
          tab === 'TRANSFER'
            ? transferType === 'WALLET'
              ? transferToWalletId
              : transferToAllocId
            : undefined,
      });

      if (res?.success) {
        setSuccessData({ type, amount: Number(amount), splitBreakdown: res.splitBreakdown });
      } else {
        setLoading(false);
      }
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Transaction failed.');
      setLoading(false);
    }
  };

  const expenseEnvelopeDeficit = tab === 'EXPENSE' && hasNegativeEnvelopeWarning(expenseSources);
  const lendEnvelopeDeficit = tab === 'LEND' && hasNegativeEnvelopeWarning(lendSources);

  return (
    <div className="flex flex-col h-full relative">
      <header className="flex items-center gap-4 p-5 border-b border-neutral-900">
        <Link
          href="/"
          className="p-2 -ml-2 bg-neutral-900 rounded-full active:scale-95 transition-transform"
        >
          <ArrowLeft size={20} />
        </Link>
        <h1 className="font-semibold text-lg">New Transaction</h1>
      </header>

      <div className="p-5 grid grid-cols-3 grid-rows-2 gap-1.5">
        {(['INCOME', 'EXPENSE', 'LEND', 'BORROW', 'TRANSFER', 'ADJUST'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTab(t);
              setErrors({});
              setExpenseFirstManual(false);
              setLendFirstManual(false);
              const numAmt = Number(amount);
              if (t === 'LEND' && numAmt > 0) {
                autoSelectForLend(numAmt);
              } else if (t === 'EXPENSE' && numAmt > 0 && expenseSources.length === 1) {
                setExpenseSources([{ ...expenseSources[0], amount }]);
              }
            }}
            className={`py-2.5 text-[10px] font-bold rounded-lg uppercase tracking-wider transition-colors ${
              tab === t ? 'bg-white text-black' : 'bg-neutral-900 text-neutral-500'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-6 flex-1" noValidate>
        {/* AMOUNT WITH MAX BUTTON */}
        <div className="flex flex-col gap-2" ref={amountRef}>
          <div className="flex justify-between items-end">
            <label className="text-[11px] text-neutral-500 uppercase tracking-widest font-semibold">
              {tab === 'ADJUST' ? 'Shortfall Amount' : 'Amount'}
            </label>
            {errors.amount && (
              <span className="text-[10px] text-red-400 font-medium flex items-center gap-1">
                <AlertCircle size={10} /> {errors.amount}
              </span>
            )}
          </div>
          <div className="relative">
            <span className="absolute left-5 top-1/2 -translate-y-1/2 text-xl font-medium text-neutral-400">
              ₱
            </span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => {
                const val = e.target.value;
                setAmount(val);
                setErrors((prev) => ({ ...prev, amount: '' }));
                const numVal = Number(val);

                // Auto-mirror into first expense row if user hasn't manually edited splits
                if (tab === 'EXPENSE' && expenseSources.length === 1 && !expenseFirstManual) {
                  setExpenseSources([{ ...expenseSources[0], amount: val }]);
                }

                // In LEND: auto-select sufficient wallet & envelopes
                if (tab === 'LEND' && !lendFirstManual) {
                  if (Number.isFinite(numVal) && numVal > 0) {
                    autoSelectForLend(numVal);
                  } else {
                    setLendSources([
                      {
                        id: getNextRowId(),
                        allocation_id: lendSources[0]?.allocation_id || allocations[0]?.id || '',
                        amount: val,
                      },
                    ]);
                  }
                }
              }}
              className={`w-full bg-neutral-900 rounded-2xl pl-12 pr-20 py-5 text-3xl font-semibold outline-none transition-shadow ${
                errors.amount ? 'ring-1 ring-red-500/50' : 'focus:ring-2 focus:ring-neutral-700'
              }`}
              placeholder="0"
            />
            {tab !== 'INCOME' && tab !== 'BORROW' && (
              <button
                type="button"
                onClick={handleMaxAmount}
                className="absolute right-4 top-1/2 -translate-y-1/2 px-3 py-1.5 text-[11px] font-bold text-neutral-300 hover:text-white bg-neutral-800 hover:bg-neutral-700 active:scale-95 rounded-xl uppercase tracking-wider transition-all"
              >
                MAX
              </button>
            )}
          </div>
        </div>

        {/* FROM / TO WALLET — hidden for BORROW & TRANSFER & ADJUST */}
        {tab !== 'BORROW' && tab !== 'TRANSFER' && tab !== 'ADJUST' && (
          <div className="flex flex-col gap-2">
            <div className="flex justify-between items-end">
              <label className="text-[11px] text-neutral-500 uppercase tracking-widest font-semibold">
                {tab === 'INCOME' ? 'To Wallet' : 'From Wallet'}
              </label>
              {tab === 'LEND' && Number(amount) > 0 && (
                <span className="text-[10px] text-neutral-400 font-medium">
                  {wallets.find(
                    (w) => w.id === walletId && Number(w.balance || 0) >= Number(amount)
                  )
                    ? '✓ Sufficient funds'
                    : '⚠️ Low balance'}
                </span>
              )}
            </div>
            <SelectField value={walletId} onChange={(e) => setWalletId(e.target.value)}>
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} (₱{Number(w.balance || 0).toLocaleString()})
                </option>
              ))}
            </SelectField>
          </div>
        )}

        {/* ADJUST WALLET */}
        {tab === 'ADJUST' && (
          <div className="flex flex-col gap-2">
            <label className="text-[11px] text-neutral-500 uppercase tracking-widest font-semibold">
              Wallet to Adjust
            </label>
            <SelectField value={walletId} onChange={(e) => setWalletId(e.target.value)}>
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} (₱{Number(w.balance || 0).toLocaleString()})
                </option>
              ))}
            </SelectField>
          </div>
        )}

        {/* INCOME TABS */}
        {tab === 'INCOME' && (
          <div className="flex flex-col gap-3">
            <label className="text-[11px] text-neutral-500 uppercase tracking-widest font-semibold">
              Distribution
            </label>
            <div className="flex gap-2 p-1 bg-neutral-900 rounded-xl">
              <button
                type="button"
                onClick={() => setIsDirect(false)}
                className={`flex-1 py-2.5 rounded-lg text-xs font-semibold ${
                  !isDirect ? 'bg-neutral-700 text-white' : 'text-neutral-500 hover:text-neutral-300'
                }`}
              >
                Split
              </button>
              <button
                type="button"
                onClick={() => setIsDirect(true)}
                className={`flex-1 py-2.5 rounded-lg text-xs font-semibold ${
                  isDirect ? 'bg-neutral-700 text-white' : 'text-neutral-500 hover:text-neutral-300'
                }`}
              >
                Direct
              </button>
            </div>

            {isDirect && (
              <SelectField value={allocationId} onChange={(e) => setAllocationId(e.target.value)}>
                {allocations.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} (₱{Number(a.balance || 0).toLocaleString()})
                  </option>
                ))}
              </SelectField>
            )}
          </div>
        )}

        {/* EXPENSE TAB */}
        {tab === 'EXPENSE' && (
          <div className="flex flex-col gap-3" ref={expenseSourceRef}>
            <div className="flex justify-between items-end">
              <label className="text-[11px] text-neutral-500 uppercase tracking-widest font-semibold">
                From Envelopes
              </label>
              {errors.expenseSource ? (
                <span className="text-[10px] text-red-400 font-medium flex items-center gap-1">
                  <AlertCircle size={10} /> {errors.expenseSource}
                </span>
              ) : (
                <span
                  className={`text-[10px] font-bold uppercase tracking-widest ${
                    Math.abs(remainingExpense) < 0.01 ? 'text-green-400' : 'text-orange-400'
                  }`}
                >
                  Remaining: ₱
                  {remainingExpense.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
              )}
            </div>

            {expenseSources.map((source, idx) => (
              <div key={source.id} className="flex gap-2">
                <select
                  value={source.allocation_id}
                  onChange={(e) => {
                    const newSources = [...expenseSources];
                    newSources[idx] = { ...newSources[idx], allocation_id: e.target.value };
                    setExpenseSources(newSources);
                    setErrors((prev) => ({ ...prev, expenseSource: '' }));
                  }}
                  className="flex-1 bg-neutral-900 rounded-xl px-3 py-4 text-sm font-medium outline-none border border-transparent focus:border-neutral-700"
                >
                  {allocations.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} (₱{Number(a.balance || 0).toLocaleString()})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="₱0"
                  value={source.amount}
                  onChange={(e) => {
                    const newSources = [...expenseSources];
                    newSources[idx] = { ...newSources[idx], amount: e.target.value };
                    setExpenseSources(newSources);
                    setErrors((prev) => ({ ...prev, expenseSource: '' }));
                    setExpenseFirstManual(true);
                  }}
                  className="w-24 bg-neutral-900 rounded-xl px-3 py-4 text-sm font-semibold outline-none text-right border border-transparent focus:border-neutral-700"
                />
                {expenseSources.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setExpenseSources(expenseSources.filter((_, i) => i !== idx));
                      setErrors((prev) => ({ ...prev, expenseSource: '' }));
                    }}
                    className="flex items-center justify-center p-3 text-neutral-500 hover:text-red-400 bg-neutral-900 rounded-xl border border-transparent transition-colors"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            ))}

            {expenseEnvelopeDeficit && (
              <span className="text-[10px] text-amber-400 font-medium">
                Note: Selected envelope will go negative after this expense.
              </span>
            )}

            <button
              type="button"
              onClick={() => {
                setExpenseSources((prev) => {
                  const updated = prev.map((s, i) =>
                    i === 0 && !expenseFirstManual ? { ...s, amount: '' } : s
                  );
                  return [
                    ...updated,
                    { id: getNextRowId(), allocation_id: allocations[0]?.id || '', amount: '' },
                  ];
                });
                setExpenseFirstManual(true);
              }}
              className="text-[11px] font-bold uppercase tracking-widest text-neutral-400 py-3 border border-neutral-800 rounded-xl border-dashed active:bg-neutral-900 transition-colors"
            >
              + Add Envelope
            </button>
          </div>
        )}

        {/* LEND TAB */}
        {tab === 'LEND' && (
          <>
            <div className="flex flex-col gap-2" ref={personRef}>
              <div className="flex justify-between items-end">
                <label className="text-[11px] text-neutral-500 uppercase tracking-widest font-semibold">
                  For (Person)
                </label>
                {errors.personName && (
                  <span className="text-[10px] text-red-400 font-medium flex items-center gap-1">
                    <AlertCircle size={10} /> {errors.personName}
                  </span>
                )}
              </div>

              {/* Current Active Debtors (May Utang) Quick Chips */}
              {debtors.length > 0 && (
                <div className="flex flex-col gap-1.5 mb-1">
                  <span className="text-[10px] text-neutral-500 uppercase tracking-wider font-semibold">
                    Current Debtors (May Utang):
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {debtors.map((d) => {
                      const isSelected = personName.trim().toLowerCase() === d.name.toLowerCase();
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => {
                            setPersonName(d.name);
                            setErrors((prev) => ({ ...prev, personName: '' }));
                          }}
                          className={`text-xs px-3 py-1.5 rounded-xl border transition-all active:scale-95 flex items-center gap-1.5 ${
                            isSelected
                              ? 'bg-white text-black border-white font-bold shadow-md'
                              : 'bg-neutral-900 text-neutral-300 border-neutral-800 hover:border-neutral-700 font-medium'
                          }`}
                        >
                          <span>{d.name}</span>
                          <span
                            className={`text-[10px] ${
                              isSelected ? 'text-neutral-700' : 'text-neutral-500'
                            }`}
                          >
                            ₱{d.balance.toLocaleString()}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <input
                type="text"
                value={personName}
                onChange={(e) => {
                  setPersonName(e.target.value);
                  setErrors((prev) => ({ ...prev, personName: '' }));
                }}
                className={`w-full bg-neutral-900 rounded-xl px-5 py-4 text-sm font-medium outline-none transition-shadow ${
                  errors.personName
                    ? 'ring-1 ring-red-500/50'
                    : 'focus:ring-2 focus:ring-neutral-700'
                }`}
                placeholder="e.g. Papa, Kuya ER, etc."
              />

              {/* Matching Contacts Suggestions while typing */}
              {personName.trim().length > 0 &&
                (() => {
                  const query = personName.trim().toLowerCase();
                  const matches = contacts.filter(
                    (c) => c.toLowerCase().includes(query) && c.toLowerCase() !== query
                  );
                  if (matches.length === 0) return null;
                  return (
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="text-[10px] text-neutral-500 font-medium">Suggestions:</span>
                      {matches.slice(0, 5).map((match) => (
                        <button
                          key={match}
                          type="button"
                          onClick={() => {
                            setPersonName(match);
                            setErrors((prev) => ({ ...prev, personName: '' }));
                          }}
                          className="text-[11px] px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 hover:text-white transition-colors"
                        >
                          {match}
                        </button>
                      ))}
                    </div>
                  );
                })()}
            </div>

            <div className="flex flex-col gap-2" ref={lendSourceRef}>
              <div className="flex justify-between items-end">
                <div className="flex items-center gap-2">
                  <label className="text-[11px] text-neutral-500 uppercase tracking-widest font-semibold">
                    Source Envelopes
                  </label>
                  {Number(amount) > 0 && (
                    <button
                      type="button"
                      onClick={() => autoSelectForLend(Number(amount))}
                      className="text-[10px] text-neutral-400 hover:text-white bg-neutral-800 hover:bg-neutral-700 px-2 py-0.5 rounded-md font-semibold transition-colors flex items-center gap-1 active:scale-95"
                      title="Auto-select envelopes and wallet with sufficient balance"
                    >
                      <Zap size={10} className="text-yellow-400" />
                      <span>Auto-select</span>
                    </button>
                  )}
                </div>
                {errors.lendSource ? (
                  <span className="text-[10px] text-red-400 font-medium flex items-center gap-1">
                    <AlertCircle size={10} /> {errors.lendSource}
                  </span>
                ) : (
                  <span
                    className={`text-[10px] font-bold uppercase tracking-widest ${
                      Math.abs(remainingLend) < 0.01 ? 'text-green-400' : 'text-orange-400'
                    }`}
                  >
                    Remaining: ₱
                    {remainingLend.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-3">
                {lendSources.map((source, idx) => (
                  <div key={source.id} className="flex gap-2">
                    <div className="flex-1">
                      <SelectField
                        value={source.allocation_id}
                        onChange={(e) => {
                          const newSources = [...lendSources];
                          newSources[idx] = { ...newSources[idx], allocation_id: e.target.value };
                          setLendSources(newSources);
                          setErrors((prev) => ({ ...prev, lendSource: '' }));
                        }}
                      >
                        {allocations.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} (₱{Number(a.balance || 0).toLocaleString()})
                          </option>
                        ))}
                      </SelectField>
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="₱0"
                      value={source.amount}
                      onChange={(e) => {
                        const newSources = [...lendSources];
                        newSources[idx] = { ...newSources[idx], amount: e.target.value };
                        setLendSources(newSources);
                        setErrors((prev) => ({ ...prev, lendSource: '' }));
                        setLendFirstManual(true);
                      }}
                      className="w-24 bg-neutral-900 rounded-xl px-3 py-4 text-sm font-semibold outline-none text-right border border-transparent focus:border-neutral-700"
                    />
                    {lendSources.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setLendSources(lendSources.filter((_, i) => i !== idx));
                          setErrors((prev) => ({ ...prev, lendSource: '' }));
                        }}
                        className="flex items-center justify-center p-3 text-neutral-500 hover:text-red-400 bg-neutral-900 rounded-xl border border-transparent transition-colors"
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>
                ))}

                {lendEnvelopeDeficit && (
                  <span className="text-[10px] text-amber-400 font-medium">
                    Note: Selected envelope will go negative after this lend.
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setLendSources((prev) => {
                      const updated = prev.map((s, i) =>
                        i === 0 && !lendFirstManual ? { ...s, amount: '' } : s
                      );
                      return [
                        ...updated,
                        { id: getNextRowId(), allocation_id: allocations[0]?.id || '', amount: '' },
                      ];
                    });
                    setLendFirstManual(true);
                  }}
                  className="text-[11px] font-bold uppercase tracking-widest text-neutral-400 py-3 border border-neutral-800 rounded-xl border-dashed active:bg-neutral-900 transition-colors"
                >
                  + Add Envelope
                </button>
              </div>
            </div>
          </>
        )}

        {/* BORROW TAB */}
        {tab === 'BORROW' && (
          <div className="flex flex-col gap-2" ref={personRef}>
            <div className="flex justify-between items-end">
              <label className="text-[11px] text-neutral-500 uppercase tracking-widest font-semibold">
                Borrowed From
              </label>
              {errors.personName && (
                <span className="text-[10px] text-red-400 font-medium flex items-center gap-1">
                  <AlertCircle size={10} /> {errors.personName}
                </span>
              )}
            </div>
            <input
              type="text"
              value={personName}
              onChange={(e) => {
                setPersonName(e.target.value);
                setErrors((prev) => ({ ...prev, personName: '' }));
              }}
              className={`w-full bg-neutral-900 rounded-xl px-5 py-4 text-sm font-medium outline-none transition-shadow ${
                errors.personName
                  ? 'ring-1 ring-red-500/50'
                  : 'focus:ring-2 focus:ring-neutral-700'
              }`}
              placeholder="e.g. Mama"
            />
          </div>
        )}

        {/* TRANSFER TAB */}
        {tab === 'TRANSFER' && (
          <div className="flex flex-col gap-4">
            <div className="flex gap-2 p-1 bg-neutral-900 rounded-xl">
              <button
                type="button"
                onClick={() => setTransferType('WALLET')}
                className={`flex-1 py-2.5 rounded-lg text-xs font-semibold ${
                  transferType === 'WALLET'
                    ? 'bg-neutral-700 text-white'
                    : 'text-neutral-500 hover:text-neutral-300'
                }`}
              >
                Wallet to Wallet
              </button>
              <button
                type="button"
                onClick={() => setTransferType('ENVELOPE')}
                className={`flex-1 py-2.5 rounded-lg text-xs font-semibold ${
                  transferType === 'ENVELOPE'
                    ? 'bg-neutral-700 text-white'
                    : 'text-neutral-500 hover:text-neutral-300'
                }`}
              >
                Envelope to Envelope
              </button>
            </div>

            {errors.transfer && (
              <div className="text-[10px] text-red-400 font-medium flex items-center gap-1">
                <AlertCircle size={10} /> {errors.transfer}
              </div>
            )}

            {transferType === 'WALLET' ? (
              <>
                <div className="flex flex-col gap-2">
                  <label className="text-[11px] text-neutral-500 uppercase tracking-widest font-semibold">
                    From Wallet
                  </label>
                  <SelectField
                    value={walletId}
                    onChange={(e) => {
                      setWalletId(e.target.value);
                      setErrors((prev) => ({ ...prev, transfer: '' }));
                    }}
                  >
                    {wallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} (₱{Number(w.balance || 0).toLocaleString()})
                      </option>
                    ))}
                  </SelectField>
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-[11px] text-neutral-500 uppercase tracking-widest font-semibold">
                    To Wallet
                  </label>
                  <SelectField
                    value={transferToWalletId}
                    onChange={(e) => {
                      setTransferToWalletId(e.target.value);
                      setErrors((prev) => ({ ...prev, transfer: '' }));
                    }}
                  >
                    {wallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} (₱{Number(w.balance || 0).toLocaleString()})
                      </option>
                    ))}
                  </SelectField>
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-col gap-2">
                  <label className="text-[11px] text-neutral-500 uppercase tracking-widest font-semibold">
                    From Envelope
                  </label>
                  <SelectField
                    value={allocationId}
                    onChange={(e) => {
                      setAllocationId(e.target.value);
                      setErrors((prev) => ({ ...prev, transfer: '' }));
                    }}
                  >
                    {allocations.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} (₱{Number(a.balance || 0).toLocaleString()})
                      </option>
                    ))}
                  </SelectField>
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-[11px] text-neutral-500 uppercase tracking-widest font-semibold">
                    To Envelope
                  </label>
                  <SelectField
                    value={transferToAllocId}
                    onChange={(e) => {
                      setTransferToAllocId(e.target.value);
                      setErrors((prev) => ({ ...prev, transfer: '' }));
                    }}
                  >
                    {allocations.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} (₱{Number(a.balance || 0).toLocaleString()})
                      </option>
                    ))}
                  </SelectField>
                </div>
              </>
            )}
          </div>
        )}

        {/* ADJUST TAB */}
        {tab === 'ADJUST' && (
          <div className="flex flex-col gap-3" ref={adjustRef}>
            <div className="flex justify-between items-end">
              <div className="flex flex-col">
                <label className="text-[11px] text-neutral-500 uppercase tracking-widest font-semibold">
                  Envelopes to Deduct From
                </label>
                <span className="text-[10px] text-neutral-400 mt-0.5">
                  Tap an envelope to exclude it from sharing the shortfall.
                </span>
              </div>
              {errors.adjust && (
                <span className="text-[10px] text-red-400 font-medium flex items-center gap-1">
                  <AlertCircle size={10} /> {errors.adjust}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              {adjustEligibleAllocations.map((a) => {
                const isExcluded = excludedAllocIds.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      setErrors((prev) => ({ ...prev, adjust: '' }));
                      if (isExcluded) {
                        setExcludedAllocIds((prev) => prev.filter((id) => id !== a.id));
                      } else {
                        setExcludedAllocIds((prev) => [...prev, a.id]);
                      }
                    }}
                    className={`flex flex-col items-start gap-1 p-3 rounded-2xl border text-left transition-colors active:scale-95 ${
                      !isExcluded
                        ? 'bg-neutral-900 border-neutral-700 hover:border-neutral-500 shadow-sm'
                        : 'bg-black border-neutral-900 opacity-40 hover:opacity-70'
                    }`}
                  >
                    <span
                      className={`text-xs font-bold ${
                        !isExcluded ? 'text-white' : 'text-neutral-500 line-through decoration-neutral-600'
                      }`}
                    >
                      {a.name}
                    </span>
                    <span className="text-[10px] font-medium text-neutral-500">
                      ₱{Number(a.balance || 0).toLocaleString()}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* NOTE */}
        <div className="flex flex-col gap-2 mt-2">
          <label className="text-[11px] text-neutral-500 uppercase tracking-widest font-semibold">
            Note (Optional)
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full bg-neutral-900 rounded-xl px-5 py-4 text-sm font-medium outline-none focus:ring-2 focus:ring-neutral-700 transition-shadow"
            placeholder={tab === 'ADJUST' ? 'e.g. GCash discrepancy' : 'e.g. Gas, Grocery'}
          />
        </div>

        {/* SUBMIT */}
        <button
          type="submit"
          disabled={loading}
          className="mt-4 mb-4 bg-white text-black font-bold rounded-2xl py-4 text-[13px] uppercase tracking-widest shadow-lg shadow-white/5 active:scale-95 transition-all disabled:opacity-50 disabled:scale-100"
        >
          {loading ? 'Processing...' : 'Review & Save'}
        </button>
      </form>

      {/* FIXED CONFIRMATION MODAL */}
      {showConfirm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-5 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-sm bg-neutral-900 border border-neutral-800 rounded-3xl p-6 flex flex-col gap-6 shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="text-center">
              <h3 className="text-xl font-semibold mb-1 tracking-tight">Confirm Transaction</h3>
              <p className="text-neutral-400 text-xs">Please review the details before saving.</p>
            </div>

            <div className="bg-black/50 rounded-2xl p-5 flex flex-col gap-4">
              <div className="flex justify-between items-center text-sm">
                <span className="text-neutral-500 font-medium">Type</span>
                <span className="font-bold uppercase text-xs text-right">
                  {tab} {tab === 'INCOME' && (isDirect ? '(Direct)' : '(Split)')}
                </span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-neutral-500 font-medium">Amount</span>
                <span className="font-bold text-xl">
                  ₱{Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </span>
              </div>
              {(tab === 'LEND' || tab === 'BORROW') && (
                <div className="flex justify-between items-center text-sm">
                  <span className="text-neutral-500 font-medium">
                    {tab === 'LEND' ? 'For' : 'From'}
                  </span>
                  <span className="font-medium text-white">{personName}</span>
                </div>
              )}
              {tab === 'TRANSFER' && transferType === 'WALLET' && (
                <>
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-neutral-500 font-medium">From Wallet</span>
                    <span className="font-medium text-white">
                      {wallets.find((w) => w.id === walletId)?.name}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-neutral-500 font-medium">To Wallet</span>
                    <span className="font-medium text-white">
                      {wallets.find((w) => w.id === transferToWalletId)?.name}
                    </span>
                  </div>
                </>
              )}
              {tab === 'TRANSFER' && transferType === 'ENVELOPE' && (
                <>
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-neutral-500 font-medium">From Envelope</span>
                    <span className="font-medium text-white">
                      {allocations.find((a) => a.id === allocationId)?.name}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-neutral-500 font-medium">To Envelope</span>
                    <span className="font-medium text-white">
                      {allocations.find((a) => a.id === transferToAllocId)?.name}
                    </span>
                  </div>
                </>
              )}
              {tab === 'ADJUST' && (
                <div className="flex justify-between items-center text-sm">
                  <span className="text-neutral-500 font-medium">Wallet to Adjust</span>
                  <span className="font-medium text-white">
                    {wallets.find((w) => w.id === walletId)?.name}
                  </span>
                </div>
              )}
            </div>

            <div className="flex gap-3 mt-2">
              <button
                type="button"
                onClick={() => setShowConfirm(false)}
                className="flex-1 py-3.5 rounded-xl font-semibold text-sm text-neutral-400 bg-neutral-800 hover:text-white transition-colors active:scale-95"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmTransaction}
                disabled={loading}
                className="flex-1 py-3.5 rounded-xl font-bold text-sm text-black bg-white hover:bg-neutral-200 transition-colors active:scale-95"
              >
                {loading ? '...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUCCESS MODAL */}
      {successData && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-5 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-sm bg-neutral-900 border border-neutral-800 rounded-3xl p-6 flex flex-col gap-6 shadow-2xl animate-in zoom-in-95 duration-300">
            <div className="text-center">
              <div className="w-16 h-16 bg-green-500/10 text-green-500 rounded-full flex items-center justify-center mx-auto mb-4">
                <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <h3 className="text-2xl font-bold mb-1 tracking-tight">Success!</h3>
              <p className="text-neutral-400 text-sm">Transaction has been saved.</p>
            </div>

            {successData.splitBreakdown && (
              <div className="bg-black/50 rounded-2xl p-5 flex flex-col gap-3">
                <h4 className="text-[10px] text-neutral-500 uppercase tracking-widest font-bold mb-2">
                  Split Summary (Centavo Rule)
                </h4>
                <div className="flex flex-col gap-2 max-h-[200px] overflow-y-auto">
                  {successData.splitBreakdown.map((item, idx) => (
                    <div key={idx} className="flex justify-between items-center text-sm">
                      <span className="font-medium text-neutral-300">{item.name}</span>
                      <span className="font-bold text-green-400">
                        {item.amount >= 0 ? '+' : '-'}₱
                        {Math.abs(item.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <Link
              href="/"
              className="mt-2 w-full flex items-center justify-center py-4 rounded-xl font-bold text-sm text-black bg-white hover:bg-neutral-200 transition-colors active:scale-95"
            >
              Done
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
