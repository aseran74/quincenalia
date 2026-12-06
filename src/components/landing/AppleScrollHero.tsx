import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fadeUp, stagger } from '@/components/landing/motion';

/* ------------------------------------------------------------------ */
/*  Configuración                                                      */
/* ------------------------------------------------------------------ */

/** Escritorio: 16:9. Móvil/tablet: 4:5. */
const DESKTOP_BASE = '/fotos-efecto/Foto-noche/escritorio';
const MOBILE_BASE = '/fotos-efecto/Foto-noche/movil';
/** Hasta 1023px usamos la secuencia vertical (móvil + tablet). */
const MOBILE_MQ = '(max-width: 1023px)';
const DESKTOP_FRAMES = 100;
/** Secuencia móvil comprimida: frame_000 … frame_076 */
const MOBILE_FRAMES = 77;

type Room = { frame: number; title?: string; text?: string };

/**
 * Una entrada por parada. `frame` es un índice de la secuencia.
 * La primera es la intro (sin caption). Ajusta frames y textos a tu recorrido real.
 */
const ROOMS_DESKTOP: Room[] = [
  { frame: 0 },
  { frame: 25, title: 'El salón', text: 'Luz de luna y velas sobre el sofá frente al mar.' },
  { frame: 50, title: 'La cocina', text: 'Comidas largas con la noche mediterránea de fondo.' },
  { frame: 71, title: 'El dormitorio', text: 'Descanso con vistas al acantilado iluminado.' },
  { frame: 96, title: 'El jacuzzi', text: 'El remate: baño bajo la luna llena.' },
];

/** En móvil: cocina 039, dormitorio 064, jacuzzi al final (076). */
const ROOMS_MOBILE: Room[] = [
  { frame: 0 },
  { frame: 25, title: 'El salón', text: 'Luz de luna y velas sobre el sofá frente al mar.' },
  { frame: 39, title: 'La cocina', text: 'Comidas largas con la noche mediterránea de fondo.' },
  { frame: 64, title: 'El dormitorio', text: 'Descanso con vistas al acantilado iluminado.' },
  { frame: 76, title: 'El jacuzzi', text: 'El remate: baño bajo la luna llena.' },
];

const GLIDE_MIN_MS = 700;
const GLIDE_MAX_MS = 1500;

const frameUrlsFor = (base: string, count: number) =>
  Array.from({ length: count }, (_, i) => {
    const n = String(i).padStart(3, '0');
    return `${base}/frame_${n}.jpg`;
  });

const DESKTOP_URLS = frameUrlsFor(DESKTOP_BASE, DESKTOP_FRAMES);
const MOBILE_URLS = frameUrlsFor(MOBILE_BASE, MOBILE_FRAMES);

const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/* ------------------------------------------------------------------ */
/*  Componente                                                         */
/* ------------------------------------------------------------------ */

const AppleScrollHero = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imagesRef = useRef<(HTMLImageElement | undefined)[]>([]);
  /** true cuando el fotograma terminó de cargar (bien o con error). */
  const settledRef = useRef<boolean[]>([]);
  const shownRef = useRef(0);
  const goToRef = useRef<(index: number) => void>(() => {});

  const [isCompact, setIsCompact] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(MOBILE_MQ).matches : false
  );
  const [ready, setReady] = useState(false);
  const [loadPct, setLoadPct] = useState(0);
  const [current, setCurrent] = useState(0);
  const [moving, setMoving] = useState(false);
  const reduceMotion = useReducedMotion();
  const frameUrls = isCompact ? MOBILE_URLS : DESKTOP_URLS;
  const totalFrames = frameUrls.length;
  const rooms = isCompact ? ROOMS_MOBILE : ROOMS_DESKTOP;
  const lastRoom = rooms.length - 1;
  const roomsRef = useRef(rooms);
  const totalFramesRef = useRef(totalFrames);
  roomsRef.current = rooms;
  totalFramesRef.current = totalFrames;

  useEffect(() => {
    const mq = window.matchMedia(MOBILE_MQ);
    const onChange = () => setIsCompact(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  /* ---------- Pintado: un fotograma entero, sin crossfade ---------- */
  const paint = useCallback((frame: number) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    shownRef.current = frame;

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

    const total = totalFramesRef.current;
    const target = Math.max(0, Math.min(total - 1, Math.round(frame)));
    let img = imagesRef.current[target];
    if (!img) {
      for (let d = 1; d < total && !img; d += 1) {
        img = imagesRef.current[target - d] ?? imagesRef.current[target + d];
      }
    }
    if (!img || !img.naturalWidth) return;

    const scaleBoost = w < 768 ? 1.08 : 1.02;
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
    ctx.drawImage(img, (w - drawWidth) / 2, (h - drawHeight) / 2, drawWidth, drawHeight);
  }, []);

  /* ---------- Carga ordenada, con concurrencia limitada ---------- */
  useEffect(() => {
    let cancelled = false;
    let next = 0;
    let done = 0;
    const CONCURRENCY = 6;

    imagesRef.current = [];
    settledRef.current = [];
    shownRef.current = 0;
    setReady(false);
    setLoadPct(0);
    setCurrent(0);
    setMoving(false);

    const total = frameUrls.length;
    const loadNext = () => {
      if (cancelled || next >= total) return;
      const index = next++;
      const img = new Image();
      img.decoding = 'async';

      const finish = (ok: boolean) => {
        if (cancelled) return;
        if (ok) imagesRef.current[index] = img;
        settledRef.current[index] = true;
        if (ok && index === 0) {
          setReady(true);
          paint(0);
        }
        done += 1;
        if (done % 8 === 0 || done === total) setLoadPct(done / total);
        loadNext();
      };

      img.onload = () => {
        // decode() evita el tirón la primera vez que se dibuja el fotograma
        (img.decode ? img.decode() : Promise.resolve()).catch(() => {}).then(() => finish(true));
      };
      img.onerror = () => finish(false);
      img.src = frameUrls[index];
    };

    for (let i = 0; i < CONCURRENCY; i += 1) loadNext();
    return () => {
      cancelled = true;
    };
  }, [paint, frameUrls]);

  /* ---------- Máquina de estados: un gesto = una parada ---------- */
  useEffect(() => {
    if (!ready) return;
    if (reduceMotion) {
      paint(0);
      return;
    }
    const section = sectionRef.current;
    if (!section) return;

    let alive = true;
    let raf = 0;
    let index = 0;
    let animating = false;
    let lastWheel = 0;
    let accum = 0;
    let consumed = false;
    let touchY: number | null = null;

    /** Un único tween a la vez. */
    const run = (duration: number, update: (eased: number) => void) =>
      new Promise<void>((resolve) => {
        const start = performance.now();
        const tick = (now: number) => {
          if (!alive) return resolve();
          const t = Math.min(1, (now - start) / duration);
          update(easeInOutCubic(t));
          if (t < 1) raf = requestAnimationFrame(tick);
          else resolve();
        };
        raf = requestAnimationFrame(tick);
      });

    const rangeReady = (a: number, b: number) => {
      const from = Math.max(0, Math.floor(Math.min(a, b)));
      const to = Math.min(totalFramesRef.current - 1, Math.ceil(Math.max(a, b)));
      for (let i = from; i <= to; i += 1) if (!settledRef.current[i]) return false;
      return true;
    };

    /** `snap` = además llevamos el scroll de la página hasta alinear la sección. */
    const goTo = async (i: number, snap = false) => {
      const stops = roomsRef.current;
      const last = stops.length - 1;
      if (animating || i < 0 || i > last) return;
      const fromFrame = shownRef.current;
      const toFrame = stops[i].frame;
      if (!rangeReady(fromFrame, toFrame)) return; // aún cargando ese tramo

      animating = true;
      index = i;
      setCurrent(i);
      setMoving(true);

      const y0 = window.scrollY;
      const y1 = snap ? section.getBoundingClientRect().top + y0 : y0;
      const frames = Math.abs(toFrame - fromFrame);
      const duration = Math.min(GLIDE_MAX_MS, Math.max(snap ? GLIDE_MIN_MS : 0, 700 + frames * 8));

      await run(duration, (e) => {
        paint(fromFrame + (toFrame - fromFrame) * e);
        // 'instant' evita pelearse con `scroll-behavior: smooth` del CSS global
        if (snap) window.scrollTo({ top: y0 + (y1 - y0) * e, behavior: 'instant' as ScrollBehavior });
      });
      if (!alive) return;
      animating = false;
      setMoving(false);
    };
    goToRef.current = (i) => {
      void goTo(i);
    };

    /** ¿Debemos bloquear el scroll nativo para este gesto? */
    const claims = (dir: number) => {
      if (animating) return true;
      const rect = section.getBoundingClientRect();
      if (Math.abs(rect.top) <= 2) {
        const next = index + dir;
        const last = roomsRef.current.length - 1;
        return next >= 0 && next <= last; // en los extremos dejamos salir con scroll nativo
      }
      if (dir < 0 && rect.top < 0 && rect.bottom > 0) return true; // reentrando desde abajo
      if (dir > 0 && rect.top > 2 && rect.top < window.innerHeight) return true; // entrando desde arriba
      return false;
    };

    const handle = (dir: number) => {
      const rect = section.getBoundingClientRect();
      const last = roomsRef.current.length - 1;
      if (Math.abs(rect.top) <= 2) void goTo(index + dir);
      else if (dir < 0 && rect.top < 0 && rect.bottom > 0) void goTo(last, true);
      else if (dir > 0 && rect.top > 2 && rect.top < window.innerHeight) void goTo(0, true);
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      const dir = Math.sign(e.deltaY);
      if (!dir || !claims(dir)) return;
      e.preventDefault();

      // Un gesto nuevo empieza tras ≥140 ms de silencio. La inercia del trackpad
      // mantiene vivo el gesto anterior y no puede disparar otra parada.
      const now = performance.now();
      if (now - lastWheel > 140) {
        accum = 0;
        consumed = false;
      }
      lastWheel = now;

      if (animating) {
        consumed = true;
        return;
      }
      if (consumed) return;
      accum += e.deltaY;
      if (Math.abs(accum) < 24) return;
      consumed = true;
      handle(Math.sign(accum));
    };

    const onTouchStart = (e: TouchEvent) => {
      touchY = e.touches[0]?.clientY ?? null;
      consumed = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (touchY === null) return;
      const dy = touchY - (e.touches[0]?.clientY ?? touchY);
      const dir = Math.sign(dy);
      if (!dir || !claims(dir)) return;
      e.preventDefault();
      if (consumed || animating || Math.abs(dy) < 36) return;
      consumed = true;
      handle(dir);
    };

    const onTouchEnd = () => {
      touchY = null;
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest('input,textarea,select,[contenteditable="true"]')) return;
      if (e.key === ' ' && el?.closest('button,a')) return;
      const dir =
        e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' '
          ? 1
          : e.key === 'ArrowUp' || e.key === 'PageUp'
            ? -1
            : 0;
      if (!dir || !claims(dir)) return;
      e.preventDefault();
      if (animating || e.repeat) return;
      handle(dir);
    };

    const onResize = () => paint(shownRef.current);

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize, { passive: true });

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [ready, reduceMotion, paint]);

  const introOn = reduceMotion || (current === 0 && !moving);
  const caption = rooms[Math.min(current, lastRoom)];
  const captionOn = !reduceMotion && current > 0 && !moving;

  return (
    <section
      ref={sectionRef}
      className="relative z-30 h-[100svh] w-full overflow-hidden bg-[#1a1612]"
      aria-label="Recorrido visual de la casa"
    >
      {!ready && (
        <img
          src={frameUrls[0]}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 z-[1] block h-full w-full"
        style={{ opacity: ready ? 1 : 0 }}
      />

      <div className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-t from-black/50 via-transparent to-black/20" />

      {/* Intro */}
      <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
        <AnimatePresence>
          {introOn && (
            <motion.div
              key="intro"
              className="pointer-events-auto mx-auto w-full max-w-4xl px-5 pt-16 text-center text-white sm:pt-8"
              initial={reduceMotion ? false : 'hidden'}
              animate={reduceMotion ? undefined : 'show'}
              exit={{ opacity: 0, transition: { duration: 0.25 } }}
              variants={stagger}
            >
              <motion.h1
                variants={fadeUp}
                className="landing-display xs:text-4xl mb-3 text-[1.85rem] font-semibold leading-tight sm:mb-6 sm:text-5xl md:text-6xl lg:text-7xl"
                style={{ textShadow: '0 2px 16px rgba(0,0,0,0.55)' }}
              >
                Ha llegado otra manera de veranear
                <span className="text-primary">.</span>
              </motion.h1>
              <motion.p
                variants={fadeUp}
                className="mx-auto mb-6 max-w-2xl rounded-[2rem] border border-white/20 bg-white/15 px-6 py-4 text-[0.95rem] font-light leading-relaxed backdrop-blur-md sm:mb-10 sm:rounded-[2.5rem] sm:px-8 sm:py-5 sm:text-xl md:text-2xl"
              >
                Accede a propiedades exclusivas por una fracción del coste. Disfruta, rentabiliza e intercambia.
              </motion.p>
              <motion.div variants={fadeUp} className="flex justify-center">
                <Button
                  size="lg"
                  className="min-h-11 rounded-full bg-primary px-7 py-3 text-sm font-semibold text-primary-foreground shadow-lg hover:bg-primary/90 sm:text-base"
                  asChild
                >
                  <Link to="/properties">
                    Explorar propiedades
                    <ArrowRight className="ml-2 h-5 w-5" />
                  </Link>
                </Button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Caption de cada habitación */}
      {!reduceMotion && (
        <div
          className="pointer-events-none absolute bottom-8 left-5 right-16 z-20 sm:bottom-24 sm:left-10 sm:right-auto sm:max-w-xs"
          aria-live="polite"
        >
          <AnimatePresence mode="wait">
            {captionOn && (
              <motion.div
                key={current}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.2 } }}
                transition={{ duration: 0.5, ease: [0.23, 1, 0.32, 1] }}
                className="rounded-[1.5rem] border border-white/20 bg-white/15 px-5 py-4 text-white backdrop-blur-md"
              >
                <h2 className="landing-display text-xl font-semibold sm:text-2xl">{caption.title}</h2>
                <p className="mt-1 text-sm font-light leading-relaxed sm:text-base">{caption.text}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Indicador de paradas (también navegable) */}
      {!reduceMotion && (
        <div className="absolute right-1 top-1/2 z-20 flex -translate-y-1/2 flex-col items-center sm:right-5">
          {rooms.map((room, i) => (
            <button
              key={room.frame}
              type="button"
              onClick={() => goToRef.current(i)}
              aria-label={i === 0 ? 'Inicio del recorrido' : `Ir a ${room.title}`}
              aria-current={i === current}
              className="flex h-8 w-8 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <span
                className={`w-1.5 rounded-full transition-[height,background-color] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                  i === current ? 'h-7 bg-white' : 'h-1.5 bg-white/45'
                }`}
              />
            </button>
          ))}
        </div>
      )}

      {loadPct < 1 && (
        <div className="absolute inset-x-0 bottom-0 z-30 h-0.5 bg-white/15" aria-hidden="true">
          <div
            className="h-full bg-white/70 transition-[width] duration-300"
            style={{ width: `${loadPct * 100}%` }}
          />
        </div>
      )}

      <a
        href="#zonas-destacadas"
        className="absolute bottom-6 left-1/2 z-30 hidden h-11 w-11 -translate-x-1/2 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-white/10 text-white backdrop-blur-md transition-colors duration-200 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:flex"
      >
        <ChevronDown className="h-5 w-5" aria-hidden="true" />
        <span className="sr-only">Ir a las zonas</span>
      </a>
    </section>
  );
};

export default AppleScrollHero;
