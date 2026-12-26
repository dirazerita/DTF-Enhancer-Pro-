import type { Adjust } from './core/adjust.ts';
import type { Halftone } from './core/halftone.ts';
import type { VectorOpt } from './core/vector.ts';

export type Backing = 'asli' | 'transparan' | 'hijau' | 'hitam' | 'putih' | 'lain';
export type CutMethod = 'otomatis' | 'warna' | 'ai-cepat' | 'ai-teliti';
export type Kind = 'otomatis' | 'ilustrasi' | 'foto' | 'cepat';

export interface Info {
  name: string;
  w: number; h: number;
  softness: number;
  kind: 'ilustrasi' | 'foto';
  uniform: number;
  fabric: boolean;
  alpha: boolean;
}
export interface EnhanceArgs { kind: Kind; reduce: number; strength: number; target: number; device: 'auto' | 'cpu' | 'gpu' }
export interface CutArgs { method: CutMethod; tolerance: number; holes: boolean; flatten: boolean; device: 'auto' | 'cpu' | 'gpu' }
export interface OutputArgs {
  /** Kotak cetak, cm. */
  boxW: number; boxH: number;
  dpi: number;
  trim: boolean;
  /** true = kanvas seukuran kertas, desain di tengah */
  page: boolean;
  crisp: boolean;
  backing: Backing;
  backColour: string;
  adjust: Adjust;
  halftone: Halftone | null;
}
export interface RenderResult { bitmap: ImageBitmap; w: number; h: number; outW: number; outH: number; ink: number; semi: number }
export interface Stroke { pts: [number, number][]; r: number; restore: boolean }

export interface Ops {
  load: { args: { bitmap: ImageBitmap; name: string }; ret: Info };
  crop: { args: { x: number; y: number; w: number; h: number }; ret: Info };
  enhance: { args: EnhanceArgs; ret: { w: number; h: number; ms: number; device: string } };
  redrawn: { args: { bitmap: ImageBitmap; target: number }; ret: { w: number; h: number; alpha: boolean } };
  reset: { args: Record<string, never>; ret: void };
  cut: { args: CutArgs; ret: { used: 'warna' | 'ai-cepat' | 'ai-teliti'; kept: number } };
  uncut: { args: Record<string, never>; ret: void };
  brush: { args: Stroke; ret: void };
  wand: { args: { x: number; y: number; tolerance: number; everywhere: boolean }; ret: number };
  undo: { args: Record<string, never>; ret: number };
  before: { args: { max: number }; ret: ImageBitmap };
  render: { args: { out: OutputArgs; max: number }; ret: RenderResult };
  source: { args: { max: number }; ret: Blob };
  exportImage: { args: { out: OutputArgs; type: 'png' | 'pdf' }; ret: { blob: Blob; w: number; h: number } };
  vector: { args: { opt: VectorOpt; out: OutputArgs }; ret: { svg: string; nodes: number; colours: { hex: string; share: number }[] } };
  exportVector: { args: { type: 'svg' | 'pdf' | 'eps'; hidden: string[]; cm: number }; ret: Blob };
}
export type Op = keyof Ops;
