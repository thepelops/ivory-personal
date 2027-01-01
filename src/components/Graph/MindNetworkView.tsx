import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import type { Note, Folder, ThemeType, ThemeMode } from '../../types/note';
import {
  buildGraph,
  stepSimulation,
  type GraphNode,
  type GraphLink,
  type GraphFilterOptions,
  type SimulationParams,
} from '../../utils/graphEngine';
import {
  getPersonalGraphTheme,
  drawGraphBackground,
  drawGraphLinks,
  drawGraphNode,
} from './graphThemes';
import { soundEngine } from '../../utils/soundEngine';
import {
  Network,
  List,
  Sliders,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
  Maximize2,
  RotateCcw,
  Compass,
  ArrowUpRight,
  ArrowRight,
  Sparkles,
  Activity,
  X,
  Play,
  Pause,
  Plus,
  PanelLeft,
  Link2,
  Unlink,
  Lock,
  Pencil,
  Trash2,
} from 'lucide-react';
import {
  getEntityDisplayTitle,
  getEntityKind,
  getEntityLabel,
  getEntityOpenLabel,
  getEntitySnippet,
  type EntityKind,
} from '../../personal/entityMeta';
import { PersonalSelect, EntityCombobox, type EntityComboboxOption } from '../PersonalSelect';
import { ChipFilterGroup, SearchInput, SegmentedControl } from '../../personal/ui/Primitives';
import { EmptyState } from '../../personal/ui/EmptyState';
import { IvoryGlyph } from '../../personal/icons/IvoryGlyphs';
import { IvoryEmptyIcon } from '../../personal/icons/IvoryEmptyIcons';
import { pushBackLayer } from '../../personal/backLayerStack';
import './mind-network.css';

export type NetworkViewMode = 'network' | 'list';
export type NetworkEntityFilter = 'all' | EntityKind;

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
  onToggleLink?: (sourceId: string, targetId: string) => void;
  onRenameNote?: (noteId: string) => void;
  onDeleteNote?: (noteId: string) => void;
  onMoveNoteToFolder?: (noteId: string, folderId: string | null) => void;
}

function EntityIcon({ kind, size = 15, accent = true }: { kind?: EntityKind; size?: number; accent?: boolean }) {
  return <IvoryGlyph kind={kind || 'note'} size={size} accent={accent} />;
}

function NodeKindBadge({ node, compact = false }: { node: GraphNode; compact?: boolean }) {
  if (node.isGhost) {
    return (
      <span
        className={`mnv-kind-badge is-ghost${compact ? ' is-compact' : ''}`}
        title="Oluşturulmamış"
        aria-label={compact ? 'Oluşturulmamış' : undefined}
      >
        <Sparkles size={13} aria-hidden="true" />
        {!compact && <span>Oluşturulmamış</span>}
      </span>
    );
  }
  if (node.isTag) {
    return (
      <span
        className={`mnv-kind-badge is-tag${compact ? ' is-compact' : ''}`}
        title="Etiket"
        aria-label={compact ? 'Etiket' : undefined}
      >
        <IvoryGlyph kind="tag" size={15} accent />
        {!compact && <span>Etiket</span>}
      </span>
    );
  }
  const kind: EntityKind = node.entityKind || 'note';
  const label = getEntityLabel(kind);
  return (
    <span
      className={`mnv-kind-badge is-${kind}${compact ? ' is-compact' : ''}`}
      title={label}
      aria-label={compact ? label : undefined}
    >
      <IvoryGlyph kind={kind} size={15} accent />
      {!compact && <span>{label}</span>}
    </span>
  );
}

function matchesEntityFilter(node: GraphNode, filter: NetworkEntityFilter): boolean {
  if (filter === 'all') return true;
  if (node.isGhost || node.isTag) return false;
  return (node.entityKind || 'note') === filter;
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
  onToggleLink,
  onRenameNote,
  onDeleteNote,
  onMoveNoteToFolder,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Dual-mode view state (Liste / Zihin Ağı) & entity kind filter
  const [viewMode, setViewMode] = useState<NetworkViewMode>('network');
  const [entityFilter, setEntityFilter] = useState<NetworkEntityFilter>('all');
  const [dismissEmptyBanner, setDismissEmptyBanner] = useState(false);

  // Quick-connect state (Liste view)
  const [quickSourceId, setQuickSourceId] = useState('');
  const [quickTargetId, setQuickTargetId] = useState('');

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
    personalTheme ? 'theme' : 'folder',
  );

  // UI Drawers & Overlays
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isStatsOpen, setIsStatsOpen] = useState(false);
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [hoveredNode, setHoveredNode] = useState<GraphNode | null>(null);
  const [isPaused, setIsPaused] = useState(false);

  const [resolvedColorMode, setResolvedColorMode] = useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' && document.documentElement.dataset.colorMode === 'light' ? 'light' : 'dark',
  );
  const [resolvedAccent, setResolvedAccent] = useState<string>(() =>
    typeof document !== 'undefined' ? document.documentElement.dataset.accent || 'lavender' : 'lavender',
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

  useEffect(() => {
    if (activeNoteId) {
      setLocalFocusId(activeNoteId);
    }
  }, [activeNoteId]);

  const activeItems = useMemo(
    () => notes.filter((n) => !n.isTrashed && n.kind !== 'notebook-page'),
    [notes],
  );

  // Live entity counts for ChipFilterGroup
  const kindCounts = useMemo(() => {
    const counts = { all: activeItems.length, note: 0, notebook: 0, canvas: 0, pdf: 0 };
    activeItems.forEach((item) => {
      counts[getEntityKind(item)] += 1;
    });
    return counts;
  }, [activeItems]);

  const comboboxOptions = useMemo<EntityComboboxOption[]>(
    () =>
      activeItems
        .slice()
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((item) => {
          const kind = getEntityKind(item);
          const label = getEntityLabel(kind);
          return {
            value: item.id,
            label: getEntityDisplayTitle(item),
            icon: <EntityIcon kind={kind} size={15} accent />,
            badge: label,
            meta: getEntitySnippet(item),
            keywords: `${label} ${item.tags?.join(' ') ?? ''}`,
          };
        }),
    [activeItems],
  );

  const effectiveLocalId = useMemo(() => {
    if (localFocusId) return localFocusId;
    if (activeNoteId) return activeNoteId;
    return activeItems[0]?.id || null;
  }, [localFocusId, activeNoteId, activeItems]);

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

  // Live render refs
  const hoveredNodeRef = useRef<GraphNode | null>(hoveredNode);
  const selectedNodeRef = useRef<GraphNode | null>(selectedNode);
  const searchQueryRef = useRef(searchQuery);
  const entityFilterRef = useRef(entityFilter);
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
    entityFilterRef.current = entityFilter;
    scheduleRenderRef.current?.();
  }, [entityFilter]);

  useEffect(() => {
    simParamsRef.current = simParams;
    scheduleRenderRef.current?.();
  }, [simParams]);

  useEffect(() => {
    colorModeRef.current = colorMode;
    scheduleRenderRef.current?.();
  }, [colorMode]);

  const themeConfig = useMemo(
    () => getPersonalGraphTheme(personalTheme ?? 'monochrome', resolvedColorMode),
    [personalTheme, theme, themeMode, resolvedColorMode, resolvedAccent],
  );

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
    ],
  );

  const graphData = useMemo(() => {
    return buildGraph(notes, folders, filterOptions);
  }, [notes, folders, filterOptions]);

  // Reset empty banner dismissal if links become 0 again
  useEffect(() => {
    if (graphData.links.length > 0 && dismissEmptyBanner) {
      setDismissEmptyBanner(false);
    }
  }, [graphData.links.length, dismissEmptyBanner]);

  // Keep live node/link arrays for mutable simulation loop
  const nodesRef = useRef<GraphNode[]>([]);
  const linksRef = useRef<GraphLink[]>([]);

  useEffect(() => {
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
      const focalNode = graphData.nodes.find((n) => n.hopDistance === 0);
      if (focalNode) {
        focalNode.x = 0;
        focalNode.y = 0;
        focalNode.vx = 0;
        focalNode.vy = 0;
        focalNode.pinned = true;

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
      graphData.nodes.forEach((n) => {
        if (n.pinned && n !== draggedNodeRef.current) {
          n.pinned = false;
        }
      });
    }

    nodesRef.current = graphData.nodes;
    linksRef.current = graphData.links;
    alphaRef.current = 1.0;
    scheduleRenderRef.current?.();
  }, [graphData, isLocalMode]);

  // Keep selectedNode refreshed when graph rebuilds (e.g., after unlink/link)
  useEffect(() => {
    setSelectedNode((prev) => {
      if (!prev) return null;
      return graphData.nodes.find((n) => n.id === prev.id) || null;
    });
  }, [graphData.nodes]);

  const handleFitView = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || nodesRef.current.length === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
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

  useEffect(() => {
    if (viewMode !== 'network') return;
    const t = setTimeout(() => handleFitView(), 120);
    return () => clearTimeout(t);
  }, [handleFitView, isLocalMode, effectiveLocalId, localHopDepth, viewMode]);

  useEffect(() => {
    if (isLocalMode && effectiveLocalId) {
      const focal = graphData.nodes.find((n) => n.hopDistance === 0);
      if (focal) {
        setSelectedNode(focal);
      }
    }
  }, [isLocalMode, effectiveLocalId, graphData.nodes]);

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
      alphaRef.current = 0.7;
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

    current.panX = mouseX - (mouseX - current.panX) * (nextZoom / current.zoom);
    current.panY = mouseY - (mouseY - current.panY) * (nextZoom / current.zoom);
    current.zoom = nextZoom;
    scheduleRenderRef.current?.();
  };

  // Main Animation & Rendering Loop (runs only in Zihin Ağı mode)
  useEffect(() => {
    if (viewMode !== 'network') return;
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

      let isSettled = alphaRef.current <= 0.001;
      if (!isPaused && alphaRef.current > 0.001) {
        const stepResult = stepSimulation(nodesRef.current, linksRef.current, currentSimParams, alphaRef.current);
        isSettled = stepResult.isSettled;
        const coolFactor = nodesRef.current.length > 120 ? 0.965 : 0.988;
        alphaRef.current = isSettled ? 0 : alphaRef.current * coolFactor;
      } else if (!isPaused) {
        linksRef.current.forEach((l) => {
          l.pulses.forEach((p) => {
            p.progress = (p.progress + p.speed * currentSimParams.pulseSpeed) % 1;
          });
        });
      }

      const { panX, panY, zoom } = transformRef.current;

      drawGraphBackground(ctx, w, h, panX, panY, zoom, themeConfig);

      ctx.save();
      ctx.translate(panX, panY);
      ctx.scale(zoom, zoom);

      const activeHoverId = hoveredNodeRef.current?.id ?? null;
      const activeSelectId = selectedNodeRef.current?.id ?? null;

      drawGraphLinks(ctx, linksRef.current, activeHoverId, activeSelectId, themeConfig, zoom);

      // Build O(1) neighbor set once per frame when hovering or selecting a node
      const pivotId = activeHoverId || activeSelectId;
      let pivotNeighbors: Set<string> | null = null;
      if (pivotId) {
        pivotNeighbors = new Set<string>();
        const links = linksRef.current;
        for (let i = 0; i < links.length; i++) {
          const l = links[i];
          if (l.source === pivotId) pivotNeighbors.add(l.target);
          else if (l.target === pivotId) pivotNeighbors.add(l.source);
        }
      }

      const sq = searchQueryRef.current.toLocaleLowerCase('tr').trim();
      const activeEntityFilter = entityFilterRef.current;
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

        if (!matchesEntityFilter(n, activeEntityFilter)) {
          isDimmed = true;
        } else if (sq) {
          isDimmed =
            !n.title.toLocaleLowerCase('tr').includes(sq) &&
            !n.tags.some((t) => t.toLocaleLowerCase('tr').includes(sq));
        } else if (pivotId && pivotNeighbors) {
          isDimmed = n.id !== pivotId && !pivotNeighbors.has(n.id);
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
      ctx.restore();

      const hasActivePulses =
        currentSimParams.pulseSpeed > 0 && linksRef.current.some((l) => l.pulses.length > 0);
      if (!isPaused && (!isSettled || hasActivePulses)) {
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
  }, [theme, themeConfig, isPaused, viewMode]);

  // Selected Node's Connected Incoming & Outgoing Links (with link metadata)
  const selectedConnections = useMemo(() => {
    if (!selectedNode) {
      return {
        incoming: [] as Array<{ link: GraphLink; node: GraphNode }>,
        outgoing: [] as Array<{ link: GraphLink; node: GraphNode }>,
      };
    }
    const incoming: Array<{ link: GraphLink; node: GraphNode }> = [];
    const outgoing: Array<{ link: GraphLink; node: GraphNode }> = [];

    graphData.links.forEach((l) => {
      if (l.target === selectedNode.id && l.sourceNode) {
        incoming.push({ link: l, node: l.sourceNode });
      }
      if (l.source === selectedNode.id && l.targetNode) {
        outgoing.push({ link: l, node: l.targetNode });
      }
    });

    return { incoming, outgoing };
  }, [selectedNode, graphData.links]);

  // Filtered list rows for Liste view
  const filteredListLinks = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr');
    return graphData.links.filter((link) => {
      const s = link.sourceNode;
      const t = link.targetNode;
      if (!s || !t) return false;
      if (entityFilter !== 'all' && !matchesEntityFilter(s, entityFilter) && !matchesEntityFilter(t, entityFilter)) {
        return false;
      }
      if (!q) return true;
      const sKind = s.entityKind ? getEntityLabel(s.entityKind) : '';
      const tKind = t.entityKind ? getEntityLabel(t.entityKind) : '';
      const hay = `${s.title} ${t.title} ${sKind} ${tKind}`.toLocaleLowerCase('tr');
      return hay.includes(q);
    });
  }, [graphData.links, searchQuery, entityFilter]);

  const handleUnlink = (link: GraphLink) => {
    if (link.type !== 'manual') return;
    const sourceId = link.sourceNode?.noteId;
    const targetId = link.targetNode?.noteId;
    if (!sourceId || !targetId) return;
    if (onToggleLink) {
      onToggleLink(sourceId, targetId);
    } else if (onOpenCreateLink) {
      onOpenCreateLink(sourceId);
    }
  };

  const handleQuickConnect = () => {
    if (!quickSourceId || !quickTargetId || quickSourceId === quickTargetId) return;
    if (onToggleLink) {
      onToggleLink(quickSourceId, quickTargetId);
      setQuickTargetId('');
    } else if (onOpenCreateLink) {
      onOpenCreateLink(quickSourceId);
    }
  };

  const handlePrimaryCreateLink = () => {
    if (onOpenCreateLink) {
      onOpenCreateLink(selectedNode?.noteId || effectiveLocalId || null);
    } else {
      setViewMode('list');
    }
  };

  // Register mobile filter bottom sheet on back-layer stack (Android back + Escape)
  useEffect(() => {
    if (!isMobileFilterOpen) return;
    return pushBackLayer(() => setIsMobileFilterOpen(false), 'graph-mobile-filters');
  }, [isMobileFilterOpen]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isMobileFilterOpen) setIsMobileFilterOpen(false);
        else if (selectedNode) setSelectedNode(null);
        else if (isSettingsOpen) setIsSettingsOpen(false);
        else if (isStatsOpen) setIsStatsOpen(false);
      } else if (e.key === 'Enter' && viewMode === 'network' && selectedNode?.noteId) {
        onSelectNote(selectedNode.noteId);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileFilterOpen, selectedNode, isSettingsOpen, isStatsOpen, onSelectNote, viewMode]);

  const activeFilterCount =
    (searchQuery.trim() ? 1 : 0) +
    (entityFilter !== 'all' ? 1 : 0) +
    (viewMode === 'network' && !showOrphans ? 1 : 0);

  const handleResetMobileFilters = () => {
    setSearchQuery('');
    setEntityFilter('all');
    if (viewMode === 'network' && !showOrphans) {
      setShowOrphans(true);
      alphaRef.current = 1.0;
    }
  };

  const hasAnyItems = activeItems.length > 0;
  const hasAnyLinks = graphData.links.length > 0;
  const isEmptyOverlayVisible = !graphData.nodes.length || (!hasAnyLinks && !dismissEmptyBanner);

  return (
    <div className="studio-graph mnv-root">
      {/* 1. TOP HEADER BAR */}
      <header className="mnv-header">
        <div className="mnv-header-left">
          {!isSidebarOpen && (
            <button
              type="button"
              onClick={onToggleSidebar}
              className="mnv-btn mnv-btn-icon"
              title="Menüyü Aç (Ctrl+B)"
              aria-label="Menüyü Aç"
            >
              <PanelLeft size={16} strokeWidth={1.8} />
            </button>
          )}
          <div className="mnv-title-group">
            <div className="mnv-title-row">
              <h1 className="mnv-title">Bağlantılar</h1>
            </div>
            <p className="mnv-stats tabular-nums">
              {graphData.stats.totalNodes} düğüm · {graphData.stats.totalLinks} bağlantı
            </p>
          </div>
        </div>

        <div className="mnv-header-center">
          <SegmentedControl<NetworkViewMode>
            size="sm"
            className="mnv-view-segmented"
            ariaLabel="Bağlantılar görünüm modu"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: 'list', label: 'Liste', icon: <List size={14} /> },
              { value: 'network', label: 'Zihin Ağı', icon: <Network size={14} /> },
            ]}
          />
        </div>

        <div className="mnv-header-actions">
          {viewMode === 'network' && (
            <>
              <button
                type="button"
                onClick={handleFitView}
                className="mnv-btn mnv-btn-icon hidden sm:inline-flex mnv-desktop-only"
                title="Görünümü Sığdır"
                aria-label="Görünümü Sığdır"
              >
                <Maximize2 size={15} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsStatsOpen(false);
                  setIsSettingsOpen((open) => !open);
                }}
                className={`mnv-btn mnv-desktop-only${isSettingsOpen ? ' mnv-btn-active' : ''}`}
                title="Görünüm ve Ağ Ayarları"
                aria-label="Görünüm ve Ağ Ayarları"
                aria-expanded={isSettingsOpen}
              >
                <Sliders size={15} strokeWidth={1.8} />
                <span className="hidden lg:inline">Ayarlar</span>
              </button>
            </>
          )}

          {onOpenCreateLink && (
            <button
              type="button"
              onClick={handlePrimaryCreateLink}
              className="personal-btn-primary mnv-create-link-btn"
              title="İki çalışma arasında bağlantı kur"
              aria-label="Bağlantı kur"
            >
              <Plus size={15} strokeWidth={2} className="mnv-show-mobile" aria-hidden="true" />
              <Link2 size={14} strokeWidth={1.9} className="mnv-hide-mobile" aria-hidden="true" />
              <span className="mnv-hide-mobile">Bağlantı kur</span>
              <span className="mnv-show-mobile">Bağla</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsMobileFilterOpen(true)}
            className={`mnv-btn mnv-btn-icon mnv-mobile-filter-trigger${activeFilterCount > 0 ? ' is-filtered' : ''}`}
            title="Filtreler"
            aria-label={activeFilterCount > 0 ? `Filtreler (${activeFilterCount} aktif)` : 'Filtreler'}
            aria-expanded={isMobileFilterOpen}
            aria-haspopup="dialog"
          >
            <SlidersHorizontal size={16} strokeWidth={1.85} aria-hidden="true" />
            {activeFilterCount > 0 && (
              <span className="mnv-mobile-filter-badge tabular-nums" aria-hidden="true">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Mobile Filter Bottom Sheet (<= 767px) */}
      {isMobileFilterOpen && (
        <div
          className="mnv-mobile-filter-backdrop"
          role="presentation"
          onClick={() => setIsMobileFilterOpen(false)}
        >
          <section
            className="mnv-mobile-filter-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Arama ve filtreler"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mnv-mobile-filter-handle" aria-hidden="true" />
            <div className="mnv-mobile-filter-head">
              <div className="mnv-mobile-filter-title-wrap">
                <h2 className="mnv-mobile-filter-title">Filtreler</h2>
                {activeFilterCount > 0 && (
                  <span className="mnv-mobile-filter-count">{activeFilterCount} aktif</span>
                )}
              </div>
              <div className="mnv-mobile-filter-head-actions">
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    className="mnv-mobile-filter-reset"
                    onClick={handleResetMobileFilters}
                  >
                    Temizle
                  </button>
                )}
                <button
                  type="button"
                  className="mnv-btn mnv-btn-icon mnv-btn-ghost mnv-mobile-close-btn"
                  onClick={() => setIsMobileFilterOpen(false)}
                  aria-label="Filtreleri kapat"
                >
                  <X size={18} strokeWidth={1.9} />
                </button>
              </div>
            </div>

            <div className="mnv-mobile-filter-body">
              <div className="mnv-mobile-filter-section">
                <span className="mnv-mobile-filter-label">Ara</span>
                <SearchInput
                  value={searchQuery}
                  onChange={setSearchQuery}
                  placeholder="Çalışma veya etiket ara…"
                  ariaLabel="Çalışma veya etiket ara"
                />
              </div>

              <div className="mnv-mobile-filter-section">
                <span className="mnv-mobile-filter-label">Çalışma türü</span>
                <div className="mnv-mobile-chip-surface">
                  <ChipFilterGroup<NetworkEntityFilter>
                    ariaLabel="Çalışma türü filtresi"
                    value={entityFilter}
                    onChange={setEntityFilter}
                    options={[
                      { value: 'all', label: 'Tümü', count: kindCounts.all },
                      { value: 'note', label: 'Not', count: kindCounts.note, icon: <IvoryGlyph kind="note" size={14} /> },
                      { value: 'notebook', label: 'Defter', count: kindCounts.notebook, icon: <IvoryGlyph kind="notebook" size={14} /> },
                      { value: 'canvas', label: 'Tuval', count: kindCounts.canvas, icon: <IvoryGlyph kind="canvas" size={14} /> },
                      { value: 'pdf', label: 'PDF', count: kindCounts.pdf, icon: <IvoryGlyph kind="pdf" size={14} /> },
                    ]}
                  />
                </div>
              </div>

              {viewMode === 'network' && (
                <>
                  <div className="mnv-mobile-filter-section">
                    <span className="mnv-mobile-filter-label">Bağlantı kapsamı</span>
                    <div
                      className="mnv-mobile-scope-pill"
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
                        className={`mnv-mobile-scope-btn${showOrphans ? ' is-active' : ''}`}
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
                        className={`mnv-mobile-scope-btn${!showOrphans ? ' is-active' : ''}`}
                      >
                        Bağlantılılar
                      </button>
                    </div>
                  </div>

                  <div className="mnv-mobile-filter-section">
                    <span className="mnv-mobile-filter-label">Görünüm araçları</span>
                    <div className="mnv-mobile-tools-row">
                      <button
                        type="button"
                        className="mnv-mobile-tool-btn"
                        onClick={() => {
                          handleFitView();
                          setIsMobileFilterOpen(false);
                        }}
                      >
                        <Maximize2 size={15} strokeWidth={1.85} aria-hidden="true" />
                        <span>Görünümü Sığdır</span>
                      </button>
                      <button
                        type="button"
                        className="mnv-mobile-tool-btn"
                        onClick={() => {
                          setIsMobileFilterOpen(false);
                          setIsStatsOpen(false);
                          setIsSettingsOpen(true);
                        }}
                      >
                        <Sliders size={15} strokeWidth={1.85} aria-hidden="true" />
                        <span>Ağ Ayarları</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="mnv-mobile-filter-foot">
              <button
                type="button"
                className="mnv-btn mnv-btn-primary mnv-mobile-apply-btn"
                onClick={() => setIsMobileFilterOpen(false)}
              >
                Uygula
              </button>
            </div>
          </section>
        </div>
      )}

      {/* 2. FILTER & SEARCH BAR */}
      <div className="mnv-filterbar">
        <div className="mnv-filterbar-left">
          <div className="mnv-search-wrap">
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Çalışma veya etiket ara…"
              ariaLabel="Çalışma veya etiket ara"
            />
          </div>
          <ChipFilterGroup<NetworkEntityFilter>
            ariaLabel="Çalışma türü filtresi"
            value={entityFilter}
            onChange={setEntityFilter}
            options={[
              { value: 'all', label: 'Tümü', count: kindCounts.all },
              { value: 'note', label: 'Not', count: kindCounts.note, icon: <IvoryGlyph kind="note" size={14} /> },
              { value: 'notebook', label: 'Defter', count: kindCounts.notebook, icon: <IvoryGlyph kind="notebook" size={14} /> },
              { value: 'canvas', label: 'Tuval', count: kindCounts.canvas, icon: <IvoryGlyph kind="canvas" size={14} /> },
              { value: 'pdf', label: 'PDF', count: kindCounts.pdf, icon: <IvoryGlyph kind="pdf" size={14} /> },
            ]}
          />
        </div>

        <div className="mnv-filterbar-right">
          {viewMode === 'network' && (
            <div
              className="inline-flex items-center p-0.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-input)]"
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
                className={`h-7 px-2.5 rounded-[calc(var(--radius-md)-2px)] text-xs font-medium whitespace-nowrap transition-colors ${
                  showOrphans
                    ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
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
                className={`h-7 px-2.5 rounded-[calc(var(--radius-md)-2px)] text-xs font-medium whitespace-nowrap transition-colors ${
                  !showOrphans
                    ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Bağlantılılar
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 3A. LIST VIEW */}
      {viewMode === 'list' ? (
        <div className="mnv-list-view">
          {activeItems.length >= 2 && (onToggleLink || onOpenCreateLink) && (
            <div className="mnv-quick-connect" aria-label="Hızlı bağlantı kur">
              <div className="mnv-quick-connect-field">
                <EntityCombobox
                  ariaLabel="Kaynak çalışma"
                  value={quickSourceId}
                  onChange={(val) => {
                    setQuickSourceId(val);
                    if (val === quickTargetId) setQuickTargetId('');
                  }}
                  options={comboboxOptions}
                  placeholder="Kaynak çalışma seç…"
                  searchPlaceholder="Ada veya türe göre ara…"
                />
              </div>
              <div className="mnv-quick-connect-arrow" aria-hidden="true">
                <ArrowRight size={16} />
              </div>
              <div className="mnv-quick-connect-field">
                <EntityCombobox
                  ariaLabel="Hedef çalışma"
                  value={quickTargetId}
                  onChange={setQuickTargetId}
                  options={comboboxOptions.filter((opt) => opt.value !== quickSourceId)}
                  placeholder="Hedef çalışma seç…"
                  searchPlaceholder="Ada veya türe göre ara…"
                />
              </div>
              <button
                type="button"
                className="mnv-btn mnv-btn-primary"
                disabled={!quickSourceId || !quickTargetId || quickSourceId === quickTargetId}
                onClick={handleQuickConnect}
              >
                <Plus size={14} aria-hidden="true" />
                <span>Bağla</span>
              </button>
            </div>
          )}

          {!hasAnyLinks ? (
            <div className="flex-1 flex items-center justify-center p-4">
              <div className="mnv-empty-card">
                <EmptyState
                  icon={<IvoryEmptyIcon kind="links" size={56} />}
                  title="Henüz bağlantı yok"
                  description="Not, defter, tuval veya PDF'lerini birbirine bağlayarak bilgi ağını oluştur."
                  action={
                    onOpenCreateLink ? (
                      <button type="button" className="personal-btn-primary inline-flex items-center gap-1.5" onClick={handlePrimaryCreateLink}>
                        <Link2 size={14} aria-hidden="true" />
                        <span>İlk Bağlantıyı Kur</span>
                      </button>
                    ) : !hasAnyItems ? (
                      <button
                        type="button"
                        className="personal-btn-primary inline-flex items-center gap-1.5"
                        onClick={() => onCreateNoteWithTitle('İlk notum')}
                      >
                        <Plus size={14} aria-hidden="true" />
                        <span>Yeni not oluştur</span>
                      </button>
                    ) : undefined
                  }
                />
              </div>
            </div>
          ) : (
            <>
              <div className="mnv-list-summary tabular-nums">
                <span>
                  {filteredListLinks.length} / {graphData.links.length} bağlantı gösteriliyor
                </span>
              </div>

              {filteredListLinks.length === 0 ? (
                <div className="mnv-conn-empty">
                  Arama veya tür filtresine uygun bağlantı bulunamadı.
                </div>
              ) : (
                <div className="mnv-link-table" role="list" aria-label="Bağlantı listesi">
                  {filteredListLinks.map((link) => {
                    const source = link.sourceNode!;
                    const target = link.targetNode!;
                    const isManual = link.type === 'manual';
                    return (
                      <div key={link.id} className="mnv-link-row" role="listitem">
                        <button
                          type="button"
                          className="mnv-entity-cell"
                          disabled={!source.noteId}
                          onClick={() => source.noteId && onSelectNote(source.noteId)}
                          title={source.title}
                        >
                          <NodeKindBadge node={source} compact />
                          <span className="mnv-entity-title">{source.title}</span>
                        </button>

                        <span className="mnv-row-arrow" aria-hidden="true">
                          <ArrowRight size={13} />
                        </span>

                        <button
                          type="button"
                          className="mnv-entity-cell"
                          disabled={!target.noteId && !target.isGhost}
                          onClick={() => {
                            if (target.noteId) onSelectNote(target.noteId);
                            else if (target.isGhost) onCreateNoteWithTitle(target.title);
                          }}
                          title={target.title}
                        >
                          <NodeKindBadge node={target} compact />
                          <span className="mnv-entity-title">{target.title}</span>
                        </button>

                        <div className="mnv-row-actions">
                          {source.noteId && (
                            <button
                              type="button"
                              className="mnv-btn mnv-btn-icon mnv-btn-ghost"
                              title={`Kaynağı aç: ${source.title}`}
                              aria-label={`Kaynağı aç: ${source.title}`}
                              onClick={() => onSelectNote(source.noteId!)}
                            >
                              <ArrowUpRight size={14} />
                            </button>
                          )}
                          {isManual ? (
                            <button
                              type="button"
                              className="mnv-btn mnv-btn-icon mnv-btn-ghost mnv-btn-danger"
                              title={onToggleLink ? 'Bağlantıyı kopar' : 'Bağlantıyı yönet / kopar'}
                              aria-label={`${source.title} ile ${target.title} bağlantısını kopar`}
                              onClick={() => handleUnlink(link)}
                            >
                              <Unlink size={14} />
                            </button>
                          ) : (
                            <span
                              className="mnv-row-auto-icon"
                              title="Otomatik bağlantı"
                              aria-label="Otomatik bağlantı"
                            >
                              <Lock size={13} aria-hidden="true" />
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        /* 3B. INTERACTIVE NETWORK CANVAS VIEW */
        <div className={`mnv-stage${isEmptyOverlayVisible ? ' is-empty-state' : ''}`}>
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            onClick={handleClick}
            onDoubleClick={handleDoubleClick}
            onWheel={handleWheel}
            style={{ pointerEvents: isEmptyOverlayVisible ? 'none' : 'auto' }}
            aria-hidden={isEmptyOverlayVisible || undefined}
            className="mnv-canvas"
          />

          {/* Empty state when no nodes OR no links */}
          {isEmptyOverlayVisible && (
            <section className="studio-graph-empty mnv-empty-overlay" aria-live="polite">
              <div className="mnv-empty-card">
                <EmptyState
                  icon={<IvoryEmptyIcon kind="links" size={56} />}
                  title={
                    !hasAnyItems
                      ? 'Bağlantıların burada görünür'
                      : !showOrphans
                        ? 'Henüz bağlantılı öğe yok'
                        : !hasAnyLinks
                          ? 'Henüz bağlantı kurulmamış'
                          : 'Bu görünümde sonuç bulunamadı'
                  }
                  description={
                    !hasAnyItems
                      ? 'Not, defter, tuval veya PDF oluşturup aralarında köprü kurabilirsin.'
                      : 'İki çalışmayı doğrudan bağlayarak bilgi ağını hemen oluşturmaya başlayabilirsin.'
                  }
                  action={
                    <>
                      {hasAnyItems && onOpenCreateLink && (
                        <button type="button" className="personal-btn-primary inline-flex items-center gap-1.5" onClick={handlePrimaryCreateLink}>
                          <Link2 size={14} aria-hidden="true" />
                          <span>İlk Bağlantıyı Kur</span>
                        </button>
                      )}
                      {!hasAnyItems && (
                        <button
                          type="button"
                          className="personal-btn-primary inline-flex items-center gap-1.5"
                          onClick={() => onCreateNoteWithTitle('İlk notum')}
                        >
                          <Plus size={14} aria-hidden="true" />
                          <span>Yeni not oluştur</span>
                        </button>
                      )}
                      {hasAnyItems && !graphData.nodes.length && (
                        <button
                          type="button"
                          className="personal-btn-secondary"
                          onClick={() => {
                            setSearchQuery('');
                            setSelectedFolderId(null);
                            setEntityFilter('all');
                            setShowOrphans(true);
                            setShowGhosts(true);
                            setIsLocalMode(false);
                          }}
                        >
                          Tüm öğeleri göster
                        </button>
                      )}
                      {graphData.nodes.length > 0 && !hasAnyLinks && (
                        <button
                          type="button"
                          className="personal-btn-secondary"
                          onClick={() => setDismissEmptyBanner(true)}
                        >
                          Ağı göster
                        </button>
                      )}
                    </>
                  }
                />
              </div>
            </section>
          )}

          {/* Bottom-Left HUD: Zoom Controls */}
          {!isEmptyOverlayVisible && (
            <div className={`mnv-hud-bottom-left${selectedNode ? ' hidden sm:flex' : ''}`}>
              <div className="mnv-zoom-bar">
                <button
                  type="button"
                  onClick={() => {
                    transformRef.current.zoom = Math.min(4.0, transformRef.current.zoom * 1.25);
                    scheduleRenderRef.current?.();
                  }}
                  className="mnv-zoom-btn"
                  title="Yakınlaştır"
                  aria-label="Yakınlaştır"
                >
                  <ZoomIn size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    transformRef.current.zoom = Math.max(0.15, transformRef.current.zoom * 0.8);
                    scheduleRenderRef.current?.();
                  }}
                  className="mnv-zoom-btn"
                  title="Uzaklaştır"
                  aria-label="Uzaklaştır"
                >
                  <ZoomOut size={15} />
                </button>
                <button
                  ref={zoomLabelRef}
                  type="button"
                  onClick={handleFitView}
                  className="mnv-zoom-btn min-w-[54px] tabular-nums"
                  title="Görünümü Ortala"
                >
                  100%
                </button>
              </div>
            </div>
          )}

          {/* Telemetry Drawer */}
          {isStatsOpen && (
            <div className="mnv-drawer">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2 mb-3">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[var(--accent-primary)]" />
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                    Zihin Ağı Telemetrisi
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setIsStatsOpen(false)}
                  className="mnv-btn mnv-btn-icon mnv-btn-ghost"
                  aria-label="Telemetriyi kapat"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-center mb-3">
                <div className="p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
                  <span className="text-[10px] text-[var(--text-muted)] block">Toplam Düğüm</span>
                  <span className="text-base font-semibold tabular-nums text-[var(--accent-primary)]">
                    {graphData.stats.totalNodes}
                  </span>
                </div>
                <div className="p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
                  <span className="text-[10px] text-[var(--text-muted)] block">Bağlantı</span>
                  <span className="text-base font-semibold tabular-nums text-[var(--accent-primary)]">
                    {graphData.stats.totalLinks}
                  </span>
                </div>
                <div className="p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
                  <span className="text-[10px] text-[var(--text-muted)] block">Ağ Yoğunluğu</span>
                  <span className="text-base font-semibold tabular-nums text-[var(--accent-primary)]">
                    %{graphData.stats.density}
                  </span>
                </div>
                <div className="p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
                  <span className="text-[10px] text-[var(--text-muted)] block">Bağlantısız</span>
                  <span className="text-base font-semibold tabular-nums text-[var(--text-primary)]">
                    {graphData.stats.totalOrphans}
                  </span>
                </div>
              </div>

              <div className="p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
                <span className="text-[10px] font-semibold text-[var(--text-muted)] block mb-0.5">
                  EN MERKEZİ ÖĞE
                </span>
                <span className="text-xs font-semibold text-[var(--text-primary)] line-clamp-1">
                  {graphData.stats.topConcept}
                </span>
              </div>
            </div>
          )}

          {/* Physics & Filters Drawer */}
          {isSettingsOpen && (
            <div className="mnv-drawer">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2 mb-3">
                <div className="flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-[var(--accent-primary)]" />
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                    Ağ & Fizik Ayarları
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(false)}
                  className="mnv-btn mnv-btn-icon mnv-btn-ghost"
                  aria-label="Ayarları kapat"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="mb-4">
                <label className="text-[10.5px] font-semibold uppercase tracking-wider block mb-1.5 text-[var(--text-muted)]">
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
                    className={`mnv-btn${!isLocalMode ? ' mnv-btn-active' : ''}`}
                  >
                    <Compass size={14} />
                    <span>Genel Ağ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!localFocusId) {
                        const fallback =
                          selectedNode?.noteId || selectedNode?.id || activeNoteId || activeItems[0]?.id;
                        if (fallback) setLocalFocusId(fallback);
                      }
                      setIsLocalMode(true);
                      alphaRef.current = 1.0;
                      soundEngine.playActionChime('high');
                    }}
                    className={`mnv-btn${isLocalMode ? ' mnv-btn-active' : ''}`}
                  >
                    <Sparkles size={14} />
                    <span>Yerel Ağ</span>
                  </button>
                </div>

                {isLocalMode && (
                  <div className="space-y-2 mb-2">
                    <PersonalSelect
                      value={effectiveLocalId || ''}
                      ariaLabel="Yerel ağ odak öğesi"
                      placeholder="Odak öğe seç…"
                      onChange={(value) => {
                        setLocalFocusId(value);
                        const targetNode = graphData.nodes.find((n) => n.noteId === value || n.id === value);
                        if (targetNode) setSelectedNode(targetNode);
                        alphaRef.current = 1.0;
                      }}
                      options={activeItems.map((n) => ({
                        value: n.id,
                        label: getEntityDisplayTitle(n),
                        badge: getEntityLabel(getEntityKind(n)),
                      }))}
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
                          className={`mnv-btn${localHopDepth === d ? ' mnv-btn-active' : ''}`}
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
                    className="mnv-btn px-2 text-[11px]"
                    title={isPaused ? 'Fiziği Devam Ettir' : 'Fiziği Duraklat'}
                  >
                    {isPaused ? <Play size={13} className="text-[var(--accent-primary)]" /> : <Pause size={13} />}
                    <span>{isPaused ? 'Oynat' : 'Duraklat'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleReshuffle}
                    className="mnv-btn px-2 text-[11px]"
                    title="Yeniden Dağıt"
                  >
                    <RotateCcw size={13} />
                    <span>Dağıt</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(false);
                      setIsStatsOpen(true);
                    }}
                    className="mnv-btn px-2 text-[11px]"
                    title="Ağ İstatistikleri"
                  >
                    <Activity size={13} />
                    <span>Özet</span>
                  </button>
                </div>
              </div>

              <div className="mb-4">
                <label className="text-[10.5px] font-semibold uppercase tracking-wider block mb-1.5 text-[var(--text-muted)]">
                  Düğüm Renklendirme
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { id: 'folder', label: 'Klasöre Göre' },
                    { id: 'cluster', label: 'Kümeye Göre' },
                    { id: 'theme', label: 'Ana Temaya Göre' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setColorMode(m.id as 'folder' | 'cluster' | 'theme')}
                      className={`mnv-btn text-[11px]${colorMode === m.id ? ' mnv-btn-active' : ''}`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mb-4">
                <label
                  htmlFor="graph-folder-filter-select"
                  className="text-[10.5px] font-semibold uppercase tracking-wider block mb-1.5 text-[var(--text-muted)]"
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
                      label: `Tüm Klasörler (${activeItems.length} öğe)`,
                    },
                    ...folders.map((f) => ({ value: f.id, label: f.name })),
                  ]}
                />
              </div>

              <div className="space-y-1.5 mb-4">
                <label className="text-[10.5px] font-semibold uppercase tracking-wider block mb-1 text-[var(--text-muted)]">
                  Görünüm Filtreleri
                </label>
                <label
                  htmlFor="graph-orphans-checkbox"
                  className="min-h-[38px] flex items-center justify-between px-2.5 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] text-xs cursor-pointer bg-[var(--bg-sidebar)] hover:bg-[var(--bg-hover)]"
                >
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
                <label
                  htmlFor="graph-ghosts-checkbox"
                  className="min-h-[38px] flex items-center justify-between px-2.5 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] text-xs cursor-pointer bg-[var(--bg-sidebar)] hover:bg-[var(--bg-hover)]"
                >
                  <span className="text-[var(--text-primary)] font-medium">Henüz Oluşturulmamış Bağlantılar</span>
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
                <label
                  htmlFor="graph-tags-checkbox"
                  className="min-h-[38px] flex items-center justify-between px-2.5 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] text-xs cursor-pointer bg-[var(--bg-sidebar)] hover:bg-[var(--bg-hover)]"
                >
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

              <div className="space-y-3 pt-3 border-t border-[var(--border-subtle)]">
                <label className="text-[10.5px] font-semibold uppercase tracking-wider block text-[var(--text-muted)]">
                  Ağ Fiziği
                </label>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <label htmlFor="graph-repulsion-slider" className="text-[var(--text-secondary)]">Düğüm İtme Gücü</label>
                    <span className="tabular-nums text-[var(--text-muted)]">{simParams.repulsion}</span>
                  </div>
                  <input
                    id="graph-repulsion-slider"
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
                    <span className="tabular-nums text-[var(--text-muted)]">{simParams.linkDistance}px</span>
                  </div>
                  <input
                    id="graph-link-distance-slider"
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
                    <label htmlFor="graph-gravity-slider" className="text-[var(--text-secondary)]">Merkez Çekimi</label>
                    <span className="tabular-nums text-[var(--text-muted)]">{simParams.gravity}</span>
                  </div>
                  <input
                    id="graph-gravity-slider"
                    aria-label="Merkez Çekimi"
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
                    <label htmlFor="graph-pulse-speed-slider" className="text-[var(--text-secondary)]">Akış Hızı</label>
                    <span className="tabular-nums text-[var(--text-muted)]">{simParams.pulseSpeed}x</span>
                  </div>
                  <input
                    id="graph-pulse-speed-slider"
                    aria-label="Akış Hızı"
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

          {/* Right Inspector: Selected Node with separate Outgoing & Incoming lists */}
          {selectedNode && (
            <aside className="mnv-inspector" aria-label="Seçili düğüm denetçisi">
              <div className="mnv-inspector-head">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
                    <NodeKindBadge node={selectedNode} />
                    <span className="text-[11px] text-[var(--text-muted)] truncate">
                      {selectedNode.folderName || (selectedNode.isGhost ? 'Henüz oluşturulmadı' : 'Klasörsüz')}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] leading-snug line-clamp-2 m-0">
                    {selectedNode.title}
                  </h3>
                  <div className="flex items-center gap-1.5 mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                    {(!selectedNode.entityKind || selectedNode.entityKind === 'note') && !selectedNode.isGhost && !selectedNode.isTag && (
                      <>
                        <span>{selectedNode.wordCount} kelime</span>
                        <span>·</span>
                      </>
                    )}
                    <span>{selectedNode.degree} bağ</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedNode(null)}
                  className="mnv-btn mnv-btn-icon mnv-btn-ghost shrink-0"
                  title="Kapat (Esc)"
                  aria-label="Denetçiyi kapat"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="mnv-inspector-body">
                {selectedNode.noteId && !selectedNode.isGhost && !selectedNode.isTag && (onRenameNote || onDeleteNote || onMoveNoteToFolder) && (
                  <div className="mnv-inspector-actions" role="group" aria-label="Öğe düzenleme işlemleri">
                    {onMoveNoteToFolder && (
                      <div className="mnv-inspector-folder-select">
                        <PersonalSelect
                          ariaLabel="Klasörü değiştir"
                          value={selectedNode.folderId || ''}
                          onChange={(val) => onMoveNoteToFolder(selectedNode.noteId!, val || null)}
                          options={[
                            { value: '', label: 'Klasörsüz' },
                            ...folders.map((f) => ({ value: f.id, label: f.name })),
                          ]}
                        />
                      </div>
                    )}
                    <div className="mnv-inspector-action-btns">
                      {onRenameNote && (
                        <button
                          type="button"
                          className="mnv-btn mnv-inspector-action-btn"
                          onClick={() => onRenameNote(selectedNode.noteId!)}
                          title="Başlığı değiştir"
                          aria-label="Başlığı değiştir"
                        >
                          <Pencil size={13} aria-hidden="true" />
                          <span>Adlandır</span>
                        </button>
                      )}
                      {onDeleteNote && (
                        <button
                          type="button"
                          className="mnv-btn mnv-btn-danger mnv-inspector-action-btn"
                          onClick={() => onDeleteNote(selectedNode.noteId!)}
                          title="Çöp kutusuna taşı"
                          aria-label="Çöp kutusuna taşı"
                        >
                          <Trash2 size={13} aria-hidden="true" />
                          <span>Sil</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {selectedNode.contentSnippet && (
                  <p className="m-0 border-l-2 border-[var(--accent-primary)] pl-2.5 text-xs leading-relaxed text-[var(--text-secondary)] line-clamp-3">
                    {selectedNode.contentSnippet}
                  </p>
                )}

                {/* Outgoing Links */}
                <section className="mnv-inspector-section" aria-label="Giden bağlantılar">
                  <h4 className="mnv-inspector-section-title">
                    <span>→ Giden Bağlantılar</span>
                    <span className="mnv-inspector-count tabular-nums">{selectedConnections.outgoing.length}</span>
                  </h4>
                  {selectedConnections.outgoing.length === 0 ? (
                    <div className="mnv-conn-empty">Giden bağlantı yok.</div>
                  ) : (
                    <div className="mnv-conn-list" role="list">
                      {selectedConnections.outgoing.map(({ link, node: target }) => (
                        <div key={link.id} className="mnv-conn-item" role="listitem">
                          <button
                            type="button"
                            className="mnv-conn-target"
                            onClick={() => {
                              setSelectedNode(target);
                              soundEngine.playActionChime('high');
                            }}
                            title={`"${target.title}" düğümüne odaklan`}
                          >
                            <NodeKindBadge node={target} compact />
                            <span className="mnv-conn-title">{target.title}</span>
                          </button>
                          {link.type === 'manual' ? (
                            <button
                              type="button"
                              className="mnv-btn mnv-btn-icon mnv-btn-ghost mnv-btn-danger shrink-0"
                              title={onToggleLink ? 'Bağlantıyı kopar' : 'Bağlantıyı yönet / kopar'}
                              aria-label={`${target.title} bağlantısını kopar`}
                              onClick={() => handleUnlink(link)}
                            >
                              <Unlink size={13} />
                            </button>
                          ) : (
                            <span
                              className="mnv-row-auto-icon"
                              title="Otomatik bağlantı"
                              aria-label="Otomatik bağlantı"
                            >
                              <Lock size={12} aria-hidden="true" />
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Incoming Links */}
                <section className="mnv-inspector-section" aria-label="Gelen bağlantılar">
                  <h4 className="mnv-inspector-section-title">
                    <span>← Gelen Bağlantılar</span>
                    <span className="mnv-inspector-count tabular-nums">{selectedConnections.incoming.length}</span>
                  </h4>
                  {selectedConnections.incoming.length === 0 ? (
                    <div className="mnv-conn-empty">Gelen bağlantı yok.</div>
                  ) : (
                    <div className="mnv-conn-list" role="list">
                      {selectedConnections.incoming.map(({ link, node: source }) => (
                        <div key={link.id} className="mnv-conn-item" role="listitem">
                          <button
                            type="button"
                            className="mnv-conn-target"
                            onClick={() => {
                              setSelectedNode(source);
                              soundEngine.playActionChime('high');
                            }}
                            title={`"${source.title}" düğümüne odaklan`}
                          >
                            <NodeKindBadge node={source} compact />
                            <span className="mnv-conn-title">{source.title}</span>
                          </button>
                          {link.type === 'manual' ? (
                            <button
                              type="button"
                              className="mnv-btn mnv-btn-icon mnv-btn-ghost mnv-btn-danger shrink-0"
                              title={onToggleLink ? 'Bağlantıyı kopar' : 'Bağlantıyı yönet / kopar'}
                              aria-label={`${source.title} bağlantısını kopar`}
                              onClick={() => handleUnlink(link)}
                            >
                              <Unlink size={13} />
                            </button>
                          ) : (
                            <span
                              className="mnv-row-auto-icon"
                              title="Otomatik bağlantı"
                              aria-label="Otomatik bağlantı"
                            >
                              <Lock size={12} aria-hidden="true" />
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              <div className="mnv-inspector-foot">
                <button
                  type="button"
                  onClick={() => {
                    const targetId = selectedNode.noteId || selectedNode.id;
                    setLocalFocusId(targetId);
                    setIsLocalMode(true);
                    alphaRef.current = 1.0;
                    soundEngine.playActionChime('high');
                  }}
                  className={`mnv-btn flex-1 text-[11px]${isLocalMode && selectedNode.hopDistance === 0 ? ' mnv-btn-active' : ''}`}
                >
                  <Sparkles size={13} />
                  <span>
                    {isLocalMode && selectedNode.hopDistance === 0
                      ? 'Merkez'
                      : isLocalMode
                        ? 'Merkez Yap'
                        : 'Yerel Ağ'}
                  </span>
                </button>

                {selectedNode.isGhost ? (
                  <button
                    type="button"
                    onClick={() => {
                      onCreateNoteWithTitle(selectedNode.title);
                      soundEngine.playTaskComplete();
                    }}
                    className="mnv-btn mnv-btn-primary flex-1 text-[11px]"
                  >
                    <Plus size={13} />
                    <span>Notu Oluştur</span>
                  </button>
                ) : selectedNode.noteId ? (
                  <>
                    {onOpenCreateLink && (
                      <button
                        type="button"
                        onClick={() => onOpenCreateLink(selectedNode.noteId!)}
                        className="mnv-btn text-[11px]"
                        title="Bu çalışmanın bağlantılarını yönet"
                      >
                        <Link2 size={13} />
                        <span>Bağla</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectNote(selectedNode.noteId!);
                        soundEngine.playActionChime('high');
                      }}
                      className="mnv-btn mnv-btn-primary flex-1 text-[11px]"
                      title="Çalışmayı aç (Enter)"
                    >
                      <span>{getEntityOpenLabel(selectedNode.entityKind || 'note')}</span>
                      <ArrowUpRight size={13} />
                    </button>
                  </>
                ) : null}
              </div>
            </aside>
          )}
        </div>
      )}
    </div>
  );
};
