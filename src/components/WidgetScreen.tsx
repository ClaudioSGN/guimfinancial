"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppIcon } from "@/components/AppIcon";
import { useAuth } from "@/lib/auth";
import { useCurrency } from "@/lib/currency";
import { useLanguage } from "@/lib/language";
import { supabase } from "@/lib/supabaseClient";
import { formatCurrencyValue } from "../../shared/currency";

type WidgetTransaction = { type: string | null; amount: number | string | null; is_paid?: boolean | null };

function getMonthBounds() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const toDate = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };
  return { start: toDate(start), end: toDate(end) };
}

export function WidgetScreen() {
  const { user } = useAuth();
  const { language } = useLanguage();
  const { currency } = useCurrency();
  const [balance, setBalance] = useState(0);
  const [income, setIncome] = useState(0);
  const [expenses, setExpenses] = useState(0);
  const [pending, setPending] = useState(0);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [error, setError] = useState(false);

  const formatMoney = useMemo(
    () => (value: number) => formatCurrencyValue(value, language, currency),
    [currency, language],
  );

  const loadSummary = useCallback(async () => {
    if (!user) {
      setBalance(0);
      setIncome(0);
      setExpenses(0);
      setPending(0);
      setUpdatedAt(null);
      setLoading(true);
      return;
    }
    setError(false);
    const { start, end } = getMonthBounds();
    const [accountsResult, transactionsResult] = await Promise.all([
      supabase.from("accounts").select("balance").eq("user_id", user.id),
      supabase
        .from("transactions")
        .select("type,amount,is_paid")
        .eq("user_id", user.id)
        .gte("date", start)
        .lt("date", end),
    ]);
    if (accountsResult.error || transactionsResult.error) {
      setError(true);
      setLoading(false);
      return;
    }

    setBalance((accountsResult.data ?? []).reduce((sum, item) => sum + (Number(item.balance) || 0), 0));
    let nextIncome = 0;
    let nextExpenses = 0;
    let nextPending = 0;
    for (const item of (transactionsResult.data ?? []) as WidgetTransaction[]) {
      const amount = Number(item.amount) || 0;
      if (item.type === "income") nextIncome += amount;
      else {
        nextExpenses += amount;
        if (item.is_paid === false) nextPending += amount;
      }
    }
    setIncome(nextIncome);
    setExpenses(nextExpenses);
    setPending(nextPending);
    setUpdatedAt(new Date());
    setLoading(false);
  }, [user]);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void loadSummary(), 0);
    const timer = window.setInterval(() => void loadSummary(), 60_000);
    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(timer);
    };
  }, [loadSummary]);

  return (
    <main className="widget-shell min-h-screen p-4 sm:p-5">
      <div className="widget-card mx-auto w-full max-w-sm p-5">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            <p className="widget-kicker">GuimFin</p>
            <h1 className="mt-1 text-xl font-semibold tracking-[-0.04em]">
              {language === "pt" ? "Seu resumo" : "Your summary"}
            </h1>
          </div>
          <Link href="/" className="widget-icon-button" aria-label={language === "pt" ? "Abrir Guim" : "Open Guim"}>
            <AppIcon name="arrow-right" size={16} color="currentColor" />
          </Link>
        </div>

        {error ? (
          <div className="widget-message">
            {language === "pt" ? "Não foi possível atualizar agora." : "Could not refresh right now."}
          </div>
        ) : (
          <>
            <div className="widget-balance">
              <p>{language === "pt" ? "Saldo nas contas" : "Account balance"}</p>
              <strong>{loading ? "—" : formatMoney(balance)}</strong>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="widget-stat">
                <p>{language === "pt" ? "Entradas" : "Income"}</p>
                <strong className="text-[var(--green)]">{loading ? "—" : formatMoney(income)}</strong>
              </div>
              <div className="widget-stat">
                <p>{language === "pt" ? "Saídas" : "Expenses"}</p>
                <strong>{loading ? "—" : formatMoney(expenses)}</strong>
              </div>
            </div>
            <div className="mt-2 widget-stat">
              <p>{language === "pt" ? "Pendências do mês" : "Pending this month"}</p>
              <strong className={pending > 0 ? "text-[var(--amber)]" : "text-[var(--green)]"}>
                {loading ? "—" : formatMoney(pending)}
              </strong>
            </div>
          </>
        )}

        <div className="mt-5 flex items-center justify-between gap-3 border-t border-[var(--border)] pt-3 text-xs text-[var(--text-3)]">
          <span>{language === "pt" ? "Somente leitura" : "Read-only"}</span>
          <span>{updatedAt ? updatedAt.toLocaleTimeString(language === "pt" ? "pt-BR" : "en-US", { hour: "2-digit", minute: "2-digit" }) : "—"}</span>
        </div>
      </div>
    </main>
  );
}
