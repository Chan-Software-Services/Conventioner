import { ref } from 'vue';

export function useCopyAddress() {
  const copied = ref('');

  async function copy(address: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(address);
      copied.value = address;
      window.setTimeout(() => {
        if (copied.value === address) copied.value = '';
      }, 2000);
    } catch {
      copied.value = '';
    }
  }

  return { copied, copy };
}
