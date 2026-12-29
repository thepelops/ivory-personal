import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { PAGE_HEIGHT } from './notebookModel';
import { BINDING_Y } from './spiralGeometry';
import { PAGE_TURN_DURATION, VERTICAL_PAGE_TURN_DURATION, type PageTurnTexture } from './pageTurnTexture';
import { WebGLPaperTurnRenderer, readWirePalette, sceneBounds } from './pageTurnRenderer';
import { turnPose } from './pageTurnGeometry';
import './page-turn.css';

export interface PageTurnState {
  direction: 'next' | 'previous';
  axis: 'horizontal' | 'vertical';
  front: PageTurnTexture;
  back: PageTurnTexture;
  stationary?: PageTurnTexture;
  x: number;
  stationaryX: number;
  y: number;
  width: number;
  height: number;
  gutter: number;
  paperColor: string;
}

const FRAME = 1000 / 60;

type TurnEngine = 'webgl2-paper-mesh' | 'css3d-fallback';

function blitCanvas(target: HTMLCanvasElement | null, source: HTMLCanvasElement | undefined) {
  if (!target || !source || source.width === 0 || source.height === 0) return;
  if (target.width !== source.width || target.height !== source.height) {
    target.width = source.width;
    target.height = source.height;
  }
  const ctx = target.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.drawImage(source, 0, 0);
}

/**
 * A single animation clock drives either the WebGL2 3D curved paper mesh (+ real Z-buffer
 * Wire-O spiral rings in vertical mode) or a silent GPU CSS 3D fallback when WebGL2 is
 * unavailable or loses context.
 */
export function PageTurn({ turn, onFinish, onWebGLSpiralChange, debug = false }: {
  turn: PageTurnState;
  onFinish: () => void;
  onWebGLSpiralChange?: (active: boolean) => void;
  debug?: boolean;
}) {
  const sceneRef = useRef<HTMLDivElement>(null);
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const cssLeafRef = useRef<HTMLDivElement>(null);
  const cssShadowRef = useRef<HTMLDivElement>(null);
  const cssFrontShadeRef = useRef<HTMLDivElement>(null);
  const cssBackShadeRef = useRef<HTMLDivElement>(null);
  const cssFrontCanvasRef = useRef<HTMLCanvasElement>(null);
  const cssBackCanvasRef = useRef<HTMLCanvasElement>(null);
  const cssStationaryCanvasRef = useRef<HTMLCanvasElement>(null);
  const onFinishRef = useRef(onFinish);
  const onWebGLSpiralChangeRef = useRef(onWebGLSpiralChange);
  useLayoutEffect(() => {
    onFinishRef.current = onFinish;
    onWebGLSpiralChangeRef.current = onWebGLSpiralChange;
  }, [onFinish, onWebGLSpiralChange]);

  const [engine, setEngine] = useState<TurnEngine>('webgl2-paper-mesh');
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);

  const duration = turn.axis === 'vertical' ? VERTICAL_PAGE_TURN_DURATION : PAGE_TURN_DURATION;
  const bounds = sceneBounds(turn);
  const pose = turnPose(turn, time / duration);
  const angle = (pose.angle * 180) / Math.PI;
  const travelAngle = turn.axis === 'vertical' && turn.direction === 'previous' ? 180 - angle : angle;

  useLayoutEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const bookHost = scene.closest<HTMLElement>('.notebook-open-book');
    let spiralHidden = false;
    const syncSpiralDomVisibility = (active: boolean) => {
      if (spiralHidden === active) return;
      spiralHidden = active;
      if (bookHost) {
        if (active) bookHost.dataset.webglSpiralActive = 'true';
        else delete bookHost.dataset.webglSpiralActive;
      }
      onWebGLSpiralChangeRef.current?.(active);
    };

    // Respect prefers-reduced-motion cleanly during normal playback (debug still scrubs).
    const reducedMotion =
      !debug &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      syncSpiralDomVisibility(false);
      scene.dataset.turnReady = 'true';
      const raf = requestAnimationFrame(() => onFinishRef.current());
      return () => cancelAnimationFrame(raf);
    }

    let renderer: WebGLPaperTurnRenderer | null = null;
    let activeEngine: TurnEngine = 'css3d-fallback';
    const glCanvas = glCanvasRef.current;

    if (glCanvas) {
      const density = Math.min(
        window.devicePixelRatio || 1,
        2,
        Math.sqrt(4000000 / Math.max(1, bounds.width * bounds.height)),
      );
      glCanvas.width = Math.max(1, Math.ceil(bounds.width * density));
      glCanvas.height = Math.max(1, Math.ceil(bounds.height * density));

      let gl: WebGL2RenderingContext | null = null;
      try {
        gl = glCanvas.getContext('webgl2', {
          antialias: true,
          alpha: true,
          premultipliedAlpha: false,
          depth: true,
          stencil: false,
          powerPreference: 'high-performance',
        });
      } catch {
        gl = null;
      }

      if (gl) {
        try {
          const wirePalette = readWirePalette(scene);
          renderer = new WebGLPaperTurnRenderer(gl, turn, bounds, wirePalette);
          activeEngine = 'webgl2-paper-mesh';
        } catch {
          renderer = null;
          activeEngine = 'css3d-fallback';
        }
      }
    }

    setEngine(activeEngine);
    scene.dataset.turnEngine = activeEngine;

    const prepareFallbackCanvases = () => {
      blitCanvas(cssStationaryCanvasRef.current, turn.stationary?.source);
      blitCanvas(cssFrontCanvasRef.current, turn.front.source);
      blitCanvas(cssBackCanvasRef.current, turn.back.source);
    };

    if (activeEngine === 'css3d-fallback') {
      prepareFallbackCanvases();
    }

    const applyCss3D = (currentPose: ReturnType<typeof turnPose>) => {
      const leaf = cssLeafRef.current;
      if (!leaf) return;
      const deg = (currentPose.angle * 180) / Math.PI;
      if (turn.axis === 'vertical') {
        leaf.style.transform = `rotateX(${deg.toFixed(3)}deg)`;
      } else {
        const sign = turn.direction === 'next' ? -1 : 1;
        leaf.style.transform = `rotateY(${(sign * deg).toFixed(3)}deg)`;
      }
      if (cssShadowRef.current) {
        cssShadowRef.current.style.opacity = (currentPose.lift * 0.34).toFixed(4);
      }
      if (cssFrontShadeRef.current) {
        cssFrontShadeRef.current.style.opacity = (currentPose.lift * 0.24).toFixed(4);
      }
      if (cssBackShadeRef.current) {
        cssBackShadeRef.current.style.opacity = (currentPose.lift * 0.24).toFixed(4);
      }
    };

    let frame = 0;
    let current = 0;
    let started = 0;
    let running = !debug;
    let disposed = false;

    const paint = (next: number) => {
      current = Math.max(0, Math.min(duration, next));
      const p = current / duration;
      const before = performance.now();
      const currentPose = turnPose(turn, p);

      if (activeEngine === 'webgl2-paper-mesh' && renderer) {
        renderer.render(p);
        // Hide stationary DOM SVG binding ONLY once WebGL2 has painted a live 3D spiral frame,
        // and restore it cleanly on the final settled frame (p === 1) so zero gap or double-wire occurs.
        syncSpiralDomVisibility(turn.axis === 'vertical' && p < 0.9999);
      } else {
        syncSpiralDomVisibility(false);
        applyCss3D(currentPose);
      }

      scene.dataset.paintMs = (performance.now() - before).toFixed(2);
      scene.dataset.progress = p.toFixed(5);
      const currentAngle = (currentPose.angle * 180) / Math.PI;
      const currentTravel = turn.axis === 'vertical' && turn.direction === 'previous' ? 180 - currentAngle : currentAngle;
      scene.dataset.turnPhase = currentTravel < 60 ? 'lift' : currentTravel > 120 ? 'settle' : 'pass';
      scene.dataset.debugFrame = String(Math.round(current / FRAME));
      scene.dataset.debugTime = current.toFixed(2);
      scene.dataset.debugFace = currentPose.angle < Math.PI / 2 ? 'Ön yüz' : 'Arka yüz';
      if (debug) setTime(current);
    };

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      if (disposed || activeEngine === 'css3d-fallback') return;
      renderer?.dispose();
      renderer = null;
      activeEngine = 'css3d-fallback';
      syncSpiralDomVisibility(false);
      scene.dataset.turnEngine = activeEngine;
      setEngine(activeEngine);
      // Wait for React to commit fallback canvas refs, then blit & repaint.
      requestAnimationFrame(() => {
        if (disposed) return;
        prepareFallbackCanvases();
        paint(current);
      });
    };

    glCanvas?.addEventListener('webglcontextlost', handleContextLost);

    const tick = (now: number) => {
      if (disposed || !running) return;
      if (!started) started = now - current;
      paint(now - started);
      if (current < duration) {
        frame = requestAnimationFrame(tick);
      } else {
        running = false;
        if (debug) setPlaying(false);
        else frame = requestAnimationFrame(() => onFinishRef.current());
      }
    };

    const seek = (next: number) => {
      cancelAnimationFrame(frame);
      running = false;
      started = 0;
      paint(next);
      setPlaying(false);
    };

    const key = (event: KeyboardEvent) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', ' ', 'Enter'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'Enter') {
        onFinishRef.current();
        return;
      }
      if (event.key === 'Home') seek(0);
      else if (event.key === 'End') seek(duration);
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        seek(current + (event.key === 'ArrowLeft' ? -1 : 1) * FRAME * (event.shiftKey ? 10 : 1));
      } else if (running) {
        seek(current);
      } else {
        if (current === duration) paint(0);
        started = 0;
        running = true;
        setPlaying(true);
        frame = requestAnimationFrame(tick);
      }
    };

    const cancel = () => onFinishRef.current();

    paint(0);
    scene.dataset.turnReady = 'true';
    if (debug) {
      window.addEventListener('keydown', key);
    } else {
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(tick);
      });
    }
    scene.addEventListener('animationcancel', cancel);

    return () => {
      disposed = true;
      syncSpiralDomVisibility(false);
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', key);
      scene.removeEventListener('animationcancel', cancel);
      glCanvas?.removeEventListener('webglcontextlost', handleContextLost);
      renderer?.dispose();
      renderer = null;
      if (glCanvas) {
        glCanvas.width = 0;
        glCanvas.height = 0;
      }
    };
  }, [turn, debug, duration, bounds.x, bounds.y, bounds.width, bounds.height]);

  const vertical = turn.axis === 'vertical';
  const isWebGL = engine === 'webgl2-paper-mesh';
  const hingeY = (BINDING_Y / PAGE_HEIGHT) * turn.height;
  const originCss = vertical
    ? `50% ${hingeY}px`
    : turn.direction === 'next'
      ? `${-turn.gutter / 2}px 50%`
      : `${turn.width + turn.gutter / 2}px 50%`;
  const perspectivePx = Math.round(Math.max(turn.width, turn.height) * 4.2);

  return (
    <div
      ref={sceneRef}
      className={`notebook-turn-scene turn-${turn.axis} turn-${turn.direction}`}
      aria-hidden="true"
      data-turn-axis={turn.axis}
      data-turn-engine={engine}
      data-turn-ready="false"
      data-texture-count={turn.stationary ? 3 : 2}
      data-texture-width={turn.front.width}
      data-texture-height={turn.front.height}
      data-duration={duration}
      style={{
        left: turn.x,
        top: turn.y,
        width: turn.width,
        height: turn.height,
        // Override old 2D vertical clip-path so perspective-lifted corners & 3D Wire-O loops never clip.
        clipPath: 'none',
        // In WebGL2 vertical mode, render right above the static SVG front wire (35) and below controls (40)
        // so the real Z-buffer wire rings govern depth ordering cleanly.
        ...(isWebGL && vertical ? { zIndex: 36 } : {}),
        '--front-image': turn.front.url ? `url("${turn.front.url}")` : 'none',
        '--back-image': turn.back.url ? `url("${turn.back.url}")` : 'none',
        '--rear-image': turn.back.url ? `url("${turn.back.url}")` : 'none',
      } as CSSProperties}
    >
      <canvas
        ref={glCanvasRef}
        className="notebook-turn-paper"
        style={{
          left: bounds.x,
          top: bounds.y,
          width: bounds.width,
          height: bounds.height,
          display: isWebGL ? 'block' : 'none',
        }}
      />

      {!isWebGL && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            perspective: `${perspectivePx}px`,
            perspectiveOrigin: originCss,
            transformStyle: 'preserve-3d',
            pointerEvents: 'none',
          }}
        >
          {turn.stationary && (
            <canvas
              ref={cssStationaryCanvasRef}
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                display: 'block',
              }}
            />
          )}
          <div
            ref={cssShadowRef}
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              opacity: 0,
              background: vertical
                ? 'linear-gradient(180deg, rgba(20,14,10,0.65), rgba(20,14,10,0) 62%)'
                : turn.direction === 'next'
                  ? 'linear-gradient(90deg, rgba(20,14,10,0.62), rgba(20,14,10,0) 58%)'
                  : 'linear-gradient(270deg, rgba(20,14,10,0.62), rgba(20,14,10,0) 58%)',
            }}
          />
          <div
            ref={cssLeafRef}
            style={{
              position: 'absolute',
              inset: 0,
              transformOrigin: originCss,
              transformStyle: 'preserve-3d',
              willChange: 'transform',
            }}
          >
            <div
              style={{
                position: 'absolute',
                inset: 0,
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
              }}
            >
              <canvas
                ref={cssFrontCanvasRef}
                style={{ width: '100%', height: '100%', display: 'block' }}
              />
              <div
                ref={cssFrontShadeRef}
                style={{
                  position: 'absolute',
                  inset: 0,
                  opacity: 0,
                  background: vertical
                    ? 'linear-gradient(180deg, rgba(0,0,0,0.28), rgba(255,252,244,0.12) 48%, rgba(0,0,0,0.22))'
                    : 'linear-gradient(90deg, rgba(0,0,0,0.28), rgba(255,252,244,0.14) 50%, rgba(0,0,0,0.22))',
                }}
              />
            </div>
            <div
              style={{
                position: 'absolute',
                inset: 0,
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
                transform: vertical ? 'rotateX(180deg)' : 'rotateY(180deg)',
              }}
            >
              <canvas
                ref={cssBackCanvasRef}
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'block',
                }}
              />
              <div
                ref={cssBackShadeRef}
                style={{
                  position: 'absolute',
                  inset: 0,
                  opacity: 0,
                  background: vertical
                    ? 'linear-gradient(0deg, rgba(0,0,0,0.24), rgba(255,252,244,0.12) 50%, rgba(0,0,0,0.22))'
                    : 'linear-gradient(270deg, rgba(0,0,0,0.28), rgba(255,252,244,0.14) 50%, rgba(0,0,0,0.22))',
                }}
              />
            </div>
          </div>
        </div>
      )}

      {debug &&
        createPortal(
          <div className="notebook-turn-debug-panel">
            <strong>Sayfa Animasyonu İnceleyici</strong>
            <div>
              <span>Motor</span>
              <b>{isWebGL ? 'WebGL2 3D' : 'CSS 3D (yedek)'} · {vertical ? 'dikey' : 'yatay'}</b>
            </div>
            <div>
              <span>Aşama</span>
              <b>
                {travelAngle < 1
                  ? '0 · Başlangıç'
                  : travelAngle > 179
                    ? '6 · Bitiş'
                    : travelAngle < 60
                      ? 'Kalkış'
                      : travelAngle > 120
                        ? 'Yerleşme'
                        : vertical
                          ? 'Tel geçişi'
                          : 'Geçiş'}
              </b>
            </div>
            <div>
              <span>Kare</span>
              <b>{Math.round(time / FRAME)} / {Math.ceil(duration / FRAME)}</b>
            </div>
            <div>
              <span>Zaman</span>
              <b>{time.toFixed(1)} / {duration} ms</b>
            </div>
            <div>
              <span>Dönüş açısı</span>
              <b>{travelAngle.toFixed(1)}°</b>
            </div>
            <div>
              <span>Oynatma</span>
              <b>{playing ? 'Oynuyor' : 'Duraklatıldı'}</b>
            </div>
            <p>
              <kbd>←</kbd>/<kbd>→</kbd> 1 kare · <kbd>Shift</kbd>+ok 10 kare · <kbd>Space</kbd> oynat/durdur ·{' '}
              <kbd>Home</kbd>/<kbd>End</kbd> baş/son · <kbd>Enter</kbd> dönüşü bitir
            </p>
          </div>,
          document.body,
        )}
    </div>
  );
}
