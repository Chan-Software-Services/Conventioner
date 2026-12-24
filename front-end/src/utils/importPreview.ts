export const IMPORT_LIST_FIRST = 20;

const holds = (text: string, words: string) => text.toLowerCase().includes(words.toLowerCase());

export function findsRefusedRow(
  failure: { row: number; email: string; error: string },
  words: string,
): boolean {
  return holds(`Row ${failure.row} ${failure.email} ${failure.error}`, words);
}

export function findsReplacedRow(
  repeat: { row: number; email: string; latestRow: number },
  words: string,
): boolean {
  return holds(`Row ${repeat.row} ${repeat.email} row ${repeat.latestRow}`, words);
}

export function findsRejectedRow(row: { email: string; name: string }, words: string): boolean {
  return holds(row.name, words) || holds(row.email, words);
}

export interface ImportPreviewCounts {
  rowCount: number;
  validRows: number;
  newRows: number;
  updatedRows: number;
  unchangedRows: number;
  keptVerdicts: number;
  rejected: number;
}

export function writingRowCount(
  counts: Pick<ImportPreviewCounts, 'validRows' | 'newRows' | 'updatedRows' | 'unchangedRows'>,
): number {
  return counts.unchangedRows === 0 ? counts.validRows : counts.newRows + counts.updatedRows;
}

export function previewHeadline(counts: ImportPreviewCounts): string {
  const { rowCount, unchangedRows, rejected } = counts;
  const rows = `${rowCount} row${rowCount === 1 ? '' : 's'}`;
  const writingRows = writingRowCount(counts);

  if (unchangedRows === 0)
    return `${writingRows} of ${rows} will be imported${rejectedClause(true)}`;
  if (writingRows > 0) return `${writingRows} of ${rows} will be imported${rejectedClause(false)}`;
  return (
    `Nothing to import: ${unchangedRows} of ${rows} ${unchangedRows === 1 ? 'is' : 'are'} already here, unchanged` +
    rejectedClause(true)
  );

  function rejectedClause(ofThem: boolean): string {
    if (!rejected) return '';
    return `; ${rejected}${ofThem ? ' of them' : ''} will be rejected by your automatic rejections`;
  }
}

export function previewMergeLine(
  counts: Pick<
    ImportPreviewCounts,
    'newRows' | 'updatedRows' | 'unchangedRows' | 'keptVerdicts' | 'rejected'
  >,
): string {
  const { newRows, updatedRows, unchangedRows, keptVerdicts, rejected } = counts;
  const merge =
    updatedRows || unchangedRows
      ? `${newRows} new, ${updatedRows} updated${unchangedRows ? `, ${unchangedRows} unchanged` : ''}. `
      : '';
  const clauses: string[] = [];
  if (newRows) clauses.push('a new row becomes an application awaiting your review');
  if (keptVerdicts)
    clauses.push(
      keptVerdicts === 1
        ? 'the 1 updated application already decided keeps its verdict'
        : `the ${keptVerdicts} updated applications already decided keep their verdict`,
    );
  if (rejected)
    clauses.push(
      `the ${rejected} listed below ${rejected === 1 ? 'arrives' : 'arrive'} already rejected`,
    );
  const becomes = clauses.join('; ');
  const said = becomes ? `${becomes.charAt(0).toUpperCase()}${becomes.slice(1)}. ` : '';
  return `${merge}${said}Nothing has been written yet.`;
}

export function rejectedRowsWhy(overturnedBy: string | null): string {
  const lead =
    'A check that your rules reject who they should. These are imported as rejected, each with its reason';
  return overturnedBy ? `${lead}; ${overturnedBy} can overturn one.` : `${lead}.`;
}
