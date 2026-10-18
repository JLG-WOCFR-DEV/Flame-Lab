export const MAX_DEEP_LINK_LENGTH = 16_384;

/** Validate only the URL envelope. C6 alone decodes and admits the scene in the studio. */
export function parseDeepLinkUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length > MAX_DEEP_LINK_LENGTH) return null;
  // Match the original spelling: URL parsing would normalise dot paths and whitespace.
  const match = /^flame-lab:\/\/app\/(?:index\.html)?(#flame-core-v1=[A-Za-z0-9_-]+)$/.exec(rawUrl);
  // JS "$" also matches before a final newline, which must not be accepted.
  if (!match || match[0] !== rawUrl) return null;
  return `flame-lab://app/index.html${match[1]}`;
}
