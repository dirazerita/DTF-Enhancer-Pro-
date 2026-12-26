/** Gambar ulang lewat layanan AI dengan kunci milik pengguna. Hanya dipanggil atas perintah pengguna. */
export type Provider = 'openai' | 'gemini';
export const DEFAULT_MODEL: Record<Provider, string> = { openai: 'gpt-image-2.6-sunburst', gemini: 'gemini-nano-banana-2.1' };
export const URLS: Record<Provider, string> = {
  openai: 'https://api.openai.com/v1/images/edits',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/interactions',
};
export interface Redraw { provider: Provider; key: string; model: string; text: string; note: string; image: Blob; w: number; h: number }
export interface Redrawn { bitmap: ImageBitmap; transparent: boolean }

export function prompt(r: Pick<Redraw, 'text' | 'note'>, transparent: boolean) {
  return [
    'Redraw the printed design in this picture as clean, sharp, print-ready artwork for a t-shirt transfer.',
    'Keep the same composition, characters, proportions, colours and lettering. Do not add, remove or restyle anything.',
    'If the design is on a garment, reproduce only the design: no fabric, folds, shadows, people or room. Straighten it if it is tilted.',
    'Crisp edges, solid colours, no blur, noise or compression marks.',
    r.text.trim() ? `The lettering must read exactly, once each: ${r.text.split(/[,\n]/).map((s) => `"${s.trim()}"`).filter((s) => s !== '""').join(', ')}.` : 'Keep every letter and number exactly as it appears.',
    transparent ? 'The background must be fully transparent, not a drawn checkerboard.' : 'Place the design on one perfectly flat, plain background colour that does not occur in the design. No gradient, shadow or border.',
    r.note.trim(),
  ].filter(Boolean).join(' ');
}

/** Ukuran keluaran: kelipatan 16, perbandingan dan jumlah piksel dalam batas layanan. */
export function outSize(w: number, h: number) {
  const r = Math.min(3, Math.max(1 / 3, w / h)), area = 1536 * 1536;
  let W = Math.sqrt(area * r), H = W / r;
  const k = Math.min(1, 2560 / Math.max(W, H));
  W *= k; H *= k;
  const m = (v: number) => Math.max(16, Math.round(v / 16) * 16);
  return `${m(W)}x${m(H)}`;
}
export function ratio(w: number, h: number) {
  const list = ['1:1', '3:2', '2:3', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
  const d = (s: string) => { const [a, b] = s.split(':').map(Number); return Math.abs(Math.log(a / b / (w / h))); };
  return list.sort((a, b) => d(a) - d(b))[0];
}
const b64 = async (b: Blob) => {
  const u = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return btoa(s);
};
const decode = async (s: string) => {
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i);
  return createImageBitmap(new Blob([u]));
};

export async function redraw(r: Redraw, signal?: AbortSignal): Promise<Redrawn> {
  let res: Response;
  try {
    if (r.provider === 'openai') {
      const f = new FormData();
      f.append('model', r.model);
      f.append('prompt', prompt(r, true));
      f.append('image[]', r.image, 'desain.png');
      f.append('background', 'transparent');
      f.append('output_format', 'png');
      f.append('quality', 'high');
      f.append('size', outSize(r.w, r.h));
      res = await fetch(URLS.openai, { method: 'POST', headers: { Authorization: `Bearer ${r.key}` }, body: f, signal });
    } else {
      res = await fetch(URLS.gemini, {
        method: 'POST', signal, headers: { 'x-goog-api-key': r.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: r.model,
          input: [{ type: 'text', text: prompt(r, false) }, { type: 'image', mime_type: 'image/png', data: await b64(r.image) }],
          response_format: { type: 'image', mime_type: 'image/jpeg', aspect_ratio: ratio(r.w, r.h), image_size: '2K' },
        }),
      });
    }
  } catch (e) {
    if (signal?.aborted) throw new Error('BATAL');
    throw new Error('NET');
  }
  const j = await res.json().catch(() => null) as Record<string, any> | null;
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new Error('KEY');
    if (res.status === 429 || res.status === 402) throw new Error('QUOTA');
    throw new Error(String(j?.error?.message ?? `HTTP ${res.status}`).slice(0, 200));
  }
  const data = r.provider === 'openai' ? j?.data?.[0]?.b64_json : pickImage(j);
  if (!data) throw new Error('EMPTY');
  return { bitmap: await decode(data), transparent: r.provider === 'openai' };
}
function pickImage(j: Record<string, any> | null): string | undefined {
  if (j?.output_image?.data) return j.output_image.data;
  let last: string | undefined;
  for (const s of j?.steps ?? []) if (s.type === 'model_output') for (const c of s.content ?? []) if (c.type === 'image' && c.data) last = c.data;
  return last;
}
