import { mkdir } from 'node:fs/promises';
const directory = new URL('../../../artifacts/liquids/', import.meta.url);
await mkdir(directory, { recursive: true });
export const artifactPath = name => new URL(name, directory);
