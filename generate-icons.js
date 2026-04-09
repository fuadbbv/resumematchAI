// generate-icons.js
// Run once with Node.js if you need placeholder icons:
//   node generate-icons.js
// Or open generate-icons.html in Chrome and save the downloads.

// This script outputs base64 PNG data for each icon size.
// For production, replace with actual designed icons.

const { createCanvas } = (() => {
  try { return require('canvas'); }
  catch { return { createCanvas: null }; }
})();

const sizes = [16, 48, 128];

if (createCanvas) {
  const fs = require('fs');
  const path = require('path');
  
  const dir = path.join(__dirname, 'icons');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir);

  sizes.forEach(size => {
    const canvas = createCanvas(size, size);
    const ctx = canvas.getContext('2d');

    // Background
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#1a2040');
    grad.addColorStop(1, '#0f1117');
    ctx.fillStyle = grad;
    roundRect(ctx, 0, 0, size, size, size * 0.22);
    ctx.fill();

    // Document lines
    const pad = size * 0.2;
    const lw = size * 0.08;
    ctx.strokeStyle = '#4a6cf7';
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';

    const lineY = [0.38, 0.52, 0.66];
    const lineW = [0.65, 0.5, 0.6];

    lineY.forEach((y, i) => {
      ctx.beginPath();
      ctx.moveTo(pad, size * y);
      ctx.lineTo(pad + size * lineW[i], size * y);
      ctx.stroke();
    });

    // Accent dot
    ctx.fillStyle = '#22c98e';
    ctx.beginPath();
    ctx.arc(size * 0.75, size * 0.68, size * 0.09, 0, Math.PI * 2);
    ctx.fill();

    const buf = canvas.toBuffer('image/png');
    fs.writeFileSync(path.join(dir, `icon${size}.png`), buf);
    console.log(`✓ icons/icon${size}.png`);
  });
} else {
  console.log('canvas package not available. Use the HTML generator instead.');
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
