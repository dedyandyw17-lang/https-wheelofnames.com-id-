import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownAZ,
  Download,
  Maximize2,
  Minimize2,
  Moon,
  Shuffle,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';

// Exact 4-color pastel Wheel of Names palette matching reference image
const PALETTE = ['#68ace5', '#88d6ab', '#f0dd78', '#b47fce'] as const;

const STORAGE_KEYS = {
  ENTRIES: 'wn_offline_entries_v2',
  RESULTS: 'wn_offline_results_v2',
  WEIGHTS: 'wn_offline_weights_v2',
  THEME: 'wn_offline_theme_v2',
  SOUND: 'wn_offline_sound_v2',
} as const;

const DEFAULT_ENTRIES = ['BAMBANG', 'RIEFKA', 'FATMA', 'TIKA', 'ANDI', 'BUDI', 'CITRA', 'DEWI'];
const SPIN_DURATION_MS = 5000;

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
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const [entriesText, setEntriesText] = useState<string>(() => {
    const saved = loadJSON<string[] | null>(STORAGE_KEYS.ENTRIES, null);
    const initial = Array.isArray(saved) ? saved : DEFAULT_ENTRIES;
    return initial.join('\n');
  });

  const entries = useMemo(() => parseEntries(entriesText), [entriesText]);
  const entryKeys = useMemo(() => getOccurrenceKeys(entries), [entries]);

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

  const [winnerModal, setWinnerModal] = useState<ActiveWinner | null>(null);
  const [rigModalOpen, setRigModalOpen] = useState<boolean>(false);
  const [draftWeights, setDraftWeights] = useState<Record<string, number>>({});

  const wheelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const confettiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotationRef = useRef<number>(-Math.PI * 0.62);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const flickTimerRef = useRef<number | null>(null);
  const confettiFrameRef = useRef<number | null>(null);
  const spinFrameRef = useRef<number | null>(null);
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const recentSecretTimesRef = useRef<{ KeyF: number; KeyJ: number; KeyB: number }>({
    KeyF: 0,
    KeyJ: 0,
    KeyB: 0,
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    saveJSON(STORAGE_KEYS.THEME, darkMode);
  }, [darkMode]);

  useEffect(() => {
    saveJSON(STORAGE_KEYS.SOUND, soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    saveJSON(STORAGE_KEYS.ENTRIES, entries);
  }, [entries]);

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
        ctx.fillText('Tambahkan nama peserta di panel kanan', cx, cy - radius * 0.36);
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
        drawCurvedArcText(ctx, 'Klik untuk memutar', cx, cy, radius * 0.57, -Math.PI / 2, false);
        drawCurvedArcText(ctx, 'atau tekan ctrl+enter', cx, cy, radius * 0.58, Math.PI / 2, true);
      }

      ctx.restore();
    },
    [darkMode, entries, isSpinning, showIdlePrompt],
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
    };
    syncSize();
    const observer = new ResizeObserver(syncSize);
    observer.observe(canvas);
    window.addEventListener('resize', syncSize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', syncSize);
    };
  }, [drawWheel]);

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

    const animate = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / SPIN_DURATION_MS);
      const eased = 1 - Math.pow(1 - progress, 3);
      rotationRef.current = startRotation + (targetRotation - startRotation) * eased;
      drawWheel(true, false);

      const currentSlice = getCurrentSliceIndex(rotationRef.current, n);
      if (currentSlice !== lastSliceIndex) {
        lastSliceIndex = currentSlice;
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
    startConfetti,
    triggerPointerFlick,
  ]);

  const handleTextareaChange = (value: string) => {
    setEntriesText(value);
    const nextList = parseEntries(value);
    setWeightsMap((prev) => syncWeightsWithEntries(nextList, prev));
  };

  const applyEntriesList = (nextList: string[]) => {
    setEntriesText(nextList.join('\n'));
    setWeightsMap((prev) => syncWeightsWithEntries(nextList, prev));
  };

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

  const handleCloseWinnerModal = useCallback(() => {
    setWinnerModal(null);
    stopConfetti();
  }, [stopConfetti]);

  const handleRemoveWinner = () => {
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
    handleCloseWinnerModal();
  };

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
        if (rigModalOpen) setRigModalOpen(false);
        if (winnerModal) handleCloseWinnerModal();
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
  }, [handleCloseWinnerModal, handleSpin, openRigModal, rigModalOpen, winnerModal]);

  const draftTotal = useMemo(() => {
    let sum = 0;
    entryKeys.forEach((k) => {
      const val = Number(draftWeights[k]);
      if (Number.isFinite(val) && val > 0) sum += val;
    });
    return Math.round(sum * 100) / 100;
  }, [draftWeights, entryKeys]);

  const handleToggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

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

      {/* Top Bar matching Wheel of Names */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-4 h-[52px] px-4 sm:px-5 bg-white dark:bg-[#1c1c1e] border-b border-slate-200 dark:border-[#303036]">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <svg className="w-8 h-8 rounded-md shrink-0" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="6" fill="#2c2c31" />
            <path d="M16 16 L16 3 A13 13 0 0 1 29 16 Z" fill="#68ace5" />
            <path d="M16 16 L29 16 A13 13 0 0 1 16 29 Z" fill="#b47fce" />
            <path d="M16 16 L16 29 A13 13 0 0 1 3 16 Z" fill="#f0dd78" />
            <path d="M16 16 L3 16 A13 13 0 0 1 16 3 Z" fill="#88d6ab" />
            <circle cx="16" cy="16" r="3.2" fill="#ffffff" />
          </svg>
          <span className="text-[19px] font-medium tracking-tight">Wheel of Names</span>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSoundEnabled((s) => !s)}
            className="inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-md text-slate-700 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2a2a2f] text-[13.5px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 shrink-0" /> : <VolumeX className="w-4 h-4 shrink-0" />}
            <span className="hidden sm:inline">{soundEnabled ? 'Suara Aktif' : 'Suara Mati'}</span>
          </button>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            className="inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-md text-slate-700 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2a2a2f] text-[13.5px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
            <span className="hidden sm:inline">{darkMode ? 'Mode Terang' : 'Mode Gelap'}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label={isFullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
            className="hidden md:inline-flex items-center gap-1.5 h-9 px-2.5 rounded-md text-slate-700 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2a2a2f] text-[13.5px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4 shrink-0" /> : <Maximize2 className="w-4 h-4 shrink-0" />}
          </button>

          <a
            href="/spin-wheel.html"
            download="spin-wheel-offline.html"
            className="inline-flex items-center gap-1.5 h-8 px-3 ml-1 rounded-md bg-[#4b5169] hover:bg-[#5c637e] text-white text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Unduh HTML Offline</span>
          </a>
        </div>
      </header>

      {/* Main 2-Column Workspace */}
      <main className="flex-1 w-full px-4 py-4 sm:px-5 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-5 items-stretch">
        {/* Left/Center: Wheel Area */}
        <section
          aria-label="Area Roda Undian"
          className="flex flex-col items-center justify-center lg:min-h-[calc(100vh-88px)] py-2"
        >
          <div className="relative w-[min(88vw,440px)] lg:w-[min(78vh,100%,620px)] aspect-square flex items-center justify-center select-none">
            <canvas
              ref={wheelCanvasRef}
              onClick={handleSpin}
              aria-label="Roda undian nama peserta"
              className={`w-full h-full rounded-full block shadow-[0_16px_48px_rgba(0,0,0,0.48)] ${
                isSpinning ? 'cursor-default' : 'cursor-pointer'
              }`}
            />

            {/* Pure white center hub matching screenshot */}
            <button
              type="button"
              onClick={handleSpin}
              disabled={isSpinning || entries.length === 0}
              aria-label="Putar roda"
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[19%] h-[19%] min-w-16 min-h-16 rounded-full bg-white shadow-[0_3px_14px_rgba(0,0,0,0.25)] transition-transform duration-150 hover:scale-105 active:scale-95 disabled:hover:scale-100 disabled:cursor-default cursor-pointer z-10"
            />

            {/* Faceted 3D blue pointer at 3 o'clock */}
            <svg
              viewBox="0 0 48 44"
              aria-hidden="true"
              className={`absolute -right-4.5 top-1/2 w-12 h-11 pointer-events-none z-10 drop-shadow-[0_4px_6px_rgba(0,0,0,0.45)] transition-transform duration-75 origin-[85%_50%] ${
                pointerFlick ? '-translate-y-1/2 -rotate-15' : '-translate-y-1/2 rotate-0'
              }`}
            >
              <polygon points="2,22 45,4 45,22" fill="#8bc7f5" />
              <polygon points="2,22 45,22 45,40" fill="#4383bd" />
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

        {/* Right: Entries & Results Panel matching Wheel of Names dark card */}
        <aside
          aria-label="Panel Kontrol Peserta"
          className="bg-white dark:bg-[#1e1e21] border border-slate-200 dark:border-[#34343a] rounded-lg shadow-sm flex flex-col h-[460px] lg:h-[calc(100vh-88px)] lg:min-h-[480px] overflow-hidden"
        >
          {/* Tabs */}
          <div
            role="tablist"
            className="grid grid-cols-2 border-b border-slate-200 dark:border-[#34343a] bg-white dark:bg-[#1e1e21]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'entries'}
              onClick={() => setActiveTab('entries')}
              className={`h-11 text-sm font-semibold flex items-center justify-center gap-1.5 border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'entries'
                  ? 'border-slate-900 dark:border-zinc-100 text-slate-900 dark:text-zinc-100'
                  : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <span>Entri</span>
              <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
                ({entries.length})
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'results'}
              onClick={() => setActiveTab('results')}
              className={`h-11 text-sm font-semibold flex items-center justify-center gap-1.5 border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'results'
                  ? 'border-slate-900 dark:border-zinc-100 text-slate-900 dark:text-zinc-100'
                  : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <span>Hasil</span>
              <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
                ({results.length})
              </span>
            </button>
          </div>

          <div className="flex-1 flex flex-col p-3.5 min-h-0">
            {activeTab === 'entries' ? (
              <div className="flex-1 flex flex-col gap-3 min-h-0">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleShuffle}
                      disabled={isSpinning || entries.length < 2}
                      className="inline-flex items-center gap-1.5 h-8.5 px-3.5 rounded-[5px] bg-[#4b5169] hover:bg-[#5c637e] text-white text-[13px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <Shuffle className="w-3.5 h-3.5 shrink-0" />
                      <span>Acak</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSort}
                      disabled={isSpinning || entries.length < 2}
                      className="inline-flex items-center gap-1.5 h-8.5 px-3.5 rounded-[5px] bg-[#4b5169] hover:bg-[#5c637e] text-white text-[13px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <ArrowDownAZ className="w-3.5 h-3.5 shrink-0" />
                      <span>Urutkan</span>
                    </button>
                  </div>

                  <span className="text-xs font-medium text-slate-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
                    {entries.length} peserta
                  </span>
                </div>

                <textarea
                  value={entriesText}
                  onChange={(e) => handleTextareaChange(e.target.value)}
                  disabled={isSpinning}
                  spellCheck={false}
                  placeholder="Masukkan satu nama per baris..."
                  aria-label="Daftar nama peserta"
                  className="flex-1 w-full p-3 rounded-md border border-slate-300 dark:border-[#4d4d56] bg-white dark:bg-[#141416] text-slate-900 dark:text-zinc-100 text-[14.5px] leading-relaxed resize-none outline-none focus:border-[#68ace5] disabled:opacity-70"
                />
              </div>
            ) : (
              <div className="flex-1 flex flex-col gap-3 min-h-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500 dark:text-zinc-400 tabular-nums">
                    {results.length > 0 ? `${results.length} pemenang tercatat` : 'Belum ada pemenang'}
                  </span>

                  <button
                    type="button"
                    onClick={() => setResults([])}
                    disabled={results.length === 0}
                    className="inline-flex items-center gap-1.5 h-8.5 px-3.5 rounded-[5px] bg-[#4b5169] hover:bg-[#5c637e] text-white text-[13px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Hapus Riwayat</span>
                  </button>
                </div>

                {results.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center px-4 text-sm text-slate-500 dark:text-zinc-400">
                    Belum ada riwayat pemenang.
                    <br />
                    Putar roda untuk memilih pemenang pertama.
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
      </main>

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
                Kita punya pemenang!
              </h2>
            </div>

            <div className="px-6 py-7 text-center">
              <p className="text-sm font-semibold text-slate-500 dark:text-zinc-400 mb-3">
                Selamat kepada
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
