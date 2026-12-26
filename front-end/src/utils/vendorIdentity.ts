export type VendorNames = Readonly<Record<string, string>>;

function normalized(email: string | null | undefined): string {
  return String(email ?? '')
    .trim()
    .toLowerCase();
}

export function vendorName(email: string | null | undefined, names: VendorNames): string {
  return names[normalized(email)] ?? '';
}

export function vendorHeadline(email: string | null | undefined, names: VendorNames): string {
  return vendorName(email, names) || String(email ?? '').trim();
}

export function vendorMatches(
  query: string,
  email: string | null | undefined,
  names: VendorNames,
  legalNames: VendorNames = {},
  businessNames: VendorNames = {},
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const found = (text: string) => text.toLowerCase().includes(needle);
  return (
    found(normalized(email)) ||
    found(vendorName(email, names)) ||
    found(vendorName(email, legalNames)) ||
    found(vendorName(email, businessNames))
  );
}
