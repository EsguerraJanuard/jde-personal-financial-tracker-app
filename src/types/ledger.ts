export interface WalletRef {
  name: string;
  group_type?: string;
}

export interface AllocationRef {
  name: string;
}

export interface WalletBalance {
  id: string;
  name: string;
  group_type: string;
  balance: number | string;
  is_pinned?: boolean | null;
  created_at?: string;
}

export interface AllocationBalance {
  id: string;
  name: string;
  target_percentage: number | string;
  balance?: number | string;
  created_at?: string;
}

export interface WalletLedgerItem {
  amount: number | string;
  wallet_id?: string;
  wallets?: WalletRef | WalletRef[] | null;
}

export interface AllocationLedgerItem {
  amount: number | string;
  allocation_id?: string;
  allocations?: AllocationRef | AllocationRef[] | null;
}

export interface TransactionRecord {
  id: string;
  type: string;
  description: string | null;
  created_at: string;
  parent_transaction_id?: string | null;
  wallet_ledger?: WalletLedgerItem[] | null;
  allocation_ledger?: AllocationLedgerItem[] | null;
}

export interface DebtorSummary {
  id: string;
  name: string;
  balance: number;
}

export interface DefaultDestination {
  allocation_id: string;
  amount: number;
}

export interface LoanRecord {
  id: string;
  person_name: string;
  description: string;
  date: string;
  principal: number;
  settled: number;
  remaining: number;
  defaultDestinations: DefaultDestination[];
}

export interface SourceSplitInput {
  allocation_id: string;
  amount: number;
}

export interface ProcessTransactionPayload {
  type:
    | 'INCOME_SPLIT'
    | 'INCOME_DIRECT'
    | 'EXPENSE'
    | 'LEND'
    | 'BORROW'
    | 'TRANSFER'
    | 'ADJUST'
    | 'SETTLE_DEBT'
    | 'DEBT_COLLECTION';
  amount: number;
  wallet_id?: string;
  allocation_id?: string;
  person_name?: string;
  lend_sources?: SourceSplitInput[];
  expense_sources?: SourceSplitInput[];
  destinations?: SourceSplitInput[];
  excluded_allocation_ids?: string[];
  description?: string;
  is_direct?: boolean;
  parent_transaction_id?: string;
  transfer_type?: 'WALLET' | 'ENVELOPE';
  from_id?: string;
  to_id?: string;
}
