const find = (selector) => document.querySelector(selector);
// A small, deterministic pixel illustration. Coordinates are relative to the waterline.
const canvas = find('#harbor');
const surface = canvas.getContext('2d');
const backdrop = document.createElement('canvas');
let ctx,
  frameSeed,
  backdropReady = false,
  stars = [];
function drawHarbor(t) {
  if (!canvas.clientWidth || !canvas.clientHeight) return;
  const isNight = document.documentElement.dataset.theme === 'dark';
  const color = (day, night) => (isNight ? night : day);
  const width = canvas.clientWidth,
    height = canvas.clientHeight;
  const phone = width <= 575,
    compact = width <= 1000;
  const scale = phone ? 2 : Math.max(2.1, Math.min(4, width / 450));
  const W = Math.round(width / scale),
    H = Math.round(height / scale);
  const sea = H - Math.round(((phone ? 120 : 240) + (phone ? 54 : 50)) / scale);
  if (!backdropReady) {
    canvas.width = backdrop.width = W;
    canvas.height = backdrop.height = H;
    ctx = backdrop.getContext('2d');
    ctx.translate(0, sea);
    surface.translate(0, sea);
  }
  let seed = 42631;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let pixelScale = 1;
  function box(x, y, w, h, color) {
    if (!h || !w) return;
    ctx.fillStyle = color;
    ctx.fillRect(
      Math.round(x * pixelScale),
      Math.round(y * pixelScale),
      Math.max(1, Math.round(w * pixelScale)),
      Math.max(1, Math.round(h * pixelScale)),
    );
  }
  function line(x, y, endX, endY, color) {
    const length = Math.max(1, Math.abs(endX - x), Math.abs(endY - y));
    for (let n = 0; n <= length; n++)
      box(x + ((endX - x) * n) / length, y + ((endY - y) * n) / length, 1, 1, color);
  }
  function cloud(x, y, size) {
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    const top = [
      [-40, 2],
      [-35, 1],
      [-29, -2],
      [-27, -4],
      [-24, -6],
      [-17, -6],
      [-15, -5],
      [-14, -9],
      [-11, -12],
      [-9, -13],
      [-8, -15],
      [0, -15],
      [2, -14],
      [5, -11],
      [6, -8],
      [10, -9],
      [15, -9],
      [18, -7],
      [20, -3],
      [24, -4],
      [28, -3],
      [31, 0],
      [38, 1],
      [39, 3],
    ];
    const tone = isNight ? '#41417a' : y < -75 ? '#ffffffed' : '#fff9fa';
    for (let i = 0; i < top.length - 1; i++) {
      const [a, b] = top[i];
      const low = a < -26 || a > 24 ? 3 : a < -10 || a > 12 ? 5 : 7;
      box(a * size, b * size, Math.ceil((top[i + 1][0] - a) * size), Math.ceil((low - b) * size), tone);
    }
    box(-26 * size, 4 * size, 47 * size, 2, color('#eceafe', '#292952'));
    box(-16 * size, 6 * size, 30 * size, 1, color('#f4f2ff', '#373567'));
    box(33 * size, 5 * size, 12 * size, 1, color('#ffffffd4', '#797ab349'));
    box(-44 * size, 0, 8 * size, 1, color('#ffffffd4', '#797ab349'));
    ctx.restore();
  }
  const moonX = Math.round(W * (phone ? 0.085 : compact ? 0.086 : 0.122));
  const moonY = Math.round(compact ? -sea + (phone ? 53 : 56) : -sea * 0.603);
  function glow(x, y, radius, center, edge) {
    const light = ctx.createRadialGradient(
      x * pixelScale,
      y * pixelScale,
      0,
      x * pixelScale,
      y * pixelScale,
      radius * pixelScale,
    );
    light.addColorStop(0, center);
    light.addColorStop(1, edge);
    box(x - radius, y - radius, radius * 2, radius * 2, light);
  }
  if (!backdropReady) {
    if (isNight) {
      // Leave space around the type. Use an independent seed to keep both shorelines identical.
      let skySeed = 817;
      const nextStar = () => (skySeed = (skySeed * 16807) % 2147483647) / 2147483647;
      stars = [];
      for (let n = 0; n < (W * sea) / 340; n++) {
        const x = Math.floor(nextStar() * W),
          y = -Math.floor(nextStar() * sea);
        const margin = Math.abs(x - W / 2) / W;
        const nearText = phone
          ? y > -sea + 68 && y < -49 && margin < 0.48
          : margin < (width < 720 ? 0.46 : compact ? 0.39 : 0.29);
        if (y > -26 || (nearText && y < -(phone ? 47 : 22) && nextStar() > 0.17)) continue;
        if (Math.hypot(x - moonX, y - moonY) < (phone ? 12 : 19)) continue;
        const size = nextStar();
        if (!nearText && size > 0.902 && y < -(phone ? 35 : 68)) {
          stars.push({ x, y, phase: nextStar() * 6.28 });
        } else {
          box(
            x,
            y,
            1,
            1,
            nearText ? '#c4ccff30' : size > 0.76 ? '#fff2c9cc' : size > 0.45 ? '#c1c6ffa6' : '#a4afff66',
          );
        }
      }
      const radius = phone ? 8 : compact ? 10 : 13;
      glow(moonX, moonY, radius * 3.2, '#c5c6ff39', '#b7baff00');
      glow(moonX, moonY, radius * 1.65, '#ffe2ad43', '#ffdfa900');
      for (let j = -radius; j <= radius; j++) {
        for (let i = -radius; i <= radius; i++) {
          const d = i * i + j * j;
          if (
            d >= radius * radius ||
            (i - radius * 0.48) ** 2 + (j + radius * 0.31) ** 2 < (radius * 0.92) ** 2
          )
            continue;
          box(moonX + i, moonY + j, 1, 1, d > (radius - 1.35) ** 2 ? '#ffe3aa' : '#fff7d7');
        }
      }
      if (!compact) {
        cloud(W * 0.025, -sea * 0.45, 0.86);
        cloud(W * 0.175, -sea * 0.37, 0.51);
        cloud(W * 0.955, -sea * 0.56, 0.88);
        cloud(W * 0.81, -sea * 0.385, 0.42);
      } else if (!phone) {
        cloud(W * 0.02, -sea * 0.44, 0.46);
        cloud(W * 0.965, -sea * 0.53, 0.56);
      } else {
        cloud(W * 0.18, -34, 0.42);
        cloud(W * 0.66, -24, 0.31);
      }
    } else if (!compact) {
      cloud(W * 0.042, -sea * 0.52, 1.22);
      cloud(W * 0.158, -sea * 0.66, 0.49);
      cloud(W * 0.91, -sea * 0.61, 0.95);
      cloud(W * 0.995, -sea * 0.38, 0.68);
      cloud(W * 0.18, -sea * 0.31, 0.49);
      cloud(W * 0.812, -sea * 0.365, 0.42);
      cloud(W * 0.07, -sea * 0.25, 0.85);
    } else if (!phone) {
      cloud(0, -sea * 0.48, 0.76);
      cloud(W - 3, -sea * 0.55, 0.68);
      cloud(W * 0.12, -sea * 0.73, 0.35);
      cloud(W * 0.865, -sea * 0.71, 0.37);
    } else {
      cloud(W * 0.26, -40, 0.47);
      cloud(W * 0.65, -24, 0.35);
    }
    // Layered ridgelines and distant evergreens.
    const vertical = phone ? 0.43 : compact ? 0.76 : Math.min(1, 3.35 / scale);
    function ridge(points, color, shade, trees = 0) {
      let noise = 0;
      for (let x = 0, b = 1; x < W; x++) {
        const t = x / W;
        if (t > points[b][0]) b++;
        const [t0, h0] = points[b - 1],
          [t1, h1] = points[b];
        noise = 0.84 * noise + (random() - 0.5) * 2.2;
        const y = -Math.round((h0 + ((h1 - h0) * (t - t0)) / (t1 - t0) + noise) * vertical);
        if (y >= 0) continue;
        box(x, y, 1, -y, color);
        if (random() > 0.35) box(x, y + 1, 1, Math.min(-y - 1, 1 + random() * 3), shade);
        if (trees && random() > 0.52) {
          const size = Math.ceil(random() * trees * vertical);
          box(x, y - size, 1, size, color);
          if (size >= 5) box(x - 1, y - size + 3, 3, size - 2, color);
        }
      }
    }
    ridge(
      [
        [0, 57],
        [0.049, 49],
        [0.09, 63],
        [0.106, 60],
        [0.15, 37],
        [0.19, 47],
        [0.244, 29],
        [0.261, 32],
        [0.326, 13],
        [0.36, 10],
        [0.408, 16],
        [0.519, 1],
        [0.615, 8],
        [0.684, 19],
        [0.7, 15],
        [0.772, 39],
        [0.788, 36],
        [0.847, 57],
        [0.902, 37],
        [0.97, 55],
        [1, 46],
      ],
      color('#d3cef9', '#5a5295'),
      color('#e2dafd', '#7a6bac'),
    );
    ridge(
      [
        [0, 41],
        [0.042, 48],
        [0.115, 24],
        [0.164, 32],
        [0.238, 13],
        [0.256, 16],
        [0.315, 5],
        [0.42, 0],
        [0.56, -4],
        [0.68, 7],
        [0.789, 24],
        [0.827, 20],
        [0.884, 31],
        [0.94, 22],
        [1, 51],
      ],
      color('#b4b1f2', '#403f7b'),
      color('#c2bdf9', '#514f94'),
      3,
    );
    ridge(
      [
        [0, 35],
        [0.087, 21],
        [0.108, 22],
        [0.188, 6],
        [0.28, 0],
        [0.35, -4],
        [0.67, -5],
        [0.738, 4],
        [0.817, 11],
        [0.864, 24],
        [0.915, 19],
        [0.971, 30],
        [1, 33],
      ],
      color('#9393df', '#2b2d60'),
      color('#a7a5ef', '#403e7c'),
      5,
    );
    ridge(
      [
        [0, 29],
        [0.056, 15],
        [0.086, 8],
        [0.15, 1],
        [0.24, -4],
        [0.788, -5],
        [0.84, 2],
        [0.906, 10],
        [0.94, 7],
        [1, 24],
      ],
      color('#797cd0', '#191e46'),
      color('#9391e3', '#292e62'),
      7,
    );
    // Water, sun path and the reflections of the two shores.
    const water = ctx.createLinearGradient(0, 0, 0, 77);
    water.addColorStop(0, color('#b3b7fa', '#4e4e9c'));
    water.addColorStop(0.3, color('#939aff', '#292e6b'));
    water.addColorStop(0.75, color('#c3c9ff', '#151c43'));
    water.addColorStop(1, color('#edefff', '#0e1020'));
    box(0, 0, W, H - sea, water);
    for (let y = 0; y < 70; y++) {
      const r = random() * 16;
      box(
        W * 0.5 - W * 0.23 + r - y * 0.95,
        y,
        W * 0.46 - 2 * r + y * 1.9,
        1,
        color('#dad9ff88', '#8a72c649'),
      );
      box(
        W * 0.5 - W * 0.15 + r - y * 0.68,
        y,
        W * 0.3 - 2 * r + y * 1.36,
        1,
        color('#ffe8f590', '#ee91bb50'),
      );
      for (let j = 0; j < W / 11; j++) {
        const x = random() * W;
        const center = Math.abs(x - W / 2) < W * 0.15;
        box(
          x,
          y,
          1 + random() * (y > 15 ? 8 : 5),
          1,
          random() > 0.59
            ? center
              ? color('#fffaf7', '#ffcad888')
              : color('#f7f5ff99', '#939dfa69')
            : center
              ? color('#ebe0ff', '#7c78c684')
              : color('#737dd638', '#0c13385e'),
        );
      }
    }
    box(0, 0, W, 1, color('#fff7fdc9', '#c6b9ffab'));
    frameSeed = seed;
    backdropReady = true;
  }
  seed = frameSeed;
  ctx = surface;
  ctx.clearRect(0, -sea, W, H);
  ctx.drawImage(backdrop, 0, -sea);
  // Move the reflected sky in narrow bands, leaving the horizon and pier fixed.
  for (let y = 1; y < Math.min(H - sea, 72); y++) {
    const shift = Math.round(
      (1.6 + 0.038 * y) * Math.sin(y * 1.71 + t * 1.24) + 1.6 * Math.sin(y * 0.37 - t * 0.85),
    );
    if (shift) ctx.drawImage(backdrop, 0, sea + y, W, 1, shift, y, W, 1);
  }
  for (let i = 0; i < 42; i++) {
    const pulse = Math.sin(t * 1.95 + i * 4.2);
    if (pulse > 0.32) {
      const x = ((i * 97 + 13) % W) + Math.sin(t + i) * 2;
      box(x, 2 + ((i * 13) % 35), 1 + 3 * pulse, 1, color('#fffdf6be', '#fff1c98c'));
    }
  }
  if (isNight) {
    for (const star of stars) {
      const { x, y, phase } = star;
      const amplitude = 0.5 + 0.5 * Math.sin(t * 1.8 + phase);
      ctx.globalAlpha = 0.26 + 0.7 * amplitude;
      box(x - 1, y, 3, 1, '#c4ccff');
      box(x, y - 1, 1, 3, '#c4ccff');
      box(x, y, 1, 1, '#fff9db');
      if (amplitude > 0.85) {
        box(x, y + 2, 1, 1, '#a8affc99');
        box(x, y - 2, 1, 1, '#a8affc99');
      }
    }
    ctx.globalAlpha = 1;
    for (let row = 1; row < 54; row++) {
      const stretch = 1 + row * 0.16;
      const shift = Math.sin(row * 1.3 + t * 1.4) * stretch + Math.sin(row * 0.5 - t) * 2;
      ctx.globalAlpha = (1 - row / 54) * (0.44 + 0.15 * Math.sin(row * 3 + t));
      box(moonX + shift - stretch, row, stretch * 2, 1, '#fce9c3');
      box(moonX - shift - 6, row, stretch * 0.7, 1, '#afbafa');
    }
    ctx.globalAlpha = 1;
  }
  function gull(x, y, phase, direction = 1) {
    x += Math.sin(t * 0.36 + phase * 0.13) * (compact ? 6 : 14) * direction;
    y += Math.sin(t * 1.12 + phase) * 2;
    const tip = t === 0 ? 2 : Math.round(1.3 + 1.05 * Math.cos(t * 4.2 + phase));
    box(x, y, 1, 1, color('#756bad', '#101233'));
    for (const side of [-1, 1]) {
      box(x + (side < 0 ? -2 : 1), y - 1, 2, 1, color('#756bad', '#181c44'));
      box(x + (side < 0 ? -4 : 3), y - tip, 2, 1, color('#756bad', '#181c44'));
    }
  }
  if (!compact) {
    gull(W * 0.14, -sea * 0.42, 0);
    gull(W * 0.17, -sea * 0.46, 2);
    gull(W * 0.18, -sea * 0.39, 4);
    gull(W * 0.84, -sea * 0.49, 1, -1);
    gull(W * 0.87, -sea * 0.45, 3, -1);
  } else {
    const flight = width > 760 ? -12 : -26;
    gull(W * 0.42, flight, 0);
    gull(W * 0.5, flight - 5, 1.7);
  }
  function pine(x, y, h, color, lit) {
    box(x, y - h, 1, h, color);
    for (let i = 2; i < h - 2; i++) {
      const rad = Math.floor((0.4 + i * 0.19) * (0.63 + (i % 5) * 0.14));
      box(x - rad, y - h + i, 2 * rad + 1, 1, color);
      if (i % 3 !== 0) box(x - rad, y - h + i, Math.ceil(rad * 0.68), 1, lit);
    }
  }
  function boat(x, y) {
    box(x - 6, y, 13, 1, color('#5b589f', '#19193a'));
    box(x - 5, y + 1, 10, 1, color('#7574bd', '#262957'));
    box(x, y - 12, 1, 12, '#8c80b7');
    for (let i = 2; i <= 11; i++) {
      const length = Math.ceil(i / 2);
      box(x - length, y - 12 + i - 1, length, 1, color('#fffefa', '#cbc4ff'));
      if (i > 4) box(x + 1, y - 12 + i - 1, length - 1, 1, color('#fff0df', '#9089ce'));
    }
    box(x - 3, y - 12, 3, 1, '#fc9379');
    box(x - 3, y + 3, 9, 1, '#f4e6ff');
  }
  if (!compact) boat(W * 0.727 + 8 * Math.sin(t * 0.29), 6 + Math.sin(t * 1.65));
  // Lighthouse on a rocky headland.
  const night = color('#383561', '#0e1130'),
    shadow = color('#514b91', '#16193c'),
    rock = color('#716ac1', '#2b2f62'),
    sun = color('#b9a6f3', '#5d5a9a');
  ctx.save();
  ctx.translate(W - (phone ? 23 : compact ? 29 : 36), phone ? 8 : 7);
  pixelScale = phone ? 0.7 : compact ? 0.84 : 1;
  if (isNight) {
    // A sweeping fan of light, drawn in the same pixel grid as the lantern.
    ctx.save();
    ctx.scale(pixelScale, pixelScale);
    const beamLength = phone ? 91 : compact ? 80 : Math.min(111, Math.round(W * 0.22));
    const beam = ctx.createLinearGradient(-beamLength, -52, 0, -52);
    beam.addColorStop(0, '#ffce7600');
    beam.addColorStop(0.6, '#ffcc7354');
    beam.addColorStop(1, '#ffe69cb8');
    const tilt = 0.024 + 0.127 * Math.sin(t * 0.62);
    ctx.globalAlpha = 0.85 + 0.15 * Math.cos(t * 0.62);
    ctx.fillStyle = beam;
    for (let x = 6; x < beamLength; x++) {
      const half = 1 + Math.floor(x * 0.129);
      ctx.fillRect(-x, -52 + Math.round(x * tilt) - half, 1, half * 2 + 1);
    }
    ctx.restore();
  }
  for (let y = 1; y < 25; y++) {
    box(-30 + random() * 11 + y * 0.65, y, 64 - y * 0.5, 1, color('#635cbc53', '#13153670'));
    box(
      -11 + random() * 10,
      y,
      random() * 17,
      1,
      random() > 0.4 ? color('#fff9e8a1', '#797bcc55') : color('#504c9b6b', '#1418326b'),
    );
    if (isNight) {
      const sway = Math.sin(t * 1.9 + y * 3.5) * 5 + Math.sin(y * 0.71 - t) * 2;
      ctx.globalAlpha = (1 - y / 29) * (0.82 + 0.16 * Math.cos(y * 5 + t * 2));
      box(sway - 4, y, 5 + Math.sin(y * 4 + t) * 3, 1, y % 3 ? '#ffb958' : '#fff4c6');
      box(-sway + 1, y, 2, 1, '#f79958');
      ctx.globalAlpha = 1;
    }
  }
  for (let x = -40; x < 77; x++) {
    const h = Math.max(
      0,
      Math.round(
        9 + Math.min(0, (x + 14) * 0.36) + Math.max(0, x * 0.15) + Math.sin(x * 0.36) + random() * 1.3,
      ),
    );
    box(x, -h, 1, h, shadow);
    box(x, -h, 1, Math.min(h, 3), rock);
    if (h > 3 && x % 5 === 0) box(x, -h + 2, 3, random() * 4, night);
    if (h > 2) box(x, -h, 1, 1, sun);
  }
  box(-42, 0, 90, 1, night);
  box(-48, 1, 15, 1, color('#f4e8fd', '#a49bdb'));
  box(-17, 1, 24, 1, color('#f4e8fd', '#a49bdb'));
  pine(-15, -8, 17, shadow, rock);
  pine(-21, -6, 12, shadow, rock);
  pine(14, -10, 23, night, shadow);
  pine(22, -11, 34, shadow, rock);
  pine(30, -9, 27, night, shadow);
  pine(38, -9, 40, night, shadow);
  pine(48, -10, 27, night, shadow);
  for (let i = 0; i < 37; i++) {
    const r = 5 + Math.floor(i / 11),
      band = (i >= 6 && i < 13) || (i >= 23 && i < 30);
    box(-r, -45 + i, r * 2 + 1, 1, night);
    box(-r + 1, -45 + i, 2 * r - 1, 1, band ? color('#6251dc', '#5445a7') : color('#fff6e8', '#bdbdea'));
    box(2, -45 + i, r - 2, 1, band ? color('#47379e', '#322c72') : color('#b3abef', '#777ab5'));
    box(-r + 1, -45 + i, 2, 1, band ? color('#9679ff', '#8a72ed') : color('#fffdfc', '#faf2d6'));
  }
  box(-2, -15, 4, 7, night);
  box(-1, -16, 2, 1, night);
  box(-2, -29, 2, 4, night);
  box(-2, -42, 2, 2, night);
  box(-8, -47, 17, 3, night);
  box(-7, -45, 13, 1, shadow);
  box(-5, -55, 11, 9, night);
  box(-4, -54, 9, 7, '#ffb06a');
  box(-3, -54, 5, 6, '#fff7b7');
  for (let i = -8; i <= 8; i += 4) box(i, -50, 1, 4, night);
  box(-8, -50, 17, 1, night);
  box(-7, -56, 15, 2, night);
  for (let i = 0; i < 5; i++) {
    box(-6 + i, -57 - i, 13 - 2 * i, 1, night);
    box(-5 + i, -57 - i, 7 - i, 1, color('#735ef2', '#7962da'));
  }
  box(0, -66, 1, 5, night);
  box(1, -66, 6, 3, '#f08177');
  box(7, -65, 2, 2, '#f08177');
  if (isNight) {
    box(-2, -29, 2, 4, '#ffc879');
    box(-2, -42, 2, 2, '#fff4bd');
    box(-1, -14, 2, 4, '#ffc570');
    box(-4, -54, 9, 5, '#ffbd46');
    box(-3, -54, 6, 4, '#fffbd0');
    const power = 0.84 + 0.16 * Math.cos(t * 1.24);
    ctx.globalAlpha = power;
    glow(0, -52, 27, '#ffc05088', '#fc8d3600');
    glow(0, -52, 13, '#ffde81cf', '#ffab2000');
    ctx.globalAlpha = 1;
    box(-2, -54, 4, 4, '#fffde8');
  }
  pixelScale = 1;
  ctx.restore();

  // Wooden pier and a pixel version of the MCPier terminal mascot.
  const dockY = phone ? 14 : compact ? 6 : 16;
  const edge = phone ? 57 : compact ? 48 : Math.round(W * 0.126);
  ctx.save();
  ctx.translate(edge, dockY);
  const wood = color('#805a80', '#504167'),
    plank = color('#df9474', '#9f6a72'),
    light = color('#ffcb93', '#e2977b');
  for (let i = 0; i < 18; i++) box(-edge, i + 5, edge - random() * 9, 1, '#51458c54');
  for (let x = -6; x > -edge - 4; x -= 21) {
    line(x, 4, x - 10, 14, night);
    line(x - 1, 4, x - 11, 14, night);
    box(x - 3, 3, 6, 14, night);
    box(x - 2, 5, 2, 11, wood);
    box(x + 1, 5, 1, 11, '#604777');
    box(x - 5, 17, 11, 1, '#efdbff');
    box(x - 2, 19, 7, 1, '#6755b9');
  }
  box(-edge, 0, edge, 5, night);
  box(-edge, 1, edge - 1, 2, wood);
  box(-edge, -2, edge, 2, plank);
  for (let j = -1; j >= -edge; j -= 8) {
    box(j, -2, 1, 2, wood);
    box(j - 5, -2, 5, 1, light);
  }
  for (let x = -edge + 6; x < -35; x += 19) {
    box(x - 3, -11, 6, 15, night);
    box(x - 2, -10, 3, 13, wood);
    box(x, -9, 1, 11, plank);
    box(x - 2, -11, 4, 2, light);
  }
  // A short sidestep, a planted stance, then a wave with the right plug.
  const beat = t % 10;
  const step = beat < 1.4 ? beat / 1.4 : beat < 5 ? 1 : beat < 6.4 ? (6.4 - beat) / 1.4 : 0;
  const stride = step > 0 && step < 1;
  const bounce = stride ? Math.round(Math.abs(Math.sin(step * 3 * Math.PI))) : 0;
  ctx.translate(-19 - Math.round(5 * step), -2 - bounce);
  const dark = color('#272044', '#11102c'),
    blue = color('#6347ec', '#9073ff'),
    deep = color('#4732bc', '#5d42d4'),
    lilac = color('#ac96ff', '#d4bcff');
  for (const dir of [1, -1]) {
    ctx.save();
    ctx.scale(dir, 1);
    for (let k = 0; k < 3; k++) {
      const a = 3 + k * 2,
        b = 5 + k * 3 + (stride ? Math.round(Math.sin(step * 6 * Math.PI + k) * dir) : 0);
      line(a, -4 - k, b, -2 - k, dark);
      line(a, -3 - k, b, -1 - k, dark);
      box(b, -2 - k, 2, 2 + k, dark);
      box(b, -2 - k, 1, k + 1, blue);
    }
    box(3, -17, 3, 6, dark);
    box(4, -16, 1, 2, '#f3e7ff');
    box(8, -10, 7, 4, dark);
    box(12, -14, 4, 7, dark);
    box(9, -9, 5, 2, blue);
    const wave =
      dir === 1 && beat > 2 && beat < 4.4
        ? Math.round(3 * Math.abs(Math.sin(((beat - 2) * Math.PI) / 0.8)))
        : 0;
    box(12, -14 - wave, 4, 6 + wave, dark);
    box(13, -14 - wave, 2, 6 + wave, blue);
    ctx.translate(0, -wave);
    box(10, -19, 8, 6, dark);
    box(11, -14, 6, 2, dark);
    box(11, -22, 2, 4, dark);
    box(15, -22, 2, 4, dark);
    box(11, -18, 6, 4, blue);
    box(12, -14, 4, 1, deep);
    box(11, -18, 5, 1, lilac);
    ctx.restore();
  }
  box(-7, -14, 14, 12, dark);
  box(-9, -12, 18, 9, dark);
  box(-10, -10, 20, 6, dark);
  box(-7, -13, 14, 10, blue);
  box(-8, -12, 16, 8, blue);
  box(-9, -10, 18, 6, deep);
  box(-6, -13, 12, 1, lilac);
  box(-7, -11, 14, 7, dark);
  box(-8, -10, 16, 5, dark);
  line(-4, -9, -2, -7, 'white');
  line(-4, -5, -2, -7, 'white');
  if (t % 1.6 < 1.1) box(1, -6, 4, 1, '#f2eaff');
  ctx.restore();
  for (const [x, y] of [
    [edge - 42, dockY - 23],
    [edge - 5, dockY - 32],
    [edge + 3, dockY - 25],
  ]) {
    if (Math.cos(t * 2 + x) < -0.5) continue;
    box(x - 1, y, 3, 1, '#fffdde');
    box(x, y - 2, 1, 5, '#fffdde');
  }
}
const motion = find('#motion');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let paused = reduceMotion.matches,
  inView = false,
  elapsed = 0,
  lastFrame = 0,
  animation;
function animate(now) {
  if (now - lastFrame >= 1000 / 15) {
    elapsed += lastFrame ? Math.min(now - lastFrame, 180) / 1000 : 0;
    lastFrame = now;
    drawHarbor(elapsed);
  }
  animation = requestAnimationFrame(animate);
}
function syncAnimation() {
  cancelAnimationFrame(animation);
  lastFrame = 0;
  motion.title = paused ? 'Play animation' : 'Pause animation';
  motion.setAttribute('aria-label', motion.title);
  motion.querySelector('path').setAttribute('d', paused ? 'M7 5 18 12 7 19Z' : 'M8 5v14M16 5v14');
  if (!paused && inView && !document.hidden) animation = requestAnimationFrame(animate);
}
motion.onclick = () => {
  paused = !paused;
  syncAnimation();
};
reduceMotion.onchange = (e) => {
  paused = e.matches;
  syncAnimation();
};
document.addEventListener('visibilitychange', syncAnimation);
new IntersectionObserver(([entry]) => {
  inView = entry.isIntersecting;
  syncAnimation();
}).observe(canvas);
// `theme.js` says when the colours changed.
window.addEventListener('mcpier-theme', () => {
  backdropReady = false;
  drawHarbor(elapsed);
});
new ResizeObserver(() => {
  backdropReady = false;
  drawHarbor(elapsed);
}).observe(canvas);
drawHarbor(elapsed);
syncAnimation();
