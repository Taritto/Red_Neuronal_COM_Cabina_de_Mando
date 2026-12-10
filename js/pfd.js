/**
 * Escapes HTML special characters for safe template rendering.
 */
function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatAudioTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Creates and manages the Primary Flight Display (PFD) panel and altimeter gauge.
 */
export function createPFD(contentEl, altimeterEl, callbacks = {}) {
    function renderStandby({ totalNodes = 0, exploredCount = 0 } = {}) {
        contentEl.innerHTML = `
            <div class="pfd-standby">
                <div class="pfd-standby-code">PFD // RADAR EN ESPERA</div>
                <p class="pfd-standby-msg">
                    Seleccioná un sector en el radar para desplegar sus puntos de ruta
                    (${exploredCount}/${totalNodes} explorados).
                </p>
            </div>
        `;
    }

    function renderHub(hub) {
        if (!hub) {
            renderStandby();
            return;
        }

        const questions = Array.isArray(hub.exploreQuestions) ? hub.exploreQuestions : [];
        const discoverHtml =
            questions.length > 0
                ? `
                <div class="pfd-discover">
                    <div class="pfd-discover-label">PARA DESCUBRIR</div>
                    <ul class="pfd-discover-list">
                        ${questions.map((q) => `<li>${escapeHtml(q)}</li>`).join('')}
                    </ul>
                </div>
            `
                : '';

        const audioSrc = escapeHtml(hub.audioUrl || 'audio/briefing.mp3');

        contentEl.innerHTML = `
            <div class="pfd-header">
                <span class="pfd-cat-badge" style="color: #FFB300">
                    TORRE DE CONTROL // INICIO
                </span>
                <h1 class="pfd-title">${escapeHtml(hub.shortLabel || 'TORRE // BRIEFING')}</h1>
                ${hub.title ? `<p class="pfd-subtitle" style="color: #ffd57a">${escapeHtml(hub.title)}</p>` : ''}
            </div>

            ${hub.hook ? `<div class="pfd-hook" style="border-left-color: #FFB300">${escapeHtml(hub.hook)}</div>` : ''}

            ${hub.teaser ? `<p class="pfd-teaser">${escapeHtml(hub.teaser)}</p>` : ''}

            ${discoverHtml}

            <div class="com1-radio" aria-label="Reproductor de audio COM1">
                <div class="com1-header">
                    <span class="com1-title">
                        <span id="com1-led" class="com1-led"></span>
                        COM1 // BRIEFING DE VUELO
                    </span>
                    <span class="com1-freq">118.400 MHz</span>
                </div>

                <div class="com1-controls">
                    <button type="button" id="com1-play-btn" class="com1-play-btn">
                        &#9654; PLAY
                    </button>
                    <input
                        type="range"
                        id="com1-seek"
                        class="com1-seek"
                        min="0"
                        max="100"
                        value="0"
                        step="0.5"
                        aria-label="Progreso del briefing"
                    >
                    <span id="com1-time" class="com1-time">00:00 / 00:00</span>
                </div>

                <div id="com1-status" class="com1-status">PORTADORA ACTIVA</div>
                <audio id="com1-audio" preload="metadata" src="${audioSrc}"></audio>
            </div>
        `;

        const audio = contentEl.querySelector('#com1-audio');
        const playBtn = contentEl.querySelector('#com1-play-btn');
        const seek = contentEl.querySelector('#com1-seek');
        const timeEl = contentEl.querySelector('#com1-time');
        const statusEl = contentEl.querySelector('#com1-status');
        const ledEl = contentEl.querySelector('#com1-led');

        if (!audio || !playBtn || !seek || !timeEl || !statusEl || !ledEl) return;

        let audioUnavailable = false;

        function setStandbyAudio(msg) {
            audioUnavailable = true;
            playBtn.disabled = true;
            seek.disabled = true;
            ledEl.classList.remove('active');
            ledEl.classList.add('standby');
            statusEl.textContent = msg;
            statusEl.classList.add('is-standby');
        }

        function updateTimeUI() {
            const cur = audio.currentTime || 0;
            const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
            timeEl.textContent = `${formatAudioTime(cur)} / ${formatAudioTime(dur)}`;
            if (dur > 0) {
                seek.value = String((cur / dur) * 100);
            }
        }

        audio.addEventListener('error', () => {
            setStandbyAudio(`SEÑAL EN ESPERA (colocá ${hub.audioUrl || 'audio/briefing.mp3'})`);
        });

        audio.addEventListener('loadedmetadata', () => {
            audioUnavailable = false;
            playBtn.disabled = false;
            seek.disabled = false;
            statusEl.textContent = 'LISTO PARA REPRODUCIR';
            statusEl.classList.remove('is-standby');
            ledEl.classList.remove('standby');
            updateTimeUI();
        });

        audio.addEventListener('timeupdate', updateTimeUI);

        audio.addEventListener('play', () => {
            playBtn.innerHTML = '&#10074;&#10074; PAUSE';
            ledEl.classList.add('active');
            statusEl.textContent = 'TRANSMITIENDO BRIEFING...';
        });

        audio.addEventListener('pause', () => {
            if (!audioUnavailable) {
                playBtn.innerHTML = '&#9654; PLAY';
                ledEl.classList.remove('active');
                statusEl.textContent = audio.ended ? 'BRIEFING FINALIZADO' : 'EN PAUSA';
            }
        });

        audio.addEventListener('ended', () => {
            playBtn.innerHTML = '&#9654; PLAY';
            ledEl.classList.remove('active');
            statusEl.textContent = 'BRIEFING FINALIZADO';
        });

        playBtn.addEventListener('click', async () => {
            if (audioUnavailable) return;
            try {
                if (audio.paused) {
                    await audio.play();
                } else {
                    audio.pause();
                }
            } catch {
                setStandbyAudio(`SEÑAL EN ESPERA (colocá ${hub.audioUrl || 'audio/briefing.mp3'})`);
            }
        });

        seek.addEventListener('input', () => {
            if (audioUnavailable || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
            const pct = Number(seek.value) / 100;
            audio.currentTime = pct * audio.duration;
        });
    }

    function renderNode(node, category, options = {}) {
        if (!node) {
            renderStandby();
            return;
        }

        const { isExplored = false, crossLinks = [] } = options;
        const catColor = category?.color || '#00E5FF';
        const catLabel = category?.label || node.categoryId;

        const hookHtml = node.hook
            ? `<div class="pfd-hook" style="border-left-color: ${escapeHtml(catColor)}">${escapeHtml(node.hook)}</div>`
            : '';

        const teaserHtml = node.teaser
            ? `<p class="pfd-teaser">${escapeHtml(node.teaser)}</p>`
            : '';

        const questions = Array.isArray(node.exploreQuestions) ? node.exploreQuestions : [];
        const discoverHtml =
            questions.length > 0
                ? `
                <div class="pfd-discover">
                    <div class="pfd-discover-label">PARA DESCUBRIR</div>
                    <ul class="pfd-discover-list">
                        ${questions.map((q) => `<li>${escapeHtml(q)}</li>`).join('')}
                    </ul>
                </div>
            `
                : '';

        const crossLinksHtml =
            crossLinks.length > 0
                ? `
                <div class="pfd-crosslinks">
                    <div class="pfd-section-label">RUTAS CONECTADAS</div>
                    <div class="crosslink-chips">
                        ${crossLinks
                            .map(
                                (cl) => `
                            <button
                                type="button"
                                class="crosslink-chip"
                                data-jump-id="${escapeHtml(cl.targetId)}"
                                title="Centrar ${escapeHtml(cl.targetLabel)} en el radar"
                            >
                                <span>${escapeHtml(cl.label || 'Conexión')}</span>
                                <span class="crosslink-target">&rarr; ${escapeHtml(cl.targetLabel)}</span>
                            </button>
                        `
                            )
                            .join('')}
                    </div>
                    <button type="button" id="pfd-isolate-crosslinks-btn" class="btn-isolate-route">
                        AISLAR RUTA CONECTADA
                    </button>
                </div>
            `
                : '';

        const extraLinks = Array.isArray(node.extraLinks)
            ? node.extraLinks.filter((l) => l && l.url && l.label)
            : [];
        const extraLinksHtml =
            extraLinks.length > 0
                ? `
                <div class="pfd-extra-links">
                    ${extraLinks
                        .map(
                            (l) => `
                        <a
                            class="btn-extra-link"
                            href="${escapeHtml(l.url)}"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            ${escapeHtml(l.label)} &#8599;
                        </a>
                    `
                        )
                        .join('')}
                </div>
            `
                : '';

        const tagsHtml = (node.tags || [])
            .map((tag) => `<span class="pfd-tag">#${escapeHtml(String(tag).toUpperCase())}</span>`)
            .join('');

        const videoHref = node.url ? escapeHtml(node.url) : '#';

        contentEl.innerHTML = `
            <div class="pfd-header">
                <span class="pfd-cat-badge" style="color: ${escapeHtml(catColor)}">
                    ${escapeHtml(catLabel)}
                </span>
                <h1 class="pfd-title">${escapeHtml(node.shortLabel || node.title)}</h1>
                ${
                    node.title && node.title !== node.shortLabel
                        ? `<p class="pfd-subtitle">${escapeHtml(node.title)}</p>`
                        : ''
                }
            </div>

            ${hookHtml}

            ${teaserHtml}

            ${discoverHtml}

            <div class="pfd-actions">
                <a
                    id="pfd-video-link"
                    class="btn-video"
                    href="${videoHref}"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    EXPLORAR VIDEO &#8599;
                </a>

                <label class="explored-toggle">
                    <span class="explored-toggle-text">MARCAR<br>EXPLORADO</span>
                    <input
                        type="checkbox"
                        id="pfd-explored-checkbox"
                        class="toggle-input"
                        ${isExplored ? 'checked' : ''}
                    >
                    <span class="toggle-track" aria-hidden="true">
                        <span class="toggle-thumb"></span>
                    </span>
                </label>
            </div>

            ${extraLinksHtml}

            ${crossLinksHtml}

            ${tagsHtml ? `<div class="pfd-tags">${tagsHtml}</div>` : ''}
        `;

        const checkbox = contentEl.querySelector('#pfd-explored-checkbox');
        if (checkbox) {
            checkbox.addEventListener('change', () => {
                if (typeof callbacks.onToggleExplored === 'function') {
                    callbacks.onToggleExplored(node.id, checkbox.checked);
                }
            });
        }

        const markExploredOnOpen = () => {
            if (checkbox && !checkbox.checked) {
                checkbox.checked = true;
            }
            if (typeof callbacks.onVideoExplore === 'function') {
                callbacks.onVideoExplore(node.id);
            }
        };

        const videoLink = contentEl.querySelector('#pfd-video-link');
        if (videoLink) {
            videoLink.addEventListener('click', markExploredOnOpen);
        }

        contentEl.querySelectorAll('.btn-extra-link').forEach((extraLink) => {
            extraLink.addEventListener('click', markExploredOnOpen);
        });

        contentEl.querySelectorAll('[data-jump-id]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const targetId = btn.getAttribute('data-jump-id');
                if (targetId && typeof callbacks.onJumpToNode === 'function') {
                    callbacks.onJumpToNode(targetId);
                }
            });
        });

        const isolateBtn = contentEl.querySelector('#pfd-isolate-crosslinks-btn');
        if (isolateBtn) {
            isolateBtn.addEventListener('click', () => {
                if (typeof callbacks.onIsolateCrossLinks === 'function') {
                    callbacks.onIsolateCrossLinks(node.id);
                }
            });
        }
    }

    function updateAltimeter({
        exploredCount = 0,
        totalCount = 0,
        altitudeFt = 0,
        rank = 'CADETE',
        nextRank = null,
        nodesToNext = 0
    } = {}) {
        const ratio = totalCount > 0 ? Math.min(1, Math.max(0, exploredCount / totalCount)) : 0;
        const pct = Math.round(ratio * 100);
        const nextLine = nextRank
            ? `PRÓXIMO (${nextRank}): -${nodesToNext} ${nodesToNext === 1 ? 'NODO' : 'NODOS'}`
            : 'RANGO MÁXIMO ALCANZADO';

        altimeterEl.innerHTML = `
            <div class="alt-gauge" aria-hidden="true">
                <div class="alt-ticks">
                    <span class="alt-tick major"></span>
                    <span class="alt-tick minor"></span>
                    <span class="alt-tick accent-m"></span>
                    <span class="alt-tick minor"></span>
                    <span class="alt-tick major"></span>
                    <span class="alt-tick minor"></span>
                    <span class="alt-tick accent-c"></span>
                    <span class="alt-tick minor"></span>
                    <span class="alt-tick major"></span>
                </div>
                <div class="alt-bar-track">
                    <div class="alt-bar-fill" style="height: ${pct}%"></div>
                </div>
            </div>
            <div class="alt-readout">
                <span class="alt-label">ALTIMETER // ${escapeHtml(rank)}</span>
                <span class="alt-value">${altitudeFt} FT</span>
                <span class="alt-pct">${pct}% COMPLETADO</span>
                <span class="alt-next-rank">${escapeHtml(nextLine)}</span>
            </div>
        `;
    }

    return {
        renderStandby,
        renderHub,
        renderNode,
        updateAltimeter
    };
}
