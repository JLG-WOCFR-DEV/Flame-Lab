/**
 * The shared GPU lock (scripts/refonte/flame-server-guard.mjs) answers the probe of
 * every waiting campaign on a socket that has no 'error' listener. A probe that times
 * out or dies resets its connection, and the unhandled ECONNRESET then kills the lock
 * holder in the middle of its campaign (seen on 26 November 2026: four lots waiting,
 * load average 10, Portly server left running). The campaigns of this folder call
 * this once: that one error is logged and ignored, anything else still ends the process.
 */
let installed = false;
export function tolerateLockProbes() {
  if (installed) return;
  installed = true;
  process.on('uncaughtException', (error) => {
    if ((error?.code === 'ECONNRESET' || error?.code === 'EPIPE') && typeof error.syscall === 'string') {
      console.warn(`[verrou] sonde de verrou interrompue (${error.code}), ignorée.`);
      return;
    }
    console.error(error);
    process.exit(1);
  });
}
