import { mongoEval } from './mongo';

export function deleteUser(email: string): void {
  mongoEval(`db.users.deleteOne(${JSON.stringify({ email })})`);
}
