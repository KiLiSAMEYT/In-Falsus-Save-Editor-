// Shared WebGL2 texture decoder for Unity Texture2D BC7 (format 25), DXT5 (format 12), and RGBA32 (format 4)
// Supports exact aspect-ratio resampling (X-Tex-Aspect) and transparent alpha trimming (X-Tex-Trim)

const urlCache = new Map();
const pendingCache = new Map();

let glCanvas = null;
let gl = null;
let bptcExt = null;
let s3tcExt = null;
let program = null;
let vao = null;
let tex = null;

function initWebGL() {
  if (gl !== null) return !!gl;
  try {
    glCanvas = document.createElement('canvas');
    gl = glCanvas.getContext('webgl2', { premultipliedAlpha: false, alpha: true });
    if (!gl) {
      gl = false;
      return false;
    }
    bptcExt = gl.getExtension('EXT_texture_compression_bptc');
    s3tcExt =
      gl.getExtension('WEBGL_compressed_texture_s3tc') ||
      gl.getExtension('WEBKIT_WEBGL_compressed_texture_s3tc');
    if (!bptcExt && !s3tcExt) {
      gl = false;
      return false;
    }

    const vsSrc = `#version 300 es
      in vec2 a_pos;
      in vec2 a_uv;
      out vec2 v_uv;
      void main() {
        gl_Position = vec4(a_pos, 0.0, 1.0);
        // Unity Texture2D raw blocks and WebGL compressedTexImage2D both use bottom-left origin
        v_uv = a_uv;
      }
    `;
    const fsSrc = `#version 300 es
      precision mediump float;
      in vec2 v_uv;
      uniform sampler2D u_tex;
      out vec4 outColor;
      void main() {
        outColor = texture(u_tex, v_uv);
      }
    `;

    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.useProgram(program);

    const quad = new Float32Array([
      -1, -1, 0, 0,
       1, -1, 1, 0,
      -1,  1, 0, 1,
       1,  1, 1, 1,
    ]);
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

    const posLoc = gl.getAttribLocation(program, 'a_pos');
    const uvLoc = gl.getAttribLocation(program, 'a_uv');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(uvLoc);
    gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 16, 8);

    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return true;
  } catch {
    gl = false;
    return false;
  }
}

function rgb565ToRgb(c) {
  const r = (c >> 11) & 31;
  const g = (c >> 5) & 63;
  const b = c & 31;
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
}

// Pure-JS DXT5 software fallback (top-down RGBA ImageData buffer)
function decodeDxt5ToRgbaTopDown(buf, width, height) {
  const out = new Uint8ClampedArray(width * height * 4);
  const bw = Math.ceil(width / 4);
  const bh = Math.ceil(height / 4);
  const alphas = new Uint8Array(8);
  const colors = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];

  let off = 0;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const a0 = buf[off];
      const a1 = buf[off + 1];
      alphas[0] = a0;
      alphas[1] = a1;
      if (a0 > a1) {
        alphas[2] = Math.round((6 * a0 + 1 * a1) / 7);
        alphas[3] = Math.round((5 * a0 + 2 * a1) / 7);
        alphas[4] = Math.round((4 * a0 + 3 * a1) / 7);
        alphas[5] = Math.round((3 * a0 + 4 * a1) / 7);
        alphas[6] = Math.round((2 * a0 + 5 * a1) / 7);
        alphas[7] = Math.round((1 * a0 + 6 * a1) / 7);
      } else {
        alphas[2] = Math.round((4 * a0 + 1 * a1) / 5);
        alphas[3] = Math.round((3 * a0 + 2 * a1) / 5);
        alphas[4] = Math.round((2 * a0 + 3 * a1) / 5);
        alphas[5] = Math.round((1 * a0 + 4 * a1) / 5);
        alphas[6] = 0;
        alphas[7] = 255;
      }

      // 48-bit little-endian alpha index table
      const aLo =
        buf[off + 2] |
        (buf[off + 3] << 8) |
        (buf[off + 4] << 16);
      const aHi =
        buf[off + 5] |
        (buf[off + 6] << 8) |
        (buf[off + 7] << 16);

      const c0 = buf[off + 8] | (buf[off + 9] << 8);
      const c1 = buf[off + 10] | (buf[off + 11] << 8);
      const rgb0 = rgb565ToRgb(c0);
      const rgb1 = rgb565ToRgb(c1);
      colors[0] = rgb0;
      colors[1] = rgb1;
      colors[2] = [
        Math.round((2 * rgb0[0] + rgb1[0]) / 3),
        Math.round((2 * rgb0[1] + rgb1[1]) / 3),
        Math.round((2 * rgb0[2] + rgb1[2]) / 3),
      ];
      colors[3] = [
        Math.round((rgb0[0] + 2 * rgb1[0]) / 3),
        Math.round((rgb0[1] + 2 * rgb1[1]) / 3),
        Math.round((rgb0[2] + 2 * rgb1[2]) / 3),
      ];

      const cIdx =
        (buf[off + 12] |
          (buf[off + 13] << 8) |
          (buf[off + 14] << 16) |
          (buf[off + 15] << 24)) >>>
        0;
      off += 16;

      for (let py = 0; py < 4; py++) {
        const unityY = by * 4 + py;
        const dstY = height - 1 - unityY;
        if (dstY < 0 || dstY >= height) continue;
        for (let px = 0; px < 4; px++) {
          const dstX = bx * 4 + px;
          if (dstX >= width) continue;
          const pix = py * 4 + px;
          const aBitPos = pix * 3;
          let aSel;
          if (aBitPos <= 21) {
            aSel = (aLo >>> aBitPos) & 7;
          } else {
            aSel = (aHi >>> (aBitPos - 24)) & 7;
          }
          const cSel = (cIdx >>> (pix * 2)) & 3;
          const di = (dstY * width + dstX) * 4;
          out[di] = colors[cSel][0];
          out[di + 1] = colors[cSel][1];
          out[di + 2] = colors[cSel][2];
          out[di + 3] = alphas[aSel];
        }
      }
    }
  }
  return out;
}

function computeTargetSize(width, height, aspectHeader, trimAlpha) {
  if (aspectHeader === '19/30') {
    return { outW: 608, outH: 960 };
  }
  if (trimAlpha && aspectHeader === '6500/8186') {
    return { outW: 1024, outH: Math.round(1024 * (8186 / 6500)) };
  }
  if (aspectHeader && aspectHeader.includes('/')) {
    const [num, den] = aspectHeader.split('/').map(Number);
    if (num > 0 && den > 0) {
      const baseW = Math.min(width, 1024);
      return { outW: baseW, outH: Math.max(1, Math.round(baseW * (den / num))) };
    }
  }
  if (!aspectHeader && width === 2048 && height === 2048) {
    return { outW: 512, outH: 512 };
  }
  return { outW: width, outH: height };
}

function canvasToBlobPng(canvas) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

function finalizeCanvas(srcCanvas, outW, outH, trimAlpha) {
  if (!trimAlpha) return srcCanvas;
  const work = document.createElement('canvas');
  work.width = outW;
  work.height = outH;
  const wctx = work.getContext('2d', { willReadFrequently: true });
  wctx.drawImage(srcCanvas, 0, 0, outW, outH);
  const data = wctx.getImageData(0, 0, outW, outH).data;

  let minX = outW;
  let minY = outH;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < outH; y++) {
    const rowOff = y * outW * 4;
    for (let x = 0; x < outW; x++) {
      if (data[rowOff + x * 4 + 3] > 16) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) return work;

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const padX = Math.round(bw * 0.04);
  const padTop = Math.round(bh * 0.03);
  const sx = Math.max(0, minX - padX);
  const sy = Math.max(0, minY - padTop);
  const ex = Math.min(outW, maxX + 1 + padX);
  const ey = Math.min(outH, maxY + 1);
  const cropW = Math.max(1, ex - sx);
  const cropH = Math.max(1, ey - sy);

  const out = document.createElement('canvas');
  out.width = cropW;
  out.height = cropH;
  const octx = out.getContext('2d');
  octx.drawImage(work, sx, sy, cropW, cropH, 0, 0, cropW, cropH);
  return out;
}

export async function decodeTextureToUrl(assetKey) {
  if (!assetKey) return null;
  if (assetKey.startsWith('/assets/') || assetKey.startsWith('blob:') || /^https?:\/\//i.test(assetKey)) {
    urlCache.set(assetKey, assetKey);
    return assetKey;
  }
  if (urlCache.has(assetKey)) return urlCache.get(assetKey);
  if (pendingCache.has(assetKey)) return pendingCache.get(assetKey);

  const task = (async () => {
    try {
      const resp = await fetch(`/api/texture?key=${encodeURIComponent(assetKey)}`);
      if (!resp.ok) return null;
      const width = Number(resp.headers.get('X-Tex-Width'));
      const height = Number(resp.headers.get('X-Tex-Height'));
      const format = Number(resp.headers.get('X-Tex-Format'));
      const aspectHeader = resp.headers.get('X-Tex-Aspect') || '';
      const trimAlpha = resp.headers.get('X-Tex-Trim') === '1';
      const buf = new Uint8Array(await resp.arrayBuffer());
      if (!width || !height || buf.length === 0) return null;

      const { outW, outH } = computeTargetSize(width, height, aspectHeader, trimAlpha);

      // WebGL compressed upload path: BC7 (format 25) and DXT5 (format 12)
      if (
        (format === 25 && initWebGL() && bptcExt) ||
        (format === 12 && initWebGL() && s3tcExt)
      ) {
        const glInternalFormat =
          format === 25
            ? bptcExt.COMPRESSED_RGBA_BPTC_UNORM_EXT
            : s3tcExt.COMPRESSED_RGBA_S3TC_DXT5_EXT;

        glCanvas.width = outW;
        glCanvas.height = outH;
        gl.viewport(0, 0, outW, outH);
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.compressedTexImage2D(gl.TEXTURE_2D, 0, glInternalFormat, width, height, 0, buf);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        const finalCanvas = finalizeCanvas(glCanvas, outW, outH, trimAlpha);
        const blob = await canvasToBlobPng(finalCanvas);
        if (!blob) return null;
        const url = URL.createObjectURL(blob);
        urlCache.set(assetKey, url);
        return url;
      }

      // Software fallback for DXT5 (format 12) when WebGL S3TC is unavailable
      if (format === 12) {
        const rawCanvas = document.createElement('canvas');
        rawCanvas.width = width;
        rawCanvas.height = height;
        const rctx = rawCanvas.getContext('2d');
        const img = rctx.createImageData(width, height);
        img.data.set(decodeDxt5ToRgbaTopDown(buf, width, height));
        rctx.putImageData(img, 0, 0);

        const scaledCanvas = document.createElement('canvas');
        scaledCanvas.width = outW;
        scaledCanvas.height = outH;
        const sctx = scaledCanvas.getContext('2d');
        sctx.drawImage(rawCanvas, 0, 0, outW, outH);

        const finalCanvas = finalizeCanvas(scaledCanvas, outW, outH, trimAlpha);
        const blob = await canvasToBlobPng(finalCanvas);
        if (!blob) return null;
        const url = URL.createObjectURL(blob);
        urlCache.set(assetKey, url);
        return url;
      }

      // Uncompressed RGBA32 (format 4)
      if (format === 4) {
        const rawCanvas = document.createElement('canvas');
        rawCanvas.width = width;
        rawCanvas.height = height;
        const rctx = rawCanvas.getContext('2d');
        const img = rctx.createImageData(width, height);
        const rowLen = width * 4;
        for (let y = 0; y < height; y++) {
          const srcRow = (height - 1 - y) * rowLen;
          img.data.set(buf.subarray(srcRow, srcRow + rowLen), y * rowLen);
        }
        rctx.putImageData(img, 0, 0);

        const scaledCanvas = document.createElement('canvas');
        scaledCanvas.width = outW;
        scaledCanvas.height = outH;
        scaledCanvas.getContext('2d').drawImage(rawCanvas, 0, 0, outW, outH);

        const finalCanvas = finalizeCanvas(scaledCanvas, outW, outH, trimAlpha);
        const blob = await canvasToBlobPng(finalCanvas);
        if (!blob) return null;
        const url = URL.createObjectURL(blob);
        urlCache.set(assetKey, url);
        return url;
      }

      return null;
    } catch {
      return null;
    } finally {
      pendingCache.delete(assetKey);
    }
  })();

  pendingCache.set(assetKey, task);
  return task;
}

const ioObserver =
  typeof IntersectionObserver !== 'undefined'
    ? new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const el = entry.target;
            ioObserver.unobserve(el);
            const key = el.dataset.texKey;
            if (!key) continue;
            decodeTextureToUrl(key).then((url) => {
              if (!url) return;
              if (el.tagName === 'IMG') {
                el.src = url;
                el.classList.add('tex-loaded');
              } else {
                el.style.backgroundImage = `url("${url}")`;
                el.classList.add('tex-loaded');
              }
            });
          }
        },
        { rootMargin: '250px' }
      )
    : null;

export function bindLazyTexture(el, assetKey, { immediate = false } = {}) {
  if (!el || !assetKey) return;
  el.dataset.texKey = assetKey;
  if (urlCache.has(assetKey)) {
    const url = urlCache.get(assetKey);
    if (el.tagName === 'IMG') {
      el.src = url;
    } else {
      el.style.backgroundImage = `url("${url}")`;
    }
    el.classList.add('tex-loaded');
    return;
  }
  if (immediate || !ioObserver) {
    decodeTextureToUrl(assetKey).then((url) => {
      if (!url) return;
      if (el.tagName === 'IMG') {
        el.src = url;
      } else {
        el.style.backgroundImage = `url("${url}")`;
      }
      el.classList.add('tex-loaded');
    });
  } else {
    ioObserver.observe(el);
  }
}
