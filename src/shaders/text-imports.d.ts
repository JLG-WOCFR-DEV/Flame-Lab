// Vite lowers these imports to string modules before serving browser code.
declare module '*.wgsl' with { type: 'text' } {
  const source: string;
  export default source;
}
