export type Tool = 'select' | 'add' | 'row' | 'fill' | 'zone';

export type AddingTool = 'add' | 'row' | 'fill';

export const ADDING_TOOLS: readonly Tool[] = ['add', 'row', 'fill'];

export const isAdding = (tool: Tool): tool is AddingTool => ADDING_TOOLS.includes(tool);

export const TOOL_NAMES: Record<Tool, string> = {
  select: 'Select',
  add: 'Add table',
  row: 'Row of tables',
  fill: 'Fill an area',
  zone: 'No-table zone',
};

export const TOOL_KEYS: Record<string, Tool> = {
  v: 'select',
  t: 'add',
  w: 'row',
  a: 'fill',
  z: 'zone',
};
