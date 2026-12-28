import ts from 'typescript';

const RESULT = 'globalThis.__mongoEvalResult';

export function asLoadedFile(script: string): string {
  const source = ts.createSourceFile(
    'script.js',
    script,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.JS,
  );
  const last = source.statements.at(-1);
  if (!last || !ts.isExpressionStatement(last)) return `{\n${script}\n}\n`;
  const start = last.expression.getStart(source);
  const end = last.expression.end;
  return (
    `{\n${script.slice(0, start)}${RESULT} = (${script.slice(start, end)})` +
    `${script.slice(end)}\n}\n`
  );
}

export function sessionLoop(nonce: string): string {
  return `
const fs = require('fs');
const { StringDecoder } = require('string_decoder');
const decoder = new StringDecoder('utf8');
const chunk = Buffer.alloc(1 << 16);
const input = fs.openSync('/dev/stdin', 'r');
const file = '/tmp/mongo-eval-' + process.pid + '.js';
let pending = '';
function nextLine() {
  for (;;) {
    const at = pending.indexOf('\\n');
    if (at >= 0) {
      const line = pending.slice(0, at);
      pending = pending.slice(at + 1);
      return line;
    }
    const read = fs.readSync(input, chunk, 0, chunk.length, null);
    if (read === 0) return null;
    pending += decoder.write(chunk.subarray(0, read));
  }
}
print(${JSON.stringify(`${nonce} ready`)});
for (let line = nextLine(); line !== null; line = nextLine()) {
  fs.writeFileSync(file, JSON.parse(line).file);
  ${RESULT} = undefined;
  try {
    load(file);
    if (${RESULT} !== undefined) print(${RESULT});
    print(${JSON.stringify(`${nonce} ok`)});
  } catch (e) {
    print(${JSON.stringify(`${nonce} error `)} + JSON.stringify(String(e)));
  } finally {
    fs.rmSync(file, { force: true });
  }
}
`;
}

export type Answer = { ok: true; output: string } | { ok: false; error: string };

export function readAnswer(
  printed: string,
  nonce: string,
): { answer: Answer; rest: string } | null {
  const at = printed.indexOf(`${nonce} `);
  if (at < 0) return null;
  const lineEnd = printed.indexOf('\n', at);
  if (lineEnd < 0) return null;
  const output = printed.slice(0, at).trim();
  const ending = printed.slice(at + nonce.length + 1, lineEnd);
  const rest = printed.slice(lineEnd + 1);
  if (ending === 'ok' || ending === 'ready') return { answer: { ok: true, output }, rest };
  const error = ending.startsWith('error ') ? (JSON.parse(ending.slice(6)) as string) : ending;
  return { answer: { ok: false, error: output ? `${error}\n${output}` : error }, rest };
}
