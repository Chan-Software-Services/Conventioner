import { runBackendScript } from './backendScript';

const CREATED_MARKER = 'Successfully created test user';
const ALREADY_EXISTS_MARKER = 'already exists';

const EMAIL_TAKEN_MEANWHILE =
  /E11000 duplicate key error collection: \S+\.users index: user_email /;

function emailTakenMeanwhile(error: unknown): boolean {
  const { stderr, message } = error as { stderr?: unknown; message?: unknown };
  return [stderr, message].some(
    (text) => typeof text === 'string' && EMAIL_TAKEN_MEANWHILE.test(text),
  );
}

export function ensureVerifiedUser(email: string, password: string): void {
  let output: string;
  try {
    output = runBackendScript('create_test_user.py', email, password);
  } catch (error) {
    if (!emailTakenMeanwhile(error)) throw error;
    output = runBackendScript('create_test_user.py', email, password);
  }

  if (!output.includes(CREATED_MARKER) && !output.includes(ALREADY_EXISTS_MARKER)) {
    throw new Error(
      `create_test_user.py did not confirm a verified user for ${email}.\n` + `Output:\n${output}`,
    );
  }
}
