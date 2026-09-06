'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const DESKTOP_COMMAND_CHANNEL = 'flame-lab:command';
const ALLOWED_DESKTOP_COMMANDS = new Set([
  'capture',
  'export-scene',
  'export-scene-fields',
  'look-60hz',
  'mode-creation',
  'mode-lab',
  'new-scene',
  'open-help',
  'open-palette',
  'reset-runtime',
  'restore-scene-local',
  'save-scene-local',
  'toggle-pause',
  'toggle-profiler',
]);

const desktopRuntime = Object.freeze({
  isElectron: true,
  platform: process.platform,
  arch: process.arch,
  versions: Object.freeze({
    electron: process.versions.electron,
    chromium: process.versions.chrome,
    node: process.versions.node,
  }),
  onCommand(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('Flame Lab desktop command listener must be a function.');
    }
    const handleCommand = (_event, command) => {
      if (ALLOWED_DESKTOP_COMMANDS.has(command)) listener(command);
    };
    ipcRenderer.on(DESKTOP_COMMAND_CHANNEL, handleCommand);
    return () => ipcRenderer.removeListener(DESKTOP_COMMAND_CHANNEL, handleCommand);
  },
});

contextBridge.exposeInMainWorld('flameLabDesktop', desktopRuntime);

window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.dataset.flameLabDesktop = 'true';
}, { once: true });
