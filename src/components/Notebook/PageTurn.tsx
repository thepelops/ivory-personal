import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { PAGE_TURN_DURATION, VERTICAL_PAGE_TURN_DURATION, type PageTurnTexture } from './pageTurnTexture';
import { paintPaper, sceneBounds } from './pageTurnRenderer';
import { turnPose } from './pageTurnGeometry';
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
/** A single clock paints geometry, ink and lighting; the reader owns the transaction. */
export function PageTurn({ turn, onFinish, debug = false }: {
    turn: PageTurnState;
    onFinish: () => void;
    debug?: boolean;
}) {
    const sceneRef = useRef<HTMLDivElement>(null), canvasRef = useRef<HTMLCanvasElement>(null);
    const onFinishRef = useRef(onFinish);
    useLayoutEffect(() => {
        onFinishRef.current = onFinish;
    }, [onFinish]);
    const [time, setTime] = useState(0), [playing, setPlaying] = useState(false);
    const duration = turn.axis === 'vertical' ? VERTICAL_PAGE_TURN_DURATION : PAGE_TURN_DURATION;
    const bounds = sceneBounds(turn), pose = turnPose(turn, time / duration);
    const angle = pose.angle * 180 / Math.PI, travelAngle = turn.axis === 'vertical' && turn.direction === 'previous' ? 180 - angle : angle;
    useLayoutEffect(() => {
        const scene = sceneRef.current!, canvas = canvasRef.current!, ctx = canvas.getContext('2d');
        if (!ctx) {
            onFinishRef.current();
            return;
        }
        // Cap both density and pixel count at extreme zoom; document resolution is unrelated.
        const density = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(4000000 / (bounds.width * bounds.height)));
        canvas.width = Math.ceil(bounds.width * density);
        canvas.height = Math.ceil(bounds.height * density);
        let frame = 0, current = 0, started = 0, running = !debug, disposed = false;
        const paint = (next: number) => {
            current = Math.max(0, Math.min(duration, next));
            const before = performance.now();
            paintPaper(ctx, turn, current / duration, density);
            scene.dataset.paintMs = (performance.now() - before).toFixed(2);
            scene.dataset.progress = (current / duration).toFixed(5);
            const currentPose = turnPose(turn, current / duration);
            const currentAngle = currentPose.angle * 180 / Math.PI;
            const currentTravel = turn.axis === 'vertical' && turn.direction === 'previous' ? 180 - currentAngle : currentAngle;
            scene.dataset.turnPhase = currentTravel < 60 ? 'lift' : currentTravel > 120 ? 'settle' : 'pass';
            scene.dataset.debugFrame = String(Math.round(current / FRAME));
            scene.dataset.debugTime = current.toFixed(2);
            scene.dataset.debugFace = currentPose.angle < Math.PI / 2 ? 'Ön yüz' : 'Arka yüz';
            if (debug)
                setTime(current);
        };
        const tick = (now: number) => {
            if (disposed || !running)
                return;
            if (!started)
                started = now - current;
            paint(now - started);
            if (current < duration)
                frame = requestAnimationFrame(tick);
            else {
                running = false;
                if (debug)
                    setPlaying(false);
                else
                    frame = requestAnimationFrame(() => onFinishRef.current());
            }
        };
        const seek = (next: number) => { cancelAnimationFrame(frame); running = false; started = 0; paint(next); setPlaying(false); };
        const key = (event: KeyboardEvent) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', ' ', 'Enter'].includes(event.key))
                return;
            event.preventDefault();
            if (event.key === 'Enter') {
                onFinishRef.current();
                return;
            }
            if (event.key === 'Home')
                seek(0);
            else if (event.key === 'End')
                seek(duration);
            else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
                seek(current + (event.key === 'ArrowLeft' ? -1 : 1) * FRAME * (event.shiftKey ? 10 : 1));
            else if (running)
                seek(current);
            else {
                if (current === duration)
                    paint(0);
                started = 0;
                running = true;
                setPlaying(true);
                frame = requestAnimationFrame(tick);
            }
        };
        const cancel = () => onFinishRef.current();
        paint(0);
        scene.dataset.turnReady = 'true';
        if (debug)
            window.addEventListener('keydown', key);
        else
            frame = requestAnimationFrame(() => { frame = requestAnimationFrame(tick); });
        scene.addEventListener('animationcancel', cancel);
        return () => { disposed = true; cancelAnimationFrame(frame); window.removeEventListener('keydown', key); scene.removeEventListener('animationcancel', cancel); canvas.width = canvas.height = 0; };
        // Bounds and duration are derived solely from the immutable turn.
    }, [turn, debug, duration, bounds.width, bounds.height]);
    return <div ref={sceneRef} className={`notebook-turn-scene turn-${turn.axis} turn-${turn.direction}`} aria-hidden="true" data-turn-axis={turn.axis} data-turn-engine="paper-mesh" data-turn-ready="false" data-texture-count={turn.stationary ? 3 : 2} data-texture-width={turn.front.width} data-texture-height={turn.front.height} data-duration={duration} style={{ left: turn.x, top: turn.y, width: turn.width, height: turn.height, '--front-image': `url("${turn.front.url}")`, '--back-image': `url("${turn.back.url}")`, '--rear-image': `url("${turn.back.url}")` } as CSSProperties}>
    <canvas ref={canvasRef} className="notebook-turn-paper" style={{ left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height }}/>
    {debug && createPortal(<div className="notebook-turn-debug-panel">
      <strong>Sayfa Animasyonu İnceleyici</strong>
      <div><span>Motor</span><b>Kâğıt yüzeyi · {turn.axis === 'vertical' ? 'dikey' : 'yatay'}</b></div>
      <div><span>Aşama</span><b>{travelAngle < 1 ? '0 · Başlangıç' : travelAngle > 179 ? '6 · Bitiş' : travelAngle < 60 ? 'Kalkış' : travelAngle > 120 ? 'Yerleşme' : turn.axis === 'vertical' ? 'Tel geçişi' : 'Geçiş'}</b></div>
      <div><span>Kare</span><b>{Math.round(time / FRAME)} / {Math.ceil(duration / FRAME)}</b></div>
      <div><span>Zaman</span><b>{time.toFixed(1)} / {duration} ms</b></div>
      <div><span>Dönüş açısı</span><b>{travelAngle.toFixed(1)}°</b></div>
      <div><span>Oynatma</span><b>{playing ? 'Oynuyor' : 'Duraklatıldı'}</b></div>
      <p><kbd>←</kbd>/<kbd>→</kbd> 1 kare · <kbd>Shift</kbd>+ok 10 kare · <kbd>Space</kbd> oynat/durdur · <kbd>Home</kbd>/<kbd>End</kbd> baş/son · <kbd>Enter</kbd> dönüşü bitir</p>
    </div>, document.body)}
  </div>;
}
