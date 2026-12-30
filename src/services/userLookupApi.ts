import { apiRequest } from './api';

export interface RegisteredCoAuthorLookup {
  registered: boolean;
  name: string;
  affiliation: string;
  country: string;
}

/** Exact e-mail lookup used by the co-author forms. */
export const lookupRegisteredCoAuthor = (
  email: string
): Promise<RegisteredCoAuthorLookup> =>
  apiRequest<RegisteredCoAuthorLookup>(
    `/users/co-author-lookup?email=${encodeURIComponent(email.trim().toLowerCase())}`,
    { method: 'GET' }
  );
