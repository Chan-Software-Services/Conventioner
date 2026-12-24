import { answerMessage, isRequestFailure } from '@/utils/api';

export function filenameFrom(header: string | undefined, fallback: string): string {
  const match = header?.match(/filename="?([^";]+)"?/i);
  return match?.[1] ?? fallback;
}

export async function downloadErrorMessage(err: unknown, fallback: string): Promise<string> {
  if (!isRequestFailure(err)) return fallback;
  const response = err.response;
  if (!response) return answerMessage(undefined, fallback);
  let data: unknown = response.data;
  if (data instanceof Blob) {
    try {
      data = JSON.parse(await data.text());
    } catch {
      data = undefined;
    }
  }
  return answerMessage({ status: response.status, data }, fallback);
}

export function saveCsv(
  response: { data: BlobPart; headers: unknown },
  fallbackName: string,
): void {
  const filename = filenameFrom(
    (response.headers as Record<string, string | undefined>)['content-disposition'],
    fallbackName,
  );
  saveFile(new Blob([response.data], { type: 'text/csv;charset=utf-8' }), filename);
}

export function saveFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
