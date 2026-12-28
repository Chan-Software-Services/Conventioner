import {
  MessageChannel,
  receiveMessageOnPort,
  Worker,
  type MessagePort,
} from 'node:worker_threads';
import { mongoContainer } from './containerNames';
import type { Answer } from './mongoScript';
import type { Request, SessionData } from './mongoSession';

const MONGO_URI = 'mongodb://admin:secret@localhost:27017/conventioner?authSource=admin';

const START_MS = 60_000;

const SCRIPT_MS = 10_000;

interface Thread {
  worker: Worker;
  signal: Int32Array;
  replies: MessagePort;
}

let thread: Thread | null = null;

function sessionThread(): Thread {
  if (thread) return thread;
  const signal = new Int32Array(new SharedArrayBuffer(4));
  const { port1: replies, port2 } = new MessageChannel();
  const data: SessionData = {
    container: mongoContainer(),
    uri: MONGO_URI,
    startMs: START_MS,
    scriptMs: SCRIPT_MS,
    signal,
    replies: port2,
  };
  const worker = new Worker(new URL('./mongoSession.ts', import.meta.url), {
    workerData: data,
    transferList: [port2],
  });
  worker.unref();
  replies.unref();
  const started: Thread = { worker, signal, replies };
  const drop = () => {
    if (thread === started) thread = null;
  };
  worker.on('error', drop);
  worker.on('exit', drop);
  thread = started;
  return started;
}

export async function startMongoSession(): Promise<void> {
  const { worker } = sessionThread();
  const answer = await new Promise<Answer>((resolve) => {
    const died = (error: unknown) =>
      resolve({ ok: false, error: `the Mongo session thread died: ${String(error)}` });
    worker.once('message', resolve);
    worker.once('error', died);
    worker.once('exit', (code) => died(`exit ${code}`));
    worker.postMessage({ kind: 'start' } satisfies Request);
  });
  if (!answer.ok) throw new Error(`mongoEval: ${answer.error}`);
}

export function mongoEval(script: string): string {
  const { worker, signal, replies } = sessionThread();
  Atomics.store(signal, 0, 0);
  worker.postMessage({ kind: 'eval', script } satisfies Request);
  if (Atomics.wait(signal, 0, 0, START_MS + SCRIPT_MS + 5_000) === 'timed-out') {
    void worker.terminate();
    thread = null;
    throw new Error('mongoEval: the Mongo session thread did not answer');
  }
  const answer = receiveMessageOnPort(replies)?.message as Answer | undefined;
  if (!answer) throw new Error('mongoEval: the Mongo session thread answered nothing');
  if (!answer.ok)
    throw new Error(`mongoEval: ${answer.error}\nin the script: ${script.slice(0, 500)}`);
  return answer.output;
}
