import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { stack } from './stack';

export interface LockTiming {
  pollMs?: number;
  waitMs?: number;
}

const POLL_MS = 100;
const WAIT_MS = 60_000;
const OWNER = 'owner';

const key = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);

export function stackLocksDir(backend: string, dir: string = tmpdir()): string {
  return join(dir, `conventioner-e2e-locks-${key(backend)}`);
}

export function lockPath(backend: string, name: string, dir: string = tmpdir()): string {
  return join(stackLocksDir(backend, dir), key(name));
}

function ownerOf(path: string): string | null {
  try {
    return readFileSync(join(path, OWNER), 'utf8');
  } catch {
    return null;
  }
}

function holderRuns(owner: string): boolean {
  const pid = Number(owner.split(' ')[0]);
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function take(path: string, owner: string): boolean {
  const staging = `${path}.${randomBytes(8).toString('hex')}`;
  mkdirSync(staging);
  writeFileSync(join(staging, OWNER), owner);
  try {
    renameSync(staging, path);
    return true;
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOTEMPTY' || code === 'EEXIST') return false;
    throw error;
  }
}

function remove(path: string): void {
  const aside = `${path}.${randomBytes(8).toString('hex')}.gone`;
  try {
    renameSync(path, aside);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  rmSync(aside, { recursive: true, force: true });
}

function reap(path: string, judged: string): boolean {
  const reaping = `${path}.reap`;
  try {
    mkdirSync(reaping);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
  try {
    if (ownerOf(path) !== judged) return false;
    remove(path);
    return true;
  } finally {
    rmSync(reaping, { recursive: true, force: true });
  }
}

export async function withLock<T>(
  path: string,
  body: () => Promise<T>,
  { pollMs = POLL_MS, waitMs = WAIT_MS }: LockTiming = {},
): Promise<T> {
  mkdirSync(dirname(path), { recursive: true });
  const owner = `${process.pid} ${randomBytes(8).toString('hex')}`;
  const deadline = Date.now() + waitMs;
  while (!take(path, owner)) {
    const held = ownerOf(path);
    if (held !== null && !holderRuns(held) && reap(path, held)) continue;
    if (Date.now() > deadline) {
      throw new Error(
        `e2e: waited ${waitMs} ms for the lock ${path}, still held by ${held ?? 'another worker'}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  try {
    return await body();
  } finally {
    if (ownerOf(path) === owner) remove(path);
  }
}

function stackBackend(): string {
  return process.env.BACKEND_URL || stack().backendURL;
}

export function withStackLock<T>(name: string, body: () => Promise<T>): Promise<T> {
  return withLock(lockPath(stackBackend(), name), body);
}

export function clearStackLocks(dir: string = tmpdir()): void {
  rmSync(stackLocksDir(stackBackend(), dir), { recursive: true, force: true });
}
