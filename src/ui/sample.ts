/** Contoh buatan sendiri: desain di atas kaos hitam berlipat, difoto buram dan kecil. */
export async function sampleArt(): Promise<Blob> {
  const w = 620, h = 700, c = new OffscreenCanvas(w, h), g = c.getContext('2d')!;
  g.fillStyle = '#1b1c1f'; g.fillRect(0, 0, w, h);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.filter = 'blur(16px)';
  for (let i = 0; i < 26; i++) {
    g.strokeStyle = i % 2 ? 'rgba(120,125,140,.13)' : 'rgba(0,0,0,.38)'; g.lineWidth = 14 + rnd() * 26;
    const x = rnd() * w * 1.2 - 60, y = rnd() * h;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 40 - rnd() * 80, y + 130, x - 80 + rnd() * 160, y + 280); g.stroke();
  }
  g.filter = 'none';
  const cx = w / 2, cy = 285, P = Math.PI;
  g.fillStyle = '#f0a020';
  for (let i = 0; i < 28; i++) { const a = (i * P) / 14; g.beginPath(); g.moveTo(cx + 206 * Math.cos(a), cy + 206 * Math.sin(a)); g.lineTo(cx + 176 * Math.cos(a - 0.09), cy + 176 * Math.sin(a - 0.09)); g.lineTo(cx + 176 * Math.cos(a + 0.09), cy + 176 * Math.sin(a + 0.09)); g.fill(); }
  const disc = (r: number, f: string) => { g.fillStyle = f; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); };
  disc(178, '#f7d9a0'); disc(168, '#14514a'); disc(156, '#f3b63a');
  g.save(); g.beginPath(); g.arc(cx, cy, 156, 0, 7); g.clip();
  g.fillStyle = '#e5531f'; g.beginPath(); g.arc(cx, cy + 20, 84, 0, 7); g.fill();
  g.fillStyle = '#1f7a5c'; g.beginPath(); g.moveTo(cx - 190, cy + 90); g.lineTo(cx - 80, cy - 20); g.lineTo(cx - 10, cy + 50); g.lineTo(cx + 70, cy - 40); g.lineTo(cx + 190, cy + 90); g.fill();
  g.fillStyle = '#f7f3e6'; g.beginPath(); g.moveTo(cx + 70, cy - 40); g.lineTo(cx + 40, cy - 6); g.lineTo(cx + 62, cy - 12); g.lineTo(cx + 78, cy + 2); g.lineTo(cx + 104, cy - 4); g.fill();
  for (let r = 0; r < 4; r++) { g.fillStyle = ['#0f3d5c', '#1a6a94', '#2f93bf', '#0f3d5c'][r]; g.beginPath(); g.moveTo(cx - 200, cy + 200); for (let x = -200; x <= 200; x += 4) g.lineTo(cx + x, cy + 74 + r * 24 + 8 * Math.sin(x / 15 + r * 1.4)); g.lineTo(cx + 200, cy + 200); g.fill(); }
  g.restore();
  g.fillStyle = '#c3281e'; g.beginPath(); g.moveTo(70, 478); g.lineTo(550, 478); g.lineTo(524, 516); g.lineTo(550, 554); g.lineTo(70, 554); g.lineTo(96, 516); g.fill();
  g.strokeStyle = '#f7d9a0'; g.lineWidth = 5; g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#fff8e8'; g.font = '800 46px "Bricolage Grotesque Variable", Arial, sans-serif'; g.fillText('OMBAK SELATAN', cx, 519);
  g.fillStyle = '#f3b63a'; g.font = '700 27px "Bricolage Grotesque Variable", Arial, sans-serif'; g.fillText('PANTAI KITA, RUMAH KITA', cx, 600);
  const s = new OffscreenCanvas(w, h), q = s.getContext('2d')!;
  q.filter = 'blur(1.5px)'; q.drawImage(c, 0, 0);
  return s.convertToBlob({ type: 'image/jpeg', quality: 0.72 });
}
