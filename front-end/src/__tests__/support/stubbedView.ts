import { defineComponent, h } from 'vue';

export function stubbedView(testid: string) {
  return {
    default: defineComponent({ setup: () => () => h('div', { 'data-testid': testid }) }),
  };
}
