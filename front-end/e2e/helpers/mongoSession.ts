import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { parentPort, workerData, type MessagePort } from 'node:worker_threads';
import type { Answer } from './mongoScript.ts';

export interface SessionData {
  container: string;
  uri: string;
  startMs: number;
  scriptMs: number;
  signal: Int32Array;
  replies: MessagePort;
}

export type Request = { kind: 'start' } | { kind: 'eval'; script: string };

const data = workerData as SessionData;

type Script = typeof import('./mongoScript.ts');

const loaded: Promise<Script | Answer> = import('./mongoScript.ts').catch(
  (error: unknown): Answer => ({
    ok: false,
    error: `the Mongo session thread could not load its modules: ${String(error)}`,
  }),
);

class Session {
  private readonly script: Script;
  private readonly nonce = randomUUID();
  private readonly child: ChildProcessWithoutNullStreams;
  private printed = '';
  private complaints = '';
  private waiting: ((answer: Answer) => void) | null = null;
  ended = false;

  constructor(script: Script) {
    this.script = script;
    this.child = spawn('docker', [
      'exec',
      '-i',
      data.container,
      'mongosh',
      data.uri,
      '--quiet',
      '--eval',
      script.sessionLoop(this.nonce),
    ]);
    this.child.stdout.setEncoding('utf-8');
    this.child.stderr.setEncoding('utf-8');
    this.child.stdout.on('data', (text: string) => {
      this.printed += text;
      this.answer();
    });
    this.child.stderr.on('data', (text: string) => {
      this.complaints = (this.complaints + text).slice(-2000);
    });
    this.child.stdin.on('error', (error) => this.end(`mongosh's stdin failed: ${error.message}`));
    this.child.on('error', (error) => this.end(`docker could not be run: ${error.message}`));
    this.child.on('exit', (code, signal) =>
      this.end(`mongosh ended (${signal ?? `exit ${code}`}): ${this.complaints.trim()}`),
    );
  }

  started(): Promise<Answer> {
    return this.next(data.startMs, 'start');
  }

  run(script: string): Promise<Answer> {
    this.child.stdin.write(`${JSON.stringify({ file: this.script.asLoadedFile(script) })}\n`);
    return this.next(data.scriptMs, 'run the script');
  }

  stop(): void {
    this.ended = true;
    this.child.kill();
  }

  private next(ms: number, what: string): Promise<Answer> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiting = null;
        this.stop();
        resolve({ ok: false, error: `mongosh did not ${what} within ${ms / 1000} s` });
      }, ms);
      this.waiting = (answer) => {
        clearTimeout(timer);
        this.waiting = null;
        resolve(answer);
      };
      this.answer();
    });
  }

  private answer(): void {
    if (!this.waiting) return;
    const read = this.script.readAnswer(this.printed, this.nonce);
    if (!read) return;
    this.printed = read.rest;
    this.waiting(read.answer);
  }

  private end(why: string): void {
    this.stop();
    this.waiting?.({ ok: false, error: why });
  }
}

let session: Session | null = null;

async function live(): Promise<Session | Answer> {
  if (session && !session.ended) return session;
  const script = await loaded;
  if ('ok' in script) return script;
  const fresh = new Session(script);
  const started = await fresh.started();
  if (!started.ok) {
    fresh.stop();
    return { ok: false, error: `the Mongo session did not start: ${started.error}` };
  }
  session = fresh;
  return fresh;
}

async function handle(request: Request): Promise<Answer> {
  const current = await live();
  if (!(current instanceof Session)) return current;
  return request.kind === 'start' ? { ok: true, output: '' } : current.run(request.script);
}

let queue: Promise<unknown> = Promise.resolve();

parentPort?.on('message', (request: Request) => {
  queue = queue.then(async () => {
    const answer = await handle(request).catch((error: unknown): Answer => ({
      ok: false,
      error: String(error),
    }));
    if (request.kind === 'start') {
      parentPort?.postMessage(answer);
      return;
    }
    data.replies.postMessage(answer);
    Atomics.store(data.signal, 0, 1);
    Atomics.notify(data.signal, 0);
  });
});
