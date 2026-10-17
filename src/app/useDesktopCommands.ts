import { useEffect, useRef } from 'react';

/** Commands the Electron studio menu sends (see electron/main.mjs studioMenuTemplate). */
export type StudioDesktopCommand = 'capture' | 'new-scene' | 'reset-runtime' | 'toggle-pause';

type DesktopBridge = { onCommand?: (listener: (command: string) => void) => () => void };

const STUDIO_COMMANDS = new Set<string>(['capture', 'new-scene', 'reset-runtime', 'toggle-pause']);

/**
 * Subscribe the studio to desktop menu commands. No-op in the browser. The
 * latest handlers are read through a ref so the IPC listener is registered
 * once per mount; unknown or legacy-only commands are ignored.
 */
export function useDesktopCommands(handlers: Record<StudioDesktopCommand, () => void>): void {
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    const bridge = (window as unknown as { flameLabDesktop?: DesktopBridge }).flameLabDesktop;
    if (!bridge?.onCommand) return undefined;
    return bridge.onCommand((command) => {
      if (STUDIO_COMMANDS.has(command)) latest.current[command as StudioDesktopCommand]();
    });
  }, []);
}
