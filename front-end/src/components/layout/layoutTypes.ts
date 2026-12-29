import { reactive } from 'vue';
import type { FloorplanObject, TableTypeObject } from '@/assets/types/datatypes';
import { api } from '@/utils/api';
import { LENGTH_UNITS, lengthMm, type LengthUnit } from './calibration';

export const SIDE_UNITS: { unit: LengthUnit; label: string }[] = [
  ...LENGTH_UNITS.filter((one) => one.unit === 'cm'),
  ...LENGTH_UNITS.filter((one) => one.unit !== 'cm'),
].map(({ unit, label }) => ({ unit, label }));

const MIN_SIDE_MM = 100;
const MAX_SIDE_MM = 20_000;
export const MAX_TABLE_TYPES = 50;

function cm(mm: number): string {
  return String(Math.round(mm) / 10);
}

export function sizeInWords(type: Pick<TableTypeObject, 'widthMm' | 'depthMm'>): string {
  return `${cm(type.widthMm)} x ${cm(type.depthMm)} cm`;
}

export function sideIn(mm: number, unit: LengthUnit): string {
  const factor = LENGTH_UNITS.find((one) => one.unit === unit)!.mm;
  return String(Math.round((mm / factor) * 100) / 100);
}

export function tablesOfEachType(
  floorplans: readonly FloorplanObject[],
  working: FloorplanObject | null,
): Map<string, number> {
  const counts = new Map<string, number>();
  const layouts = floorplans
    .filter((one) => one.locationId && one.id !== working?.id)
    .concat(working ? [working] : []);
  for (const layout of layouts) {
    for (const table of layout.tables) {
      counts.set(table.tableTypeId, (counts.get(table.tableTypeId) ?? 0) + 1);
    }
  }
  return counts;
}

export function typeInUse(count: number, name: string): string {
  return count === 1
    ? `1 table is ${name}. Change it first.`
    : `${count.toLocaleString('en')} tables are ${name}. Change them first.`;
}

export interface TypedType {
  name: string;
  width: string;
  depth: string;
  unit: LengthUnit;
}

export function typedTypeErrors(
  typed: TypedType,
  others: readonly Pick<TableTypeObject, 'name'>[],
): { name?: string; width?: string; depth?: string } {
  const errors: { name?: string; width?: string; depth?: string } = {};
  const name = typed.name.trim();
  if (!name) errors.name = 'Give the type a name.';
  else if (others.some((other) => other.name.trim().toLowerCase() === name.toLowerCase())) {
    errors.name = `There is a type named ${name} already.`;
  }
  const range = `between ${sideIn(MIN_SIDE_MM, typed.unit)} and ${sideIn(MAX_SIDE_MM, typed.unit)} ${typed.unit}`;
  for (const side of ['width', 'depth'] as const) {
    const mm = lengthMm(typed[side], typed.unit);
    if (mm === null) errors[side] = `Type the ${side} as a number of ${typed.unit}.`;
    else if (Math.round(mm * 10) / 10 < MIN_SIDE_MM || Math.round(mm * 10) / 10 > MAX_SIDE_MM) {
      errors[side] = `The ${side} is ${range}.`;
    }
  }
  return errors;
}

export function typeOf(typed: TypedType, id: string): TableTypeObject {
  const side = (value: string) => Math.round(lengthMm(value, typed.unit)! * 10) / 10;
  return { id, name: typed.name.trim(), widthMm: side(typed.width), depthMm: side(typed.depth) };
}

export class LayoutNotSaved extends Error {}

const marketsWritingTypes = reactive(new Set<string>());

export function typesWriteIsOut(marketId: string): boolean {
  return marketsWritingTypes.has(marketId);
}

export async function holdingTypes(marketId: string, write: () => Promise<void>): Promise<void> {
  marketsWritingTypes.add(marketId);
  try {
    await write();
  } finally {
    marketsWritingTypes.delete(marketId);
  }
}

export async function saveTableTypes(
  marketId: string,
  tableTypes: readonly TableTypeObject[],
): Promise<TableTypeObject[]> {
  const { data } = await api.put(`/markets/${encodeURIComponent(marketId)}/table-types`, {
    tableTypes,
  });
  return data.tableTypes;
}

export interface SavedTypes {
  id: string;
  name: string;
  tableTypes: Pick<TableTypeObject, 'name' | 'widthMm' | 'depthMm'>[];
}

function savedTypesOf(raw: unknown): SavedTypes['tableTypes'] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((one) => {
    const type = (one ?? {}) as Record<string, unknown>;
    const name = typeof type.name === 'string' ? type.name.trim() : '';
    const width = Number(type.widthMm);
    const depth = Number(type.depthMm ?? type.heightMm);
    return name && width > 0 && depth > 0 ? [{ name, widthMm: width, depthMm: depth }] : [];
  });
}

function templateOf(raw: unknown): SavedTypes | null {
  const template = (raw ?? {}) as Record<string, unknown>;
  if (typeof template.id !== 'string' || typeof template.name !== 'string') return null;
  return { id: template.id, name: template.name, tableTypes: savedTypesOf(template.tableTypes) };
}

export async function listSavedTypes(organizationId?: string | null): Promise<SavedTypes[]> {
  const asks = [api.get('/floorplans/templates')];
  if (organizationId) {
    asks.push(api.get('/floorplans/templates', { params: { organizationId } }));
  }
  const [own, ...more] = await Promise.allSettled(asks);
  if (own.status === 'rejected') throw own.reason;
  const answers = [own, ...more].flatMap((answer) =>
    answer.status === 'fulfilled' ? [answer.value] : [],
  );
  const seen = new Set<string>();
  const templates: SavedTypes[] = [];
  for (const { data } of answers) {
    for (const raw of data?.templates ?? []) {
      const template = templateOf(raw);
      if (!template || seen.has(template.id)) continue;
      seen.add(template.id);
      templates.push(template);
    }
  }
  return templates.sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveTypes(
  name: string,
  tableTypes: readonly TableTypeObject[],
  organizationId?: string | null,
): Promise<void> {
  await api.post('/floorplans/templates', {
    name: name.trim(),
    tableTypes: tableTypes.map(({ id, name, widthMm, depthMm }) => ({
      id,
      name,
      widthMm,
      depthMm,
    })),
    ...(organizationId ? { organizationId } : {}),
  });
}

export function withSavedTypes(
  market: readonly TableTypeObject[],
  saved: SavedTypes,
  newId: () => string = () => crypto.randomUUID(),
): TableTypeObject[] {
  const names = new Set(market.map((type) => type.name.trim().toLowerCase()));
  const added: TableTypeObject[] = [];
  for (const type of saved.tableTypes) {
    const key = type.name.toLowerCase();
    if (names.has(key)) continue;
    names.add(key);
    added.push({ id: newId(), name: type.name, widthMm: type.widthMm, depthMm: type.depthMm });
  }
  return [...market, ...added];
}
