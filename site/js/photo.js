export const original = Object.freeze({ mode: 'original', brightness: 0, contrast: 0 });
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const luminance = (r, g, b) => .2126 * r + .7152 * g + .0722 * b;

export function loadImage(url) {
  const image = new Image();
  image.src = url;
  return image.decode().then(() => image);
}

function canvasFor(image, maxSide, dimensions) {
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = dimensions ?? [
    Math.max(1, Math.round(image.naturalWidth * scale)),
    Math.max(1, Math.round(image.naturalHeight * scale))
  ];
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

function pixels(image, maxSide, dimensions) {
  const { canvas, context } = canvasFor(image, maxSide, dimensions);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

export function inspect(image) {
  const { data, width, height } = pixels(image, 384);
  const levels = new Float32Array(width * height);
  const histogram = new Uint32Array(256);
  const rgb = [0, 0, 0];
  let sum = 0;
  for (let i = 0; i < levels.length; i++) {
    const offset = i * 4;
    const value = luminance(data[offset], data[offset + 1], data[offset + 2]);
    levels[i] = value;
    sum += value;
    histogram[Math.round(value)]++;
    for (let c = 0; c < 3; c++) rgb[c] += data[offset + c];
  }

  let laplace = 0;
  let squared = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const value = 4 * levels[i] - levels[i - 1] - levels[i + 1] - levels[i - width] - levels[i + width];
      laplace += value;
      squared += value * value;
    }
  }
  const interior = Math.max(1, (width - 2) * (height - 2));
  const thumbnail = pixels(image, 9, [9, 8]).data;
  let hash = '';
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const i = (y * 9 + x) * 4;
      hash += Number(luminance(thumbnail[i], thumbnail[i + 1], thumbnail[i + 2]) >
        luminance(thumbnail[i + 4], thumbnail[i + 5], thumbnail[i + 6]));
    }
  }
  function percentile(fraction) {
    let count = 0;
    return histogram.findIndex(amount => (count += amount) >= levels.length * fraction);
  }
  return {
    width: image.naturalWidth, height: image.naturalHeight, hash,
    sharpness: squared / interior - (laplace / interior) ** 2,
    mean: sum / levels.length, low: percentile(.02), high: percentile(.98),
    dark: histogram.slice(0, 35).reduce((a, b) => a + b, 0) / levels.length,
    bright: histogram.slice(221).reduce((a, b) => a + b, 0) / levels.length,
    rgb: rgb.map(channel => channel / levels.length)
  };
}

export function dpi(stats, inches) {
  if (!stats) return 0;
  const [short, long] = inches;
  return Math.min(Math.min(stats.width, stats.height) / short, Math.max(stats.width, stats.height) / long);
}

export function hamming(a, b) {
  let distance = 0;
  for (let i = 0; i < a.length; i++) distance += Number(a[i] !== b[i]);
  return distance;
}

export function analyse(photos, inches) {
  const entries = photos.map(({ stats }, index) => {
    if (!stats) return { index, group: index, score: -1000, issues: ['이 브라우저에서 사진을 열 수 없음'] };
    const issues = [];
    const resolution = dpi(stats, inches);
    if (stats.sharpness < 85) issues.push('흐림 가능성');
    if (stats.mean < 65 || stats.dark > .65) issues.push('어두움');
    if (stats.mean > 205 || stats.bright > .65) issues.push('밝음');
    if (resolution < 200) issues.push(`선택 크기에서 ${Math.round(resolution)} DPI`);
    const score = Math.min(500, stats.sharpness) / 10 + Math.min(300, resolution) / 10
      - Math.abs(127 - stats.mean) / 6 - issues.length * 20;
    return { index, group: index, issues, score };
  });

  for (const [i, photo] of photos.entries()) {
    if (!photo.stats) continue;
    for (let j = 0; j < i; j++) {
      if (!photos[j].stats || hamming(photo.stats.hash, photos[j].stats.hash) > 6) continue;
      const oldGroup = entries[i].group;
      const group = entries[j].group;
      for (const entry of entries) if (entry.group === oldGroup) entry.group = group;
    }
  }
  const ranked = [...entries].sort((a, b) => b.score - a.score);
  const best = new Map();
  for (const entry of ranked) if (!best.has(entry.group)) best.set(entry.group, entry.index);
  for (const entry of entries) {
    const preferred = best.get(entry.group);
    const similar = preferred !== entry.index;
    const grouped = entries.some(other => other !== entry && other.group === entry.group);
    entry.label = similar ? '비슷한 사진' : entry.issues.length ? '확인 필요' : '추천';
    entry.reason = [
      similar ? `${preferred + 1}번 사진 우선 추천` : grouped ? '묶음 내 우선 추천' : '',
      ...entry.issues
    ].filter(Boolean).join(' · ') || '선명도·밝기·해상도 기준 충족';
  }
  return { entries, ranked: ranked.map(entry => entry.index), preferred: [...best.values()] };
}

export function renderCorrection(image, settings, maxSide = Infinity, stats = null) {
  const { canvas, context } = canvasFor(image, maxSide);
  const { mode, brightness, contrast } = settings;
  if (mode === 'original' && !brightness && !contrast) return canvas;
  const { width, height } = canvas;
  const pixels = context.getImageData(0, 0, width, height);
  const { data } = pixels;
  const automatic = mode === 'auto';
  const sample = automatic ? stats ?? inspect(image) : null;
  const low = automatic ? sample.low : 0;
  const stretch = automatic ? Math.min(1.35, 255 / Math.max(1, sample.high - low)) : 1;
  const mean = automatic ? luminance(...sample.rgb) : 0;
  const gains = automatic ? sample.rgb.map(value => clamp(1 + (mean / Math.max(1, value) - 1) * .25, .92, 1.08)) : [1, 1, 1];
  const factor = 1 + contrast / 100;
  for (let i = 0; i < data.length; i += 4) {
    const gray = luminance(data[i], data[i + 1], data[i + 2]);
    for (let c = 0; c < 3; c++) {
      let value = mode === 'mono' ? gray : data[i + c];
      if (automatic) value = (gray + (value - gray) * 1.08 - low * .65) * stretch * gains[c];
      data[i + c] = (value - 128) * factor + 128 + brightness * 1.5;
    }
  }
  if (automatic) {
    const source = new Uint8ClampedArray(data);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const offset = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) {
          const i = offset + c;
          const neighbors = (source[i - 4] + source[i + 4] + source[i - width * 4] + source[i + width * 4]) / 4;
          data[i] = source[i] + .18 * (source[i] - neighbors);
        }
      }
    }
  }
  context.putImageData(pixels, 0, 0);
  return canvas;
}
