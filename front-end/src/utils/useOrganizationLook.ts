import { onScopeDispose, watch } from 'vue';
import type { OrganizationLook } from '@/assets/types/datatypes';
import { lookTokens } from '@/utils/organizationLook';

let wearer: symbol | null = null;
let worn: string[] = [];

function takeOff() {
  worn.forEach((token) => document.documentElement.style.removeProperty(token));
  worn = [];
  wearer = null;
}

function putOn(colour: string, caller: symbol) {
  const tokens = lookTokens(colour);
  Object.entries(tokens).forEach(([token, value]) =>
    document.documentElement.style.setProperty(token, value),
  );
  worn = Object.keys(tokens);
  wearer = caller;
}

export function useOrganizationLook(look: () => OrganizationLook | null | undefined) {
  const caller = Symbol();
  const takeOffMine = () => {
    if (wearer === caller) takeOff();
  };
  watch(
    () => look()?.colour ?? null,
    (colour) => (colour ? putOn(colour, caller) : takeOffMine()),
    { immediate: true },
  );
  onScopeDispose(takeOffMine);
}
