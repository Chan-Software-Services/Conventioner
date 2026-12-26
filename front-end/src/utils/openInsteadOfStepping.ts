const STEPPING_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp']);

export function openInsteadOfStepping(event: KeyboardEvent) {
  if (event.altKey || !STEPPING_KEYS.has(event.key)) return;
  event.preventDefault();
  const select = event.currentTarget as HTMLSelectElement & { showPicker?: () => void };
  try {
    select.showPicker?.();
  } catch {}
}
