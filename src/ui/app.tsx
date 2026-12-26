import { useEffect, useRef } from 'preact/hooks';
import { signal } from '@preact/signals';
import { Icon } from './icons.tsx';
import { lang, t, type Key } from './i18n.ts';
import { Panel, Seg, STAGES } from './panels.tsx';
import { sampleArt } from './sample.ts';
import * as S from './store.ts';
import { Viewer } from './viewer.tsx';

const over = signal(false);
const now = signal(0);
export const Mark = ({ s = 30 }: { s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 32 32" aria-hidden="true"><path d="M16 2.500c5.800 7.200 9.500 11.900 9.500 17.300a9.500 9.500 0 0 1-19 0C6.500 14.400 10.200 9.700 16 2.500z" fill="var(--ac)" /><g fill="var(--pn)"><circle cx="12.200" cy="20" r="2.300" /><circle cx="17.600" cy="20" r="1.700" /><circle cx="22" cy="20" r="1.100" /><circle cx="14.900" cy="24.700" r="1.700" /><circle cx="19.400" cy="24.700" r="1.100" /><circle cx="14.900" cy="15.300" r="1.600" /><circle cx="19.400" cy="15.300" r="1" /></g></svg>
);

// Garis merek pemilik: tulisannya sama persis di kedua bahasa, jadi tidak lewat i18n.
const Brand = () => <p class="brand">Dibuat Oleh : Harindra Darmawan. Powered By <a href="https://vibetool.id" target="_blank" rel="noopener">Vibetool.Id</a></p>;

const pick = (f?: File | null) => { if (f) void S.open(f, f.name); };

function Empty({ choose }: { choose: () => void }) {
  return (
    <main class={`empty ${over.value ? 'over' : ''}`}>
      <div class="drop">
        <div class="film" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <i style={{ '--n': i }} />)}</div>
        <h1>{t('dropTitle')}</h1>
        <p>{t('dropText')}</p>
        <div class="line"><button class="btn main" onClick={choose}><Icon n="image" s={18} />{t('choose')}</button><button class="btn" onClick={async () => S.open(await sampleArt(), 'contoh')}>{t('sample')}</button></div>
        <small>{t('dropFormats')}</small>
      </div>
    </main>
  );
}

function Progress() {
  const b = S.busy.value;
  useEffect(() => { const i = setInterval(() => (now.value = performance.now()), 500); return () => clearInterval(i); }, []);
  if (!b) return null;
  const el = Math.max(now.value, b.at) - b.since, left = b.f > 0.06 && el > 2500 ? (el / b.f) * (1 - b.f) : 0;
  return (
    <div class="busy" role="status">
      <div><b>{t(`p_${b.stage}` as Key)}</b><span>{b.f > 0 ? `${Math.round(b.f * 100)}%` : ''}{left > 1500 ? `, ${t('left', { t: S.duration(left) })}` : ''}</span>{b.stop && <button class="link" onClick={b.stop}>{t('stop')}</button>}</div>
      <div class={`bar ${b.f > 0 ? '' : 'wait'}`}><i style={{ width: `${b.f * 100}%` }} /></div>
    </div>
  );
}

function Settings() {
  const d = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (S.showSettings.value) d.current?.showModal(); else d.current?.close(); }, [S.showSettings.value]);
  return (
    <dialog ref={d} onClose={() => (S.showSettings.value = false)} onClick={(e) => e.target === d.current && d.current?.close()}>
      <h2>{t('settings')}</h2>
      <Seg label={t('lang')} items={['id', 'en'] as const} value={lang.value} name={(v) => (v === 'id' ? 'Indonesia' : 'English')} set={(v) => (lang.value = v)} />
      <Seg label={t('theme')} items={['light', 'dark'] as const} value={S.theme.value} name={(v) => t(v)} set={(v) => (S.theme.value = v)} />
      <div class="field"><span class="lab">{t('accent')}</span><div class="sw">{['#e5431c', '#0b7a75', '#1f5fbf', '#a3195b', '#4d7a14', '#b26a00'].map((c) => <button class={c === S.accent.value ? 'on' : ''} style={{ background: c }} aria-label={c} onClick={() => (S.accent.value = c)} />)}</div></div>
      <Seg label={t('device')} items={['auto', 'cpu', 'gpu'] as const} value={S.device.value} name={(v) => t(`d_${v}`)} set={(v) => (S.device.value = v)} />
      <button class="btn wide" onClick={() => d.current?.close()}>{t('close')}</button>
      <Brand />
    </dialog>
  );
}

export function App() {
  const file = useRef<HTMLInputElement>(null);
  const choose = () => { file.current!.value = ''; file.current!.click(); };
  useEffect(() => {
    const paste = (e: ClipboardEvent) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); pick(f); } };
    const drag = (e: DragEvent) => { e.preventDefault(); over.value = e.type === 'dragover'; if (e.type === 'drop') pick(e.dataTransfer?.files[0]); };
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !(e.target as HTMLElement).matches('input:not([type=range]):not([type=checkbox])')) { e.preventDefault(); void S.undo(); } };
    addEventListener('paste', paste); addEventListener('keydown', key);
    for (const n of ['dragover', 'dragleave', 'drop'] as const) addEventListener(n, drag);
    return () => { removeEventListener('paste', paste); removeEventListener('keydown', key); for (const n of ['dragover', 'dragleave', 'drop'] as const) removeEventListener(n, drag); };
  }, []);
  document.documentElement.dataset.theme = S.theme.value;
  document.documentElement.style.setProperty('--ac', S.accent.value);
  document.documentElement.lang = lang.value;
  const i = S.info.value, ts = S.toast.value;
  return (
    <div class={`app ${i ? '' : 'none'}`} data-mesin={S.enhanced.value?.device}>
      <header>
        <div class="logo"><Mark /><b>Tinta Tajam</b><span>{t('tagline')}</span></div>
        {i && <div class="file"><span title={i.name}>{i.name}</span><button class="btn sm" disabled={!!S.busy.value} onClick={choose}><Icon n="image" s={16} /><em>{t('replace')}</em></button><button class="btn sm" disabled={!!S.busy.value} onClick={() => { S.stage.value = 'perjelas'; S.cropping.value = true; }}><Icon n="crop" s={16} /><em>{t('cropBtn')}</em></button></div>}
        <button class="ico" aria-label={t('settings')} title={t('settings')} onClick={() => (S.showSettings.value = true)}><Icon n="gear" /></button>
      </header>
      {i ? <>
        <nav aria-label={t('panel')}>{STAGES.map((s) => <button aria-current={S.stage.value === s ? 'step' : undefined} onClick={() => { S.stage.value = s; S.cropping.value = false; }}><Icon n={s} /><span>{t(`s_${s}` as Key)}</span></button>)}</nav>
        <Viewer />
        <Panel />
      </> : <Empty choose={choose} />}
      <footer><Brand /></footer>
      <Progress />
      {ts && <div class={`toast ${ts.bad ? 'bad' : ''}`} role={ts.bad ? 'alert' : 'status'}>{ts.text}<button aria-label={t('close')} onClick={() => (S.toast.value = null)}><Icon n="close" s={16} /></button></div>}
      <Settings />
      <input ref={file} type="file" accept="image/*,.svg" hidden onChange={(e) => pick(e.currentTarget.files?.[0])} />
    </div>
  );
}
