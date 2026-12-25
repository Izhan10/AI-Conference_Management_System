export interface AnonymizedAuthorIdentity {
  name: string;
  email: string;
  affiliation: string;
  country: string;
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Removes author-identifying profile terms from reviewer-facing prose. */
export const redactAuthorInfo = (text: string, authors: AnonymizedAuthorIdentity[]): string => {
  if (!text) return text;
  let redacted = text;
  const terms = new Map<string, string>();

  for (const author of authors) {
    if (author.name.trim()) terms.set(author.name.trim(), '[Author withheld]');
    if (author.email.trim()) terms.set(author.email.trim(), '[Email withheld]');
    if (author.affiliation.trim()) terms.set(author.affiliation.trim(), '[Institution withheld]');
    if (author.country.trim()) terms.set(author.country.trim(), '[Country withheld]');
  }

  for (const [term, replacement] of [...terms].sort(([left], [right]) => right.length - left.length)) {
    redacted = redacted.replace(new RegExp(escapeRegExp(term), 'gi'), replacement);
  }

  return redacted.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[Email withheld]');
};
