import type { TransactionRecord } from '@/types/ledger';

export const OFFSET_ALLOCATION_IDS = [
  '05da18bc-f387-4be5-ad54-c6d924a15751', // Lent Money (Offset)
  '70736863-3ec1-4630-9487-077deda5cfe0', // Borrowed Money (Offset)
  '43f7c93e-37e6-4480-85b4-7557bb8e06fb', // Legacy Mama (Offset)
] as const;

const BORROW_OFFSET_IDS = [
  '70736863-3ec1-4630-9487-077deda5cfe0',
  '43f7c93e-37e6-4480-85b4-7557bb8e06fb',
];

const LEND_OFFSET_ID = '05da18bc-f387-4be5-ad54-c6d924a15751';

export function cleanPersonName(name?: string | null): string {
  return (name || '').replace(/\u200B/g, '').trim();
}

export function extractReversalTargetId(description?: string | null): string | null {
  if (!description?.startsWith('[REVERSAL] ')) return null;
  const match = description.match(/^\[REVERSAL\]\s+([0-9a-f-]{36})\b/i);
  if (match) return match[1];
  const parts = description.split(' ');
  return parts.length > 1 ? parts[1] : null;
}

export function formatReversalDescription(description?: string | null): string {
  if (!description) return '';
  if (!description.startsWith('[REVERSAL]')) return description;
  return description.replace(/^\[REVERSAL\]\s+[0-9a-f-]{36}\s*/i, '[REVERSAL] ').trim();
}

export interface FormattedTransactionDisplay {
  typeLabel: string;
  historyTitle: string;
  subtitle: string;
  displayAmount: number;
  displaySign: string;
  displayColor: string;
  isReversed: boolean;
  personName: string;
  personLabel: string;
  fromWallet: string;
  toWallet: string;
  toWalletLabel: string;
  isLentToPerson: boolean;
  isBorrowedFromPerson: boolean;
}

export function formatTransactionDisplay(tx: TransactionRecord): FormattedTransactionDisplay {
  const isReversed = Boolean(tx.description?.startsWith('[REVERSAL]'));
  const dir = isReversed ? -1 : 1;

  const wFrom = tx.wallet_ledger?.find((l) => Number(l.amount) * dir < 0);
  const wTo = tx.wallet_ledger?.find((l) => Number(l.amount) * dir > 0);
  const sWallet = Array.isArray(wFrom?.wallets) ? wFrom?.wallets[0] : wFrom?.wallets;
  const dWallet = Array.isArray(wTo?.wallets) ? wTo?.wallets[0] : wTo?.wallets;

  const isBorrowOffset = Boolean(
    tx.allocation_ledger?.some((l) => {
      if (l.allocation_id && BORROW_OFFSET_IDS.includes(l.allocation_id)) return true;
      const allocName = Array.isArray(l.allocations) ? l.allocations[0]?.name : l.allocations?.name;
      return (allocName || '').includes('Borrowed');
    })
  );

  const isLendOffset = Boolean(
    tx.allocation_ledger?.some((l) => {
      if (l.allocation_id === LEND_OFFSET_ID) return true;
      const allocName = Array.isArray(l.allocations) ? l.allocations[0]?.name : l.allocations?.name;
      return (allocName || '').includes('Lent');
    })
  );

  const isLentToPerson = dWallet?.group_type === 'Utang Sakin (Receivable)';
  const isBorrowedFromPerson = sWallet?.group_type === 'Utang Ko (Payable)';
  const isCollectedFromPerson = sWallet?.group_type === 'Utang Sakin (Receivable)';
  const isPaidToPerson = dWallet?.group_type === 'Utang Ko (Payable)';

  let displayAmount = 0;
  let displaySign = '';
  let displayColor = 'text-white';
  let typeLabel = tx.type?.replace(/_/g, ' ') || 'Unknown';
  let personName = '';
  let personLabel = '';
  let fromWallet = '';
  let toWallet = '';
  const toWalletLabel = 'To Wallet';

  if (isBorrowOffset || tx.type === 'BORROW' || isBorrowedFromPerson) {
    displayAmount = wTo ? Math.abs(Number(wTo.amount)) : wFrom ? Math.abs(Number(wFrom.amount)) : 0;
    displayColor = 'text-green-500';
    displaySign = '+';
    typeLabel = 'Borrow';
    personName = cleanPersonName(sWallet?.name) || 'Unknown';
    personLabel = 'Lender';
    toWallet = dWallet?.name || '';
  } else if (isLendOffset || tx.type === 'LEND' || isLentToPerson) {
    displayAmount = wFrom ? Math.abs(Number(wFrom.amount)) : wTo ? Math.abs(Number(wTo.amount)) : 0;
    displayColor = 'text-red-500';
    displaySign = '-';
    typeLabel = 'Lent';
    personName = cleanPersonName(dWallet?.name) || 'Unknown';
    personLabel = 'Borrower';
    fromWallet = sWallet?.name || '';
  } else if (tx.type === 'DEBT_COLLECTION' || isCollectedFromPerson) {
    displayAmount = wTo ? Math.abs(Number(wTo.amount)) : wFrom ? Math.abs(Number(wFrom.amount)) : 0;
    displayColor = 'text-green-500';
    displaySign = '+';
    typeLabel = 'Debt Collection';
    personName = cleanPersonName(sWallet?.name) || 'Unknown';
    personLabel = 'Collected From';
    toWallet = dWallet?.name || '';
  } else if (tx.type === 'SETTLE_DEBT' || isPaidToPerson) {
    displayAmount = wFrom ? Math.abs(Number(wFrom.amount)) : wTo ? Math.abs(Number(wTo.amount)) : 0;
    displayColor = 'text-red-500';
    displaySign = '-';
    typeLabel = 'Settle Debt';
    personName = cleanPersonName(dWallet?.name) || 'Unknown';
    personLabel = 'Paid To';
    fromWallet = sWallet?.name || '';
  } else if (tx.type === 'INCOME_SPLIT' || tx.type === 'INCOME_DIRECT') {
    displayAmount = wTo ? Math.abs(Number(wTo.amount)) : 0;
    displayColor = 'text-green-500';
    displaySign = '+';
    typeLabel = tx.type === 'INCOME_SPLIT' ? 'Split Income' : 'Direct Income';
    toWallet = dWallet?.name || 'Unknown';
  } else if (tx.type === 'MANUAL_ADJUSTMENT') {
    if (wFrom && !wTo) {
      displayAmount = Math.abs(Number(wFrom.amount));
      displayColor = 'text-orange-400';
      displaySign = '-';
      typeLabel = 'Balance Adjustment';
      fromWallet = sWallet?.name || 'Unknown';
    } else {
      displayAmount = wTo ? Math.abs(Number(wTo.amount)) : 0;
      displayColor = 'text-green-500';
      displaySign = '+';
      typeLabel = 'Direct Income';
      toWallet = dWallet?.name || 'Unknown';
    }
  } else if (tx.type === 'EXPENSE') {
    displayAmount = wFrom ? Math.abs(Number(wFrom.amount)) : 0;
    displayColor = 'text-white';
    displaySign = '-';
    typeLabel = 'Expense';
    fromWallet = sWallet?.name || 'Unknown';
  } else if (tx.type === 'TRANSFER') {
    const aFrom = tx.allocation_ledger?.find((l) => Number(l.amount) * dir < 0);
    const aTo = tx.allocation_ledger?.find((l) => Number(l.amount) * dir > 0);
    const hasWalletMovement = Boolean(wFrom || wTo);
    const hasEnvelopeMovement = Boolean(aFrom || aTo);

    if (hasWalletMovement) {
      displayAmount = wFrom ? Math.abs(Number(wFrom.amount)) : wTo ? Math.abs(Number(wTo.amount)) : 0;
      displayColor = 'text-blue-500';
      typeLabel = 'Wallet Transfer';
      fromWallet = sWallet?.name || 'Unknown';
      toWallet = dWallet?.name || 'Unknown';
    } else if (hasEnvelopeMovement) {
      displayAmount = aFrom ? Math.abs(Number(aFrom.amount)) : aTo ? Math.abs(Number(aTo.amount)) : 0;
      displayColor = 'text-purple-400';
      typeLabel = 'Envelope Transfer';
    } else {
      displayColor = 'text-neutral-500';
      typeLabel = 'Transfer';
    }
  }

  const cleanDesc = formatReversalDescription(tx.description);
  const historyTitle = cleanDesc || typeLabel;

  return {
    typeLabel,
    historyTitle,
    subtitle: cleanDesc,
    displayAmount,
    displaySign,
    displayColor,
    isReversed,
    personName,
    personLabel,
    fromWallet,
    toWallet,
    toWalletLabel,
    isLentToPerson,
    isBorrowedFromPerson,
  };
}
