declare module 'virtual:flame-lab-build-identity' {
  const identity: {
    readonly method: 'flame-lab-build-identity-v1';
    readonly sourceSha256: string;
    readonly recipeSha256: string;
    readonly buildId: string;
    readonly buildNonce: string;
  } | null;
  export default identity;
}
