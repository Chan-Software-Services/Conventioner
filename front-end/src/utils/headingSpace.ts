const THE_HEADING_FACE = "400 16px 'Merge One'";

export async function loadTheHeadingSpace(): Promise<void> {
  await document.fonts?.load(THE_HEADING_FACE, ' ').catch(() => undefined);
}
