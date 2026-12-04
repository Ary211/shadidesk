/** QR codes as plain data (a boolean grid) or an SVG string for PDFs. No native code needed. */
import qrcode from 'qrcode-generator';

export function qrMatrix(text: string): boolean[][] {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
}

/** One <path> with a square per dark module, plus a 4-module quiet zone (scanners need it). */
export function qrPath(m: boolean[][], quiet = 4): { d: string; size: number } {
  let d = '';
  m.forEach((row, r) => row.forEach((dark, c) => dark && (d += `M${c + quiet} ${r + quiet}h1v1h-1z`)));
  return { d, size: m.length + quiet * 2 };
}

export function qrSvg(text: string, px = 200): string {
  const { d, size } = qrPath(qrMatrix(text));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
