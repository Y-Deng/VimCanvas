'use strict';

const fs = require('node:fs/promises');
const { promisify } = require('node:util');
// The callback implementation also works on restricted Windows desktops
// where GetFinalPathNameByHandle (fs.promises.realpath) can return EPERM.
const realpath = promisify(require('node:fs').realpath);
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const MAX_BYTES = 8 * 1024 * 1024;

function contained(base, target) {
  const relative = path.relative(base, target);
  return relative !== '' && !relative.startsWith(`..${path.sep}`)
    && relative !== '..' && !path.isAbsolute(relative);
}

function imagePath(documentPath, href) {
  if (!documentPath || !path.isAbsolute(documentPath)) throw new Error('请先保存 Markdown 文件，再加载本地图片');
  if (/^[\\/]{2}/.test(documentPath)) throw new Error('不加载网络共享目录中的图片');
  if (typeof href !== 'string' || !href || href.length > 4096) throw new Error('图片路径无效');
  let target;
  if (/^file:/i.test(href)) {
    const url = new URL(href);
    if (url.hostname) throw new Error('不加载网络共享图片');
    target = fileURLToPath(url);
  } else {
    if (/^[a-z][a-z\d+.-]*:/i.test(href) && !/^[a-z]:[\\/]/i.test(href)) {
      throw new Error('首版仅加载本地图片；请下载到文档旁的 images 文件夹');
    }
    try { target = decodeURIComponent(href.split(/[?#]/, 1)[0]); }
    catch { throw new Error('图片路径的 URL 编码无效'); }
  }
  if (!target || /[\x00-\x1f]/.test(target) || /^[\\/]{2}/.test(target)) throw new Error('不加载网络共享或无效路径');
  // Avoid alternate data streams on Windows, including decoded colons.
  if (process.platform === 'win32' && target.replace(/^[a-z]:/i, '').includes(':')) throw new Error('图片路径无效');
  const base = path.dirname(documentPath);
  target = path.resolve(base, target);
  if (!contained(base, target)) throw new Error('图片必须位于 Markdown 所在目录或其子目录');
  return { base, target };
}

function detectMime(bytes) {
  if (/^%PDF-\d\.\d[\r\n\s]/.test(bytes.subarray(0, 16).toString('ascii'))) return 'application/pdf';
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
    if (!width || !height || width * height > 32 * 1024 * 1024) throw new Error('PNG 图片尺寸过大或无效（上限 3200 万像素）');
    return 'image/png';
  }
  if (bytes.length > 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(bytes.subarray(0, 6).toString('ascii'))) return 'image/gif';
  if (bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  const prefix = bytes.subarray(0, 1024).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (/^(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(prefix)) {
    if (bytes.length > 512 * 1024 || /<!DOCTYPE|<!ENTITY/i.test(bytes.toString('utf8'))) throw new Error('SVG 过大或含有不支持的文档声明');
    return 'image/svg+xml';
  }
  throw new Error('不支持此图片内容；可使用 PNG、JPEG、GIF、WebP、SVG 或 PDF');
}

class LocalImageLoader {
  constructor() { this.cache = new Map(); this.cacheBytes = 0; }

  async load(documentPath, href) {
    const { base, target } = imagePath(documentPath, href);
    // Reject links/junctions below the document directory, then verify canonical
    // containment too. This is intentionally narrower than arbitrary file://.
    let segment = base;
    for (const part of path.relative(base, target).split(path.sep)) {
      segment = path.join(segment, part);
      if ((await fs.lstat(segment)).isSymbolicLink()) throw new Error('不加载符号链接或目录联接中的图片');
    }
    const [realBase, realTarget] = await Promise.all([realpath(base), realpath(target)]);
    if (!contained(realBase, realTarget)) throw new Error('图片超出文档目录');
    const handle = await fs.open(realTarget, 'r');
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || !stat.size || stat.size > MAX_BYTES) throw new Error('图片必须是非空文件且不超过 8 MiB');
      const key = `${realTarget}\0${stat.size}\0${stat.mtimeMs}\0${stat.ctimeMs}`;
      if (this.cache.has(key)) return this.cache.get(key);
      // Read a bounded allocation even if another process grows the file.
      const bytes = Buffer.alloc(stat.size);
      let offset = 0;
      while (offset < bytes.length) {
        const read = await handle.read(bytes, offset, bytes.length - offset, offset);
        if (!read.bytesRead) throw new Error('图片正在变化，请稍后重新打开');
        offset += read.bytesRead;
      }
      const after = await handle.stat();
      if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs) throw new Error('图片正在变化，请稍后重新打开');
      const mime = detectMime(bytes);
      const result = { dataUrl: `data:${mime};base64,${bytes.toString('base64')}`, mime, byteLength: bytes.length, sourcePath: realTarget };
      this.cache.set(key, result);
      this.cacheBytes += result.dataUrl.length;
      while (this.cache.size > 32 || this.cacheBytes > 32 * 1024 * 1024) {
        const first = this.cache.keys().next().value;
        this.cacheBytes -= this.cache.get(first).dataUrl.length;
        this.cache.delete(first);
      }
      return result;
    } finally { await handle.close(); }
  }
}

module.exports = { LocalImageLoader, imagePath, detectMime, MAX_BYTES };
