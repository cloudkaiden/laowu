/* 通用绘制：圆角、文本、猫、场地、恐惧条。
 * 只做渲染；不参与任何判定。
 */
'use strict';

const FONT = '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif';
let FONT_SCALE = 1;

function setFontScale(s) {
  const v = Number(s) || 1;
  FONT_SCALE = Math.max(0.9, Math.min(1.25, v));
}

const COL = {
  bg0: '#151d2e', bg1: '#080a10',
  panel: '#111827', panel2: '#182033', line: '#28344a',
  text: '#eef3fb', dim: '#8c9ab1', faint: '#5b687e',
  red: '#ff5d73', green: '#5be49b', purple: '#b18cff',
  yellow: '#ffd166', orange: '#ff9f43', cyan: '#5ad7ff',
  white: '#ffffff'
};

function font(ctx, size, weight) {
  ctx.font = (weight || '400') + ' ' + (size * FONT_SCALE).toFixed(1) + 'px ' + FONT;
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function fillRR(ctx, x, y, w, h, r, color) {
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
}

function strokeRR(ctx, x, y, w, h, r, color, lw) {
  rr(ctx, x, y, w, h, r);
  ctx.strokeStyle = color;
  ctx.lineWidth = lw || 1;
  ctx.stroke();
}

function txt(ctx, text, x, y, size, color, align, weight) {
  font(ctx, size, weight);
  ctx.fillStyle = color || COL.text;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

function measure(ctx, text, size, weight) {
  font(ctx, size, weight);
  return ctx.measureText(text).width;
}

function wrap(ctx, text, maxWidth, size, weight) {
  font(ctx, size, weight);
  const out = [];
  let line = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (ch === '\n') { out.push(line); line = ''; continue; }
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) {
      if ('，。、；：！？）」》'.indexOf(ch) >= 0) {
        out.push(line + ch);
        line = '';
      } else {
        out.push(line);
        line = ch;
      }
    } else {
      line = test;
    }
  }
  if (line) out.push(line);
  return out;
}

function circle(ctx, x, y, r, color) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawBackground(ctx, W, H) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, COL.bg0);
  g.addColorStop(1, COL.bg1);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const mg = ctx.createRadialGradient(300, 78, 4, 300, 78, 62);
  mg.addColorStop(0, 'rgba(255,240,205,0.18)');
  mg.addColorStop(1, 'rgba(255,240,205,0)');
  ctx.fillStyle = mg;
  ctx.beginPath();
  ctx.arc(300, 78, 62, 0, Math.PI * 2);
  ctx.fill();
  circle(ctx, 300, 78, 22, 'rgba(255,240,205,0.10)');

  ctx.fillStyle = '#0b101b';
  ctx.fillRect(0, 104, 66, 128);
  ctx.fillRect(W - 58, 128, 58, 104);
  ctx.fillStyle = '#0f1624';
  ctx.fillRect(16, 142, 34, 90);
  ctx.fillRect(W - 42, 158, 26, 74);

  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(0, 112 + i * 28);
    ctx.lineTo(W, 112 + i * 28);
    ctx.stroke();
  }

  ctx.fillStyle = '#0a0e17';
  ctx.fillRect(0, 222, W, H - 222);
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.beginPath();
  ctx.moveTo(0, 222);
  ctx.lineTo(W, 222);
  ctx.stroke();

  const vg = ctx.createRadialGradient(W / 2, 150, 80, W / 2, 150, 260);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

function drawCat(ctx, opts) {
  const x = opts.x;
  const y = opts.y;
  const facing = opts.facing || 1;
  const body = opts.body || '#f4dfbe';
  const accent = opts.accent || COL.cyan;
  const fear = opts.fear || 0;
  const daze = opts.daze || 0;
  const t = Date.now();
  const breathe = Math.sin(t / 700 + (opts.idx || 0) * 1.7) * 1.4;
  const scale = opts.scale || 1;
  const dark = 'rgba(6,8,13,0.55)';

  ctx.save();
  ctx.translate(x, y + breathe * 0.3);
  ctx.scale(facing * scale, scale);

  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath();
  ctx.ellipse(0, 43, 38, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  if (fear >= 70) {
    ctx.strokeStyle = 'rgba(255,93,115,0.55)';
    ctx.lineWidth = 2;
    for (let s = 0; s < 9; s++) {
      const ang = -2.5 + s * 0.28;
      const r1 = 30;
      const r2 = 37 + (s % 2 ? 4 : 0);
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * r1, -16 + Math.sin(ang) * r1);
      ctx.lineTo(Math.cos(ang) * r2, -16 + Math.sin(ang) * r2);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = body;
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-24, 20);
  ctx.quadraticCurveTo(-54, 16 + Math.sin(t / 480 + (opts.idx || 0)) * 8, -48, -12);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(6,8,13,0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = body;
  ctx.strokeStyle = dark;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 18, 33, 24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.ellipse(7, 23, 19, 15, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = body;
  ctx.strokeStyle = dark;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, -18, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-25, -34);
  ctx.lineTo(-23, -58);
  ctx.lineTo(-4, -42);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(10, -42);
  ctx.lineTo(24, -60);
  ctx.lineTo(27, -34);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,140,160,0.35)';
  ctx.beginPath();
  ctx.moveTo(-21, -37);
  ctx.lineTo(-20, -52);
  ctx.lineTo(-9, -42);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(13, -42);
  ctx.lineTo(22, -54);
  ctx.lineTo(23, -37);
  ctx.closePath();
  ctx.fill();

  if (daze > 0) {
    ctx.strokeStyle = COL.purple;
    ctx.lineWidth = 2;
    for (let e = 0; e < 2; e++) {
      ctx.beginPath();
      ctx.arc(e === 0 ? -10 : 10, -22, 5, 0, Math.PI * 1.7);
      ctx.stroke();
    }
  } else if (fear >= 100) {
    ctx.strokeStyle = '#2b1a1e';
    ctx.lineWidth = 2.2;
    for (let k = 0; k < 2; k++) {
      const ex = k === 0 ? -10 : 10;
      ctx.beginPath();
      ctx.moveTo(ex - 4, -26);
      ctx.lineTo(ex + 4, -18);
      ctx.moveTo(ex + 4, -26);
      ctx.lineTo(ex - 4, -18);
      ctx.stroke();
    }
  } else {
    for (let k = 0; k < 2; k++) {
      const ex = k === 0 ? -10 : 10;
      const er = fear >= 70 ? 7 : 5.5;
      circle(ctx, ex, -22, er, '#f7f3e8');
      ctx.strokeStyle = 'rgba(40,32,26,0.35)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(ex, -22, er, 0, Math.PI * 2);
      ctx.stroke();
      circle(ctx, ex + 2.2, -22, fear >= 70 ? 2.4 : 3.1, '#17202e');
      if (fear >= 70) {
        ctx.strokeStyle = 'rgba(255,93,115,0.8)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(ex, -22, er + 1.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  ctx.fillStyle = '#d98a8a';
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.lineTo(-4, -7);
  ctx.lineTo(4, -7);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#4a3b34';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -7);
  ctx.lineTo(0, -4);
  ctx.moveTo(0, -4);
  ctx.quadraticCurveTo(-5, 0, -8, -3);
  ctx.moveTo(0, -4);
  ctx.quadraticCurveTo(5, 0, 8, -3);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1;
  for (let w = 0; w < 3; w++) {
    ctx.beginPath();
    ctx.moveTo(-9, -9 + w * 3);
    ctx.lineTo(-31, -13 + w * 5);
    ctx.moveTo(9, -9 + w * 3);
    ctx.lineTo(31, -13 + w * 5);
    ctx.stroke();
  }

  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-20, 7);
  ctx.quadraticCurveTo(0, 13, 20, 7);
  ctx.stroke();
  circle(ctx, 0, 12, 3, accent);

  if (fear >= 50 && fear < 100) {
    ctx.fillStyle = 'rgba(120,200,255,0.75)';
    ctx.beginPath();
    ctx.moveTo(21, -36);
    ctx.quadraticCurveTo(25, -29, 21, -26);
    ctx.quadraticCurveTo(17, -29, 21, -36);
    ctx.fill();
  }

  ctx.restore();

  if (opts.highlight) {
    ctx.strokeStyle = 'rgba(90,215,255,' + (0.25 + 0.15 * Math.sin(t / 260)).toFixed(2) + ')';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(x, y + 44, 42, 9, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawFearBarSelf(ctx, x, y, w, name, fear, tierLabel) {
  txt(ctx, name, x, y - 12, 10.5, COL.cyan, 'left', '700');
  txt(ctx, Math.round(fear) + ' / 100', x + w, y - 12, 9.5, COL.dim, 'right', '600');
  fillRR(ctx, x, y, w, 10, 5, 'rgba(255,255,255,0.10)');
  const fw = Math.max(0, Math.min(1, fear / 100)) * w;
  if (fw > 0.5) fillRR(ctx, x, y, fw, 10, 5, fearColor(fear));
  strokeRR(ctx, x - 1, y - 1, w + 2, 12, 6, 'rgba(255,255,255,0.10)', 1);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  for (let i = 1; i < 4; i++) ctx.fillRect(x + w * (i * 0.25) - 0.5, y - 1.5, 1, 13);
  if (fear >= 70) {
    const pulse = 0.35 + 0.25 * Math.sin(Date.now() / 220);
    ctx.strokeStyle = 'rgba(255,93,115,' + pulse.toFixed(2) + ')';
    ctx.lineWidth = 1.5;
    rr(ctx, x - 2, y - 2, w + 4, 14, 7);
    ctx.stroke();
  }
  txt(ctx, '外泄 ' + tierLabel, x, y + 18, 8.5, COL.faint, 'left', '500');
}

function drawFearBarOpp(ctx, x, y, w, name, tierIndex, tierLabel, innerFraction) {
  txt(ctx, name, x, y - 12, 10.5, COL.orange, 'left', '700');
  txt(ctx, tierLabel, x + w, y - 12, 10, tierColor(tierIndex), 'right', '700');
  const segW = w / 4;
  for (let i = 0; i < 4; i++) {
    const on = i < tierIndex;
    fillRR(ctx, x + i * segW + 1, y, segW - 2, 10, 5, on ? tierColor(i + 1) : 'rgba(255,255,255,0.10)');
  }
  strokeRR(ctx, x - 1, y - 1, w + 2, 12, 6, 'rgba(255,255,255,0.10)', 1);
  if (tierIndex >= 0) {
    const f = Math.max(0, Math.min(1, innerFraction));
    const segIdx = Math.min(3, Math.max(0, tierIndex - 1));
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(x + segIdx * segW + 1, y + 12, Math.max(1, (segW - 2) * f), 2);
  }
  txt(ctx, '档内强度', x, y + 18, 8.5, COL.faint, 'left', '500');
}

function tierColor(idx) {
  if (idx >= 4) return COL.red;
  if (idx === 3) return COL.orange;
  if (idx === 2) return COL.yellow;
  return COL.green;
}

function fearColor(v) {
  if (v < 25) return COL.green;
  if (v < 50) return COL.yellow;
  if (v < 75) return COL.orange;
  return COL.red;
}

// 内层档内强度：0–1
function innerTierFraction(fear) {
  const f = Math.max(0, Math.min(99.999, fear));
  const idx = Math.min(3, Math.floor(f / 25));
  return (f - idx * 25) / 25;
}

module.exports = {
  FONT: FONT,
  COL: COL,
  setFontScale: setFontScale,
  font: font,
  rr: rr,
  fillRR: fillRR,
  strokeRR: strokeRR,
  txt: txt,
  measure: measure,
  wrap: wrap,
  circle: circle,
  drawBackground: drawBackground,
  drawCat: drawCat,
  drawFearBarSelf: drawFearBarSelf,
  drawFearBarOpp: drawFearBarOpp,
  fearColor: fearColor,
  tierColor: tierColor,
  innerTierFraction: innerTierFraction
};
