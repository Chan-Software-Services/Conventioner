import { nextTick } from 'vue';
import type { VueWrapper } from '@vue/test-utils';
import type { ReviewViewTools } from '@/components/application/reviewViewTools';

export const toolsOf = (wrapper: VueWrapper) => wrapper.vm as unknown as ReviewViewTools;

export async function pressRefresh(wrapper: VueWrapper): Promise<void> {
  toolsOf(wrapper).refresh();
  await nextTick();
}
