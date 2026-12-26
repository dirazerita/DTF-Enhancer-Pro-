import { useEffect, useRef } from 'preact/hooks';
import { signal, useSignalEffect } from '@preact/signals';
import { Icon } from './icons.tsx';
import { lang, t, num } from './i18n.ts';
import * as S from './store.ts';

const zoom = signal(1);
const pan = signal<[number, number]>([0, 0]);
const split = signal(0.5);
/** Halftone sedang terlihat di pratinjau. */
const onDots = () => S.htOn.value && (S.stage.value === 'halftone' || S.stage.value === 'cetak');
const MATS: Record<string, string> = { hitam: '#111315', putih: '#ffffff', abu: '#8b9290', merah: '#b3202a' };

function checker(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, dark: boolean, dpr: number) {
  const m = onDots() ? S.matHt.value : S.mat.value;
  if (m !== 'kotak') { g.fillStyle = m === 'kaos' ? S.shirt.value : MATS[m] ?? m; g.fillRect(x, y, w, h); return; }
  const c = document.createElement('canvas'), n = 9 * dpr;
  c.width = c.height = n * 2;
  const q = c.getContext('2d')!;
  q.fillStyle = dark ? '#2b302f' : '#ffffff'; q.fillRect(0, 0, 2 * n, 2 * n);
  q.fillStyle = dark ? '#363c3b' : '#dfe4e1'; q.fillRect(0, 0, n, n); q.fillRect(n, n, n, n);
  g.save();
  g.fillStyle = g.createPattern(c, 'repeat')!;
  g.translate(x, y); g.fillRect(0, 0, w, h);
  g.restore();
}

/** Kaos digambar sendiri dengan kurva; satuan 100 = lebar badan. */
function tee(g: CanvasRenderingContext2D, cx: number, top: number, u: number, colour: string) {
  const p = (x: number, y: number): [number, number] => [cx + x * u, top + y * u];
  const L = (f: number) => {
    g.beginPath();
    g.moveTo(...p(f * 15, 0));
    g.bezierCurveTo(...p(f * 24, 3), ...p(f * 34, 6), ...p(f * 44, 10));
    g.bezierCurveTo(...p(f * 54, 16), ...p(f * 64, 30), ...p(f * 74, 46));
    g.lineTo(...p(f * 55, 57));
    g.bezierCurveTo(...p(f * 52, 52), ...p(f * 50, 49), ...p(f * 48, 46));
    g.bezierCurveTo(...p(f * 49, 80), ...p(f * 49, 110), ...p(f * 50, 141));
    g.bezierCurveTo(...p(f * 30, 145), ...p(f * 12, 145), ...p(0, 145));
    g.lineTo(...p(0, 9));
    g.bezierCurveTo(...p(f * 9, 9), ...p(f * 14, 5), ...p(f * 15, 0));
    g.closePath();
  };
  g.save();
  g.shadowColor = 'rgba(0,0,0,.28)'; g.shadowBlur = u * 5; g.shadowOffsetY = u * 1.5;
  g.fillStyle = colour;
  for (const f of [1, -1]) { L(f); g.fill(); }
  g.restore();
  g.fillStyle = colour; g.fillRect(cx - u, top + 9 * u, 2 * u, 135 * u);
  const n = parseInt(colour.slice(1), 16), dark = ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) < 90;
  const folds = () => {
    g.save();
    g.beginPath();
    g.lineCap = 'round';
    const line = (a: number[], w: number, light: boolean, o: number) => {
      g.strokeStyle = light ? `rgba(255,255,255,${o})` : `rgba(0,0,0,${o})`; g.lineWidth = w * u; g.filter = `blur(${1.3 * u}px)`;
      g.beginPath(); g.moveTo(...p(a[0], a[1])); g.quadraticCurveTo(...p(a[2], a[3]), ...p(a[4], a[5])); g.stroke();
    };
    const k = dark ? 0.09 : 0.1;
    for (const f of [1, -1]) {
      line([f * 47, 46, f * 40, 62, f * 26, 70], 2.6, dark, k); line([f * 47, 52, f * 42, 74, f * 34, 86], 2, !dark, k * 1.4);
      line([f * 46, 105, f * 34, 118, f * 14, 124], 2.6, dark, k * 0.8); line([f * 45, 12, f * 46, 28, f * 47, 44], 1.6, dark, k * 1.5);
    }
    g.restore();
  };
  // Kerah.
  g.strokeStyle = dark ? 'rgba(255,255,255,.16)' : 'rgba(0,0,0,.16)'; g.lineWidth = 0.5 * u;
  for (const [a, b] of [[15, 9], [18.500, 13]]) { g.beginPath(); g.moveTo(...p(-a, a > 16 ? 1 : 0)); g.bezierCurveTo(...p(-a * 0.75, b * 1.3), ...p(a * 0.75, b * 1.3), ...p(a, a > 16 ? 1 : 0)); g.stroke(); }
  return folds;
}

const INSET = [56, 50];
interface Geo { x: number; y: number; w: number; h: number }

export function Viewer() {
  const cv = useRef<HTMLCanvasElement>(null), host = useRef<HTMLDivElement>(null);
  const geo = useRef<Geo>({ x: 0, y: 0, w: 1, h: 1 });
  const svgImg = useRef<HTMLImageElement | null>(null);
  const live = useRef<{ kind: 'pan' | 'split' | 'brush' | 'crop' | null; sx: number; sy: number; ox: number; oy: number; pts: [number, number][] }>({ kind: null, sx: 0, sy: 0, ox: 0, oy: 0, pts: [] });
  const cropBox = useRef<[number, number, number, number] | null>(null);
  const hover = useRef<[number, number] | null>(null);
  const touches = useRef(new Map<number, [number, number]>());
  const pinch = useRef<{ d: number; z: number } | null>(null);
  const raf = useRef(0);

  const paint = () => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(render);
  };
  const render = () => {
    const c = cv.current, h0 = host.current, a = S.after.value;
    if (!c || !h0) return;
    const dpr = Math.min(3, devicePixelRatio || 1), W = Math.round(h0.clientWidth * dpr), H = Math.round(h0.clientHeight * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    if (!a) return;
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    const dark = S.theme.value === 'dark', b = S.before.value;
    const src: CanvasImageSource = S.stage.value === 'vektor' && svgImg.current ? svgImg.current : a.bmp;
    const bg = S.backing.value === 'transparan' || S.stage.value !== 'cetak';
    const mode = S.cropping.value ? 'potong' : S.page.value && S.stage.value === 'cetak' && S.view.value !== 'kaos' ? 'hasil' : S.view.value;
    // Sisakan tempat untuk tombol tampilan di atas dan pilihan alas di bawah.
    const m = 16 * dpr, top = INSET[0] * dpr, HH = H - top - INSET[1] * dpr, r = a.outW / a.outH, two = mode === 'dampingan', wide = W > H;
    const cw = two && wide ? W / 2 : W, ch = two && !wide ? HH / 2 : HH;
    const fit = Math.min((cw - m * 2) / r, ch - m);
    const h = fit * zoom.value, w = h * r, px = pan.value[0] * dpr, py = pan.value[1] * dpr;
    if (mode === 'kaos') {
      const u = Math.min(W / 156, HH / 150) * zoom.value, cx = W / 2 + px, ty = top + HH / 2 - 73 * u + py;
      const folds = tee(g, cx, ty, u, S.shirt.value);
      // Badan kaos ukuran L kira-kira 52 cm.
      const cm = (100 * u) / 52, dw = Math.min((a.outW / S.dpi.value) * 2.54 * cm, 88 * u), dh = dw / r;
      const y = ty + 24 * u;
      g.drawImage(src, cx - dw / 2, y, dw, dh);
      geo.current = { x: cx - dw / 2, y, w: dw, h: dh };
      folds();
      return;
    }
    const x = (cw - w) / 2 + px, y = top + (ch - h) / 2 + py;
    if (mode === 'potong' && b) {
      g.drawImage(b, x, y, w, h);
      geo.current = { x, y, w, h };
      const q = cropBox.current;
      if (q) {
        const [x0, y0, x1, y1] = [x + Math.min(q[0], q[2]) * w, y + Math.min(q[1], q[3]) * h, x + Math.max(q[0], q[2]) * w, y + Math.max(q[1], q[3]) * h];
        g.fillStyle = 'rgba(10,14,13,.6)'; g.beginPath(); g.rect(x, y, w, h); g.rect(x0, y0, x1 - x0, y1 - y0); g.fill('evenodd');
        g.strokeStyle = S.accent.value; g.lineWidth = 2 * dpr; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
      }
      return;
    }
    const pane = (im: CanvasImageSource, X: number, Y: number, checks: boolean) => { if (checks) checker(g, X, Y, w, h, dark, dpr); g.drawImage(im, X, Y, w, h); };
    const tag = (s: string, X: number, Y: number, right = false) => {
      g.font = `600 ${11.5 * dpr}px "Instrument Sans Variable", sans-serif`;
      const tw = g.measureText(s).width + 14 * dpr, L = right ? X - tw : X;
      g.fillStyle = 'rgba(15,20,19,.82)'; g.fillRect(L, Y, tw, 21 * dpr);
      g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(s, L + 7 * dpr, Y + 11 * dpr);
    };
    if (two) {
      const X2 = wide ? x + W / 2 : x, Y2 = wide ? y : y + HH / 2;
      const clip = (X: number, Y: number, f: () => void) => { g.save(); g.beginPath(); g.rect(X, Y, cw, wide ? H : Y ? H - Y : top + HH / 2); g.clip(); f(); g.restore(); };
      clip(0, 0, () => b && pane(b, x, y, true));
      clip(wide ? W / 2 : 0, wide ? 0 : top + HH / 2, () => pane(src, X2, Y2, bg));
      g.fillStyle = dark ? '#3b4240' : '#c3cac7'; wide ? g.fillRect(W / 2, 0, dpr, H) : g.fillRect(0, top + HH / 2, W, dpr);
      const ty = Math.max(top, y) + 8 * dpr; tag(t('before'), Math.max(0, x) + 8 * dpr, ty); tag(t('after'), Math.max(wide ? W / 2 : 0, X2) + 8 * dpr, wide ? ty : Math.max(top + HH / 2, Y2) + 8 * dpr);
      geo.current = { x: X2, y: Y2, w, h };
    } else {
      pane(src, x, y, bg);
      geo.current = { x, y, w, h };
      if (mode === 'banding' && b) {
        const X = x + w * split.value;
        g.save(); g.beginPath(); g.rect(x, y, w * split.value, h); g.clip();
        pane(b, x, y, true);
        g.restore();
        const y0 = Math.max(0, y), y1 = Math.min(H, y + h), ym = (y0 + y1) / 2;
        g.fillStyle = S.accent.value; g.fillRect(X - dpr, y0, 2 * dpr, y1 - y0);
        g.beginPath(); g.arc(X, ym, 15 * dpr, 0, 7); g.fill();
        g.strokeStyle = '#fff'; g.lineWidth = 2 * dpr; g.lineCap = g.lineJoin = 'round';
        for (const f of [-1, 1]) { g.beginPath(); g.moveTo(X + f * 4 * dpr, ym - 4 * dpr); g.lineTo(X + f * 8 * dpr, ym); g.lineTo(X + f * 4 * dpr, ym + 4 * dpr); g.stroke(); }
        const L = Math.max(0, x) + 10 * dpr, R = Math.min(W, x + w) - 10 * dpr, Y = y0 + 10 * dpr;
        if (X > L + 60 * dpr) tag(t('before'), L, Y);
        if (X < R - 60 * dpr) tag(t('after'), R, Y, true);
      }
    }
    // Jejak kuas selama digoreskan.
    const editing = S.stage.value === 'latar' && (S.tool.value === 'hapus' || S.tool.value === 'pulih');
    if (editing) {
      const q = geo.current, rad = S.brushSize.value * dpr, l = live.current;
      g.strokeStyle = g.fillStyle = S.tool.value === 'hapus' ? 'rgba(229,67,28,.5)' : 'rgba(20,150,120,.5)';
      if (l.kind === 'brush' && l.pts.length) {
        g.lineWidth = rad * 2; g.lineCap = g.lineJoin = 'round'; g.beginPath();
        l.pts.forEach(([u, v], i) => (i ? g.lineTo(q.x + u * q.w, q.y + v * q.h) : g.moveTo(q.x + u * q.w, q.y + v * q.h)));
        if (l.pts.length === 1) g.lineTo(q.x + l.pts[0][0] * q.w + 0.01, q.y + l.pts[0][1] * q.h);
        g.stroke();
      }
      if (hover.current) { g.strokeStyle = '#fff'; g.lineWidth = 3 * dpr; g.beginPath(); g.arc(hover.current[0] * dpr, hover.current[1] * dpr, rad, 0, 7); g.stroke(); g.strokeStyle = '#111'; g.lineWidth = 1 * dpr; g.stroke(); }
    }
  };

  useSignalEffect(() => {
    lang.value; S.after.value; S.before.value; S.view.value; S.theme.value; S.accent.value; S.mat.value; S.matHt.value; S.htOn.value; S.shirt.value; S.stage.value; S.tool.value; S.brushSize.value; S.cropping.value; S.page.value; zoom.value; pan.value; split.value;
    paint();
  });
  useSignalEffect(() => {
    const v = S.svg.value, hid = S.hidden.value;
    if (!v) { svgImg.current = null; paint(); return; }
    let s = v.svg;
    for (const h of hid) s = s.replaceAll(`fill="${h}"`, 'fill="none"');
    const im = new Image(), url = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' }));
    im.onload = () => { svgImg.current = im; paint(); };
    im.src = url;
  });
  useSignalEffect(() => { if (S.cropping.value) { cropBox.current = null; zoom.value = 1; pan.value = [0, 0]; } });
  useSignalEffect(() => { S.info.value; zoom.value = 1; pan.value = [0, 0]; split.value = 0.5; });
  useEffect(() => {
    const o = new ResizeObserver(paint);
    o.observe(host.current!);
    const el = cv.current!;
    const wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0016)); };
    el.addEventListener('wheel', wheel, { passive: false });
    void document.fonts.ready.then(paint);
    return () => { o.disconnect(); el.removeEventListener('wheel', wheel); };
  }, []);

  const zoomAt = (x: number, y: number, k: number) => {
    const h = host.current!, z = Math.min(24, Math.max(0.4, zoom.value * k)), f = z / zoom.value;
    const two = S.view.value === 'dampingan', wide = h.clientWidth > h.clientHeight;
    const pw = two && wide ? h.clientWidth / 2 : h.clientWidth, ph = two && !wide ? h.clientHeight / 2 : h.clientHeight;
    const cx = (x % pw) - pw / 2, cy = two && !wide ? (y % ph) - ph / 2 : y - (INSET[0] + (h.clientHeight - INSET[0] - INSET[1]) / 2);
    pan.value = [cx - (cx - pan.value[0]) * f, cy - (cy - pan.value[1]) * f];
    zoom.value = z;
  };
  const at = (e: PointerEvent): [number, number] => {
    const r = cv.current!.getBoundingClientRect(), d = Math.min(3, devicePixelRatio || 1), q = geo.current;
    return [((e.clientX - r.left) * d - q.x) / q.w, ((e.clientY - r.top) * d - q.y) / q.h];
  };
  const down = (e: PointerEvent) => {
    if (!S.after.value) return;
    cv.current!.setPointerCapture(e.pointerId);
    touches.current.set(e.pointerId, [e.clientX, e.clientY]);
    const l = live.current;
    if (touches.current.size === 2) {
      const [a, b] = [...touches.current.values()];
      pinch.current = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: zoom.value };
      l.kind = null; l.pts = [];
      return;
    }
    const [u, v] = at(e);
    Object.assign(l, { sx: e.clientX, sy: e.clientY, ox: pan.value[0], oy: pan.value[1] });
    const editing = S.stage.value === 'latar' && S.view.value !== 'kaos' && e.button === 0;
    if (S.cropping.value) { l.kind = 'crop'; const c = (n: number) => Math.min(1, Math.max(0, n)); cropBox.current = [c(u), c(v), c(u), c(v)]; }
    else if (editing && S.tool.value === 'tongkat') { l.kind = null; if (u >= 0 && v >= 0 && u < 1 && v < 1) void S.wandAt(u, v); }
    else if (editing && S.tool.value !== 'geser') { l.kind = 'brush'; l.pts = [[u, v]]; }
    else {
      const q = geo.current, d = Math.min(3, devicePixelRatio || 1);
      l.kind = S.view.value === 'banding' && Math.abs((u - split.value) * q.w) < 24 * d && v > -0.02 && v < 1.02 ? 'split' : 'pan';
    }
    paint();
  };
  const move = (e: PointerEvent) => {
    const r = cv.current!.getBoundingClientRect();
    hover.current = e.pointerType === 'mouse' ? [e.clientX - r.left, e.clientY - r.top] : null;
    const l = live.current;
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch.current && touches.current.size === 2) {
      const [a, b] = [...touches.current.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      zoomAt((a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top, ((d / pinch.current.d) * pinch.current.z) / zoom.value);
      return;
    }
    if (l.kind === 'pan') pan.value = [l.ox + e.clientX - l.sx, l.oy + e.clientY - l.sy];
    else if (l.kind === 'split') split.value = Math.min(1, Math.max(0, at(e)[0]));
    else if (l.kind === 'crop' && cropBox.current) { const [u, v] = at(e), c = (n: number) => Math.min(1, Math.max(0, n)); cropBox.current = [cropBox.current[0], cropBox.current[1], c(u), c(v)]; paint(); }
    else if (l.kind === 'brush') { l.pts.push(at(e)); paint(); }
    else if (S.stage.value === 'latar' && S.tool.value !== 'geser') paint();
  };
  const up = (e: PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
    const l = live.current;
    if (l.kind === 'brush' && l.pts.length) {
      const d = Math.min(3, devicePixelRatio || 1);
      void S.stroke(l.pts, (S.brushSize.value * d) / geo.current.w, S.tool.value === 'pulih');
    }
    l.kind = null; l.pts = [];
    paint();
  };

  const views: S.View[] = ['banding', 'dampingan', 'hasil', 'kaos'];
  const onHt = onDots(), matSig = onHt ? S.matHt : S.mat, mats = [...(onHt ? ['kaos'] : []), 'kotak', 'hitam', 'putih', 'abu', 'merah'];
  const doCrop = () => { const q = cropBox.current; if (!q) return; const w = Math.abs(q[2] - q[0]), h = Math.abs(q[3] - q[1]); if (w > 0.02 && h > 0.02) void S.crop({ x: Math.min(q[0], q[2]), y: Math.min(q[1], q[3]), w, h }); };
  return (
    <section class="stage" ref={host}>
      <canvas ref={cv} class={`cv ${S.cropping.value ? 'cross' : S.stage.value === 'latar' && S.tool.value !== 'geser' ? (S.tool.value === 'tongkat' ? 'cross' : 'none') : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => { hover.current = null; paint(); }} aria-label={t('v_hasil')} />
      {S.cropping.value ? (
        <div class="cropbar"><span>{t('cropHelp')}</span><button class="btn" onClick={() => (S.cropping.value = false)}>{t('cancel')}</button><button class="btn main" onClick={doCrop}>{t('cropDo')}</button></div>
      ) : (
        <>
          <div class="views" role="tablist">
            {views.map((v) => <button role="tab" aria-selected={S.view.value === v} onClick={() => { S.view.value = v; zoom.value = 1; pan.value = [0, 0]; }}>{t(`v_${v}`)}</button>)}
          </div>
          <div class="under">
            <div class="mats" aria-label={S.view.value === 'kaos' ? t('shirtColour') : t('matColour')}>
              {S.view.value === 'kaos'
                ? ['#16181a', '#ffffff', '#8f1d22', '#1c3a6e', '#1f5136', '#e8b21c'].map((c) => <button class={S.shirt.value === c ? 'on' : ''} style={{ background: c }} title={c} aria-label={c} onClick={() => (S.shirt.value = c)} />)
                : mats.map((c) => <button class={`${c} ${matSig.value === c ? 'on' : ''}`} style={c === 'kotak' ? {} : { background: c === 'kaos' ? S.shirt.value : MATS[c] }} aria-label={c === 'kaos' ? t('shirtColour') : c} title={c === 'kaos' ? t('shirtColour') : c} onClick={() => (matSig.value = c)} />)}
              {S.view.value === 'kaos' && <input type="color" value={S.shirt.value} aria-label={t('shirtColour')} onInput={(e) => (S.shirt.value = e.currentTarget.value)} />}
            </div>
            <div class="zoom">
              <button aria-label="-" onClick={() => zoomAt(host.current!.clientWidth / 2, host.current!.clientHeight / 2, 1 / 1.4)}><Icon n="minus" s={16} /></button>
              <button class="pct" onClick={() => { zoom.value = 1; pan.value = [0, 0]; }} title={t('fit')}>{num(zoom.value * 100)}%</button>
              <button aria-label="+" onClick={() => zoomAt(host.current!.clientWidth / 2, host.current!.clientHeight / 2, 1.4)}><Icon n="plus" s={16} /></button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
