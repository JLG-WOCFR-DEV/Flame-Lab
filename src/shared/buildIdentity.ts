import identity from 'virtual:flame-lab-build-identity';

/** Build-time value. No fetch, GPU work or mutable React state at startup. */
export function installBuildIdentity(): void {
  Object.defineProperty(window, '__FLAME_LAB_BUILD_IDENTITY__', {
    value: identity === null ? null : Object.freeze({ ...identity }),
    writable: false,
    configurable: false,
  });
}
