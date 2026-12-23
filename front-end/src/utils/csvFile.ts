export const NOT_A_CSV_EXPORT =
  'This file does not look like a CSV export. Download the responses again from Google Forms as .csv.';

export const MAX_RESPONSES_FILE_BYTES = 4_000_000;

export const IMPORT_FILE_TOO_LARGE =
  'This file is too large to send: one import carries at most 4 MB. Split its rows into smaller files, each with the header row, and import them one after another.';
export const START_FILE_TOO_LARGE =
  'This file is too large to send: one upload carries at most 4 MB. Start from a copy with fewer rows, keeping the header row.';

export type CsvFileRead = { text: string } | { error: string };

const UNPRINTABLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uFFFD]/;

export async function readCsvFile(file: File, tooLarge: string): Promise<CsvFileRead> {
  if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') {
    return { error: `${file.name} is not a CSV. Export your form responses as CSV and try again.` };
  }
  if (file.size > MAX_RESPONSES_FILE_BYTES) return { error: tooLarge };
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    return { error: NOT_A_CSV_EXPORT };
  }
  const headerRow = text.split('\n', 1)[0] ?? '';
  if (text.includes('\u0000') || UNPRINTABLE.test(headerRow)) return { error: NOT_A_CSV_EXPORT };
  if (escapedBytes(text) > MAX_RESPONSES_FILE_BYTES) return { error: tooLarge };
  return { text };
}

function escapedBytes(text: string): number {
  return new TextEncoder().encode(JSON.stringify(text)).length - 2;
}
