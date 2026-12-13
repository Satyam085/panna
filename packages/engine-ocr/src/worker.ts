// OCR engine: Tesseract 5 (tesseract.js-core, Apache-2.0) as WASM, LSTM-only with SIMD.
// Its WASM and language data come from the verified `ocr` engine pack, never from a CDN.
import { type EngineManifest, engineResponse, findFile } from '@panna/tool-sdk';
import * as Comlink from 'comlink';
import create, { type TessModule } from 'tesseract.js-core/tesseract-core-simd-lstm.js';

export type Lang = 'eng' | 'guj' | 'hin';
export interface ReadOptions {
  langs: Lang[];
  dpi: number;
  /** straighten skewed scans before reading */
  deskew: boolean;
  /** also build a text-only pdf page to lay over the original */
  pdf: boolean;
}

let manifest: EngineManifest;
let tess: Promise<TessModule> | undefined;
const have = new Set<Lang>();
let api: InstanceType<TessModule['TessBaseAPI']> | undefined;
let apiLangs = '';

// ponytail: SIMD build only (every browser since 2023: Chrome 91, Firefox 89, Safari 16.4); add the
// plain build to the pack if older Safari matters.
function core() {
  tess ??= new Promise<TessModule>((resolve, reject) => {
    create({
      instantiateWasm(imports, ok) {
        engineResponse(findFile(manifest, 'ocr', 'tesseract-core-simd-lstm.wasm'))
          .then((r) => WebAssembly.instantiateStreaming(r, imports))
          .then((x) => ok(x.instance, x.module), reject);
        return {};
      },
    }).then(resolve, reject);
  }).catch((e) => {
    tess = undefined;
    throw e;
  });
  return tess;
}

async function ready(langs: Lang[]) {
  const t = await core();
  for (const l of langs) {
    if (have.has(l)) continue;
    const r = await engineResponse(findFile(manifest, 'ocr', `${l}.traineddata.gz`));
    const gz = (r.body as ReadableStream<BufferSource>).pipeThrough(new DecompressionStream('gzip'));
    t.FS.writeFile(`/${l}.traineddata`, new Uint8Array(await new Response(gz).arrayBuffer()));
    have.add(l);
  }
  // the first language leads; scripts other than latin go first so english words don't win ties
  const key = langs.toSorted((a, b) => Number(a === 'eng') - Number(b === 'eng')).join('+');
  if (!api || key !== apiLangs) {
    if (api) {
      api.End();
      t.destroy(api);
    }
    api = new t.TessBaseAPI();
    if (api.Init('/', key, 1) !== 0) throw new Error(`couldn't start text recognition for ${key}`);
    api.SetVariable('tessedit_pageseg_mode', '3'); // full automatic layout
    apiLangs = key;
  }
  return { t, api };
}

const grey = ({ data, width, height }: ImageData) => {
  const g = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = ((data[j] ?? 0) * 77 + (data[j + 1] ?? 0) * 150 + (data[j + 2] ?? 0) * 29) >> 8;
  return g;
};

/** Turn an image clockwise by `angle` radians about its centre, same size, white corners. */
function turned(img: ImageData, angle: number) {
  const src = new OffscreenCanvas(img.width, img.height);
  (src.getContext('2d') as OffscreenCanvasRenderingContext2D).putImageData(img, 0, 0);
  const c = new OffscreenCanvas(img.width, img.height).getContext('2d') as OffscreenCanvasRenderingContext2D;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, img.width, img.height);
  c.translate(img.width / 2, img.height / 2);
  c.rotate(angle);
  c.drawImage(src, -img.width / 2, -img.height / 2);
  return c.getImageData(0, 0, img.width, img.height);
}

const api_ = {
  /** Load the wasm and languages ahead of the first page. */
  async warm(langs: Lang[]) {
    await ready(langs);
  },

  /** Read one page image. Returns its text and, if asked, a text-only pdf page of the same size. */
  async read(img: ImageData, o: ReadOptions) {
    const { t, api } = await ready(o.langs);
    const set = (im: ImageData) => {
      const px = grey(im);
      const ptr = t._malloc(px.length);
      t.HEAPU8.set(px, ptr);
      api.SetImage(ptr, im.width, im.height, 1, im.width); // tesseract copies the pixels
      t._free(ptr);
      api.SetSourceResolution(o.dpi);
    };
    set(img);
    let angle = 0;
    if (o.deskew) {
      api.FindLines();
      const g = api.GetGradient(); // slope of the text lines; tesseract's y axis points up
      // ponytail: under ~0.3° is left alone, over ~11° is likely a sideways page or a misread, not skew
      if (Math.abs(g) >= 0.005 && Math.abs(g) < 0.2) {
        angle = g;
        set(turned(img, angle));
      }
    }
    api.Recognize(null);
    const text = api.GetUTF8Text();
    const conf = api.MeanTextConf();
    let pdf: Uint8Array | null = null;
    if (o.pdf) {
      const r = new t.TessPDFRenderer('/layer', '/', true);
      r.BeginDocument('');
      r.AddImage(api);
      r.EndDocument();
      t.destroy(r);
      pdf = t.FS.readFile('/layer.pdf');
      t.FS.unlink('/layer.pdf');
    }
    api.Clear();
    return Comlink.transfer({ text, conf, angle, pdf }, pdf ? [pdf.buffer] : []);
  },
};
export type OcrApi = typeof api_;

export function start(m: EngineManifest) {
  manifest = m;
  Comlink.expose(api_);
}
