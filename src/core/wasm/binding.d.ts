declare module 'virtual:flame-wasm' {
  export function loadWasm(): Promise<import('./bindings.ts').Bindings>;
}
