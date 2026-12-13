const KEY = "dorra-gemini-key";

export function readKey() {
  return localStorage.getItem(KEY)?.trim() || "";
}

export function saveKey(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    localStorage.removeItem(KEY);
    return;
  }
  localStorage.setItem(KEY, trimmed);
}

export function clearKey() {
  localStorage.removeItem(KEY);
}
