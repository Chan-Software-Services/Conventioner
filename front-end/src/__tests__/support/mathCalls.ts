export function mathCalls<T>(work: () => T): { calls: number; result: T } {
  const names = Object.getOwnPropertyNames(Math) as (keyof Math)[];
  const kept = new Map<keyof Math, PropertyDescriptor>();
  let calls = 0;
  for (const name of names) {
    const descriptor = Object.getOwnPropertyDescriptor(Math, name)!;
    const real: unknown = descriptor.value;
    if (typeof real !== 'function') continue;
    kept.set(name, descriptor);
    Object.defineProperty(Math, name, {
      ...descriptor,
      value: (...args: unknown[]) => {
        calls += 1;
        return (real as (...args: unknown[]) => unknown)(...args);
      },
    });
  }
  try {
    const result = work();
    return { calls, result };
  } finally {
    for (const [name, descriptor] of kept) Object.defineProperty(Math, name, descriptor);
  }
}
