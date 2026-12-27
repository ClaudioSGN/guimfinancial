"use client";

import { useEffect, useMemo, useState } from "react";
import { useLanguage } from "@/lib/language";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabaseClient";
import { PROFILE_AVATARS, loadProfileSettings, normalizeProfileAvatar, saveProfileSettings, type ProfileAvatar } from "@/lib/profile";

function getInitials(name: string | null | undefined) {
  const value = (name ?? "").trim();
  if (!value) return "GF";
  const parts = value.split(/\s+/).slice(0, 2);
  const initials = parts.map((part) => part[0]?.toUpperCase() ?? "").join("");
  return initials || "GF";
}

export function ProfileScreen() {
  const { language, t } = useLanguage();
  const { user } = useAuth();
  const [profileName, setProfileName] = useState("");
  const [profileAvatar, setProfileAvatar] = useState<ProfileAvatar>(PROFILE_AVATARS[0]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isEditOpen, setIsEditOpen] = useState(false);

  useEffect(() => {
    const localProfile = loadProfileSettings();
    const metadataName =
      typeof user?.user_metadata?.username === "string" ? user.user_metadata.username.trim() : "";
    const emailFallback =
      typeof user?.email === "string" ? user.email.split("@")[0].trim() : "";
    setProfileName(localProfile.name || metadataName || emailFallback || "");
    setProfileAvatar(normalizeProfileAvatar(localProfile.avatar) ?? PROFILE_AVATARS[0]);
    setLoading(false);
  }, [user]);

  const displayName = useMemo(() => {
    if (profileName.trim()) return profileName.trim();
    if (typeof user?.email === "string" && user.email.trim()) return user.email.trim();
    return "GuimFinancial";
  }, [profileName, user]);

  const initials = useMemo(() => getInitials(displayName), [displayName]);

  async function handleSave() {
    if (!user) return;

    const nextName = profileName.trim();
    if (!nextName) {
      setErrorMsg(language === "pt" ? "Informe um nome." : "Enter a name.");
      return;
    }

    setSaving(true);
    setSaved(false);
    setErrorMsg(null);

    try {
      const { error } = await supabase.auth.updateUser({
        data: {
          username: nextName,
          // Keep avatar out of auth metadata to avoid oversized JWT/session headers.
          avatar_url: null,
        },
      });
      if (error) throw error;

      saveProfileSettings({
        name: nextName,
        avatar: profileAvatar,
      });

      window.dispatchEvent(new Event("profile-updated"));
      window.dispatchEvent(new Event("data-refresh"));
      setSaved(true);
      setIsEditOpen(false);
      setTimeout(() => setSaved(false), 2500);
    } catch {
      setErrorMsg(t("profile.saveError"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Profile hero */}
      <div className="ui-card p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <div className="emoji-avatar emoji-avatar-profile" aria-label={`Avatar ${profileAvatar}`}>
              {profileAvatar}
            </div>
            <div className="min-w-0">
              <p className="ui-eyebrow">{t("profile.yourProfile")}</p>
              <h1 className="truncate text-lg font-semibold text-[var(--text-1)]">{displayName}</h1>
              <p className="truncate text-sm text-[var(--text-3)]">{user?.email || "--"}</p>
            </div>
          </div>
          <button type="button" onClick={() => { setErrorMsg(null); setIsEditOpen(true); }} className="ui-btn ui-btn-secondary shrink-0">
            {t("common.edit")}
          </button>
        </div>
      </div>

      {saved ? (
        <div className="rounded-xl border border-[var(--green)] border-opacity-30 bg-[var(--green-dim)] px-4 py-3 text-sm text-[var(--green)]">
          {t("profile.saved")}
        </div>
      ) : null}

      {loading ? (
        <div className="ui-card p-5">
          <p className="text-sm text-[var(--text-3)]">{t("common.loading")}</p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="ui-card p-5">
            <p className="text-sm font-semibold text-[var(--text-1)]">{t("profile.sectionBasic")}</p>
            <div className="mt-4 flex flex-col gap-3">
              <div className="ui-card-inner px-4 py-3">
                <p className="ui-eyebrow">{t("more.profileName")}</p>
                <p className="mt-1 text-sm text-[var(--text-1)]">{displayName}</p>
              </div>
              <div className="ui-card-inner px-4 py-3">
                <p className="ui-eyebrow">{language === "pt" ? "E-mail" : "Email"}</p>
                <p className="mt-1 text-sm text-[var(--text-1)]">{user?.email || "--"}</p>
              </div>
            </div>
          </div>

          <div className="ui-card p-5">
            <p className="text-sm font-semibold text-[var(--text-1)]">
              {language === "pt" ? "Sobre este perfil" : "About this profile"}
            </p>
            <p className="mt-3 text-sm leading-relaxed text-[var(--text-3)]">
              {language === "pt"
                ? "O perfil exibe os dados básicos da sua conta Supabase."
                : "Your profile displays the basic account information."}
            </p>
          </div>
        </div>
      )}

      {/* Edit modal */}
      {isEditOpen ? (
        <div className="ui-modal-backdrop fixed inset-0 z-50 flex items-end justify-center sm:items-center" onClick={() => { setIsEditOpen(false); setErrorMsg(null); }}>
          <div className="ui-card-2 ui-slide-up w-full max-w-md rounded-t-3xl p-5 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-5 flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-[var(--text-1)]">{t("profile.sectionBasic")}</p>
                <p className="mt-0.5 text-sm text-[var(--text-3)]">
                  {language === "pt" ? "Atualize os dados do seu perfil." : "Update your profile details."}
                </p>
              </div>
              <button type="button" onClick={() => { setIsEditOpen(false); setErrorMsg(null); }} className="ui-btn ui-btn-ghost ui-btn-sm">
                {t("common.cancel")}
              </button>
            </div>

            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <div>
                  <p className="ui-label">{t("more.profilePhoto")}</p>
                  <p className="mt-1 text-sm text-[var(--text-3)]">{t("more.profilePhotoHint")}</p>
                </div>
                <div className="grid grid-cols-4 gap-3 sm:grid-cols-6" role="radiogroup" aria-label={t("more.profileChoose")}>
                  {PROFILE_AVATARS.map((avatar) => (
                    <button
                      key={avatar}
                      type="button"
                      onClick={() => setProfileAvatar(avatar)}
                      aria-label={`${t("more.profileChoose")}: ${avatar}`}
                      aria-pressed={profileAvatar === avatar}
                      className={`emoji-avatar-option ${profileAvatar === avatar ? "is-selected" : ""}`}
                    >
                      <span aria-hidden="true">{avatar}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="ui-label">{t("more.profileName")}</label>
                <input type="text" value={profileName} onChange={(e) => setProfileName(e.target.value)} placeholder={t("more.profileNamePlaceholder")} className="ui-input" />
              </div>

              {errorMsg ? <p className="text-sm text-[var(--red)]">{errorMsg}</p> : null}

              <div className="flex gap-2 sm:justify-end">
                <button type="button" onClick={() => { setIsEditOpen(false); setErrorMsg(null); }} className="ui-btn ui-btn-secondary flex-1 sm:flex-none">
                  {t("common.cancel")}
                </button>
                <button type="button" onClick={handleSave} disabled={saving} className="ui-btn ui-btn-primary flex-1 sm:flex-none">
                  {saving ? t("common.saving") : t("common.save")}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
