import fs from 'fs';
import path from 'path';

export interface StackIdentity {
  slot: number | null;
  projectName: string;
  backendPort: number;
  frontendPort: number;
  mongoPort: number;
  backendContainerName: string;
  mongoContainerName: string;
  backendURL: string;
}

export function frontendURL(port: number): string {
  return `http://127.0.0.1:${port}`;
}

export function backendURL(port: number): string {
  return `https://127.0.0.1:${port}`;
}

function detectSlotFromCwd(): number | null {
  const cwd = process.cwd();
  const match = cwd.match(/\.treehouse\/[^/]+\/(\d+)\//);
  return match ? parseInt(match[1], 10) : null;
}

function worktreeIdentity(slot: number): StackIdentity {
  const offset = slot * 10;
  const projectName = `conventioner-${slot}`;
  return {
    slot,
    projectName,
    backendPort: 5001 + offset,
    frontendPort: 5173 + offset,
    mongoPort: 27017 + offset,
    backendContainerName: `${projectName}-backend`,
    mongoContainerName: `${projectName}-mongodb`,
    backendURL: backendURL(5001 + offset),
  };
}

function deriveProjectName(): string {
  if (process.env.COMPOSE_PROJECT_NAME) {
    return process.env.COMPOSE_PROJECT_NAME;
  }
  let dir = process.cwd();
  while (true) {
    if (fs.existsSync(path.join(dir, 'docker-compose.yml'))) {
      return path.basename(dir).toLowerCase();
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.basename(process.cwd()).toLowerCase();
}

function ciIdentity(): StackIdentity {
  const projectName = deriveProjectName();
  return {
    slot: null,
    projectName,
    backendPort: 5001,
    frontendPort: 5173,
    mongoPort: 27017,
    backendContainerName: `${projectName}-backend-1`,
    mongoContainerName: `${projectName}-mongodb-1`,
    backendURL: backendURL(5001),
  };
}

const FAIL_LOUD_MESSAGE =
  'E2E stack identity could not be determined - refusing to guess.\n' +
  'In a treehouse worktree, run tests via `scripts/th-compose.sh` which\n' +
  'exports TH_BACKEND_PORT, TH_FRONTEND_PORT, and COMPOSE_PROJECT_NAME.\n' +
  'Otherwise, set FRONTEND_PORT (e.g. 5173), BACKEND_URL (e.g.\n' +
  'https://127.0.0.1:5001) and E2E_BACKEND_CONTAINER /\n' +
  'E2E_MONGO_CONTAINER explicitly.\n' +
  'A silent fallback to the primary stack corrupts shared databases\n' +
  'and produces meaningless test results.';

export function detectStack(): StackIdentity {
  const thBackendPort = process.env.TH_BACKEND_PORT;
  const composeProject = process.env.COMPOSE_PROJECT_NAME;
  if (thBackendPort && composeProject) {
    const backendPort = parseInt(thBackendPort, 10);
    const frontendPort = parseInt(process.env.TH_FRONTEND_PORT ?? '', 10) || 0;
    const mongoPort = parseInt(process.env.TH_MONGO_PORT ?? '', 10) || 0;
    const slotMatch = composeProject.match(/^conventioner-(\d+)$/);
    const slot = slotMatch ? parseInt(slotMatch[1], 10) : null;
    const offset = slot !== null ? slot * 10 : backendPort - 5001;
    return {
      slot,
      projectName: composeProject,
      backendPort,
      frontendPort: frontendPort || 5173 + offset,
      mongoPort: mongoPort || 27017 + offset,
      backendContainerName: `${composeProject}-backend`,
      mongoContainerName: `${composeProject}-mongodb`,
      backendURL: backendURL(backendPort),
    };
  }

  const slot = detectSlotFromCwd();
  if (slot !== null) {
    return worktreeIdentity(slot);
  }

  if (process.env.CI) {
    return ciIdentity();
  }

  throw new Error(FAIL_LOUD_MESSAGE);
}

let _cached: StackIdentity | null = null;

export function stack(): StackIdentity {
  if (!_cached) {
    _cached = detectStack();
  }
  return _cached;
}
