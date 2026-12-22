export type PaletteId = 'parchment' | 'sepia' | 'eink' | 'obsidian' | 'midnight';

export interface PaletteMeta {
  id: PaletteId;
  label: string;
  description: string;
  group: 'light' | 'dark';
  swatchBg: string;
  swatchAccent: string;
  swatchInk: string;
}

export const PALETTE_STORAGE_KEY = 'wb_palette_v2';
export const REDUCE_MOTION_STORAGE_KEY = 'wb_reduce_motion_v2';

export const PALETTES: readonly PaletteMeta[] = [
  {
    id: 'parchment',
    label: 'Pergaminho',
    description: 'Claro padrão, papel quente',
    group: 'light',
    swatchBg: '#faf8f4',
    swatchAccent: '#8b5e34',
    swatchInk: '#1c1917',
  },
  {
    id: 'sepia',
    label: 'Sépia',
    description: 'Leitura longa sem cansaço',
    group: 'light',
    swatchBg: '#f3ead8',
    swatchAccent: '#6f4e2e',
    swatchInk: '#2e261e',
  },
  {
    id: 'eink',
    label: 'E-Ink AAA',
    description: 'Alto contraste monocromático',
    group: 'light',
    swatchBg: '#ffffff',
    swatchAccent: '#27272a',
    swatchInk: '#09090b',
  },
  {
    id: 'obsidian',
    label: 'Obsidian',
    description: 'Escuro padrão, grafite calmo',
    group: 'dark',
    swatchBg: '#111214',
    swatchAccent: '#c5a572',
    swatchInk: '#e4e4e7',
  },
  {
    id: 'midnight',
    label: 'Midnight',
    description: 'Escuro ardósia com azul gelo',
    group: 'dark',
    swatchBg: '#0d1117',
    swatchAccent: '#7aa2d4',
    swatchInk: '#e2e8f0',
  },
] as const;

export const isValidPalette = (value: unknown): value is PaletteId =>
  typeof value === 'string' && PALETTES.some((p) => p.id === value);

export const getPaletteMeta = (id: PaletteId): PaletteMeta =>
  PALETTES.find((p) => p.id === id) ?? PALETTES[0];

export const loadStoredPalette = (): PaletteId => {
  try {
    const raw = window.localStorage.getItem(PALETTE_STORAGE_KEY);
    if (isValidPalette(raw)) return raw;
  } catch {
    // ignore storage errors in restricted environments
  }
  return 'parchment';
};

export const applyThemeToDocument = (id: PaletteId): void => {
  const meta = getPaletteMeta(id);
  const root = document.documentElement;
  root.dataset.theme = meta.id;
  if (meta.group === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', meta.swatchBg);
  }

  try {
    window.localStorage.setItem(PALETTE_STORAGE_KEY, meta.id);
  } catch {
    // ignore storage errors
  }
};

export const loadReduceMotion = (): boolean => {
  try {
    return window.localStorage.getItem(REDUCE_MOTION_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

export const applyReduceMotionToDocument = (enabled: boolean): void => {
  document.documentElement.classList.toggle('reduce-motion', enabled);
  try {
    window.localStorage.setItem(REDUCE_MOTION_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
};
