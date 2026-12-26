import type { ComponentChildren } from 'preact';
import type { Signal } from '@preact/signals';
import { hexToRgb } from '../core/image.ts';
import { NO_ADJUST, type Adjust } from '../core/adjust.ts';
import type { Halftone, Mode, Shape } from '../core/halftone.ts';
import { DEFAULT_MODEL, type Provider } from '../cloud.ts';
import type { Backing, CutMethod, Kind } from '../protocol.ts';
import { Icon } from './icons.tsx';
import { num, t, type Key } from './i18n.ts';
import * as S from './store.ts';

export function Slide(p: { label: string; value: number; min: number; max: number; step?: number; show?: string; hint?: string; mid?: boolean; on: (v: number) => void; reset?: number }) {
  const f = (p.value - p.min) / (p.max - p.min), z = p.mid ? (0 - p.min) / (p.max - p.min) : 0;
  return (
    <label class="slide">
      <span class="row"><span>{p.label}</span><output onDblClick={() => p.reset !== undefined && p.on(p.reset)}>{p.show ?? num(p.value, 1)}</output></span>
      <input type="range" min={p.min} max={p.max} step={p.step ?? 1} value={p.value} style={{ '--a': `${Math.min(f, z) * 100}%`, '--b': `${Math.max(f, z) * 100}%` }} onInput={(e) => p.on(Number(e.currentTarget.value))} />
      {p.hint && <small>{p.hint}</small>}
    </label>
  );
}
export function Check(p: { label: string; on: boolean; set: (v: boolean) => void; hint?: string }) {
  return <label class="check"><input type="checkbox" checked={p.on} onChange={(e) => p.set(e.currentTarget.checked)} /><i /><span>{p.label}{p.hint && <small>{p.hint}</small>}</span></label>;
}
export function Seg<T extends string | number>(p: { label?: string; items: readonly T[]; value: T; name: (v: T) => string; set: (v: T) => void; cols?: number }) {
  return <div class="field">{p.label && <span class="lab">{p.label}</span>}<div class="seg" role="radiogroup" aria-label={p.label} style={p.cols ? { gridTemplateColumns: `repeat(${p.cols}, 1fr)` } : {}}>{p.items.map((v) => <button role="radio" aria-checked={v === p.value} onClick={() => p.set(v)}>{p.name(v)}</button>)}</div></div>;
}
const Colour = (p: { label: string; value: string; set: (v: string) => void; quick?: string[] }) => (
  <div class="field"><span class="lab">{p.label}</span><div class="sw">{(p.quick ?? []).map((c) => <button class={c === p.value ? 'on' : ''} style={{ background: c }} aria-label={c} onClick={() => p.set(c)} />)}<input type="color" value={p.value} aria-label={p.label} onInput={(e) => p.set(e.currentTarget.value)} /></div></div>
);
const Group = (p: { title?: string; children: ComponentChildren }) => <div class="group">{p.title && <h3>{p.title}</h3>}{p.children}</div>;
const bind = (s: Signal<number>) => (v: number) => (s.value = v);
const busy = () => !!S.busy.value;

function sizeText() { return S.sizeName.value === 'custom' ? `${num(S.customSize.value[0], 1)} × ${num(S.customSize.value[1], 1)} cm` : S.sizeName.value; }

export function Analysis() {
  const i = S.info.value;
  if (!i) return null;
  const cm = (px: number) => num((px / 300) * 2.54, 1);
  const real = Math.min(...[[S.box.value[0], i.w], [S.box.value[1], i.h]].map(([c, p]) => c / p));
  const d = Math.round(2.54 / real), lv = d < 150 ? 'low' : d < 250 ? 'mid' : 'ok';
  return (
    <div class={`meter ${lv}`}>
      <div class="big"><b>{d}</b><span>DPI</span><em>{t('atSize', { s: sizeText() })}</em></div>
      <div class="bar"><i style={{ width: `${Math.min(100, (d / 300) * 100)}%` }} /></div>
      <dl><dt>{t('size')}</dt><dd>{num(i.w)} × {num(i.h)} px</dd><dt>{t('maxPrint')}</dt><dd>{cm(i.w)} × {cm(i.h)} cm</dd></dl>
      <p>{t(lv === 'low' ? 'dpiLow' : lv === 'mid' ? 'dpiMid' : 'dpiOk')}{i.softness > 1.4 && <> {t('soft', { w: num(i.w / i.softness), h: num(i.h / i.softness) })}</>}</p>
    </div>
  );
}

function Perjelas() {
  const p = S.provider.value;
  return (
    <>
      <Analysis />
      <Group>
        <Seg<Kind> label={t('kind')} items={['otomatis', 'ilustrasi', 'foto', 'cepat']} value={S.kind.value} name={(v) => t(`k_${v}`)} set={(v) => (S.kind.value = v)} cols={2} />
        <details><summary>{t('advanced')}</summary>
          <Slide label={t('rescue')} min={0} max={6} step={0.5} value={S.reduce.value} show={S.reduce.value ? `${num(S.reduce.value, 1)}×` : t('rescueAuto', { n: num(S.info.value?.softness ?? 1, 1) })} hint={t('rescueHint')} on={bind(S.reduce)} />
          <Slide label={t('strength')} min={20} max={100} value={S.strength.value} show={`${S.strength.value}%`} on={bind(S.strength)} />
          <Seg label={t('device')} items={['auto', 'cpu', 'gpu'] as const} value={S.device.value} name={(v) => t(`d_${v}`)} set={(v) => (S.device.value = v)} />
        </details>
      </Group>
      <Group>
        <details class="cloud"><summary><Icon n="globe" s={17} />{t('redraw')}</summary>
          <p class="note">{t('redrawText')}</p>
          <Seg<Provider> label={t('provider')} items={['openai', 'gemini']} value={p} name={(v) => (v === 'openai' ? 'OpenAI' : 'Google Gemini')} set={(v) => (S.provider.value = v)} />
          <label class="field"><span class="lab">{t('apiKey')}</span><input type="password" autocomplete="off" spellcheck={false} value={S.keys.value[p]} onInput={(e) => (S.keys.value = { ...S.keys.value, [p]: e.currentTarget.value })} /><small>{t('keyHint')}</small></label>
          <label class="field"><span class="lab">{t('model')}</span><input value={S.models.value[p]} placeholder={DEFAULT_MODEL[p]} spellcheck={false} onInput={(e) => (S.models.value = { ...S.models.value, [p]: e.currentTarget.value })} /></label>
          <label class="field"><span class="lab">{t('exactText')}</span><input value={S.exactText.value} placeholder={t('exactHint')} onInput={(e) => (S.exactText.value = e.currentTarget.value)} /></label>
          <label class="field"><span class="lab">{t('note')}</span><input value={S.redrawNote.value} onInput={(e) => (S.redrawNote.value = e.currentTarget.value)} /></label>
          <button class="btn wide" disabled={busy()} onClick={() => void S.runRedraw()}>{t('redrawDo')}</button>
        </details>
        {S.enhanced.value && <button class="link" disabled={busy()} onClick={() => void S.runReset()}>{t('resetImg')}</button>}
      </Group>
      <div class="acts"><button class="btn main wide" disabled={busy()} onClick={() => void S.runAuto()}>{t('auto')}</button><button class="btn wide" disabled={busy()} onClick={() => void S.runEnhance()}>{t('onlyEnhance')}</button></div>
    </>
  );
}

const USED: Record<string, Key> = { warna: 'usedColour', kain: 'usedSheet', gabungan: 'usedBoth', ai: 'usedAi', alpha: 'usedAlpha' };
function Latar() {
  const m = S.method.value, tl = S.tool.value, st = S.cutState.value;
  return (
    <>
      <Group>
        <Seg<CutMethod> label={t('method')} items={['otomatis', 'warna', 'ai']} value={m} name={(v) => t(`m_${v}`)} set={(v) => (S.method.value = v)} cols={3} />
        <p class="note">{t(`h_${m}`)}</p>
        {(m === 'otomatis' || m === 'warna') && <>
          <Slide label={t('tolerance')} min={0} max={100} value={S.tolerance.value} on={bind(S.tolerance)} />
          <Check label={t('holes')} hint={t('holesHint')} on={S.holes.value} set={(v) => (S.holes.value = v)} />
          <Check label={t('flatten')} on={S.flatten.value} set={(v) => (S.flatten.value = v)} />
        </>}
        <button class="btn main wide" disabled={busy()} onClick={() => void S.runCut()}>{t('cutDo')}</button>
        {st && <p class="status"><Icon n="ok" s={16} />{t(USED[st.used] ?? 'usedHand')}</p>}
        {st && <button class="link" disabled={busy()} onClick={() => void S.runUncut()}>{t('uncut')}</button>}
      </Group>
      <Group title={t('fix')}>
        <div class="tools">{(['geser', 'hapus', 'pulih', 'tongkat'] as const).map((v) => <button aria-pressed={tl === v} onClick={() => (S.tool.value = v)}><Icon n={v} /><span>{t(`t_${v}`)}</span></button>)}</div>
        {(tl === 'hapus' || tl === 'pulih') && <Slide label={t('brush')} min={3} max={120} value={S.brushSize.value} on={bind(S.brushSize)} />}
        {tl === 'tongkat' && <><Slide label={t('wandTol')} min={2} max={100} value={S.wandTol.value} on={bind(S.wandTol)} /><Check label={t('everywhere')} on={S.everywhere.value} set={(v) => (S.everywhere.value = v)} /></>}
        <button class="btn wide" disabled={!S.undoN.value || busy()} onClick={() => void S.undo()}><Icon n="undo" s={17} />{t('undo')}</button>
      </Group>
    </>
  );
}

function Rapikan() {
  const a = S.adj.value, set = <K extends keyof Adjust>(k: K) => (v: Adjust[K]) => (S.adj.value = { ...a, [k]: v });
  const sg = (v: number) => (v > 0 ? '+' : '') + num(v, 1);
  return (
    <>
      <Group title={t('edges')}>
        <Slide label={t('edge')} mid min={-3} max={3} step={0.5} value={a.edge} show={`${sg(a.edge)} px`} hint={t('edgeHint')} on={set('edge')} reset={0} />
        <Slide label={t('smooth')} min={0} max={8} step={0.5} value={a.smooth} show={`${num(a.smooth, 1)} px`} on={set('smooth')} reset={0} />
        <Check label={t('specks')} on={a.specks} set={set('specks')} />
        <Check label={t('hard')} hint={t('hardHint')} on={a.hard} set={set('hard')} />
      </Group>
      <Group title={t('colours')}>
        <Slide label={t('bright')} mid min={-100} max={100} value={a.bright} show={sg(a.bright)} on={set('bright')} reset={0} />
        <Slide label={t('contrast')} mid min={-100} max={100} value={a.contrast} show={sg(a.contrast)} on={set('contrast')} reset={0} />
        <Slide label={t('sat')} mid min={-100} max={100} value={a.sat} show={sg(a.sat)} on={set('sat')} reset={0} />
      </Group>
      <button class="btn wide" onClick={() => (S.adj.value = { ...NO_ADJUST })}>{t('resetAdj')}</button>
    </>
  );
}

const SHAPES: Shape[] = ['bulat', 'elips', 'belah', 'kotak', 'garis', 'silang', 'acak'];
function HalftoneP() {
  const h = S.ht.value, set = <K extends keyof Halftone>(k: K) => (v: Halftone[K]) => (S.ht.value = { ...h, [k]: v });
  const hex = (c: number[]) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  return (
    <>
      <Group>
        <Check label={t('htOn')} on={S.htOn.value} set={(v) => (S.htOn.value = v)} />
      </Group>
      <fieldset disabled={!S.htOn.value}>
        <Group>
          <Seg<Mode> label={t('htWhat')} items={['kaos', 'transparan', 'hemat', 'satu', 'cmyk']} value={h.mode} name={(v) => t(`x_${v}`)} set={(v) => (S.ht.value = { ...h, mode: v, lpi: v === 'cmyk' ? 30 : h.lpi })} cols={1} />
          <p class="note">{t(`i_${h.mode}`)}</p>
          {(h.mode === 'kaos' || h.mode === 'satu') && <Colour label={t('shirt')} value={S.shirt.value} set={(v) => (S.shirt.value = v)} quick={['#16181a', '#000000', '#ffffff', '#8f1d22', '#1c3a6e']} />}
          {h.mode === 'satu' && <Colour label={t('ink')} value={hex(h.ink)} set={(v) => set('ink')(hexToRgb(v))} quick={['#ffffff', '#111111', '#e5431c', '#ffd400']} />}
        </Group>
        <Group>
          <div class="field"><span class="lab">{t('shape')}</span><div class="shapes">{SHAPES.map((s) => <button aria-pressed={h.shape === s} aria-label={t(s)} title={t(s)} onClick={() => set('shape')(s)}><Dots s={s} /></button>)}</div></div>
          <Slide label={t('lpi')} min={15} max={65} value={h.lpi} show={`${h.lpi} LPI`} hint={t('dotSize', { a: num(25.4 / h.lpi, 2), b: h.lpi })} on={set('lpi')} />
          {h.shape !== 'acak' && <Slide label={t('angle')} min={0} max={90} step={0.5} value={h.angle} show={`${num(h.angle, 1)}°`} on={set('angle')} />}
          {h.mode === 'hemat' && <Slide label={t('density')} min={20} max={98} value={h.density} show={`${h.density}%`} on={set('density')} />}
          {(h.mode === 'kaos' || h.mode === 'satu' || h.mode === 'cmyk') && <>
            <Slide label={t('lo')} min={0} max={60} value={h.lo} show={`${h.lo}%`} on={set('lo')} />
            <Slide label={t('hi')} min={30} max={100} value={h.hi} show={`${h.hi}%`} on={set('hi')} />
            <Slide label={t('gamma')} min={0.4} max={2.5} step={0.05} value={h.gamma} show={num(h.gamma, 2)} on={set('gamma')} reset={1} />
          </>}
          <Slide label={t('minDot')} min={0} max={25} value={h.minDot} show={`${h.minDot}%`} on={set('minDot')} />
          <Check label={t('hardDot')} on={h.hard} set={set('hard')} />
          {S.htOn.value && S.after.value && <p class="status">{t('inkUse', { n: num(S.after.value.ink * 100) })}</p>}
        </Group>
      </fieldset>
    </>
  );
}
function Dots({ s }: { s: Shape }) {
  const c = [6, 14, 22];
  const f: Record<Shape, (x: number, y: number, r: number) => ComponentChildren> = {
    bulat: (x, y, r) => <circle cx={x} cy={y} r={r} />, elips: (x, y, r) => <ellipse cx={x} cy={y} rx={r * 1.25} ry={r * 0.75} />,
    belah: (x, y, r) => <path d={`M${x} ${y - r * 1.2}l${r * 1.2} ${r * 1.2}l${-r * 1.2} ${r * 1.2}l${-r * 1.2} ${-r * 1.2}z`} />, kotak: (x, y, r) => <rect x={x - r} y={y - r} width={2 * r} height={2 * r} />,
    garis: (x, y, r) => (x === 6 ? <rect x="2" y={y - r * 0.7} width="24" height={r * 1.4} /> : null), silang: (x, y, r) => <path d={`M${x - r} ${y}h${2 * r}M${x} ${y - r}v${2 * r}`} stroke="currentColor" stroke-width={r * 0.8} />,
    acak: (x, y, r) => <><rect x={x - r + (y % 3)} y={y - 2} width="3" height="3" /><rect x={x + (x % 3)} y={y + 1 - (x % 2)} width="3" height="3" /></>,
  };
  return <svg viewBox="0 0 28 28" width="28" height="28" fill="currentColor">{c.flatMap((y, j) => c.map((x) => f[s](x, y, 3.4 - j * 0.8)))}</svg>;
}

function Vektor() {
  const o = S.vecOpt.value, v = S.svg.value;
  return (
    <>
      <Group>
        <p class="note">{t('vecHint')}</p>
        <Slide label={t('nColours')} min={0} max={48} value={o.colours} show={o.colours ? String(o.colours) : t('autoN')} on={(n) => (S.vecOpt.value = { ...o, colours: n === 1 ? 2 : n })} />
        <Slide label={t('detail')} min={0} max={100} value={o.detail} on={(n) => (S.vecOpt.value = { ...o, detail: n })} />
        <Slide label={t('curve')} min={0} max={100} value={o.smooth} on={(n) => (S.vecOpt.value = { ...o, smooth: n })} />
        <button class={`btn wide ${v ? '' : 'main'}`} disabled={busy()} onClick={() => void S.runVector()}>{t('vecDo')}</button>
      </Group>
      {v && <Group>
        <p class="status">{t('vecStat', { n: v.colours.length, m: num(v.nodes) })}</p>
        <div class="pal">{v.colours.map((c) => { const off = S.hidden.value.includes(c.hex); return <button class={off ? 'off' : ''} style={{ background: c.hex }} title={`${c.hex} ${num(c.share * 100, 1)}%`} aria-label={c.hex} aria-pressed={!off} onClick={() => (S.hidden.value = off ? S.hidden.value.filter((h) => h !== c.hex) : [...S.hidden.value, c.hex])} />; })}</div>
        <div class="acts in"><button class="btn main wide" disabled={busy()} onClick={() => void S.runExportVector('svg')}><Icon n="save" s={17} />{t('saveSvg')}</button><div class="two"><button class="btn" disabled={busy()} onClick={() => void S.runExportVector('pdf')}>{t('savePdfV')}</button><button class="btn" disabled={busy()} onClick={() => void S.runExportVector('eps')}>{t('saveEps')}</button></div></div>
        <p class="note">{t('vecOpen')}</p>
      </Group>}
    </>
  );
}

function Cetak() {
  const a = S.after.value, d = S.dpi.value, cs = S.customSize.value, i = S.info.value!;
  const cm = (px: number) => num((px / d) * 2.54, 1);
  const have = S.enhanced.value ?? i, eff = a ? Math.round(Math.min(d, (Math.max(have.w, have.h) / Math.max(a.outW, a.outH)) * d)) : d;
  const notes: [boolean, string][] = [];
  if (S.backing.value === 'transparan' && !S.cutState.value) notes.push([false, t('c_bg')]);
  if (S.backing.value === 'transparan' && a && a.semi > 0.05 && !S.adj.value.hard) notes.push([false, t('c_semi')]);
  if (eff < 170) notes.push([false, t('c_res', { n: eff })]);
  if (!notes.length) notes.push([true, t('c_ok')]);
  if (S.htOn.value) notes.push([true, t('c_ht')]);
  const dim = (k: 0 | 1, lab: string) => <label class="field"><span class="lab">{lab} (cm)</span><input type="number" min="1" max="120" step="0.5" value={cs[k]} onInput={(e) => { const v = Number(e.currentTarget.value); if (v >= 1 && v <= 120) S.customSize.value = k ? [cs[0], v] : [v, cs[1]]; }} /></label>;
  return (
    <>
      <Group>
        <label class="field"><span class="lab">{t('printSize')}</span><select value={S.sizeName.value} onChange={(e) => (S.sizeName.value = e.currentTarget.value)}>{Object.entries(S.SIZES).map(([k, v]) => <option value={k}>{k.includes('×') ? `${k} cm` : `${k} (${num(v[0], 1)} × ${num(v[1], 1)} cm)`}</option>)}<option value="custom">{t('custom')}</option></select></label>
        {S.sizeName.value === 'custom' && <div class="two">{dim(0, t('width'))}{dim(1, t('height'))}</div>}
        <Seg label={t('dpi')} items={[150, 300, 600]} value={d} name={(v) => `${v} DPI`} set={(v) => (S.dpi.value = v)} />
        {a && <p class="status">{t('result', { w: cm(a.outW), h: cm(a.outH), x: num(a.outW), y: num(a.outH) })}</p>}
        <Check label={t('trim')} on={S.trim.value} set={(v) => (S.trim.value = v)} />
        <Check label={t('page')} on={S.page.value} set={(v) => (S.page.value = v)} />
        <Check label={t('crisp')} hint={t('crispHint')} on={S.crisp.value} set={(v) => (S.crisp.value = v)} />
      </Group>
      <Group>
        <Seg<Backing> label={t('backing')} items={['transparan', 'asli', 'hijau', 'hitam', 'putih', 'lain']} value={S.backing.value} name={(v) => t(`b_${v}`)} set={(v) => (S.backing.value = v)} cols={3} />
        {S.backing.value === 'lain' && <Colour label={t('b_lain')} value={S.backColour.value} set={(v) => (S.backColour.value = v)} />}
      </Group>
      <Group title={t('check')}>{notes.map(([ok, s]) => <p class={`status ${ok ? '' : 'warn'}`}><Icon n={ok ? 'ok' : 'warn'} s={16} />{s}</p>)}</Group>
      <div class="acts"><button class="btn main wide" disabled={busy()} onClick={() => void S.runExport('png')}><Icon n="save" s={17} />{t('savePng', { d })}</button><button class="btn wide" disabled={busy()} onClick={() => void S.runExport('pdf')}>{t('savePdf')}</button></div>
    </>
  );
}

export const STAGES: S.Stage[] = ['perjelas', 'latar', 'rapikan', 'halftone', 'vektor', 'cetak'];
export function Panel() {
  const s = S.stage.value, X = { perjelas: Perjelas, latar: Latar, rapikan: Rapikan, halftone: HalftoneP, vektor: Vektor, cetak: Cetak }[s];
  return <aside class="panel" aria-label={t('panel')}><h2>{t(`s_${s}` as Key)}</h2><X /></aside>;
}
