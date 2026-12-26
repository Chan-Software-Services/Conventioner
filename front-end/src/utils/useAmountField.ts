import type { Ref } from 'vue';
import { focusedAmountText, leftAmountText } from '@/utils/pricing';

export function useAmountCaret() {
  let pressed: HTMLInputElement | null = null;

  function focused(input: HTMLInputElement, text: string): void {
    if (input.value === text) {
      pressed = null;
      return;
    }
    input.value = text;
    input.setSelectionRange(text.length, text.length);
  }

  function onPointerdown(event: PointerEvent): void {
    const input = event.currentTarget as HTMLInputElement;
    pressed = document.activeElement === input ? null : input;
  }

  function onClick(event: MouseEvent): void {
    const input = event.currentTarget as HTMLInputElement;
    if (pressed !== input) return;
    pressed = null;
    input.setSelectionRange(input.value.length, input.value.length);
  }

  return { focused, onPointerdown, onClick };
}

export function useAmountField(text: Ref<string>, currency: () => string) {
  const caret = useAmountCaret();

  function onFocus(event: FocusEvent): void {
    text.value = focusedAmountText(text.value);
    caret.focused(event.target as HTMLInputElement, text.value);
  }

  function onBlur(): void {
    text.value = leftAmountText(text.value, currency());
  }

  return {
    onFocus,
    onBlur,
    onPointerdown: caret.onPointerdown,
    onClick: caret.onClick,
  };
}
