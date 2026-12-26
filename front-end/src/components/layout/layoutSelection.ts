import type { FloorplanObject, TableTypeObject } from '@/assets/types/datatypes';
import { STANDARD_TABLE, tableBounds, unionOf, type Bounds, type PointMm } from './layoutGeometry';
import type { LayoutEditor } from './useLayoutEditor';

export function selectionBounds(
  layout: Pick<FloorplanObject, 'tables'> | null,
  ids: readonly string[],
  tableTypes: readonly TableTypeObject[],
): Bounds | null {
  if (!layout || !ids.length) return null;
  const named = new Set(ids);
  const types = new Map(tableTypes.map((type) => [type.id, type]));
  return unionOf(
    layout.tables
      .filter((table) => named.has(table.id))
      .map((table) => tableBounds(table, types.get(table.tableTypeId) ?? STANDARD_TABLE)),
  );
}

export function centreOf(box: Bounds): PointMm {
  return { xMm: (box.left + box.right) / 2, yMm: (box.top + box.bottom) / 2 };
}

export function turnSelection(
  editor: LayoutEditor,
  tableTypes: readonly TableTypeObject[],
  degrees: number,
) {
  const ids = editor.selection.value;
  const box = selectionBounds(editor.layout.value, ids, tableTypes);
  if (box) editor.turnTables(ids, degrees, centreOf(box));
}
