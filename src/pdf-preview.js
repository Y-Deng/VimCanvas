import { getDocument, PDFWorker, AnnotationMode } from 'pdfjs-dist/build/pdf.mjs';
import assets from 'vimcanvas:pdf-assets';

const cache = new Map();
const pending = new Map();
const queue = [];
let running = 0, cacheBytes = 0;
const decode = base64 => Uint8Array.from(atob(base64), c => c.charCodeAt(0));
class BundledPdfData {
  async fetch({ kind, filename }) {
    const value = Object.hasOwn(assets, kind) && Object.hasOwn(assets[kind], filename) && assets[kind][filename];
    if (!value) throw new Error('PDF 所需字体或编码不在离线资源中');
    return decode(value);
  }
}

async function renderFirstPage(dataUrl) {
  // Each job gets a real, terminable worker. Never fall back to parsing PDF in
  // Node/main or to a fake worker on the editor's UI thread.
  const port = new Worker(new URL('./pdf.worker.mjs', window.location.href), { type: 'module' });
  const worker = new PDFWorker({ port });
  let task, render, canvas, timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        render?.cancel(); port.terminate();
        reject(new Error('PDF 预览超时（15 秒），已停止解析'));
      }, 15000);
    });
    return await Promise.race([timeout, (async () => {
      task = getDocument({ data: decode(dataUrl.slice(dataUrl.indexOf(',') + 1)), worker,
        BinaryDataFactory: BundledPdfData, useWorkerFetch: false, useWasm: false,
        enableXfa: false, useSystemFonts: false, stopAtErrors: true,
        maxImageSize: 8 * 1024 * 1024, canvasMaxAreaInBytes: 32 * 1024 * 1024,
        disableAutoFetch: true, disableStream: true, disableRange: true, verbosity: 0 });
      const pdf = await task.promise;
      const page = await pdf.getPage(1);
      const original = page.getViewport({ scale: 1 });
      if (!(original.width > 0 && original.height > 0) || !Number.isFinite(original.width * original.height))
        throw new Error('PDF 页面尺寸无效');
      const scale = Math.min(2, 2048 / Math.max(original.width, original.height));
      const viewport = page.getViewport({ scale });
      canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      render = page.render({ canvasContext: canvas.getContext('2d'), viewport,
        background: 'rgb(255,255,255)', annotationMode: AnnotationMode.DISABLE });
      // Only the passive page drawing is used: no viewer, scripts, forms,
      // attachment extraction, annotation links, or user-controlled URLs.
      await render.promise;
      return { dataUrl: canvas.toDataURL('image/png'), pages: pdf.numPages };
    })()]);
  } finally {
    clearTimeout(timer);
    render?.cancel();
    // Termination is unconditional, including malformed/password/timeout cases.
    task?.destroy().catch(() => {});
    worker.destroy(); port.terminate();
    if (canvas) canvas.width = canvas.height = 0;
  }
}

function pump() {
  while (running < 2 && queue.length) {
    const { dataUrl, resolve, reject } = queue.shift(); running++;
    renderFirstPage(dataUrl).then(result => {
      cache.set(dataUrl, result);
      cacheBytes += dataUrl.length + result.dataUrl.length;
      while (cache.size > 16 || cacheBytes > 24 * 1024 * 1024) {
        const key = cache.keys().next().value;
        cacheBytes -= key.length + cache.get(key).dataUrl.length; cache.delete(key);
      }
      resolve(result);
    }, reject).finally(() => { running--; pending.delete(dataUrl); pump(); });
  }
}

export function pdfPreview(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:application/pdf;base64,') || dataUrl.length > 12 * 1024 * 1024)
    return Promise.reject(new Error('PDF 预览数据无效或过大'));
  if (cache.has(dataUrl)) return Promise.resolve(cache.get(dataUrl));
  if (pending.has(dataUrl)) return pending.get(dataUrl);
  if (pending.size >= 8) return Promise.reject(new Error('PDF 预览队列已满，请稍后重试'));
  const job = new Promise((resolve, reject) => queue.push({ dataUrl, resolve, reject }));
  pending.set(dataUrl, job); pump(); return job;
}
