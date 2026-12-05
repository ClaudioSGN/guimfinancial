"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AppIcon } from "@/components/AppIcon";
import { useLanguage } from "@/lib/language";
import { CreateAccountForm } from "./CreateAccountForm";

export function DashboardAddAccount() {
  const { language, t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="ui-btn ui-btn-secondary ui-btn-sm min-h-10! min-w-10! p-0!"
        aria-label={t("accounts.add")}
        aria-haspopup="dialog"
        title={t("accounts.add")}
        onClick={() => setOpen(true)}
      >
        <AppIcon name="plus" size={16} />
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onCancel={(event) => { if (saving) event.preventDefault(); }}
        onClose={() => setOpen(false)}
        className="ui-card m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto p-5 text-[var(--text-1)] backdrop:bg-black/60"
      >
        {open ? (
          <>
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 id={titleId} className="text-base font-semibold">{language === "pt" ? "Nova conta" : "New account"}</h2>
              <button
                type="button"
                className="ui-btn ui-btn-ghost ui-btn-sm"
                disabled={saving}
                onClick={() => dialog.current?.close()}
              >
                {t("common.cancel")}
              </button>
            </div>
            <CreateAccountForm onCreated={() => dialog.current?.close()} onSavingChange={setSaving} />
          </>
        ) : null}
      </dialog>
    </>
  );
}
