import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fadeUp, stagger } from '@/components/landing/motion';

const ASSET_BASE = '/fotos-efecto/villanoche2';
/** Fotogramas pares: bastante densos para seguir la cámara, sin fundir fotos distintas. */
const SOURCE_FRAMES = 480;
const FRAME_STEP = 2;
const FRAME_INDICES: number[] = [];
for (let s = 1; s <= SOURCE_FRAMES; s += FRAME_STEP) FRAME_INDICES.push(s);
const FRAME_SEQUENCE = FRAME_INDICES.map(
  (n) => `${ASSET_BASE}/${String(n).padStart(4, '0')}.jpg`
);
const TOTAL_FRAMES = FRAME_SEQUENCE.length;

/** Más alto = fotogramas más lentos al hacer scroll */
const SCROLL_HEIGHT_VH = 520;

/** Fotogramas donde descansa el recorrido; cada gesto desliza hasta el siguiente. */
const SCROLL_STOPS = [60, 120, 180];
const GLIDE_MS = 1400;
const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

const AppleScrollHero = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imagesRef = useRef<(HTMLImageElement | undefined)[]>([]);
  const frameRef = useRef(0);
  const [ready, setReady] = useState(false);
  const [loadPct, setLoadPct] = useState(0);
  const [progress, setProgress] = useState(0);
  const reduceMotion = useReducedMotion();

  /** Un solo fotograma nítido. Sin fundido: el seguimiento lo hace el cambio de foto. */
  const paint = useCallback((frame: number) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelW = Math.floor(w * dpr);
    const pixelH = Math.floor(h * dpr);
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const index = Math.max(0, Math.min(TOTAL_FRAMES - 1, Math.round(frame)));
    const first = imagesRef.current[index];
    if (!first?.complete || !first.naturalWidth) return;

    const scaleBoost = w < 768 ? 1.08 : 1.02;
    const cover = (img: HTMLImageElement, alpha: number) => {
      const imgAspect = img.naturalWidth / img.naturalHeight;
      let drawWidth: number;
      let drawHeight: number;
      if (imgAspect > w / h) {
        drawHeight = h * scaleBoost;
        drawWidth = drawHeight * imgAspect;
      } else {
        drawWidth = w * scaleBoost;
        drawHeight = drawWidth / imgAspect;
      }
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, (w - drawWidth) / 2, (h - drawHeight) / 2, drawWidth, drawHeight);
    };

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, h);
    cover(first, 1);
    frameRef.current = index;
  }, []);

  useEffect(() => {
    let cancelled = false;
    let loaded = 0;
    let cursor = 0;
    const CONCURRENCY = 16;

    const loadNext = () => {
      if (cancelled || cursor >= TOTAL_FRAMES) return;
      const index = cursor;
      cursor += 1;
      const img = new Image();
      img.decoding = 'async';
      const done = () => {
        if (cancelled) return;
        imagesRef.current[index] = img;
        loaded += 1;
        setLoadPct(Math.round((loaded / TOTAL_FRAMES) * 100));
        if (loaded === 1) paint(0);
        if (loaded >= TOTAL_FRAMES) {
          setReady(true);
          paint(0);
        }
        loadNext();
      };
      img.onload = done;
      img.onerror = done;
      img.src = FRAME_SEQUENCE[index];
    };

    for (let i = 0; i < CONCURRENCY; i += 1) loadNext();

    return () => {
      cancelled = true;
    };
  }, [paint]);

  useEffect(() => {
    if (!ready) return;

    if (reduceMotion) {
      paint(0);
      setProgress(0);
      return;
    }

    const section = sectionRef.current;
    if (!section) return;

    let loopRaf = 0;
    let glideRaf = 0;
    let gliding = false;
    let cooldownUntil = 0;
    let wheelAccum = 0;
    let touchY: number | null = null;
    let target = 0;
    let shown = frameRef.current;
    let lastProgress = -1;

    const runway = () => section.offsetHeight - window.innerHeight;
    const topForFrame = (frame: number) =>
      section.offsetTop + (frame / (TOTAL_FRAMES - 1)) * runway();

    const isPinned = () => {
      const rect = section.getBoundingClientRect();
      return rect.top <= 1 && rect.bottom >= window.innerHeight - 1;
    };

    const readScroll = () => {
      const rect = section.getBoundingClientRect();
      const total = runway();
      const scrolled = Math.min(Math.max(-rect.top, 0), total);
      const p = total > 0 ? scrolled / total : 0;
      target = p * (TOTAL_FRAMES - 1);
      if (Math.abs(p - lastProgress) > 0.002) {
        lastProgress = p;
        setProgress(p);
      }
    };

    const loop = () => {
      loopRaf = requestAnimationFrame(loop);
      readScroll();
      const diff = target - shown;
      if (Math.abs(diff) < 0.002) {
        if (shown !== target) {
          shown = target;
          paint(shown);
        }
        return;
      }
      shown += diff * 0.16;
      paint(shown);
    };

    const nextStop = (dir: number) => {
      if (dir > 0) return SCROLL_STOPS.find((stop) => stop > target + 0.5);
      for (let i = SCROLL_STOPS.length - 1; i >= 0; i -= 1) {
        if (SCROLL_STOPS[i] < target - 0.5) return SCROLL_STOPS[i];
      }
      return undefined;
    };

    const glideTo = (frame: number) => {
      const from = window.scrollY;
      const to = topForFrame(frame);
      if (Math.abs(to - from) < 2) return;
      gliding = true;
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / GLIDE_MS);
        window.scrollTo(0, from + (to - from) * easeInOutCubic(t));
        if (t < 1) {
          glideRaf = requestAnimationFrame(step);
        } else {
          gliding = false;
          wheelAccum = 0;
          cooldownUntil = performance.now() + 380;
        }
      };
      glideRaf = requestAnimationFrame(step);
    };

    const tryStep = (dir: number, event: Event) => {
      if (!isPinned()) return;
      const stop = nextStop(dir);
      if (stop === undefined) return;
      event.preventDefault();
      if (gliding || performance.now() < cooldownUntil) return;
      glideTo(stop);
    };

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      const dir = Math.sign(event.deltaY);
      if (!dir || !isPinned() || nextStop(dir) === undefined) return;
      event.preventDefault();
      if (gliding || performance.now() < cooldownUntil) return;
      wheelAccum += event.deltaY;
      if (Math.abs(wheelAccum) < 12) return;
      wheelAccum = 0;
      tryStep(dir, event);
    };

    const onTouchStart = (event: TouchEvent) => {
      touchY = event.touches[0]?.clientY ?? null;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (touchY === null) return;
      const dy = touchY - (event.touches[0]?.clientY ?? touchY);
      const dir = Math.sign(dy);
      if (!dir || !isPinned() || nextStop(dir) === undefined) return;
      event.preventDefault();
      if (Math.abs(dy) > 36) {
        tryStep(dir, event);
        touchY = null;
      }
    };

    const onTouchEnd = () => {
      touchY = null;
    };

    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const dir =
        event.key === 'ArrowDown' || event.key === 'PageDown' || event.key === ' '
          ? 1
          : event.key === 'ArrowUp' || event.key === 'PageUp'
            ? -1
            : 0;
      if (dir) tryStep(dir, event);
    };

    const onResize = () => paint(shown);

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize, { passive: true });
    loopRaf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(loopRaf);
      cancelAnimationFrame(glideRaf);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [ready, reduceMotion, paint]);

  const activeStop = SCROLL_STOPS.reduce(
    (best, stop, index) =>
      Math.abs(stop - progress * (TOTAL_FRAMES - 1)) <
      Math.abs(SCROLL_STOPS[best] - progress * (TOTAL_FRAMES - 1))
        ? index
        : best,
    0
  );

  const introVisible = reduceMotion || progress < 0.08;
  const introOpacity = reduceMotion ? 1 : Math.max(0, 1 - progress / 0.08);
  const sectionHeight = reduceMotion ? '100svh' : `${SCROLL_HEIGHT_VH}vh`;
  return (
    <section
      ref={sectionRef}
      className="relative z-30"
      style={{ height: sectionHeight }}
      aria-label="Recorrido visual de la casa"
    >
        <div className="sticky top-0 h-[100svh] w-full overflow-hidden bg-[#0c0907]">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 z-[1] block h-full w-full"
          style={{ opacity: loadPct > 0 ? 1 : 0 }}
        />
        {!ready && (
          <div className="absolute inset-0 z-[2] flex items-end justify-center pb-10 pointer-events-none">
            <div className="w-40 h-0.5 overflow-hidden rounded-full bg-white/20">
              <div
                className="h-full bg-white/80 transition-[width] duration-300 ease-out"
                style={{ width: `${loadPct}%` }}
              />
            </div>
          </div>
        )}

        <div className="absolute inset-0 z-10 bg-gradient-to-t from-black/50 via-transparent to-black/20 pointer-events-none" />

        <motion.div
          className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none"
          style={{ opacity: introOpacity }}
        >
          {introVisible && (
            <div className="pointer-events-auto text-center text-white max-w-4xl mx-auto px-5 pt-16 sm:pt-8 w-full">
              <motion.div
                initial={reduceMotion ? false : 'hidden'}
                animate={reduceMotion ? undefined : 'show'}
                variants={stagger}
              >
                <motion.h1
                  variants={fadeUp}
                  className="landing-display text-[1.85rem] leading-tight xs:text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-semibold mb-3 sm:mb-6"
                  style={{ textShadow: '0 2px 16px rgba(0,0,0,0.55)' }}
                >
                  Ha llegado otra manera de veranear
                  <span className="text-primary">.</span>
                </motion.h1>
                <motion.p
                  variants={fadeUp}
                  className="text-[0.95rem] sm:text-xl md:text-2xl mb-6 sm:mb-10 font-light max-w-2xl mx-auto leading-relaxed rounded-[2rem] sm:rounded-[2.5rem] border border-white/20 bg-white/15 px-6 py-4 sm:px-8 sm:py-5 backdrop-blur-md"
                >
                  Accede a propiedades exclusivas por una fracción del coste. Disfruta, rentabiliza e intercambia.
                </motion.p>
                <motion.div variants={fadeUp} className="flex justify-center">
                  <Button
                    size="lg"
                    className="min-h-11 bg-primary hover:bg-primary/90 text-primary-foreground rounded-full px-7 py-3 text-sm sm:text-base font-semibold shadow-lg"
                    asChild
                  >
                    <Link to="/properties">
                      Explorar propiedades
                      <ArrowRight className="ml-2 h-5 w-5" />
                    </Link>
                  </Button>
                </motion.div>
              </motion.div>
            </div>
          )}
        </motion.div>

        {!reduceMotion && (
          <div
            className="absolute right-5 sm:right-8 top-1/2 z-20 -translate-y-1/2 flex flex-col items-center gap-2.5"
            aria-hidden="true"
          >
            {SCROLL_STOPS.map((stop, index) => (
              <span
                key={stop}
                className={`w-1.5 rounded-full transition-[height,background-color] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                  index === activeStop ? 'h-7 bg-white' : 'h-1.5 bg-white/45'
                }`}
              />
            ))}
          </div>
        )}

        <a
          href="#zonas-destacadas"
          className="absolute bottom-6 left-1/2 z-30 hidden -translate-x-1/2 sm:flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-white/10 text-white backdrop-blur-md cursor-pointer transition-colors duration-200 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <ChevronDown className="h-5 w-5" aria-hidden="true" />
          <span className="sr-only">Ir a las zonas</span>
        </a>
      </div>
    </section>
  );
};

export default AppleScrollHero;
