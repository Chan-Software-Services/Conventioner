import type { FloorplanObject, SectionObject, SetupObject } from '@/assets/types/datatypes';

export interface LaidOutLocation {
  id: string;
  name: string;
  layout: FloorplanObject;
  sections: SectionObject[];
}

export function laidOutLocations(
  plan: Pick<SetupObject, 'locations' | 'sections' | 'floorplans'> | null | undefined,
): LaidOutLocation[] {
  return (plan?.locations ?? []).flatMap((location) => {
    const layout = plan?.floorplans?.find((each) => each.locationId === location.id);
    if (!location.id || !layout?.scalePxPerUnit || layout.scalePxPerUnit <= 0) return [];
    const sections = (plan?.sections ?? []).filter(
      (section) => section.id && section.location?.id === location.id,
    );
    const ids = new Set(sections.map((section) => section.id));
    const numbered = layout.tables.some(
      (table) => table.sectionId && ids.has(table.sectionId) && table.number !== null,
    );
    return numbered ? [{ id: location.id, name: location.name, layout, sections }] : [];
  });
}

export function openLocationId(laidOut: readonly LaidOutLocation[], asked: string): string {
  return laidOut.find((each) => each.id === asked)?.id ?? laidOut[0]?.id ?? '';
}
