import { createRadarGraph, renderRadarCompass } from './graph.js';
import { createPFD } from './pfd.js';

const STORAGE_KEY = 'flightDeck.explored.v1';
const ALTITUDE_PER_NODE = 250;

const RANK_TIERS = [
    { name: 'CADETE', minRatio: 0 },
    { name: 'COPILOTO', minRatio: 0.1 },
    { name: 'PILOTO', minRatio: 0.3 },
    { name: 'CAPITÁN', minRatio: 0.55 },
    { name: 'COMANDANTE', minRatio: 0.8 }
];

function computeRankProgress(exploredCount, totalCount) {
    if (totalCount <= 0) {
        return { rank: 'CADETE', tierIndex: 0, nextRank: 'COPILOTO', nodesToNext: 1 };
    }

    const ratio = exploredCount / totalCount;
    let tierIndex = 0;
    for (let i = RANK_TIERS.length - 1; i >= 0; i--) {
        if (ratio >= RANK_TIERS[i].minRatio) {
            tierIndex = i;
            break;
        }
    }

    const currentTier = RANK_TIERS[tierIndex];
    const nextTier = RANK_TIERS[tierIndex + 1] || null;
    const nodesToNext = nextTier
        ? Math.max(1, Math.ceil(nextTier.minRatio * totalCount) - exploredCount)
        : 0;

    return {
        rank: currentTier.name,
        tierIndex,
        nextRank: nextTier ? nextTier.name : null,
        nodesToNext
    };
}

function loadExploredIds(validNodeIds) {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return new Set();
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return new Set();
        return new Set(parsed.filter((id) => validNodeIds.has(id)));
    } catch {
        return new Set();
    }
}

function saveExploredIds(exploredSet) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify([...exploredSet]));
    } catch {
        // Ignore storage quota / private mode issues
    }
}

function showAlert(message) {
    const alertEl = document.getElementById('system-alert');
    if (!alertEl) return;
    alertEl.textContent = message;
    alertEl.classList.remove('hidden');
}

async function initFlightDeck() {
    renderRadarCompass(document.getElementById('radar-world'));

    let data;
    try {
        const res = await fetch('data/knowledge.json', { cache: 'no-store' });
        if (!res.ok) {
            throw new Error(`HTTP ${res.status} al cargar data/knowledge.json`);
        }
        data = await res.json();
    } catch (err) {
        showAlert(`AVISO DE SISTEMA: No se pudo cargar data/knowledge.json (${err.message}).`);
        return;
    }

    const hub = data.hub || null;
    const hubId = hub?.id || 'central-briefing';
    const categories = data.categories || [];
    const nodes = data.nodes || [];
    const crossLinks = data.crossLinks || [];
    const flightPlans = data.flightPlans || [];

    const categoryMap = new Map(categories.map((c) => [c.id, c]));
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const validIds = new Set(nodes.map((n) => n.id));

    const exploredSet = loadExploredIds(validIds);
    let selectedNodeId = hub ? hubId : null;
    let activePlanId = null;
    let isCrossLinkIsolated = false;
    let lastTierIndex = computeRankProgress(exploredSet.size, nodes.length).tierIndex;
    let toastTimer = null;

    // DOM references
    const telAlt = document.getElementById('tel-alt');
    const telExplored = document.getElementById('tel-explored');
    const telRank = document.getElementById('tel-rank');
    const rankToast = document.getElementById('rank-toast');
    const searchInput = document.getElementById('search-input');
    const searchStatus = document.getElementById('search-status');
    const plansBtn = document.getElementById('flight-plans-btn');
    const plansMenu = document.getElementById('flight-plans-menu');
    const plansList = document.getElementById('flight-plans-list');
    const clearPlanBtn = document.getElementById('clear-flight-plan-btn');
    const activePlanHud = document.getElementById('active-plan-hud');
    const activePlanName = document.getElementById('active-plan-name');
    const hudClearPlan = document.getElementById('hud-clear-plan');
    const deckMain = document.getElementById('flight-deck-main');
    const mobileSwitch = document.getElementById('mobile-switch');
    const mobileBadge = document.getElementById('mobile-node-badge');

    let graph = null;

    function showRankToast(rankName) {
        if (!rankToast) return;
        rankToast.textContent = `ASCENSO DE RANGO: ${rankName}`;
        rankToast.classList.remove('hidden');
        if (toastTimer) {
            clearTimeout(toastTimer);
        }
        toastTimer = setTimeout(() => {
            rankToast.classList.add('hidden');
        }, 3000);
    }

    const pfd = createPFD(
        document.getElementById('pfd-content'),
        document.getElementById('pfd-altimeter'),
        {
            onToggleExplored: (nodeId, isChecked) => {
                if (isChecked) {
                    exploredSet.add(nodeId);
                } else {
                    exploredSet.delete(nodeId);
                }
                saveExploredIds(exploredSet);
                syncTelemetry(true);
            },
            onVideoExplore: (nodeId) => {
                if (!exploredSet.has(nodeId)) {
                    exploredSet.add(nodeId);
                    saveExploredIds(exploredSet);
                    syncTelemetry(true);
                }
            },
            onJumpToNode: (targetId) => {
                if (activePlanId || isCrossLinkIsolated) {
                    graph?.flyPlaneTo(targetId);
                }
                selectAndFocusNode(targetId);
            },
            onIsolateCrossLinks: (nodeId) => {
                activateConnectedRoute(nodeId);
            }
        }
    );

    function getCrossLinksForNode(nodeId) {
        const list = [];
        for (const cl of crossLinks) {
            if (cl.source === nodeId && nodeMap.has(cl.target)) {
                const target = nodeMap.get(cl.target);
                list.push({
                    targetId: target.id,
                    targetLabel: target.shortLabel || target.title,
                    label: cl.label
                });
            } else if (cl.target === nodeId && nodeMap.has(cl.source)) {
                const target = nodeMap.get(cl.source);
                list.push({
                    targetId: target.id,
                    targetLabel: target.shortLabel || target.title,
                    label: cl.label
                });
            }
        }
        return list;
    }

    function syncTelemetry(announcePromotion = false) {
        const totalCount = nodes.length;
        const exploredCount = exploredSet.size;
        const altitudeFt = exploredCount * ALTITUDE_PER_NODE;
        const progress = computeRankProgress(exploredCount, totalCount);

        telAlt.textContent = `${altitudeFt} FT`;
        telExplored.textContent = `${exploredCount}/${totalCount}`;
        telRank.textContent = progress.nextRank
            ? `${progress.rank} (-${progress.nodesToNext})`
            : progress.rank;

        if (announcePromotion && progress.tierIndex > lastTierIndex) {
            showRankToast(progress.rank);
        }
        lastTierIndex = progress.tierIndex;

        pfd.updateAltimeter({
            exploredCount,
            totalCount,
            altitudeFt,
            rank: progress.rank,
            nextRank: progress.nextRank,
            nodesToNext: progress.nodesToNext
        });
        if (graph) {
            graph.setExploredSet(exploredSet);
        }
        if (!selectedNodeId) {
            pfd.renderStandby({ totalNodes: totalCount, exploredCount });
        }
    }

    function renderSelectedPFD() {
        if (hub && selectedNodeId === hubId) {
            pfd.renderHub(hub);
            mobileBadge.textContent = 'BRIEFING';
            mobileBadge.classList.remove('hidden');
            return;
        }
        if (!selectedNodeId || !nodeMap.has(selectedNodeId)) {
            pfd.renderStandby({ totalNodes: nodes.length, exploredCount: exploredSet.size });
            mobileBadge.classList.add('hidden');
            mobileBadge.textContent = '';
            return;
        }
        const node = nodeMap.get(selectedNodeId);
        const category = categoryMap.get(node.categoryId);
        pfd.renderNode(node, category, {
            isExplored: exploredSet.has(node.id),
            crossLinks: getCrossLinksForNode(node.id)
        });
        mobileBadge.textContent = node.shortLabel || node.title;
        mobileBadge.classList.remove('hidden');
    }

    function selectAndFocusNode(nodeId) {
        if (!nodeMap.has(nodeId)) return;
        selectedNodeId = nodeId;
        if (graph) {
            graph.focusNode(nodeId, true);
        }
        renderSelectedPFD();
    }

    // Initialize Cytoscape 3-level Radar Graph
    try {
        graph = createRadarGraph(document.getElementById('cy'), data, {
            onSelectHub: () => {
                selectedNodeId = hubId;
                renderSelectedPFD();
            },
            onSelectNode: (nodeId) => {
                selectedNodeId = nodeId;
                renderSelectedPFD();
            },
            onBackgroundTap: () => {
                // Keep PFD stable on accidental pan
            }
        });
    } catch (err) {
        showAlert(`AVISO DE RADAR: ${err.message}`);
        return;
    }

    // Zoom Controls
    document.getElementById('zoom-in-btn').addEventListener('click', () => graph.zoomIn());
    document.getElementById('zoom-out-btn').addEventListener('click', () => graph.zoomOut());
    document.getElementById('zoom-reset-btn').addEventListener('click', () => graph.resetView());

    // Real-time Search
    searchInput.addEventListener('input', () => {
        const query = searchInput.value.trim().toLowerCase();
        if (!query) {
            searchInput.classList.remove('has-error');
            searchStatus.textContent = '';
            graph.highlightSearch(null);
            return;
        }

        const matches = nodes
            .filter((n) => {
                const haystack = [
                    n.title,
                    n.shortLabel,
                    n.hook,
                    n.teaser,
                    ...(n.exploreQuestions || []),
                    ...(n.tags || [])
                ]
                    .join(' ')
                    .toLowerCase();
                return haystack.includes(query);
            })
            .map((n) => n.id);

        if (matches.length === 0) {
            searchInput.classList.add('has-error');
            searchStatus.textContent = '0';
            graph.highlightSearch([]);
            return;
        }

        searchInput.classList.remove('has-error');
        searchStatus.textContent = `${matches.length}`;
        graph.highlightSearch(matches);

        selectedNodeId = matches[0];
        graph.selectNode(selectedNodeId);
        renderSelectedPFD();
    });

    // Flight Plans & Connected Route Isolation
    function activateConnectedRoute(nodeId) {
        if (!graph || !nodeMap.has(nodeId)) return;
        activePlanId = null;
        isCrossLinkIsolated = true;

        graph.isolateCrossLinks(nodeId);
        selectedNodeId = nodeId;
        graph.selectNode(nodeId);
        renderSelectedPFD();

        const node = nodeMap.get(nodeId);
        activePlanName.textContent = `RUTA CONECTADA: ${(node.shortLabel || node.title).toUpperCase()}`;
        activePlanHud.classList.remove('hidden');
        plansBtn.classList.remove('active');
        clearPlanBtn.classList.add('hidden');
        plansList.querySelectorAll('.plan-option').forEach((btn) => {
            btn.classList.remove('active');
        });
    }

    function applyFlightPlan(planId) {
        activePlanId = planId;
        isCrossLinkIsolated = false;
        const plan = flightPlans.find((fp) => fp.id === planId) || null;

        graph.setFlightPlan(plan);

        plansBtn.classList.toggle('active', Boolean(plan));
        clearPlanBtn.classList.toggle('hidden', !plan);

        if (plan) {
            activePlanName.textContent = `RUTA ACTIVA: ${plan.name.toUpperCase()}`;
            activePlanHud.classList.remove('hidden');
            const startId = plan.startNodeId || plan.nodeIds?.[0];
            if (startId && nodeMap.has(startId)) {
                selectedNodeId = startId;
                graph.selectNode(selectedNodeId);
                renderSelectedPFD();
            }
        } else {
            activePlanHud.classList.add('hidden');
            activePlanName.textContent = '';
            if (hub) {
                selectedNodeId = hubId;
                graph.selectHub();
                renderSelectedPFD();
            }
        }

        plansList.querySelectorAll('.plan-option').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.planId === activePlanId);
        });
    }

    function renderFlightPlansMenu() {
        plansList.innerHTML = '';
        flightPlans.forEach((plan) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'plan-option';
            btn.dataset.planId = plan.id;
            const titleSpan = document.createElement('span');
            titleSpan.textContent = plan.name;
            const metaSpan = document.createElement('span');
            metaSpan.className = 'plan-option-meta';
            metaSpan.textContent = `${plan.nodeIds.length} escalas`;
            btn.append(titleSpan, metaSpan);
            btn.addEventListener('click', () => {
                const nextId = activePlanId === plan.id ? null : plan.id;
                applyFlightPlan(nextId);
                plansMenu.classList.add('hidden');
                plansBtn.setAttribute('aria-expanded', 'false');
            });
            plansList.appendChild(btn);
        });
    }

    plansBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = plansMenu.classList.contains('hidden');
        plansMenu.classList.toggle('hidden', !willOpen);
        plansBtn.setAttribute('aria-expanded', String(willOpen));
    });

    clearPlanBtn.addEventListener('click', () => {
        applyFlightPlan(null);
        plansMenu.classList.add('hidden');
        plansBtn.setAttribute('aria-expanded', 'false');
    });

    hudClearPlan.addEventListener('click', () => {
        applyFlightPlan(null);
    });

    document.addEventListener('click', (e) => {
        if (!plansMenu.classList.contains('hidden') && !plansMenu.contains(e.target) && e.target !== plansBtn) {
            plansMenu.classList.add('hidden');
            plansBtn.setAttribute('aria-expanded', 'false');
        }
    });

    // Mobile Cockpit View Switch (< 900px)
    mobileSwitch.querySelectorAll('.switch-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const view = btn.dataset.view;
            mobileSwitch.querySelectorAll('.switch-btn').forEach((b) => {
                b.classList.toggle('active', b === btn);
            });
            deckMain.classList.toggle('mobile-view-nd', view === 'nd');
            deckMain.classList.toggle('mobile-view-pfd', view === 'pfd');

            if (view === 'nd') {
                requestAnimationFrame(() => graph.resize());
            }
        });
    });

    window.addEventListener('resize', () => {
        if (window.innerWidth >= 900 || deckMain.classList.contains('mobile-view-nd')) {
            graph.resize();
        }
    });

    // Initial UI Render (starts in radar standby with collapsed hubs)
    renderFlightPlansMenu();
    syncTelemetry(false);
    renderSelectedPFD();
}

document.addEventListener('DOMContentLoaded', initFlightDeck);
