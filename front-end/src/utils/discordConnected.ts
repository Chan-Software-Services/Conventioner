export const DISCORD_CHANNEL = 'conventioner-discord';

type Message = { connected: string } | { notConnected: string };

function post(message: Message): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(DISCORD_CHANNEL);
  channel.postMessage(message);
  channel.close();
}

export function announceDiscordConnected(marketId: string): void {
  post({ connected: marketId });
}

export function announceDiscordNotConnected(marketId: string): void {
  post({ notConnected: marketId });
}

export function whenDiscordEnds(
  marketId: () => string,
  on: { connected: () => void; notConnected: () => void },
): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel(DISCORD_CHANNEL);
  channel.onmessage = (event: MessageEvent<Partial<Record<keyof Message, string>>>) => {
    const data = event.data ?? {};
    if ('connected' in data && data.connected === marketId()) on.connected();
    else if ('notConnected' in data && data.notConnected === marketId()) on.notConnected();
  };
  return () => channel.close();
}
