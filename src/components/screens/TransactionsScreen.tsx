"use client";

import { getMonthInstallment, getPlanningMonths, shiftCalendarMonth } from "@/lib/installmentSchedule";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { getMonthShortName } from "../../../shared/i18n";
import { formatCurrencyValue } from "../../../shared/currency";
import { useLanguage } from "@/lib/language";
import { useCurrency } from "@/lib/currency";
import { formatCentsFromNumber, formatCentsInput, parseCentsInput } from "@/lib/moneyInput";
import { useAuth } from "@/lib/auth";
import { AppIcon } from "@/components/AppIcon";
import {
  getErrorMessage,
  hasMissingColumnError,
  isOversizedHeaderError,
  isTransientNetworkError,
} from "@/lib/errorUtils";
import {
  getPaidResponsibleInstallmentCount,
  getPendingResponsibleInstallmentIndexes,
  getResponsibleInstallmentCount,
  getSettledResponsibleInstallmentAmount,
} from "@/lib/installmentResponsibility";

type Transaction = {
  id: string;
  type: "income" | "expense" | "card_expense";
  amount: number | string;
  description: string | null;
  category: string | null;
  date: string;
  account_id: string | null;
  card_id: string | null;
  is_fixed: boolean | null;
  is_installment: boolean | null;
  installment_total: number | null;
  installments_paid: number | null;
  responsibility_installment_indexes: number[] | null;
  is_paid: boolean | null;
};

type DisplayTransaction = Transaction & {
  baseId: string;
  displayId: string;
  displayDate: string;
  effectiveDate: string;
  displayAmount: number;
  installmentIndex?: number | null;
  isBudgetCarryover?: boolean;
};

type Account = {
  id: string;
  balance: number | string;
};

type CreditCard = {
  id: string;
  name: string;
  owner_type: "self" | "friend";
  friend_name: string | null;
};

type LegacyCreditCard = Omit<CreditCard, "owner_type" | "friend_name">;
type TransactionFilter = "all" | "income" | "expense";
type TransactionSort =
  | "date_desc"
  | "date_asc"
  | "amount_desc"
  | "amount_asc"
  | "alpha_asc"
  | "alpha_desc";

function toDateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getMonthLabel(date: Date, language: "pt" | "en") {
  const month = date.getMonth();
  const year = date.getFullYear();
  return `${getMonthShortName(language, month)} ${year}`;
}

function formatCurrency(value: number, language: "pt" | "en", currency: "BRL" | "EUR") {
  return formatCurrencyValue(value, language, currency);
}

const SALARY_CARRYOVER_DAY_LIMIT = 10;
const SALARY_HINT_KEYWORDS = ["salario", "salary", "wage", "payroll", "pagamento"];

function normalizeSearchText(value: string | null | undefined) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function isSameMonth(date: Date, month: Date) {
  return (
    date.getFullYear() === month.getFullYear() &&
    date.getMonth() === month.getMonth()
  );
}

function getTransactionsQueryEnd(date: Date) {
  return toDateString(
    new Date(date.getFullYear(), date.getMonth() + 1, SALARY_CARRYOVER_DAY_LIMIT),
  );
}

function isSalaryCarryoverCandidate(tx: Transaction, txDate: Date) {
  if (tx.type !== "income") return false;
  if (txDate.getDate() > SALARY_CARRYOVER_DAY_LIMIT) return false;

  const haystacks = [tx.description, tx.category].map(normalizeSearchText).filter(Boolean);
  return haystacks.some((text) =>
    SALARY_HINT_KEYWORDS.some((keyword) => text.includes(keyword)),
  );
}

function parseLocalDate(value: string) {
  const normalized = value.trim();
  const datePrefix = normalized.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (datePrefix) {
    const [, year, month, day] = datePrefix;
    return new Date(Number(year), Number(month) - 1, Number(day));
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function addMonthsClamped(date: Date, monthsToAdd: number) {
  const targetMonthStart = new Date(
    date.getFullYear(),
    date.getMonth() + monthsToAdd,
    1,
  );
  const lastDayOfTargetMonth = new Date(
    targetMonthStart.getFullYear(),
    targetMonthStart.getMonth() + 1,
    0,
  ).getDate();
  const safeDay = Math.min(date.getDate(), lastDayOfTargetMonth);
  return new Date(
    targetMonthStart.getFullYear(),
    targetMonthStart.getMonth(),
    safeDay,
  );
}

function toDateInputValue(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = parseLocalDate(value);
  return parsed ? toDateString(parsed) : "";
}

function formatDate(value: string, language: "pt" | "en") {
  const date = parseLocalDate(value) ?? new Date(value);
  return date.toLocaleDateString(language === "pt" ? "pt-BR" : "en-US");
}

function getTransactionTitle(
  tx: Pick<DisplayTransaction, "description" | "type">,
  t: (key: string) => string,
) {
  return tx.description || (tx.type === "income" ? t("newEntry.income") : tx.type === "card_expense" ? t("newEntry.cardExpense") : t("newEntry.expense"));
}

function getFilterLabel(filter: TransactionFilter, language: "pt" | "en") {
  if (filter === "income") return language === "pt" ? "Receitas" : "Income";
  if (filter === "expense") return language === "pt" ? "Despesas" : "Expenses";
  return language === "pt" ? "Todos" : "All";
}

function getSortLabel(sort: TransactionSort, language: "pt" | "en") {
  switch (sort) {
    case "date_asc":
      return language === "pt" ? "Data: mais antigas" : "Date: oldest first";
    case "amount_desc":
      return language === "pt" ? "Valor: maior primeiro" : "Amount: highest first";
    case "amount_asc":
      return language === "pt" ? "Valor: menor primeiro" : "Amount: lowest first";
    case "alpha_asc":
      return language === "pt" ? "A a Z" : "A to Z";
    case "alpha_desc":
      return language === "pt" ? "Z a A" : "Z to A";
    case "date_desc":
    default:
      return language === "pt" ? "Data: mais recentes" : "Date: newest first";
  }
}

function isCardOwnershipColumnMissing(error: unknown) {
  return hasMissingColumnError(error, ["owner_type", "friend_name"]);
}

function hydrateLegacyCards(cards: LegacyCreditCard[]): CreditCard[] {
  return cards.map((card) => ({
    ...card,
    owner_type: "self",
    friend_name: null,
  }));
}

function getCardDisplayName(card: CreditCard, language: "pt" | "en") {
  if (card.owner_type !== "friend") return card.name;

  const friendName = card.friend_name?.trim();
  if (friendName) return `${card.name} - ${language === "pt" ? "Amigo" : "Friend"}: ${friendName}`;

  return `${card.name} - ${language === "pt" ? "Amigo" : "Friend"}`;
}

function getFriendCardLabel(card: CreditCard, language: "pt" | "en") {
  if (card.owner_type !== "friend") return null;
  return card.friend_name?.trim() || (language === "pt" ? "Amigo" : "Friend");
}

export function TransactionsScreen() {
  const { language, t } = useLanguage();
  const { currency } = useCurrency();
  const { user } = useAuth();
  const emptyMoneyValue = formatCentsInput("", currency);
  const [loading, setLoading] = useState(true);
  const [baseTransactions, setBaseTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [cards, setCards] = useState<CreditCard[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState(new Date());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [installmentSavingId, setInstallmentSavingId] = useState<string | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [editDescription, setEditDescription] = useState("");
  const [editAmount, setEditAmount] = useState(emptyMoneyValue);
  const [editCategory, setEditCategory] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editCardId, setEditCardId] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [monthOpen, setMonthOpen] = useState(false);
  const [filter, setFilter] = useState<TransactionFilter>("all");
  const [sortOrder, setSortOrder] = useState<TransactionSort>("date_desc");
  const [undoSavingId, setUndoSavingId] = useState<string | null>(null);

  const monthLabel = useMemo(
    () => getMonthLabel(selectedMonth, language),
    [language, selectedMonth],
  );

  const getLoadErrorMessage = useCallback(
    (error: unknown) =>
      isTransientNetworkError(error)
        ? language === "pt"
          ? "Sem conexão com o Supabase no momento. Tente novamente em instantes."
          : "Cannot reach Supabase right now. Please try again in a moment."
        : language === "pt"
          ? "Falha ao carregar transações."
          : "Failed to load transactions.",
    [language],
  );

  const loadTransactions = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setErrorMsg(null);
    const queryEnd = getTransactionsQueryEnd(selectedMonth);
    const txColumns =
      "id,type,amount,description,category,date,account_id,card_id,is_fixed,is_installment,installment_total,installments_paid,responsibility_installment_indexes,is_paid";
    const txColumnsFallback =
      "id,type,amount,description,category,date,account_id,card_id,is_installment,installment_total,installments_paid,is_paid";

    const loadCards = async () => {
      const cardsResult = await supabase
        .from("credit_cards")
        .select("id,name,owner_type,friend_name")
        .eq("user_id", user.id)
        .order("owner_type", { ascending: true })
        .order("name", { ascending: true });

      if (!cardsResult.error) {
        return {
          data: (cardsResult.data ?? []) as CreditCard[],
          error: null as unknown,
        };
      }

      if (!isCardOwnershipColumnMissing(cardsResult.error)) {
        return { data: [] as CreditCard[], error: cardsResult.error };
      }

      const legacyCardsResult = await supabase
        .from("credit_cards")
        .select("id,name")
        .eq("user_id", user.id)
        .order("name", { ascending: true });

      if (legacyCardsResult.error) {
        return { data: [] as CreditCard[], error: legacyCardsResult.error };
      }

      return {
        data: hydrateLegacyCards((legacyCardsResult.data ?? []) as LegacyCreditCard[]),
        error: null as unknown,
      };
    };

    const [txResultWithFixed, accountsResult, cardsResult] = await Promise.all([
      supabase
        .from("transactions")
        .select(txColumns)
        .eq("user_id", user.id)
        .lte("date", queryEnd)
        .order("date", { ascending: false }),
      supabase.from("accounts").select("id,balance").eq("user_id", user.id),
      loadCards(),
    ]);

    let txData = txResultWithFixed.data;
    let txError = txResultWithFixed.error;
    const rawError = `${txError?.code ?? ""} ${txError?.message ?? ""}`.toLowerCase();
    const missingOptionalColumn =
      !!txError &&
      txError.code === "42703" &&
      (rawError.includes("is_fixed") || rawError.includes("responsibility_installment_indexes"));

    if (missingOptionalColumn) {
      const fallback = await supabase
        .from("transactions")
        .select(txColumnsFallback)
        .eq("user_id", user.id)
        .lte("date", queryEnd)
        .order("date", { ascending: false });

      txError = fallback.error;
      txData = (fallback.data ?? []).map((item) => ({
        ...item,
        is_fixed: "is_fixed" in item ? item.is_fixed ?? null : null,
        responsibility_installment_indexes:
          "responsibility_installment_indexes" in item
            ? item.responsibility_installment_indexes ?? null
            : null,
      }));
    }

    if (txError) {
      if (isTransientNetworkError(txError)) {
        console.warn("[transactions] load error:", getErrorMessage(txError));
      }
      setErrorMsg(
        isOversizedHeaderError(txError)
          ? "Sua sessão do Supabase ficou grande demais para carregar as transações. Saia e entre novamente."
          : getLoadErrorMessage(txError),
      );
      setLoading(false);
      return;
    }

    if (accountsResult.error) {
      if (isTransientNetworkError(accountsResult.error)) {
        console.warn("[transactions] accounts load error:", getErrorMessage(accountsResult.error));
      }
      setErrorMsg(
        isOversizedHeaderError(accountsResult.error)
          ? "Sua sessão do Supabase ficou grande demais para carregar as transações. Saia e entre novamente."
          : getLoadErrorMessage(accountsResult.error),
      );
      setLoading(false);
      return;
    }

    if (cardsResult.error) {
      if (isTransientNetworkError(cardsResult.error)) {
        console.warn("[transactions] cards load error:", getErrorMessage(cardsResult.error));
      }
      setErrorMsg(
        isOversizedHeaderError(cardsResult.error)
          ? "Sua sessão do Supabase ficou grande demais para carregar as transações. Saia e entre novamente."
          : getLoadErrorMessage(cardsResult.error),
      );
      setLoading(false);
      return;
    }

    setBaseTransactions((txData ?? []) as Transaction[]);
    setAccounts((accountsResult.data ?? []) as Account[]);
    setCards((cardsResult.data ?? []) as CreditCard[]);
    setLoading(false);
  }, [getLoadErrorMessage, selectedMonth, user]);

  useEffect(() => {
    const timerId = window.setTimeout(() => {
      void loadTransactions();
    }, 0);

    return () => window.clearTimeout(timerId);
  }, [loadTransactions]);

  useEffect(() => {
    function handleRefresh() {
      loadTransactions();
    }

    window.addEventListener("data-refresh", handleRefresh);
    return () => window.removeEventListener("data-refresh", handleRefresh);
  }, [loadTransactions]);

  const baseTxById = useMemo(
    () => new Map(baseTransactions.map((tx) => [tx.id, tx])),
    [baseTransactions],
  );
  const cardById = useMemo(
    () => new Map(cards.map((card) => [card.id, card])),
    [cards],
  );

  function buildMonthTransactions(
    transactions: Transaction[],
    month: Date,
  ): DisplayTransaction[] {
    const monthStart = new Date(month.getFullYear(), month.getMonth(), 1);
    const monthEnd = new Date(month.getFullYear(), month.getMonth() + 1, 0, 23, 59, 59, 999);
    const budgetMonthEnd = toDateString(new Date(month.getFullYear(), month.getMonth() + 1, 0));

    return transactions.flatMap((tx) => {
      const txDate = parseLocalDate(tx.date);
      if (!txDate || Number.isNaN(txDate.getTime())) return [];

      const amount = Number(tx.amount) || 0;
      const totalInstallments = Math.max(0, Number(tx.installment_total) || 0);
      const isInstallment = totalInstallments > 0;
      const isFixedExpense =
        !!tx.is_fixed && (tx.type === "expense" || tx.type === "card_expense");
      const monthOffset = (monthStart.getFullYear() - txDate.getFullYear()) * 12 +
        (monthStart.getMonth() - txDate.getMonth());

      if (isInstallment) {
        const installment = getMonthInstallment(tx, month);
        if (!installment) return [];
        return [{
          ...tx,
            baseId: tx.id,
          displayId: `${tx.id}-i${installment.index}`,
          displayDate: installment.date,
          effectiveDate: installment.date,
          displayAmount: installment.amount,
          installmentIndex: installment.index,
        }];
      }

      if (isFixedExpense) {
        if (monthOffset < 0) return [];
        const recurringDate = addMonthsClamped(txDate, monthOffset);
        if (recurringDate < monthStart || recurringDate > monthEnd) return [];
        return [
          {
            ...tx,
            baseId: tx.id,
            displayId: `${tx.id}-f${monthOffset}`,
            displayDate: toDateString(recurringDate),
            effectiveDate: toDateString(recurringDate),
            displayAmount: amount,
          },
        ];
      }

      if (isSalaryCarryoverCandidate(tx, txDate)) {
        const assignedMonth = new Date(txDate.getFullYear(), txDate.getMonth() - 1, 1);
        if (!isSameMonth(assignedMonth, month)) return [];
        return [
          {
            ...tx,
            baseId: tx.id,
            displayId: `${tx.id}-carry-${assignedMonth.getFullYear()}-${assignedMonth.getMonth() + 1}`,
            displayDate: toDateString(txDate),
            effectiveDate: budgetMonthEnd,
            displayAmount: amount,
            isBudgetCarryover: true,
          },
        ];
      }

      if (txDate < monthStart || txDate > monthEnd) return [];
      return [
        {
          ...tx,
          baseId: tx.id,
          displayId: tx.id,
          displayDate: tx.date,
          effectiveDate: toDateString(txDate),
          displayAmount: amount,
        },
      ];
    }).sort((a, b) => {
      const aEffective = parseLocalDate(a.effectiveDate)?.getTime() ?? 0;
      const bEffective = parseLocalDate(b.effectiveDate)?.getTime() ?? 0;
      if (aEffective !== bEffective) return bEffective - aEffective;
      const aDisplay = parseLocalDate(a.displayDate)?.getTime() ?? 0;
      const bDisplay = parseLocalDate(b.displayDate)?.getTime() ?? 0;
      return bDisplay - aDisplay;
    });
  }

  const monthTransactions = useMemo(
    () => buildMonthTransactions(baseTransactions, selectedMonth),
    [baseTransactions, selectedMonth],
  );

  const filteredTransactions = useMemo(() => {
    if (filter === "all") return monthTransactions;
    return monthTransactions.filter((tx) =>
      filter === "income" ? tx.type === "income" : tx.type !== "income",
    );
  }, [filter, monthTransactions]);

  const visibleTransactions = useMemo(() => {
    const next = [...filteredTransactions];

    next.sort((left, right) => {
      if (sortOrder === "date_desc" || sortOrder === "date_asc") {
        const leftTime = parseLocalDate(left.effectiveDate)?.getTime() ?? 0;
        const rightTime = parseLocalDate(right.effectiveDate)?.getTime() ?? 0;
        if (leftTime !== rightTime) {
          return sortOrder === "date_desc"
            ? rightTime - leftTime
            : leftTime - rightTime;
        }
      }

      if (sortOrder === "amount_desc" || sortOrder === "amount_asc") {
        if (left.displayAmount !== right.displayAmount) {
          return sortOrder === "amount_desc"
            ? right.displayAmount - left.displayAmount
            : left.displayAmount - right.displayAmount;
        }
      }

      if (sortOrder === "alpha_asc" || sortOrder === "alpha_desc") {
        const leftTitle = normalizeSearchText(getTransactionTitle(left, t));
        const rightTitle = normalizeSearchText(getTransactionTitle(right, t));
        const comparison = leftTitle.localeCompare(rightTitle);
        if (comparison !== 0) {
          return sortOrder === "alpha_asc" ? comparison : -comparison;
        }
      }

      const leftFallback = parseLocalDate(left.effectiveDate)?.getTime() ?? 0;
      const rightFallback = parseLocalDate(right.effectiveDate)?.getTime() ?? 0;
      return rightFallback - leftFallback;
    });

    return next;
  }, [filteredTransactions, sortOrder, t]);

  async function handleRemove(tx: Transaction) {
    if (!user) return;
    const id = tx.id;
    setErrorMsg(null);
    setDeletingId(id);

    let rollbackApplied = false;
    let rollbackDelta = 0;
    let rollbackAccountId: string | null = null;

    const amount = Number(tx.amount) || 0;
    const fallbackSingleAccountId =
      !tx.account_id && (tx.type === "income" || tx.type === "expense") && accounts.length === 1
        ? accounts[0]?.id ?? null
        : null;
    const targetAccountId = tx.account_id ?? fallbackSingleAccountId;

    if (targetAccountId && amount > 0) {
      if (tx.type === "income") {
        rollbackDelta = -amount;
      } else if (tx.type === "expense") {
        rollbackDelta = amount;
      } else if (tx.type === "card_expense") {
        const isInstallment = !!tx.is_installment && (tx.installment_total ?? 0) > 0;
        if (isInstallment) {
          rollbackDelta = getSettledResponsibleInstallmentAmount(amount, tx);
        } else if (tx.is_paid) {
          rollbackDelta = amount;
        }
      }
    }

    if (targetAccountId && rollbackDelta !== 0) {
      const current = accounts.find((account) => account.id === targetAccountId);
      if (current) {
        const nextBalance = (Number(current.balance) || 0) + rollbackDelta;
        const { error: balanceError } = await supabase
          .from("accounts")
          .update({ balance: nextBalance })
          .eq("id", targetAccountId)
          .eq("user_id", user.id);
        if (balanceError) {
          setDeletingId(null);
          setErrorMsg(t("transactions.loadError"));
          return;
        }
        rollbackApplied = true;
        rollbackAccountId = targetAccountId;
      }
    }

    const { error } = await supabase
      .from("transactions")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);
    setDeletingId(null);
    if (error) {
      if (rollbackApplied && rollbackAccountId && rollbackDelta !== 0) {
        const current = accounts.find((account) => account.id === rollbackAccountId);
        if (current) {
          const revertBalance = (Number(current.balance) || 0) - rollbackDelta;
          await supabase
            .from("accounts")
            .update({ balance: revertBalance })
            .eq("id", rollbackAccountId)
            .eq("user_id", user.id);
        }
      }
      setErrorMsg(t("transactions.loadError"));
      return;
    }
    loadTransactions();
    window.dispatchEvent(new Event("data-refresh"));
  }

  async function handleMarkInstallmentPaid(tx: Transaction) {
    if (!user) return;
    const totalInstallments = Math.max(0, Number(tx.installment_total) || 0);
    if (totalInstallments <= 0) return;
    const responsibleInstallments = getResponsibleInstallmentCount(tx);
    const paid = getPaidResponsibleInstallmentCount(tx);
    if (paid >= responsibleInstallments) return;
    const offset = getInstallmentMonthOffset(tx.date, selectedMonth);
    const nextInstallmentIndex = getPendingResponsibleInstallmentIndexes(tx)[0] ?? null;
    if (offset === null || nextInstallmentIndex == null || offset !== nextInstallmentIndex - 1) return;
    if (installmentSavingId) return;
    if (
      !window.confirm(
        "Registrar parcela? Você pode desfazer em seguida.",
      )
    ) {
      return;
    }

    setInstallmentSavingId(tx.id);
    const nextPaid = paid + 1;
    const nextIsPaid = nextPaid >= responsibleInstallments;
    const { error } = await supabase
      .from("transactions")
      .update({
        installments_paid: nextPaid,
        is_paid: nextIsPaid,
      })
      .eq("id", tx.id)
      .eq("user_id", user.id);
    setInstallmentSavingId(null);

    if (error) {
      console.error("Erro ao registar pagamento de parcela:", error);
      setErrorMsg(t("transactions.loadError"));
      return;
    }

    const amount = Number(tx.amount) || 0;
    const perInstallment = amount / Math.max(totalInstallments, 1);
    if (tx.account_id && Number.isFinite(perInstallment)) {
      const current = accounts.find((account) => account.id === tx.account_id);
      if (current) {
        const nextBalance = (Number(current.balance) || 0) - perInstallment;
        const { error: balanceError } = await supabase
          .from("accounts")
          .update({ balance: nextBalance })
          .eq("id", tx.account_id)
          .eq("user_id", user.id);
        if (balanceError) {
          console.error("Erro ao atualizar saldo da conta:", balanceError);
          setErrorMsg(t("transactions.loadError"));
        }
      }
    }

    loadTransactions();
    window.dispatchEvent(new Event("data-refresh"));
  }

  async function handleUndoInstallmentPaid(tx: Transaction) {
    if (!user) return;
    const totalInstallments = Math.max(0, Number(tx.installment_total) || 0);
    if (totalInstallments <= 0) return;
    const responsibleInstallments = getResponsibleInstallmentCount(tx);
    const paid = getPaidResponsibleInstallmentCount(tx);
    if (paid <= 0) return;
    if (undoSavingId) return;
    if (!window.confirm("Desfazer a ultima parcela registrada?")) return;
    setUndoSavingId(tx.id);
    const nextPaid = Math.max(paid - 1, 0);
    const nextIsPaid = nextPaid >= responsibleInstallments;
    const { error } = await supabase
      .from("transactions")
      .update({
        installments_paid: nextPaid,
        is_paid: nextIsPaid,
      })
      .eq("id", tx.id)
      .eq("user_id", user.id);
    setUndoSavingId(null);

    if (error) {
      console.error("Erro ao desfazer pagamento de parcela:", error);
      setErrorMsg(t("transactions.loadError"));
      return;
    }

    const amount = Number(tx.amount) || 0;
    const perInstallment = amount / Math.max(totalInstallments, 1);
    if (tx.account_id && Number.isFinite(perInstallment)) {
      const current = accounts.find((account) => account.id === tx.account_id);
      if (current) {
        const nextBalance = (Number(current.balance) || 0) + perInstallment;
        const { error: balanceError } = await supabase
          .from("accounts")
          .update({ balance: nextBalance })
          .eq("id", tx.account_id)
          .eq("user_id", user.id);
        if (balanceError) {
          console.error("Erro ao atualizar saldo da conta:", balanceError);
          setErrorMsg(t("transactions.loadError"));
        }
      }
    }

    loadTransactions();
    window.dispatchEvent(new Event("data-refresh"));
  }

  function openEdit(tx: Transaction) {
    setEditingTx(tx);
    setEditDescription(tx.description ?? "");
    setEditAmount(formatCentsFromNumber(Number(tx.amount) || 0, currency));
    setEditCategory(tx.category ?? "");
    setEditDate(toDateInputValue(tx.date));
    setEditCardId(tx.card_id ?? null);
    setEditError(null);
  }

  function closeEdit() {
    if (editSaving) return;
    setEditingTx(null);
  }

  async function handleEditSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!editingTx || !user) return;

    setEditError(null);
    const parsedAmount = parseCentsInput(editAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setEditError("Valor invalido.");
      return;
    }
    if (!editDate) {
      setEditError("Escolha uma data.");
      return;
    }
    if (editingTx.type === "card_expense" && !editCardId) {
      setEditError("Selecione um cartão.");
      return;
    }

    setEditSaving(true);
    const previousAmount = Number(editingTx.amount) || 0;
    const amountDelta = parsedAmount - previousAmount;

    const { error } = await supabase
      .from("transactions")
      .update({
        description: editDescription.trim() || null,
        amount: parsedAmount,
        category: editCategory.trim() || null,
        date: editDate,
        card_id: editingTx.type === "card_expense" ? editCardId : null,
      })
      .eq("id", editingTx.id)
      .eq("user_id", user.id);
    setEditSaving(false);

    if (error) {
      console.error("Error updating transaction:", error);
      setEditError("Erro ao editar transação.");
      return;
    }

    if (editingTx.account_id && amountDelta !== 0) {
      const linkedAccount = accounts.find((account) => account.id === editingTx.account_id);
      if (linkedAccount) {
        const currentBalance = Number(linkedAccount.balance) || 0;
        const signedDelta = editingTx.type === "income" ? amountDelta : -amountDelta;
        const nextBalance = currentBalance + signedDelta;
        const { error: accountError } = await supabase
          .from("accounts")
          .update({ balance: nextBalance })
          .eq("id", editingTx.account_id)
          .eq("user_id", user.id);
        if (accountError) {
          setEditError("Erro ao atualizar saldo da conta.");
          return;
        }
      }
    }

    setEditingTx(null);
    loadTransactions();
    window.dispatchEvent(new Event("data-refresh"));
  }

  const totalBalance = useMemo(
    () =>
      accounts.reduce(
        (sum, account) => sum + (Number(account.balance) || 0),
        0,
      ),
    [accounts],
  );

  const monthNet = useMemo(() => {
    return monthTransactions.reduce((sum, tx) => {
      const amount = tx.displayAmount;
      if (tx.type === "income") return sum + amount;
      return sum - amount;
    }, 0);
  }, [monthTransactions]);

  const ownCardMonthExpenses = useMemo(() => {
    return monthTransactions.reduce((sum, tx) => {
      if (!tx.card_id || tx.type !== "card_expense") return sum;
      const card = cardById.get(tx.card_id);
      if (!card || card.owner_type === "friend") return sum;
      return sum + tx.displayAmount;
    }, 0);
  }, [monthTransactions, cardById]);

  const friendCardMonthExpensesByFriend = useMemo(() => {
    const totals = new Map<string, number>();

    monthTransactions.forEach((tx) => {
      if (!tx.card_id || tx.type !== "card_expense") return;
      const card = cardById.get(tx.card_id);
      if (!card || card.owner_type !== "friend") return;
      const friendLabel = card.friend_name?.trim() || card.name;
      const current = totals.get(friendLabel) ?? 0;
      totals.set(friendLabel, current + tx.displayAmount);
    });

    return Array.from(totals.entries())
      .map(([friendName, amount]) => ({ friendName, amount }))
      .filter((item) => item.amount > 0)
      .sort((left, right) => right.amount - left.amount);
  }, [monthTransactions, cardById]);

  const totalFriendCardMonthExpenses = useMemo(
    () => friendCardMonthExpensesByFriend.reduce((sum, item) => sum + item.amount, 0),
    [friendCardMonthExpensesByFriend],
  );

  const monthOptions = useMemo(
    () => getPlanningMonths(selectedMonth, baseTransactions).map((value) => ({ value, label: getMonthLabel(value, language) })),
    [language, selectedMonth, baseTransactions],
  );

  function getInstallmentMonthOffset(startDate: string, targetMonth: Date) {
    const start = parseLocalDate(startDate);
    if (!start || Number.isNaN(start.getTime())) return null;
    return (targetMonth.getFullYear() - start.getFullYear()) * 12 +
      (targetMonth.getMonth() - start.getMonth());
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header: filter + month nav */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setFilterOpen(true)}
          className="ui-btn ui-btn-secondary ui-btn-sm gap-1.5"
        >
          <AppIcon name="list" size={14} />
          {getFilterLabel(filter, language)}
          <span className="text-[var(--text-3)]">·</span>
          {getSortLabel(sortOrder, language)}
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={language === "pt" ? "Mês anterior" : "Previous month"}
            onClick={() => setSelectedMonth((month) => shiftCalendarMonth(month, -1))}
            className="ui-btn ui-btn-secondary ui-btn-sm ui-btn-icon h-8 w-8 p-0"
          >
            <AppIcon name="arrow-left" size={14} />
          </button>
          <button
            type="button"
            onClick={() => setMonthOpen((v) => !v)}
            className="ui-btn ui-btn-secondary ui-btn-sm px-4"
          >
            {monthLabel}
          </button>
          <button
            type="button"
            aria-label={language === "pt" ? "Próximo mês" : "Next month"}
            onClick={() => setSelectedMonth((month) => shiftCalendarMonth(month, 1))}
            className="ui-btn ui-btn-secondary ui-btn-sm ui-btn-icon h-8 w-8 p-0"
          >
            <AppIcon name="arrow-right" size={14} />
          </button>
        </div>
      </div>

      {/* Summary stats */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="ui-card flex items-center gap-3 p-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-dim)]">
            <AppIcon name="wallet" size={16} color="var(--text-2)" />
          </div>
          <div>
            <p className="ui-eyebrow">{language === "pt" ? "Saldo atual" : "Current balance"}</p>
            <p className="ui-amount text-sm text-[var(--text-1)]">
              {loading ? "—" : formatCurrency(totalBalance, language, currency)}
            </p>
          </div>
        </div>
        <div className="ui-card flex items-center gap-3 p-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-dim)]">
            <AppIcon name="calendar" size={16} color="var(--text-2)" />
          </div>
          <div>
            <p className="ui-eyebrow">{language === "pt" ? "Balanço mensal" : "Month balance"}</p>
            <p className={`ui-amount text-sm ${monthNet >= 0 ? "text-[var(--text-1)]" : "text-[var(--text-2)]"}`}>
              {loading ? "—" : formatCurrency(monthNet, language, currency)}
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="ui-card flex items-center gap-3 p-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-dim)]">
            <AppIcon name="credit-card" size={16} color="var(--text-2)" />
          </div>
          <div>
            <p className="ui-eyebrow">
              {language === "pt" ? "Cartões próprios no mês" : "Own card expenses this month"}
            </p>
            <p className="ui-amount text-sm text-[var(--text-1)]">
              {loading ? "—" : formatCurrency(ownCardMonthExpenses, language, currency)}
            </p>
          </div>
        </div>

        <div className="ui-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="ui-eyebrow">
                {language === "pt" ? "Cartões de amigos no mês" : "Friend card expenses this month"}
              </p>
              <p className="mt-1 text-sm font-semibold text-[var(--text-1)]">
                {loading ? "—" : formatCurrency(totalFriendCardMonthExpenses, language, currency)}
              </p>
            </div>
            <span className="ui-badge ui-badge-accent">
              {friendCardMonthExpensesByFriend.length}{" "}
              {language === "pt" ? "amigos" : "friends"}
            </span>
          </div>
          {friendCardMonthExpensesByFriend.length ? (
            <div className="mt-3 flex flex-col gap-2">
              {friendCardMonthExpensesByFriend.map((item) => (
                <div
                  key={item.friendName}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-3)] px-3 py-2"
                >
                  <span className="truncate text-sm text-[var(--text-2)]">{item.friendName}</span>
                  <span className="text-sm font-semibold text-[var(--text-1)]">
                    {formatCurrency(item.amount, language, currency)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-sm text-[var(--text-3)]">
              {language === "pt"
                ? "Nenhuma despesa em cartões de amigos neste mês."
                : "No friend card expenses in this month."}
            </p>
          )}
        </div>
      </div>

      {errorMsg ? <p className="text-sm text-[var(--red)]">{errorMsg}</p> : null}

      {/* Transactions list */}
      <div className="flex flex-col gap-2">
        {visibleTransactions.length === 0 ? (
          <p className="py-8 text-center text-sm text-[var(--text-3)]">
            {loading ? t("common.loading") : t("transactions.empty")}
          </p>
        ) : (
          visibleTransactions.map((item) => {
            const amount = item.displayAmount;
            const isIncome = item.type === "income";
            const isCard = item.type === "card_expense";
            const isFixedExpense = !isIncome && !!item.is_fixed;
            const totalInstallments = Math.max(0, Number(item.installment_total) || 0);
            const isInstallment = totalInstallments > 0;
            const responsibleInstallments = getResponsibleInstallmentCount(item);
            const paidInstallments = getPaidResponsibleInstallmentCount(item);
            const installmentOffset = isInstallment ? getInstallmentMonthOffset(item.date, selectedMonth) : null;
            const nextInstallmentIndex = isInstallment
              ? getPendingResponsibleInstallmentIndexes(item)[0] ?? null
              : null;
            const canPayInstallment =
              isInstallment &&
              installmentOffset !== null &&
              nextInstallmentIndex !== null &&
              installmentOffset === nextInstallmentIndex - 1 &&
              paidInstallments < responsibleInstallments;
            const viewedInstallment = isInstallment ? getMonthInstallment(item, selectedMonth) : null;
            const canUndoInstallment = isInstallment && paidInstallments > 0;
            const title = getTransactionTitle(item, t);
            const baseTx = baseTxById.get(item.baseId) ?? null;
            const card = isCard && item.card_id ? cardById.get(item.card_id) : null;
            const cardName = card?.name ?? null;
            const isFriendCard = card?.owner_type === "friend";
            return (
              <div
                key={item.displayId}
                className="group ui-card flex min-w-0 flex-col gap-3 p-4 transition-colors hover:border-[var(--border-bright)] hover:bg-[var(--surface-2)] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div className={`mt-1 h-2 w-2 shrink-0 rounded-full ${isIncome ? "bg-[var(--text-1)]" : "bg-[var(--text-3)]"}`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[var(--text-1)]">{title}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="text-sm text-[var(--text-3)]">{formatDate(item.displayDate, language)}</span>
                      {item.category ? <span className="ui-badge ui-badge-neutral">{item.category}</span> : null}
                      {cardName ? <span className="ui-badge ui-badge-accent">{cardName}</span> : null}
                      {isFriendCard ? (
                        <span className="ui-badge ui-badge-warning">
                          {language === "pt"
                            ? `Amigo${card?.friend_name ? ` · ${card.friend_name}` : ""}`
                            : `Friend${card?.friend_name ? ` · ${card.friend_name}` : ""}`}
                        </span>
                      ) : null}
                      {isInstallment ? (
                        <span className="ui-badge ui-badge-neutral">
                          {language === "pt" ? "Parcela" : "Installment"} {item.installmentIndex}/{totalInstallments}
                        </span>
                      ) : null}
                      {viewedInstallment ? (
                        <span className={`ui-badge ${viewedInstallment.isPaid ? "ui-badge-income" : "ui-badge-neutral"}`}>
                          {viewedInstallment.isPaid ? (language === "pt" ? "Paga" : "Paid") : (language === "pt" ? "Em aberto" : "Unpaid")}
                        </span>
                      ) : null}
                      {isFixedExpense ? <span className="ui-badge ui-badge-neutral">{t("newEntry.fixedExpense")}</span> : null}
                      {item.isBudgetCarryover ? <span className="ui-badge ui-badge-accent">{t("transactions.nextMonthSalary")}</span> : null}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <p className={`ui-amount text-sm ${isIncome ? "text-[var(--text-1)]" : "text-[var(--text-2)]"}`}>
                    {isIncome ? "+" : "-"}{formatCurrency(amount, language, currency)}
                  </p>
                  <div className="flex flex-wrap items-center gap-1">
                    {canPayInstallment ? (
                      <button type="button" onClick={() => baseTx && handleMarkInstallmentPaid(baseTx)} disabled={installmentSavingId === item.baseId} className="ui-btn ui-btn-secondary ui-btn-sm">
                        {installmentSavingId === item.baseId ? "..." : language === "pt" ? "Pagar parcela" : "Pay installment"}
                      </button>
                    ) : null}
                    {isInstallment ? (
                      <button type="button" onClick={() => baseTx && handleUndoInstallmentPaid(baseTx)} disabled={!canUndoInstallment || undoSavingId === item.baseId} className="ui-btn ui-btn-secondary ui-btn-sm">
                        {undoSavingId === item.baseId ? "..." : language === "pt" ? "Desfazer último pagamento" : "Undo last payment"}
                      </button>
                    ) : null}
                    <button type="button" onClick={() => baseTx && openEdit(baseTx)} className="ui-btn ui-btn-ghost ui-btn-sm text-[var(--text-2)]">
                      {t("common.edit")}
                    </button>
                    <button type="button" onClick={() => baseTx && handleRemove(baseTx)} disabled={deletingId === item.baseId} className="ui-btn ui-btn-ghost ui-btn-sm text-[var(--red)]">
                      {deletingId === item.baseId ? "..." : "×"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Edit modal */}
      {editingTx ? (
        <div className="ui-modal-backdrop fixed inset-0 z-40 flex items-end justify-center sm:items-center" onClick={closeEdit}>
          <div className="ui-card-2 ui-slide-up max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl p-5 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text-1)]">Editar transação</h2>
              <button type="button" onClick={closeEdit} className="ui-btn ui-btn-ghost ui-btn-sm">Fechar</button>
            </div>
            <form className="flex flex-col gap-3" onSubmit={handleEditSubmit}>
              <div className="flex flex-col gap-1.5">
                <label className="ui-label">Descrição</label>
                <input type="text" value={editDescription} onChange={(e) => setEditDescription(e.target.value)} className="ui-input" />
              </div>
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label className="ui-label">Valor ({currency})</label>
                  <input type="text" inputMode="numeric" value={editAmount} onChange={(e) => setEditAmount(formatCentsInput(e.target.value, currency))} className="ui-input" />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="ui-label">Data</label>
                  <input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} className="ui-input" />
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="ui-label">Categoria</label>
                <input type="text" value={editCategory} onChange={(e) => setEditCategory(e.target.value)} placeholder="Ex: Mercado" className="ui-input" />
              </div>
              {editingTx.type === "card_expense" ? (
                <div className="flex flex-col gap-1.5">
                  <label className="ui-label">Cartão</label>
                  <div className="flex flex-wrap gap-2">
                    {cards.length === 0 ? (
                      <span className="text-sm text-[var(--text-3)]">Nenhum cartão cadastrado.</span>
                    ) : cards.map((card) => (
                      <button key={card.id} type="button" onClick={() => setEditCardId(card.id)}
                        title={getCardDisplayName(card, language)}
                        className={`ui-btn ui-btn-sm flex-wrap gap-1.5 ${editCardId === card.id ? "ui-btn-primary" : "ui-btn-secondary"}`}>
                        <span>{card.name}</span>
                        {getFriendCardLabel(card, language) ? (
                          <span className="ui-badge ui-badge-warning">
                            {language === "pt" ? "Amigo" : "Friend"}: {getFriendCardLabel(card, language)}
                          </span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {editError ? <p className="text-sm text-[var(--red)]">{editError}</p> : null}
              <button type="submit" disabled={editSaving} className="ui-btn ui-btn-primary ui-btn-lg w-full">
                {editSaving ? "A guardar..." : "Guardar alterações"}
              </button>
            </form>
          </div>
        </div>
      ) : null}

      {/* Month picker dropdown */}
      {monthOpen ? (
        <div className="ui-modal-backdrop fixed inset-0 z-40" onClick={() => setMonthOpen(false)}>
          <div className="absolute left-1/2 top-12 max-h-[calc(100dvh-6rem)] w-64 -translate-x-1/2 ui-card-2 ui-slide-up overflow-y-auto p-2" onClick={(e) => e.stopPropagation()}>
            {monthOptions.map((option) => (
              <button key={option.label} type="button"
                className="w-full rounded-lg px-3 py-2 text-left text-sm text-[var(--text-1)] hover:bg-[var(--surface-3)]"
                onClick={() => { setSelectedMonth(option.value); setMonthOpen(false); }}>
                {option.label}
              </button>
            ))}
            <button type="button" className="w-full rounded-lg px-3 py-2 text-left text-sm text-[var(--text-3)] hover:bg-[var(--surface-3)]" onClick={() => setMonthOpen(false)}>
              {t("common.cancel")}
            </button>
          </div>
        </div>
      ) : null}

      {/* Filter sheet */}
      {filterOpen ? (
        <div className="ui-modal-backdrop fixed inset-0 z-40" onClick={() => setFilterOpen(false)}>
          <div className="absolute bottom-0 left-0 right-0 mx-auto max-h-[90dvh] max-w-xl overflow-y-auto ui-card-2 ui-slide-up rounded-t-3xl p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--border-bright)]" />
            <div className="flex flex-col gap-2">
              <div className="flex flex-col gap-2">
                <p className="ui-eyebrow">{language === "pt" ? "Tipo" : "Type"}</p>
                {(["expense", "income", "all"] as const).map((f) => (
                  <button key={f} type="button"
                    className={`ui-btn ui-btn-lg w-full ${filter === f ? "ui-btn-primary" : "ui-btn-secondary"}`}
                    onClick={() => setFilter(f)}>
                    {getFilterLabel(f, language)}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex flex-col gap-2">
                <p className="ui-eyebrow">{language === "pt" ? "Ordenar por" : "Sort by"}</p>
                {([
                  "date_desc",
                  "date_asc",
                  "amount_desc",
                  "amount_asc",
                  "alpha_asc",
                  "alpha_desc",
                ] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={`ui-btn ui-btn-lg w-full ${sortOrder === option ? "ui-btn-primary" : "ui-btn-secondary"}`}
                    onClick={() => setSortOrder(option)}
                  >
                    {getSortLabel(option, language)}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="ui-btn ui-btn-primary ui-btn-lg mt-2 w-full"
                onClick={() => setFilterOpen(false)}
              >
                {language === "pt" ? "Aplicar" : "Apply"}
              </button>
              <button type="button" className="ui-btn ui-btn-ghost ui-btn-lg w-full" onClick={() => setFilterOpen(false)}>
                {t("common.cancel")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}







