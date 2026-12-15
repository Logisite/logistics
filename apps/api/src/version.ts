import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const pinCache = new Map<string, Record<string, unknown>>();

export function getVersionPin(operatorName: string): Record<string, unknown> | null {
  const cached = pinCache.get(operatorName);
  if (cached) return cached;

  const pinPath = join(process.cwd(), 'operators', `${operatorName}.json`);
  if (!existsSync(pinPath)) {
    return null;
  }

  try {
    const raw = readFileSync(pinPath, 'utf-8');
    const pin = JSON.parse(raw) as Record<string, unknown>;
    pinCache.set(operatorName, pin);
    return pin;
  } catch {
    return null;
  }
}
