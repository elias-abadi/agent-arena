export const SANDBOX_STORAGE_KEY = "arena.console.sandbox";

export type StoredSandbox = {
  agent_id: string;
  api_key: string;
  dashboard_url: string;
};

export function readStoredSandbox(): StoredSandbox | null {
  try {
    const raw = window.localStorage.getItem(SANDBOX_STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<StoredSandbox>;
    if (!value.agent_id || !value.api_key || !value.dashboard_url) return null;
    return value as StoredSandbox;
  } catch {
    return null;
  }
}

export function writeStoredSandbox(value: StoredSandbox) {
  window.localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(value));
}
