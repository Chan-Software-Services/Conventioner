import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LayoutEditorOptions } from '@/components/layout/useLayoutEditor';
import { useLayoutEditor } from '@/components/layout/useLayoutEditor';
import {
  BrokenRule,
  playOrder,
  type BrokenPart,
  type Ending,
  type Start,
  type StepName,
} from './support/layoutOrders';

type Save = LayoutEditorOptions['save'];

const aSaveLands: StepName[] = [
  'wait 600 ms',
  'a save reaches the server',
  "a save's answer arrives",
];

const saysItLandedAndSendsNothing: Save = async (layout, revision) => ({
  floorplan: { ...layout, revision: revision + 1 },
});

function anEditorWhose(broken: (save: Save) => Save): typeof useLayoutEditor {
  return (options) => useLayoutEditor({ ...options, save: broken(options.save) });
}

const sendsNothing = anEditorWhose(() => saysItLandedAndSendsNothing);
const namesOneRevisionTooMany = anEditorWhose(
  (save) => (layout, revision) => save(layout, revision + 1),
);

async function whatBroke(
  useEditor: typeof useLayoutEditor,
  steps: StepName[],
  ending: Ending = 'everything is answered',
): Promise<BrokenRule> {
  const outcome = await playOrder(useEditor, 'with a scale and two tables', steps, ending).catch(
    (err: unknown) => err,
  );
  if (outcome instanceof BrokenRule) return outcome;
  throw new Error(`The rule was not broken: ${String(outcome)}`);
}

describe("a layout's saves, in any order", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each<[string, Start, StepName[]]>([
    [
      'edits of a layout with tables, each saved in turn',
      'with a scale and two tables',
      ['move the first table', ...aSaveLands, 'add a table', ...aSaveLands],
    ],
    [
      'a first scale, then a first table',
      'with no scale',
      [
        'set the scale',
        'a save reaches the server',
        "a save's answer arrives",
        'add a table',
        ...aSaveLands,
      ],
    ],
    [
      'a move, then its undo',
      'with a scale and two tables',
      ['move the first table', ...aSaveLands, 'undo', ...aSaveLands],
    ],
    [
      'a move, its undo, then its redo',
      'with a scale and two tables',
      ['move the first table', ...aSaveLands, 'undo', ...aSaveLands, 'redo', ...aSaveLands],
    ],
  ])('holds the rule: %s', async (_name, start, steps) => {
    expect(await playOrder(useLayoutEditor, start, steps, 'everything is answered')).toEqual(steps);
  });

  it.each<[BrokenPart, string, typeof useLayoutEditor, StepName[]]>([
    [
      'lost',
      'An edit was lost with nothing said: table a to 1010.',
      sendsNothing,
      ['move the first table'],
    ],
    [
      'overwritten',
      "An edit was overwritten: the page's save put table a back to 4000.",
      namesOneRevisionTooMany,
      ['move the last table', 'another tab changes the layout', 'wait 600 ms'],
    ],
    [
      'refused',
      "A good edit was refused as stale: the page's save named revision 4, " +
        'made on the layout the server still holds at 3.',
      namesOneRevisionTooMany,
      ['move the last table', 'wait 600 ms'],
    ],
  ])('says which part of the rule broke: %s', async (part, sentence, useEditor, steps) => {
    const broken = await whatBroke(useEditor, steps);

    expect(broken.part).toBe(part);
    expect(broken.message.split('\n')[0]).toBe(sentence);
  });

  it('tells the same story each time, down to what the closing tab sent', async () => {
    const steps: StepName[] = ['move the last table', 'redo', 'wait 600 ms'];

    const first = await whatBroke(namesOneRevisionTooMany, steps, 'the tab is closed');
    const again = await whatBroke(namesOneRevisionTooMany, steps, 'the tab is closed');

    expect(first.story).toEqual([
      'move the last table',
      'wait 600 ms',
      'then the tab is closed',
      'a save still out reaches the server',
    ]);
    expect(again.message).toBe(first.message);
  });
});
