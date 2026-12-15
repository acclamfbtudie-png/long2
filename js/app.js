import { DINOSAURS, ERAS, CONTINENTS } from './data.js';

const COMPARE_STORAGE_KEY = 'mesozoic_archive_compare_ids_v1';

const state = {
  route: 'catalog',
  viewMode: 'grid', // 'grid' | 'table'
  searchQuery: '',
  cladeFilter: 'all',
  eraFilter: 'all',
  dietFilter: 'all',
  continentFilter: 'all',
  sortBy: 'accession',
  timelineEra: 'all',
  atlasContinent: 'all',
  compareIds: loadCompareIds(),
  activeSpecimenId: null,
};

function loadCompareIds() {
  try {
    const raw = localStorage.getItem(COMPARE_STORAGE_KEY);
    if (!raw) return ['tyrannosaurus', 'triceratops', 'brachiosaurus'];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.filter((id) => DINOSAURS.some((d) => d.id === id)).slice(0, 3);
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return ['tyrannosaurus', 'triceratops', 'brachiosaurus'];
}

function saveCompareIds() {
  try {
    localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(state.compareIds));
  } catch {
    // Ignore storage access errors
  }
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatWeight(weightKg) {
  if (weightKg >= 1000) {
    const tons = weightKg / 1000;
    return `${Number.isInteger(tons) ? tons : tons.toFixed(1)} 公噸`;
  }
  return `${weightKg} 公斤`;
}

function getFilteredDinosaurs() {
  const q = state.searchQuery.trim().toLowerCase();

  const filtered = DINOSAURS.filter((dino) => {
    if (state.cladeFilter !== 'all' && dino.clade !== state.cladeFilter) return false;
    if (state.eraFilter !== 'all' && dino.era !== state.eraFilter) return false;
    if (state.dietFilter !== 'all' && dino.diet !== state.dietFilter) return false;
    if (state.continentFilter !== 'all' && dino.continent !== state.continentFilter) return false;

    if (q) {
      const searchable = [
        dino.nameZh,
        dino.nameEn,
        dino.meaning,
        dino.cladeZh,
        dino.eraZh,
        dino.continentZh,
        dino.discoverySite,
        dino.summary,
        dino.accessionNo,
      ]
        .join(' ')
        .toLowerCase();
      if (!searchable.includes(q)) return false;
    }

    return true;
  });

  const sorted = [...filtered];
  if (state.sortBy === 'length-desc') {
    sorted.sort((a, b) => b.lengthM - a.lengthM);
  } else if (state.sortBy === 'weight-desc') {
    sorted.sort((a, b) => b.weightKg - a.weightKg);
  } else if (state.sortBy === 'age-desc') {
    sorted.sort((a, b) => b.myaStart - a.myaStart);
  } else {
    sorted.sort((a, b) => a.accessionNo.localeCompare(b.accessionNo));
  }

  return sorted;
}

function hasActiveFilters() {
  return (
    state.searchQuery.trim() !== '' ||
    state.cladeFilter !== 'all' ||
    state.eraFilter !== 'all' ||
    state.dietFilter !== 'all' ||
    state.continentFilter !== 'all'
  );
}

function updateCompareNavBadge() {
  const badge = document.getElementById('compare-nav-count');
  if (!badge) return;
  badge.textContent = state.compareIds.length > 0 ? `(${state.compareIds.length})` : '';
}

function toggleCompareSpecimen(id) {
  const exists = state.compareIds.includes(id);
  if (exists) {
    state.compareIds = state.compareIds.filter((item) => item !== id);
  } else if (state.compareIds.length < 3) {
    state.compareIds = [...state.compareIds, id];
  } else {
    state.compareIds = [...state.compareIds.slice(1), id];
  }
  saveCompareIds();
  updateCompareNavBadge();
  renderCatalog();
  if (state.route === 'compare') renderCompareView();
  if (state.activeSpecimenId === id) updateModalCompareButton();
}

/* ============================================================================
   View 1: Catalog Rendering (Grid & Ledger Table)
   ============================================================================ */
function renderCatalog() {
  const list = getFilteredDinosaurs();
  const gridEl = document.getElementById('catalog-grid');
  const tableWrapEl = document.getElementById('catalog-table-wrap');
  const emptyEl = document.getElementById('catalog-empty');
  const countEl = document.getElementById('results-count');
  const resetBtn = document.getElementById('btn-reset-filters');

  if (!gridEl || !tableWrapEl || !emptyEl || !countEl || !resetBtn) return;

  countEl.textContent = `顯示 ${list.length} 筆典藏標本（全館 ${DINOSAURS.length} 種）`;
  resetBtn.hidden = !hasActiveFilters();

  if (list.length === 0) {
    gridEl.innerHTML = '';
    tableWrapEl.innerHTML = '';
    gridEl.hidden = true;
    tableWrapEl.hidden = true;
    emptyEl.hidden = false;
    return;
  }

  emptyEl.hidden = true;

  if (state.viewMode === 'grid') {
    gridEl.hidden = false;
    tableWrapEl.hidden = true;
    gridEl.innerHTML = list
      .map((dino) => {
        const isCompared = state.compareIds.includes(dino.id);
        return `
          <article class="specimen-card">
            <button
              type="button"
              class="card-plate-btn"
              data-open-specimen="${escapeHtml(dino.id)}"
              aria-label="檢視 ${escapeHtml(dino.nameZh)} 詳細典藏資料"
            >
              <div class="card-image-wrap">
                <img
                  src="${escapeHtml(dino.image)}"
                  alt="${escapeHtml(dino.nameZh)}（${escapeHtml(dino.nameEn)}）化石標本"
                  loading="lazy"
                  referrerpolicy="no-referrer"
                  onerror="this.parentElement.classList.add('is-fallback')"
                />
                <div class="image-fallback-plate" aria-hidden="true">
                  <span class="fallback-code">${escapeHtml(dino.accessionNo)}</span>
                  <span class="fallback-title">${escapeHtml(dino.nameZh)}</span>
                </div>
              </div>
            </button>

            <div class="card-body">
              <div class="card-kicker-line">
                <span>${escapeHtml(dino.cladeZh)} · ${escapeHtml(dino.eraZh)} · ${escapeHtml(dino.continentZh)}</span>
                <span class="card-accession">${escapeHtml(dino.accessionNo)}</span>
              </div>

              <button
                type="button"
                class="card-title-btn"
                data-open-specimen="${escapeHtml(dino.id)}"
              >
                <h3 class="card-title">${escapeHtml(dino.nameZh)}</h3>
              </button>
              <p class="card-latin">${escapeHtml(dino.nameEn)}</p>
              <p class="card-summary">${escapeHtml(dino.summary)}</p>

              <div class="card-metrics-row tabular-nums">
                <span>體長 ${dino.lengthM.toFixed(1)} m</span>
                <span>體重 ${escapeHtml(formatWeight(dino.weightKg))}</span>
                <span>${escapeHtml(dino.dietZh)}</span>
              </div>

              <div class="card-actions-row">
                <button
                  type="button"
                  class="card-detail-btn"
                  data-open-specimen="${escapeHtml(dino.id)}"
                >
                  查閱標本檔案
                </button>
                <button
                  type="button"
                  class="card-compare-toggle ${isCompared ? 'is-selected' : ''}"
                  data-toggle-compare="${escapeHtml(dino.id)}"
                  aria-pressed="${isCompared ? 'true' : 'false'}"
                >
                  ${isCompared ? '已加入比對' : '+ 加入比對'}
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  } else {
    gridEl.hidden = true;
    tableWrapEl.hidden = false;
    tableWrapEl.innerHTML = `
      <table class="archive-table">
        <thead>
          <tr>
            <th>標本圖版</th>
            <th>典藏編號</th>
            <th>物種名稱 / 拉丁學名</th>
            <th>演化支</th>
            <th>地質年代</th>
            <th>主要產地</th>
            <th>食性</th>
            <th>體長</th>
            <th>預估體重</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map((dino) => {
              const isCompared = state.compareIds.includes(dino.id);
              return `
                <tr>
                  <td>
                    <img
                      class="table-thumb"
                      src="${escapeHtml(dino.image)}"
                      alt="${escapeHtml(dino.nameZh)}"
                      loading="lazy"
                      referrerpolicy="no-referrer"
                    />
                  </td>
                  <td class="card-accession tabular-nums">${escapeHtml(dino.accessionNo)}</td>
                  <td>
                    <button
                      type="button"
                      class="table-species-link"
                      data-open-specimen="${escapeHtml(dino.id)}"
                    >
                      ${escapeHtml(dino.nameZh)}
                    </button>
                    <div class="card-latin" style="margin: 2px 0 0; font-size: 0.8125rem;">
                      ${escapeHtml(dino.nameEn)}
                    </div>
                  </td>
                  <td>${escapeHtml(dino.cladeZh)}</td>
                  <td>${escapeHtml(dino.eraZh)}</td>
                  <td>${escapeHtml(dino.continentZh)}</td>
                  <td>${escapeHtml(dino.dietZh)}</td>
                  <td class="tabular-nums">${dino.lengthM.toFixed(1)} m</td>
                  <td class="tabular-nums">${escapeHtml(formatWeight(dino.weightKg))}</td>
                  <td>
                    <button
                      type="button"
                      class="card-compare-toggle ${isCompared ? 'is-selected' : ''}"
                      data-toggle-compare="${escapeHtml(dino.id)}"
                    >
                      ${isCompared ? '已加入比對' : '+ 比對'}
                    </button>
                  </td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    `;
  }
}

/* ============================================================================
   View 2: Stratigraphic Timeline Rendering
   ============================================================================ */
function renderTimelineView() {
  const container = document.getElementById('timeline-content');
  if (!container) return;

  const erasToRender =
    state.timelineEra === 'all' ? ERAS : ERAS.filter((era) => era.id === state.timelineEra);

  container.innerHTML = erasToRender
    .map((era) => {
      const speciesInEra = DINOSAURS.filter((d) => d.era === era.id).sort(
        (a, b) => b.myaStart - a.myaStart
      );

      return `
        <article class="era-stratum-block">
          <header class="era-stratum-header">
            <h2 class="era-stratum-title">${escapeHtml(era.nameZh)}（${speciesInEra.length} 種典藏）</h2>
            <span class="era-stratum-span tabular-nums">${escapeHtml(era.span)}</span>
          </header>
          <p class="era-stratum-summary">${escapeHtml(era.summary)}</p>

          <div class="timeline-entries-grid">
            ${speciesInEra
              .map((dino) => {
                const spanText =
                  dino.myaStart === dino.myaEnd
                    ? `約 ${dino.myaStart} 百萬年前`
                    : `${dino.myaStart}–${dino.myaEnd} 百萬年前`;
                return `
                  <button
                    type="button"
                    class="timeline-entry-card"
                    data-open-specimen="${escapeHtml(dino.id)}"
                  >
                    <img
                      class="timeline-entry-thumb"
                      src="${escapeHtml(dino.image)}"
                      alt="${escapeHtml(dino.nameZh)}"
                      loading="lazy"
                      referrerpolicy="no-referrer"
                    />
                    <div>
                      <div class="timeline-entry-meta tabular-nums">${escapeHtml(spanText)}</div>
                      <h3 class="timeline-entry-name">${escapeHtml(dino.nameZh)}</h3>
                      <div class="timeline-entry-sub">
                        ${escapeHtml(dino.cladeZh)} · ${escapeHtml(dino.continentZh)}
                      </div>
                    </div>
                  </button>
                `;
              })
              .join('')}
          </div>
        </article>
      `;
    })
    .join('');
}

/* ============================================================================
   View 3: Global Paleogeographic Atlas Rendering
   ============================================================================ */
function getContinentCount(continentId) {
  if (continentId === 'all') return DINOSAURS.length;
  return DINOSAURS.filter((d) => d.continent === continentId).length;
}

function renderAtlasView() {
  const svgWrap = document.getElementById('world-atlas-svg-wrap');
  const barEl = document.getElementById('continent-selector-bar');
  const activeLabelEl = document.getElementById('atlas-active-label');
  const detailEl = document.getElementById('atlas-region-detail');

  if (!svgWrap || !barEl || !activeLabelEl || !detailEl) return;

  const activeRegion =
    CONTINENTS.find((c) => c.id === state.atlasContinent) || CONTINENTS[0];
  const speciesList =
    state.atlasContinent === 'all'
      ? DINOSAURS
      : DINOSAURS.filter((d) => d.continent === state.atlasContinent);

  activeLabelEl.textContent = `${activeRegion.nameZh}（${speciesList.length} 種）`;

  const continentShapes = [
    {
      id: 'north-america',
      name: '北美洲',
      path: 'M 75 55 L 250 42 L 295 82 L 265 148 L 220 198 L 178 212 L 152 175 L 112 152 L 62 108 Z',
      cx: 175,
      cy: 120,
    },
    {
      id: 'south-america',
      name: '南美洲',
      path: 'M 218 228 L 288 238 L 325 292 L 295 362 L 256 418 L 236 412 L 228 334 L 204 274 Z',
      cx: 264,
      cy: 312,
    },
    {
      id: 'europe',
      name: '歐洲',
      path: 'M 435 58 L 548 52 L 564 115 L 520 144 L 448 142 L 424 106 Z',
      cx: 492,
      cy: 98,
    },
    {
      id: 'africa',
      name: '非洲',
      path: 'M 436 164 L 548 162 L 588 222 L 566 322 L 516 376 L 478 332 L 468 258 L 422 224 Z',
      cx: 508,
      cy: 256,
    },
    {
      id: 'asia',
      name: '亞洲',
      path: 'M 568 48 L 828 52 L 882 118 L 832 198 L 762 232 L 696 218 L 622 204 L 572 152 Z',
      cx: 718,
      cy: 136,
    },
    {
      id: 'oceania',
      name: '大洋洲',
      path: 'M 744 278 L 856 274 L 876 346 L 818 378 L 748 352 Z',
      cx: 810,
      cy: 326,
    },
    {
      id: 'antarctica',
      name: '南極洲',
      path: 'M 248 446 L 740 446 L 768 474 L 222 474 Z',
      cx: 494,
      cy: 462,
    },
  ];

  svgWrap.innerHTML = `
    <svg class="world-atlas-svg" viewBox="0 0 960 490" role="img" aria-label="全球各大洲恐龍化石分佈示意地圖">
      <g opacity="0.35" stroke="#b5aa98" stroke-width="0.6" stroke-dasharray="4 4">
        <line x1="0" y1="230" x2="960" y2="230" />
        <line x1="410" y1="0" x2="410" y2="490" />
      </g>
      ${continentShapes
        .map((c) => {
          const activeClass = state.atlasContinent === c.id ? 'is-active' : '';
          const count = getContinentCount(c.id);
          return `
            <g data-atlas-continent="${c.id}" tabindex="0" role="button" aria-label="檢視${c.name}的恐龍物種（${count} 種）">
              <path class="continent-shape ${activeClass}" d="${c.path}" />
              <g class="continent-marker-group">
                <text class="continent-marker-text" x="${c.cx}" y="${c.cy - 4}" text-anchor="middle">${c.name}</text>
                <text class="continent-marker-count" x="${c.cx}" y="${c.cy + 14}" text-anchor="middle">${count} 種</text>
              </g>
            </g>
          `;
        })
        .join('')}
    </svg>
  `;

  barEl.innerHTML = CONTINENTS.map((c) => {
    const active = state.atlasContinent === c.id;
    return `
      <button
        type="button"
        class="segmented-btn ${active ? 'is-active' : ''}"
        data-atlas-continent="${escapeHtml(c.id)}"
      >
        ${escapeHtml(c.nameZh)} (${getContinentCount(c.id)})
      </button>
    `;
  }).join('');

  detailEl.innerHTML = `
    <div class="atlas-region-head">
      <h2>${escapeHtml(activeRegion.nameZh)}典藏動物群（${speciesList.length} 種）</h2>
      <p style="margin-bottom: 6px; font-weight: 500; color: var(--accent-bronze);">
        代表性地層：${escapeHtml(activeRegion.formations)}
      </p>
      <p>${escapeHtml(activeRegion.summary)}</p>
    </div>

    <div class="timeline-entries-grid">
      ${speciesList
        .map(
          (dino) => `
          <button
            type="button"
            class="timeline-entry-card"
            data-open-specimen="${escapeHtml(dino.id)}"
          >
            <img
              class="timeline-entry-thumb"
              src="${escapeHtml(dino.image)}"
              alt="${escapeHtml(dino.nameZh)}"
              loading="lazy"
              referrerpolicy="no-referrer"
            />
            <div>
              <div class="timeline-entry-meta">${escapeHtml(dino.eraZh)} · ${escapeHtml(dino.cladeZh)}</div>
              <h3 class="timeline-entry-name">${escapeHtml(dino.nameZh)}</h3>
              <div class="timeline-entry-sub">${escapeHtml(dino.discoverySite)}</div>
            </div>
          </button>
        `
        )
        .join('')}
    </div>
  `;
}

/* ============================================================================
   View 4: Morphometric Comparison Studio
   ============================================================================ */
function renderCompareView() {
  const slotContainer = document.getElementById('compare-slot-controls');
  const stageEl = document.getElementById('compare-stage');
  const tableEl = document.getElementById('compare-table-container');

  if (!slotContainer || !stageEl || !tableEl) return;

  const slots = [0, 1, 2];
  slotContainer.innerHTML = slots
    .map((slotIndex) => {
      const currentId = state.compareIds[slotIndex] || '';
      return `
        <div class="control-group">
          <label class="control-label" for="compare-slot-${slotIndex}">比對標本槽位 0${slotIndex + 1}</label>
          <select id="compare-slot-${slotIndex}" class="select-control" data-compare-slot="${slotIndex}">
            <option value="">（未選取）</option>
            ${DINOSAURS.map(
              (dino) => `
                <option value="${escapeHtml(dino.id)}" ${dino.id === currentId ? 'selected' : ''}>
                  ${escapeHtml(dino.nameZh)} (${dino.lengthM}m · ${escapeHtml(dino.cladeZh)})
                </option>
              `
            ).join('')}
          </select>
        </div>
      `;
    })
    .join('');

  const selectedDinos = state.compareIds
    .map((id) => DINOSAURS.find((d) => d.id === id))
    .filter(Boolean);

  if (selectedDinos.length === 0) {
    stageEl.innerHTML = `
      <p style="margin: 0; color: var(--ink-secondary);">
        請從上方下拉選單選取至少一種恐龍標本，或點擊上方「快速組合」預設對照組。
      </p>
    `;
    tableEl.innerHTML = '';
    return;
  }

  const maxLength = Math.max(10, ...selectedDinos.map((d) => d.lengthM));

  stageEl.innerHTML = `
    <h2 style="margin: 0 0 18px; font-family: var(--font-serif); font-size: 1.375rem;">
      體長比例尺度對照（基準：成年人類 1.75 公尺）
    </h2>
    <div class="scale-bars-list">
      <div class="scale-row">
        <div>
          <div class="scale-label-name">現代成年人類</div>
          <div class="scale-label-sub">比例基準尺</div>
        </div>
        <div class="scale-track">
          <div class="scale-bar-fill is-human" style="width: ${Math.max(3, (1.75 / maxLength) * 100).toFixed(2)}%;"></div>
        </div>
        <div class="scale-value tabular-nums">1.75 m · 70 公斤</div>
      </div>

      ${selectedDinos
        .map((dino) => {
          const widthPct = Math.max(4, (dino.lengthM / maxLength) * 100);
          return `
            <div class="scale-row">
              <div>
                <div class="scale-label-name">${escapeHtml(dino.nameZh)}</div>
                <div class="scale-label-sub">${escapeHtml(dino.cladeZh)} · ${escapeHtml(dino.eraZh)}</div>
              </div>
              <div class="scale-track">
                <div class="scale-bar-fill" style="width: ${widthPct.toFixed(2)}%;"></div>
              </div>
              <div class="scale-value tabular-nums">
                ${dino.lengthM.toFixed(1)} m · ${escapeHtml(formatWeight(dino.weightKg))}
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;

  tableEl.innerHTML = `
    <table class="archive-table">
      <thead>
        <tr>
          <th>比對指標</th>
          ${selectedDinos
            .map(
              (dino) => `
              <th>
                <button type="button" class="table-species-link" data-open-specimen="${escapeHtml(dino.id)}">
                  ${escapeHtml(dino.nameZh)}
                </button>
              </th>
            `
            )
            .join('')}
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>圖版預覽</td>
          ${selectedDinos
            .map(
              (dino) => `
              <td>
                <img class="table-thumb" style="width: 120px; height: 84px;" src="${escapeHtml(dino.image)}" alt="${escapeHtml(dino.nameZh)}" referrerpolicy="no-referrer" />
              </td>
            `
            )
            .join('')}
        </tr>
        <tr>
          <td>拉丁學名</td>
          ${selectedDinos.map((d) => `<td style="font-style: italic;">${escapeHtml(d.nameEn)}</td>`).join('')}
        </tr>
        <tr>
          <td>分類演化支</td>
          ${selectedDinos.map((d) => `<td>${escapeHtml(d.cladeZh)}</td>`).join('')}
        </tr>
        <tr>
          <td>生存時代</td>
          ${selectedDinos.map((d) => `<td>${escapeHtml(d.periodDetail)}</td>`).join('')}
        </tr>
        <tr>
          <td>食性特徵</td>
          ${selectedDinos.map((d) => `<td>${escapeHtml(d.dietZh)}</td>`).join('')}
        </tr>
        <tr>
          <td>預估體長</td>
          ${selectedDinos.map((d) => `<td class="tabular-nums">${d.lengthM.toFixed(1)} 公尺</td>`).join('')}
        </tr>
        <tr>
          <td>預估體高</td>
          ${selectedDinos.map((d) => `<td class="tabular-nums">${d.heightM.toFixed(1)} 公尺</td>`).join('')}
        </tr>
        <tr>
          <td>預估體重</td>
          ${selectedDinos.map((d) => `<td class="tabular-nums">${escapeHtml(formatWeight(d.weightKg))}</td>`).join('')}
        </tr>
        <tr>
          <td>主要發現地</td>
          ${selectedDinos.map((d) => `<td>${escapeHtml(d.discoverySite)}</td>`).join('')}
        </tr>
        <tr>
          <td>解剖結構摘要</td>
          ${selectedDinos.map((d) => `<td>${escapeHtml(d.anatomyHighlights)}</td>`).join('')}
        </tr>
      </tbody>
    </table>
  `;
}

/* ============================================================================
   Specimen Accession Detail Modal
   ============================================================================ */
function updateModalCompareButton() {
  const btn = document.getElementById('modal-compare-btn');
  if (!btn || !state.activeSpecimenId) return;
  const isSelected = state.compareIds.includes(state.activeSpecimenId);
  btn.textContent = isSelected ? '已加入體型比對（點擊移除）' : '加入體型比對室';
}

function openSpecimenModal(id, pushHash = true) {
  const dino = DINOSAURS.find((d) => d.id === id);
  if (!dino) return;

  state.activeSpecimenId = id;
  if (pushHash) {
    history.replaceState(null, '', `#specimen/${id}`);
  }

  const modal = document.getElementById('specimen-modal');
  const accessionEl = document.getElementById('modal-accession-no');
  const bodyEl = document.getElementById('modal-body');

  if (!modal || !accessionEl || !bodyEl) return;

  accessionEl.textContent = `ACCESSION NO. ${dino.accessionNo} · ${dino.cladeZh}`;
  updateModalCompareButton();

  const relatedSpecies = DINOSAURS.filter(
    (other) => other.id !== dino.id && (other.clade === dino.clade || other.continent === dino.continent)
  ).slice(0, 3);

  bodyEl.innerHTML = `
    <div class="modal-hero-grid">
      <figure style="margin: 0;">
        <div class="modal-plate-frame">
          <img
            src="${escapeHtml(dino.image)}"
            alt="${escapeHtml(dino.nameZh)}（${escapeHtml(dino.nameEn)}）化石標本"
            referrerpolicy="no-referrer"
            onerror="this.parentElement.classList.add('is-fallback')"
          />
          <div class="image-fallback-plate" aria-hidden="true">
            <span class="fallback-code">${escapeHtml(dino.accessionNo)}</span>
            <span class="fallback-title">${escapeHtml(dino.nameZh)}</span>
          </div>
        </div>
        <figcaption class="figure-caption">
          ${escapeHtml(dino.imageCaption)}（來源：${escapeHtml(dino.imageSource)}）
        </figcaption>
      </figure>

      <div>
        <h2 id="modal-species-title" class="modal-species-title">${escapeHtml(dino.nameZh)}</h2>
        <p class="modal-species-latin">${escapeHtml(dino.nameEn)}</p>
        <p class="modal-meaning">詞源含義：「${escapeHtml(dino.meaning)}」</p>

        <dl class="accession-dl">
          <div class="accession-dl-row">
            <dt>演化分類</dt>
            <dd>${escapeHtml(dino.cladeZh)}</dd>
          </div>
          <div class="accession-dl-row">
            <dt>地質年代</dt>
            <dd class="tabular-nums">${escapeHtml(dino.periodDetail)}</dd>
          </div>
          <div class="accession-dl-row">
            <dt>食性習性</dt>
            <dd>${escapeHtml(dino.dietZh)}</dd>
          </div>
          <div class="accession-dl-row">
            <dt>體型規格</dt>
            <dd class="tabular-nums">
              體長 ${dino.lengthM.toFixed(1)} 公尺 · 體高 ${dino.heightM.toFixed(1)} 公尺 · 體重約 ${escapeHtml(formatWeight(dino.weightKg))}
            </dd>
          </div>
          <div class="accession-dl-row">
            <dt>主要產地</dt>
            <dd>${escapeHtml(dino.continentZh)} — ${escapeHtml(dino.discoverySite)}</dd>
          </div>
          <div class="accession-dl-row">
            <dt>科學命名</dt>
            <dd class="tabular-nums">${escapeHtml(dino.namer)}，${dino.yearNamed} 年</dd>
          </div>
        </dl>
      </div>
    </div>

    <div class="modal-essay-grid">
      <section class="essay-block">
        <h3>概述與分類意義</h3>
        <p>${escapeHtml(dino.summary)}</p>
      </section>
      <section class="essay-block">
        <h3>解剖構造與演化特徵</h3>
        <p>${escapeHtml(dino.anatomyHighlights)}</p>
      </section>
    </div>

    <section class="essay-block" style="margin-top: 22px;">
      <h3>古生態學與棲息環境</h3>
      <p>${escapeHtml(dino.paleoecology)}</p>
    </section>

    <section class="modal-related-section">
      <h3 class="modal-related-title">關聯演化支與同區出土標本</h3>
      <div class="related-list">
        ${relatedSpecies
          .map(
            (rel) => `
            <button type="button" class="related-btn" data-open-specimen="${escapeHtml(rel.id)}">
              <img src="${escapeHtml(rel.image)}" alt="${escapeHtml(rel.nameZh)}" referrerpolicy="no-referrer" />
              <div>
                <div class="related-btn-name">${escapeHtml(rel.nameZh)}</div>
                <div class="related-btn-sub">${escapeHtml(rel.cladeZh)} · ${escapeHtml(rel.continentZh)}</div>
              </div>
            </button>
          `
          )
          .join('')}
      </div>
    </section>
  `;

  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  document.getElementById('modal-close-btn')?.focus();
}

function closeSpecimenModal() {
  const modal = document.getElementById('specimen-modal');
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  document.body.style.overflow = '';
  state.activeSpecimenId = null;
  history.replaceState(null, '', `#${state.route}`);
}

/* ============================================================================
   SPA Routing & Event Delegation
   ============================================================================ */
function switchRoute(routeName, updateHash = true) {
  const validRoutes = ['catalog', 'timeline', 'atlas', 'compare'];
  const targetRoute = validRoutes.includes(routeName) ? routeName : 'catalog';
  state.route = targetRoute;

  document.querySelectorAll('.spa-view').forEach((section) => {
    const isTarget = section.id === `view-${targetRoute}`;
    section.hidden = !isTarget;
    section.classList.toggle('is-active', isTarget);
  });

  document.querySelectorAll('[data-route]').forEach((link) => {
    link.classList.toggle('is-active', link.getAttribute('data-route') === targetRoute);
  });

  if (updateHash && !state.activeSpecimenId) {
    history.replaceState(null, '', `#${targetRoute}`);
  }

  if (targetRoute === 'catalog') renderCatalog();
  if (targetRoute === 'timeline') renderTimelineView();
  if (targetRoute === 'atlas') renderAtlasView();
  if (targetRoute === 'compare') renderCompareView();

  const drawer = document.getElementById('mobile-nav-drawer');
  const menuBtn = document.getElementById('btn-mobile-menu');
  if (drawer && !drawer.hidden) {
    drawer.hidden = true;
    menuBtn?.setAttribute('aria-expanded', 'false');
  }
}

function handleHashChange() {
  const hash = window.location.hash.replace('#', '');
  if (hash.startsWith('specimen/')) {
    const id = hash.slice('specimen/'.length);
    switchRoute(state.route, false);
    openSpecimenModal(id, false);
    return;
  }

  if (hash === 'catalog-controls') {
    switchRoute('catalog', false);
    return;
  }

  if (['catalog', 'timeline', 'atlas', 'compare'].includes(hash)) {
    closeSpecimenModal();
    switchRoute(hash, false);
  } else {
    switchRoute('catalog', false);
  }
}

function resetAllFilters() {
  state.searchQuery = '';
  state.cladeFilter = 'all';
  state.eraFilter = 'all';
  state.dietFilter = 'all';
  state.continentFilter = 'all';
  state.sortBy = 'accession';

  const searchInput = document.getElementById('search-input');
  const eraSelect = document.getElementById('filter-era');
  const dietSelect = document.getElementById('filter-diet');
  const continentSelect = document.getElementById('filter-continent');
  const sortSelect = document.getElementById('sort-select');

  if (searchInput) searchInput.value = '';
  if (eraSelect) eraSelect.value = 'all';
  if (dietSelect) dietSelect.value = 'all';
  if (continentSelect) continentSelect.value = 'all';
  if (sortSelect) sortSelect.value = 'accession';

  document.querySelectorAll('#clade-tabs .segmented-btn').forEach((btn) => {
    const active = btn.getAttribute('data-clade') === 'all';
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  renderCatalog();
}

function bindEvents() {
  // Navigation & Route Links
  document.addEventListener('click', (event) => {
    const routeTrigger = event.target.closest('[data-route]');
    if (routeTrigger) {
      const targetRoute = routeTrigger.getAttribute('data-route');
      if (targetRoute) {
        event.preventDefault();
        closeSpecimenModal();
        switchRoute(targetRoute, true);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    const openSpecimenTrigger = event.target.closest('[data-open-specimen]');
    if (openSpecimenTrigger) {
      const id = openSpecimenTrigger.getAttribute('data-open-specimen');
      if (id) openSpecimenModal(id, true);
      return;
    }

    const compareToggleTrigger = event.target.closest('[data-toggle-compare]');
    if (compareToggleTrigger) {
      const id = compareToggleTrigger.getAttribute('data-toggle-compare');
      if (id) toggleCompareSpecimen(id);
      return;
    }

    const atlasContinentTrigger = event.target.closest('[data-atlas-continent]');
    if (atlasContinentTrigger) {
      const continent = atlasContinentTrigger.getAttribute('data-atlas-continent');
      if (continent) {
        state.atlasContinent = continent;
        renderAtlasView();
      }
      return;
    }

    if (event.target.closest('[data-close-modal="true"]') || event.target.id === 'modal-close-btn') {
      closeSpecimenModal();
      return;
    }
  });

  // Keyboard accessibility for SVG continent paths
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeSpecimenModal();
    }
    if (event.key === 'Enter' || event.key === ' ') {
      const atlasTarget = event.target.closest('[data-atlas-continent]');
      if (atlasTarget && atlasTarget.tagName.toLowerCase() === 'g') {
        event.preventDefault();
        state.atlasContinent = atlasTarget.getAttribute('data-atlas-continent') || 'all';
        renderAtlasView();
      }
    }
  });

  // Search & Filter Controls
  document.getElementById('search-input')?.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderCatalog();
  });

  document.getElementById('filter-era')?.addEventListener('change', (e) => {
    state.eraFilter = e.target.value;
    renderCatalog();
  });

  document.getElementById('filter-diet')?.addEventListener('change', (e) => {
    state.dietFilter = e.target.value;
    renderCatalog();
  });

  document.getElementById('filter-continent')?.addEventListener('change', (e) => {
    state.continentFilter = e.target.value;
    renderCatalog();
  });

  document.getElementById('sort-select')?.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderCatalog();
  });

  document.getElementById('clade-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-clade]');
    if (!btn) return;
    state.cladeFilter = btn.getAttribute('data-clade') || 'all';
    document.querySelectorAll('#clade-tabs .segmented-btn').forEach((item) => {
      const active = item === btn;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-selected', String(active));
    });
    renderCatalog();
  });

  // View Mode Switch (Grid / Ledger Table)
  document.getElementById('btn-mode-grid')?.addEventListener('click', () => {
    state.viewMode = 'grid';
    document.getElementById('btn-mode-grid')?.classList.add('is-active');
    document.getElementById('btn-mode-table')?.classList.remove('is-active');
    document.getElementById('btn-mode-grid')?.setAttribute('aria-pressed', 'true');
    document.getElementById('btn-mode-table')?.setAttribute('aria-pressed', 'false');
    renderCatalog();
  });

  document.getElementById('btn-mode-table')?.addEventListener('click', () => {
    state.viewMode = 'table';
    document.getElementById('btn-mode-table')?.classList.add('is-active');
    document.getElementById('btn-mode-grid')?.classList.remove('is-active');
    document.getElementById('btn-mode-table')?.setAttribute('aria-pressed', 'true');
    document.getElementById('btn-mode-grid')?.setAttribute('aria-pressed', 'false');
    renderCatalog();
  });

  // Reset Filters
  document.getElementById('btn-reset-filters')?.addEventListener('click', resetAllFilters);
  document.getElementById('btn-empty-reset')?.addEventListener('click', resetAllFilters);

  // Random Specimen CTA
  document.getElementById('btn-random-specimen')?.addEventListener('click', () => {
    const pick = DINOSAURS[Math.floor(Math.random() * DINOSAURS.length)];
    if (pick) openSpecimenModal(pick.id, true);
  });

  // Mobile Menu Drawer
  document.getElementById('btn-mobile-menu')?.addEventListener('click', () => {
    const drawer = document.getElementById('mobile-nav-drawer');
    const btn = document.getElementById('btn-mobile-menu');
    if (!drawer || !btn) return;
    const isHidden = drawer.hidden;
    drawer.hidden = !isHidden;
    btn.setAttribute('aria-expanded', String(isHidden));
  });

  // Timeline Era Filter
  document.querySelector('.timeline-era-nav')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-timeline-era]');
    if (!btn) return;
    state.timelineEra = btn.getAttribute('data-timeline-era') || 'all';
    document.querySelectorAll('.timeline-era-nav .segmented-btn').forEach((item) => {
      item.classList.toggle('is-active', item === btn);
    });
    renderTimelineView();
  });

  // Compare View Slots & Presets
  document.getElementById('compare-slot-controls')?.addEventListener('change', (e) => {
    const select = e.target.closest('[data-compare-slot]');
    if (!select) return;
    const slotIdx = Number(select.getAttribute('data-compare-slot'));
    const nextIds = [...state.compareIds];
    nextIds[slotIdx] = select.value;
    state.compareIds = [...new Set(nextIds.filter(Boolean))];
    saveCompareIds();
    updateCompareNavBadge();
    renderCompareView();
  });

  document.querySelector('.compare-quick-presets')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-preset]');
    if (!btn) return;
    const preset = btn.getAttribute('data-preset');
    if (preset === 'apex') {
      state.compareIds = ['tyrannosaurus', 'spinosaurus', 'giganotosaurus'];
    } else if (preset === 'giants') {
      state.compareIds = ['argentinosaurus', 'diplodocus', 'brachiosaurus'];
    } else if (preset === 'china') {
      state.compareIds = ['mamenchisaurus', 'yutyrannus', 'velociraptor'];
    }
    saveCompareIds();
    updateCompareNavBadge();
    renderCompareView();
  });

  // Modal Compare Button
  document.getElementById('modal-compare-btn')?.addEventListener('click', () => {
    if (state.activeSpecimenId) {
      toggleCompareSpecimen(state.activeSpecimenId);
    }
  });

  window.addEventListener('hashchange', handleHashChange);
}

function init() {
  const totalStatEl = document.getElementById('stat-total-species');
  if (totalStatEl) {
    totalStatEl.textContent = `${DINOSAURS.length} 種`;
  }
  updateCompareNavBadge();
  bindEvents();
  handleHashChange();
}

init();
