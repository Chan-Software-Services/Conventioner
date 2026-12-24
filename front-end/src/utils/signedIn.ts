export function signedInEmail(): string | null {
  try {
    const parsed = JSON.parse(localStorage.getItem('user') || 'null') as unknown;
    const email = (parsed as { email?: unknown } | null)?.email ?? parsed;
    return typeof email === 'string' && email ? email : null;
  } catch {
    return null;
  }
}

export function rememberSignedIn(email: string): void {
  localStorage.setItem('user', JSON.stringify(email));
}
