export interface QuestionRow {
  id: number;
  keyTouched: boolean;
}

let lastId = 0;

export function newRow(keyTouched: boolean): QuestionRow {
  return { id: ++lastId, keyTouched };
}
