import { ref, type Ref } from 'vue';
import { useInertBehind } from '@/utils/useInertBehind';

export function useModalRoot(isOpen: Ref<boolean> | (() => boolean)): Ref<HTMLElement | null> {
  const root = ref<HTMLElement | null>(null);
  useInertBehind(isOpen, () => [root.value]);
  return root;
}
