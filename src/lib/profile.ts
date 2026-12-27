export const PROFILE_AVATARS = [
  "🦊",
  "🐼",
  "🐸",
  "🐙",
  "🦄",
  "🐯",
  "🐨",
  "🐵",
  "🐝",
  "🦉",
  "🐳",
  "🌵",
  "💰",
  "💵",
  "💸",
  "🤑",
  "🪙",
  "💎",
] as const;

export type ProfileAvatar = (typeof PROFILE_AVATARS)[number];

export type ProfileSettings = {
  name?: string;
  avatar?: ProfileAvatar;
};

const STORAGE_KEY = "profileSettings";

export function isProfileAvatar(value: unknown): value is ProfileAvatar {
  return typeof value === "string" && (PROFILE_AVATARS as readonly string[]).includes(value);
}

export function normalizeProfileAvatar(value: unknown): ProfileAvatar | undefined {
  return isProfileAvatar(value) ? value : undefined;
}

export function loadProfileSettings(): ProfileSettings {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as ProfileSettings & { avatarUrl?: unknown };
    return parsed && typeof parsed === "object"
      ? { name: typeof parsed.name === "string" ? parsed.name : undefined, avatar: normalizeProfileAvatar(parsed.avatar) }
      : {};
  } catch {
    return {};
  }
}

export function saveProfileSettings(next: ProfileSettings) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage failures (quota, privacy mode).
  }
}
