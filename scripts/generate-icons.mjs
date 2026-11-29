#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')

const COLORS = {
  bg: '#090a0f',
  border: '#262b38',
  thread: '#94a3b8',
  white: '#fafafa',
  blue: '#3b82f6',
  green: '#22c55e',
}

// 9 nodes in normalized 64x64 grid coordinates
const NODES = [
  { x: 20, y: 20, r: 3.1, color: COLORS.white },
  { x: 32, y: 20, r: 3.1, color: COLORS.blue },
  { x: 44, y: 20, r: 3.1, color: COLORS.green },
  { x: 20, y: 32, r: 3.1, color: COLORS.blue },
  { x: 32, y: 32, r: 4.2, color: COLORS.white, isCenter: true },
  { x: 44, y: 32, r: 3.1, color: COLORS.blue },
  { x: 20, y: 44, r: 3.1, color: COLORS.green },
  { x: 32, y: 44, r: 3.1, color: COLORS.blue },
  { x: 44, y: 44, r: 3.1, color: COLORS.white },
]

// Woven 3x3 threads: horizontal, vertical, and diagonals
const THREADS = [
  // Horizontal
  [20, 20, 44, 20],
  [20, 32, 44, 32],
  [20, 44, 44, 44],
  // Vertical
  [20, 20, 20, 44],
  [32, 20, 32, 44],
  [44, 20, 44, 44],
  // Diagonals
  [20, 20, 44, 44],
  [44, 20, 20, 44],
]

function buildSvg() {
  const lines = THREADS.map(
    ([x1, y1, x2, y2]) =>
      `    <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${COLORS.thread}" stroke-width="1.25" stroke-opacity="0.32" stroke-linecap="round" />`,
  ).join('\n')

  const nodes = NODES.map((n) => {
    if (n.isCenter) {
      return [
        `    <circle cx="${n.x}" cy="${n.y}" r="8.5" fill="url(#loom-center-halo)" />`,
        `    <circle cx="${n.x}" cy="${n.y}" r="5.6" fill="${COLORS.blue}" fill-opacity="0.22" />`,
        `    <circle cx="${n.x}" cy="${n.y}" r="${n.r}" fill="${n.color}" />`,
        `    <circle cx="${n.x}" cy="${n.y}" r="1.7" fill="${COLORS.blue}" fill-opacity="0.35" />`,
      ].join('\n')
    }
    return [
      `    <circle cx="${n.x}" cy="${n.y}" r="${(n.r + 1.9).toFixed(1)}" fill="${n.color}" fill-opacity="0.14" />`,
      `    <circle cx="${n.x}" cy="${n.y}" r="${n.r}" fill="${n.color}" />`,
    ].join('\n')
  }).join('\n')

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <radialGradient id="loom-center-halo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${COLORS.blue}" stop-opacity="0.45" />
      <stop offset="55%" stop-color="${COLORS.green}" stop-opacity="0.16" />
      <stop offset="100%" stop-color="${COLORS.bg}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="loom-inner-glow" cx="50%" cy="35%" r="65%">
      <stop offset="0%" stop-color="${COLORS.blue}" stop-opacity="0.12" />
      <stop offset="100%" stop-color="${COLORS.bg}" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect x="1" y="1" width="62" height="62" rx="15" fill="${COLORS.bg}" />
  <rect x="1" y="1" width="62" height="62" rx="15" fill="url(#loom-inner-glow)" />
  <rect x="1.75" y="1.75" width="60.5" height="60.5" rx="14.25" stroke="${COLORS.border}" stroke-width="1.5" />
  <g>
${lines}
  </g>
  <g>
${nodes}
  </g>
</svg>
`
}

function buildAndroidForegroundXml() {
  // Mapped onto Android adaptive 108x108 safe zone [22..86] (center 54,54; spacing 16)
  const mapCoord = (v) => 54 + (v - 32) * (16 / 12)
  const lines = THREADS.map(([x1, y1, x2, y2]) => {
    const ax1 = mapCoord(x1)
    const ay1 = mapCoord(y1)
    const ax2 = mapCoord(x2)
    const ay2 = mapCoord(y2)
    return `    <path
        android:fillColor="#00000000"
        android:pathData="M${ax1},${ay1} L${ax2},${ay2}"
        android:strokeAlpha="0.32"
        android:strokeColor="${COLORS.thread}"
        android:strokeLineCap="round"
        android:strokeWidth="1.6" />`
  }).join('\n')

  const nodes = NODES.map((n) => {
    const cx = mapCoord(n.x)
    const cy = mapCoord(n.y)
    const r = (n.r * (16 / 12)).toFixed(2)
    const haloR = ((n.r + 2.0) * (16 / 12)).toFixed(2)
    if (n.isCenter) {
      return `    <path android:fillAlpha="0.24" android:fillColor="${COLORS.blue}" android:pathData="M${cx},${cy}m-${haloR},0a${haloR},${haloR} 0,1 1,${(Number(haloR) * 2).toFixed(2)} 0a${haloR},${haloR} 0,1 1,-${(Number(haloR) * 2).toFixed(2)} 0" />
    <path android:fillColor="${n.color}" android:pathData="M${cx},${cy}m-${r},0a${r},${r} 0,1 1,${(Number(r) * 2).toFixed(2)} 0a${r},${r} 0,1 1,-${(Number(r) * 2).toFixed(2)} 0" />`
    }
    return `    <path android:fillAlpha="0.14" android:fillColor="${n.color}" android:pathData="M${cx},${cy}m-${haloR},0a${haloR},${haloR} 0,1 1,${(Number(haloR) * 2).toFixed(2)} 0a${haloR},${haloR} 0,1 1,-${(Number(haloR) * 2).toFixed(2)} 0" />
    <path android:fillColor="${n.color}" android:pathData="M${cx},${cy}m-${r},0a${r},${r} 0,1 1,${(Number(r) * 2).toFixed(2)} 0a${r},${r} 0,1 1,-${(Number(r) * 2).toFixed(2)} 0" />`
  }).join('\n')

  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="${COLORS.bg}"
        android:pathData="M30,20 L78,20 A10,10 0 0,1 88,30 L88,78 A10,10 0 0,1 78,88 L30,88 A10,10 0 0,1 20,78 L20,30 A10,10 0 0,1 30,20 Z" />
    <path
        android:fillColor="#00000000"
        android:pathData="M30,21 L78,21 A9,9 0 0,1 87,30 L87,78 A9,9 0 0,1 78,87 L30,87 A9,9 0 0,1 21,78 L21,30 A9,9 0 0,1 30,21 Z"
        android:strokeColor="${COLORS.border}"
        android:strokeWidth="1.8" />
${lines}
${nodes}
</vector>
`
}

function buildAndroidMarkXml() {
  const lines = THREADS.map(
    ([x1, y1, x2, y2]) => `    <path
        android:fillColor="#00000000"
        android:pathData="M${x1},${y1} L${x2},${y2}"
        android:strokeAlpha="0.32"
        android:strokeColor="${COLORS.thread}"
        android:strokeLineCap="round"
        android:strokeWidth="1.25" />`,
  ).join('\n')

  const nodes = NODES.map((n) => {
    const r = n.r
    const haloR = (n.r + 1.9).toFixed(1)
    if (n.isCenter) {
      return `    <path android:fillAlpha="0.24" android:fillColor="${COLORS.blue}" android:pathData="M${n.x},${n.y}m-${haloR},0a${haloR},${haloR} 0,1 1,${(Number(haloR) * 2).toFixed(1)} 0a${haloR},${haloR} 0,1 1,-${(Number(haloR) * 2).toFixed(1)} 0" />
    <path android:fillColor="${n.color}" android:pathData="M${n.x},${n.y}m-${r},0a${r},${r} 0,1 1,${(r * 2).toFixed(1)} 0a${r},${r} 0,1 1,-${(r * 2).toFixed(1)} 0" />`
    }
    return `    <path android:fillAlpha="0.14" android:fillColor="${n.color}" android:pathData="M${n.x},${n.y}m-${haloR},0a${haloR},${haloR} 0,1 1,${(Number(haloR) * 2).toFixed(1)} 0a${haloR},${haloR} 0,1 1,-${(Number(haloR) * 2).toFixed(1)} 0" />
    <path android:fillColor="${n.color}" android:pathData="M${n.x},${n.y}m-${r},0a${r},${r} 0,1 1,${(r * 2).toFixed(1)} 0a${r},${r} 0,1 1,-${(r * 2).toFixed(1)} 0" />`
  }).join('\n')

  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="64"
    android:viewportHeight="64">
    <path
        android:fillColor="${COLORS.bg}"
        android:pathData="M16,1 L48,1 A15,15 0 0,1 63,16 L63,48 A15,15 0 0,1 48,63 L16,63 A15,15 0 0,1 1,48 L1,16 A15,15 0 0,1 16,1 Z" />
    <path
        android:fillColor="#00000000"
        android:pathData="M16,1.75 L48,1.75 A14.25,14.25 0 0,1 62.25,16 L62.25,48 A14.25,14.25 0 0,1 48,62.25 L16,62.25 A14.25,14.25 0 0,1 1.75,48 L1.75,16 A14.25,14.25 0 0,1 16,1.75 Z"
        android:strokeColor="${COLORS.border}"
        android:strokeWidth="1.5" />
${lines}
${nodes}
</vector>
`
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '')
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ]
}

const RGB_BG = hexToRgb(COLORS.bg)
const RGB_BORDER = hexToRgb(COLORS.border)
const RGB_THREAD = hexToRgb(COLORS.thread)
const RGB_BLUE = hexToRgb(COLORS.blue)
const RGB_GREEN = hexToRgb(COLORS.green)

const PARSED_NODES = NODES.map((n) => ({ ...n, rgb: hexToRgb(n.color) }))

function sdRoundedBox(px, py, cx, cy, halfW, halfH, r) {
  const qx = Math.abs(px - cx) - halfW + r
  const qy = Math.abs(py - cy) - halfH + r
  const ox = Math.max(qx, 0)
  const oy = Math.max(qy, 0)
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1
  const dy = y2 - y1
  const lenSq = dx * dx + dy * dy
  if (lenSq === 0) return Math.hypot(px - x1, py - y1)
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq))
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

function blendOver(dstR, dstG, dstB, dstA, srcR, srcG, srcB, srcA) {
  const a = Math.max(0, Math.min(1, srcA))
  const outA = a + dstA * (1 - a)
  if (outA <= 0) return [0, 0, 0, 0]
  return [
    (srcR * a + dstR * dstA * (1 - a)) / outA,
    (srcG * a + dstG * dstA * (1 - a)) / outA,
    (srcB * a + dstB * dstA * (1 - a)) / outA,
    outA,
  ]
}

function sampleIconPixel(x64, y64, aa) {
  // Base squircle box [1..63] with radius 15
  const dBox = sdRoundedBox(x64, y64, 32, 32, 31, 31, 15)
  const boxCov = Math.max(0, Math.min(1, 0.5 - dBox / aa))
  if (boxCov <= 0) return [0, 0, 0, 0]

  let r = RGB_BG[0]
  let g = RGB_BG[1]
  let b = RGB_BG[2]
  let a = boxCov

  // Subtle top-center ambient glow
  const distGlow = Math.hypot(x64 - 32, y64 - 22.4) / 40
  if (distGlow < 1) {
    const glowA = 0.12 * (1 - distGlow) * boxCov
    ;[r, g, b, a] = blendOver(r, g, b, a, RGB_BLUE[0], RGB_BLUE[1], RGB_BLUE[2], glowA)
  }

  // Center radial halo
  const distCenter = Math.hypot(x64 - 32, y64 - 32) / 9.2
  if (distCenter < 1) {
    const t = 1 - distCenter
    const haloA = 0.36 * t * t
    const hr = RGB_BLUE[0] * (1 - t * 0.3) + RGB_GREEN[0] * (t * 0.3)
    const hg = RGB_BLUE[1] * (1 - t * 0.3) + RGB_GREEN[1] * (t * 0.3)
    const hb = RGB_BLUE[2] * (1 - t * 0.3) + RGB_GREEN[2] * (t * 0.3)
    ;[r, g, b, a] = blendOver(r, g, b, a, hr, hg, hb, haloA)
  }

  // Border stroke around box at inset 0.75 (center radius 14.25, halfSize 30.25)
  const dStroke = Math.abs(sdRoundedBox(x64, y64, 32, 32, 30.25, 30.25, 14.25)) - 0.75
  const strokeCov = Math.max(0, Math.min(1, 0.5 - dStroke / aa))
  if (strokeCov > 0) {
    ;[r, g, b, a] = blendOver(r, g, b, a, RGB_BORDER[0], RGB_BORDER[1], RGB_BORDER[2], strokeCov)
  }

  // Woven 3x3 threads (0.32 opacity)
  let threadCov = 0
  for (const [x1, y1, x2, y2] of THREADS) {
    const d = distToSegment(x64, y64, x1, y1, x2, y2) - 0.625
    const cov = Math.max(0, Math.min(1, 0.5 - d / aa))
    if (cov > threadCov) threadCov = cov
  }
  if (threadCov > 0) {
    ;[r, g, b, a] = blendOver(
      r,
      g,
      b,
      a,
      RGB_THREAD[0],
      RGB_THREAD[1],
      RGB_THREAD[2],
      threadCov * 0.32,
    )
  }

  // 9 luminous nodes
  for (const node of PARSED_NODES) {
    const dist = Math.hypot(x64 - node.x, y64 - node.y)
    const haloR = node.isCenter ? 5.6 : node.r + 1.9
    const haloCov = Math.max(0, Math.min(1, 0.5 - (dist - haloR) / aa))
    if (haloCov > 0) {
      const haloColor = node.isCenter ? RGB_BLUE : node.rgb
      const haloAlpha = node.isCenter ? 0.22 : 0.14
      ;[r, g, b, a] = blendOver(r, g, b, a, haloColor[0], haloColor[1], haloColor[2], haloCov * haloAlpha)
    }

    const coreCov = Math.max(0, Math.min(1, 0.5 - (dist - node.r) / aa))
    if (coreCov > 0) {
      ;[r, g, b, a] = blendOver(r, g, b, a, node.rgb[0], node.rgb[1], node.rgb[2], coreCov)
    }

    if (node.isCenter) {
      const innerCov = Math.max(0, Math.min(1, 0.5 - (dist - 1.65) / aa))
      if (innerCov > 0) {
        ;[r, g, b, a] = blendOver(r, g, b, a, RGB_BLUE[0], RGB_BLUE[1], RGB_BLUE[2], innerCov * 0.32)
      }
    }
  }

  return [r, g, b, a]
}

function renderRgba(size) {
  const buf = Buffer.alloc(size * size * 4)
  const scale = 64 / size
  const aa = Math.max(0.45, scale * 1.1)
  const sub = size <= 64 ? 4 : 2
  const invSubSq = 1 / (sub * sub)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let accR = 0
      let accG = 0
      let accB = 0
      let accA = 0
      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const px = (x + (sx + 0.5) / sub) * scale
          const py = (y + (sy + 0.5) / sub) * scale
          const [sr, sg, sb, sa] = sampleIconPixel(px, py, aa)
          accR += sr * sa
          accG += sg * sa
          accB += sb * sa
          accA += sa
        }
      }
      const avgA = accA * invSubSq
      const idx = (y * size + x) * 4
      if (avgA > 0) {
        buf[idx] = Math.round(Math.min(255, Math.max(0, (accR * invSubSq) / avgA)))
        buf[idx + 1] = Math.round(Math.min(255, Math.max(0, (accG * invSubSq) / avgA)))
        buf[idx + 2] = Math.round(Math.min(255, Math.max(0, (accB * invSubSq) / avgA)))
        buf[idx + 3] = Math.round(Math.min(255, Math.max(0, avgA * 255)))
      }
    }
  }
  return buf
}

// Standard CRC32 table for PNG chunks
const CRC_TABLE = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  CRC_TABLE[n] = c >>> 0
}

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}

function encodePng(size, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filter
  ihdr[12] = 0 // interlace

  const stride = size * 4
  const raw = Buffer.alloc((stride + 1) * size)
  for (let y = 0; y < size; y++) {
    const rowOut = y * (stride + 1)
    raw[rowOut] = 1 // Sub filter for better compression
    const rowIn = y * stride
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? rgba[rowIn + x - 4] : 0
      raw[rowOut + 1 + x] = (rgba[rowIn + x] - left) & 0xff
    }
  }

  const idat = deflateSync(raw, { level: 9 })
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

function encodeIco(entries) {
  // entries: [{ size, png }]
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type 1 = ICO
  header.writeUInt16LE(entries.length, 4)

  const dirSize = 6 + entries.length * 16
  let offset = dirSize
  const dirEntries = []

  for (const entry of entries) {
    const dir = Buffer.alloc(16)
    const dim = entry.size >= 256 ? 0 : entry.size
    dir[0] = dim
    dir[1] = dim
    dir[2] = 0 // color count
    dir[3] = 0 // reserved
    dir.writeUInt16LE(1, 4) // color planes
    dir.writeUInt16LE(32, 6) // bits per pixel
    dir.writeUInt32LE(entry.png.length, 8)
    dir.writeUInt32LE(offset, 12)
    dirEntries.push(dir)
    offset += entry.png.length
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)])
}

function writeOut(relPath, content) {
  const full = resolve(ROOT, relPath)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content)
  return full
}

function main() {
  const svg = buildSvg()
  writeOut('apps/web/public/icon.svg', svg)
  writeOut('apps/android/app/src/main/res/drawable/ic_launcher_foreground.xml', buildAndroidForegroundXml())
  writeOut('apps/android/app/src/main/res/drawable/ic_loom_mark.xml', buildAndroidMarkXml())

  const png32 = encodePng(32, renderRgba(32))
  const png128 = encodePng(128, renderRgba(128))
  const png256 = encodePng(256, renderRgba(256))
  const png512 = encodePng(512, renderRgba(512))
  const ico = encodeIco([
    { size: 32, png: png32 },
    { size: 128, png: png128 },
    { size: 256, png: png256 },
  ])

  const outputs = [
    ['apps/desktop/src-tauri/icons/32x32.png', png32],
    ['apps/desktop/src-tauri/icons/128x128.png', png128],
    ['apps/desktop/src-tauri/icons/128x128@2x.png', png256],
    ['apps/desktop/src-tauri/icons/icon.png', png512],
    ['apps/desktop/src-tauri/icons/icon.ico', ico],
  ]

  for (const [rel, buf] of outputs) {
    const full = writeOut(rel, buf)
    const head = readFileSync(full).subarray(0, 4).toString('hex')
    console.log(`wrote ${rel} (${buf.length} bytes, header=${head})`)
  }
  console.log('wrote apps/web/public/icon.svg')
  console.log('wrote apps/android/app/src/main/res/drawable/ic_launcher_foreground.xml')
  console.log('wrote apps/android/app/src/main/res/drawable/ic_loom_mark.xml')
}

main()
