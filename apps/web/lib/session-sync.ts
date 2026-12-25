// Request header naming the account a tab was rendered for.
export const SESSION_USER_HEADER = "x-trapit-user";

// localStorage key whose change events tell other open tabs that the account changed.
export const SESSION_STORAGE_KEY = "trapit-session-user";

export function announceSessionUser(userId: string | null) {
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ at: Date.now(), userId }));
  } catch {
    // Storage can be unavailable in private browsing; tabs still check on focus.
  }
}
