import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import IconCheck from '@/components/icons/IconCheck.vue';

describe('the copied Lucide icon', () => {
  it('draws at 1em in currentColor, hidden from assistive technology', () => {
    const svg = mount(IconCheck).find('svg');
    expect(svg.attributes()).toMatchObject({
      width: '1em',
      height: '1em',
      stroke: 'currentColor',
      'aria-hidden': 'true',
    });
  });
});
