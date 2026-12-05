"use client";

import dynamic from "next/dynamic";
import { useId, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/lib/auth";
import { DEFAULT_BANK_BRAND_CODE } from "@/lib/bankBrands";
import { useCurrency } from "@/lib/currency";
import { hasMissingColumnError } from "@/lib/errorUtils";
import { useLanguage } from "@/lib/language";
import { formatCentsInput, parseCentsInput } from "@/lib/moneyInput";
import { supabase } from "@/lib/supabaseClient";

const BankBrandPicker = dynamic(() => import("@/components/BankBrandPicker").then((module) => module.BankBrandPicker));

type Props = {
  onCreated: () => void;
  onSavingChange?: (saving: boolean) => void;
};

export function CreateAccountForm({ onCreated, onSavingChange }: Props) {
  const { user } = useAuth();
  const { currency } = useCurrency();
  const { language, t } = useLanguage();
  const typeGroup = useId();
  const submitting = useRef(false);
  const [name, setName] = useState("");
  const [type, setType] = useState("");
  const [bankCode, setBankCode] = useState(DEFAULT_BANK_BRAND_CODE);
  const [balance, setBalance] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const typeOptions = [
    { value: "Conta poupanca", label: language === "pt" ? "Conta poupança" : "Savings account" },
    { value: "Conta corrente", label: language === "pt" ? "Conta corrente" : "Checking account" },
  ];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || submitting.current) return;
    setErrorMessage("");
    const parsedBalance = parseCentsInput(balance);
    if (!name.trim() || !type) {
      setErrorMessage(t("accounts.nameTypeError"));
      return;
    }
    if (!Number.isFinite(parsedBalance)) {
      setErrorMessage(t("accounts.balanceError"));
      return;
    }

    submitting.current = true;
    setSaving(true);
    onSavingChange?.(true);
    try {
      const account = { user_id: user.id, name: name.trim(), type, balance: parsedBalance };
      const result = await supabase.from("accounts").insert([{ ...account, bank_code: bankCode }]);
      const error = hasMissingColumnError(result.error, ["bank_code"])
        ? (await supabase.from("accounts").insert([account])).error
        : result.error;
      if (error) throw error;
    } catch {
      setErrorMessage(t("accounts.saveError"));
      return;
    } finally {
      submitting.current = false;
      setSaving(false);
      onSavingChange?.(false);
    }

    setName("");
    setType("");
    setBankCode(DEFAULT_BANK_BRAND_CODE);
    setBalance("");
    window.dispatchEvent(new Event("data-refresh"));
    onCreated();
  }

  return (
    <form onSubmit={handleSubmit}>
      <fieldset disabled={saving} className="min-w-0 space-y-3">
        <BankBrandPicker selected={bankCode} onSelect={setBankCode} />
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-label={t("accounts.namePlaceholder")}
          placeholder={t("accounts.namePlaceholder")}
          className="ui-input w-full px-4 py-3 text-sm"
        />
        <div className="grid gap-2 sm:grid-cols-2">
          {typeOptions.map((option) => (
            <label key={option.value} className="flex cursor-pointer items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm has-checked:border-[var(--text-1)] has-checked:bg-[var(--surface-2)]">
              <input
                type="radio"
                name={typeGroup}
                value={option.value}
                checked={type === option.value}
                onChange={() => setType(option.value)}
                className="h-4 w-4 accent-[var(--text-1)]"
              />
              {option.label}
            </label>
          ))}
        </div>
        <label className="block space-y-1.5 text-xs text-[var(--text-3)]">
          <span>{t("accounts.balancePlaceholder")}</span>
          <input
            value={balance || formatCentsInput("", currency)}
            onChange={(event) => setBalance(formatCentsInput(event.target.value, currency))}
            inputMode="decimal"
            className="ui-input w-full px-4 py-3 text-sm"
          />
        </label>
        {errorMessage ? <p role="alert" className="text-xs text-[var(--red)]">{errorMessage}</p> : null}
        <button type="submit" disabled={!user || saving} className="ui-btn ui-btn-primary ui-btn-lg w-full disabled:opacity-60">
          {saving ? t("common.saving") : t("accounts.add")}
        </button>
      </fieldset>
    </form>
  );
}
