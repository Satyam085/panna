// Generates the test corpus (plan §9) into tests/corpus/out/. Everything is synthetic: no
// copyrighted or personal documents. Raster inputs (scans, photos) are rendered with headless
// Chromium so Gujarati/Devanagari shaping comes from the system Noto fonts.
//   node tests/corpus/generate.ts          # everything except the 300 MB file
//   node tests/corpus/generate.ts --huge   # also huge-images.pdf
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import {
  concatTransformationMatrix,
  degrees,
  drawObject,
  PDFDocument,
  PDFName,
  PDFString,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  StandardFonts,
} from 'pdf-lib';

export const OUT = join(import.meta.dirname, 'out');
export const PASSWORD = { user: 'panna-user', owner: 'panna-owner' };

const A4: [number, number] = [595.28, 841.89];
const write = (name: string, data: Uint8Array) => {
  writeFileSync(join(OUT, name), data);
  console.log(`${name.padEnd(28)} ${(data.length / 1024).toFixed(0).padStart(8)} KB`);
};

async function textDoc(pages: number, label = 'panna corpus') {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const p = doc.addPage(A4);
    p.drawText(`${label} page ${i}`, { x: 60, y: 760, size: 24, font });
    p.drawText(`the quick brown fox jumps over the lazy dog ${i}`, { x: 60, y: 720, size: 12, font });
  }
  return doc;
}

/** Render HTML to an image with Chromium. */
async function shot(page: Page, html: string, w: number, h: number, type: 'png' | 'jpeg' = 'png', quality = 85) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<style>*{margin:0}body{width:${w}px;height:${h}px;overflow:hidden}</style>${html}`);
  await page.evaluate(() => document.fonts.ready);
  return new Uint8Array(await page.screenshot({ type, ...(type === 'jpeg' ? { quality } : {}) }));
}

/** Insert an EXIF APP1 segment with just an Orientation tag after the JPEG's SOI marker. */
export function withOrientation(jpeg: Uint8Array, orientation: number): Uint8Array {
  // Exif\0\0 + TIFF header (big endian) + IFD0 with one entry (0x0112, SHORT, 1, value)
  const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = body.length + 2;
  const app1 = [0xff, 0xe1, len >> 8, len & 255, ...body];
  return new Uint8Array([...jpeg.subarray(0, 2), ...app1, ...jpeg.subarray(2)]);
}

const SCAN_TEXT = {
  eng: ['Invoice number 4471', 'Thank you for your business', 'Total due: 12,480 rupees'],
  guj: ['નમસ્તે ગુજરાત', 'આ એક પરીક્ષણ દસ્તાવેજ છે', 'અમદાવાદ શહેર'],
  hin: ['नमस्ते भारत', 'यह एक परीक्षण दस्तावेज़ है', 'नई दिल्ली शहर'],
} as const;

async function scanned(page: Page, lang: keyof typeof SCAN_TEXT) {
  const font = lang === 'guj' ? 'Noto Sans Gujarati' : lang === 'hin' ? 'Noto Sans Devanagari' : 'Noto Sans, sans-serif';
  // 300 dpi A4 page like a phone scanner app makes: paper texture, slight skew, jpeg quality 92
  const html = `<div style="width:2480px;height:3508px;background:#f4f1ea;position:relative">
    <svg width="2480" height="3508" style="position:absolute;inset:0;opacity:.35"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="3" seed="7"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>
    <div style="position:absolute;left:300px;top:440px;transform:rotate(1.5deg);transform-origin:0 0;font:500 128px '${font}';color:#1a1a1a;line-height:1.9">
      ${SCAN_TEXT[lang].map((l) => `<div>${l}</div>`).join('')}
    </div></div>`;
  const jpg = await shot(page, html, 2480, 3508, 'jpeg', 92);
  const doc = await PDFDocument.create();
  const img = await doc.embedJpg(jpg);
  doc.addPage(A4).drawImage(img, { x: 0, y: 0, width: A4[0], height: A4[1] });
  return doc.save();
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const huge = process.argv.includes('--huge');

  write('simple.pdf', await (await textDoc(3)).save());
  write('long-520.pdf', await (await textDoc(520, 'long')).save({ useObjectStreams: true }));

  // two more small inputs for merge tests
  write('merge-a.pdf', await (await textDoc(2, 'alpha')).save());
  write('merge-b.pdf', await (await textDoc(3, 'bravo')).save());

  // mixed sizes and rotations: "TOP-LEFT" marks the visual top-left of each page
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    const specs: [[number, number], number][] = [
      [A4, 0],
      [[792, 612], 0],
      [A4, 90],
      [[420, 595], 180],
      [[500, 500], 270],
    ];
    for (const [i, [size, rot]] of specs.entries()) {
      const p = doc.addPage(size);
      p.drawText(`page ${i + 1} rotate ${rot}`, { x: 40, y: size[1] - 60, size: 18, font });
      p.drawRectangle({ x: 20, y: 20, width: size[0] - 40, height: size[1] - 40, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 2 });
      p.setRotation(degrees(rot));
    }
    write('mixed.pdf', await doc.save());
  }

  // AcroForm with filled fields
  {
    const doc = await textDoc(1, 'form');
    const form = doc.getForm();
    const page = doc.getPage(0);
    const name = form.createTextField('applicant.name');
    name.setText('asha patel');
    name.addToPage(page, { x: 60, y: 600, width: 240, height: 24 });
    const city = form.createTextField('applicant.city');
    city.addToPage(page, { x: 60, y: 560, width: 240, height: 24 });
    const agree = form.createCheckBox('agree');
    agree.check();
    agree.addToPage(page, { x: 60, y: 520, width: 16, height: 16 });
    const plan = form.createDropdown('plan');
    plan.addOptions(['basic', 'pro', 'team']);
    plan.select('pro');
    plan.addToPage(page, { x: 60, y: 480, width: 160, height: 24 });
    const size = form.createRadioGroup('size');
    size.addOptionToPage('small', page, { x: 60, y: 440, width: 16, height: 16 });
    size.addOptionToPage('large', page, { x: 100, y: 440, width: 16, height: 16 });
    size.select('large');
    write('form.pdf', await doc.save());
  }

  // XFA form: AcroForm with an /XFA packet and no fields (we expect a graceful message)
  {
    const doc = await textDoc(1, 'xfa');
    const xdp = doc.context.stream('<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/"><template/></xdp:xdp>');
    const acro = doc.context.obj({ Fields: [], XFA: doc.context.register(xdp) });
    doc.catalog.set(PDFName.of('AcroForm'), doc.context.register(acro));
    write('xfa.pdf', await doc.save());
  }

  // encryption
  {
    const doc = await textDoc(2, 'secret');
    doc.encrypt({
      userPassword: PASSWORD.user,
      ownerPassword: PASSWORD.owner,
      permissions: { printing: 'highResolution', copying: false, modifying: false },
    });
    write('encrypted-aes256.pdf', await doc.save());
    const own = await textDoc(2, 'owner only');
    own.encrypt({ ownerPassword: PASSWORD.owner, permissions: { printing: false, copying: false, modifying: false } });
    write('owner-only.pdf', await own.save());
  }

  // JavaScript, attachments, XMP and document info: everything scrub should remove (except attachments)
  {
    const doc = await textDoc(1, 'scripted');
    doc.setAuthor('secret author');
    doc.setCreator('corpus generator');
    doc.setProducer('corpus producer');
    doc.setTitle('scripted doc');
    doc.setKeywords(['internal', 'draft']);
    doc.addJavaScript('hello', 'app.alert("hello from the corpus");');
    doc.catalog.set(PDFName.of('OpenAction'), doc.context.obj({ S: 'JavaScript', JS: PDFString.of('app.alert("open");') }));
    await doc.attach(new TextEncoder().encode('attached notes'), 'notes.txt', { mimeType: 'text/plain', description: 'notes' });
    const xmp = doc.context.stream(
      '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></x:xmpmeta>',
      {
        Type: 'Metadata',
        Subtype: 'XML',
      },
    );
    doc.catalog.set(PDFName.of('Metadata'), doc.context.register(xmp));
    write('js-attach.pdf', await doc.save());
  }

  // corrupted xref: the startxref offset points into the middle of nowhere
  {
    const bytes = await (await textDoc(2, 'corrupt')).save({ useObjectStreams: false });
    const s = new TextDecoder('latin1').decode(bytes);
    const broken = s.replace(/startxref\s+(\d+)/, (_m, n: string) => `startxref\n${Number(n) - 37}`);
    write(
      'corrupt-xref.pdf',
      Uint8Array.from(broken, (c) => c.charCodeAt(0)),
    );
  }

  // incremental update: a second revision changes the title and adds a page label object
  {
    const base = await (await textDoc(1, 'incremental')).save({ useObjectStreams: false });
    const s = new TextDecoder('latin1').decode(base);
    const size = Number(/\/Size (\d+)/.exec(s)?.[1]);
    const root = /\/Root (\d+ \d+ R)/.exec(s)?.[1];
    const prev = Number(/startxref\s+(\d+)/.exec(s)?.[1]);
    const obj = `${size} 0 obj\n<< /Title (revision two) /Producer (corpus) >>\nendobj\n`;
    const objAt = base.length;
    const xrefAt = objAt + obj.length;
    const tail = `${obj}xref\n${size} 1\n${String(objAt).padStart(10, '0')} 00000 n \ntrailer\n<< /Size ${size + 1} /Root ${root} /Info ${size} 0 R /Prev ${prev} >>\nstartxref\n${xrefAt}\n%%EOF\n`;
    write('incremental.pdf', new Uint8Array([...base, ...Uint8Array.from(tail, (c) => c.charCodeAt(0))]));
  }

  // PDF 2.0 header
  {
    const bytes = await (await textDoc(1, 'pdf 2.0')).save();
    const head = new TextEncoder().encode('%PDF-2.0');
    bytes.set(head, 0);
    write('pdf20.pdf', bytes);
  }

  // raster inputs
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/sbin/chromium-browser' });
  const page = await browser.newPage();
  for (const lang of ['eng', 'guj', 'hin'] as const) write(`scanned-${lang}.pdf`, await scanned(page, lang));

  const photoHtml = (label: string) =>
    `<div style="width:800px;height:600px;background:linear-gradient(135deg,#3bffad,#6a35ff);font:700 72px sans-serif;color:#fff;display:grid;place-items:center">${label}</div>`;
  const jpg = await shot(page, photoHtml('photo'), 800, 600, 'jpeg');
  write('photo.jpg', jpg);
  write('photo-rot6.jpg', withOrientation(await shot(page, photoHtml('rotated'), 800, 600, 'jpeg'), 6));
  write('photo.png', await shot(page, photoHtml('png'), 600, 800, 'png'));
  const webp = await page.evaluate(async () => {
    const c = new OffscreenCanvas(640, 480);
    const x = c.getContext('2d') as OffscreenCanvasRenderingContext2D;
    x.fillStyle = '#ff8744';
    x.fillRect(0, 0, 640, 480);
    x.fillStyle = '#0d0d0d';
    x.font = '700 64px sans-serif';
    x.fillText('webp', 220, 260);
    return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: 0.9 })).arrayBuffer())];
  });
  write('photo.webp', new Uint8Array(webp));

  // embedded images: one JPEG (DCT, exported as-is) and one PNG with alpha (Flate + SMask)
  {
    const doc = await PDFDocument.create();
    const p = doc.addPage(A4);
    const j = await doc.embedJpg(jpg);
    const png = await doc.embedPng(await shot(page, '<div style="width:300px;height:300px;background:#e5fe40"></div>', 300, 300, 'png'));
    p.drawImage(j, { x: 50, y: 450, width: 400, height: 300 });
    p.drawImage(png, { x: 50, y: 100, width: 200, height: 200 });
    write('images.pdf', await doc.save());
  }
  await browser.close();

  if (huge) {
    // ~300 MB: a few huge uncompressed images (random noise defeats any compression)
    const doc = await PDFDocument.create();
    for (let i = 0; i < 4; i++) {
      const w = 5000;
      const h = 5000;
      const data = new Uint8Array(w * h * 3);
      for (let k = 0; k < data.length; k += 65536) crypto.getRandomValues(data.subarray(k, Math.min(data.length, k + 65536)));
      const ref = doc.context.register(
        doc.context.stream(data, { Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8 }),
      );
      const page = doc.addPage(A4);
      const name = page.node.newXObject('Im', ref);
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(A4[0], 0, 0, A4[1], 0, 0), drawObject(name), popGraphicsState());
    }
    write('huge-images.pdf', await doc.save({ objectsPerTick: 1 }));
  }
}

if (import.meta.main) await main();
