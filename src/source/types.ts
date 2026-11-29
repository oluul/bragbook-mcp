/** Where library files come from. Paths are repository-relative and use "/". */
export interface Source {
  list(prefix: string): Promise<string[]>;
  read(path: string): Promise<string>;
}

/** No usable GitHub credentials, or GitHub rejected them. */
export class AuthError extends Error {
  override name = "AuthError";
}

/** The repository or file does not exist (or is not readable). */
export class NotFoundError extends Error {
  override name = "NotFoundError";
}
