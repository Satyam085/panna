// The slice of tesseract.js-core's Emscripten module that panna uses.
declare module 'tesseract.js-core/tesseract-core-simd-lstm.js' {
  interface TessApi {
    Init(datapath: string, langs: string, oem: number): number;
    SetVariable(name: string, value: string): boolean;
    SetImage(ptr: number, width: number, height: number, bytesPerPixel: number, bytesPerLine: number): void;
    SetSourceResolution(ppi: number): void;
    FindLines(): number;
    GetGradient(): number;
    Recognize(monitor: null): number;
    GetUTF8Text(): string;
    MeanTextConf(): number;
    Clear(): void;
    End(): void;
  }
  interface TessRenderer {
    BeginDocument(title: string): boolean;
    AddImage(api: TessApi): boolean;
    EndDocument(): boolean;
  }
  export interface TessModule {
    FS: { writeFile(path: string, data: Uint8Array): void; readFile(path: string): Uint8Array; unlink(path: string): void };
    HEAPU8: Uint8Array;
    _malloc(bytes: number): number;
    _free(ptr: number): void;
    destroy(obj: unknown): void;
    TessBaseAPI: new () => TessApi;
    TessPDFRenderer: new (outputBase: string, datadir: string, textOnly: boolean) => TessRenderer;
  }
  const create: (module: {
    instantiateWasm(imports: WebAssembly.Imports, ok: (i: WebAssembly.Instance, m: WebAssembly.Module) => void): object;
  }) => Promise<TessModule>;
  export default create;
}
