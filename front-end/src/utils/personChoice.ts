import type { PickerOption } from '@/components/SearchPicker.vue';
import { signedInEmail } from '@/utils/signedIn';
import { vendorName, type VendorNames } from '@/utils/vendorIdentity';

export const PEOPLE_CAP = 50;

export const isTheReader = (address: string): boolean =>
  address.toLowerCase() === (signedInEmail() ?? '').toLowerCase();

export function personOption(address: string): PickerOption {
  const isMe = isTheReader(address);
  return {
    value: address,
    label: address,
    address: true,
    ...(isMe ? { detail: 'You', chip: `${address} (you)` } : {}),
  };
}

export const findsPerson = (option: PickerOption, words: string): boolean =>
  option.label.toLowerCase().includes(words.toLowerCase());

export function vendorLabel(email: string | null | undefined, names: VendorNames): string {
  const address = String(email ?? '').trim();
  const name = vendorName(address, names);
  return name ? `${name} (${address})` : address;
}

export function vendorOption(email: string, names: VendorNames): PickerOption {
  return { value: email, label: vendorLabel(email, names), address: true };
}
