export const MAX_DEEP_LINK_LENGTH = 16_384;

// The main process stays JavaScript-only. The deep-link tests compare these with
// STUDIO_SCENES, PRESETS, GRID_TIERS, AMBIENCES and WEATHERS; key order defines the canonical query.
// C204: the fire on screen (welcomeFire.ts) and the ambience (ambienceLink.ts) are named by shared links.
export const DEEP_LINK_QUERY_VALUES = Object.freeze({
  scene: Object.freeze(['piece', 'bougie', 'arbre', 'ruine']),
  preset: Object.freeze(['bougie', 'bois', 'torche', 'brasier', 'lance', 'fumee', 'cabane', 'festival', 'couloir', 'arene', 'tornade', 'chalumeau', 'explosion', 'jet']),
  tier: Object.freeze(['S', 'M', 'L', 'XL']),
  foyer: Object.freeze(['buches', 'buches-froid']),
  decor: Object.freeze(['studio', 'clairiere', 'plaine', 'carriere', 'lune', 'forge', 'mouille']),
  meteo: Object.freeze(['pluie', 'neige']),
  objectif: Object.freeze(['off']),
  fumee: Object.freeze(['on', 'off']),
  nappes: Object.freeze(['on', 'off']),
});

/** Validate only the URL envelope. C6 alone decodes and admits the scene in the studio. */
export function parseDeepLinkUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length > MAX_DEEP_LINK_LENGTH) return null;
  // Match the original spelling: URL parsing would normalise dot paths and whitespace.
  // Query spelling is literal too: no percent escapes, plus signs or empty query.
  const match = /^flame-lab:\/\/app\/(?:index\.html)?(?:\?([A-Za-z0-9=&-]+))?(#flame-core-v1=[A-Za-z0-9_-]+)$/.exec(rawUrl);
  // JS "$" also matches before a final newline, which must not be accepted.
  if (!match || match[0] !== rawUrl) return null;

  const parameters = new Map();
  if (match[1] !== undefined) {
    for (const parameter of match[1].split('&')) {
      const [key, value, extra] = parameter.split('=');
      if (!Object.hasOwn(DEEP_LINK_QUERY_VALUES, key) || extra !== undefined
        || parameters.has(key) || !DEEP_LINK_QUERY_VALUES[key].includes(value)) return null;
      parameters.set(key, value);
    }
  }
  const query = Object.keys(DEEP_LINK_QUERY_VALUES)
    .filter((key) => parameters.has(key))
    .map((key) => `${key}=${parameters.get(key)}`)
    .join('&');
  const target = `flame-lab://app/index.html${query ? `?${query}` : ''}${match[2]}`;
  // The expanded /index.html alias must remain admissible on in-page reload too.
  return target.length <= MAX_DEEP_LINK_LENGTH ? target : null;
}
