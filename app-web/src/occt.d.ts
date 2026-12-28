declare module 'occt-import-js' {
  const factory: (overrides?: Record<string, unknown>) => Promise<{
    ReadStepFile: (buf: Uint8Array, params: unknown) => {
      success: boolean; root?: { name: string };
      meshes: { name: string; attributes: { position: { array: number[] } }; index: { array: number[] } }[];
    };
  }>;
  export default factory;
}
declare module '*.wasm?url' { const url: string; export default url; }
