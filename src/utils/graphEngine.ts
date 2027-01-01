import type { Note, Folder } from '../types/note';
import { getEntityDisplayTitle, getEntityKind, getEntitySnippet, type EntityKind } from '../personal/entityMeta';
import {
  extractInlineTags,
  extractRelativeNoteLinks,
  extractWikiLinks,
  extractWikiLinksClean,
  normalizeMatchKey,
} from './markdownBridge.ts';

export { extractWikiLinks };

export interface GraphNode {
  id: string;
  title: string;
  noteId?: string;
  entityKind?: EntityKind;
  isGhost?: boolean;
  isTag?: boolean;
  folderId?: string | null;
  folderName?: string;
  tags: string[];
  wordCount: number;
  updatedAt: number;
  color: string;
  inDegree: number;
  outDegree: number;
  degree: number;
  centrality: number;
  clusterId: number;
  contentSnippet: string;
  hopDistance?: number;
  // Physics simulation properties
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mass: number;
  pinned?: boolean;
}

export interface PulseParticle {
  progress: number; // 0 to 1
  speed: number;
  size: number;
}

export interface GraphLink {
  id: string;
  source: string;
  target: string;
  sourceNode?: GraphNode;
  targetNode?: GraphNode;
  type: 'wiki' | 'tag' | 'manual';
  strength: number;
  pulses: PulseParticle[];
}

export interface GraphData {
  nodes: GraphNode[];
  links: GraphLink[];
  stats: {
    totalNodes: number;
    totalLinks: number;
    totalOrphans: number;
    totalGhosts: number;
    density: number;
    topConcept: string;
    clusterCount: number;
  };
}

export interface GraphFilterOptions {
  searchQuery: string;
  selectedFolderId: string | null;
  selectedTag: string | null;
  showOrphans: boolean;
  showGhosts: boolean;
  showTagsAsNodes: boolean;
  localNoteId: string | null;
  localHopDepth: number; // 1, 2, or 3 hops
  colorMode: 'folder' | 'tag' | 'cluster' | 'theme';
}

export interface SimulationParams {
  repulsion: number;   // 100 - 800
  linkDistance: number; // 50 - 250
  gravity: number;      // 0.01 - 0.2
  damping: number;      // 0.85 - 0.95
  pulseSpeed: number;   // 0.5 - 2.5
}

export interface SimulationStepResult {
  isSettled: boolean;
  maxVelocity: number;
}

// Cluster color palette generator
const CLUSTER_COLORS = [
  '#E59866', // terracotta
  '#4E9A92', // teal
  '#5C6BC0', // indigo
  '#D47385', // rose
  '#647D68', // sage
  '#D97706', // amber
  '#2563EB', // royal blue
  '#9333EA', // purple
  '#10B981', // emerald
  '#F43F5E', // pink
];

/**
 * Builds the complete graph network from the user's notes and folders
 */
export function buildGraph(
  notes: Note[],
  folders: Folder[],
  options: GraphFilterOptions
): GraphData {
  const activeNotes = notes.filter((n) => !n.isTrashed);
  const notesByTitle = new Map<string, Note[]>();
  const notesBySourcePath = new Map<string, Note[]>();
  const noteById = new Map<string, Note>();
  const folderMap = new Map<string, Folder>();

  folders.forEach((f) => folderMap.set(f.id, f));

  const addCandidate = (map: Map<string, Note[]>, key: string, note: Note) => {
    if (!key) return;
    const existing = map.get(key);
    if (existing) {
      if (!existing.some((c) => c.id === note.id)) existing.push(note);
    } else {
      map.set(key, [note]);
    }
  };

  const stripNoteExtension = (path: string): string =>
    path.replace(/\.(md|markdown|txt)$/i, '').trim();

  activeNotes.forEach((n) => {
    noteById.set(n.id, n);
    addCandidate(notesByTitle, normalizeMatchKey(n.title), n);
    // Index aliases so [[takma-ad]] resolves directly to the owning note
    if (n.aliases && n.aliases.length > 0) {
      n.aliases.forEach((alias) => addCandidate(notesByTitle, normalizeMatchKey(alias), n));
    }
    if (n.sourcePath) {
      const normPath = normalizeMatchKey(n.sourcePath.replace(/\\/g, '/'));
      addCandidate(notesBySourcePath, normPath, n);
      addCandidate(notesBySourcePath, normalizeMatchKey(stripNoteExtension(n.sourcePath)), n);
      const baseName = n.sourcePath.replace(/\\/g, '/').split('/').pop() || '';
      if (baseName) {
        addCandidate(notesByTitle, normalizeMatchKey(stripNoteExtension(baseName)), n);
      }
    }
  });

  const sortCandidates = (candidates: Note[]) => {
    if (candidates.length > 1) {
      candidates.sort(
        (a, b) =>
          (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0) ||
          a.id.localeCompare(b.id)
      );
    }
  };

  // Sort duplicate-title/path candidates deterministically: newest updatedAt/createdAt first, then id
  notesByTitle.forEach(sortCandidates);
  notesBySourcePath.forEach(sortCandidates);

  const resolveNoteByTitle = (rawTitle: string): Note | undefined => {
    const trimmed = rawTitle.trim();
    const candidates = notesByTitle.get(normalizeMatchKey(trimmed));
    if (!candidates || candidates.length === 0) return undefined;
    // Prefer exact-case trimmed match (already sorted by newest updatedAt, then id)
    return (
      candidates.find((c) => c.title.trim() === trimmed) ??
      candidates.find((c) => (c.aliases || []).some((a) => a.trim() === trimmed)) ??
      candidates[0]
    );
  };

  const resolveNoteByRelativePath = (sourceNote: Note, relPath: string): Note | undefined => {
    const cleanRel = relPath.replace(/\\/g, '/').trim();
    const candidates: string[] = [];
    if (sourceNote.sourcePath) {
      const baseParts = sourceNote.sourcePath.replace(/\\/g, '/').split('/').slice(0, -1);
      const joined = [...baseParts, ...cleanRel.split('/')];
      const stack: string[] = [];
      for (const part of joined) {
        if (!part || part === '.') continue;
        if (part === '..') {
          if (stack.length > 0) stack.pop();
          continue;
        }
        stack.push(part);
      }
      candidates.push(stack.join('/'));
    }
    candidates.push(cleanRel);

    for (const candidate of candidates) {
      const exact = notesBySourcePath.get(normalizeMatchKey(candidate));
      if (exact && exact.length > 0) return exact[0];
      const stripped = notesBySourcePath.get(normalizeMatchKey(stripNoteExtension(candidate)));
      if (stripped && stripped.length > 0) return stripped[0];
    }

    const baseName = stripNoteExtension(cleanRel.split('/').pop() || cleanRel);
    return resolveNoteByTitle(baseName);
  };

  const rawNodesMap = new Map<string, GraphNode>();
  const rawLinks: GraphLink[] = [];
  const linkKeySet = new Set<string>();

  // 1. Build nodes for all top-level items (Notes, Canvases, Notebooks, PDFs)
  activeNotes.forEach((note) => {
    const entityKind = getEntityKind(note);
    const words = note.isLocked || entityKind !== 'note' ? 0 : (note.content.trim() ? note.content.trim().split(/\s+/).length : 0);
    const folder = note.folderId ? folderMap.get(note.folderId) : undefined;
    const cleanSnippet = getEntitySnippet(note);
    const inlineTags = note.isLocked || entityKind !== 'note' ? [] : extractInlineTags(note.content);
    const mergedTags = Array.from(new Set([...(note.tags || []), ...inlineTags].map((t) => t.trim()).filter(Boolean)));

    const node: GraphNode = {
      id: `node-${note.id}`,
      title: getEntityDisplayTitle(note),
      noteId: note.id,
      entityKind,
      isGhost: false,
      isTag: false,
      folderId: note.folderId ?? null,
      folderName: folder?.name ?? 'Klasörsüz',
      tags: mergedTags,
      wordCount: words,
      updatedAt: note.updatedAt || note.createdAt,
      color: note.accentColor || folder?.color || '#B87342',
      inDegree: 0,
      outDegree: 0,
      degree: 0,
      centrality: 0,
      clusterId: 0,
      contentSnippet: cleanSnippet,
      x: (Math.random() - 0.5) * 600,
      y: (Math.random() - 0.5) * 600,
      vx: 0,
      vy: 0,
      radius: 4.5,
      mass: 1,
    };
    rawNodesMap.set(note.id, node);
  });

  // 2a. Explicit manual cross-entity links (linkedIds & sourceNoteId) — work across Note, Canvas, Notebook, PDF
  activeNotes.forEach((note) => {
    const sourceNode = rawNodesMap.get(note.id);
    if (!sourceNode) return;
    const manualTargets = new Set<string>(note.linkedIds || []);
    if (note.sourceNoteId) manualTargets.add(note.sourceNoteId);
    manualTargets.forEach((targetId) => {
      if (!targetId || targetId === note.id) return;
      const targetNode = rawNodesMap.get(targetId);
      if (!targetNode) return;
      const key = `${note.id}->${targetId}`;
      const revKey = `${targetId}->${note.id}`;
      if (linkKeySet.has(key) || linkKeySet.has(revKey)) return;
      linkKeySet.add(key);
      sourceNode.outDegree++;
      targetNode.inDegree++;
      rawLinks.push({
        id: `manual-${note.id}-${targetId}`,
        source: `node-${note.id}`,
        target: `node-${targetId}`,
        type: 'manual',
        strength: 1.15,
        pulses: [
          { progress: Math.random(), speed: 0.003 + Math.random() * 0.003, size: 1.6 },
        ],
      });
    });
  });

  // 2b. Discover wiki links & relative note links (NEVER scan locked notes)
  activeNotes.forEach((note) => {
    const sourceNode = rawNodesMap.get(note.id);
    if (!sourceNode || note.isLocked) return;

    const addWikiEdge = (targetNote: Note) => {
      if (targetNote.id === note.id) return;
      const key = `${note.id}->${targetNote.id}`;
      if (linkKeySet.has(key)) return;
      linkKeySet.add(key);
      sourceNode.outDegree++;
      const targetNode = rawNodesMap.get(targetNote.id);
      if (targetNode) targetNode.inDegree++;

      rawLinks.push({
        id: `link-${note.id}-${targetNote.id}`,
        source: `node-${note.id}`,
        target: `node-${targetNote.id}`,
        type: 'wiki',
        strength: 1,
        pulses: [
          { progress: Math.random(), speed: 0.003 + Math.random() * 0.004, size: 1.4 },
          { progress: Math.random(), speed: 0.003 + Math.random() * 0.004, size: 1.1 },
        ],
      });
    };

    const outgoingWikiLinks = extractWikiLinksClean(note.content);
    outgoingWikiLinks.forEach((wikiLink) => {
      const targetTitle = wikiLink.target;
      const lower = normalizeMatchKey(targetTitle);
      const targetNote = resolveNoteByTitle(targetTitle);

      if (targetNote) {
        addWikiEdge(targetNote);
      } else if (options.showGhosts) {
        // Ghost node for uncreated linked title
        const ghostId = `ghost-${encodeURIComponent(lower)}`;
        if (!rawNodesMap.has(ghostId)) {
          const ghostNode: GraphNode = {
            id: ghostId,
            title: targetTitle,
            isGhost: true,
            isTag: false,
            tags: [],
            wordCount: 0,
            updatedAt: Date.now(),
            color: '#998F84',
            inDegree: 1,
            outDegree: 0,
            degree: 1,
            centrality: 0,
            clusterId: 0,
            contentSnippet: 'Başka bir nottan [[bağlantı]] verilmiş ama henüz oluşturulmamış. İstersen hemen oluşturabilirsin.',
            x: (Math.random() - 0.5) * 600,
            y: (Math.random() - 0.5) * 600,
            vx: 0,
            vy: 0,
            radius: 3.5,
            mass: 0.7,
          };
          rawNodesMap.set(ghostId, ghostNode);
        } else {
          const ghostNode = rawNodesMap.get(ghostId);
          if (ghostNode) ghostNode.inDegree++;
        }

        const key = `${note.id}->${ghostId}`;
        if (!linkKeySet.has(key)) {
          linkKeySet.add(key);
          sourceNode.outDegree++;
          rawLinks.push({
            id: `link-${note.id}-${ghostId}`,
            source: `node-${note.id}`,
            target: ghostId,
            type: 'wiki',
            strength: 0.6,
            pulses: [{ progress: Math.random(), speed: 0.003, size: 2 }],
          });
        }
      }
    });

    const relativeLinks = extractRelativeNoteLinks(note.content);
    relativeLinks.forEach((rel) => {
      const targetNote = resolveNoteByRelativePath(note, rel.path);
      if (targetNote) addWikiEdge(targetNote);
    });
  });

  // 3. Optional: Add Tag nodes or tag connections (using merged frontmatter + inline tags)
  if (options.showTagsAsNodes) {
    const tagCountMap = new Map<string, { label: string; noteIds: string[] }>();
    rawNodesMap.forEach((node) => {
      if (node.isGhost || node.isTag || !node.noteId) return;
      node.tags.forEach((t) => {
        const cleanTag = t.trim();
        if (!cleanTag) return;
        const key = normalizeMatchKey(cleanTag);
        if (!tagCountMap.has(key)) {
          tagCountMap.set(key, { label: cleanTag, noteIds: [] });
        }
        const entry = tagCountMap.get(key)!;
        if (!entry.noteIds.includes(node.noteId!)) {
          entry.noteIds.push(node.noteId!);
        }
      });
    });

    tagCountMap.forEach(({ label: tag, noteIds: linkedNoteIds }, tagKey) => {
      if (linkedNoteIds.length > 1) {
        const tagNodeId = `tag-${encodeURIComponent(tagKey)}`;
        const tagNode: GraphNode = {
          id: tagNodeId,
          title: `#${tag}`,
          isGhost: false,
          isTag: true,
          tags: [tag],
          wordCount: 0,
          updatedAt: Date.now(),
          color: '#5C6BC0',
          inDegree: linkedNoteIds.length,
          outDegree: 0,
          degree: linkedNoteIds.length,
          centrality: 0,
          clusterId: 0,
          contentSnippet: `${linkedNoteIds.length} sayfa bu etiketle birbirine bağlı.`,
          x: (Math.random() - 0.5) * 600,
          y: (Math.random() - 0.5) * 600,
          vx: 0,
          vy: 0,
          radius: 4,
          mass: 1.0,
        };
        rawNodesMap.set(tagNodeId, tagNode);

        linkedNoteIds.forEach((nid) => {
          rawLinks.push({
            id: `link-tag-${tagKey}-${nid}`,
            source: tagNodeId,
            target: `node-${nid}`,
            type: 'tag',
            strength: 0.4,
            pulses: [{ progress: Math.random(), speed: 0.002, size: 1.2 }],
          });
        });
      }
    });
  }

  // Calculate degrees & radius scaling based on connectivity
  let maxDegree = 1;
  rawNodesMap.forEach((node) => {
    node.degree = node.inDegree + node.outDegree;
    if (node.degree > maxDegree) maxDegree = node.degree;
  });

  // Simple community clustering (connected components or folder-based)
  const folderClusterMap = new Map<string, number>();
  let clusterCounter = 0;
  rawNodesMap.forEach((node) => {
    node.centrality = Math.min(1, node.degree / Math.max(1, maxDegree));
    // Refined Obsidian-style dot size: between 3.5px and 8px depending on degree
    const wordBonus = Math.min(1.0, Math.sqrt(node.wordCount) / 50);
    const degreeBonus = Math.min(3.5, node.degree * 0.38);
    node.radius = Math.max(3.5, Math.min(8.0, 3.5 + degreeBonus + wordBonus));
    node.mass = 0.8 + node.radius / 5;

    const fKey = node.folderId || 'unfiled';
    if (!folderClusterMap.has(fKey)) {
      folderClusterMap.set(fKey, clusterCounter % CLUSTER_COLORS.length);
      clusterCounter++;
    }
    node.clusterId = folderClusterMap.get(fKey) || 0;
  });

  let nodesList = Array.from(rawNodesMap.values());
  let linksList = rawLinks;

  // 4. Local Ego Graph Filtering (if local note is selected)
  if (options.localNoteId) {
    let centerNode: GraphNode | undefined = undefined;

    const localKey = normalizeMatchKey(options.localNoteId);
    // Search across all nodes by noteId, canonical id, or Turkish-normalized title
    for (const n of rawNodesMap.values()) {
      if (
        n.id === options.localNoteId ||
        n.noteId === options.localNoteId ||
        n.id === `node-${options.localNoteId}` ||
        normalizeMatchKey(n.title) === localKey
      ) {
        centerNode = n;
        break;
      }
    }

    if (centerNode) {
      const focalGraphId = centerNode.id; // Canonical graph node ID (e.g. node-xxx, ghost-yyy)
      centerNode.hopDistance = 0;

      const reachableNodes = new Map<string, number>(); // graphNode.id -> hop distance
      reachableNodes.set(focalGraphId, 0);

      let currentHop = new Set<string>([focalGraphId]);

      for (let hop = 1; hop <= options.localHopDepth; hop++) {
        const nextHop = new Set<string>();
        linksList.forEach((l) => {
          if (currentHop.has(l.source) && !reachableNodes.has(l.target)) {
            nextHop.add(l.target);
            reachableNodes.set(l.target, hop);
          }
          if (currentHop.has(l.target) && !reachableNodes.has(l.source)) {
            nextHop.add(l.source);
            reachableNodes.set(l.source, hop);
          }
        });
        currentHop = nextHop;
      }

      nodesList = nodesList.filter((n) => reachableNodes.has(n.id));
      nodesList.forEach((n) => {
        n.hopDistance = reachableNodes.get(n.id) ?? 0;
      });
      linksList = linksList.filter((l) => reachableNodes.has(l.source) && reachableNodes.has(l.target));
    }
  }

  // 5. General Filters
  if (!options.showOrphans && !options.localNoteId) {
    nodesList = nodesList.filter((n) => n.degree > 0);
    const activeIds = new Set(nodesList.map((n) => n.id));
    linksList = linksList.filter((l) => activeIds.has(l.source) && activeIds.has(l.target));
  }

  if (options.selectedFolderId) {
    const folderNoteIds = new Set(
      nodesList
        .filter((n) => !n.isTag && n.folderId === options.selectedFolderId)
        .map((n) => n.id)
    );
    const connectedTagIds = new Set<string>();
    linksList.forEach((l) => {
      if (l.type === 'tag') {
        if (folderNoteIds.has(l.target)) connectedTagIds.add(l.source);
        if (folderNoteIds.has(l.source)) connectedTagIds.add(l.target);
      }
    });
    nodesList = nodesList.filter((n) =>
      n.isTag ? connectedTagIds.has(n.id) : folderNoteIds.has(n.id)
    );
    const activeIds = new Set(nodesList.map((n) => n.id));
    linksList = linksList.filter((l) => activeIds.has(l.source) && activeIds.has(l.target));
  }

  if (options.selectedTag) {
    const tagKey = normalizeMatchKey(options.selectedTag);
    nodesList = nodesList.filter(
      (n) => n.tags.some((t) => normalizeMatchKey(t) === tagKey) || normalizeMatchKey(n.title) === `#${tagKey}`
    );
    const activeIds = new Set(nodesList.map((n) => n.id));
    linksList = linksList.filter((l) => activeIds.has(l.source) && activeIds.has(l.target));
  }

  // Wire node references to links
  const finalNodeMap = new Map<string, GraphNode>();
  nodesList.forEach((n) => finalNodeMap.set(n.id, n));

  linksList = linksList.filter((l) => {
    const s = finalNodeMap.get(l.source);
    const t = finalNodeMap.get(l.target);
    if (s && t) {
      l.sourceNode = s;
      l.targetNode = t;
      return true;
    }
    return false;
  });

  // Calculate telemetry stats
  const orphansCount = nodesList.filter((n) => n.degree === 0 && !n.isTag).length;
  const ghostsCount = nodesList.filter((n) => n.isGhost).length;
  const density = nodesList.length > 1
    ? (linksList.length / ((nodesList.length * (nodesList.length - 1)) / 2)) * 100
    : 0;

  let topConcept = 'Henüz Bağlantı Yok';
  let highestDegree = -1;
  nodesList.forEach((n) => {
    if (!n.isTag && n.degree > highestDegree) {
      highestDegree = n.degree;
      topConcept = n.title;
    }
  });

  return {
    nodes: nodesList,
    links: linksList,
    stats: {
      totalNodes: nodesList.length,
      totalLinks: linksList.length,
      totalOrphans: orphansCount,
      totalGhosts: ghostsCount,
      density: Math.round(density * 10) / 10,
      topConcept,
      clusterCount: Math.max(1, folderClusterMap.size),
    },
  };
}

/**
 * 60 FPS Organic Force-Directed Physics Step
 * Simulates Coulomb repulsion, Hooke springs, centering gravity, and soft boundary dampening
 */
export function stepSimulation(
  nodes: GraphNode[],
  links: GraphLink[],
  params: SimulationParams,
  alpha: number
): SimulationStepResult {
  if (alpha < 0.001) return { isSettled: true, maxVelocity: 0 };

  const nodeCount = nodes.length;
  if (nodeCount === 0) return { isSettled: true, maxVelocity: 0 };

  const isLargeGraph = nodeCount > 120;
  const maxRepulsionDistSq = isLargeGraph ? 650 * 650 : Infinity;
  const effectiveDamping = isLargeGraph ? Math.min(params.damping, 0.84) : params.damping;

  // 1. Center Gravity Force (keeps the galaxy centered)
  for (let i = 0; i < nodeCount; i++) {
    const n = nodes[i];
    if (n.pinned) continue;
    n.vx -= n.x * params.gravity * alpha;
    n.vy -= n.y * params.gravity * alpha;
  }

  // 2. Many-body Electrostatic Repulsion (Coulomb's Law with soft core & large-graph distance cutoff)
  for (let i = 0; i < nodeCount; i++) {
    const ni = nodes[i];
    for (let j = i + 1; j < nodeCount; j++) {
      const nj = nodes[j];
      const dx = nj.x - ni.x;
      const dy = nj.y - ni.y;
      const rawDistSq = dx * dx + dy * dy;
      if (rawDistSq > maxRepulsionDistSq) continue;
      const distSq = rawDistSq + 100;
      const dist = Math.sqrt(distSq);

      // Repulsion force
      const minDist = ni.radius + nj.radius + 16;
      let force = (params.repulsion * 50 * alpha) / distSq;

      // Collision avoidance boost
      if (dist < minDist) {
        force += ((minDist - dist) / minDist) * 1.5 * alpha;
      }

      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;

      if (!ni.pinned) {
        ni.vx -= fx / ni.mass;
        ni.vy -= fy / ni.mass;
      }
      if (!nj.pinned) {
        nj.vx += fx / nj.mass;
        nj.vy += fy / nj.mass;
      }
    }
  }

  // 3. Hooke's Spring Law along Edges
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    const s = link.sourceNode;
    const t = link.targetNode;
    if (!s || !t) continue;

    const dx = t.x - s.x;
    const dy = t.y - s.y;
    const dist = Math.sqrt(dx * dx + dy * dy) || 1;

    const targetDist = params.linkDistance * (link.type === 'tag' ? 0.75 : 1.0);
    const displacement = dist - targetDist;
    const springForce = displacement * 0.04 * link.strength * alpha;

    const fx = (dx / dist) * springForce;
    const fy = (dy / dist) * springForce;

    if (!s.pinned) {
      s.vx += fx / s.mass;
      s.vy += fy / s.mass;
    }
    if (!t.pinned) {
      t.vx -= fx / t.mass;
      t.vy -= fy / t.mass;
    }

    // Step pulse particles along synapses
    link.pulses.forEach((pulse) => {
      pulse.progress = (pulse.progress + pulse.speed * params.pulseSpeed) % 1;
    });
  }

  // 4. Velocity integration and dampening
  let maxVelocity = 0;
  for (let i = 0; i < nodeCount; i++) {
    const n = nodes[i];
    if (n.pinned) {
      n.vx = 0;
      n.vy = 0;
      continue;
    }

    n.vx *= effectiveDamping;
    n.vy *= effectiveDamping;

    // Velocity clamp to prevent sudden explodes
    const speed = Math.sqrt(n.vx * n.vx + n.vy * n.vy);
    const maxSpeed = 24;
    if (speed > maxSpeed) {
      n.vx = (n.vx / speed) * maxSpeed;
      n.vy = (n.vy / speed) * maxSpeed;
    }
    if (speed > maxVelocity) maxVelocity = speed;

    n.x += n.vx;
    n.y += n.vy;
  }

  const isSettled = alpha < 0.01 && maxVelocity < 0.08;
  return { isSettled, maxVelocity };
}
