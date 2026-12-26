const P: Record<string, string> = {
  perjelas: 'M4 20 14.5 9.5M13 4l1 2.6L16.6 8 14 9l-1 2.6L12 9 9.4 8 12 6.6zM19 12l.7 1.8 1.8.7-1.8.7L19 17l-.7-1.8-1.8-.7 1.8-.7z',
  latar: 'M4 4h3M10 4h4M17 4h3v3M20 10v4M20 17v3h-3M14 20h-4M7 20H4v-3M4 14v-4M4 7V4M8.5 16c0-2.5 1.5-3.6 3.5-3.6s3.500 1.100 3.500 3.600M12 10.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  rapikan: 'M4 7h9M17 7h3M4 12h3M11 12h9M4 17h10M18 17h2M15 5v4M9 10v4M16 15v4',
  halftone: 'M6 6h.01M12 6h.01M18 6h.01M6 12h.01M12 12h.01M18 12h.01M6 18h.01M12 18h.01M18 18h.01',
  vektor: 'M5 18C5 10 10 5 18 5M3.500 16.500h3v3h-3zM16.500 3.500h3v3h-3zM4 5h7M9.700 3.700v2.600M18 13v7M16.700 18.700h2.600',
  cetak: 'M7 9V4h10v5M7 17H4v-7h16v7h-3M7 14h10v6H7z',
  undo: 'M8 5 4 9l4 4M4 9h9.500a5.500 5.500 0 0 1 0 11H9',
  gear: 'M12 15.200a3.200 3.200 0 1 0 0-6.400 3.200 3.200 0 0 0 0 6.400M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M18.400 5.600l-1.800 1.800M7.400 16.600l-1.800 1.800',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2.500-2.500L20 17M15.500 9.500h.01',
  crop: 'M7 3v14h14M3 7h14v14',
  close: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  save: 'M12 4v11M7.500 10.500 12 15l4.500-4.500M5 20h14',
  geser: 'M12 3v18M3 12h18M12 3 9.500 5.500M12 3l2.500 2.500M12 21l-2.500-2.500M12 21l2.500-2.500M3 12l2.500-2.500M3 12l2.500 2.500M21 12l-2.500-2.500M21 12l-2.500 2.500',
  hapus: 'M9 20h11M5.500 15.500 14 7l5 5-7.500 7.500H9z', pulih: 'M14 5l5 5L9 20H4v-5zM12 7l5 5',
  tongkat: 'M4 20 13 11M16 3v3M16 10v3M11 8h3M18 8h3',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  ok: 'M5 12.500 10 17 19 7', warn: 'M12 4 3 20h18zM12 10v4M12 17h.01',
};
export const Icon = ({ n, s = 20 }: { n: string; s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={n === 'halftone' ? 4 : 1.7} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={P[n]} /></svg>
);
