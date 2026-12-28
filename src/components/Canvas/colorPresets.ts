export const DEFAULT_PRESET_SLOTS: Array<string | null> = ['#F4F2EE', '#7DD3FC', '#FCA5A5', '#86EFAC', '#FCD34D'];
export const MAX_PRESET_SLOTS = 8;
export const PRESET_SLOTS_STORAGE_KEY = 'ivory-canvas-preset-slots';

export function loadPresetSlots(): Array<string | null> {
  try {
    const raw = localStorage.getItem(PRESET_SLOTS_STORAGE_KEY);
    if (!raw) return [...DEFAULT_PRESET_SLOTS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PRESET_SLOTS];
    const validated: Array<string | null> = [];
    for (const entry of parsed) {
      if (validated.length >= MAX_PRESET_SLOTS) break;
      if (entry === null) {
        validated.push(null);
      } else if (typeof entry === 'string' && entry.trim().length > 0) {
        validated.push(entry.trim());
      }
    }
    if (validated.length === 0) return [...DEFAULT_PRESET_SLOTS];
    return validated;
  } catch {
    return [...DEFAULT_PRESET_SLOTS];
  }
}

export function savePresetSlots(slots: Array<string | null>): void {
  try {
    const normalized = slots.slice(0, MAX_PRESET_SLOTS).map(entry =>
      typeof entry === 'string' && entry.trim().length > 0 ? entry.trim() : null,
    );
    localStorage.setItem(PRESET_SLOTS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}
