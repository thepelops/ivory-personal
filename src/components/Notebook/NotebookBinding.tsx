import { memo, useCallback, useId, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { PAGE_WIDTH } from './notebookModel';
import { isDarkPaper } from './notebookTypography';
import { readWirePalette } from './pageTurnRenderer';
import { BINDING_CENTERS, BINDING_HOLE_RX, BINDING_HOLE_RY, BINDING_Y } from './spiralGeometry';
import { isStaticSpiralReady, renderStaticSpiralToCanvas } from './staticSpiralRenderer';

const VIEW_TOP = -27;
const VIEW_HEIGHT = 53;
// CSS origins are relative to the SVG view box, whose top is above the paper.
const wireOrigin = (cx: number) => `${cx}px ${BINDING_Y - VIEW_TOP}px`;

/** Wire-O loops are two parallel strands per slot. */
const WIRE_OFFSETS = [-2.7, 2.7] as const;
const RX = BINDING_HOLE_RX, RY = BINDING_HOLE_RY;

/* Half-ellipse arcs around a slot. In screen space sweep 1 runs over the top, sweep 0 under the bottom. */
const upperArc = (cx: number, cy: number, rx: number, ry: number) => `M ${cx - rx} ${cy} A ${rx} ${ry} 0 0 1 ${cx + rx} ${cy}`;
const lowerArc = (cx: number, cy: number, rx: number, ry: number) => `M ${cx - rx} ${cy} A ${rx} ${ry} 0 0 0 ${cx + rx} ${cy}`;
/** Shadowed upper cut wall: a crescent thickest at the crown, vanishing at the slot ends. */
const upperWall = (cx: number) => `${upperArc(cx, BINDING_Y, RX, RY)} A ${RX} ${RY - 1.6} 0 0 0 ${cx - RX} ${BINDING_Y} Z`;
/** Lit lower cut wall: the paper's thickness seen inside the slot. */
const lowerWall = (cx: number) => `${lowerArc(cx, BINDING_Y, RX, RY)} A ${RX} ${RY - 1.1} 0 0 1 ${cx - RX} ${BINDING_Y} Z`;

/* Fallback SVG strand centre lines (used only when WebGL2 is unavailable). */
const rearWire = (x: number) => `M ${x} 13 C ${x - 6} 5 ${x - 7} -17 ${x} -22 C ${x + 6} -25 ${x + 8} -7 ${x + 5} 2`;
const rearGlint = (x: number) => `M ${x - 3.9} -15.2 C ${x - 3.1} -18.9 ${x - 1.5} -21.5 ${x + 0.7} -22.4`;
const frontWire = (x: number) => `M ${x} -22 C ${x + 7} -20 ${x + 7} -1 ${x + 4} 8 C ${x + 3} 12 ${x + 1} 14 ${x} 14`;
const frontCrownGlint = (x: number) => `M ${x + 0.2} -22.3 C ${x + 2.1} -21.9 ${x + 3.7} -20.3 ${x + 4.55} -17.7`;
const frontBandGlint = (x: number) => `M ${x + 1.4} -19.6 C ${x + 4} -16 ${x + 5} -9 ${x + 4.8} -4`;

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (!ref) return;
  if (typeof ref === 'function') {
    ref(value);
  } else {
    (ref as { current: T | null }).current = value;
  }
}

/**
 * Rear SVG renders the punched-slot recesses/cut walls behind the moving sheet.
 * Front layer renders the single unified WebGL2 3D Wire-O mesh (identical to the
 * live page-turn animation shader & geometry) via on-demand snapshot into a 2D
 * canvas, falling back cleanly to brushed-steel SVG when WebGL2 is unavailable.
 */
export const NotebookBinding = memo(function NotebookBinding({
  color,
  paperColor = 'var(--nb-paper-surface)',
  rearRef,
  frontRef,
}: {
  color: string;
  paperColor?: string;
  rearRef: Ref<SVGSVGElement>;
  frontRef: Ref<HTMLElement | SVGSVGElement>;
}) {
  const id = useId().replace(/:/g, '');
  const dark = isDarkPaper(paperColor);
  const tone = dark ? 'dark' : 'light';
  const round = { fill: 'none', strokeLinecap: 'round' } as const;

  const [webglReady, setWebglReady] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastSizeRef = useRef<{ width: number; dpr: number }>({ width: 0, dpr: 0 });

  const setFrontCanvas = useCallback(
    (node: HTMLCanvasElement | null) => {
      canvasRef.current = node;
      assignRef(frontRef, node);
    },
    [frontRef],
  );

  const setFrontSvg = useCallback(
    (node: SVGSVGElement | null) => {
      assignRef(frontRef, node);
    },
    [frontRef],
  );

  useLayoutEffect(() => {
    if (!webglReady) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let rafId = 0;

    const draw = (force: boolean) => {
      const target = canvasRef.current;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      const cssWidth = rect.width > 0 ? rect.width : target.clientWidth || PAGE_WIDTH;
      const cssHeight = rect.height > 0 ? rect.height : target.clientHeight || VIEW_HEIGHT;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (
        !force &&
        lastSizeRef.current.width > 0 &&
        Math.abs(cssWidth - lastSizeRef.current.width) <= 16 &&
        dpr === lastSizeRef.current.dpr
      ) {
        return;
      }

      const palette = readWirePalette(target);
      const ok = renderStaticSpiralToCanvas(target, {
        cssWidth,
        cssHeight,
        dpr,
        palette,
        darkPaper: dark,
      });
      if (!ok) {
        setWebglReady(false);
        return;
      }
      lastSizeRef.current = { width: cssWidth, dpr };
    };

    const scheduleDraw = (force: boolean) => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        draw(force);
      });
    };

    // Paint synchronously when the shared WebGL2 pipeline is already warm;
    // on cold open, yield to the browser first frame so the notebook stage appears immediately.
    if (isStaticSpiralReady()) {
      draw(true);
    } else {
      scheduleDraw(true);
    }

    const mutationObserver = new MutationObserver(() => scheduleDraw(true));
    mutationObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-mode', 'data-theme', 'class', 'style'],
    });

    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => scheduleDraw(false))
      : null;
    resizeObserver?.observe(canvas);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
    };
  }, [webglReady, dark, paperColor]);

  return <>
    <svg ref={rearRef} className="notebook-binding notebook-binding-rear" data-paper-tone={tone} viewBox={`0 ${VIEW_TOP} ${PAGE_WIDTH} ${VIEW_HEIGHT}`} aria-hidden="true" data-binding-layer="rear">
      <defs>
        {/* Soft ambient contact shadow cast onto the paper around each punched slot. */}
        <radialGradient id={`${id}-slot-halo`}>
          <stop offset=".45" style={{ stopColor: 'var(--nb-hole-deep)', stopOpacity: dark ? 0.56 : 0.24 }} />
          <stop offset=".78" style={{ stopColor: 'var(--nb-hole-deep)', stopOpacity: dark ? 0.22 : 0.08 }} />
          <stop offset="1" style={{ stopColor: 'var(--nb-hole-deep)', stopOpacity: 0 }} />
        </radialGradient>
        {/* Darkens the cover colour seen through the slot: shadowed under the top wall, deepest where the wire dives in. */}
        <linearGradient id={`${id}-recess`} x1="0" y1="0" x2="0" y2="1">
          <stop style={{ stopColor: 'var(--nb-hole-deep)', stopOpacity: dark ? 0.88 : 0.72 }} />
          <stop offset=".5" style={{ stopColor: 'var(--nb-hole-deep)', stopOpacity: dark ? 0.58 : 0.36 }} />
          <stop offset="1" style={{ stopColor: 'var(--nb-hole-deep)', stopOpacity: dark ? 0.78 : 0.58 }} />
        </linearGradient>
        {!webglReady && <>
          <radialGradient id={`${id}-rear-occlusion`}>
            <stop style={{ stopColor: 'var(--nb-wire-shadow)', stopOpacity: 0.82 }} />
            <stop offset=".58" style={{ stopColor: 'var(--nb-wire-shadow)', stopOpacity: 0.38 }} />
            <stop offset="1" style={{ stopColor: 'var(--nb-wire-shadow)', stopOpacity: 0 }} />
          </radialGradient>
          <linearGradient id={`${id}-rear-steel`} x1="0" y1="0" x2="1" y2="0">
            <stop style={{ stopColor: 'var(--nb-wire-outline)' }} />
            <stop offset=".3" style={{ stopColor: 'var(--nb-wire-lo)' }} />
            <stop offset=".54" style={{ stopColor: 'var(--nb-wire-mid)' }} />
            <stop offset=".78" style={{ stopColor: 'var(--nb-wire-lo)' }} />
            <stop offset="1" style={{ stopColor: 'var(--nb-wire-outline)' }} />
          </linearGradient>
          <linearGradient id={`${id}-rear-arch`} gradientUnits="userSpaceOnUse" x1="0" y1="-24" x2="0" y2="15">
            <stop style={{ stopColor: 'var(--nb-wire-glint)', stopOpacity: 0.32 }} />
            <stop offset=".3" style={{ stopColor: 'var(--nb-wire-glint)', stopOpacity: 0 }} />
            <stop offset=".6" style={{ stopColor: 'var(--nb-wire-shadow)', stopOpacity: 0 }} />
            <stop offset="1" style={{ stopColor: 'var(--nb-wire-shadow)', stopOpacity: 0.56 }} />
          </linearGradient>
          <clipPath id={`${id}-rear-visible`} clipPathUnits="userSpaceOnUse">
            <rect x="0" y={VIEW_TOP} width={PAGE_WIDTH} height={-VIEW_TOP} />
            {BINDING_CENTERS.map(cx => <ellipse key={cx} cx={cx} cy={BINDING_Y} rx={RX} ry={RY} />)}
          </clipPath>
        </>}
      </defs>
      {BINDING_CENTERS.map((cx, index) => <g key={index} data-binding-slot={index}>
        {/* Soft inner/outer contact shadow anchoring each punched slot into the paper surface. */}
        <ellipse cx={cx} cy={BINDING_Y + 0.9} rx={RX + 4.2} ry={RY + 3.4} fill={`url(#${id}-slot-halo)`} />
        <path d={lowerArc(cx, BINDING_Y + 0.75, RX + 0.95, RY + 0.85)} {...round} style={{ stroke: 'var(--nb-hole-lip)', strokeOpacity: dark ? 0.24 : 0.76 }} strokeWidth="1.15" />
        <ellipse cx={cx} cy={BINDING_Y} rx={RX} ry={RY} fill={color} />
        <ellipse cx={cx} cy={BINDING_Y} rx={RX} ry={RY} fill={`url(#${id}-recess)`} />
        {!webglReady && <>
          {WIRE_OFFSETS.map(offset => <ellipse key={offset} cx={cx + offset} cy={BINDING_Y + 0.5} rx="2.6" ry="1.55" fill={`url(#${id}-rear-occlusion)`} />)}
          <g clipPath={`url(#${id}-rear-visible)`}>
            <g data-binding-wire="rear" style={{ transformOrigin: wireOrigin(cx) }}>
              {WIRE_OFFSETS.map(offset => {
                const x = cx + offset, d = rearWire(x);
                return <g key={offset}>
                  <path d={d} {...round} style={{ stroke: 'var(--nb-wire-outline)' }} strokeWidth="3.6" />
                  <path d={d} {...round} stroke={`url(#${id}-rear-steel)`} strokeWidth="2.6" />
                  <path d={d} {...round} stroke={`url(#${id}-rear-arch)`} strokeWidth="2.6" />
                  <path d={rearGlint(x)} {...round} style={{ stroke: 'var(--nb-wire-glint)', strokeOpacity: 0.26 }} strokeWidth=".5" />
                </g>;
              })}
            </g>
          </g>
        </>}
        {/* The cut walls overlap the recess/rear strand, so the paper reads as punched cleanly. */}
        <path d={upperWall(cx)} style={{ fill: 'var(--nb-hole-deep)', fillOpacity: dark ? 0.82 : 0.44 }} />
        <path d={lowerWall(cx)} fill={paperColor} fillOpacity={dark ? 0.16 : 0.56} />
        <ellipse cx={cx} cy={BINDING_Y} rx={RX} ry={RY} fill="none" style={{ stroke: 'var(--nb-hole-rim)', strokeOpacity: dark ? 0.64 : 0.42 }} strokeWidth=".75" />
      </g>)}
    </svg>
    {webglReady ? (
      <canvas
        ref={setFrontCanvas}
        className="notebook-binding notebook-binding-front"
        data-paper-tone={tone}
        data-binding-layer="front"
        data-wire-engine="webgl2"
        aria-hidden="true"
      />
    ) : (
      <svg ref={setFrontSvg} className="notebook-binding notebook-binding-front" data-paper-tone={tone} viewBox={`0 ${VIEW_TOP} ${PAGE_WIDTH} ${VIEW_HEIGHT}`} aria-hidden="true" data-binding-layer="front" data-wire-engine="svg-fallback">
        <defs>
          {/* Cross-section sheen of brushed satin steel bound to theme tokens. */}
          <linearGradient id={`${id}-wire`} x1="0" y1="0" x2="1" y2="0">
            <stop style={{ stopColor: 'var(--nb-wire-outline)' }} />
            <stop offset=".17" style={{ stopColor: 'var(--nb-wire-lo)' }} />
            <stop offset=".38" style={{ stopColor: 'var(--nb-wire-hi)' }} />
            <stop offset=".52" style={{ stopColor: 'var(--nb-wire-glint)' }} />
            <stop offset=".69" style={{ stopColor: 'var(--nb-wire-mid)' }} />
            <stop offset=".86" style={{ stopColor: 'var(--nb-wire-lo)' }} />
            <stop offset="1" style={{ stopColor: 'var(--nb-wire-outline)' }} />
          </linearGradient>
          {/* Arch shading in page space: brushed crown, ambient occlusion at slot entry. */}
          <linearGradient id={`${id}-wire-arch`} gradientUnits="userSpaceOnUse" x1="0" y1="-24" x2="0" y2="15">
            <stop style={{ stopColor: 'var(--nb-wire-glint)', stopOpacity: 0.52 }} />
            <stop offset=".22" style={{ stopColor: 'var(--nb-wire-hi)', stopOpacity: 0.2 }} />
            <stop offset=".48" style={{ stopColor: 'var(--nb-wire-glint)', stopOpacity: 0 }} />
            <stop offset=".56" style={{ stopColor: 'var(--nb-wire-shadow)', stopOpacity: 0 }} />
            <stop offset=".84" style={{ stopColor: 'var(--nb-wire-shadow)', stopOpacity: 0.3 }} />
            <stop offset="1" style={{ stopColor: 'var(--nb-wire-shadow)', stopOpacity: 0.64 }} />
          </linearGradient>
          <radialGradient id={`${id}-collar`}>
            <stop style={{ stopColor: 'var(--nb-wire-shadow)', stopOpacity: 0.8 }} />
            <stop offset=".52" style={{ stopColor: 'var(--nb-wire-shadow)', stopOpacity: 0.44 }} />
            <stop offset="1" style={{ stopColor: 'var(--nb-wire-shadow)', stopOpacity: 0 }} />
          </radialGradient>
        </defs>
        {BINDING_CENTERS.map((cx, index) => <g key={index} data-binding-ring={index} style={{ transformOrigin: wireOrigin(cx) }}>
          {WIRE_OFFSETS.map(offset => <path key={`s-${offset}`} d={frontWire(cx + offset)} transform="translate(1.5, 3.0)" {...round} style={{ stroke: 'var(--nb-wire-shadow)', strokeOpacity: dark ? 0.5 : 0.34 }} strokeWidth="4.3" />)}
          {WIRE_OFFSETS.map(offset => <path key={`o-${offset}`} d={frontWire(cx + offset)} {...round} style={{ stroke: 'var(--nb-wire-outline)' }} strokeWidth="3.9" />)}
          {WIRE_OFFSETS.map(offset => {
            const x = cx + offset, d = frontWire(x);
            return <g key={offset}>
              <path d={d} {...round} stroke={`url(#${id}-wire)`} strokeWidth="2.8" />
              <path d={d} transform="translate(-.35 -.3)" {...round} style={{ stroke: 'var(--nb-wire-sheen)', strokeOpacity: 0.34 }} strokeWidth="1" />
              <path d={d} {...round} stroke={`url(#${id}-wire-arch)`} strokeWidth="2.8" />
              <path d={frontBandGlint(x)} {...round} style={{ stroke: 'var(--nb-wire-glint)', strokeOpacity: 0.32 }} strokeWidth=".5" />
              <path d={frontCrownGlint(x)} {...round} style={{ stroke: 'var(--nb-wire-glint)', strokeOpacity: 0.88 }} strokeWidth=".55" />
              <ellipse cx={x} cy={BINDING_Y + 0.5} rx="2.4" ry="1.3" fill={`url(#${id}-collar)`} />
            </g>;
          })}
        </g>)}
      </svg>
    )}
  </>;
});
