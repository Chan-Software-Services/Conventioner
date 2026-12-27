import { onScopeDispose, readonly, ref, type Ref } from 'vue';

export const WIDE_SHEET = '(width >= 1000px)';

export function useWideSheet(): Readonly<Ref<boolean>> {
  const query = typeof window.matchMedia === 'function' ? window.matchMedia(WIDE_SHEET) : null;
  const wide = ref(query ? query.matches : true);
  if (query) {
    const heard = (event: MediaQueryListEvent) => {
      wide.value = event.matches;
    };
    query.addEventListener('change', heard);
    onScopeDispose(() => query.removeEventListener('change', heard));
  }
  return readonly(wide);
}
