import { RENDER_PROFILES } from '../../../src/core/renderProfiles.ts';
const native = Object.fromEntries(Object.entries(RENDER_PROFILES).filter(([, spec]) => !spec.approximated));
console.log(JSON.stringify(native, null, 2));
