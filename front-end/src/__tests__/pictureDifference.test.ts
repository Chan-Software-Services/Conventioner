import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

import { pictureChanged } from '../../e2e/helpers/pictureChanged';
import { pictureDifference } from '../../e2e/helpers/pictureDifference';

type Colour = [number, number, number, number];

const WHITE: Colour = [255, 255, 255, 255];
const BLACK: Colour = [0, 0, 0, 255];
const RED: Colour = [255, 0, 0, 255];
const PALE_GREY: Colour = [238, 238, 238, 255];

function picture(width: number, height: number, painted: Record<string, Colour> = {}): Buffer {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      png.data.set(painted[`${x},${y}`] ?? WHITE, (y * width + x) * 4);
    }
  }
  return PNG.sync.write(png);
}

function coloursOf(bytes: Buffer): Colour[][] {
  const { width, height, data } = PNG.sync.read(bytes);
  return Array.from({ length: height }, (_, y) =>
    Array.from(
      { length: width },
      (_, x) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)] as Colour,
    ),
  );
}

describe('pictureDifference', () => {
  it('counts no pixel between a picture and itself', () => {
    const drawn = picture(3, 2, { '1,1': BLACK });

    const difference = pictureDifference(drawn, drawn);

    expect(difference.pixels).toBe(0);
    expect(difference.box).toBeNull();
  });

  it.each([
    ['red', [254, 255, 255, 255]],
    ['green', [255, 254, 255, 255]],
    ['blue', [255, 255, 254, 255]],
    ['opacity', [255, 255, 255, 254]],
  ] satisfies [string, Colour][])('counts one pixel one step off in %s', (_, oneStepOff) => {
    const difference = pictureDifference(picture(3, 2), picture(3, 2, { '2,1': oneStepOff }));

    expect(difference.pixels).toBe(1);
    expect(difference.box).toEqual({ left: 2, top: 1, right: 2, bottom: 1 });
  });

  it('boxes every differing pixel', () => {
    const difference = pictureDifference(
      picture(6, 5),
      picture(6, 5, { '4,1': BLACK, '1,3': BLACK, '2,2': BLACK }),
    );

    expect(difference.pixels).toBe(3);
    expect(difference.box).toEqual({ left: 1, top: 1, right: 4, bottom: 3 });
  });

  it('counts each pixel only one of two sizes has', () => {
    const difference = pictureDifference(picture(3, 2), picture(2, 3));

    expect(difference.pixels).toBe(4);
    expect(difference.box).toEqual({ left: 0, top: 0, right: 2, bottom: 2 });
    expect(difference.expectedSize).toEqual({ width: 3, height: 2 });
    expect(difference.actualSize).toEqual({ width: 2, height: 3 });
  });

  it('draws what differs in red on pale grey, over both sizes', () => {
    const difference = pictureDifference(picture(2, 1), picture(1, 2, { '0,0': BLACK }));

    expect(coloursOf(difference.picture)).toEqual([
      [RED, RED],
      [RED, PALE_GREY],
    ]);
  });
});

describe('pictureChanged', () => {
  const box = { left: 1, top: 2, right: 3, bottom: 4 };
  const size = { width: 1920, height: 1080 };

  it('names the file, how many pixels differ and the box they lie in', () => {
    const difference = { pixels: 12, expectedSize: size, actualSize: size };

    expect(pictureChanged('markets-1920.png', difference, box)).toBe(
      'markets-1920.png changed: 12 pixels differ, between 1,2 and 3,4.',
    );
  });

  it('gives both sizes of a picture that was resized', () => {
    const actualSize = { width: 1920, height: 1200 };
    const difference = { pixels: 12, expectedSize: size, actualSize };

    expect(pictureChanged('markets-1920.png', difference, box)).toBe(
      'markets-1920.png changed: 12 pixels differ, between 1,2 and 3,4. ' +
        'It is now 1920x1200, it was 1920x1080.',
    );
  });
});
