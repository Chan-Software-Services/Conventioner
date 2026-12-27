import type { Box, PictureDifference } from './pictureDifference';

export function pictureChanged(
  file: string,
  { pixels, expectedSize, actualSize }: Omit<PictureDifference, 'box' | 'picture'>,
  box: Box,
): string {
  const resized =
    expectedSize.width !== actualSize.width || expectedSize.height !== actualSize.height
      ? ` It is now ${actualSize.width}x${actualSize.height}, ` +
        `it was ${expectedSize.width}x${expectedSize.height}.`
      : '';
  return (
    `${file} changed: ${pixels} pixels differ, between ${box.left},${box.top} and ` +
    `${box.right},${box.bottom}.${resized}`
  );
}
