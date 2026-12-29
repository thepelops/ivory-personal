import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import type { Note, Folder, ThemeType, ThemeMode } from '../../types/note';
import {
  buildGraph,
  stepSimulation,
  GraphNode,
  GraphLink,
  GraphFilterOptions,
  SimulationParams,
} from '../../utils/graphEngine';
import {
  getGraphTheme,
  getPersonalGraphTheme,
  drawGraphBackground,
  drawGraphLinks,
  drawGraphNode,
} from './graphThemes';
import { soundEngine } from '../../utils/soundEngine';
import {
  Network,
  Search,
  Sliders,
  ZoomIn,
  ZoomOut,
  Maximize2,
  RotateCcw,
  Compass,
  ArrowUpRight,
  Sparkles,
  Activity,
  X,
  Play,
  Pause,
  Plus,
  PanelLeft,
  Link2,
} from 'lucide-react';
import { getEntityLabel, getEntityOpenLabel } from '../../personal/entityMeta';
import { PersonalSelect } from '../PersonalSelect';

export interface MindNetworkViewProps {
  notes: Note[];
  folders: Folder[];
  activeNoteId: string | null;
  theme: ThemeType;
  themeMode?: ThemeMode;
  personalTheme?: 'monochrome' | 'matrix';
  isSidebarOpen: boolean;
  initialLocalMode?: boolean;
  onToggleSidebar: () => void;
  onSelectNote: (noteId: string) => void;
  onCreateNoteWithTitle: (title: string) => void;
  onOpenCreateLink?: (sourceId?: string | null) => void;
}

export const MindNetworkView: React.FC<MindNetworkViewProps> = ({
  notes,
  folders,
  activeNoteId,
  theme,
  themeMode,
  personalTheme,
  isSidebarOpen,
  initialLocalMode = false,
  onToggleSidebar,
  onSelectNote,
  onCreateNoteWithTitle,
  onOpenCreateLink,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Network View Modes & Filters
  const [isLocalMode, setIsLocalMode] = useState(initialLocalMode);
  const [localHopDepth, setLocalHopDepth] = useState(1);
  const [localFocusId, setLocalFocusId] = useState<string | null>(activeNoteId || null);

  useEffect(() => {
    if (initialLocalMode !== undefined) {
      setIsLocalMode(initialLocalMode);
    }
  }, [initialLocalMode]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [showOrphans, setShowOrphans] = useState(true);
  const [showGhosts, setShowGhosts] = useState(true);
  const [showTagsAsNodes, setShowTagsAsNodes] = useState(false);
  const [colorMode, setColorMode] = useState<'folder' | 'tag' | 'cluster' | 'theme'>(
    personalTheme ? 'theme' : 'folder'
  );

  // UI Drawers & Overlays
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isStatsOpen, setIsStatsOpen] = useState(false);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [hoveredNode, setHoveredNode] = useState<GraphNode | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [connectionTab, setConnectionTab] = useState<'incoming' | 'outgoing'>('incoming');
  const [resolvedColorMode, setResolvedColorMode] = useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' && document.documentElement.dataset.colorMode === 'light' ? 'light' : 'dark'
  );
  const [resolvedAccent, setResolvedAccent] = useState<string>(() =>
    typeof document !== 'undefined' ? document.documentElement.dataset.accent || 'lavender' : 'lavender'
  );
  useEffect(() => {
    const syncResolvedTheme = () => {
      const nextMode = document.documentElement.dataset.colorMode === 'light' ? 'light' : 'dark';
      const nextAccent = document.documentElement.dataset.accent || 'lavender';
      setResolvedColorMode(nextMode);
      setResolvedAccent(nextAccent);
    };
    const onTheme = (e: Event) => {
      const mode = (e as CustomEvent<{ resolved?: 'light' | 'dark' }>).detail?.resolved;
      if (mode === 'light' || mode === 'dark') {
        setResolvedColorMode(mode);
      }
      setResolvedAccent(document.documentElement.dataset.accent || 'lavender');
    };
    window.addEventListener('ivory:theme-mode-changed', onTheme);
    const observer =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(syncResolvedTheme)
        : null;
    observer?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-mode', 'data-accent'],
    });
    return () => {
      window.removeEventListener('ivory:theme-mode-changed', onTheme);
      observer?.disconnect();
    };
  }, []);

  // Sync activeNoteId if it changes from external navigation
  useEffect(() => {
    if (activeNoteId) {
      setLocalFocusId(activeNoteId);
    }
  }, [activeNoteId]);

  // Ensure an effective local focal note is always resolved
  const effectiveLocalId = useMemo(() => {
    if (localFocusId) return localFocusId;
    if (activeNoteId) return activeNoteId;
    const activeNotes = notes.filter((n) => !n.isTrashed);
    return activeNotes[0]?.id || null;
  }, [localFocusId, activeNoteId, notes]);

  // Physics Parameters
  const [simParams, setSimParams] = useState<SimulationParams>({
    repulsion: 220,
    linkDistance: 85,
    gravity: 0.04,
    damping: 0.9,
    pulseSpeed: 1.2,
  });

  // Viewport Transform (Pan & Zoom) & Pointer Tracking
  const transformRef = useRef({ panX: 0, panY: 0, zoom: 1 });
  const isDraggingRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const draggedNodeRef = useRef<GraphNode | null>(null);
  const alphaRef = useRef(1.0);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const activePointerIdRef = useRef<number | null>(null);
  const pinchStateRef = useRef<{ dist: number; midX: number; midY: number } | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const didDragRef = useRef(false);
  const windowPointerListenersRef = useRef(false);

  // Live render refs so RAF loop doesn't tear down on hover/selection/filter changes
  const hoveredNodeRef = useRef<GraphNode | null>(hoveredNode);
  const selectedNodeRef = useRef<GraphNode | null>(selectedNode);
  const searchQueryRef = useRef(searchQuery);
  const simParamsRef = useRef(simParams);
  const colorModeRef = useRef(colorMode);
  const scheduleRenderRef = useRef<(() => void) | null>(null);
  const zoomLabelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    hoveredNodeRef.current = hoveredNode;
    scheduleRenderRef.current?.();
  }, [hoveredNode]);

  useEffect(() => {
    selectedNodeRef.current = selectedNode;
    scheduleRenderRef.current?.();
  }, [selectedNode]);

  useEffect(() => {
    searchQueryRef.current = searchQuery;
    scheduleRenderRef.current?.();
  }, [searchQuery]);

  useEffect(() => {
    simParamsRef.current = simParams;
    scheduleRenderRef.current?.();
  }, [simParams]);

  useEffect(() => {
    colorModeRef.current = colorMode;
    scheduleRenderRef.current?.();
  }, [colorMode]);

  const themeConfig = useMemo(
    () => (personalTheme ? getPersonalGraphTheme(personalTheme, resolvedColorMode) : getGraphTheme(theme, themeMode)),
    [personalTheme, theme, themeMode, resolvedColorMode, resolvedAccent]
  );

  // Build filter options
  const filterOptions: GraphFilterOptions = useMemo(
    () => ({
      searchQuery,
      selectedFolderId,
      selectedTag: null,
      showOrphans,
      showGhosts,
      showTagsAsNodes,
      localNoteId: isLocalMode ? effectiveLocalId : null,
      localHopDepth,
      colorMode,
    }),
    [
      searchQuery,
      selectedFolderId,
      showOrphans,
      showGhosts,
      showTagsAsNodes,
      isLocalMode,
      effectiveLocalId,
      localHopDepth,
      colorMode,
    ]
  );

  // Build graph data
  const graphData = useMemo(() => {
    return buildGraph(notes, folders, filterOptions);
  }, [notes, folders, filterOptions]);

  // Keep live node/link arrays for mutable simulation loop
  const nodesRef = useRef<GraphNode[]>([]);
  const linksRef = useRef<GraphLink[]>([]);

  useEffect(() => {
    // Preserve existing coordinates when graph re-builds
    const oldPosMap = new Map<string, { x: number; y: number; vx: number; vy: number }>();
    nodesRef.current.forEach((n) => oldPosMap.set(n.id, { x: n.x, y: n.y, vx: n.vx, vy: n.vy }));

    graphData.nodes.forEach((n) => {
      const old = oldPosMap.get(n.id);
      if (old) {
        n.x = old.x;
        n.y = old.y;
        n.vx = old.vx;
        n.vy = old.vy;
      }
    });

    if (isLocalMode) {
      // Find focal center node (hopDistance === 0)
      const focalNode = graphData.nodes.find((n) => n.hopDistance === 0);
      if (focalNode) {
        focalNode.x = 0;
        focalNode.y = 0;
        focalNode.vx = 0;
        focalNode.vy = 0;
        focalNode.pinned = true;

        // Arrange immediate neighbors gracefully if they were too distant from center
        const nonFocal = graphData.nodes.filter((n) => n.hopDistance !== 0);
        nonFocal.forEach((neighbor, idx) => {
          const dist = Math.sqrt(neighbor.x * neighbor.x + neighbor.y * neighbor.y);
          if (dist > 300 || dist < 25 || isNaN(dist)) {
            const angle = (idx / Math.max(1, nonFocal.length)) * Math.PI * 2;
            const targetR = 85 + (neighbor.hopDistance || 1) * 45;
            neighbor.x = Math.cos(angle) * targetR;
            neighbor.y = Math.sin(angle) * targetR;
            neighbor.vx = 0;
            neighbor.vy = 0;
          }
          neighbor.pinned = false;
        });
      }
    } else {
      // Unpin any previously pinned focal node in Cosmos mode
      graphData.nodes.forEach((n) => {
        if (n.pinned && n !== draggedNodeRef.current) {
          n.pinned = false;
        }
      });
    }

    nodesRef.current = graphData.nodes;
    linksRef.current = graphData.links;
    alphaRef.current = 1.0; // Wake up physics
    scheduleRenderRef.current?.();
  }, [graphData, isLocalMode]);

  // Reset or Fit View
  const handleFitView = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || nodesRef.current.length === 0) return;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    nodesRef.current.forEach((n) => {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    });

    const rect = canvas.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;

    const spanX = Math.max(220, maxX - minX + 180);
    const spanY = Math.max(220, maxY - minY + 180);

    const fitZoom = Math.min(1.5, Math.max(0.35, Math.min(w / spanX, h / spanY)));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    transformRef.current = {
      zoom: fitZoom,
      panX: w / 2 - centerX * fitZoom,
      panY: h / 2 - centerY * fitZoom,
    };
    alphaRef.current = Math.max(alphaRef.current, 0.5);
    scheduleRenderRef.current?.();
  }, []);

  // Initial and reactive fit view when mode or focal target changes
  useEffect(() => {
    const t = setTimeout(() => handleFitView(), 120);
    return () => clearTimeout(t);
  }, [handleFitView, isLocalMode, effectiveLocalId, localHopDepth]);

  // In Local mode, automatically keep selectedNode in sync with the focal thought
  useEffect(() => {
    if (isLocalMode && effectiveLocalId) {
      const focal = graphData.nodes.find((n) => n.hopDistance === 0);
      if (focal) {
        setSelectedNode(focal);
      }
    }
  }, [isLocalMode, effectiveLocalId, graphData.nodes]);

  // Re-shake / Re-shuffle Simulation
  const handleReshuffle = () => {
    nodesRef.current.forEach((n) => {
      n.vx = (Math.random() - 0.5) * 15;
      n.vy = (Math.random() - 0.5) * 15;
      n.pinned = false;
    });
    alphaRef.current = 1.0;
    scheduleRenderRef.current?.();
    if (theme === 'kitty') soundEngine.playCuteChime();
    else soundEngine.playActionChime('high');
  };

  // Canvas Pointer Coordinates Helper
  const getCanvasCoords = (e: { clientX: number; clientY: number }) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;
    const { panX, panY, zoom } = transformRef.current;
    return {
      x: (clientX - panX) / zoom,
      y: (clientY - panY) / zoom,
    };
  };

  // Find Node at Coords with generous click tolerance
  const findNodeAt = (graphX: number, graphY: number): GraphNode | null => {
    const nodes = nodesRef.current;
    const currentZoom = transformRef.current.zoom || 1;
    const hitPadding = Math.max(14, 18 / Math.min(1.2, Math.max(0.4, currentZoom)));
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      const dx = graphX - n.x;
      const dy = graphY - n.y;
      const hitRadius = Math.max(22, n.radius + hitPadding);
      if (dx * dx + dy * dy <= hitRadius * hitRadius) {
        return n;
      }
    }
    return null;
  };

  const handleWindowPointerEndRef = useRef<((e: PointerEvent) => void) | null>(null);

  // Shared pointer release cleanup (used by canvas and window listeners)
  const finishPointerInteraction = useCallback((pointerId: number) => {
    if (!activePointersRef.current.has(pointerId)) return;
    activePointersRef.current.delete(pointerId);

    if (activePointersRef.current.size < 2) {
      pinchStateRef.current = null;
    }

    if (activePointersRef.current.size === 1) {
      const next = activePointersRef.current.entries().next().value;
      if (next) {
        const [remainingId, pos] = next;
        activePointerIdRef.current = remainingId;
        dragStartRef.current = { x: pos.x, y: pos.y };
        isDraggingRef.current = true;
      }
      return;
    }

    if (activePointersRef.current.size === 0) {
      if (draggedNodeRef.current) {
        draggedNodeRef.current.pinned = false;
        draggedNodeRef.current = null;
      }
      isDraggingRef.current = false;
      activePointerIdRef.current = null;
      pointerDownPosRef.current = null;

      if (windowPointerListenersRef.current && handleWindowPointerEndRef.current) {
        window.removeEventListener('pointerup', handleWindowPointerEndRef.current);
        window.removeEventListener('pointercancel', handleWindowPointerEndRef.current);
        windowPointerListenersRef.current = false;
      }
    }
  }, []);

  useEffect(() => {
    const onWindowPointerEnd = (e: PointerEvent) => {
      finishPointerInteraction(e.pointerId);
    };
    handleWindowPointerEndRef.current = onWindowPointerEnd;
    return () => {
      if (windowPointerListenersRef.current) {
        window.removeEventListener('pointerup', onWindowPointerEnd);
        window.removeEventListener('pointercancel', onWindowPointerEnd);
        windowPointerListenersRef.current = false;
      }
      handleWindowPointerEndRef.current = null;
    };
  }, [finishPointerInteraction]);

  // Canvas Interaction Handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    if (activePointersRef.current.size === 0) {
      didDragRef.current = false;
    }

    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (!windowPointerListenersRef.current && handleWindowPointerEndRef.current) {
      window.addEventListener('pointerup', handleWindowPointerEndRef.current);
      window.addEventListener('pointercancel', handleWindowPointerEndRef.current);
      windowPointerListenersRef.current = true;
    }

    if (activePointersRef.current.size === 2) {
      if (draggedNodeRef.current) {
        draggedNodeRef.current.pinned = false;
        draggedNodeRef.current = null;
      }
      isDraggingRef.current = false;
      didDragRef.current = true;

      const pts = Array.from(activePointersRef.current.values());
      pinchStateRef.current = {
        dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
      };
      return;
    }

    if (activePointersRef.current.size > 2) return;

    const coords = getCanvasCoords(e);
    const hit = findNodeAt(coords.x, coords.y);
    activePointerIdRef.current = e.pointerId;
    pointerDownPosRef.current = { x: e.clientX, y: e.clientY };

    if (hit) {
      draggedNodeRef.current = hit;
      hit.pinned = true;
      alphaRef.current = 0.7; // Wake up physics
      scheduleRenderRef.current?.();
    } else {
      isDraggingRef.current = true;
      dragStartRef.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activePointersRef.current.size >= 2 && pinchStateRef.current) {
      const pts = Array.from(activePointersRef.current.values()).slice(0, 2);
      const nextDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const nextMidX = (pts[0].x + pts[1].x) / 2;
      const nextMidY = (pts[0].y + pts[1].y) / 2;
      const prev = pinchStateRef.current;

      const current = transformRef.current;
      current.panX += nextMidX - prev.midX;
      current.panY += nextMidY - prev.midY;

      const canvas = canvasRef.current;
      if (canvas && prev.dist > 0 && nextDist > 0) {
        const rect = canvas.getBoundingClientRect();
        const localMidX = nextMidX - rect.left;
        const localMidY = nextMidY - rect.top;
        const nextZoom = Math.min(4.0, Math.max(0.15, current.zoom * (nextDist / prev.dist)));
        current.panX = localMidX - (localMidX - current.panX) * (nextZoom / current.zoom);
        current.panY = localMidY - (localMidY - current.panY) * (nextZoom / current.zoom);
        current.zoom = nextZoom;
      }

      pinchStateRef.current = { dist: nextDist, midX: nextMidX, midY: nextMidY };
      didDragRef.current = true;
      scheduleRenderRef.current?.();
      return;
    }

    const coords = getCanvasCoords(e);

    if (draggedNodeRef.current && activePointerIdRef.current === e.pointerId) {
      if (
        pointerDownPosRef.current &&
        Math.hypot(e.clientX - pointerDownPosRef.current.x, e.clientY - pointerDownPosRef.current.y) > 4
      ) {
        didDragRef.current = true;
      }
      draggedNodeRef.current.x = coords.x;
      draggedNodeRef.current.y = coords.y;
      draggedNodeRef.current.vx = 0;
      draggedNodeRef.current.vy = 0;
      alphaRef.current = Math.max(alphaRef.current, 0.4);
      scheduleRenderRef.current?.();
    } else if (isDraggingRef.current && activePointerIdRef.current === e.pointerId) {
      if (
        pointerDownPosRef.current &&
        Math.hypot(e.clientX - pointerDownPosRef.current.x, e.clientY - pointerDownPosRef.current.y) > 4
      ) {
        didDragRef.current = true;
      }
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      dragStartRef.current = { x: e.clientX, y: e.clientY };

      transformRef.current.panX += dx;
      transformRef.current.panY += dy;
      scheduleRenderRef.current?.();
    } else if (e.pointerType !== 'touch') {
      const hit = findNodeAt(coords.x, coords.y);
      if (hit !== hoveredNodeRef.current) {
        setHoveredNode(hit);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    finishPointerInteraction(e.pointerId);
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    finishPointerInteraction(e.pointerId);
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    const coords = getCanvasCoords(e);
    const hit = findNodeAt(coords.x, coords.y);

    if (hit) {
      setSelectedNode(hit);
      if (theme === 'kitty') soundEngine.playCuteChime();
      else soundEngine.playActionChime('high');
    } else {
      setSelectedNode(null);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const coords = getCanvasCoords(e);
    const hit = findNodeAt(coords.x, coords.y);

    if (hit) {
      if (hit.noteId) {
        onSelectNote(hit.noteId);
      } else if (hit.isGhost) {
        onCreateNoteWithTitle(hit.title);
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.12 : 0.89;
    const current = transformRef.current;
    const nextZoom = Math.min(4.0, Math.max(0.15, current.zoom * zoomFactor));

    // Zoom centered on cursor
    current.panX = mouseX - (mouseX - current.panX) * (nextZoom / current.zoom);
    current.panY = mouseY - (mouseY - current.panY) * (nextZoom / current.zoom);
    current.zoom = nextZoom;
    scheduleRenderRef.current?.();
  };

  // Main Animation & Rendering Loop (pauses when tab hidden or idle)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId: number | null = null;
    let disposed = false;

    const scheduleFrame = () => {
      if (disposed || document.hidden || animId !== null) return;
      animId = requestAnimationFrame(render);
    };

    const render = () => {
      animId = null;
      if (disposed || document.hidden) return;

      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const targetWidth = Math.round(rect.width * dpr);
      const targetHeight = Math.round(rect.height * dpr);
      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      const w = rect.width;
      const h = rect.height;
      const currentSimParams = simParamsRef.current;

      // 1. Advance Physics Simulation if not paused
      if (!isPaused && alphaRef.current > 0.001) {
        stepSimulation(nodesRef.current, linksRef.current, currentSimParams, alphaRef.current);
        alphaRef.current *= 0.988; // Gentle cooling
      } else if (!isPaused) {
        // Continue traveling pulse particles along links even when nodes are still
        linksRef.current.forEach((l) => {
          l.pulses.forEach((p) => {
            p.progress = (p.progress + p.speed * currentSimParams.pulseSpeed) % 1;
          });
        });
      }

      const { panX, panY, zoom } = transformRef.current;

      // 2. Draw Thematic Background
      drawGraphBackground(ctx, w, h, panX, panY, zoom, themeConfig);

      // 3. Draw Nodes and Links transformed
      ctx.save();
      ctx.translate(panX, panY);
      ctx.scale(zoom, zoom);

      const activeHoverId = hoveredNodeRef.current?.id ?? null;
      const activeSelectId = selectedNodeRef.current?.id ?? null;

      // Draw Synaptic Links
      drawGraphLinks(ctx, linksRef.current, activeHoverId, activeSelectId, themeConfig, zoom);

      // Draw Nodes in priority order so higher-priority labels win collision culling
      const sq = searchQueryRef.current.toLowerCase().trim();
      const activeColorMode = colorModeRef.current;
      const placedLabels: Array<{ left: number; top: number; right: number; bottom: number }> = [];
      const orderedNodes = [...nodesRef.current].sort((a, b) => {
        const pa = (a.id === activeSelectId ? 1000 : 0) + (a.id === activeHoverId ? 500 : 0) + (a.hopDistance === 0 ? 250 : 0) + a.degree;
        const pb = (b.id === activeSelectId ? 1000 : 0) + (b.id === activeHoverId ? 500 : 0) + (b.hopDistance === 0 ? 250 : 0) + b.degree;
        return pb - pa;
      });
      orderedNodes.forEach((n) => {
        const isHovered = n.id === activeHoverId;
        const isSelected = n.id === activeSelectId;
        let isDimmed = false;

        if (sq) {
          isDimmed = !n.title.toLowerCase().includes(sq) && !n.tags.some((t) => t.toLowerCase().includes(sq));
        } else if (activeHoverId || activeSelectId) {
          const pivotId = activeHoverId || activeSelectId;
          const isPivot = n.id === pivotId;
          const isNeighbor = linksRef.current.some(
            (l) => (l.source === pivotId && l.target === n.id) || (l.target === pivotId && l.source === n.id)
          );
          isDimmed = !isPivot && !isNeighbor;
        }

        drawGraphNode(ctx, n, isHovered, isSelected, isDimmed, theme, themeConfig, zoom, activeColorMode, placedLabels);
      });
      if (zoomLabelRef.current) {
        const nextPct = `${Math.round(zoom * 100)}%`;
        if (zoomLabelRef.current.textContent !== nextPct) {
          zoomLabelRef.current.textContent = nextPct;
        }
      }

      ctx.restore();

      // 4. CRT Scanline Overlay Effect (for Terminal theme)
      if (themeConfig.crtScanlines) {
        ctx.fillStyle = 'rgba(0, 255, 102, 0.025)';
        for (let y = 0; y < h; y += 4) {
          ctx.fillRect(0, y, w, 1);
        }
      }

      ctx.restore();

      const hasActivePulses =
        currentSimParams.pulseSpeed > 0 && linksRef.current.some((l) => l.pulses.length > 0);
      if (!isPaused && (alphaRef.current > 0.001 || hasActivePulses)) {
        scheduleFrame();
      }
    };

    scheduleRenderRef.current = scheduleFrame;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (animId !== null) {
          cancelAnimationFrame(animId);
          animId = null;
        }
      } else {
        scheduleFrame();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        scheduleFrame();
      });
      resizeObserver.observe(canvas);
    }

    scheduleFrame();

    return () => {
      disposed = true;
      scheduleRenderRef.current = null;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      resizeObserver?.disconnect();
      if (animId !== null) {
        cancelAnimationFrame(animId);
        animId = null;
      }
    };
  }, [theme, themeConfig, isPaused]);

  // Selected Node's Connected Neighbors
  const selectedConnections = useMemo(() => {
    if (!selectedNode) return { incoming: [], outgoing: [] };
    const incoming: GraphNode[] = [];
    const outgoing: GraphNode[] = [];

    graphData.links.forEach((l) => {
      if (l.target === selectedNode.id && l.sourceNode) {
        incoming.push(l.sourceNode);
      }
      if (l.source === selectedNode.id && l.targetNode) {
        outgoing.push(l.targetNode);
      }
    });

    return { incoming, outgoing };
  }, [selectedNode, graphData.links]);

  // Sekmeyi otomatik ayarla (eğer gelen yoksa ve giden varsa gidene geç)
  useEffect(() => {
    if (selectedNode) {
      if (selectedConnections.incoming.length === 0 && selectedConnections.outgoing.length > 0) {
        setConnectionTab('outgoing');
      } else {
        setConnectionTab('incoming');
      }
    }
  }, [selectedNode?.id, selectedConnections.incoming.length, selectedConnections.outgoing.length]);

  // Klavye kısayolları: Escape kartı kapatır, Enter seçili notu açar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedNode) {
          setSelectedNode(null);
        } else if (isSettingsOpen) {
          setIsSettingsOpen(false);
        } else if (isStatsOpen) {
          setIsStatsOpen(false);
        }
      } else if (e.key === 'Enter' && selectedNode?.noteId) {
        onSelectNote(selectedNode.noteId);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedNode, isSettingsOpen, isStatsOpen, onSelectNote]);

  return (
    <div
      className="studio-graph relative w-full h-full overflow-hidden select-none flex flex-col"
      style={{ backgroundColor: themeConfig.bgCanvas, fontFamily: 'var(--ui, sans-serif)' }}
    >
      {/* 1. CLEAN TOP HEADER BAR */}
      <header
        className="sticky top-0 z-30 px-3 sm:px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 shrink-0 safe-top overflow-x-hidden"
        style={{
          backgroundColor: 'var(--chrome)',
          borderColor: 'var(--border-strong)',
        }}
      >
        {/* Left: Sidebar toggle & Title */}
        <div className="flex items-center gap-2 min-w-0">
          {!isSidebarOpen && (
            <button
              onClick={onToggleSidebar}
              className="w-9 h-9 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors flex items-center justify-center shrink-0"
              title="Menüyü Aç (Ctrl+B)"
              aria-label="Menüyü Aç"
            >
              <PanelLeft className="w-4 h-4" strokeWidth={1.8} />
            </button>
          )}

          <div className="flex items-center gap-2 shrink-0">
            <div
              className="w-9 h-9 rounded-[var(--radius-md)] flex items-center justify-center border shrink-0"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--accent-primary)',
              }}
            >
              <Network className="w-4 h-4" strokeWidth={1.8} />
            </div>
            <div className="shrink-0">
              <span
                className="font-semibold text-xs sm:text-sm tracking-tight whitespace-nowrap block leading-tight"
                style={{ color: 'var(--text-primary)' }}
              >
                Bağlantılar
              </span>
              <p className="text-[10px] text-[var(--text-muted)] whitespace-nowrap tabular-nums">
                {graphData.stats.totalNodes} not • {graphData.stats.totalLinks} bağlantı
              </p>
            </div>
          </div>

          {/* Simple Filter Pills: Tümü / Bağlantılılar */}
          <div
            className="hidden sm:inline-flex items-center p-0.5 rounded-[var(--radius-pill)] border shrink-0 ml-1"
            style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-card)' }}
            role="group"
            aria-label="Bağlantı filtresi"
          >
            <button
              type="button"
              onClick={() => {
                setShowOrphans(true);
                alphaRef.current = 1.0;
              }}
              aria-pressed={showOrphans}
              className={`h-8 px-3 rounded-[var(--radius-pill)] text-xs font-medium whitespace-nowrap transition-colors ${
                showOrphans
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              Tümü
            </button>
            <button
              type="button"
              onClick={() => {
                setShowOrphans(false);
                alphaRef.current = 1.0;
              }}
              aria-pressed={!showOrphans}
              className={`h-8 px-3 rounded-[var(--radius-pill)] text-xs font-medium whitespace-nowrap transition-colors ${
                !showOrphans
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              Bağlantılılar
            </button>
          </div>
        </div>

        {/* Center: Clean Search Input (Desktop) */}
        <div className="relative max-w-xs w-full hidden md:block mx-2 flex-1">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            id="graph-search-input"
            name="graphSearch"
            aria-label="Not veya etiket ara"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Not veya etiket ara..."
            className="w-full h-9 pl-9 pr-9 text-xs rounded-[var(--radius-md)] border bg-[var(--bg-input)] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
            style={{ borderColor: 'var(--border-subtle)' }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center absolute right-0.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-[var(--radius-md)]"
              aria-label="Aramayı temizle"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.8} />
            </button>
          )}
        </div>

        {/* Right: Minimal Actions & Secondary Settings */}
        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenCreateLink && (
            <button
              type="button"
              onClick={() => onOpenCreateLink(selectedNode?.noteId || effectiveLocalId || null)}
              className="h-9 px-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--accent-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap"
              title="İki çalışma arasında bağlantı kur"
              aria-label="Bağlantı kur"
            >
              <Link2 className="w-3.5 h-3.5" strokeWidth={1.8} />
              <span className="hidden sm:inline">Bağlantı kur</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleFitView}
            className="hidden sm:flex w-9 h-9 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors items-center justify-center"
            title="Görünümü Sığdır"
            aria-label="Görünümü Sığdır"
          >
            <Maximize2 className="w-4 h-4" strokeWidth={1.8} />
          </button>

          <button
            type="button"
            onClick={() => {
              setIsStatsOpen(false);
              setIsSettingsOpen((open) => !open);
            }}
            className={`h-9 px-2.5 rounded-[var(--radius-md)] border transition-colors flex items-center gap-1.5 text-xs font-medium ${
              isSettingsOpen
                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)]'
            }`}
            title="Görünüm ve Ağ Ayarları"
            aria-label="Görünüm ve Ağ Ayarları"
            aria-expanded={isSettingsOpen}
          >
            <Sliders className="w-4 h-4" strokeWidth={1.8} />
            <span className="hidden lg:inline">Ayarlar</span>
          </button>
        </div>

        {/* Mobile Row: Clean Search + Tümü / Bağlantılılar pills */}
        <div className="flex sm:hidden items-center gap-2 w-full pt-1">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              aria-label="Not veya etiket ara"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Not ara..."
              className="w-full h-9 pl-8 pr-8 text-xs rounded-[var(--radius-md)] border bg-[var(--bg-input)] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="min-w-[32px] min-h-[36px] flex items-center justify-center absolute right-0.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                aria-label="Aramayı temizle"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.8} />
              </button>
            )}
          </div>
          <div
            className="inline-flex items-center p-0.5 rounded-[var(--radius-pill)] border shrink-0"
            style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-card)' }}
            role="group"
            aria-label="Bağlantı filtresi"
          >
            <button
              type="button"
              onClick={() => {
                setShowOrphans(true);
                alphaRef.current = 1.0;
              }}
              aria-pressed={showOrphans}
              className={`h-8 px-2.5 rounded-[var(--radius-pill)] text-[11px] font-medium whitespace-nowrap transition-colors ${
                showOrphans
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              Tümü
            </button>
            <button
              type="button"
              onClick={() => {
                setShowOrphans(false);
                alphaRef.current = 1.0;
              }}
              aria-pressed={!showOrphans}
              className={`h-8 px-2.5 rounded-[var(--radius-pill)] text-[11px] font-medium whitespace-nowrap transition-colors ${
                !showOrphans
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              Bağlı
            </button>
          </div>
        </div>
      </header>

      {/* 2. MAIN INTERACTIVE CANVAS VIEWPORT */}
      <div className="relative flex-1 w-full h-full overflow-hidden cursor-grab active:cursor-grabbing">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onClick={handleClick}
          onDoubleClick={handleDoubleClick}
          onWheel={handleWheel}
          style={{ touchAction: 'none' }}
          className="w-full h-full block touch-none"
        />

        {!graphData.nodes.length && (
          <section
            className="studio-graph-empty absolute inset-0 z-20 flex items-center justify-center p-4 pointer-events-none"
            aria-live="polite"
          >
            <div
              className="pointer-events-auto max-w-md w-full border p-6 text-center rounded-[var(--radius-lg)]"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-strong)',
                borderTopColor: 'var(--accent-primary)',
                borderTopWidth: '2px',
                boxShadow: 'var(--shadow-elevated)',
              }}
            >
              <Network
                size={28}
                aria-hidden="true"
                className="mx-auto mb-3 text-[var(--accent-primary)]"
              />
              <h2 className="text-base font-semibold text-[var(--text-primary)] mb-2">
                {notes.some((note) => !note.isTrashed && !note.isLocked)
                  ? !showOrphans
                    ? 'Henüz bağlantılı not yok'
                    : 'Bu görünümde sonuç bulunamadı'
                  : 'Bağlantılarınız burada görünür'}
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)] mb-5">
                İki notu birbirine bağlamak için bir notun içinde{' '}
                <code className="px-1.5 py-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--accent-primary)] font-mono">
                  [[
                </code>{' '}
                veya{' '}
                <code className="px-1.5 py-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--accent-primary)] font-mono">
                  /bagla
                </code>{' '}
                yazıp hedef notu seçin.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {notes.some((note) => !note.isTrashed && !note.isLocked) ? (
                  <>
                    <button
                      type="button"
                      className="min-h-[40px] px-4 py-2 rounded-[var(--radius-md)] text-xs font-semibold border transition-colors"
                      style={{
                        backgroundColor: 'var(--accent-button)',
                        borderColor: 'var(--accent-button)',
                        color: 'var(--on-accent)',
                      }}
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedFolderId(null);
                        setShowOrphans(true);
                        setShowGhosts(true);
                        setIsLocalMode(false);
                      }}
                    >
                      Tüm notları göster
                    </button>
                    {effectiveLocalId && (
                      <button
                        type="button"
                        className="min-h-[40px] px-4 py-2 rounded-[var(--radius-md)] text-xs font-semibold border transition-colors hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
                        style={{
                          backgroundColor: 'var(--bg-sidebar)',
                          borderColor: 'var(--border-subtle)',
                        }}
                        onClick={() => onSelectNote(effectiveLocalId)}
                      >
                        Notu aç
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    className="min-h-[40px] px-4 py-2 rounded-[var(--radius-md)] text-xs font-semibold border transition-colors flex items-center gap-1.5"
                    style={{
                      backgroundColor: 'var(--accent-button)',
                      borderColor: 'var(--accent-button)',
                      color: 'var(--on-accent)',
                    }}
                    onClick={() => onCreateNoteWithTitle('İlk notum')}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Yeni not oluştur</span>
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {/* 2b. WELCOME GUIDE CARD WHEN NOTES EXIST BUT NO LINKS YET */}
        {graphData.nodes.length > 0 && graphData.links.length === 0 && (
          <div
            className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-4 py-3 rounded-[var(--radius-lg)] border w-[calc(100%-24px)] max-w-lg pointer-events-auto"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-strong)',
              borderTopColor: 'var(--accent-primary)',
              borderTopWidth: '2px',
              boxShadow: 'var(--shadow-elevated)',
            }}
          >
            <div className="flex items-start gap-3">
              <div
                className="w-8 h-8 rounded-[var(--radius-md)] flex items-center justify-center shrink-0 mt-0.5"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-primary)' }}
              >
                <Link2 className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                  İki notu birbirine bağlamak için bir notun içinde{' '}
                  <code className="px-1 py-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--accent-primary)] font-mono text-[11px]">
                    [[
                  </code>{' '}
                  veya{' '}
                  <code className="px-1 py-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--accent-primary)] font-mono text-[11px]">
                    /bagla
                  </code>{' '}
                  yazıp hedef notu seçin.
                </p>
                <div className="flex flex-wrap items-center gap-2 mt-2.5">
                  {effectiveLocalId && (
                    <button
                      type="button"
                      onClick={() => onSelectNote(effectiveLocalId)}
                      className="min-h-[34px] px-3 py-1 rounded-[var(--radius-md)] text-[11px] font-semibold transition-colors hover:brightness-105 flex items-center gap-1"
                      style={{ backgroundColor: 'var(--accent-button)', color: 'var(--on-accent)' }}
                    >
                      <span>Notu aç</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onCreateNoteWithTitle('Yeni not')}
                    className="min-h-[34px] px-3 py-1 rounded-[var(--radius-md)] border text-[11px] font-semibold transition-colors hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-1"
                    style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Yeni not</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 3. FLOATING HUD ZOOM CONTROLS (Bottom-Left; hidden on mobile when node card open) */}
        <div
          className={`absolute bottom-4 left-4 z-20 items-center rounded-[var(--radius-md)] border ${
            selectedNode ? 'hidden sm:flex' : 'flex'
          }`}
          style={{
            backgroundColor: 'var(--chrome)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-subtle)',
          }}
        >
          <button
            onClick={() => {
              transformRef.current.zoom = Math.min(4.0, transformRef.current.zoom * 1.25);
              scheduleRenderRef.current?.();
            }}
            className="min-w-[40px] min-h-[40px] p-2 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition-colors flex items-center justify-center"
            title="Yakınlaştır"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              transformRef.current.zoom = Math.max(0.15, transformRef.current.zoom * 0.8);
              scheduleRenderRef.current?.();
            }}
            className="min-w-[40px] min-h-[40px] p-2 rounded-lg border-l border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition-colors flex items-center justify-center"
            title="Uzaklaştır"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            ref={zoomLabelRef}
            onClick={handleFitView}
            className="min-w-[52px] min-h-[40px] px-2.5 py-1.5 rounded-lg border-l border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] text-xs font-mono font-medium transition-colors flex items-center justify-center tabular-nums"
            title="Görünümü Ortala"
          >
            100%
          </button>
        </div>

        {/* 4. FLOATING TELEMETRY RADAR (Top-Right / When Stats Open) */}
        {isStatsOpen && (
          <div
            className="absolute top-3 right-3 z-20 w-72 max-w-[calc(100vw-24px)] rounded-lg border p-4"
            style={{
              backgroundColor: 'var(--chrome)',
              borderColor: 'var(--border-strong)',
              borderTopColor: 'var(--accent-primary)',
              borderTopWidth: '2px',
              boxShadow: 'var(--shadow-elevated)',
            }}
          >
            <div className="flex items-center justify-between border-b pb-2 mb-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[var(--accent-primary)]" />
                <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-primary)' }}>
                  Zihin Ağı Telemetrisi
                </h4>
              </div>
              <button
                onClick={() => setIsStatsOpen(false)}
                className="min-w-[40px] min-h-[40px] -mr-2 -my-1 flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                aria-label="Telemetriyi kapat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-center mb-3">
              <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-sidebar)' }}>
                <span className="text-[10px] text-[var(--text-muted)] block">Toplam Düğüm</span>
                <span className="text-base font-bold font-mono text-[var(--accent-primary)]">
                  {graphData.stats.totalNodes}
                </span>
              </div>
              <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-sidebar)' }}>
                <span className="text-[10px] text-[var(--text-muted)] block">Sinaptik Bağ</span>
                <span className="text-base font-bold font-mono text-[var(--accent-primary)]">
                  {graphData.stats.totalLinks}
                </span>
              </div>
              <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-sidebar)' }}>
                <span className="text-[10px] text-[var(--text-muted)] block">Ağ Yoğunluğu</span>
                <span className="text-base font-bold font-mono text-[var(--accent-primary)]">
                  %{graphData.stats.density}
                </span>
              </div>
              <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-sidebar)' }}>
                <span className="text-[10px] text-[var(--text-muted)] block">Yalnız Fikir</span>
                <span className="text-base font-bold font-mono text-[var(--text-primary)]">
                  {graphData.stats.totalOrphans}
                </span>
              </div>
            </div>

            <div className="p-2.5 rounded-lg border mb-2" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-sidebar)' }}>
              <span className="text-[10px] font-semibold text-[var(--text-muted)] block mb-0.5">
                EN MERKEZİ DÜŞÜNCE (GRAVİTE):
              </span>
              <span className="text-xs font-bold text-[var(--text-primary)] line-clamp-1">
                {graphData.stats.topConcept}
              </span>
            </div>

            <p className="text-[10px] text-[var(--text-muted)] leading-relaxed">
              Notlarınız birbirine bağlandıkça düğümler büyür ve sinaptik bağlantılar güçlenir.
            </p>
          </div>
        )}

        {/* 5. FLOATING PHYSICS & FILTERS DRAWER */}
        {isSettingsOpen && (
          <div
            className="absolute top-3 right-3 z-20 w-80 max-w-[calc(100vw-24px)] rounded-lg border p-4 max-h-[calc(100%-24px)] overflow-y-auto"
            style={{
              backgroundColor: 'var(--chrome)',
              borderColor: 'var(--border-strong)',
              borderTopColor: 'var(--accent-primary)',
              borderTopWidth: '2px',
              boxShadow: 'var(--shadow-elevated)',
            }}
          >
            <div className="flex items-center justify-between border-b pb-2 mb-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[var(--accent-primary)]" />
                <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-primary)' }}>
                  Ağ & Fizik Ayarları
                </h4>
              </div>
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="min-w-[40px] min-h-[40px] -mr-2 -my-1 flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                aria-label="Ayarları kapat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Actions (Moved from header for a calm toolbar) */}
            <div className="mb-4">
              <label className="text-[10.5px] font-bold uppercase tracking-wider block mb-1.5 text-[var(--text-muted)]">
                Görünüm Modu & Eylemler
              </label>
              <div className="grid grid-cols-2 gap-1.5 mb-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsLocalMode(false);
                    alphaRef.current = 1.0;
                    soundEngine.playActionChime('high');
                  }}
                  className={`min-h-[38px] px-2.5 rounded-[var(--radius-md)] border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    !isLocalMode
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Compass className="w-3.5 h-3.5 shrink-0" />
                  <span>Genel Ağ</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!localFocusId) {
                      const fallback =
                        selectedNode?.noteId || selectedNode?.id || activeNoteId || notes.find((n) => !n.isTrashed)?.id;
                      if (fallback) setLocalFocusId(fallback);
                    }
                    setIsLocalMode(true);
                    alphaRef.current = 1.0;
                    soundEngine.playActionChime('high');
                  }}
                  className={`min-h-[38px] px-2.5 rounded-[var(--radius-md)] border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    isLocalMode
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Yerel Ağ</span>
                </button>
              </div>

              {isLocalMode && (
                <div className="space-y-2 mb-2">
                  <PersonalSelect
                    value={effectiveLocalId || ''}
                    ariaLabel="Yerel ağ odak notu"
                    placeholder="Odak not seç..."
                    onChange={(value) => {
                      setLocalFocusId(value);
                      const targetNode = graphData.nodes.find(
                        (n) => n.noteId === value || n.id === value
                      );
                      if (targetNode) setSelectedNode(targetNode);
                      alphaRef.current = 1.0;
                    }}
                    options={notes
                      .filter((n) => !n.isTrashed)
                      .map((n) => ({ value: n.id, label: n.title }))}
                  />
                  <div className="grid grid-cols-3 gap-1">
                    {[1, 2, 3].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => {
                          setLocalHopDepth(d);
                          alphaRef.current = 1.0;
                        }}
                        className={`min-h-[34px] rounded-[var(--radius-md)] border text-[11px] font-semibold transition-colors ${
                          localHopDepth === d
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {d} Adım
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsPaused(!isPaused)}
                  className="min-h-[36px] px-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] text-[11px] font-medium flex items-center justify-center gap-1 transition-colors"
                  title={isPaused ? 'Fiziği Devam Ettir' : 'Fiziği Duraklat'}
                >
                  {isPaused ? <Play className="w-3.5 h-3.5 text-[var(--accent-primary)]" /> : <Pause className="w-3.5 h-3.5" />}
                  <span>{isPaused ? 'Oynat' : 'Duraklat'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleReshuffle}
                  className="min-h-[36px] px-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] text-[11px] font-medium flex items-center justify-center gap-1 transition-colors"
                  title="Yeniden Dağıt"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Dağıt</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsSettingsOpen(false);
                    setIsStatsOpen(true);
                  }}
                  className="min-h-[36px] px-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] text-[11px] font-medium flex items-center justify-center gap-1 transition-colors"
                  title="Ağ İstatistikleri"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>Özet</span>
                </button>
              </div>
            </div>

            {/* Renklendirme Modu */}
            <div className="mb-4">
              <label className="text-[10.5px] font-bold uppercase tracking-wider block mb-1.5 text-[var(--text-muted)]">
                Düğüm Renklendirme
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'folder', label: 'Klasöre Göre' },
                  { id: 'cluster', label: 'Fikir Kümesine Göre' },
                  { id: 'theme', label: 'Ana Temaya Göre' },
                ].map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setColorMode(m.id as any)}
                    className={`min-h-[40px] py-1.5 px-2 rounded-lg text-xs font-semibold border transition-colors ${
                      colorMode === m.id
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-light)] text-[var(--accent-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Klasör Filtresi */}
            <div className="mb-4">
              <label
                htmlFor="graph-folder-filter-select"
                className="text-[10.5px] font-bold uppercase tracking-wider block mb-1.5 text-[var(--text-muted)]"
              >
                Klasöre Göre Odaklan
              </label>
              <PersonalSelect
                id="graph-folder-filter-select"
                ariaLabel="Klasöre göre odaklan"
                value={selectedFolderId || ''}
                onChange={(value) => {
                  setSelectedFolderId(value || null);
                  alphaRef.current = 1.0;
                }}
                options={[
                  {
                    value: '',
                    label: `Tüm Klasörler (${notes.filter((n) => !n.isTrashed).length} Not)`,
                  },
                  ...folders.map((f) => ({ value: f.id, label: f.name })),
                ]}
              />
            </div>

            {/* Düğüm Görünürlük Seçenekleri */}
            <div className="space-y-1.5 mb-4">
              <label className="text-[10.5px] font-bold uppercase tracking-wider block mb-1 text-[var(--text-muted)]">
                Görünüm Filtreleri
              </label>
              <label htmlFor="graph-orphans-checkbox" className="min-h-[40px] flex items-center justify-between px-2.5 py-2 rounded-lg border text-xs cursor-pointer bg-[var(--bg-sidebar)] hover:bg-[var(--bg-hover)]" style={{ borderColor: 'var(--border-subtle)' }}>
                <span className="text-[var(--text-primary)] font-medium">Bağlantısız (Yalnız) Düğümler</span>
                <input
                  id="graph-orphans-checkbox"
                  name="showOrphans"
                  type="checkbox"
                  checked={showOrphans}
                  onChange={(e) => {
                    setShowOrphans(e.target.checked);
                    alphaRef.current = 1.0;
                  }}
                  className="w-4 h-4 accent-[var(--accent-primary)]"
                />
              </label>
              <label htmlFor="graph-ghosts-checkbox" className="min-h-[40px] flex items-center justify-between px-2.5 py-2 rounded-lg border text-xs cursor-pointer bg-[var(--bg-sidebar)] hover:bg-[var(--bg-hover)]" style={{ borderColor: 'var(--border-subtle)' }}>
                <span className="text-[var(--text-primary)] font-medium">Gelecek (Yazılmamış) Notlar</span>
                <input
                  id="graph-ghosts-checkbox"
                  name="showGhosts"
                  type="checkbox"
                  checked={showGhosts}
                  onChange={(e) => {
                    setShowGhosts(e.target.checked);
                    alphaRef.current = 1.0;
                  }}
                  className="w-4 h-4 accent-[var(--accent-primary)]"
                />
              </label>
              <label htmlFor="graph-tags-checkbox" className="min-h-[40px] flex items-center justify-between px-2.5 py-2 rounded-lg border text-xs cursor-pointer bg-[var(--bg-sidebar)] hover:bg-[var(--bg-hover)]" style={{ borderColor: 'var(--border-subtle)' }}>
                <span className="text-[var(--text-primary)] font-medium">Etiketleri Düğüm Olarak Göster</span>
                <input
                  id="graph-tags-checkbox"
                  name="showTagsAsNodes"
                  type="checkbox"
                  checked={showTagsAsNodes}
                  onChange={(e) => {
                    setShowTagsAsNodes(e.target.checked);
                    alphaRef.current = 1.0;
                  }}
                  className="w-4 h-4 accent-[var(--accent-primary)]"
                />
              </label>
            </div>

            {/* Organik Fizik Sürgüleri */}
            <div className="space-y-3 pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <label className="text-[10.5px] font-bold uppercase tracking-wider block text-[var(--text-muted)]">
                Organik Sinaps Fiziği
              </label>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label htmlFor="graph-repulsion-slider" className="text-[var(--text-secondary)]">Düğüm İtme Gücü</label>
                  <span className="font-mono text-[var(--text-muted)]">{simParams.repulsion}</span>
                </div>
                <input
                  id="graph-repulsion-slider"
                  name="repulsion"
                  aria-label="Düğüm İtme Gücü"
                  type="range"
                  min="60"
                  max="500"
                  value={simParams.repulsion}
                  onChange={(e) => {
                    setSimParams((p) => ({ ...p, repulsion: Number(e.target.value) }));
                    alphaRef.current = 0.5;
                  }}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label htmlFor="graph-link-distance-slider" className="text-[var(--text-secondary)]">Bağlantı Mesafesi</label>
                  <span className="font-mono text-[var(--text-muted)]">{simParams.linkDistance}px</span>
                </div>
                <input
                  id="graph-link-distance-slider"
                  name="linkDistance"
                  aria-label="Bağlantı Mesafesi"
                  type="range"
                  min="40"
                  max="180"
                  value={simParams.linkDistance}
                  onChange={(e) => {
                    setSimParams((p) => ({ ...p, linkDistance: Number(e.target.value) }));
                    alphaRef.current = 0.5;
                  }}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label htmlFor="graph-gravity-slider" className="text-[var(--text-secondary)]">Merkez Çekim Gravitesi</label>
                  <span className="font-mono text-[var(--text-muted)]">{simParams.gravity}</span>
                </div>
                <input
                  id="graph-gravity-slider"
                  name="gravity"
                  aria-label="Merkez Çekim Gravitesi"
                  type="range"
                  min="0.01"
                  max="0.15"
                  step="0.01"
                  value={simParams.gravity}
                  onChange={(e) => {
                    setSimParams((p) => ({ ...p, gravity: Number(e.target.value) }));
                    alphaRef.current = 0.5;
                  }}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label htmlFor="graph-pulse-speed-slider" className="text-[var(--text-secondary)]">Sinaptik Kıvılcım Hızı</label>
                  <span className="font-mono text-[var(--text-muted)]">{simParams.pulseSpeed}x</span>
                </div>
                <input
                  id="graph-pulse-speed-slider"
                  name="pulseSpeed"
                  aria-label="Sinaptik Kıvılcım Hızı"
                  type="range"
                  min="0.4"
                  max="3.0"
                  step="0.2"
                  value={simParams.pulseSpeed}
                  onChange={(e) => {
                    setSimParams((p) => ({ ...p, pulseSpeed: Number(e.target.value) }));
                  }}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </div>
            </div>
          </div>
        )}

        {/* 6. NODE SUMMARY CARD (Responsive: Bottom sheet on mobile, floating card on desktop) */}
        {selectedNode && (
          <div
            className="absolute inset-x-3 bottom-3 sm:inset-x-auto sm:bottom-4 sm:right-4 z-25 sm:w-80 rounded-[var(--radius-lg)] border p-3.5 select-text max-h-[55vh] overflow-y-auto"
            style={{
              backgroundColor: 'var(--chrome)',
              borderColor: 'var(--border-strong)',
              borderTopColor: 'var(--accent-primary)',
              borderTopWidth: '2px',
              boxShadow: 'var(--shadow-elevated)',
            }}
          >
            {/* Header: Düşünce Kimliği & Hızlı Eylem */}
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                  <span
                    className="w-2 h-2 rounded-lg shrink-0"
                    style={{ backgroundColor: colorMode === 'theme' ? themeConfig.accentPrimary : selectedNode.color }}
                  />
                  <span className="text-[10px] font-semibold text-[var(--text-muted)] truncate">
                    {selectedNode.folderName || (selectedNode.isGhost ? 'Gelecek Fikir' : 'Genel')}
                  </span>
                  {selectedNode.tags.slice(0, 2).map((t) => (
                    <span
                      key={t}
                      className="text-[9.5px] px-1.5 py-0.5 rounded-lg font-medium border"
                      style={{
                        backgroundColor: 'var(--bg-sidebar)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--accent-primary)',
                      }}
                    >
                      #{t}
                    </span>
                  ))}
                </div>
                <h3
                  className="text-sm font-bold text-[var(--text-primary)] leading-snug line-clamp-2"
                  style={{ fontFamily: themeConfig.fontFamily }}
                >
                  {selectedNode.title}
                </h3>
                <div className="flex items-center gap-1.5 mt-1 text-[10px] text-[var(--text-muted)] font-mono">
                  <span className="uppercase tracking-wider text-[var(--accent-primary)]">
                    {selectedNode.isGhost ? 'Gelecek Fikir' : selectedNode.isTag ? 'Etiket' : getEntityLabel(selectedNode.entityKind || 'note')}
                  </span>
                  <span className="opacity-50">•</span>
                  {(!selectedNode.entityKind || selectedNode.entityKind === 'note') && !selectedNode.isGhost && !selectedNode.isTag && (
                    <>
                      <span>{selectedNode.wordCount} kelime</span>
                      <span className="opacity-50">•</span>
                    </>
                  )}
                  <span>{selectedNode.degree} bağ</span>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {selectedNode.noteId && (
                  <button
                    onClick={() => onSelectNote(selectedNode.noteId!)}
                    className="min-w-[40px] min-h-[40px] p-1.5 rounded-lg text-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors flex items-center justify-center"
                    title="Notu Aç (Enter)"
                  >
                    <ArrowUpRight className="w-4 h-4" />
                  </button>
                )}
                <button
                  onClick={() => setSelectedNode(null)}
                  className="min-w-[40px] min-h-[40px] p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors flex items-center justify-center"
                  title="Kapat (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {selectedNode.contentSnippet && (
              <div
                className="border-l-2 pl-2.5 my-2.5 text-[11px] leading-relaxed text-[var(--text-secondary)] italic line-clamp-3"
                style={{ borderColor: 'var(--accent-primary)' }}
              >
                "{selectedNode.contentSnippet}"
              </div>
            )}

            {/* İkinci Beyin Sinapsları */}
            <div className="my-2.5">
              <div
                className="flex rounded-lg border text-[10px] mb-2 font-medium"
                style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
              >
                <button
                  onClick={() => setConnectionTab('incoming')}
                  className={`flex-1 min-h-[38px] py-1.5 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
                    connectionTab === 'incoming'
                      ? 'bg-[var(--accent-light)] font-bold text-[var(--accent-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span>← Bağlananlar</span>
                  <span className="font-mono text-[9px] px-1 rounded-lg border opacity-80" style={{ borderColor: 'var(--border-subtle)' }}>
                    {selectedConnections.incoming.length}
                  </span>
                </button>
                <button
                  onClick={() => setConnectionTab('outgoing')}
                  className={`flex-1 min-h-[38px] py-1.5 px-2 rounded-lg border-l border-[var(--border-subtle)] flex items-center justify-center gap-1.5 transition-colors ${
                    connectionTab === 'outgoing'
                      ? 'bg-[var(--accent-light)] font-bold text-[var(--accent-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span>→ Bahsedilenler</span>
                  <span className="font-mono text-[9px] px-1 rounded-lg border opacity-80" style={{ borderColor: 'var(--border-subtle)' }}>
                    {selectedConnections.outgoing.length}
                  </span>
                </button>
              </div>

              {/* Tıklanabilir Düşünce Bağları */}
              <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto pr-0.5">
                {(connectionTab === 'incoming' ? selectedConnections.incoming : selectedConnections.outgoing).map((target) => (
                  <button
                    key={target.id}
                    onClick={() => {
                      setSelectedNode(target);
                      if (theme === 'kitty') soundEngine.playCuteChime();
                      else soundEngine.playActionChime('high');
                    }}
                    className="min-h-[32px] text-[10px] px-2 py-1 rounded-lg border transition-colors hover:bg-[var(--bg-hover)] flex items-center gap-1.5 truncate max-w-[170px]"
                    style={{
                      backgroundColor: 'var(--bg-sidebar)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                    title={`"${target.title}" düğümüne odaklan`}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-lg shrink-0"
                      style={{ backgroundColor: colorMode === 'theme' ? themeConfig.accentPrimary : target.color }}
                    />
                    <span className="truncate font-medium">{target.title}</span>
                  </button>
                ))}

                {(connectionTab === 'incoming' ? selectedConnections.incoming : selectedConnections.outgoing).length === 0 && (
                  <div className="w-full text-center py-2 text-[10px] text-[var(--text-muted)] italic">
                    {connectionTab === 'incoming'
                      ? 'Bu düşünceye henüz başka bir nottan köprü kurulmamış.'
                      : 'Bu düşünce başka bir nota köprü içermiyor.'}
                  </div>
                )}
              </div>
            </div>

            {/* İkinci Beyin Komuta Butonları */}
            <div className="flex items-center gap-1.5 pt-2 border-t mt-1" style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                onClick={() => {
                  const targetId = selectedNode.noteId || selectedNode.id;
                  setLocalFocusId(targetId);
                  setIsLocalMode(true);
                  alphaRef.current = 1.0;
                  soundEngine.playActionChime('high');
                }}
                className={`flex-1 min-h-[40px] py-1.5 px-2 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  isLocalMode && selectedNode.hopDistance === 0
                    ? 'bg-[var(--accent-light)] border-[var(--accent-primary)] text-[var(--accent-primary)] font-bold'
                    : 'bg-[var(--bg-sidebar)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                style={{ borderColor: isLocalMode && selectedNode.hopDistance === 0 ? 'var(--accent-primary)' : 'var(--border-subtle)' }}
                title="Bu düşünceyi merkez alarak yerel sinir ağını keşfet"
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                <span>
                  {isLocalMode && selectedNode.hopDistance === 0
                    ? 'Merkezdesiniz'
                    : isLocalMode
                    ? 'Merkez Yap'
                    : 'Yerel Ağı Gör'}
                </span>
              </button>

              {selectedNode.isGhost ? (
                <button
                  onClick={() => {
                    onCreateNoteWithTitle(selectedNode.title);
                    soundEngine.playTaskComplete();
                  }}
                  className="flex-1 min-h-[40px] py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors hover:brightness-105"
                  style={{ backgroundColor: 'var(--accent-button)', color: 'var(--on-accent)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Fikri Not Yap</span>
                </button>
              ) : selectedNode.noteId ? (
                <>
                  {onOpenCreateLink && (
                    <button
                      type="button"
                      onClick={() => onOpenCreateLink(selectedNode.noteId!)}
                      className="min-h-[40px] py-1.5 px-2.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1 transition-colors hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
                      style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-sidebar)' }}
                      title="Bu çalışmanın bağlantılarını yönet"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Bağla</span>
                    </button>
                  )}
                  <button
                    onClick={() => {
                      onSelectNote(selectedNode.noteId!);
                      soundEngine.playActionChime('high');
                    }}
                    className="flex-1 min-h-[40px] py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors hover:brightness-105"
                    style={{ backgroundColor: 'var(--accent-button)', color: 'var(--on-accent)' }}
                    title="Çalışmayı aç (Enter)"
                  >
                    <span>{getEntityOpenLabel(selectedNode.entityKind || 'note')}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
