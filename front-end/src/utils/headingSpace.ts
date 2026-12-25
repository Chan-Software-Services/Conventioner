const A_SPACE = 0x20;
const A_LETTER = 0x41;

function admits(unicodeRange: string, codePoint: number): boolean {
  return unicodeRange.split(',').some((part) => {
    const [from, to = from] = part.trim().replace(/^U\+/i, '').split('-');
    return codePoint >= parseInt(from, 16) && codePoint <= parseInt(to, 16);
  });
}

function isKeptForASpace(face: FontFace): boolean {
  return admits(face.unicodeRange, A_SPACE) && !admits(face.unicodeRange, A_LETTER);
}

export async function loadTheHeadingSpace(): Promise<void> {
  const faces = Array.from(document.fonts ?? []).filter(isKeptForASpace);
  await Promise.all(faces.map((face) => face.load().catch(() => undefined)));
}
