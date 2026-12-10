const SVG_NS = 'http://www.w3.org/2000/svg';
const RING_STEP = 260;

/**
 * Escapes HTML special characters for safe tooltip rendering.
 */
function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function createSvgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, String(v));
    }
    return el;
}

/**
 * Draws dynamic world-space radar rings centered at (0, 0) inside #radar-world
 * for levels 1..maxDepth plus a 360-degree outer compass ring.
 */
export function renderRadarCompass(worldEl, maxDepth = 3, maxNodeRadius = 0) {
    if (!worldEl) return;
    worldEl.innerHTML = '';

    const effectiveDepth = Math.max(3, maxDepth);
    const rOuterRing = Math.max(effectiveDepth * RING_STEP + 140, maxNodeRadius + 100);

    // Subtle central X/Y crosshair axes
    worldEl.appendChild(
        createSvgEl('line', {
            x1: -rOuterRing,
            y1: 0,
            x2: rOuterRing,
            y2: 0,
            stroke: 'rgba(0, 255, 102, 0.18)',
            'stroke-width': 1,
            'vector-effect': 'non-scaling-stroke'
        })
    );
    worldEl.appendChild(
        createSvgEl('line', {
            x1: 0,
            y1: -rOuterRing,
            x2: 0,
            y2: rOuterRing,
            stroke: 'rgba(0, 255, 102, 0.18)',
            'stroke-width': 1,
            'vector-effect': 'non-scaling-stroke'
        })
    );

    // Dynamic concentric rings for each depth level 1..effectiveDepth
    for (let d = 1; d <= effectiveDepth; d++) {
        const r = d * RING_STEP;
        const opacity = d === 1 ? 0.28 : Math.max(0.14, 0.26 - d * 0.025);
        const attrs = {
            cx: 0,
            cy: 0,
            r,
            fill: 'none',
            stroke: `rgba(0, 255, 102, ${opacity.toFixed(2)})`,
            'stroke-width': 1.1,
            'vector-effect': 'non-scaling-stroke'
        };
        if (d > 1) {
            attrs['stroke-dasharray'] = d % 2 === 0 ? '4 6' : '4 8';
        }
        worldEl.appendChild(createSvgEl('circle', attrs));
    }

    // Outer 360-degree compass ring
    worldEl.appendChild(
        createSvgEl('circle', {
            cx: 0,
            cy: 0,
            r: rOuterRing,
            fill: 'none',
            stroke: 'rgba(230, 237, 243, 0.45)',
            'stroke-width': 1.2,
            'vector-effect': 'non-scaling-stroke'
        })
    );

    // 360-degree compass ticks every 5° (major every 30°)
    for (let deg = 0; deg < 360; deg += 5) {
        const isMajor = deg % 30 === 0;
        const rad = ((deg - 90) * Math.PI) / 180;
        const innerR = isMajor ? rOuterRing - 24 : rOuterRing - 11;

        worldEl.appendChild(
            createSvgEl('line', {
                x1: (innerR * Math.cos(rad)).toFixed(1),
                y1: (innerR * Math.sin(rad)).toFixed(1),
                x2: (rOuterRing * Math.cos(rad)).toFixed(1),
                y2: (rOuterRing * Math.sin(rad)).toFixed(1),
                stroke: isMajor ? 'rgba(235, 242, 248, 0.85)' : 'rgba(235, 242, 248, 0.36)',
                'stroke-width': isMajor ? 1.5 : 1,
                'vector-effect': 'non-scaling-stroke'
            })
        );
    }

    // Cardinal heading labels (000, 090, 180, 270)
    const headings = [
        { deg: 0, text: '000' },
        { deg: 90, text: '090' },
        { deg: 180, text: '180' },
        { deg: 270, text: '270' }
    ];
    const labelR = rOuterRing + 34;
    headings.forEach(({ deg, text }) => {
        const rad = ((deg - 90) * Math.PI) / 180;
        const label = createSvgEl('text', {
            x: (labelR * Math.cos(rad)).toFixed(1),
            y: (labelR * Math.sin(rad)).toFixed(1),
            class: 'radar-heading-label'
        });
        label.textContent = text;
        worldEl.appendChild(label);
    });

    // White lubber triangle at 000°
    worldEl.appendChild(
        createSvgEl('polygon', {
            points: `-8,${-rOuterRing - 12} 8,${-rOuterRing - 12} 0,${-rOuterRing + 2}`,
            fill: '#e6edf3'
        })
    );

    return rOuterRing;
}

/**
 * Builds an N-level recursive radial tree from hub -> categories -> branches* -> nodes.
 */
function buildGraphElements(data) {
    const hub = data.hub || {
        id: 'central-briefing',
        shortLabel: 'TORRE // BRIEFING',
        hoverText: ''
    };
    const categories = data.categories || [];
    const branches = data.branches || [];
    const nodes = data.nodes || [];
    const crossLinks = data.crossLinks || [];

    const catMap = new Map(categories.map((c) => [c.id, c]));

    // Tree indexing: parentGraphId -> child branch objects / video objects
    const childBranchesByParent = new Map();
    const childVideosByParent = new Map();
    const parentGraphIdMap = new Map(); // graphId -> parentGraphId

    const pushMap = (map, key, val) => {
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(val);
    };

    for (const br of branches) {
        const parentGraphId = catMap.has(br.parentId) ? `cat-${br.parentId}` : br.parentId;
        pushMap(childBranchesByParent, parentGraphId, br);
        parentGraphIdMap.set(br.id, parentGraphId);
    }

    for (const n of nodes) {
        const rawParent = n.parentId || n.categoryId;
        const parentGraphId = catMap.has(rawParent) ? `cat-${rawParent}` : rawParent;
        pushMap(childVideosByParent, parentGraphId, n);
        parentGraphIdMap.set(n.id, parentGraphId);
    }

    // Precompute recursive video count for any category/branch graphId
    const videoCountMemo = new Map();
    function getRecursiveVideoCount(graphId) {
        if (videoCountMemo.has(graphId)) return videoCountMemo.get(graphId);
        let total = (childVideosByParent.get(graphId) || []).length;
        for (const subBr of childBranchesByParent.get(graphId) || []) {
            total += getRecursiveVideoCount(subBr.id);
        }
        videoCountMemo.set(graphId, total);
        return total;
    }

    const elements = [];
    const childrenGraphIds = new Map(); // parentGraphId -> string[] of direct child graph IDs

    const registerChild = (parentId, childId) => {
        if (!childrenGraphIds.has(parentId)) childrenGraphIds.set(parentId, []);
        childrenGraphIds.get(parentId).push(childId);
    };

    // Level 0: Central Hub locked at (0, 0)
    elements.push({
        group: 'nodes',
        data: {
            id: hub.id,
            type: 'central-hub',
            depth: 0,
            radius: 0,
            label: hub.shortLabel || 'TORRE // BRIEFING',
            color: '#FFB300',
            hoverTitle: hub.shortLabel || 'TORRE // BRIEFING',
            hoverMeta: `BRIEFING DE CABINA · ${categories.length} SECTORES · ${nodes.length} VIDEOS`,
            hoverText: hub.hoverText || '',
            homeX: 0,
            homeY: 0
        },
        position: { x: 0, y: 0 },
        locked: true,
        classes: 'central-hub selected'
    });

    // Recursive layout builder for branches and leaf videos within inherited wedge
    function layoutDescendants(parentGraphId, parentX, parentY, depth, wedgeStart, wedgeEnd, catColor) {
        const subBranches = childBranchesByParent.get(parentGraphId) || [];
        const leafVideos = childVideosByParent.get(parentGraphId) || [];

        const wedgeSpan = wedgeEnd - wedgeStart;
        const nominalRadius = depth * RING_STEP;

        // Place direct sub-branches first (equispaced inside wedge)
        if (subBranches.length > 0) {
            const count = subBranches.length;
            const minBranchArc = 112;
            const usableSpan = Math.min(wedgeSpan * 0.86, Math.max(wedgeSpan * 0.72, ((count - 1) * minBranchArc) / nominalRadius));
            const effRadius =
                count > 1 && usableSpan > wedgeSpan * 0.92
                    ? Math.round((count - 1) * minBranchArc / Math.max(wedgeSpan * 0.86, 0.25))
                    : nominalRadius;

            const start = (wedgeStart + wedgeEnd) / 2 - usableSpan / 2;
            const step = count > 1 ? usableSpan / (count - 1) : 0;
            const childWedgeHalf = count > 1 ? Math.max(step * 0.48, wedgeSpan / (count * 2)) : wedgeSpan * 0.48;

            subBranches.forEach((br, idx) => {
                const angle = count === 1 ? (wedgeStart + wedgeEnd) / 2 : start + idx * step;
                const homeX = Math.round(effRadius * Math.cos(angle));
                const homeY = Math.round(effRadius * Math.sin(angle));

                const directSubs = (childBranchesByParent.get(br.id) || []).length;
                const totalVids = getRecursiveVideoCount(br.id);
                const countBadge =
                    directSubs > 0 ? `(${directSubs} SUBRAMAS)` : `(${totalVids})`;
                const hoverMeta =
                    directSubs > 0
                        ? `${directSubs} SUBRAMAS · ${totalVids} VIDEOS`
                        : `${totalVids} ${totalVids === 1 ? 'VIDEO' : 'VIDEOS'}`;

                registerChild(parentGraphId, br.id);

                elements.push({
                    group: 'nodes',
                    data: {
                        id: br.id,
                        type: 'branch',
                        categoryId: br.categoryId,
                        parentGraphId,
                        depth,
                        radius: effRadius,
                        label: `${br.label}\n${countBadge}`,
                        baseLabel: br.label,
                        color: catColor,
                        hoverTitle: br.label,
                        hoverMeta,
                        hoverText: br.hoverText || '',
                        homeX,
                        homeY,
                        parentX,
                        parentY
                    },
                    position: { x: parentX, y: parentY },
                    classes: 'branch-node collapsed-hidden'
                });

                elements.push({
                    group: 'edges',
                    data: {
                        id: `edge-${parentGraphId}-${br.id}`,
                        source: parentGraphId,
                        target: br.id,
                        color: catColor
                    },
                    classes: 'branch-edge'
                });

                layoutDescendants(
                    br.id,
                    homeX,
                    homeY,
                    depth + 1,
                    angle - childWedgeHalf,
                    angle + childWedgeHalf,
                    catColor
                );
            });
        }

        // Place direct leaf video nodes (staggered 2-tier if > 4 inside narrow wedge to guarantee 0 overlaps)
        if (leafVideos.length > 0) {
            const vidCount = leafVideos.length;
            const useTwoTiers = vidCount > 4;
            const innerCount = useTwoTiers ? Math.ceil(vidCount / 2) : vidCount;
            const outerCount = vidCount - innerCount;

            const minVidSpacing = 82;
            const maxTierCount = Math.max(innerCount, outerCount);
            const neededArc = (maxTierCount - 1) * minVidSpacing;
            const minSafeSpan = Math.max(wedgeSpan * 0.9, 0.36);

            // Bump radius slightly if wedge is narrow so 0 labels ever collide
            const baseR = Math.max(nominalRadius, Math.round(neededArc / minSafeSpan));
            const r1 = useTwoTiers ? baseR - 42 : baseR;
            const r2 = baseR + 48;

            const centerAngle = (wedgeStart + wedgeEnd) / 2;
            const span1 = innerCount <= 1 ? 0 : Math.min(Math.max(minSafeSpan, neededArc / r1), Math.PI * 0.55);
            const span2 = outerCount <= 1 ? 0 : Math.min(Math.max(minSafeSpan * 0.92, ((outerCount - 1) * minVidSpacing) / r2), Math.PI * 0.52);

            leafVideos.forEach((node, vIdx) => {
                let vAngle;
                let vRadius;

                if (vIdx < innerCount) {
                    const start = centerAngle - span1 / 2;
                    const step = innerCount > 1 ? span1 / (innerCount - 1) : 0;
                    vAngle = innerCount === 1 ? centerAngle : start + vIdx * step;
                    vRadius = r1;
                } else {
                    const oIdx = vIdx - innerCount;
                    const start = centerAngle - span2 / 2;
                    const step = outerCount > 1 ? span2 / (outerCount - 1) : 0;
                    vAngle = outerCount === 1 ? centerAngle : start + oIdx * step;
                    vRadius = r2;
                }

                const homeX = Math.round(vRadius * Math.cos(vAngle));
                const homeY = Math.round(vRadius * Math.sin(vAngle));

                registerChild(parentGraphId, node.id);

                elements.push({
                    group: 'nodes',
                    data: {
                        id: node.id,
                        type: 'topic',
                        categoryId: node.categoryId,
                        parentGraphId,
                        depth,
                        radius: vRadius,
                        label: node.shortLabel || node.title,
                        color: catMap.get(node.categoryId)?.color || catColor,
                        homeX,
                        homeY,
                        parentX,
                        parentY
                    },
                    position: { x: parentX, y: parentY },
                    classes: 'topic-node collapsed-hidden'
                });

                elements.push({
                    group: 'edges',
                    data: {
                        id: `edge-${parentGraphId}-${node.id}`,
                        source: parentGraphId,
                        target: node.id,
                        color: catColor
                    },
                    classes: 'video-edge'
                });
            });
        }
    }

    // Level 1: N Categories equispaced in 360° on Ring 1 (R = RING_STEP)
    const catCount = Math.max(categories.length, 1);
    const catWedgeRad = (2 * Math.PI) / catCount;

    categories.forEach((cat, catIdx) => {
        const catGraphId = `cat-${cat.id}`;
        const catAngle = -Math.PI / 2 + catIdx * catWedgeRad;
        const catX = Math.round(RING_STEP * Math.cos(catAngle));
        const catY = Math.round(RING_STEP * Math.sin(catAngle));

        const directBranches = (childBranchesByParent.get(catGraphId) || []).length;
        const totalVideos = getRecursiveVideoCount(catGraphId);

        elements.push({
            group: 'nodes',
            data: {
                id: catGraphId,
                type: 'category',
                categoryId: cat.id,
                depth: 1,
                radius: RING_STEP,
                label: `${cat.label}\n(${directBranches} RAMAS)`,
                baseLabel: cat.label,
                color: cat.color,
                hoverTitle: cat.label,
                hoverMeta: `${directBranches} RAMAS · ${totalVideos} VIDEOS`,
                hoverText: cat.hoverText || cat.description || '',
                homeX: catX,
                homeY: catY
            },
            position: { x: catX, y: catY },
            classes: 'category-node'
        });

        elements.push({
            group: 'edges',
            data: {
                id: `edge-hub-${cat.id}`,
                source: hub.id,
                target: catGraphId,
                color: cat.color
            },
            classes: 'hub-cat-edge'
        });

        layoutDescendants(
            catGraphId,
            catX,
            catY,
            2,
            catAngle - catWedgeRad / 2,
            catAngle + catWedgeRad / 2,
            cat.color
        );
    });

    crossLinks.forEach((link, idx) => {
        const srcExists = nodes.some((n) => n.id === link.source);
        const tgtExists = nodes.some((n) => n.id === link.target);
        if (!srcExists || !tgtExists) return;

        elements.push({
            group: 'edges',
            data: {
                id: `cross-${idx}-${link.source}-${link.target}`,
                source: link.source,
                target: link.target,
                label: link.label || ''
            },
            classes: 'cross-link'
        });
    });

    return { elements, childrenGraphIds, parentGraphIdMap };
}

/**
 * Initializes the recursive N-level Cytoscape Navigation Display (ND) radar graph
 * with dynamic world-space SVG radar rings and HUD hover tooltips.
 */
export function createRadarGraph(containerEl, data, callbacks = {}) {
    if (typeof window.cytoscape !== 'function') {
        throw new Error('Cytoscape.js no se cargó desde el CDN.');
    }

    const hubId = data.hub?.id || 'central-briefing';
    const { elements, childrenGraphIds, parentGraphIdMap } = buildGraphElements(data);
    const expandedIds = new Set();
    let selectedNodeId = hubId;
    let currentOuterRadius = 3 * RING_STEP + 140;
    let isFlightPlanActive = false;
    let activePlanNodes = [];
    let lastRenderedDepth = 0;
    let lastRenderedOuterRadius = 0;
    let radarRafPending = false;

    const tooltipEl = document.getElementById('radar-hud-tooltip');
    const radarWorldEl = document.getElementById('radar-world');
    const radarPlaneWorldEl = document.getElementById('radar-plane-world');
    const ndScreenEl = containerEl.closest('.nd-screen') || containerEl.parentElement;

    const planeState = {
        x: 0,
        y: 0,
        angleDeg: 0,
        rafId: null,
        trailTimer: null
    };

    const cy = window.cytoscape({
        container: containerEl,
        elements,
        layout: {
            name: 'preset',
            fit: false
        },
        minZoom: 0.16,
        maxZoom: 2.2,
        wheelSensitivity: 0.22,
        boxSelectionEnabled: false,
        autoungrabify: false,
        style: [
            {
                selector: 'node.central-hub',
                style: {
                    'shape': 'ellipse',
                    'width': 118,
                    'height': 118,
                    'background-color': '#1f1604',
                    'background-opacity': 0.92,
                    'border-width': 3,
                    'border-color': '#FFB300',
                    'shadow-blur': 26,
                    'shadow-color': '#FFB300',
                    'shadow-opacity': 0.85,
                    'label': 'data(label)',
                    'color': '#fff6df',
                    'font-family': 'Share Tech Mono, JetBrains Mono, monospace',
                    'font-size': 11,
                    'text-valign': 'center',
                    'text-halign': 'center',
                    'text-wrap': 'wrap',
                    'text-max-width': 96,
                    'line-height': 1.2,
                    'overlay-opacity': 0,
                    'z-index': 20
                }
            },
            {
                selector: 'node.central-hub.selected',
                style: {
                    'underlay-shape': 'ellipse',
                    'underlay-color': '#FFB300',
                    'underlay-opacity': 0.25,
                    'underlay-padding': 9
                }
            },
            {
                selector: 'node.category-node',
                style: {
                    'shape': 'ellipse',
                    'width': 112,
                    'height': 112,
                    'background-color': 'data(color)',
                    'background-opacity': 0.14,
                    'border-width': 2.8,
                    'border-color': 'data(color)',
                    'shadow-blur': 22,
                    'shadow-color': 'data(color)',
                    'shadow-opacity': 0.72,
                    'label': 'data(label)',
                    'color': '#ecf7ff',
                    'font-family': 'Share Tech Mono, JetBrains Mono, monospace',
                    'font-size': 10,
                    'text-valign': 'center',
                    'text-halign': 'center',
                    'text-wrap': 'wrap',
                    'text-max-width': 92,
                    'line-height': 1.2,
                    'overlay-opacity': 0
                }
            },
            {
                selector: 'node.category-node.expanded',
                style: {
                    'background-opacity': 0.24,
                    'border-width': 3.5,
                    'shadow-blur': 28,
                    'shadow-opacity': 0.92
                }
            },
            {
                selector: 'node.branch-node',
                style: {
                    'shape': 'ellipse',
                    'width': 88,
                    'height': 88,
                    'background-color': '#060c12',
                    'background-opacity': 0.94,
                    'border-width': 2,
                    'border-color': 'data(color)',
                    'border-style': 'dashed',
                    'shadow-blur': 14,
                    'shadow-color': 'data(color)',
                    'shadow-opacity': 0.5,
                    'label': 'data(label)',
                    'color': '#e4f2fb',
                    'font-family': 'Share Tech Mono, JetBrains Mono, monospace',
                    'font-size': 9.2,
                    'text-valign': 'center',
                    'text-halign': 'center',
                    'text-wrap': 'wrap',
                    'text-max-width': 74,
                    'line-height': 1.15,
                    'overlay-opacity': 0
                }
            },
            {
                selector: 'node.branch-node.expanded',
                style: {
                    'border-style': 'solid',
                    'border-width': 2.8,
                    'shadow-blur': 22,
                    'shadow-opacity': 0.85
                }
            },
            {
                selector: 'node.topic-node',
                style: {
                    'shape': 'ellipse',
                    'width': 64,
                    'height': 64,
                    'background-color': '#03070b',
                    'background-opacity': 0.95,
                    'border-width': 1.7,
                    'border-color': 'data(color)',
                    'shadow-blur': 9,
                    'shadow-color': 'data(color)',
                    'shadow-opacity': 0.35,
                    'label': 'data(label)',
                    'color': '#dde9f5',
                    'font-family': 'Share Tech Mono, JetBrains Mono, monospace',
                    'font-size': 8.6,
                    'text-valign': 'center',
                    'text-halign': 'center',
                    'text-wrap': 'wrap',
                    'text-max-width': 54,
                    'line-height': 1.12,
                    'overlay-opacity': 0,
                    'transition-property': 'border-width, shadow-blur, shadow-opacity, opacity',
                    'transition-duration': '0.2s'
                }
            },
            {
                selector: 'node.topic-node.explored',
                style: {
                    'background-color': '#071c14',
                    'border-width': 3,
                    'shadow-blur': 20,
                    'shadow-opacity': 0.92,
                    'color': '#ffffff'
                }
            },
            {
                selector: 'node.topic-node.selected',
                style: {
                    'border-width': 3.4,
                    'underlay-shape': 'ellipse',
                    'underlay-color': 'data(color)',
                    'underlay-opacity': 0.26,
                    'underlay-padding': 7,
                    'z-index': 15
                }
            },
            {
                selector: 'node.topic-node.search-match',
                style: {
                    'border-width': 3.4,
                    'border-color': '#00E5FF',
                    'underlay-shape': 'ellipse',
                    'underlay-color': '#00E5FF',
                    'underlay-opacity': 0.28,
                    'underlay-padding': 8,
                    'z-index': 16
                }
            },
            {
                selector: 'node.topic-node.flight-plan-node',
                style: {
                    'underlay-shape': 'ellipse',
                    'underlay-color': '#FF2E93',
                    'underlay-opacity': 0.22,
                    'underlay-padding': 6
                }
            },
            {
                selector: 'node.search-dimmed',
                style: {
                    'opacity': 0.24
                }
            },
            {
                selector: 'node.collapsed-hidden',
                style: {
                    'display': 'none'
                }
            },
            {
                selector: '.flight-plan-hidden',
                style: {
                    'display': 'none'
                }
            },
            {
                selector: 'edge.hub-cat-edge',
                style: {
                    'width': 2.2,
                    'line-color': 'data(color)',
                    'opacity': 0.72,
                    'curve-style': 'straight',
                    'overlay-opacity': 0
                }
            },
            {
                selector: 'edge.branch-edge',
                style: {
                    'width': 1.8,
                    'line-color': 'data(color)',
                    'opacity': 0.62,
                    'curve-style': 'straight',
                    'overlay-opacity': 0
                }
            },
            {
                selector: 'edge.video-edge',
                style: {
                    'width': 1.3,
                    'line-color': 'data(color)',
                    'opacity': 0.48,
                    'curve-style': 'straight',
                    'overlay-opacity': 0
                }
            },
            {
                selector: 'edge.cross-link',
                style: {
                    'width': 2,
                    'line-color': '#FF2E93',
                    'line-style': 'dashed',
                    'line-dash-pattern': [6, 5],
                    'curve-style': 'unbundled-bezier',
                    'control-point-distances': [-32],
                    'control-point-weights': [0.5],
                    'opacity': 0.85,
                    'overlay-opacity': 0
                }
            },
            {
                selector: 'edge.flight-plan-edge',
                style: {
                    'width': 2.8,
                    'line-color': '#FF2E93',
                    'target-arrow-color': '#FF2E93',
                    'target-arrow-shape': 'triangle',
                    'arrow-scale': 0.9,
                    'line-style': 'dashed',
                    'line-dash-pattern': [8, 5],
                    'curve-style': 'bezier',
                    'opacity': 0.96,
                    'z-index': 12,
                    'overlay-opacity': 0
                }
            },
            {
                selector: 'node.isolated-context-parent',
                style: {
                    'opacity': 0.25,
                    'z-index': 3
                }
            },
            {
                selector: 'edge.isolated-context-edge',
                style: {
                    'width': 1.2,
                    'line-color': 'data(color)',
                    'line-style': 'dotted',
                    'opacity': 0.22,
                    'curve-style': 'straight',
                    'z-index': 2,
                    'overlay-opacity': 0
                }
            }
        ]
    });

    // Plane SVG Marker & Contrail Helpers
    let planeMarkerEl = null;
    let planeTrailEl = null;

    function ensurePlaneElements() {
        if (!radarPlaneWorldEl || planeMarkerEl) return;
        radarPlaneWorldEl.innerHTML = '';

        planeTrailEl = createSvgEl('line', {
            class: 'plane-trail hidden',
            x1: 0,
            y1: 0,
            x2: 0,
            y2: 0
        });

        planeMarkerEl = createSvgEl('g', {
            class: 'plane-icon',
            transform: 'translate(0, 0) rotate(0)'
        });

        // Crisp avionic jet silhouette pointing right (+X / 0 deg)
        planeMarkerEl.appendChild(
            createSvgEl('path', {
                d: 'M 19 0 L 5 -4 L -5 -16 L -10 -16 L -4 -3 L -14 -2 L -18 -7 L -21 -7 L -18 0 L -21 7 L -18 7 L -14 2 L -4 3 L -10 16 L -5 16 L 5 4 Z',
                fill: '#ffffff',
                stroke: '#00E5FF',
                'stroke-width': 1.4,
                'stroke-linejoin': 'round'
            })
        );

        radarPlaneWorldEl.appendChild(planeTrailEl);
        radarPlaneWorldEl.appendChild(planeMarkerEl);
    }

    function updatePlaneVisual() {
        if (!planeMarkerEl) return;
        planeMarkerEl.setAttribute(
            'transform',
            `translate(${planeState.x.toFixed(1)}, ${planeState.y.toFixed(1)}) rotate(${planeState.angleDeg.toFixed(1)})`
        );
    }

    function placePlaneAt(nodeId, nextTargetId = null) {
        if (!radarPlaneWorldEl) return;
        ensurePlaneElements();
        if (planeState.rafId) {
            cancelAnimationFrame(planeState.rafId);
            planeState.rafId = null;
        }
        if (planeState.trailTimer) {
            clearTimeout(planeState.trailTimer);
            planeState.trailTimer = null;
        }

        const ele = cy.getElementById(nodeId);
        if (ele.empty()) return;
        const pos = ele.position();
        planeState.x = pos.x;
        planeState.y = pos.y;
        planeState.angleDeg = 0;

        if (nextTargetId) {
            const nextEle = cy.getElementById(nextTargetId);
            if (!nextEle.empty()) {
                const np = nextEle.position();
                planeState.angleDeg = (Math.atan2(np.y - pos.y, np.x - pos.x) * 180) / Math.PI;
            }
        }

        if (planeTrailEl) {
            planeTrailEl.classList.add('hidden');
        }
        radarPlaneWorldEl.classList.remove('hidden');
        updatePlaneVisual();
    }

    function flyPlaneTo(targetId) {
        if (!radarPlaneWorldEl || !isFlightPlanActive) return;
        ensurePlaneElements();
        const targetEle = cy.getElementById(targetId);
        if (targetEle.empty()) return;

        const startX = planeState.x;
        const startY = planeState.y;
        const endPos = targetEle.position();
        const dx = endPos.x - startX;
        const dy = endPos.y - startY;

        if (Math.hypot(dx, dy) < 2) {
            placePlaneAt(targetId);
            return;
        }

        if (planeState.rafId) {
            cancelAnimationFrame(planeState.rafId);
        }
        if (planeState.trailTimer) {
            clearTimeout(planeState.trailTimer);
        }

        const targetAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
        planeState.angleDeg = targetAngle;

        if (planeTrailEl) {
            planeTrailEl.setAttribute('x1', startX.toFixed(1));
            planeTrailEl.setAttribute('y1', startY.toFixed(1));
            planeTrailEl.setAttribute('x2', startX.toFixed(1));
            planeTrailEl.setAttribute('y2', startY.toFixed(1));
            planeTrailEl.style.opacity = '0.9';
            planeTrailEl.classList.remove('hidden');
        }

        const duration = 450;
        const t0 = performance.now();

        const easeInOutCubic = (t) =>
            t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

        function step(now) {
            const raw = Math.min(1, (now - t0) / duration);
            const eased = easeInOutCubic(raw);

            planeState.x = startX + dx * eased;
            planeState.y = startY + dy * eased;
            updatePlaneVisual();

            if (planeTrailEl) {
                planeTrailEl.setAttribute('x2', planeState.x.toFixed(1));
                planeTrailEl.setAttribute('y2', planeState.y.toFixed(1));
                planeTrailEl.style.opacity = String((0.9 * (1 - raw * 0.65)).toFixed(2));
            }

            if (raw < 1) {
                planeState.rafId = requestAnimationFrame(step);
            } else {
                planeState.rafId = null;
                if (planeTrailEl) {
                    planeTrailEl.style.opacity = '0';
                    planeState.trailTimer = setTimeout(() => {
                        planeTrailEl.classList.add('hidden');
                    }, 180);
                }
            }
        }

        radarPlaneWorldEl.classList.remove('hidden');
        planeState.rafId = requestAnimationFrame(step);
    }

    function hidePlane() {
        if (planeState.rafId) {
            cancelAnimationFrame(planeState.rafId);
            planeState.rafId = null;
        }
        if (planeState.trailTimer) {
            clearTimeout(planeState.trailTimer);
            planeState.trailTimer = null;
        }
        if (radarPlaneWorldEl) {
            radarPlaneWorldEl.classList.add('hidden');
        }
    }

    // 1:1 World-Space SVG Radar Sync (rAF-throttled, transform-only)
    function applyRadarTransform() {
        const pan = cy.pan();
        const zoom = cy.zoom();
        const t = `translate(${pan.x}, ${pan.y}) scale(${zoom})`;
        if (radarWorldEl) {
            radarWorldEl.setAttribute('transform', t);
        }
        if (radarPlaneWorldEl) {
            radarPlaneWorldEl.setAttribute('transform', t);
        }
    }

    function syncRadar() {
        if (radarRafPending || !radarWorldEl) return;
        radarRafPending = true;
        requestAnimationFrame(() => {
            radarRafPending = false;
            applyRadarTransform();
        });
    }

    function updateDynamicRadarRings() {
        let maxDepth = 1;
        let maxRadius = RING_STEP;
        cy.nodes().forEach((n) => {
            const pId = n.data('parentGraphId');
            const isTargetVisible = !n.hasClass('flight-plan-hidden') && (!pId || expandedIds.has(pId));
            if (!isTargetVisible) return;
            const d = n.data('depth') || 0;
            const r = n.data('radius') || 0;
            if (d > maxDepth) maxDepth = d;
            if (r > maxRadius) maxRadius = r;
        });

        const effectiveDepth = Math.max(3, maxDepth);
        const targetOuter = Math.max(effectiveDepth * RING_STEP + 140, maxRadius + 100);
        if (effectiveDepth === lastRenderedDepth && targetOuter === lastRenderedOuterRadius) {
            return;
        }

        lastRenderedDepth = effectiveDepth;
        lastRenderedOuterRadius = targetOuter;

        if (radarWorldEl) {
            radarWorldEl.style.opacity = '0.35';
            currentOuterRadius = renderRadarCompass(radarWorldEl, effectiveDepth, maxRadius) || currentOuterRadius;
            requestAnimationFrame(() => {
                radarWorldEl.style.opacity = '1';
            });
        } else {
            currentOuterRadius = renderRadarCompass(radarWorldEl, effectiveDepth, maxRadius) || currentOuterRadius;
        }
    }

    cy.on('pan zoom resize', syncRadar);
    cy.on('grab', () => cy.stop(false));

    // HUD Tooltip helpers
    function hideTooltip() {
        if (tooltipEl) {
            tooltipEl.classList.add('hidden');
        }
    }

    function showTooltipForNode(node) {
        if (!tooltipEl || !ndScreenEl) return;
        const d = node.data();
        if (!d.hoverTitle && !d.hoverText) return;

        const accent = d.color || '#00E5FF';
        tooltipEl.style.borderColor = accent;
        tooltipEl.innerHTML = `
            <div class="hud-tip-title" style="color: ${escapeHtml(accent)}">${escapeHtml(d.hoverTitle)}</div>
            ${d.hoverMeta ? `<div class="hud-tip-meta">${escapeHtml(d.hoverMeta)}</div>` : ''}
            ${d.hoverText ? `<div class="hud-tip-body">${escapeHtml(d.hoverText)}</div>` : ''}
        `;
        tooltipEl.classList.remove('hidden');

        const pos = node.renderedPosition();
        const nodeH = node.renderedHeight();
        const bounds = ndScreenEl.getBoundingClientRect();
        const tipW = tooltipEl.offsetWidth || 260;
        const tipH = tooltipEl.offsetHeight || 88;
        const pad = 12;

        let left = pos.x - tipW / 2;
        let top = pos.y - nodeH / 2 - tipH - 12;

        if (top < pad) {
            top = pos.y + nodeH / 2 + 12;
        }
        left = Math.max(pad, Math.min(left, bounds.width - tipW - pad));
        top = Math.max(pad, Math.min(top, bounds.height - tipH - pad));

        tooltipEl.style.left = `${Math.round(left)}px`;
        tooltipEl.style.top = `${Math.round(top)}px`;
    }

    function computeHubCenteredZoom(eles, padding = 48) {
        const w = cy.width();
        const h = cy.height();
        if (w <= 0 || h <= 0) return 1;

        const targetNodes = (eles && !eles.empty() ? eles : cy.elements(':visible')).nodes();
        if (targetNodes.empty()) return 1;

        let maxAbsX = RING_STEP + 75;
        let maxAbsY = RING_STEP + 75;

        if (expandedIds.size > 0) {
            const outerExtent = currentOuterRadius + 46;
            maxAbsX = Math.max(maxAbsX, outerExtent);
            maxAbsY = Math.max(maxAbsY, outerExtent);
        }

        targetNodes.forEach((n) => {
            const x = n.data('homeX') ?? n.position('x');
            const y = n.data('homeY') ?? n.position('y');
            const halfW = (n.outerWidth() || 70) / 2;
            const halfH = (n.outerHeight() || 70) / 2;
            maxAbsX = Math.max(maxAbsX, Math.abs(x) + halfW);
            maxAbsY = Math.max(maxAbsY, Math.abs(y) + halfH);
        });

        const availHalfW = Math.max(80, w / 2 - padding);
        const availHalfH = Math.max(80, h / 2 - padding);
        const rawZoom = Math.min(availHalfW / maxAbsX, availHalfH / maxAbsY);
        const maxBalanced = expandedIds.size === 0 ? 1.0 : 1.1;

        return Math.max(cy.minZoom(), Math.min(rawZoom, maxBalanced));
    }

    function fitElements(eles, duration = 280) {
        if (isFlightPlanActive) {
            const routeNodes = cy.collection(activePlanNodes.map((id) => cy.getElementById(id)));
            const w = cy.width();
            const h = cy.height();
            if (w > 0 && h > 0 && !routeNodes.empty()) {
                let maxAbsX = 120;
                let maxAbsY = 120;
                routeNodes.forEach((n) => {
                    const p = n.position();
                    maxAbsX = Math.max(maxAbsX, Math.abs(p.x) + 60);
                    maxAbsY = Math.max(maxAbsY, Math.abs(p.y) + 60);
                });
                const zoom = Math.max(
                    cy.minZoom(),
                    Math.min((w / 2 - 56) / maxAbsX, (h / 2 - 56) / maxAbsY, 1.05)
                );
                const pan = { x: w / 2, y: h / 2 };
                cy.stop(true);
                if (duration <= 0) {
                    cy.viewport({ zoom, pan });
                    syncRadar();
                } else {
                    cy.animate({ zoom, pan }, { duration, easing: 'ease-out-cubic' });
                }
            }
            return;
        }

        const w = cy.width();
        const h = cy.height();
        if (w <= 0 || h <= 0) return;

        const padding = expandedIds.size === 0 ? 54 : 38;
        const targetZoom = computeHubCenteredZoom(eles, padding);
        const targetPan = { x: w / 2, y: h / 2 };

        cy.stop(true);
        if (duration <= 0) {
            cy.viewport({ zoom: targetZoom, pan: targetPan });
            applyRadarTransform();
            return;
        }
        cy.animate(
            { zoom: targetZoom, pan: targetPan },
            { duration, easing: 'ease-out-cubic' }
        );
    }

    // Initial dynamic radar + centered view
    updateDynamicRadarRings();
    fitElements(cy.elements(':visible'), 0);

    function expandContainerNode(nodeId, animate = true, autoFit = true) {
        const parentNode = cy.getElementById(nodeId);
        if (parentNode.empty() || expandedIds.has(nodeId)) return;

        const childIds = childrenGraphIds.get(nodeId) || [];
        const childEles = cy.collection(childIds.map((id) => cy.getElementById(id)));

        expandedIds.add(nodeId);
        parentNode.addClass('expanded');

        const parentPos = parentNode.position();
        if (animate && !childEles.empty()) {
            cy.stop(false);
            childEles.forEach((child) => {
                child.stop(true);
                child.position({ x: parentPos.x, y: parentPos.y });
                child.style('opacity', 0);
                child.removeClass('collapsed-hidden');
                child.animate(
                    {
                        position: { x: child.data('homeX'), y: child.data('homeY') },
                        style: { opacity: 1 }
                    },
                    {
                        duration: 220,
                        easing: 'ease-out-cubic',
                        complete: () => {
                            child.removeStyle('opacity');
                        }
                    }
                );
            });
            updateDynamicRadarRings();
            if (autoFit) fitElements(cy.elements(':visible'), 240);
        } else {
            childEles.forEach((child) => {
                child.removeStyle('opacity');
                child.removeClass('collapsed-hidden');
                child.position({ x: child.data('homeX'), y: child.data('homeY') });
            });
            updateDynamicRadarRings();
            if (autoFit) fitElements(cy.elements(':visible'), 0);
        }
    }

    function collapseContainerNode(nodeId, animate = true, autoFit = true) {
        const parentNode = cy.getElementById(nodeId);
        if (parentNode.empty() || !expandedIds.has(nodeId)) return;

        const childIds = childrenGraphIds.get(nodeId) || [];
        // Recursively hide expanded descendant branches immediately
        childIds.forEach((cid) => {
            if (expandedIds.has(cid)) {
                collapseContainerNode(cid, false, false);
            }
        });

        expandedIds.delete(nodeId);
        parentNode.removeClass('expanded');

        const childEles = cy.collection(childIds.map((id) => cy.getElementById(id)));
        const parentPos = parentNode.position();

        if (animate && !childEles.empty()) {
            cy.stop(false);
            childEles.forEach((child) => {
                child.stop(true);
                child.animate(
                    {
                        position: { x: parentPos.x, y: parentPos.y },
                        style: { opacity: 0 }
                    },
                    {
                        duration: 150,
                        easing: 'ease-in-cubic',
                        complete: () => {
                            if (!expandedIds.has(nodeId)) {
                                child.addClass('collapsed-hidden');
                            }
                            child.removeStyle('opacity');
                        }
                    }
                );
            });
            updateDynamicRadarRings();
            if (autoFit) fitElements(cy.elements(':visible'), 240);
        } else {
            childEles.addClass('collapsed-hidden');
            childEles.removeStyle('opacity');
            updateDynamicRadarRings();
            if (autoFit) fitElements(cy.elements(':visible'), 0);
        }
    }

    function ensureNodeVisible(nodeId, autoFit = false) {
        if (nodeId === hubId || cy.getElementById(nodeId).empty()) return;

        // Walk parentGraphIdMap upward to root category
        const ancestors = [];
        let cur = parentGraphIdMap.get(nodeId);
        while (cur) {
            ancestors.unshift(cur);
            cur = parentGraphIdMap.get(cur);
        }

        ancestors.forEach((ancId) => {
            if (!expandedIds.has(ancId)) {
                expandContainerNode(ancId, false, false);
            }
        });

        if (autoFit) {
            fitElements(cy.elements(':visible'), 260);
        }
    }

    // Hover HUD bindings (hub, categories, and any branch)
    cy.on('mouseover', 'node.central-hub, node.category-node, node.branch-node', (evt) => {
        showTooltipForNode(evt.target);
    });
    cy.on('mouseout', 'node.central-hub, node.category-node, node.branch-node', hideTooltip);
    cy.on('drag pan zoom', hideTooltip);

    // Click / Tap bindings
    cy.on('tap', 'node.central-hub', () => {
        hideTooltip();
        selectHub();
        if (typeof callbacks.onSelectHub === 'function') {
            callbacks.onSelectHub();
        }
    });

    cy.on('tap', 'node.category-node, node.branch-node', (evt) => {
        hideTooltip();
        const nodeId = evt.target.id();
        const parentId = evt.target.data('parentGraphId');
        const willExpand = !expandedIds.has(nodeId);

        if (willExpand) {
            if (evt.target.hasClass('category-node')) {
                // Collapse other expanded categories so radial radar stays uncluttered
                for (const otherId of [...expandedIds]) {
                    const otherEle = cy.getElementById(otherId);
                    if (otherId !== nodeId && otherEle.hasClass('category-node')) {
                        collapseContainerNode(otherId, false, false);
                    }
                }
            } else if (parentId) {
                // Collapse sibling branches under the same parent
                for (const sibId of childrenGraphIds.get(parentId) || []) {
                    if (sibId !== nodeId && expandedIds.has(sibId)) {
                        collapseContainerNode(sibId, false, false);
                    }
                }
            }
            expandContainerNode(nodeId, true, true);
        } else {
            collapseContainerNode(nodeId, true, true);
        }
    });

    cy.on('tap', 'node.topic-node', (evt) => {
        hideTooltip();
        const nodeId = evt.target.id();
        selectNode(nodeId);
        if (isFlightPlanActive) {
            flyPlaneTo(nodeId);
            cy.stop(false);
            cy.animate(
                {
                    center: { eles: evt.target },
                    zoom: Math.max(cy.zoom(), 1.1)
                },
                { duration: 240, easing: 'ease-out-cubic' }
            );
        } else {
            cy.stop(false);
            cy.animate(
                {
                    center: { eles: evt.target },
                    zoom: Math.max(cy.zoom(), 1.35)
                },
                { duration: 240, easing: 'ease-out-cubic' }
            );
        }
        if (typeof callbacks.onSelectNode === 'function') {
            callbacks.onSelectNode(nodeId);
        }
    });

    function selectHub() {
        cy.nodes('.selected').removeClass('selected');
        selectedNodeId = hubId;
        const hubNode = cy.getElementById(hubId);
        if (!hubNode.empty()) {
            hubNode.addClass('selected');
        }
    }

    function selectNode(nodeId) {
        cy.nodes('.selected').removeClass('selected');
        selectedNodeId = nodeId || null;
        if (!nodeId) return;
        if (nodeId === hubId) {
            selectHub();
            return;
        }
        if (!isFlightPlanActive) {
            ensureNodeVisible(nodeId, false);
        }
        const ele = cy.getElementById(nodeId);
        if (!ele.empty()) {
            ele.addClass('selected');
        }
    }

    function focusNode(nodeId, select = true) {
        if (nodeId === hubId) {
            selectHub();
            fitElements(cy.elements(':visible'), 300);
            return;
        }
        if (!isFlightPlanActive) {
            ensureNodeVisible(nodeId, false);
        }
        if (select) {
            selectNode(nodeId);
        }
        const ele = cy.getElementById(nodeId);
        if (ele.empty()) return;

        const targetZoom = Math.min(Math.max(cy.zoom(), 0.72), 1.25);
        cy.stop(true);
        cy.animate(
            {
                center: { eles: ele },
                zoom: targetZoom
            },
            { duration: 340, easing: 'ease-out-cubic' }
        );
    }

    function setExploredSet(exploredSet) {
        cy.nodes('node.topic-node').forEach((node) => {
            if (exploredSet.has(node.id())) {
                node.addClass('explored');
            } else {
                node.removeClass('explored');
            }
        });
    }

    function highlightSearch(matchingIds) {
        const allTopics = cy.nodes('node.topic-node');
        allTopics.removeClass('search-match search-dimmed');

        if (!matchingIds) {
            return;
        }

        if (matchingIds.length === 0) {
            allTopics.addClass('search-dimmed');
            return;
        }

        const matchSet = new Set(matchingIds);
        allTopics.forEach((node) => {
            if (matchSet.has(node.id())) {
                ensureNodeVisible(node.id(), false);
                node.addClass('search-match');
            } else {
                node.addClass('search-dimmed');
            }
        });

        const primary = cy.getElementById(matchingIds[0]);
        if (!primary.empty()) {
            cy.stop(true);
            cy.animate(
                {
                    center: { eles: primary },
                    zoom: Math.max(cy.zoom(), 0.72)
                },
                { duration: 300, easing: 'ease-out-cubic' }
            );
        }
    }

    function exitFlightPlanMode(animate = true) {
        hidePlane();
        cy.edges('.flight-plan-edge, .isolated-context-edge').remove();
        cy.nodes('.flight-plan-node').removeClass('flight-plan-node');
        cy.nodes('.isolated-context-parent').removeClass('isolated-context-parent');

        activePlanNodes.forEach((id) => {
            const n = cy.getElementById(id);
            if (!n.empty() && n.data('origLabel')) {
                n.data('label', n.data('origLabel'));
            }
        });
        activePlanNodes = [];
        isFlightPlanActive = false;

        cy.elements('.flight-plan-hidden').removeClass('flight-plan-hidden');

        cy.nodes().forEach((n) => {
            if (n.id() === hubId || n.hasClass('category-node')) {
                n.removeClass('collapsed-hidden');
                n.position({ x: n.data('homeX'), y: n.data('homeY') });
            } else {
                const pId = n.data('parentGraphId');
                if (pId && expandedIds.has(pId)) {
                    n.removeClass('collapsed-hidden');
                    n.position({ x: n.data('homeX'), y: n.data('homeY') });
                } else {
                    n.addClass('collapsed-hidden');
                    n.position({ x: n.data('parentX') ?? 0, y: n.data('parentY') ?? 0 });
                }
            }
        });

        updateDynamicRadarRings();
        fitElements(cy.elements(':visible'), animate ? 260 : 0);
    }

    function enterIsolatedRoute({ id, startNodeId, nodeIds, edges }) {
        if (isFlightPlanActive) {
            exitFlightPlanMode(false);
        }

        const validSet = new Set(
            (nodeIds || []).filter((nid) => !cy.getElementById(nid).empty())
        );
        if (validSet.size === 0) return;

        const rootId = startNodeId && validSet.has(startNodeId) ? startNodeId : [...validSet][0];
        const rawEdges = (edges || []).filter(
            ([s, t]) => validSet.has(s) && validSet.has(t) && s !== t
        );

        // Build adjacency list and BFS levels from rootId for clean hierarchical left-to-right tree
        const adj = new Map([...validSet].map((nid) => [nid, []]));
        rawEdges.forEach(([s, t]) => {
            adj.get(s).push(t);
        });

        const levelOf = new Map();
        const bfsOrder = [];
        const bfsParent = new Map();
        const queue = [rootId];
        levelOf.set(rootId, 0);

        while (queue.length > 0) {
            const cur = queue.shift();
            bfsOrder.push(cur);
            const curLvl = levelOf.get(cur);
            for (const nxt of adj.get(cur) || []) {
                if (!levelOf.has(nxt)) {
                    levelOf.set(nxt, curLvl + 1);
                    bfsParent.set(nxt, cur);
                    queue.push(nxt);
                }
            }
        }

        // Include any remaining nodes not reached via directed edges
        for (const nid of validSet) {
            if (!levelOf.has(nid)) {
                levelOf.set(nid, 0);
                bfsOrder.push(nid);
            }
        }

        const nodesByLevel = new Map();
        let maxLevel = 0;
        bfsOrder.forEach((nid) => {
            const lvl = levelOf.get(nid);
            if (lvl > maxLevel) maxLevel = lvl;
            if (!nodesByLevel.has(lvl)) nodesByLevel.set(lvl, []);
            nodesByLevel.get(lvl).push(nid);
        });

        isFlightPlanActive = true;
        activePlanNodes = bfsOrder;

        // Collect immediate parents for subtle sector context (opacity: 0.25)
        const contextParents = new Map(); // parentId -> childIds[]
        bfsOrder.forEach((nid) => {
            const pId = parentGraphIdMap.get(nid);
            if (pId && !validSet.has(pId) && !cy.getElementById(pId).empty()) {
                if (!contextParents.has(pId)) contextParents.set(pId, []);
                contextParents.get(pId).push(nid);
            }
        });

        cy.nodes().forEach((n) => {
            const nid = n.id();
            if (validSet.has(nid)) {
                n.removeClass('collapsed-hidden flight-plan-hidden isolated-context-parent');
                n.addClass('flight-plan-node');
            } else if (contextParents.has(nid)) {
                n.removeClass('collapsed-hidden flight-plan-hidden');
                n.addClass('isolated-context-parent');
            } else {
                n.addClass('flight-plan-hidden');
            }
        });
        cy.edges().forEach((e) => {
            e.addClass('flight-plan-hidden');
        });

        // Position nodes left-to-right by BFS level, keeping branches ordered by parent Y
        const stepX = maxLevel === 0 ? 0 : Math.max(190, Math.min(235, 980 / maxLevel));
        const stepY = 170;
        const posMap = new Map();

        for (let lvl = 0; lvl <= maxLevel; lvl++) {
            const list = nodesByLevel.get(lvl) || [];
            list.sort((a, b) => {
                const pa = bfsParent.get(a);
                const pb = bfsParent.get(b);
                const ya = pa && posMap.has(pa) ? posMap.get(pa).y : 0;
                const yb = pb && posMap.has(pb) ? posMap.get(pb).y : 0;
                return ya - yb;
            });

            const x = Math.round((lvl - maxLevel / 2) * stepX);
            list.forEach((nid, idx) => {
                const y = Math.round((idx - (list.length - 1) / 2) * stepY);
                posMap.set(nid, { x, y });
            });
        }

        bfsOrder.forEach((nid, idx) => {
            const n = cy.getElementById(nid);
            if (!n.data('origLabel')) {
                n.data('origLabel', n.data('label'));
            }
            const num = String(idx + 1).padStart(2, '0');
            n.data('label', `${num}\n${n.data('origLabel')}`);
            n.position(posMap.get(nid));
        });

        // Position subtle context parent nodes outside the route corridor + faint guide lines
        const contextEdges = [];
        contextParents.forEach((childIds, pId) => {
            const pNode = cy.getElementById(pId);
            let sumX = 0;
            let minY = Infinity;
            let maxY = -Infinity;
            childIds.forEach((cid) => {
                const p = posMap.get(cid);
                sumX += p.x;
                if (p.y < minY) minY = p.y;
                if (p.y > maxY) maxY = p.y;
            });
            const avgX = Math.round(sumX / childIds.length);
            const placeAbove = Math.abs(minY) <= Math.abs(maxY);
            const ctxY = placeAbove ? minY - 125 : maxY + 125;
            pNode.position({ x: avgX, y: ctxY });

            childIds.forEach((cid) => {
                contextEdges.push({
                    group: 'edges',
                    data: {
                        id: `ctx-${pId}-${cid}`,
                        source: pId,
                        target: cid,
                        color: pNode.data('color') || '#00E5FF'
                    },
                    classes: 'isolated-context-edge'
                });
            });
        });

        const routeEdges = rawEdges.map(([s, t], i) => ({
            group: 'edges',
            data: {
                id: `fp-${id}-${i}-${s}-${t}`,
                source: s,
                target: t
            },
            classes: 'flight-plan-edge'
        }));

        if (routeEdges.length > 0 || contextEdges.length > 0) {
            cy.add([...contextEdges, ...routeEdges]);
        }

        currentOuterRadius = renderRadarCompass(radarWorldEl, 3, 0) || currentOuterRadius;
        lastRenderedDepth = 3;
        lastRenderedOuterRadius = currentOuterRadius;
        fitElements(null, 240);

        const firstNext = (adj.get(rootId) || [])[0] || null;
        placePlaneAt(rootId, firstNext);
    }

    function setFlightPlan(plan) {
        if (!plan || !Array.isArray(plan.nodeIds) || plan.nodeIds.length === 0) {
            if (isFlightPlanActive) {
                exitFlightPlanMode(true);
            }
            return;
        }

        let edges = Array.isArray(plan.edges) ? plan.edges : [];
        if (edges.length === 0 && plan.nodeIds.length > 1) {
            edges = [];
            for (let i = 0; i < plan.nodeIds.length - 1; i++) {
                edges.push([plan.nodeIds[i], plan.nodeIds[i + 1]]);
            }
        }

        enterIsolatedRoute({
            id: plan.id,
            startNodeId: plan.startNodeId || plan.nodeIds[0],
            nodeIds: plan.nodeIds,
            edges
        });
    }

    function isolateCrossLinks(startNodeId) {
        const allLinks = data.crossLinks || [];
        const adj = new Map();
        const addAdj = (u, v) => {
            if (!adj.has(u)) adj.set(u, []);
            adj.get(u).push(v);
        };
        allLinks.forEach((cl) => {
            addAdj(cl.source, cl.target);
            addAdj(cl.target, cl.source);
        });

        const visited = new Set([startNodeId]);
        const queue = [startNodeId];
        const edges = [];

        while (queue.length > 0) {
            const cur = queue.shift();
            for (const nxt of adj.get(cur) || []) {
                if (!visited.has(nxt)) {
                    visited.add(nxt);
                    edges.push([cur, nxt]);
                    queue.push(nxt);
                }
            }
        }

        enterIsolatedRoute({
            id: `cross-${startNodeId}`,
            startNodeId,
            nodeIds: [...visited],
            edges
        });
    }

    function zoomIn() {
        const next = Math.min(cy.maxZoom(), cy.zoom() * 1.22);
        cy.animate(
            { zoom: { level: next, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } } },
            { duration: 180 }
        );
    }

    function zoomOut() {
        const next = Math.max(cy.minZoom(), cy.zoom() / 1.22);
        cy.animate(
            { zoom: { level: next, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } } },
            { duration: 180 }
        );
    }

    function resetView() {
        fitElements(cy.elements(':visible'), 280);
    }

    function resize() {
        cy.resize();
        fitElements(cy.elements(':visible'), 0);
    }

    return {
        setExploredSet,
        selectHub,
        selectNode,
        focusNode,
        highlightSearch,
        setFlightPlan,
        isolateCrossLinks,
        flyPlaneTo,
        zoomIn,
        zoomOut,
        resetView,
        resize
    };
}
