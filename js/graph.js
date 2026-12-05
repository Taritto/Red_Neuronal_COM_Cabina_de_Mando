const SVG_NS = 'http://www.w3.org/2000/svg';

export const RADAR_RADII = {
    category: 250,
    subsector: 520,
    video: 800,
    compass: 930
};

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
 * Draws the world-space radar rings, central crosshair, and 360-degree compass
 * centered at (0, 0) inside #radar-world.
 */
export function renderRadarCompass(worldEl) {
    if (!worldEl) return;
    worldEl.innerHTML = '';

    const rCat = RADAR_RADII.category;
    const rSub = RADAR_RADII.subsector;
    const rVid = RADAR_RADII.video;
    const rComp = RADAR_RADII.compass;

    // Subtle central X/Y crosshair axes
    worldEl.appendChild(
        createSvgEl('line', {
            x1: -rComp,
            y1: 0,
            x2: rComp,
            y2: 0,
            stroke: 'rgba(0, 255, 102, 0.18)',
            'stroke-width': 1,
            'vector-effect': 'non-scaling-stroke'
        })
    );
    worldEl.appendChild(
        createSvgEl('line', {
            x1: 0,
            y1: -rComp,
            x2: 0,
            y2: rComp,
            stroke: 'rgba(0, 255, 102, 0.18)',
            'stroke-width': 1,
            'vector-effect': 'non-scaling-stroke'
        })
    );

    // Concentric rings aligned with Category, Subsector, and Video radii
    const rings = [
        { r: rCat, stroke: 'rgba(0, 255, 102, 0.28)', dash: '' },
        { r: rSub, stroke: 'rgba(0, 255, 102, 0.22)', dash: '4 6' },
        { r: rVid, stroke: 'rgba(0, 255, 102, 0.18)', dash: '4 8' },
        { r: rComp, stroke: 'rgba(230, 237, 243, 0.45)', dash: '' }
    ];

    rings.forEach(({ r, stroke, dash }) => {
        const attrs = {
            cx: 0,
            cy: 0,
            r,
            fill: 'none',
            stroke,
            'stroke-width': 1.1,
            'vector-effect': 'non-scaling-stroke'
        };
        if (dash) attrs['stroke-dasharray'] = dash;
        worldEl.appendChild(createSvgEl('circle', attrs));
    });

    // 360-degree compass ticks every 5° (major every 30°)
    for (let deg = 0; deg < 360; deg += 5) {
        const isMajor = deg % 30 === 0;
        const rad = ((deg - 90) * Math.PI) / 180;
        const innerR = isMajor ? rComp - 22 : rComp - 10;

        worldEl.appendChild(
            createSvgEl('line', {
                x1: (innerR * Math.cos(rad)).toFixed(1),
                y1: (innerR * Math.sin(rad)).toFixed(1),
                x2: (rComp * Math.cos(rad)).toFixed(1),
                y2: (rComp * Math.sin(rad)).toFixed(1),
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
    const labelR = rComp + 32;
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
            points: `-8,${-rComp - 12} 8,${-rComp - 12} 0,${-rComp + 2}`,
            fill: '#e6edf3'
        })
    );
}

/**
 * Builds the 3-level hybrid graph aligned with RADAR_RADII:
 * Level 0: central hub at (0, 0)
 * Level 1: N categories equispaced in 360° on Ring 1 (R = 250)
 * Level 2: subsectors on Ring 2 (R = 520) within each category's angular wedge
 * Level 3: video nodes on Ring 3 (R = 800, or 755/845 staggered for 7-10 nodes)
 */
function buildGraphElements(data) {
    const hub = data.hub || {
        id: 'central-briefing',
        shortLabel: 'TORRE // BRIEFING',
        hoverText: ''
    };
    const categories = data.categories || [];
    const subsectors = data.subsectors || [];
    const nodes = data.nodes || [];
    const crossLinks = data.crossLinks || [];

    const catMap = new Map(categories.map((c) => [c.id, c]));
    const subsByCat = new Map(categories.map((c) => [c.id, []]));
    for (const sub of subsectors) {
        if (subsByCat.has(sub.categoryId)) {
            subsByCat.get(sub.categoryId).push(sub);
        }
    }

    const nodesBySub = new Map(subsectors.map((s) => [s.id, []]));
    for (const n of nodes) {
        if (nodesBySub.has(n.subsectorId)) {
            nodesBySub.get(n.subsectorId).push(n);
        }
    }

    const elements = [];

    // Level 0: Central Hub locked at (0, 0)
    elements.push({
        group: 'nodes',
        data: {
            id: hub.id,
            type: 'central-hub',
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

    // Level 1: N Categories equispaced in 360° on Ring 1
    const catCount = Math.max(categories.length, 1);
    const catWedgeRad = (2 * Math.PI) / catCount;

    categories.forEach((cat, catIdx) => {
        const catAngle = -Math.PI / 2 + catIdx * catWedgeRad;
        const catX = Math.round(RADAR_RADII.category * Math.cos(catAngle));
        const catY = Math.round(RADAR_RADII.category * Math.sin(catAngle));

        const catSubs = subsByCat.get(cat.id) || [];
        const catVideoCount = catSubs.reduce((acc, s) => acc + (nodesBySub.get(s.id)?.length || 0), 0);

        elements.push({
            group: 'nodes',
            data: {
                id: `cat-${cat.id}`,
                type: 'category',
                categoryId: cat.id,
                label: `${cat.label}\n(${catSubs.length} SECTORES)`,
                baseLabel: cat.label,
                color: cat.color,
                subCount: catSubs.length,
                videoCount: catVideoCount,
                hoverTitle: cat.label,
                hoverMeta: `${catSubs.length} SUB-SECTORES · ${catVideoCount} VIDEOS`,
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
                target: `cat-${cat.id}`,
                color: cat.color
            },
            classes: 'hub-cat-edge'
        });

        // Level 2: Subsectors on Ring 2 within this category's angular wedge
        const subCount = catSubs.length;
        const maxWedgeUse = Math.min(catWedgeRad * 0.76, ((subCount - 1) * 18 * Math.PI) / 180);
        const subStart = catAngle - maxWedgeUse / 2;
        const subStep = subCount > 1 ? maxWedgeUse / (subCount - 1) : 0;

        catSubs.forEach((sub, subIdx) => {
            const subAngle = subStart + subIdx * subStep;
            const subX = Math.round(RADAR_RADII.subsector * Math.cos(subAngle));
            const subY = Math.round(RADAR_RADII.subsector * Math.sin(subAngle));
            const subVideos = nodesBySub.get(sub.id) || [];

            elements.push({
                group: 'nodes',
                data: {
                    id: sub.id,
                    type: 'subsector',
                    categoryId: cat.id,
                    label: `${sub.label}\n(${subVideos.length})`,
                    baseLabel: sub.label,
                    color: cat.color,
                    videoCount: subVideos.length,
                    hoverTitle: sub.label,
                    hoverMeta: `${subVideos.length} ${subVideos.length === 1 ? 'VIDEO' : 'VIDEOS'} · ${cat.label}`,
                    hoverText: sub.hoverText || '',
                    homeX: subX,
                    homeY: subY,
                    parentX: catX,
                    parentY: catY
                },
                position: { x: catX, y: catY },
                classes: 'subsector-node collapsed-hidden'
            });

            elements.push({
                group: 'edges',
                data: {
                    id: `edge-cat-${cat.id}-${sub.id}`,
                    source: `cat-${cat.id}`,
                    target: sub.id,
                    color: cat.color
                },
                classes: 'cat-sub-edge'
            });

            // Level 3: Videos centered on Ring 3 (R = 800; staggered 755/845 if > 6 videos)
            const vidCount = subVideos.length;
            const useTwoTiers = vidCount > 6;
            const innerCount = useTwoTiers ? Math.ceil(vidCount / 2) : vidCount;
            const outerCount = vidCount - innerCount;

            const spanRad1 =
                innerCount <= 1 ? 0 : (Math.min(46, (innerCount - 1) * 10) * Math.PI) / 180;
            const spanRad2 =
                outerCount <= 1 ? 0 : (Math.min(42, (outerCount - 1) * 10) * Math.PI) / 180;

            subVideos.forEach((node, vIdx) => {
                let vAngle;
                let vRadius;

                if (vIdx < innerCount) {
                    const start = subAngle - spanRad1 / 2;
                    const step = innerCount > 1 ? spanRad1 / (innerCount - 1) : 0;
                    vAngle = start + vIdx * step;
                    vRadius = useTwoTiers ? RADAR_RADII.video - 45 : RADAR_RADII.video;
                } else {
                    const oIdx = vIdx - innerCount;
                    const start = subAngle - spanRad2 / 2;
                    const step = outerCount > 1 ? spanRad2 / (outerCount - 1) : 0;
                    vAngle = start + oIdx * step;
                    vRadius = RADAR_RADII.video + 48;
                }

                const homeX = Math.round(vRadius * Math.cos(vAngle));
                const homeY = Math.round(vRadius * Math.sin(vAngle));

                elements.push({
                    group: 'nodes',
                    data: {
                        id: node.id,
                        type: 'topic',
                        categoryId: cat.id,
                        subsectorId: sub.id,
                        label: node.shortLabel || node.title,
                        color: catMap.get(node.categoryId)?.color || cat.color,
                        homeX,
                        homeY,
                        parentX: subX,
                        parentY: subY
                    },
                    position: { x: subX, y: subY },
                    classes: 'topic-node collapsed-hidden'
                });

                elements.push({
                    group: 'edges',
                    data: {
                        id: `edge-sub-${sub.id}-${node.id}`,
                        source: sub.id,
                        target: node.id,
                        color: cat.color
                    },
                    classes: 'sub-vid-edge'
                });
            });
        });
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

    return elements;
}

/**
 * Initializes the 3-level Cytoscape Navigation Display (ND) radar graph
 * with 1:1 world-space SVG radar synchronization and HUD hover tooltips.
 */
export function createRadarGraph(containerEl, data, callbacks = {}) {
    if (typeof window.cytoscape !== 'function') {
        throw new Error('Cytoscape.js no se cargó desde el CDN.');
    }

    const hubId = data.hub?.id || 'central-briefing';
    const elements = buildGraphElements(data);
    const expandedCategories = new Set();
    const expandedSubsectors = new Set();
    let selectedNodeId = hubId;

    const tooltipEl = document.getElementById('radar-hud-tooltip');
    const radarWorldEl = document.getElementById('radar-world');
    const ndScreenEl = containerEl.closest('.nd-screen') || containerEl.parentElement;

    const cy = window.cytoscape({
        container: containerEl,
        elements,
        layout: {
            name: 'preset',
            fit: false
        },
        minZoom: 0.22,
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
                    'width': 108,
                    'height': 108,
                    'background-color': 'data(color)',
                    'background-opacity': 0.14,
                    'border-width': 2.4,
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
                    'text-max-width': 90,
                    'line-height': 1.2,
                    'overlay-opacity': 0
                }
            },
            {
                selector: 'node.category-node.expanded',
                style: {
                    'background-opacity': 0.22,
                    'border-width': 3.2,
                    'shadow-blur': 28,
                    'shadow-opacity': 0.92
                }
            },
            {
                selector: 'node.subsector-node',
                style: {
                    'shape': 'ellipse',
                    'width': 86,
                    'height': 86,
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
                    'text-max-width': 72,
                    'line-height': 1.15,
                    'overlay-opacity': 0
                }
            },
            {
                selector: 'node.subsector-node.expanded',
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
                selector: 'edge.cat-sub-edge',
                style: {
                    'width': 1.8,
                    'line-color': 'data(color)',
                    'opacity': 0.62,
                    'curve-style': 'straight',
                    'overlay-opacity': 0
                }
            },
            {
                selector: 'edge.sub-vid-edge',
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
            }
        ]
    });

    // 1:1 World-Space SVG Radar Sync
    function syncRadar() {
        if (!radarWorldEl) return;
        const pan = cy.pan();
        const zoom = cy.zoom();
        radarWorldEl.setAttribute('transform', `translate(${pan.x}, ${pan.y}) scale(${zoom})`);
    }

    cy.on('pan zoom resize render', syncRadar);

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

        let maxAbsX = RADAR_RADII.category + 70;
        let maxAbsY = RADAR_RADII.category + 70;

        if (expandedSubsectors.size > 0) {
            maxAbsX = Math.max(maxAbsX, RADAR_RADII.compass + 44);
            maxAbsY = Math.max(maxAbsY, RADAR_RADII.compass + 44);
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
        const maxBalanced = expandedCategories.size === 0 && expandedSubsectors.size === 0 ? 1.0 : 1.1;

        return Math.max(cy.minZoom(), Math.min(rawZoom, maxBalanced));
    }

    function fitElements(eles, duration = 280) {
        const w = cy.width();
        const h = cy.height();
        if (w <= 0 || h <= 0) return;

        const padding = expandedCategories.size === 0 && expandedSubsectors.size === 0 ? 54 : 40;
        const targetZoom = computeHubCenteredZoom(eles, padding);
        const targetPan = { x: w / 2, y: h / 2 };

        cy.stop(true);
        if (duration <= 0) {
            cy.viewport({ zoom: targetZoom, pan: targetPan });
            syncRadar();
            return;
        }
        cy.animate(
            { zoom: targetZoom, pan: targetPan },
            { duration, easing: 'ease-out-cubic' }
        );
    }

    // Center initial view on central-briefing showing all 5 categories comfortably
    fitElements(cy.elements(':visible'), 0);

    function setSubsectorExpanded(subId, shouldExpand, animate = true, autoFit = true) {
        const subNode = cy.getElementById(subId);
        if (subNode.empty()) return;

        const videos = cy.nodes(`node.topic-node[subsectorId="${subId}"]`);
        const isExpanded = expandedSubsectors.has(subId);
        if (shouldExpand === isExpanded) return;

        if (shouldExpand) {
            expandedSubsectors.add(subId);
            subNode.addClass('expanded');

            const subPos = subNode.position();
            if (animate && videos.length > 0) {
                let remaining = videos.length;
                videos.forEach((v) => {
                    v.stop(true);
                    v.position({ x: subPos.x, y: subPos.y });
                    v.removeClass('collapsed-hidden');
                    v.animate(
                        { position: { x: v.data('homeX'), y: v.data('homeY') } },
                        {
                            duration: 260,
                            easing: 'ease-out-cubic',
                            complete: () => {
                                remaining -= 1;
                                if (remaining === 0 && autoFit) {
                                    fitElements(cy.elements(':visible'), 280);
                                }
                            }
                        }
                    );
                });
            } else {
                videos.forEach((v) => {
                    v.removeClass('collapsed-hidden');
                    v.position({ x: v.data('homeX'), y: v.data('homeY') });
                });
                if (autoFit) fitElements(cy.elements(':visible'), 0);
            }
        } else {
            expandedSubsectors.delete(subId);
            subNode.removeClass('expanded');

            const subPos = subNode.position();
            if (animate && videos.length > 0) {
                let remaining = videos.length;
                videos.forEach((v) => {
                    v.stop(true);
                    v.animate(
                        { position: { x: subPos.x, y: subPos.y } },
                        {
                            duration: 200,
                            easing: 'ease-in-cubic',
                            complete: () => {
                                if (!expandedSubsectors.has(subId)) {
                                    v.addClass('collapsed-hidden');
                                }
                                remaining -= 1;
                                if (remaining === 0 && autoFit) {
                                    fitElements(cy.elements(':visible'), 240);
                                }
                            }
                        }
                    );
                });
            } else {
                videos.addClass('collapsed-hidden');
                if (autoFit) fitElements(cy.elements(':visible'), 0);
            }
        }
    }

    function setCategoryExpanded(categoryId, shouldExpand, animate = true, autoFit = true) {
        const catNode = cy.getElementById(`cat-${categoryId}`);
        if (catNode.empty()) return;

        const subs = cy.nodes(`node.subsector-node[categoryId="${categoryId}"]`);
        const isExpanded = expandedCategories.has(categoryId);
        if (shouldExpand === isExpanded) return;

        if (shouldExpand) {
            expandedCategories.add(categoryId);
            catNode.addClass('expanded');

            const catPos = catNode.position();
            if (animate && subs.length > 0) {
                let remaining = subs.length;
                subs.forEach((sub) => {
                    sub.stop(true);
                    sub.position({ x: catPos.x, y: catPos.y });
                    sub.removeClass('collapsed-hidden');
                    sub.animate(
                        { position: { x: sub.data('homeX'), y: sub.data('homeY') } },
                        {
                            duration: 260,
                            easing: 'ease-out-cubic',
                            complete: () => {
                                remaining -= 1;
                                if (remaining === 0 && autoFit) {
                                    fitElements(cy.elements(':visible'), 260);
                                }
                            }
                        }
                    );
                });
            } else {
                subs.forEach((sub) => {
                    sub.removeClass('collapsed-hidden');
                    sub.position({ x: sub.data('homeX'), y: sub.data('homeY') });
                });
                if (autoFit) fitElements(cy.elements(':visible'), 0);
            }
        } else {
            subs.forEach((sub) => {
                if (expandedSubsectors.has(sub.id())) {
                    setSubsectorExpanded(sub.id(), false, false, false);
                }
            });

            expandedCategories.delete(categoryId);
            catNode.removeClass('expanded');

            const catPos = catNode.position();
            if (animate && subs.length > 0) {
                let remaining = subs.length;
                subs.forEach((sub) => {
                    sub.stop(true);
                    sub.animate(
                        { position: { x: catPos.x, y: catPos.y } },
                        {
                            duration: 200,
                            easing: 'ease-in-cubic',
                            complete: () => {
                                if (!expandedCategories.has(categoryId)) {
                                    sub.addClass('collapsed-hidden');
                                }
                                remaining -= 1;
                                if (remaining === 0 && autoFit) {
                                    fitElements(cy.elements(':visible'), 240);
                                }
                            }
                        }
                    );
                });
            } else {
                subs.addClass('collapsed-hidden');
                if (autoFit) fitElements(cy.elements(':visible'), 0);
            }
        }
    }

    function ensureNodeVisible(nodeId, autoFit = false) {
        const ele = cy.getElementById(nodeId);
        if (ele.empty()) return;
        const catId = ele.data('categoryId');
        const subId = ele.data('subsectorId');

        if (catId && !expandedCategories.has(catId)) {
            setCategoryExpanded(catId, true, false, false);
        }
        if (subId && !expandedSubsectors.has(subId)) {
            setSubsectorExpanded(subId, true, false, autoFit);
        }
    }

    // Hover HUD bindings
    cy.on('mouseover', 'node.central-hub, node.category-node, node.subsector-node', (evt) => {
        showTooltipForNode(evt.target);
    });
    cy.on('mouseout', 'node.central-hub, node.category-node, node.subsector-node', hideTooltip);
    cy.on('drag pan zoom', hideTooltip);

    // Click / Tap bindings
    cy.on('tap', 'node.central-hub', () => {
        hideTooltip();
        selectHub();
        if (typeof callbacks.onSelectHub === 'function') {
            callbacks.onSelectHub();
        }
    });

    cy.on('tap', 'node.category-node', (evt) => {
        hideTooltip();
        const catId = evt.target.data('categoryId');
        const willExpand = !expandedCategories.has(catId);

        if (willExpand) {
            for (const otherCatId of [...expandedCategories]) {
                if (otherCatId !== catId) {
                    setCategoryExpanded(otherCatId, false, false, false);
                }
            }
        }
        setCategoryExpanded(catId, willExpand, true, true);
    });

    cy.on('tap', 'node.subsector-node', (evt) => {
        hideTooltip();
        const subId = evt.target.id();
        const catId = evt.target.data('categoryId');
        const willExpand = !expandedSubsectors.has(subId);

        if (willExpand) {
            cy.nodes(`node.subsector-node[categoryId="${catId}"]`).forEach((sib) => {
                if (sib.id() !== subId && expandedSubsectors.has(sib.id())) {
                    setSubsectorExpanded(sib.id(), false, false, false);
                }
            });
        }
        setSubsectorExpanded(subId, willExpand, true, true);
    });

    cy.on('tap', 'node.topic-node', (evt) => {
        hideTooltip();
        const nodeId = evt.target.id();
        selectNode(nodeId);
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
        ensureNodeVisible(nodeId, false);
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
        ensureNodeVisible(nodeId, false);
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

    function setFlightPlan(plan) {
        cy.edges('.flight-plan-edge').remove();
        cy.nodes('.flight-plan-node').removeClass('flight-plan-node');

        if (!plan || !Array.isArray(plan.nodeIds) || plan.nodeIds.length === 0) {
            return;
        }

        const validIds = plan.nodeIds.filter((id) => !cy.getElementById(id).empty());
        validIds.forEach((id) => {
            ensureNodeVisible(id, false);
            cy.getElementById(id).addClass('flight-plan-node');
        });

        const newEdges = [];
        for (let i = 0; i < validIds.length - 1; i++) {
            newEdges.push({
                group: 'edges',
                data: {
                    id: `fp-${plan.id}-${i}-${validIds[i]}-${validIds[i + 1]}`,
                    source: validIds[i],
                    target: validIds[i + 1]
                },
                classes: 'flight-plan-edge'
            });
        }

        if (newEdges.length > 0) {
            cy.add(newEdges);
        }

        const routeNodes = cy.collection(validIds.map((id) => cy.getElementById(id)));
        if (routeNodes.length > 0) {
            fitElements(routeNodes, 380);
        }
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
        zoomIn,
        zoomOut,
        resetView,
        resize
    };
}
