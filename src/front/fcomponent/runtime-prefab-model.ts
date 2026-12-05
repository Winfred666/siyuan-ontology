export function readCheckouts(value: unknown): { runtime: string; cwd: string }[] {
  if (!Array.isArray(value)) throw new Error('Git requires a list of checkouts.');
  return value.map((item: unknown) => {
    if (!item || typeof item !== 'object' || !('runtime' in item) || typeof item.runtime !== 'string' ||
        !('cwd' in item) || typeof item.cwd !== 'string' || !item.cwd.startsWith('/')) {
      throw new Error('Each checkout requires a runtime and absolute cwd.');
    }
    return { runtime: item.runtime, cwd: item.cwd };
  });
}
