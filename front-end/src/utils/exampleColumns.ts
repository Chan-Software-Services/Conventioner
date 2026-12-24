import type { ExampleColumn, FormField } from '@/assets/types/datatypes';

const CHOICE_TYPES = new Set(['select', 'multi_select']);

export function columnOf(
  field: FormField,
  columns: ExampleColumn[] | undefined,
): ExampleColumn | null {
  return columns?.find((column) => column.key === field.key) ?? null;
}

function readingFor(reading: ExampleColumn['options'], type: string): string[] {
  if (type === 'select') return reading.select;
  if (type === 'multi_select') return reading.multiSelect;
  return [];
}

export function fileOptions(column: ExampleColumn, type: string): string[] {
  return readingFor(column.options, type);
}

export function fileAnswers(column: ExampleColumn, type: string): string[] {
  return readingFor(column.answers ?? column.options, type);
}

export function answersToOffer(
  column: ExampleColumn,
  type: string,
  options: string[],
  at: number,
): string[] {
  const taken = new Set(options.filter((_, i) => i !== at).map((option) => option.trim()));
  return fileAnswers(column, type).filter((answer) => !taken.has(answer));
}

export function sameOptions(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

export function optionsForType(
  field: FormField,
  type: string,
  column: ExampleColumn | null,
): string[] {
  if (!column || !CHOICE_TYPES.has(type)) return field.options;
  const reading = fileOptions(column, type);
  const blank = field.options.every((option) => !option.trim());
  const unedited =
    sameOptions(field.options, column.options.select) ||
    sameOptions(field.options, column.options.multiSelect);
  return reading.length && (blank || unedited) ? [...reading] : field.options;
}

export function columnsToAdd(
  columns: ExampleColumn[] | undefined,
  fields: FormField[],
): ExampleColumn[] {
  const keys = new Set(fields.map((f) => f.key));
  return (columns ?? []).filter((column) => !keys.has(column.key));
}

export function questionFrom(column: ExampleColumn, order: number): FormField {
  const options = [...fileOptions(column, column.type)];
  const type = CHOICE_TYPES.has(column.type) && !options.length ? 'text' : column.type;
  return {
    key: column.key,
    label: column.label,
    helpText: column.helpText ?? undefined,
    type,
    required: false,
    options,
    order,
  };
}
