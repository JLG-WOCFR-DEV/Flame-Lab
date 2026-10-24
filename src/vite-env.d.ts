/// <reference types="vite/client" />
/// <reference types="@webgpu/types" />
export {};
declare global {
  interface Window {
    readonly __FLAME_LAB_BUILD_IDENTITY__?: {
      readonly method: 'flame-lab-build-identity-v1';
      readonly sourceSha256: string;
      readonly recipeSha256: string;
      readonly buildId: string;
      readonly buildNonce: string;
    } | null;
    readonly flameLabDesktop?: {
      readonly isElectron: true;
      readonly platform: string;
      readonly arch: string;
      readonly versions: {
        readonly electron: string;
        readonly chromium: string;
        readonly node: string;
      };
      readonly onCommand: (
        listener: (command: string) => void,
      ) => () => void;
    };
  }
}
