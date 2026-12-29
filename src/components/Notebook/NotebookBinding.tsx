import { memo, useId, type Ref } from 'react';
import { PAGE_WIDTH } from './notebookModel';
import { isDarkPaper } from './notebookTypography';
import { BINDING_CENTERS, BINDING_HOLE_RX, BINDING_HOLE_RY, BINDING_Y } from './spiralGeometry';

const VIEW_TOP = -27;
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

/* Strand centre lines. `x` is the strand's own position (slot centre + offset). */
const rearWire = (x: number) => `M ${x} 13 C ${x - 6} 5 ${x - 7} -17 ${x} -22 C ${x + 6} -25 ${x + 8} -7 ${x + 5} 2`;
const rearGlint = (x: number) => `M ${x - 3.9} -15.2 C ${x - 3.1} -18.9 ${x - 1.5} -21.5 ${x + 0.7} -22.4`;
const frontWire = (x: number) => `M ${x} -22 C ${x + 7} -20 ${x + 7} -1 ${x + 4} 8 C ${x + 3} 12 ${x + 1} 14 ${x} 14`;
const frontCrownGlint = (x: number) => `M ${x + 0.2} -22.3 C ${x + 2.1} -21.9 ${x + 3.7} -20.3 ${x + 4.55} -17.7`;
const frontBandGlint = (x: number) => `M ${x + 1.4} -19.6 C ${x + 4} -16 ${x + 5} -9 ${x + 4.8} -4`;

/** Cut-paper lighting for the punched slots, tuned separately for light and dark stock. */
const bevelFor = (dark: boolean) => dark
  ? { wall: '#000', wallOpacity: 0.78, lip: '#ffffff', lipOpacity: 0.12, rim: '#000', rimOpacity: 0.6, thickness: 0.14, floor: [0.9, 0.6, 0.78] }
  : { wall: '#261c12', wallOpacity: 0.42, lip: '#fffdf8', lipOpacity: 0.72, rim: '#3a2d21', rimOpacity: 0.4, thickness: 0.5, floor: [0.76, 0.4, 0.62] };

/** Rear wire sits behind the moving sheet; polished front wire stays above it. */
export const NotebookBinding = memo(function NotebookBinding({ color, paperColor = '#FFFEFA', rearRef, frontRef }: { color: string; paperColor?: string; rearRef: Ref<SVGSVGElement>; frontRef: Ref<SVGSVGElement> }) {
  const id = useId().replace(/:/g, '');
  const bevel = bevelFor(isDarkPaper(paperColor));
  const round = { fill: 'none', strokeLinecap: 'round' } as const;
  return <>
    <svg ref={rearRef} className="notebook-binding notebook-binding-rear" viewBox={`0 ${VIEW_TOP} ${PAGE_WIDTH} 53`} aria-hidden="true" data-binding-layer="rear">
      <defs>
        {/* Darkens the cover colour seen through the slot: shadowed under the top wall, deepest where the wire dives in. */}
        <linearGradient id={`${id}-recess`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#0a0705" stopOpacity={bevel.floor[0]} />
          <stop offset=".5" stopColor="#0a0705" stopOpacity={bevel.floor[1]} />
          <stop offset="1" stopColor="#0a0705" stopOpacity={bevel.floor[2]} />
        </linearGradient>
        <radialGradient id={`${id}-rear-occlusion`}>
          <stop stopColor="#050403" stopOpacity=".78" />
          <stop offset=".6" stopColor="#050403" stopOpacity=".36" />
          <stop offset="1" stopColor="#050403" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-rear-steel`} x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#1b2023" />
          <stop offset=".32" stopColor="#525a5e" />
          <stop offset=".54" stopColor="#868f92" />
          <stop offset=".78" stopColor="#434a4d" />
          <stop offset="1" stopColor="#181c1f" />
        </linearGradient>
        <linearGradient id={`${id}-rear-arch`} gradientUnits="userSpaceOnUse" x1="0" y1="-24" x2="0" y2="15">
          <stop stopColor="#f0ece3" stopOpacity=".28" />
          <stop offset=".3" stopColor="#ffffff" stopOpacity="0" />
          <stop offset=".6" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".58" />
        </linearGradient>
        <clipPath id={`${id}-rear-visible`} clipPathUnits="userSpaceOnUse">
          <rect x="0" y={VIEW_TOP} width={PAGE_WIDTH} height={-VIEW_TOP} />
          {BINDING_CENTERS.map(cx => <ellipse key={cx} cx={cx} cy={BINDING_Y} rx={RX} ry={RY} />)}
        </clipPath>
      </defs>
      {BINDING_CENTERS.map((cx, index) => <g key={index} data-binding-slot={index}>
        <path d={lowerArc(cx, BINDING_Y + 0.7, RX + 0.9, RY + 0.8)} {...round} stroke={bevel.lip} strokeOpacity={bevel.lipOpacity} strokeWidth="1.1" />
        <ellipse cx={cx} cy={BINDING_Y} rx={RX} ry={RY} fill={color} />
        <ellipse cx={cx} cy={BINDING_Y} rx={RX} ry={RY} fill={`url(#${id}-recess)`} />
        {WIRE_OFFSETS.map(offset => <ellipse key={offset} cx={cx + offset} cy={BINDING_Y + 0.5} rx="2.5" ry="1.5" fill={`url(#${id}-rear-occlusion)`} />)}
        <g clipPath={`url(#${id}-rear-visible)`}>
          <g data-binding-wire="rear" style={{ transformOrigin: wireOrigin(cx) }}>
            {WIRE_OFFSETS.map(offset => {
              const x = cx + offset, d = rearWire(x);
              return <g key={offset}>
                <path d={d} {...round} stroke="#192022" strokeWidth="3.6" />
                <path d={d} {...round} stroke={`url(#${id}-rear-steel)`} strokeWidth="2.6" />
                <path d={d} {...round} stroke={`url(#${id}-rear-arch)`} strokeWidth="2.6" />
                <path d={rearGlint(x)} {...round} stroke="#ffffff" strokeOpacity=".22" strokeWidth=".5" />
              </g>;
            })}
          </g>
        </g>
        {/* The cut walls overlap the rear strand, so it reads as passing beneath the paper edge. */}
        <path d={upperWall(cx)} fill={bevel.wall} fillOpacity={bevel.wallOpacity} />
        <path d={lowerWall(cx)} fill={paperColor} fillOpacity={bevel.thickness} />
        <ellipse cx={cx} cy={BINDING_Y} rx={RX} ry={RY} fill="none" stroke={bevel.rim} strokeOpacity={bevel.rimOpacity} strokeWidth=".7" />
      </g>)}
    </svg>
    <svg ref={frontRef} className="notebook-binding notebook-binding-front" viewBox={`0 ${VIEW_TOP} ${PAGE_WIDTH} 53`} aria-hidden="true" data-binding-layer="front">
      <defs>
        {/* Cross-section sheen of brushed satin pewter steel. */}
        <linearGradient id={`${id}-wire`} x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#23282b" />
          <stop offset=".17" stopColor="#7b8386" />
          <stop offset=".38" stopColor="#e8e5dd" />
          <stop offset=".52" stopColor="#fcfaf4" />
          <stop offset=".69" stopColor="#a7afb0" />
          <stop offset=".86" stopColor="#4d5558" />
          <stop offset="1" stopColor="#1f2427" />
        </linearGradient>
        {/* Arch shading in page space: warm brushed crown, ambient occlusion at slot entry. */}
        <linearGradient id={`${id}-wire-arch`} gradientUnits="userSpaceOnUse" x1="0" y1="-24" x2="0" y2="15">
          <stop stopColor="#fffdf7" stopOpacity=".54" />
          <stop offset=".22" stopColor="#fffdf7" stopOpacity=".18" />
          <stop offset=".48" stopColor="#ffffff" stopOpacity="0" />
          <stop offset=".56" stopColor="#000" stopOpacity="0" />
          <stop offset=".84" stopColor="#000" stopOpacity=".30" />
          <stop offset="1" stopColor="#000" stopOpacity=".66" />
        </linearGradient>
        <radialGradient id={`${id}-collar`}>
          <stop stopColor="#050403" stopOpacity=".78" />
          <stop offset=".52" stopColor="#050403" stopOpacity=".44" />
          <stop offset="1" stopColor="#050403" stopOpacity="0" />
        </radialGradient>
      </defs>
      {BINDING_CENTERS.map((cx, index) => <g key={index} data-binding-ring={index} style={{ transformOrigin: wireOrigin(cx) }}>
        {WIRE_OFFSETS.map(offset => <path key={`s-${offset}`} d={frontWire(cx + offset)} transform="translate(1.5, 3.0)" {...round} stroke="#140f0a" strokeOpacity="0.36" strokeWidth="4.3" />)}
        {WIRE_OFFSETS.map(offset => <path key={`o-${offset}`} d={frontWire(cx + offset)} {...round} stroke="#1f2528" strokeWidth="3.9" />)}
        {WIRE_OFFSETS.map(offset => {
          const x = cx + offset, d = frontWire(x);
          return <g key={offset}>
            <path d={d} {...round} stroke={`url(#${id}-wire)`} strokeWidth="2.8" />
            <path d={d} transform="translate(-.35 -.3)" {...round} stroke="#f3f5f1" strokeOpacity=".3" strokeWidth="1" />
            <path d={d} {...round} stroke={`url(#${id}-wire-arch)`} strokeWidth="2.8" />
            <path d={frontBandGlint(x)} {...round} stroke="#ffffff" strokeOpacity=".3" strokeWidth=".5" />
            <path d={frontCrownGlint(x)} {...round} stroke="#ffffff" strokeOpacity="0.88" strokeWidth=".55" />
            <ellipse cx={x} cy={BINDING_Y + 0.5} rx="2.3" ry="1.25" fill={`url(#${id}-collar)`} />
          </g>;
        })}
      </g>)}
    </svg>
  </>;
});
