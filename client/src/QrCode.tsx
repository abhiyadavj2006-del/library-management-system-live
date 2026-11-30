import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";

/** Real scannable QR code rendered with the `qrcode` package. */
export function QrCode({ value, size = 74 }: { value: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(value, {
      width: size,
      margin: 1,
      color: { dark: "#1b2a4a", light: "#ffffff" },
    })
      .then((url) => {
        if (alive) setSrc(url);
      })
      .catch(() => {
        if (alive) setSrc(null);
      });
    return () => {
      alive = false;
    };
  }, [value, size]);
  if (!src) {
    return (
      <div
        className="shrink-0 bg-white border border-[var(--border)] rounded-md flex items-center justify-center text-[10px] font-mono text-[var(--dim)] px-1 text-center"
        style={{ width: size, height: size }}
      >
        {value}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={`QR code ${value}`}
      width={size}
      height={size}
      className="shrink-0 bg-white border border-[var(--border)] rounded-md p-0.5"
    />
  );
}

// Code 39 encoding table (Wikipedia): 9 elements per character, bar/space
// alternating starting with a bar; "1" = wide (3 units), "0" = narrow (1 unit).
const CODE39: Record<string, string> = {
  "0": "000110100", "1": "100100001", "2": "001100001", "3": "101100000",
  "4": "000110001", "5": "100110000", "6": "001110000", "7": "000100101",
  "8": "100100100", "9": "001100100", "A": "100001001", "B": "001001001",
  "C": "101001000", "D": "000011001", "E": "100011000", "F": "001011000",
  "G": "000001101", "H": "100001100", "I": "001001100", "J": "000011100",
  "K": "100000011", "L": "001000011", "M": "101000010", "N": "000010011",
  "O": "100010010", "P": "001010010", "Q": "000000111", "R": "100000110",
  "S": "001000110", "T": "000010110", "U": "110000001", "V": "011000001",
  "W": "111000000", "X": "010010001", "Y": "110010000", "Z": "011010000",
  "-": "010000101", ".": "110000100", " ": "011000100", "*": "010010100",
  "$": "010101000", "/": "010100010", "+": "010001010", "%": "000101010",
};

/** Code 39 barcode as inline SVG bars (start/stop '*' included). */
export function Barcode39({ value, height = 36 }: { value: string; height?: number }) {
  const { bars, width } = useMemo(() => {
    const text = `*${value.toUpperCase()}*`;
    const rects: Array<{ x: number; w: number }> = [];
    let x = 0;
    for (const ch of text) {
      const pattern = CODE39[ch];
      if (!pattern) continue;
      for (let i = 0; i < pattern.length; i++) {
        const w = pattern[i] === "1" ? 3 : 1;
        if (i % 2 === 0) rects.push({ x, w });
        x += w;
      }
      x += 1; // narrow inter-character gap
    }
    return { bars: rects, width: Math.max(1, x - 1) };
  }, [value]);
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="bg-white"
      role="img"
      aria-label={`Barcode ${value}`}
    >
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={0} width={b.w} height={height} fill="#1b2a4a" />
      ))}
    </svg>
  );
}

/** QR code + Code 39 barcode + code text, used on book labels and member ID cards. */
export function CodeBlock({ value, qrSize = 74 }: { value: string; qrSize?: number }) {
  return (
    <div className="shrink-0 text-center">
      <QrCode value={value} size={qrSize} />
      <div className="mt-1 flex justify-center overflow-hidden">
        <Barcode39 value={value} height={30} />
      </div>
      <div className="text-[10px] font-mono font-bold mt-1 tracking-wider">{value}</div>
    </div>
  );
}
