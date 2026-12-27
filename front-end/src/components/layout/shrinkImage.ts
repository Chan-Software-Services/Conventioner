export const MAX_UPLOAD_BYTES = 4_000_000;
const MAX_SIDE_PX = 8_000;
const MIN_SIDE_PX = 500;
const QUALITIES = [0.9, 0.8];
const STEP = 0.8;

export interface OpenedImage {
  width: number;
  height: number;
  encode(width: number, height: number, quality: number): Promise<Blob>;
  close(): void;
}

export type ImageCodec = (file: Blob) => Promise<OpenedImage>;

export class ImageTooLarge extends Error {}

const browserCodec: ImageCodec = async (file) => {
  const bitmap = await createImageBitmap(file);
  return {
    width: bitmap.width,
    height: bitmap.height,
    encode(width, height, quality) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) return Promise.reject(new Error('No 2D canvas'));
      context.drawImage(bitmap, 0, 0, width, height);
      return new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('Not encoded'))),
          'image/webp',
          quality,
        ),
      );
    },
    close: () => bitmap.close(),
  };
};

const EXTENSIONS: Record<string, string> = {
  'image/webp': 'webp',
  'image/png': 'png',
  'image/jpeg': 'jpg',
};

function renamed(name: string, type: string): string {
  const stem = name.replace(/\.[^.]*$/, '') || 'floorplan';
  return `${stem}.${EXTENSIONS[type] ?? 'img'}`;
}

export async function shrinkToUpload(file: File, open: ImageCodec = browserCodec): Promise<File> {
  if (file.size <= MAX_UPLOAD_BYTES) return file;
  const image = await open(file);
  try {
    const fit = Math.min(1, MAX_SIDE_PX / Math.max(image.width, image.height));
    let width = Math.round(image.width * fit);
    let height = Math.round(image.height * fit);
    for (const quality of QUALITIES) {
      const blob = await image.encode(width, height, quality);
      if (blob.size < MAX_UPLOAD_BYTES) return asFile(blob, file.name);
    }
    while (Math.min(width, height) * STEP >= MIN_SIDE_PX) {
      width = Math.round(width * STEP);
      height = Math.round(height * STEP);
      const blob = await image.encode(width, height, QUALITIES[QUALITIES.length - 1]);
      if (blob.size < MAX_UPLOAD_BYTES) return asFile(blob, file.name);
    }
    throw new ImageTooLarge();
  } finally {
    image.close();
  }
}

function asFile(blob: Blob, name: string): File {
  const file = new File([blob], renamed(name, blob.type), { type: blob.type });
  if (file.size !== blob.size) Object.defineProperty(file, 'size', { value: blob.size });
  return file;
}
