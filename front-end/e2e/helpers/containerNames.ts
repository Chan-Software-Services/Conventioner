import { stack } from './stack';

export function mongoContainer(): string {
  return process.env.E2E_MONGO_CONTAINER || stack().mongoContainerName;
}

export function backendContainer(): string {
  return process.env.E2E_BACKEND_CONTAINER || stack().backendContainerName;
}
