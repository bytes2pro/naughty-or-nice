/** Draws real-looking knitting: every cell is one V stitch, coloured from a pixel chart. */
export const YARN = {
  red: "#c4122f", green: "#0c7a3d", pink: "#ff4fa3", mustard: "#f3b61f", cream: "#fff3d6",
  teal: "#12a5a0", purple: "#6b2fa0", brown: "#7a4a24", black: "#241712", lime: "#a6d62b",
};

const CHARTS = {
  bug: ["..x.....x..", "...x...x...", "...xxxxx...", "x.xoxxxox.x", ".xxxxyxxxx.", "x.xxxyxxx.x", ".xxoxyxoxx.", "x..xxyxx..x", "....xxx...."],
  letter: ["xxxxxxxxxxxxx", "xyxxxxxxxxxyx", "xxyxxxxxxxyxx", "xxxyxxxxxyxxx", "xxxxyooyyxxxx", "xxxxxooxxxxxx", "xxxxxxxxxxxxx", "xxxxxxxxxxxxx"],
  branch: ["...ooo.......", "...ooo..yyy..", "....x...yyy..", "....x....z...", "....xx..zz...", "....x.xzz....", "....x..z.....", "....xxx......", "...ooo.......", "...ooo......."],
  cane: ["..xxx...", ".y...o..", ".o...y..", ".....x..", ".....o..", ".....y..", ".....x..", ".....o..", ".....y.."],
  braces: ["..xx...xx..", ".x.......x.", ".x...o...x.", "x...ooo...x", ".x...o...x.", ".x.......x.", "..xx...xx.."],
};

const LETTERS = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"], C: ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"], G: ["01111", "10000", "10000", "10011", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"], I: ["111", "010", "010", "010", "010", "010", "111"],
  N: ["10001", "11001", "10101", "10101", "10011", "10001", "10001"], O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"], T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"], Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  " ": ["000", "000", "000", "000", "000", "000", "000"],
};

function shade(hex, by) {
  const parts = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return `rgb(${parts.map((v) => Math.round(by > 0 ? v + (255 - v) * by : v * (1 + by))).join(" ")})`;
}

const stitches = new Map();
function stitch(color, width) {
  const key = `${color}${width}`;
  if (stitches.has(key)) return stitches.get(key);
  const height = width * 0.86;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height * 1.5);
  const pen = canvas.getContext("2d");
  for (const side of [-1, 1]) {
    pen.save();
    pen.translate(width / 2 + (side * width) / 4, height * 0.72);
    pen.rotate(side * 0.42);
    const yarn = pen.createLinearGradient(-width * 0.24, 0, width * 0.24, 0);
    yarn.addColorStop(0, shade(color, side < 0 ? 0.16 : -0.05));
    yarn.addColorStop(0.5, color);
    yarn.addColorStop(1, shade(color, side < 0 ? -0.1 : -0.24));
    pen.fillStyle = yarn;
    pen.beginPath();
    pen.ellipse(0, 0, width * 0.235, height * 0.66, 0, 0, Math.PI * 2);
    pen.fill();
    pen.strokeStyle = shade(color, -0.34);
    pen.lineWidth = Math.max(0.6, width * 0.045);
    pen.stroke();
    pen.restore();
  }
  stitches.set(key, canvas);
  return canvas;
}

/** `colorAt(column, row)` gives a yarn name. `size` is one stitch in CSS pixels. */
export function knit(canvas, columns, rows, size, colorAt, wrap = false) {
  const dense = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(size * dense);
  const height = width * 0.86;
  canvas.width = columns * width;
  canvas.height = Math.round(rows * height);
  canvas.style.width = `${canvas.width / dense}px`;
  canvas.style.height = `${canvas.height / dense}px`;
  const pen = canvas.getContext("2d");
  for (let row = wrap ? -1 : 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const color = YARN[colorAt(column, (row + rows) % rows)];
      pen.fillStyle = shade(color, -0.45);
      pen.fillRect(column * width, row * height, width, height + 1);
    }
  }
  for (let row = wrap ? -1 : 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      pen.drawImage(stitch(YARN[colorAt(column, (row + rows) % rows)], width), column * width, row * height - height * 0.22);
    }
  }
  return { width: canvas.width / dense, height: canvas.height / dense };
}

/** Rows of a repeating band: motifs centred on their ground, twice across the tile. */
function band(ground, chart, colors, columns, repeat, pad = 2) {
  const rows = [];
  const cell = columns / repeat;
  const inset = Math.floor((cell - chart[0].length) / 2);
  for (let i = -pad; i < chart.length + pad; i++) {
    rows.push(Array.from({ length: columns }, (_, column) => colors[chart[i]?.[(column % cell) - inset]] ?? ground));
  }
  return rows;
}

const line = (columns, ...pattern) => Array.from({ length: columns }, (_, column) => pattern[column % pattern.length]);
const zigzag = (columns, over, under) =>
  [0, 1, 2, 3].map((row) => Array.from({ length: columns }, (_, column) => (Math.abs((column % 6) - 3) > row - 0.5 ? over : under)));

function sweaterRows(columns) {
  return [
    ...band("red", CHARTS.bug, { x: "lime", y: "black", o: "cream" }, columns, 3),
    line(columns, "cream", "pink"), line(columns, "pink", "cream"),
    ...zigzag(columns, "mustard", "green"),
    ...band("green", CHARTS.letter, { x: "cream", y: "teal", o: "red" }, columns, 3),
    ...zigzag(columns, "green", "purple"),
    line(columns, "mustard", "mustard", "purple"),
    ...band("pink", CHARTS.branch, { x: "green", y: "mustard", z: "purple", o: "red" }, columns, 3),
    line(columns, "red", "cream", "green"), line(columns, "green", "red", "cream"), line(columns, "cream", "green", "red"),
    ...band("teal", CHARTS.cane, { x: "red", y: "cream", o: "cream" }, columns, 4, 1),
    line(columns, "red", "cream", "green"), line(columns, "cream", "green", "red"),
    ...band("mustard", CHARTS.braces, { x: "purple", o: "red" }, columns, 3, 2),
    ...zigzag(columns, "mustard", "red"),
  ];
}

/** The whole page wears this. */
export async function sweater(size) {
  const columns = 48;
  const rows = sweaterRows(columns);
  const canvas = document.createElement("canvas");
  const { width, height } = knit(canvas, columns, rows.length, size, (column, row) => rows[row][column], true);
  const blob = await new Promise((done) => canvas.toBlob(done, "image/png"));
  return { url: URL.createObjectURL(blob), width, height };
}

/** A word in stitches. `lines` is [[text, yarn], ...], one entry per word, "\n" starts a new line. */
export function knitWords(canvas, words, ground, size, columns, trim = 2) {
  const lines = [[]];
  for (const [text, yarn] of words) {
    if (text === "\n") lines.push([]);
    else for (const letter of text) lines.at(-1).push([LETTERS[letter], yarn]);
  }
  const rows = lines.length * 9 - 2 + trim * 2;
  const grid = Array.from({ length: rows }, () => Array(columns).fill(ground));
  lines.forEach((letters, index) => {
    let at = Math.floor((columns - letters.reduce((sum, [chart]) => sum + chart[0].length + 1, -1)) / 2);
    for (const [chart, yarn] of letters) {
      chart.forEach((bits, y) => [...bits].forEach((bit, x) => {
        if (bit === "1" && grid[trim + index * 9 + y]?.[at + x]) grid[trim + index * 9 + y][at + x] = yarn;
      }));
      at += chart[0].length + 1;
    }
  });
  return knit(canvas, columns, rows, size, (column, row) => grid[row][column]);
}

/** Tinsel: a few hundred shiny scraps along a sagging string. */
export function tinsel(canvas, width, colors, sag = 26) {
  const dense = Math.min(window.devicePixelRatio || 1, 2);
  const height = sag + 46;
  canvas.width = width * dense;
  canvas.height = height * dense;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const pen = canvas.getContext("2d");
  pen.scale(dense, dense);
  const span = Math.max(220, width / Math.max(1, Math.round(width / 330)));
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let x = -10; x < width + 10; x += 0.9) {
    const part = ((x % span) + span) % span / span;
    const y = 20 + 4 * sag * part * (1 - part);
    const angle = random() * Math.PI * 2;
    const long = 9 + random() * 13;
    pen.strokeStyle = colors[Math.floor(random() * colors.length)];
    pen.lineWidth = 0.8 + random() * 1.5;
    pen.beginPath();
    pen.moveTo(x, y);
    pen.quadraticCurveTo(x + Math.cos(angle) * long * 0.5, y + Math.sin(angle) * long * 0.5 + 2, x + Math.cos(angle) * long, y + Math.sin(angle) * long + 3);
    pen.stroke();
  }
}
