import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, ChevronDown, Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fadeUp, stagger } from '@/components/landing/motion';

const ASSET_BASE =
  '/fotos-efecto/Fotos-casa/Designing_house_with_cliff_jacuzzi_c2ebf776_1080p';
const VIDEO_SRC = `${ASSET_BASE}.mp4`;
const TOTAL_FRAMES = 70;
const FRAME_SEQUENCE = Array.from({ length: TOTAL_FRAMES }, (_, i) => {
  const n = String(i).padStart(3, '0');
  return `${ASSET_BASE}_${n}.jpg`;
});

/** Más alto = fotogramas más lentos al hacer scroll */
const SCROLL_HEIGHT_VH = 520;

/**
 * Paradas del vídeo: `at` en segundos, `hold` el tramo lento.
 * La velocidad baja y sube con rampa, sin corte seco.
 */
const VIDEO_STOPS: { at: number; hold: number }[] = [
  { at: 2, hold: 0.8 },
  { at: 3.5, hold: 0.8 },
  { at: 12.1, hold: 0.8 },
  { at: 16.8, hold: 0.8 },
];
const STOP_MIN_RATE = 0.18;
const easeInOut = (t: number) => t * t * (3 - 2 * t);

/** Fotograma donde se queda cada estancia al hacer scroll. */
const FRAME_STOPS = [8, 24, 42, 64];
const HOLD_IN_SEGMENT = 0.78;

const frameFromProgress = (p: number) => {
  const count = FRAME_STOPS.length;
  const x = Math.min(count - 0.0001, Math.max(0, p) * count);
  const index = Math.floor(x);
  const local = x - index;
  const from = index === 0 ? 0 : FRAME_STOPS[index - 1];
  const to = FRAME_STOPS[index];
  const travel = 1 - HOLD_IN_SEGMENT;
  if (local < travel) {
    const t = travel <= 0 ? 1 : local / travel;
    return Math.round(from + (to - from) * t);
  }
  return to;
};

const AppleScrollHero = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const imagesRef = useRef<(HTMLImageElement | undefined)[]>([]);
  const frameRef = useRef(0);
  const drawRafRef = useRef(0);
  const userPausedRef = useRef(false);
  const holdingRef = useRef(false);
  const nextStopRef = useRef(0);
  const [ready, setReady] = useState(false);
  const [videoEnded, setVideoEnded] = useState(false);
  const [videoPaused, setVideoPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const reduceMotion = useReducedMotion();

  const nearestLoaded = useCallback((index: number) => {
    if (imagesRef.current[index]?.complete) return index;
    for (let distance = 1; distance < TOTAL_FRAMES; distance += 1) {
      const before = index - distance;
      const after = index + distance;
      if (before >= 0 && imagesRef.current[before]?.complete) return before;
      if (after < TOTAL_FRAMES && imagesRef.current[after]?.complete) return after;
    }
    return 0;
  }, []);

  const drawFrame = useCallback((index: number) => {
    const canvas = canvasRef.current;
    const img = imagesRef.current[nearestLoaded(index)];
    if (!canvas || !img?.complete || !img.naturalWidth) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const parent = canvas.parentElement;
    const w = parent?.clientWidth || window.innerWidth;
    const h = parent?.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const scaleBoost = w < 768 ? 1.08 : 1.02;
    const canvasAspect = w / h;
    const imgAspect = img.naturalWidth / img.naturalHeight;

    let drawWidth: number;
    let drawHeight: number;
    if (imgAspect > canvasAspect) {
      drawHeight = h * scaleBoost;
      drawWidth = drawHeight * imgAspect;
    } else {
      drawWidth = w * scaleBoost;
      drawHeight = drawWidth / imgAspect;
    }

    const offsetX = (w - drawWidth) / 2;
    const offsetY = (h - drawHeight) / 2;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);
    frameRef.current = index;
  }, [nearestLoaded]);

  const scheduleDraw = useCallback((index: number) => {
    cancelAnimationFrame(drawRafRef.current);
    drawRafRef.current = requestAnimationFrame(() => drawFrame(index));
  }, [drawFrame]);

  const finishVideo = useCallback(() => {
    holdingRef.current = false;
    setVideoEnded(true);
  }, []);

  useEffect(() => {
    let cancelled = false;

    FRAME_SEQUENCE.forEach((src, index) => {
      const img = new Image();
      img.src = src;
      img.decoding = 'async';
      img.onload = () => {
        if (cancelled) return;
        imagesRef.current[index] = img;
        if (index === 0) {
          setReady(true);
          drawFrame(0);
        } else if (index === frameRef.current) {
          drawFrame(index);
        }
      };
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(drawRafRef.current);
    };
  }, [drawFrame]);

  useEffect(() => {
    if (videoEnded && ready) {
      drawFrame(0);
    }
  }, [videoEnded, ready, drawFrame]);

  useEffect(() => {
    if (reduceMotion || videoEnded) return;
    videoRef.current?.play().catch(finishVideo);
  }, [reduceMotion, videoEnded, finishVideo]);

  const toggleVideoPlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video || videoEnded) return;
    if (video.paused) {
      userPausedRef.current = false;
      video.play().catch(finishVideo);
      setVideoPaused(false);
    } else {
      userPausedRef.current = true;
      video.pause();
      setVideoPaused(true);
    }
  }, [videoEnded, finishVideo]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || reduceMotion || videoEnded) return;

    type Phase = 'play' | 'slow' | 'hold' | 'recover';
    let phase: Phase = 'play';
    let holdUntil = 0;
    let recoverStart = 0;
    let raf = 0;

    const windowsFor = (index: number) => {
      const stop = VIDEO_STOPS[index];
      const prev = index === 0 ? 0 : VIDEO_STOPS[index - 1].at;
      const next = VIDEO_STOPS[index + 1]?.at ?? (video.duration || stop.at + 4);
      const gapBefore = Math.max(0.35, stop.at - prev);
      const gapAfter = Math.max(0.35, next - stop.at);
      return {
        slowIn: Math.min(0.7, gapBefore * 0.42),
        rampOut: Math.min(0.85, gapAfter * 0.4),
      };
    };

    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (userPausedRef.current || video.paused) return;

      const index = nextStopRef.current;
      const stop = VIDEO_STOPS[index];
      if (!stop) {
        video.playbackRate = 1;
        holdingRef.current = false;
        return;
      }
      if (video.duration && stop.at >= video.duration - 0.3) {
        nextStopRef.current += 1;
        phase = 'play';
        return;
      }

      const { slowIn, rampOut } = windowsFor(index);
      const t = video.currentTime;
      const slowStart = stop.at - slowIn;

      if (phase === 'play' && t >= slowStart) {
        phase = 'slow';
        holdingRef.current = true;
      }

      if (phase === 'slow') {
        const p = Math.min(1, Math.max(0, (t - slowStart) / slowIn));
        video.playbackRate = 1 - easeInOut(p) * (1 - STOP_MIN_RATE);
        if (t >= stop.at || p >= 1) {
          phase = 'hold';
          holdUntil = performance.now() + stop.hold * 1000;
          video.playbackRate = STOP_MIN_RATE;
        }
      } else if (phase === 'hold') {
        video.playbackRate = STOP_MIN_RATE;
        if (performance.now() >= holdUntil) {
          phase = 'recover';
          recoverStart = performance.now();
        }
      } else if (phase === 'recover') {
        const p = Math.min(1, (performance.now() - recoverStart) / (rampOut * 1000));
        video.playbackRate = STOP_MIN_RATE + easeInOut(p) * (1 - STOP_MIN_RATE);
        if (p >= 1) {
          video.playbackRate = 1;
          holdingRef.current = false;
          nextStopRef.current += 1;
          phase = 'play';
        }
      }
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      video.playbackRate = 1;
      holdingRef.current = false;
    };
  }, [reduceMotion, videoEnded]);

  useEffect(() => {
    const section = sectionRef.current;
    const video = videoRef.current;
    if (!section || !video || reduceMotion || videoEnded) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) {
          video.pause();
          return;
        }
        if (!userPausedRef.current && !holdingRef.current) {
          video.play().catch(finishVideo);
        }
      },
      { threshold: 0.35 }
    );

    observer.observe(section);
    return () => observer.disconnect();
  }, [reduceMotion, videoEnded, finishVideo]);

  useEffect(() => {
    if (!ready || !videoEnded) return;

    if (reduceMotion) {
      drawFrame(0);
      setProgress(0);
      return;
    }

    const onScroll = () => {
      const section = sectionRef.current;
      if (!section) return;

      const rect = section.getBoundingClientRect();
      const total = section.offsetHeight - window.innerHeight;
      const scrolled = Math.min(Math.max(-rect.top, 0), total);
      const p = total > 0 ? scrolled / total : 0;
      const frameIndex = Math.min(
        TOTAL_FRAMES - 1,
        Math.max(0, frameFromProgress(p))
      );

      setProgress(p);
      if (frameIndex !== frameRef.current) {
        scheduleDraw(frameIndex);
      }
    };

    const onResize = () => scheduleDraw(frameRef.current);

    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const section = sectionRef.current;
      if (!section) return;

      const rect = section.getBoundingClientRect();
      const inView = rect.top <= 80 && rect.bottom >= window.innerHeight * 0.4;
      if (!inView) return;

      const dir =
        event.key === 'ArrowDown' || event.key === 'ArrowRight' || event.key === ' '
          ? 1
          : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
            ? -1
            : 0;
      if (!dir) return;

      event.preventDefault();
      const current = FRAME_STOPS.findIndex((stop) => frameRef.current <= stop);
      const index = current < 0 ? FRAME_STOPS.length - 1 : current;
      const next = Math.min(FRAME_STOPS.length - 1, Math.max(0, index + dir));
      const total = section.offsetHeight - window.innerHeight;
      const targetP = (next + 0.55) / FRAME_STOPS.length;
      window.scrollTo({
        top: section.offsetTop + targetP * total,
        behavior: 'smooth',
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('keydown', onKey);
    onScroll();

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
    };
  }, [ready, videoEnded, reduceMotion, drawFrame, scheduleDraw]);

  const introVisible = !videoEnded || reduceMotion || progress < 0.08;
  const introOpacity =
    !videoEnded || reduceMotion ? 1 : Math.max(0, 1 - progress / 0.08);
  const sectionHeight =
    reduceMotion || !videoEnded ? '100svh' : `${SCROLL_HEIGHT_VH}vh`;

  return (
    <section
      ref={sectionRef}
      className="relative z-30"
      style={{ height: sectionHeight }}
      aria-label="Recorrido visual de la casa"
    >
      <div className="sticky top-0 h-[100svh] w-full overflow-hidden bg-[#1a1612]">
        {!ready && videoEnded && (
          <img
            src={FRAME_SEQUENCE[0]}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        <canvas
          ref={canvasRef}
          className="absolute inset-0 z-[1] block h-full w-full"
          style={{
            opacity: videoEnded && ready ? 1 : 0,
            transition: 'opacity 0.5s ease-out',
          }}
        />

        {!reduceMotion && (
          <video
            ref={videoRef}
            className="absolute inset-0 z-[2] h-full w-full object-cover"
            style={{
              opacity: videoEnded ? 0 : 1,
              transition: 'opacity 0.5s ease-out',
              pointerEvents: videoEnded ? 'none' : 'auto',
            }}
            muted
            playsInline
            preload="auto"
            poster={FRAME_SEQUENCE[0]}
            onLoadedData={() => {
              videoRef.current?.play().catch(finishVideo);
            }}
            onEnded={finishVideo}
            onError={finishVideo}
          >
            <source src={VIDEO_SRC} type="video/mp4" />
          </video>
        )}

        {reduceMotion && (
          <img
            src={FRAME_SEQUENCE[0]}
            alt=""
            className="absolute inset-0 z-[2] h-full w-full object-cover"
            onLoad={() => setVideoEnded(true)}
          />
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
                  className="text-[0.95rem] sm:text-xl md:text-2xl mb-6 sm:mb-10 font-light max-w-2xl mx-auto leading-relaxed"
                  style={{ textShadow: '0 1px 5px rgba(0,0,0,0.4)' }}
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

        {!reduceMotion && !videoEnded && (
          <button
            type="button"
            onClick={toggleVideoPlayback}
            aria-label={videoPaused ? 'Reproducir vídeo' : 'Pausar vídeo'}
            className="absolute bottom-6 right-5 z-30 flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-white/15 text-white backdrop-blur-md cursor-pointer transition-colors duration-200 hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            {videoPaused ? <Play className="h-5 w-5" aria-hidden="true" /> : <Pause className="h-5 w-5" aria-hidden="true" />}
          </button>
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
