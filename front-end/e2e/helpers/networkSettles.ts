import { readdirSync, statSync } from 'node:fs';

const SETTLE_MS = 20_000;
const INTERFACES = '/sys/class/net';
const CONTAINER_INTERFACE = /^(veth|br-|docker)/;

function newestInterfaceAt(): number | null {
  let names: string[];
  try {
    names = readdirSync(INTERFACES);
  } catch {
    return null;
  }
  const times = names
    .filter((name) => CONTAINER_INTERFACE.test(name))
    .flatMap((name) => {
      try {
        return [statSync(`${INTERFACES}/${name}`).mtimeMs];
      } catch {
        return [];
      }
    });
  return times.length ? Math.max(...times) : null;
}

export async function hostNetworkSettled(): Promise<void> {
  const newest = newestInterfaceAt();
  if (newest === null) return;
  const left = newest + SETTLE_MS - Date.now();
  if (left <= 0) return;
  console.log(`e2e: waiting ${Math.ceil(left / 1000)}s for the host's container network to settle`);
  await new Promise((resolve) => setTimeout(resolve, left));
}
