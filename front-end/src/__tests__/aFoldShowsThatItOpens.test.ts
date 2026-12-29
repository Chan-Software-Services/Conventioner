import { describe, expect, it } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import VendorNotes from '@/components/VendorNotes.vue';
import ApplicationAnswers from '@/components/application/ApplicationAnswers.vue';
import ColumnChart from '@/components/charts/ColumnChart.vue';
import type { NoteWriting } from '@/utils/vendorNotes';

const nothingWritten: NoteWriting = {
  words: '',
  newer: null,
  refusal: '',
  unsaved: false,
  saving: false,
  type: () => {},
  save: () => Promise.resolve(true),
  keep: () => {},
  take: () => {},
  drop: () => {},
  holdBox: () => () => {},
};

function marksOnTheSummary(wrapper: VueWrapper): number {
  return wrapper.findAll('summary > svg.disclosure-caret[aria-hidden="true"]').length;
}

describe('a folded part', () => {
  it('marks the Notes of a vendor nothing was written about', () => {
    const notes = mount(VendorNotes, {
      props: {
        marketId: 'm1',
        email: 'vendor@example.com',
        writing: nothingWritten,
        canWrite: true,
        testid: 'review-notes',
      },
    });

    expect(marksOnTheSummary(notes)).toBe(1);
  });

  it('marks the rest of an application as it marks its Notes', () => {
    const answers = mount(ApplicationAnswers, {
      props: {
        leading: [{ key: 'name', label: 'Full name', value: 'Sam Vendor', custom: false }],
        rest: [{ key: 'table', label: 'Table choice', value: 'A whole table', custom: false }],
        testid: 'answers',
      },
    });

    expect(marksOnTheSummary(answers)).toBe(1);
  });

  it('marks the numbers under a chart', () => {
    const chart = mount(ColumnChart, {
      props: {
        title: 'When they applied',
        columns: [{ key: '2026-10-01', label: 'Oct 1', name: 'Thu, Oct 1, 2026', count: 3 }],
        summary: '3 applications on Oct 1, 2026',
        numbers: 'Numbers by day',
        keyHead: 'Day',
        countHead: 'Applications',
        testid: 'chart',
      },
    });

    expect(marksOnTheSummary(chart)).toBe(1);
  });
});
