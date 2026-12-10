import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownAZ,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Moon,
  Palette,
  Pencil,
  Plus,
  Save,
  Search,
  Share2,
  Shuffle,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';

// Exact 4-color pastel Wheel of Names palette matching reference image
const PALETTE = ['#68ace5', '#88d6ab', '#f0dd78', '#b47fce'] as const;

const POINTER_SHADES: Record<string, { light: string; dark: string }> = {
  '#68ace5': { light: '#8bc7f5', dark: '#4383bd' },
  '#88d6ab': { light: '#a8e6c3', dark: '#54a678' },
  '#f0dd78': { light: '#f6ea9c', dark: '#c2ae48' },
  '#b47fce': { light: '#caa0df', dark: '#8854a4' },
};

const STORAGE_KEYS = {
  ENTRIES: 'wn_offline_entries_v2',
  RESULTS: 'wn_offline_results_v2',
  WEIGHTS: 'wn_offline_weights_v2',
  THEME: 'wn_offline_theme_v2',
  SOUND: 'wn_offline_sound_v2',
  LANG: 'wn_offline_lang_v2',
  DURATION: 'wn_offline_duration_v2',
  TITLE: 'wn_offline_title_v2',
  HUB_IMAGE: 'wn_offline_hub_img_v2',
  AUTO_REMOVE: 'wn_offline_auto_remove_v2',
  WHEELS: 'wn_offline_wheels_v2',
} as const;

const DEFAULT_ENTRIES = ['BAMBANG', 'RIEFKA', 'FATMA', 'TIKA', 'ANDI', 'BUDI', 'CITRA', 'DEWI'];

const PRESET_GALLERY: { title: string; items: string[] }[] = [
  { title: 'Contoh Peserta', items: ['BAMBANG', 'RIEFKA', 'FATMA', 'TIKA', 'ANDI', 'BUDI', 'CITRA', 'DEWI'] },
  { title: 'Ya atau Tidak', items: ['Ya', 'Tidak', 'Ya', 'Tidak', 'Mungkin'] },
  { title: 'Angka 1 sampai 10', items: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'] },
  { title: 'Hari dalam Seminggu', items: ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'] },
  { title: 'Pilihan Hadiah', items: ['Hadiah Utama', 'Voucher', 'Zonk', 'Bonus Poin', 'Putar Lagi', 'Merchandise'] },
];

type Lang = 'id' | 'en';

interface WinnerResult {
  name: string;
  color: string;
  time: string;
}

interface ActiveWinner {
  index: number;
  name: string;
  color: string;
}

interface SavedWheel {
  id: string;
  name: string;
  entries: string[];
}

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  tilt: number;
  tiltSpeed: number;
}

function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveJSON(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function parseEntries(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function getOccurrenceKeys(list: string[]): string[] {
  const counts: Record<string, number> = {};
  return list.map((name) => {
    const idx = counts[name] || 0;
    counts[name] = idx + 1;
    return `${name}#${idx}`;
  });
}

function buildEqualWeights(keys: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  const n = keys.length;
  if (n === 0) return map;
  const base = Math.floor((100 / n) * 100) / 100;
  let running = 0;
  for (let i = 0; i < n; i++) {
    if (i === n - 1) {
      map[keys[i]] = Number(Math.max(0, 100 - running).toFixed(2));
    } else {
      map[keys[i]] = base;
      running += base;
    }
  }
  return map;
}

function isUniformWeights(map: Record<string, number>, keys: string[]): boolean {
  if (keys.length <= 1) return true;
  const vals = keys.map((k) => Number(map[k]));
  if (vals.some((v) => !Number.isFinite(v))) return true;
  const first = vals[0];
  return vals.every((v) => Math.abs(v - first) <= 0.15);
}

function syncWeightsWithEntries(
  list: string[],
  prevWeights: Record<string, number>,
): Record<string, number> {
  const keys = getOccurrenceKeys(list);
  if (keys.length === 0) return {};
  const existingKeys = Object.keys(prevWeights);
  const hadCustom = existingKeys.length > 0 && !isUniformWeights(prevWeights, existingKeys);
  if (!hadCustom) {
    return buildEqualWeights(keys);
  }
  const nextMap: Record<string, number> = {};
  keys.forEach((k) => {
    const val = Number(prevWeights[k]);
    nextMap[k] = Number.isFinite(val) && val >= 0 ? Math.min(100, val) : 0;
  });
  return nextMap;
}

function getSliceColor(index: number, total: number): string {
  if (total > 1 && total % PALETTE.length === 1 && index === total - 1) {
    return PALETTE[1];
  }
  return PALETTE[index % PALETTE.length];
}

function getCurrentSliceIndex(rotation: number, total: number): number {
  if (total <= 0) return -1;
  const twoPi = Math.PI * 2;
  const sliceAngle = twoPi / total;
  const pointerRelative = (((-rotation) % twoPi) + twoPi) % twoPi;
  return Math.floor(pointerRelative / sliceAngle) % total;
}

function drawCurvedArcText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  arcRadius: number,
  centerAngle: number,
  isBottom: boolean,
) {
  const fontSize = Math.max(18, Math.round(arcRadius * 0.165));
  ctx.save();
  ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 1;

  const chars = text.split('');
  const widths = chars.map((c) => ctx.measureText(c).width + 1.2);
  const totalWidth = widths.reduce((a, b) => a + b, 0);
  const totalAngle = totalWidth / arcRadius;

  let cursorAngle = isBottom ? centerAngle + totalAngle / 2 : centerAngle - totalAngle / 2;

  for (let i = 0; i < chars.length; i++) {
    const charAngle = widths[i] / arcRadius;
    const angle = isBottom ? cursorAngle - charAngle / 2 : cursorAngle + charAngle / 2;

    ctx.save();
    ctx.translate(cx + Math.cos(angle) * arcRadius, cy + Math.sin(angle) * arcRadius);
    ctx.rotate(isBottom ? angle - Math.PI / 2 : angle + Math.PI / 2);
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();

    cursorAngle += isBottom ? -charAngle : charAngle;
  }
  ctx.restore();
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => loadJSON<boolean>(STORAGE_KEYS.THEME, true) !== false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => loadJSON<boolean>(STORAGE_KEYS.SOUND, true) !== false);
  const [lang, setLang] = useState<Lang>(() => (loadJSON<Lang>(STORAGE_KEYS.LANG, 'id') === 'en' ? 'en' : 'id'));
  const [spinSeconds, setSpinSeconds] = useState<number>(() => {
    const d = loadJSON<number>(STORAGE_KEYS.DURATION, 5);
    return Number.isFinite(d) && d >= 2 && d <= 15 ? d : 5;
  });
  const [wheelTitle, setWheelTitle] = useState<string>(() => loadJSON<string>(STORAGE_KEYS.TITLE, ''));
  const [hubImage, setHubImage] = useState<string | null>(() => loadJSON<string | null>(STORAGE_KEYS.HUB_IMAGE, null));
  const [autoRemoveWinner, setAutoRemoveWinner] = useState<boolean>(() =>
    Boolean(loadJSON<boolean>(STORAGE_KEYS.AUTO_REMOVE, false)),
  );
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [panelCollapsed, setPanelCollapsed] = useState<boolean>(false);
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);

  const [entriesText, setEntriesText] = useState<string>(() => {
    const saved = loadJSON<string[] | null>(STORAGE_KEYS.ENTRIES, null);
    const initial = Array.isArray(saved) ? saved : DEFAULT_ENTRIES;
    return initial.join('\n');
  });

  const entries = useMemo(() => parseEntries(entriesText), [entriesText]);
  const entryKeys = useMemo(() => getOccurrenceKeys(entries), [entries]);

  const [savedWheels, setSavedWheels] = useState<SavedWheel[]>(() => {
    const saved = loadJSON<SavedWheel[]>(STORAGE_KEYS.WHEELS, []);
    return Array.isArray(saved) && saved.length > 0
      ? saved
      : [{ id: 'wheel-1', name: 'Roda 1', entries: DEFAULT_ENTRIES }];
  });
  const [activeWheelId, setActiveWheelId] = useState<string>('wheel-1');

  const [results, setResults] = useState<WinnerResult[]>(() => {
    const saved = loadJSON<WinnerResult[]>(STORAGE_KEYS.RESULTS, []);
    return Array.isArray(saved) ? saved : [];
  });

  const [weightsMap, setWeightsMap] = useState<Record<string, number>>(() => {
    const savedEntries = loadJSON<string[] | null>(STORAGE_KEYS.ENTRIES, null);
    const initialEntries = Array.isArray(savedEntries) ? savedEntries : DEFAULT_ENTRIES;
    const savedWeights = loadJSON<Record<string, number>>(STORAGE_KEYS.WEIGHTS, {});
    return syncWeightsWithEntries(initialEntries, savedWeights && typeof savedWeights === 'object' ? savedWeights : {});
  });

  const [activeTab, setActiveTab] = useState<'entries' | 'results'>('entries');
  const [isSpinning, setIsSpinning] = useState<boolean>(false);
  const [showIdlePrompt, setShowIdlePrompt] = useState<boolean>(true);
  const [pointerFlick, setPointerFlick] = useState<boolean>(false);
  const [pointerColor, setPointerColor] = useState<string>(PALETTE[2]);

  const [winnerModal, setWinnerModal] = useState<ActiveWinner | null>(null);
  const [rigModalOpen, setRigModalOpen] = useState<boolean>(false);
  const [customizeOpen, setCustomizeOpen] = useState<boolean>(false);
  const [galleryOpen, setGalleryOpen] = useState<boolean>(false);
  const [titleModalOpen, setTitleModalOpen] = useState<boolean>(false);
  const [titleDraft, setTitleDraft] = useState<string>('');
  const [moreMenuOpen, setMoreMenuOpen] = useState<boolean>(false);
  const [imageMenuOpen, setImageMenuOpen] = useState<boolean>(false);
  const [wheelMenuOpen, setWheelMenuOpen] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [draftWeights, setDraftWeights] = useState<Record<string, number>>({});

  const wheelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const confettiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hubImageInputRef = useRef<HTMLInputElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const imageMenuRef = useRef<HTMLDivElement | null>(null);
  const wheelMenuRef = useRef<HTMLDivElement | null>(null);
  const rotationRef = useRef<number>(-Math.PI * 0.62);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const flickTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const confettiFrameRef = useRef<number | null>(null);
  const spinFrameRef = useRef<number | null>(null);
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const recentSecretTimesRef = useRef<{ KeyF: number; KeyJ: number; KeyB: number }>({
    KeyF: 0,
    KeyJ: 0,
    KeyB: 0,
  });

  const labels = useMemo(() => {
    if (lang === 'en') {
      return {
        customize: 'Customize',
        newBtn: 'New',
        open: 'Open',
        save: 'Save',
        share: 'Share',
        gallery: 'Gallery',
        more: 'More',
        langName: 'English',
        entries: 'Entries',
        results: 'Results',
        shuffle: 'Shuffle',
        sort: 'Sort',
        addImage: 'Add image',
        advanced: 'Advanced',
        addWheel: 'Add wheel',
        participants: 'entries',
        clearHistory: 'Clear Results',
        noResults: 'No winners yet.',
        noResultsSub: 'Spin the wheel to pick the first winner.',
        winnerTitle: 'We have a winner!',
        congrats: 'Congratulations to',
        idleTop: 'Click to spin',
        idleBottom: 'or press ctrl+enter',
      };
    }
    return {
      customize: 'Sesuaikan',
      newBtn: 'Baru',
      open: 'Buka',
      save: 'Simpan',
      share: 'Bagikan',
      gallery: 'Galeri',
      more: 'Lainnya',
      langName: 'Bahasa Indonesia',
      entries: 'Entri',
      results: 'Hasil',
      shuffle: 'Acak',
      sort: 'Urutkan',
      addImage: 'Tambah gambar',
      advanced: 'Lanjutan',
      addWheel: 'Tambahkan roda',
      participants: 'peserta',
      clearHistory: 'Hapus Riwayat',
      noResults: 'Belum ada pemenang.',
      noResultsSub: 'Putar roda untuk memilih pemenang pertama.',
      winnerTitle: 'Kita punya pemenang!',
      congrats: 'Selamat kepada',
      idleTop: 'Klik untuk memutar',
      idleBottom: 'atau tekan ctrl+enter',
    };
  }, [lang]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    saveJSON(STORAGE_KEYS.THEME, darkMode);
  }, [darkMode]);

  useEffect(() => {
    saveJSON(STORAGE_KEYS.SOUND, soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    saveJSON(STORAGE_KEYS.LANG, lang);
  }, [lang]);

  useEffect(() => {
    saveJSON(STORAGE_KEYS.DURATION, spinSeconds);
  }, [spinSeconds]);

  useEffect(() => {
    saveJSON(STORAGE_KEYS.TITLE, wheelTitle);
  }, [wheelTitle]);

  useEffect(() => {
    saveJSON(STORAGE_KEYS.HUB_IMAGE, hubImage);
  }, [hubImage]);

  useEffect(() => {
    saveJSON(STORAGE_KEYS.AUTO_REMOVE, autoRemoveWinner);
  }, [autoRemoveWinner]);

  useEffect(() => {
    saveJSON(STORAGE_KEYS.ENTRIES, entries);
    setSavedWheels((prev) =>
      prev.map((w) => (w.id === activeWheelId ? { ...w, entries } : w)),
    );
  }, [activeWheelId, entries]);

  useEffect(() => {
    saveJSON(STORAGE_KEYS.WHEELS, savedWheels);
  }, [savedWheels]);

  useEffect(() => {
    saveJSON(STORAGE_KEYS.RESULTS, results);
  }, [results]);

  useEffect(() => {
    saveJSON(STORAGE_KEYS.WEIGHTS, weightsMap);
  }, [weightsMap]);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (moreMenuRef.current && !moreMenuRef.current.contains(target)) setMoreMenuOpen(false);
      if (imageMenuRef.current && !imageMenuRef.current.contains(target)) setImageMenuOpen(false);
      if (wheelMenuRef.current && !wheelMenuRef.current.contains(target)) setWheelMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const ensureAudioContext = useCallback((): AudioContext | null => {
    if (!soundEnabled) return null;
    if (!audioCtxRef.current) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      audioCtxRef.current = new Ctx();
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, [soundEnabled]);

  const playTickSound = useCallback(() => {
    const ac = ensureAudioContext();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(860, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.025);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.03);
  }, [ensureAudioContext]);

  const playWinSound = useCallback(() => {
    const ac = ensureAudioContext();
    if (!ac) return;
    const now = ac.currentTime;

    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.09;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.16, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(start);
      osc.stop(start + 0.58);
    });

    const bufferSize = Math.floor(ac.sampleRate * 1.4);
    const noiseBuffer = ac.createBuffer(1, bufferSize, ac.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.65;
    }

    for (let burst = 0; burst < 10; burst++) {
      const burstStart = now + 0.12 + burst * 0.11 + Math.random() * 0.04;
      const src = ac.createBufferSource();
      src.buffer = noiseBuffer;
      const filter = ac.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1300 + Math.random() * 900;
      filter.Q.value = 1.4;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.001, burstStart);
      gain.gain.linearRampToValueAtTime(0.09, burstStart + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, burstStart + 0.16);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);
      src.start(burstStart);
      src.stop(burstStart + 0.18);
    }
  }, [ensureAudioContext]);

  const syncPointerColor = useCallback(() => {
    if (entries.length === 0) {
      setPointerColor(PALETTE[2]);
      return;
    }
    const idx = getCurrentSliceIndex(rotationRef.current, entries.length);
    if (idx >= 0) {
      setPointerColor(getSliceColor(idx, entries.length));
    }
  }, [entries.length]);

  const drawWheel = useCallback(
    (spinningOverride?: boolean, promptOverride?: boolean) => {
      const canvas = wheelCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const width = canvas.width / dpr;
      const height = canvas.height / dpr;
      if (!width || !height) return;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.min(cx, cy) - 2;
      const n = entries.length;

      if (n === 0) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fillStyle = darkMode ? '#27272c' : '#cbd5e1';
        ctx.fill();

        ctx.fillStyle = darkMode ? '#d4d4d8' : '#334155';
        ctx.font = '600 15px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          lang === 'en' ? 'Add entries in the right panel' : 'Tambahkan nama peserta di panel kanan',
          cx,
          cy - radius * 0.36,
        );
        ctx.restore();
        return;
      }

      const sliceAngle = (Math.PI * 2) / n;
      const hubRadius = Math.max(32, radius * 0.19);
      const maxTextWidth = Math.max(44, radius - hubRadius - 24);
      const chordHeight = 2 * (radius * 0.72) * Math.sin(sliceAngle / 2);
      const fontSize = Math.max(11, Math.min(26, Math.floor(chordHeight * 0.56), n <= 12 ? 23 : 18));

      for (let i = 0; i < n; i++) {
        const startAngle = rotationRef.current + i * sliceAngle;
        const endAngle = startAngle + sliceAngle;
        const fill = getSliceColor(i, n);

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, radius, startAngle, endAngle);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.lineWidth = 0.75;
        ctx.strokeStyle = fill;
        ctx.stroke();

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(startAngle + sliceAngle / 2);
        ctx.fillStyle = '#111111';
        ctx.font = `500 ${fontSize}px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';

        let label = entries[i];
        if (ctx.measureText(label).width > maxTextWidth) {
          while (label.length > 1 && ctx.measureText(`${label}…`).width > maxTextWidth) {
            label = label.slice(0, -1);
          }
          label = `${label}…`;
        }
        ctx.fillText(label, radius - 16, 0);
        ctx.restore();
      }

      const spinningNow = spinningOverride !== undefined ? spinningOverride : isSpinning;
      const showPromptNow = promptOverride !== undefined ? promptOverride : showIdlePrompt;
      if (showPromptNow && !spinningNow) {
        drawCurvedArcText(ctx, labels.idleTop, cx, cy, radius * 0.57, -Math.PI / 2, false);
        drawCurvedArcText(ctx, labels.idleBottom, cx, cy, radius * 0.58, Math.PI / 2, true);
      }

      ctx.restore();
    },
    [darkMode, entries, isSpinning, labels.idleBottom, labels.idleTop, lang, showIdlePrompt],
  );

  useEffect(() => {
    const canvas = wheelCanvasRef.current;
    if (!canvas) return;
    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      drawWheel();
      syncPointerColor();
    };
    syncSize();
    const observer = new ResizeObserver(syncSize);
    observer.observe(canvas);
    window.addEventListener('resize', syncSize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', syncSize);
    };
  }, [drawWheel, syncPointerColor]);

  // Gentle continuous home idle rotation matching Wheel of Names
  useEffect(() => {
    if (!showIdlePrompt || isSpinning || entries.length === 0) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    let frameId = 0;
    let lastTime = performance.now();
    let lastSlice = getCurrentSliceIndex(rotationRef.current, entries.length);
    const IDLE_SPEED_RAD_PER_SEC = 0.18;

    const tickIdle = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      rotationRef.current = (rotationRef.current + IDLE_SPEED_RAD_PER_SEC * dt) % (Math.PI * 2);
      drawWheel(false, true);

      const curSlice = getCurrentSliceIndex(rotationRef.current, entries.length);
      if (curSlice !== lastSlice && curSlice >= 0) {
        lastSlice = curSlice;
        setPointerColor(getSliceColor(curSlice, entries.length));
      }

      frameId = requestAnimationFrame(tickIdle);
    };

    frameId = requestAnimationFrame(tickIdle);
    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [drawWheel, entries.length, isSpinning, showIdlePrompt]);

  const stopConfetti = useCallback(() => {
    if (confettiFrameRef.current !== null) {
      cancelAnimationFrame(confettiFrameRef.current);
      confettiFrameRef.current = null;
    }
    const c = confettiCanvasRef.current;
    if (c) {
      const cCtx = c.getContext('2d');
      cCtx?.clearRect(0, 0, c.width, c.height);
    }
  }, []);

  const startConfetti = useCallback(() => {
    stopConfetti();
    const canvas = confettiCanvasRef.current;
    if (!canvas) return;
    const cCtx = canvas.getContext('2d');
    if (!cCtx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    cCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const particles: ConfettiParticle[] = Array.from({ length: 140 }, (_, i) => ({
      x: Math.random() * w,
      y: -20 - Math.random() * h * 0.45,
      vx: (Math.random() - 0.5) * 4,
      vy: 2.8 + Math.random() * 4.5,
      size: 6 + Math.random() * 6,
      color: PALETTE[i % PALETTE.length],
      tilt: Math.random() * Math.PI * 2,
      tiltSpeed: (Math.random() - 0.5) * 0.22,
    }));

    const tick = () => {
      cCtx.clearRect(0, 0, w, h);
      let active = 0;
      for (const p of particles) {
        p.x += p.vx + Math.sin(p.tilt) * 0.7;
        p.y += p.vy;
        p.tilt += p.tiltSpeed;

        if (p.y < h + 30) {
          active++;
          cCtx.save();
          cCtx.translate(p.x, p.y);
          cCtx.rotate(p.tilt);
          cCtx.fillStyle = p.color;
          cCtx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size * 0.55);
          cCtx.restore();
        }
      }
      if (active > 0) {
        confettiFrameRef.current = requestAnimationFrame(tick);
      } else {
        cCtx.clearRect(0, 0, w, h);
        confettiFrameRef.current = null;
      }
    };

    confettiFrameRef.current = requestAnimationFrame(tick);
  }, [stopConfetti]);

  useEffect(() => {
    return () => {
      stopConfetti();
      if (spinFrameRef.current !== null) cancelAnimationFrame(spinFrameRef.current);
      if (flickTimerRef.current !== null) clearTimeout(flickTimerRef.current);
      if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
    };
  }, [stopConfetti]);

  const triggerPointerFlick = useCallback(() => {
    setPointerFlick(true);
    if (flickTimerRef.current !== null) clearTimeout(flickTimerRef.current);
    flickTimerRef.current = window.setTimeout(() => {
      setPointerFlick(false);
    }, 70);
  }, []);

  const pickWeightedWinnerIndex = useCallback((): number => {
    const n = entries.length;
    if (n <= 1) return 0;

    const weights = entryKeys.map((k) => {
      const val = Number(weightsMap[k]);
      return Number.isFinite(val) && val > 0 ? val : 0;
    });
    const totalWeight = weights.reduce((acc, v) => acc + v, 0);
    if (totalWeight <= 0) {
      return Math.floor(Math.random() * n);
    }

    const r = Math.random() * totalWeight;
    let cumulative = 0;
    let lastPositiveIdx = 0;
    for (let i = 0; i < n; i++) {
      if (weights[i] > 0) lastPositiveIdx = i;
      cumulative += weights[i];
      if (r < cumulative) return i;
    }
    return lastPositiveIdx;
  }, [entries.length, entryKeys, weightsMap]);

  const handleSpin = useCallback(() => {
    if (isSpinning || entries.length === 0) return;

    ensureAudioContext();
    setShowIdlePrompt(false);
    setIsSpinning(true);

    const n = entries.length;
    const winnerIndex = pickWeightedWinnerIndex();
    const twoPi = Math.PI * 2;
    const sliceAngle = twoPi / n;

    const offsetWithinSlice = (0.15 + Math.random() * 0.7) * sliceAngle;
    const desiredRelative = winnerIndex * sliceAngle + offsetWithinSlice;
    const baseTarget = (((-desiredRelative) % twoPi) + twoPi) % twoPi;

    const startRotation = rotationRef.current;
    const currentMod = ((startRotation % twoPi) + twoPi) % twoPi;
    const deltaMod = (baseTarget - currentMod + twoPi) % twoPi;
    const fullSpins = (5 + Math.floor(Math.random() * 4)) * twoPi;
    const targetRotation = startRotation + fullSpins + deltaMod;

    let lastSliceIndex = getCurrentSliceIndex(startRotation, n);
    const startTime = performance.now();
    const durationMs = spinSeconds * 1000;

    const animate = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      rotationRef.current = startRotation + (targetRotation - startRotation) * eased;
      drawWheel(true, false);

      const currentSlice = getCurrentSliceIndex(rotationRef.current, n);
      if (currentSlice !== lastSliceIndex) {
        lastSliceIndex = currentSlice;
        if (currentSlice >= 0) {
          setPointerColor(getSliceColor(currentSlice, n));
        }
        playTickSound();
        triggerPointerFlick();
      }

      if (progress < 1) {
        spinFrameRef.current = requestAnimationFrame(animate);
      } else {
        rotationRef.current = targetRotation % twoPi;
        drawWheel(false, false);
        setIsSpinning(false);

        const winnerName = entries[winnerIndex];
        const winnerColor = getSliceColor(winnerIndex, n);
        setPointerColor(winnerColor);
        const timeStr = new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
        });

        setResults((prev) => [{ name: winnerName, color: winnerColor, time: timeStr }, ...prev]);
        setWinnerModal({ index: winnerIndex, name: winnerName, color: winnerColor });
        playWinSound();
        startConfetti();
      }
    };

    spinFrameRef.current = requestAnimationFrame(animate);
  }, [
    drawWheel,
    ensureAudioContext,
    entries,
    isSpinning,
    pickWeightedWinnerIndex,
    playTickSound,
    playWinSound,
    spinSeconds,
    startConfetti,
    triggerPointerFlick,
  ]);

  const handleTextareaChange = (value: string) => {
    setEntriesText(value);
    const nextList = parseEntries(value);
    setWeightsMap((prev) => syncWeightsWithEntries(nextList, prev));
  };

  const applyEntriesList = useCallback((nextList: string[]) => {
    setEntriesText(nextList.join('\n'));
    setWeightsMap((prev) => syncWeightsWithEntries(nextList, prev));
  }, []);

  const handleShuffle = () => {
    if (isSpinning || entries.length < 2) return;
    const arr = [...entries];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    applyEntriesList(arr);
  };

  const handleSort = () => {
    if (isSpinning || entries.length < 2) return;
    const arr = [...entries].sort((a, b) => a.localeCompare(b, 'id', { sensitivity: 'base' }));
    applyEntriesList(arr);
  };

  const handleRemoveWinner = useCallback(() => {
    if (!winnerModal) return;
    const nextList = [...entries];
    if (
      winnerModal.index >= 0 &&
      winnerModal.index < nextList.length &&
      nextList[winnerModal.index] === winnerModal.name
    ) {
      nextList.splice(winnerModal.index, 1);
    } else {
      const fallbackIdx = nextList.indexOf(winnerModal.name);
      if (fallbackIdx !== -1) nextList.splice(fallbackIdx, 1);
    }
    applyEntriesList(nextList);
    setWinnerModal(null);
    stopConfetti();
  }, [applyEntriesList, entries, stopConfetti, winnerModal]);

  const handleCloseWinnerModal = useCallback(() => {
    if (autoRemoveWinner && winnerModal) {
      handleRemoveWinner();
      return;
    }
    setWinnerModal(null);
    stopConfetti();
  }, [autoRemoveWinner, handleRemoveWinner, stopConfetti, winnerModal]);

  const openRigModal = useCallback(() => {
    if (isSpinning) return;
    const draft: Record<string, number> = {};
    entryKeys.forEach((k) => {
      const val = Number(weightsMap[k]);
      draft[k] = Number.isFinite(val) ? val : 0;
    });
    setDraftWeights(draft);
    setRigModalOpen(true);
  }, [entryKeys, isSpinning, weightsMap]);

  // Ctrl+Enter to spin + responsive F+J+B secret trigger
  useEffect(() => {
    const SECRET_CHORD_WINDOW_MS = 650;

    const resolveSecretKey = (e: KeyboardEvent): 'KeyF' | 'KeyJ' | 'KeyB' | null => {
      const code = e.code;
      const keyLower = e.key ? e.key.toLowerCase() : '';
      if (code === 'KeyF' || keyLower === 'f') return 'KeyF';
      if (code === 'KeyJ' || keyLower === 'j') return 'KeyJ';
      if (code === 'KeyB' || keyLower === 'b') return 'KeyB';
      return null;
    };

    const resetSecretKeys = () => {
      pressedKeysRef.current.clear();
      recentSecretTimesRef.current.KeyF = 0;
      recentSecretTimesRef.current.KeyJ = 0;
      recentSecretTimesRef.current.KeyB = 0;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === 'Enter') {
        e.preventDefault();
        handleSpin();
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() || '';
      const isTyping =
        tag === 'TEXTAREA' ||
        tag === 'INPUT' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if (e.key === 'Escape') {
        const hadOpenOverlay =
          rigModalOpen ||
          Boolean(winnerModal) ||
          customizeOpen ||
          galleryOpen ||
          titleModalOpen ||
          moreMenuOpen ||
          imageMenuOpen ||
          wheelMenuOpen;
        if (rigModalOpen) setRigModalOpen(false);
        if (winnerModal) handleCloseWinnerModal();
        if (customizeOpen) setCustomizeOpen(false);
        if (galleryOpen) setGalleryOpen(false);
        if (titleModalOpen) setTitleModalOpen(false);
        setMoreMenuOpen(false);
        setImageMenuOpen(false);
        setWheelMenuOpen(false);
        if (!hadOpenOverlay && isFullscreen && !document.fullscreenElement) {
          setIsFullscreen(false);
        }
        return;
      }

      if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;

      const secretKey = resolveSecretKey(e);
      if (!secretKey) return;

      pressedKeysRef.current.add(secretKey);
      const now = performance.now();
      recentSecretTimesRef.current[secretKey] = now;

      const allHeld =
        pressedKeysRef.current.has('KeyF') &&
        pressedKeysRef.current.has('KeyJ') &&
        pressedKeysRef.current.has('KeyB');
      const times = recentSecretTimesRef.current;
      const allWithinWindow =
        now - times.KeyF <= SECRET_CHORD_WINDOW_MS &&
        now - times.KeyJ <= SECRET_CHORD_WINDOW_MS &&
        now - times.KeyB <= SECRET_CHORD_WINDOW_MS;

      if (allHeld || allWithinWindow) {
        e.preventDefault();
        resetSecretKeys();
        openRigModal();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const secretKey = resolveSecretKey(e);
      if (secretKey) pressedKeysRef.current.delete(secretKey);
    };

    const onBlur = () => {
      resetSecretKeys();
    };

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    customizeOpen,
    galleryOpen,
    handleCloseWinnerModal,
    handleSpin,
    openRigModal,
    rigModalOpen,
    titleModalOpen,
    winnerModal,
  ]);

  const draftTotal = useMemo(() => {
    let sum = 0;
    entryKeys.forEach((k) => {
      const val = Number(draftWeights[k]);
      if (Number.isFinite(val) && val > 0) sum += val;
    });
    return Math.round(sum * 100) / 100;
  }, [draftWeights, entryKeys]);

  const handleToggleFullscreen = () => {
    setMoreMenuOpen(false);
    if (!isFullscreen) {
      if (document.documentElement.requestFullscreen) {
        document.documentElement
          .requestFullscreen()
          .then(() => setIsFullscreen(true))
          .catch(() => setIsFullscreen(true));
      } else {
        setIsFullscreen(true);
      }
    } else if (document.fullscreenElement && document.exitFullscreen) {
      document
        .exitFullscreen()
        .then(() => setIsFullscreen(false))
        .catch(() => setIsFullscreen(false));
    } else {
      setIsFullscreen(false);
    }
  };

  const handleNewWheel = () => {
    if (isSpinning) return;
    applyEntriesList([]);
    setResults([]);
    setShowIdlePrompt(true);
    showToast(lang === 'en' ? 'Started a blank wheel' : 'Roda baru siap digunakan');
  };

  const handleOpenFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseEntries(content.replace(/,/g, '\n'));
      applyEntriesList(parsed);
      showToast(lang === 'en' ? `Loaded ${parsed.length} entries` : `Memuat ${parsed.length} nama peserta`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleHubImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setHubImage(reader.result);
        showToast(lang === 'en' ? 'Center image updated' : 'Gambar tengah roda dipasang');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveList = () => {
    const blob = new Blob([entries.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'daftar-peserta-wheel.txt';
    a.click();
    URL.revokeObjectURL(url);
    showToast(lang === 'en' ? 'Entries saved as .txt' : 'Daftar nama disimpan (.txt)');
  };

  const handleShareList = async () => {
    const text = entries.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      showToast(lang === 'en' ? 'Entries copied to clipboard' : 'Daftar peserta disalin ke clipboard');
    } catch {
      showToast(lang === 'en' ? 'Entries ready in editor' : 'Daftar siap dibagikan dari kolom Entri');
    }
  };

  const handleAddWheel = () => {
    const idx = savedWheels.length + 1;
    const newWheel: SavedWheel = {
      id: `wheel-${Date.now()}`,
      name: `Roda ${idx}`,
      entries: ['Opsi 1', 'Opsi 2', 'Opsi 3', 'Opsi 4'],
    };
    setSavedWheels((prev) => [...prev, newWheel]);
    setActiveWheelId(newWheel.id);
    applyEntriesList(newWheel.entries);
    setShowIdlePrompt(true);
    showToast(`${newWheel.name} ditambahkan`);
  };

  const activePointerShade = POINTER_SHADES[pointerColor] || POINTER_SHADES['#f0dd78'];

  return (
    <div
      className="min-h-screen flex flex-col text-slate-900 dark:text-zinc-100 transition-colors"
      style={{
        background: darkMode
          ? 'radial-gradient(circle at 22% 24%, rgba(62, 86, 118, 0.55) 0%, transparent 55%), radial-gradient(circle at 60% 78%, rgba(64, 52, 74, 0.42) 0%, transparent 58%), linear-gradient(135deg, #252f3f 0%, #1b202b 48%, #141519 100%)'
          : 'radial-gradient(circle at 30% 25%, #ffffff 0%, #e2e8f0 100%)',
      }}
    >
      <canvas
        ref={confettiCanvasRef}
        aria-hidden="true"
        className="fixed inset-0 w-full h-full pointer-events-none z-60"
      />

      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.csv"
        onChange={handleOpenFile}
        className="hidden"
      />
      <input
        ref={hubImageInputRef}
        type="file"
        accept="image/*"
        onChange={handleHubImageUpload}
        className="hidden"
      />

      {/* Wheel of Names Top Bar */}
      <header className="sticky top-0 z-30 flex items-stretch justify-between h-14 bg-white dark:bg-[#1e1e1e] border-b border-slate-200 dark:border-[#2e2e32]">
        <div className="flex items-center gap-3 px-4 whitespace-nowrap shrink-0">
          <svg className="w-9 h-9 rounded-md shrink-0" viewBox="0 0 32 32" aria-hidden="true">
            <defs>
              <clipPath id="brandSquareClip">
                <rect x="1" y="1" width="30" height="30" rx="5.5" />
              </clipPath>
            </defs>
            <g clipPath="url(#brandSquareClip)">
              <path d="M9.5,21.5 L-10,-8 L7,-14 Z" fill="#f0dd78" />
              <path d="M9.5,21.5 L7,-14 L22,-10 Z" fill="#b47fce" />
              <path d="M9.5,21.5 L22,-10 L42,14 Z" fill="#68ace5" />
              <path d="M9.5,21.5 L42,14 L38,34 Z" fill="#88d6ab" />
              <path d="M9.5,21.5 L38,34 L18,42 Z" fill="#f0dd78" />
              <path d="M9.5,21.5 L18,42 L1,42 Z" fill="#b47fce" />
              <path d="M9.5,21.5 L1,42 L-12,28 Z" fill="#68ace5" />
              <path d="M9.5,21.5 L-12,28 L-10,-8 Z" fill="#88d6ab" />
              <circle cx="9.5" cy="21.5" r="4.3" fill="#ffffff" />
            </g>
            <rect
              x="1"
              y="1"
              width="30"
              height="30"
              rx="5.5"
              fill="none"
              stroke="#5b9ee2"
              strokeWidth="1.5"
            />
          </svg>
          <span className="text-[20px] font-medium tracking-tight text-slate-900 dark:text-white">
            Wheel of Names
          </span>
        </div>

        <nav
          aria-label="Menu Utama"
          className="flex items-center gap-0.5 sm:gap-1 px-2 sm:px-3 overflow-x-auto"
        >
          {!isFullscreen && (
            <>
              <button
                type="button"
                onClick={() => setCustomizeOpen(true)}
                className="inline-flex items-center gap-2 h-10 px-2.5 sm:px-3 rounded-md text-slate-700 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2d2d30] text-[14px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <Palette className="w-4 h-4 shrink-0" />
                <span className="hidden md:inline">{labels.customize}</span>
              </button>

              <button
                type="button"
                onClick={handleNewWheel}
                className="inline-flex items-center gap-2 h-10 px-2.5 sm:px-3 rounded-md text-slate-700 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2d2d30] text-[14px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <FilePlus className="w-4 h-4 shrink-0" />
                <span className="hidden md:inline">{labels.newBtn}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label={labels.open}
            className={`inline-flex items-center justify-center gap-2 h-10 rounded-md text-slate-700 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2d2d30] text-[14px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              isFullscreen ? 'w-10 px-0' : 'px-2.5 sm:px-3'
            }`}
          >
            {isFullscreen ? (
              <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] shrink-0" fill="currentColor" aria-hidden="true">
                <path d="M20 6h-8l-2-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2z" />
              </svg>
            ) : (
              <>
                <FolderOpen className="w-4 h-4 shrink-0" />
                <span className="hidden md:inline">{labels.open}</span>
              </>
            )}
          </button>

          {!isFullscreen && (
            <>
              <button
                type="button"
                onClick={handleSaveList}
                className="inline-flex items-center gap-2 h-10 px-2.5 sm:px-3 rounded-md text-slate-700 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2d2d30] text-[14px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <Save className="w-4 h-4 shrink-0" />
                <span className="hidden md:inline">{labels.save}</span>
              </button>

              <button
                type="button"
                onClick={handleShareList}
                className="inline-flex items-center gap-2 h-10 px-2.5 sm:px-3 rounded-md text-slate-700 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2d2d30] text-[14px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span className="hidden md:inline">{labels.share}</span>
              </button>

              <button
                type="button"
                onClick={() => setGalleryOpen(true)}
                className="inline-flex items-center gap-2 h-10 px-2.5 sm:px-3 rounded-md text-slate-700 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2d2d30] text-[14px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <Search className="w-4 h-4 shrink-0" />
                <span className="hidden md:inline">{labels.gallery}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label={isFullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
            className="inline-flex items-center justify-center w-10 h-10 rounded-md text-slate-700 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2d2d30] shrink-0 transition-colors cursor-pointer"
          >
            {isFullscreen ? (
              <svg
                viewBox="0 0 24 24"
                className="w-[18px] h-[18px]"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M9 4v4a1 1 0 0 1-1 1H4" />
                <path d="M15 4v4a1 1 0 0 0 1 1h4" />
                <path d="M20 15h-4a1 1 0 0 0-1 1v4" />
                <path d="M4 15h4a1 1 0 0 1 1 1v4" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 24 24"
                className="w-[18px] h-[18px]"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M4 9V5a1 1 0 0 1 1-1h4" />
                <path d="M15 4h4a1 1 0 0 1 1 1v4" />
                <path d="M20 15v4a1 1 0 0 1-1 1h-4" />
                <path d="M9 20H5a1 1 0 0 1-1-1v-4" />
              </svg>
            )}
          </button>

          {!isFullscreen && (
            <>
              <div ref={moreMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setMoreMenuOpen((o) => !o)}
                  className="inline-flex items-center gap-1.5 h-10 px-2.5 sm:px-3 rounded-md text-slate-700 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2d2d30] text-[14px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <span>{labels.more}</span>
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                </button>

                {moreMenuOpen && (
                  <div className="fixed right-36 top-14 w-56 rounded-lg bg-white dark:bg-[#252529] border border-slate-200 dark:border-[#38383f] shadow-xl py-1.5 z-40">
                    <button
                      type="button"
                      onClick={() => {
                        setSoundEnabled((s) => !s);
                        setMoreMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-[#323238] cursor-pointer"
                    >
                      {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                      <span>{soundEnabled ? 'Matikan Suara' : 'Aktifkan Suara'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setDarkMode((d) => !d);
                        setMoreMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-[#323238] cursor-pointer"
                    >
                      {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                      <span>{darkMode ? 'Mode Terang' : 'Mode Gelap'}</span>
                    </button>

                    <a
                      href="/spin-wheel.html"
                      download="spin-wheel-offline.html"
                      onClick={() => setMoreMenuOpen(false)}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-[#323238]"
                    >
                      <Download className="w-4 h-4" />
                      <span>Unduh HTML Offline</span>
                    </a>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setLang((l) => (l === 'id' ? 'en' : 'id'))}
                className="inline-flex items-center gap-2 h-10 px-2.5 sm:px-3 rounded-md text-slate-700 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2d2d30] text-[14px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <Globe className="w-4 h-4 shrink-0" />
                <span className="hidden lg:inline">{labels.langName}</span>
              </button>
            </>
          )}
        </nav>
      </header>

      {/* Main Workspace */}
      <main
        className={`flex-1 w-full px-3 py-3 sm:px-4 grid gap-4 items-stretch relative ${
          panelCollapsed || isFullscreen
            ? 'grid-cols-1'
            : 'grid-cols-1 lg:grid-cols-[minmax(0,1fr)_348px]'
        }`}
      >
        {/* Left/Center: Wheel Area */}
        <section
          aria-label="Area Roda Undian"
          className="relative flex flex-col items-center justify-center lg:min-h-[calc(100vh-84px)] py-2"
        >
          {/* Floating Top-Left Pencil Button matching screenshot (hidden in fullscreen) */}
          {!isFullscreen && (
            <button
              type="button"
              aria-label="Edit judul roda"
              onClick={() => {
                setTitleDraft(wheelTitle);
                setTitleModalOpen(true);
              }}
              className="absolute top-2 left-1 w-9 h-9 rounded-full bg-slate-200 dark:bg-[#3f455d] hover:bg-slate-300 dark:hover:bg-[#505774] text-slate-700 dark:text-white flex items-center justify-center shadow-sm transition-colors cursor-pointer z-10"
            >
              <Pencil className="w-4 h-4" />
            </button>
          )}

          {wheelTitle.trim() && (
            <h1 className="mb-3 text-lg sm:text-xl font-bold text-slate-900 dark:text-white text-center px-12">
              {wheelTitle}
            </h1>
          )}

          <div
            className={`relative aspect-square flex items-center justify-center select-none ${
              isFullscreen
                ? 'w-[min(88vw,460px)] lg:w-[min(84vh,88vw,700px)]'
                : 'w-[min(88vw,440px)] lg:w-[min(80vh,100%,640px)]'
            }`}
          >
            <canvas
              ref={wheelCanvasRef}
              onClick={handleSpin}
              aria-label="Roda undian nama peserta"
              className={`w-full h-full rounded-full block shadow-[0_16px_48px_rgba(0,0,0,0.48)] ${
                isSpinning ? 'cursor-default' : 'cursor-pointer'
              }`}
            />

            {/* White center hub (supports optional custom center image) */}
            <button
              type="button"
              onClick={handleSpin}
              disabled={isSpinning || entries.length === 0}
              aria-label="Putar roda"
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[18.5%] h-[18.5%] min-w-16 min-h-16 rounded-full bg-white shadow-[0_3px_14px_rgba(0,0,0,0.25)] overflow-hidden transition-transform duration-150 hover:scale-105 active:scale-95 disabled:hover:scale-100 disabled:cursor-default cursor-pointer z-10 flex items-center justify-center"
            >
              {hubImage && (
                <img
                  src={hubImage}
                  alt="Logo tengah roda"
                  className="w-full h-full object-cover pointer-events-none"
                />
              )}
            </button>

            {/* Dynamic 3D Faceted Pointer at 3 o'clock matching active slice */}
            <svg
              viewBox="0 0 48 44"
              aria-hidden="true"
              className={`absolute -right-4 top-1/2 w-12 h-11 pointer-events-none z-10 drop-shadow-[0_4px_6px_rgba(0,0,0,0.45)] transition-transform duration-75 origin-[85%_50%] ${
                pointerFlick ? '-translate-y-1/2 -rotate-15' : '-translate-y-1/2 rotate-0'
              }`}
            >
              <polygon points="2,22 45,4 45,22" fill={activePointerShade.light} />
              <polygon points="2,22 45,22 45,40" fill={activePointerShade.dark} />
              <polyline
                points="2,22 45,4 45,40 2,22"
                fill="none"
                stroke="#1e293b"
                strokeWidth="1"
                strokeLinejoin="round"
                opacity="0.45"
              />
            </svg>
          </div>
        </section>

        {/* Expand button when panel is collapsed (hidden in fullscreen) */}
        {!isFullscreen && panelCollapsed && (
          <button
            type="button"
            aria-label="Tampilkan panel peserta"
            onClick={() => setPanelCollapsed(false)}
            className="hidden lg:flex fixed right-4 top-20 w-9 h-9 rounded-full bg-[#3f455d] hover:bg-[#505774] text-white items-center justify-center shadow-lg border border-[#5b627d] cursor-pointer z-20"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}

        {/* Right: Entries & Results Panel matching reference screenshot (hidden in fullscreen) */}
        {!isFullscreen && !panelCollapsed && (
          <aside
            aria-label="Panel Kontrol Peserta"
            className="relative bg-white dark:bg-[#1e1e21] border border-slate-200 dark:border-[#34343a] rounded-lg shadow-sm flex flex-col h-[480px] lg:h-[calc(100vh-84px)] lg:min-h-[500px] overflow-visible"
          >
            {/* Collapse > button on top-left corner of panel */}
            <button
              type="button"
              aria-label="Sembunyikan panel peserta"
              onClick={() => setPanelCollapsed(true)}
              className="hidden lg:flex absolute -left-4 top-2.5 w-8 h-8 rounded-full bg-slate-200 dark:bg-[#3f455d] hover:bg-slate-300 dark:hover:bg-[#505774] text-slate-700 dark:text-white items-center justify-center shadow-md border border-slate-300 dark:border-[#5b627d] cursor-pointer z-20"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {/* Tabs */}
            <div
              role="tablist"
              className="grid grid-cols-2 border-b border-slate-200 dark:border-[#34343a] bg-white dark:bg-[#1e1e21] rounded-t-lg overflow-hidden shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'entries'}
                onClick={() => setActiveTab('entries')}
                className={`h-11 text-sm font-semibold flex items-center justify-center gap-2 border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === 'entries'
                    ? 'border-slate-900 dark:border-zinc-100 text-slate-900 dark:text-zinc-100'
                    : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
              >
                <span>{labels.entries}</span>
                <span className="px-1.5 py-0.5 rounded-full bg-slate-200 dark:bg-[#52525b] text-[11px] font-bold text-slate-800 dark:text-white tabular-nums leading-none">
                  {entries.length}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'results'}
                onClick={() => setActiveTab('results')}
                className={`h-11 text-sm font-semibold flex items-center justify-center gap-2 border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === 'results'
                    ? 'border-slate-900 dark:border-zinc-100 text-slate-900 dark:text-zinc-100'
                    : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
              >
                <span>{labels.results}</span>
                <span className="px-1.5 py-0.5 rounded-full bg-slate-200 dark:bg-[#52525b] text-[11px] font-bold text-slate-800 dark:text-white tabular-nums leading-none">
                  {results.length}
                </span>
              </button>
            </div>

            <div className="flex-1 flex flex-col p-3.5 min-h-0">
              {activeTab === 'entries' ? (
                <div className="flex-1 flex flex-col gap-2.5 min-h-0">
                  {/* Toolbar Row 1: Acak & Urutkan */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleShuffle}
                      disabled={isSpinning || entries.length < 2}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] bg-[#4b5169] hover:bg-[#5c637e] text-white text-[13px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <Shuffle className="w-3.5 h-3.5 shrink-0" />
                      <span>{labels.shuffle}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSort}
                      disabled={isSpinning || entries.length < 2}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] bg-[#4b5169] hover:bg-[#5c637e] text-white text-[13px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <ArrowDownAZ className="w-3.5 h-3.5 shrink-0" />
                      <span>{labels.sort}</span>
                    </button>
                  </div>

                  {/* Toolbar Row 2: Tambah gambar ▾ & [ ] Lanjutan */}
                  <div className="flex items-center gap-3">
                    <div ref={imageMenuRef} className="relative">
                      <button
                        type="button"
                        onClick={() => setImageMenuOpen((o) => !o)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] bg-[#4b5169] hover:bg-[#5c637e] text-white text-[13px] font-semibold cursor-pointer transition-colors whitespace-nowrap"
                      >
                        <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                        <span>{labels.addImage}</span>
                        <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                      </button>

                      {imageMenuOpen && (
                        <div className="absolute left-0 mt-1 w-52 rounded-md bg-white dark:bg-[#252529] border border-slate-200 dark:border-[#38383f] shadow-xl py-1 z-30">
                          <button
                            type="button"
                            onClick={() => {
                              setImageMenuOpen(false);
                              hubImageInputRef.current?.click();
                            }}
                            className="w-full px-3 py-2 text-left text-xs font-medium hover:bg-slate-100 dark:hover:bg-[#323238] cursor-pointer"
                          >
                            Unggah gambar tengah roda
                          </button>
                          {hubImage && (
                            <button
                              type="button"
                              onClick={() => {
                                setHubImage(null);
                                setImageMenuOpen(false);
                                showToast('Gambar tengah dihapus');
                              }}
                              className="w-full px-3 py-2 text-left text-xs font-medium text-rose-500 hover:bg-slate-100 dark:hover:bg-[#323238] cursor-pointer"
                            >
                              Hapus gambar tengah
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <label className="inline-flex items-center gap-2 text-[13px] font-medium text-slate-700 dark:text-zinc-200 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={advancedOpen}
                        onChange={(e) => setAdvancedOpen(e.target.checked)}
                        className="w-4 h-4 rounded-xs accent-[#4b5169] cursor-pointer"
                      />
                      <span>{labels.advanced}</span>
                    </label>
                  </div>

                  {advancedOpen && (
                    <div className="px-3 py-2 rounded-md border border-slate-200 dark:border-[#34343a] bg-slate-50 dark:bg-[#141416] flex items-center justify-between gap-2 text-xs">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoRemoveWinner}
                          onChange={(e) => setAutoRemoveWinner(e.target.checked)}
                          className="w-3.5 h-3.5 accent-[#68ace5] cursor-pointer"
                        />
                        <span>Hapus otomatis pemenang setelah tutup</span>
                      </label>
                    </div>
                  )}

                  {/* Main Textarea */}
                  <textarea
                    value={entriesText}
                    onChange={(e) => handleTextareaChange(e.target.value)}
                    disabled={isSpinning}
                    spellCheck={false}
                    placeholder="Masukkan satu nama per baris..."
                    aria-label="Daftar nama peserta"
                    className="flex-1 w-full p-3 rounded-[4px] border border-slate-300 dark:border-[#686870] bg-white dark:bg-[#141416] text-slate-900 dark:text-zinc-100 text-[14px] leading-relaxed resize-none outline-none focus:border-[#68ace5] disabled:opacity-70"
                  />

                  {/* Bottom Split Button: + Tambahkan roda | ▾ */}
                  <div ref={wheelMenuRef} className="relative flex items-center justify-between pt-0.5">
                    <div className="inline-flex rounded-[4px] overflow-hidden shadow-xs">
                      <button
                        type="button"
                        onClick={handleAddWheel}
                        disabled={isSpinning}
                        className="inline-flex items-center gap-2 h-8.5 px-3.5 bg-[#4b5169] hover:bg-[#5c637e] text-white text-[13px] font-semibold cursor-pointer transition-colors disabled:opacity-50"
                      >
                        <Plus className="w-4 h-4 shrink-0" />
                        <span>{labels.addWheel}</span>
                      </button>
                      <button
                        type="button"
                        aria-label="Pilih roda tersimpan"
                        onClick={() => setWheelMenuOpen((o) => !o)}
                        className="inline-flex items-center justify-center w-8 h-8.5 bg-[#4b5169] hover:bg-[#5c637e] text-white border-l border-[#373c4f] cursor-pointer transition-colors"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <span className="text-xs font-medium text-slate-500 dark:text-zinc-400 tabular-nums">
                      {entries.length} {labels.participants}
                    </span>

                    {wheelMenuOpen && (
                      <div className="absolute left-0 bottom-10 w-56 rounded-md bg-white dark:bg-[#252529] border border-slate-200 dark:border-[#38383f] shadow-xl py-1 z-30">
                        {savedWheels.map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => {
                              setActiveWheelId(w.id);
                              applyEntriesList(w.entries);
                              setWheelMenuOpen(false);
                            }}
                            className={`w-full flex items-center justify-between px-3 py-2 text-left text-xs font-medium hover:bg-slate-100 dark:hover:bg-[#323238] cursor-pointer ${
                              w.id === activeWheelId ? 'text-[#68ace5] font-semibold' : ''
                            }`}
                          >
                            <span className="truncate">{w.name}</span>
                            <span className="text-slate-400 tabular-nums">{w.entries.length}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col gap-3 min-h-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500 dark:text-zinc-400 tabular-nums">
                      {results.length > 0 ? `${results.length} pemenang tercatat` : labels.noResults}
                    </span>

                    <button
                      type="button"
                      onClick={() => setResults([])}
                      disabled={results.length === 0}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] bg-[#4b5169] hover:bg-[#5c637e] text-white text-[13px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{labels.clearHistory}</span>
                    </button>
                  </div>

                  {results.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center text-center px-4 text-sm text-slate-500 dark:text-zinc-400">
                      {labels.noResults}
                      <br />
                      {labels.noResultsSub}
                    </div>
                  ) : (
                    <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                      {results.map((item, idx) => (
                        <div
                          key={`${item.name}-${item.time}-${idx}`}
                          className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-md border border-slate-200 dark:border-[#34343a] bg-slate-50 dark:bg-[#141416]"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-3 h-3 rounded-xs shrink-0"
                              style={{ backgroundColor: item.color }}
                            />
                            <span className="text-sm font-semibold truncate">{item.name}</span>
                          </div>
                          <span className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums whitespace-nowrap shrink-0">
                            #{results.length - idx} · {item.time}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </main>

      {/* Toast Notice */}
      {toastMsg && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-slate-900 dark:bg-[#2a2a30] text-white text-sm font-medium shadow-lg border border-slate-700">
          {toastMsg}
        </div>
      )}

      {/* Title Edit Modal */}
      {titleModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTitleModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
        >
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-[#1e1e21] border border-slate-200 dark:border-[#34343a] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-[#34343a]">
              <h2 className="text-lg font-bold">Judul Roda</h2>
            </div>
            <div className="p-5">
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                placeholder="Masukkan judul (opsional)..."
                className="w-full h-10 px-3 rounded-md border border-slate-300 dark:border-[#4d4d56] bg-white dark:bg-[#141416] text-sm outline-none focus:border-[#68ace5]"
              />
            </div>
            <div className="px-5 py-3 bg-slate-50 dark:bg-[#27272c] border-t border-slate-200 dark:border-[#34343a] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTitleModalOpen(false)}
                className="h-9 px-4 rounded-md border border-slate-300 dark:border-[#4d4d56] bg-white dark:bg-[#1e1e21] text-sm font-semibold cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  setWheelTitle(titleDraft.trim());
                  setTitleModalOpen(false);
                }}
                className="h-9 px-4 rounded-md bg-[#4b5169] hover:bg-[#5c637e] text-white text-sm font-semibold cursor-pointer"
              >
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customize Modal */}
      {customizeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCustomizeOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
        >
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#1e1e21] border border-slate-200 dark:border-[#34343a] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-[#34343a]">
              <h2 className="text-lg font-bold">{labels.customize}</h2>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold">Tema Tampilan</span>
                <button
                  type="button"
                  onClick={() => setDarkMode((d) => !d)}
                  className="inline-flex items-center gap-2 h-9 px-3.5 rounded-md bg-[#4b5169] hover:bg-[#5c637e] text-white text-sm font-semibold cursor-pointer"
                >
                  {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  <span>{darkMode ? 'Mode Gelap' : 'Mode Terang'}</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold">Efek Suara</span>
                <button
                  type="button"
                  onClick={() => setSoundEnabled((s) => !s)}
                  className="inline-flex items-center gap-2 h-9 px-3.5 rounded-md bg-[#4b5169] hover:bg-[#5c637e] text-white text-sm font-semibold cursor-pointer"
                >
                  {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  <span>{soundEnabled ? 'Aktif' : 'Mati'}</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-sm font-semibold">
                  <span>Durasi Putaran</span>
                  <span className="tabular-nums">{spinSeconds} detik</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={10}
                  step={1}
                  value={spinSeconds}
                  onChange={(e) => setSpinSeconds(Number(e.target.value))}
                  className="w-full accent-[#68ace5] cursor-pointer"
                />
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 dark:bg-[#27272c] border-t border-slate-200 dark:border-[#34343a] flex justify-end">
              <button
                type="button"
                onClick={() => setCustomizeOpen(false)}
                className="h-9 px-4 rounded-md bg-[#4b5169] hover:bg-[#5c637e] text-white text-sm font-semibold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Gallery Presets Modal */}
      {galleryOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setGalleryOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
        >
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#1e1e21] border border-slate-200 dark:border-[#34343a] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-[#34343a]">
              <h2 className="text-lg font-bold">{labels.gallery}</h2>
            </div>

            <div className="p-4 space-y-2 max-h-[60vh] overflow-y-auto">
              {PRESET_GALLERY.map((preset) => (
                <button
                  key={preset.title}
                  type="button"
                  onClick={() => {
                    applyEntriesList(preset.items);
                    setGalleryOpen(false);
                    showToast(`Memuat preset: ${preset.title}`);
                  }}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-lg border border-slate-200 dark:border-[#34343a] bg-slate-50 dark:bg-[#141416] hover:border-[#68ace5] text-left cursor-pointer transition-colors"
                >
                  <div>
                    <div className="text-sm font-semibold">{preset.title}</div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400 truncate max-w-[260px]">
                      {preset.items.join(', ')}
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400 tabular-nums shrink-0">
                    {preset.items.length} item
                  </span>
                </button>
              ))}
            </div>

            <div className="px-5 py-3 bg-slate-50 dark:bg-[#27272c] border-t border-slate-200 dark:border-[#34343a] flex justify-end">
              <button
                type="button"
                onClick={() => setGalleryOpen(false)}
                className="h-9 px-4 rounded-md border border-slate-300 dark:border-[#4d4d56] bg-white dark:bg-[#1e1e21] text-sm font-semibold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Winner Celebration Modal */}
      {winnerModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="winnerModalTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCloseWinnerModal();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
        >
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#1e1e21] border border-slate-200 dark:border-[#34343a] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-[#34343a]">
              <h2 id="winnerModalTitle" className="text-lg font-bold">
                {labels.winnerTitle}
              </h2>
            </div>

            <div className="px-6 py-7 text-center">
              <p className="text-sm font-semibold text-slate-500 dark:text-zinc-400 mb-3">
                {labels.congrats}
              </p>
              <div className="inline-flex items-center justify-center gap-3 max-w-full px-5 py-3 rounded-lg bg-slate-100 dark:bg-[#27272c] border border-slate-200 dark:border-[#34343a]">
                <span
                  className="w-4 h-4 rounded-xs shrink-0"
                  style={{ backgroundColor: winnerModal.color }}
                />
                <p className="text-2xl sm:text-3xl font-extrabold break-words">{winnerModal.name}</p>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 dark:bg-[#27272c] border-t border-slate-200 dark:border-[#34343a] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={handleCloseWinnerModal}
                className="h-9 px-4 rounded-md border border-slate-300 dark:border-[#4d4d56] bg-white dark:bg-[#1e1e21] hover:bg-slate-100 dark:hover:bg-[#34343a] text-sm font-semibold cursor-pointer transition-colors"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleRemoveWinner}
                className="h-9 px-4 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold cursor-pointer transition-colors"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Secret Rigging Modal */}
      {rigModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="rigModalTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRigModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/72"
        >
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#1e1e21] border border-slate-200 dark:border-[#34343a] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-[#34343a]">
              <h2 id="rigModalTitle" className="text-lg font-bold">
                Pengaturan Probabilitas Tersembunyi
              </h2>
            </div>

            <div className="px-5 py-4 max-h-[52vh] overflow-y-auto space-y-2">
              {entries.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-zinc-400 text-center py-6">
                  Daftar peserta masih kosong.
                </p>
              ) : (
                entryKeys.map((key, idx) => (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-slate-200 dark:border-[#34343a] bg-slate-50 dark:bg-[#141416]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400 tabular-nums w-6 shrink-0">
                        {idx + 1}.
                      </span>
                      <span className="text-sm font-semibold truncate">{entries[idx]}</span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="any"
                        aria-label={`Bobot persentase untuk ${entries[idx]}`}
                        value={draftWeights[key] ?? 0}
                        onChange={(e) => {
                          let val = parseFloat(e.target.value);
                          if (Number.isNaN(val) || val < 0) val = 0;
                          if (val > 100) val = 100;
                          setDraftWeights((prev) => ({ ...prev, [key]: val }));
                        }}
                        className="w-24 h-8.5 px-2.5 rounded-md border border-slate-300 dark:border-[#4d4d56] bg-white dark:bg-[#1e1e21] text-right text-sm font-semibold tabular-nums outline-none focus:border-[#68ace5]"
                      />
                      <span className="text-sm font-semibold text-slate-500 dark:text-zinc-400">%</span>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 dark:border-[#34343a] flex items-center justify-between gap-3 flex-wrap text-sm">
              <div>
                Total Persentase:{' '}
                <span className="font-bold tabular-nums">{draftTotal}%</span>
              </div>
              <span
                className={`font-semibold ${
                  entries.length > 0 && Math.abs(draftTotal - 100) <= 0.05
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {entries.length === 0
                  ? 'Tidak ada peserta aktif'
                  : Math.abs(draftTotal - 100) <= 0.05
                    ? 'Total valid (100%)'
                    : draftTotal === 0
                      ? 'Total 0% — akan dibagi rata otomatis'
                      : 'Akan dinormalisasi otomatis ke 100%'}
              </span>
            </div>

            <div className="px-5 py-3 bg-slate-50 dark:bg-[#27272c] border-t border-slate-200 dark:border-[#34343a] flex items-center justify-between gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => setDraftWeights(buildEqualWeights(entryKeys))}
                className="h-9 px-3.5 rounded-md border border-slate-300 dark:border-[#4d4d56] bg-white dark:bg-[#1e1e21] hover:bg-slate-100 dark:hover:bg-[#34343a] text-sm font-semibold cursor-pointer transition-colors"
              >
                Reset Sama Rata
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRigModalOpen(false)}
                  className="h-9 px-4 rounded-md border border-slate-300 dark:border-[#4d4d56] bg-white dark:bg-[#1e1e21] hover:bg-slate-100 dark:hover:bg-[#34343a] text-sm font-semibold cursor-pointer transition-colors"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextWeights: Record<string, number> = {};
                    entryKeys.forEach((k) => {
                      const val = Number(draftWeights[k]);
                      nextWeights[k] = Number.isFinite(val) && val >= 0 ? Math.min(100, val) : 0;
                    });
                    setWeightsMap(nextWeights);
                    setRigModalOpen(false);
                  }}
                  className="h-9 px-4 rounded-md bg-[#4b5169] hover:bg-[#5c637e] text-white text-sm font-semibold cursor-pointer transition-colors"
                >
                  Simpan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
