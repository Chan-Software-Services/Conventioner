import { execFileSync } from 'node:child_process';
import { backendContainer } from './containerNames';

export function runBackendScript(script: string, ...args: string[]): string {
  return execFileSync('docker', ['exec', backendContainer(), 'python', `/app/${script}`, ...args], {
    encoding: 'utf-8',
    timeout: 60_000,
  });
}
