"use client";

import { useEffect, useState } from "react";
import { AppIcon } from "@/components/AppIcon";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function PwaInstallButton({ language }: { language: "pt" | "en" }) {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  });
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setMessage(language === "pt" ? "Widget instalado." : "Widget installed.");
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, [language]);

  async function install() {
    setMessage(null);
    if (!installPrompt) {
      setMessage(
        language === "pt"
          ? "Use o menu do navegador e escolha Instalar GuimFin."
          : "Use the browser menu and choose Install GuimFin.",
      );
      return;
    }

    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    setInstallPrompt(null);
    if (choice.outcome === "accepted") {
      setInstalled(true);
      setMessage(language === "pt" ? "Widget instalado." : "Widget installed.");
    }
  }

  if (installed) {
    return (
      <p className="flex items-center gap-2 text-sm text-[var(--green)]">
        <span aria-hidden="true">✓</span>
        {language === "pt" ? "Widget instalado neste computador" : "Widget installed on this computer"}
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <button type="button" onClick={() => void install()} className="ui-btn ui-btn-primary w-full sm:w-fit">
        <AppIcon name="download" size={15} color="currentColor" />
        {language === "pt" ? "Instalar widget no computador" : "Install desktop widget"}
      </button>
      {message ? <p className="text-sm text-[var(--text-3)]">{message}</p> : null}
    </div>
  );
}
