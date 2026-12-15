import { DINOSAURS, ERAS, CONTINENTS, FOOD_ITEMS } from './data.js';
import { UI_TEXT, t } from './i18n.js';
import { createSim5dController } from './sim5d.js';

const COMPARE_STORAGE_KEY = 'mesozoic_archive_compare_ids_v1';
const LANG_STORAGE_KEY = 'mesozoic_archive_lang_v1';
const FEED_STATS_KEY = 'mesozoic_archive_feed_stats_v1';

const state = {
  lang: loadLang(),
  route: 'catalog',
  viewMode: 'grid', // 'grid' | 'table'
  imageMode: 'living', // 'living' | 'fossil'
  searchQuery: '',
  habitatFilter: 'all', // 'all' | 'carnivore' | 'herbivore' | 'aquatic'
  cladeFilter: 'all',
  eraFilter: 'all',
  continentFilter: 'all',
  sortBy: 'accession',
  timelineEra: 'all',
  atlasContinent: 'all',
  compareIds: loadCompareIds(),
  activeSpecimenId: null,
  modalImageMode: 'living',
  // Feeding Sanctuary state
  feedCategory: 'all',
  feedSpeciesId: 'tyrannosaurus',
  feedEnergy: 35,
  feedMood: 'idle', // 'idle' | 'eating' | 'refusing' | 'petted'
  feedMessageKey: 'feedingStatusIdle',
  feedCustomMessage: '',
  feedSoundEnabled: true,
  feedStats: loadFeedStats(),
  lastFedFoodIcon: '',
  feedHovering: false,
  // 5D Simulator state
  sim5dCategory: 'all',
  sim5dSpeciesId: 'tyrannosaurus',
  sim5dHudCollapsed: false,
  sim5dAction: 'idle',
  sim5dTime: 'noon',
  sim5dWeather: 'clear',
  sim5dLayer: 'skin',
  sim5dHumanScale: false,
  sim5dSound: true,
};

let feedResetTimer = null;
let sim5dController = null;

window.fitPlateImage = function fitPlateImage(img, forceContain) {
  const frame = img?.parentElement;
  if (!frame || !img.naturalWidth || !img.naturalHeight) return;
  const ratio = img.naturalWidth / img.naturalHeight;
  const isPng = img.src.toLowerCase().includes('.png');
  if (forceContain || isPng || ratio > 1.62 || ratio < 0.85) {
    frame.classList.add('is-framed-contain');
  } else {
    frame.classList.remove('is-framed-contain');
  }
};

window.fitThumbImage = function fitThumbImage(img, forceContain) {
  if (!img || !img.naturalWidth || !img.naturalHeight) return;
  const ratio = img.naturalWidth / img.naturalHeight;
  const isPng = img.src.toLowerCase().includes('.png');
  if (forceContain || isPng || ratio > 1.62 || ratio < 0.85) {
    img.classList.add('is-thumb-contain');
  } else {
    img.classList.remove('is-thumb-contain');
  }
};

function loadLang() {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved && UI_TEXT[saved]) return saved;
  } catch {
    // ignore storage errors
  }
  return 'zh';
}

function saveLang() {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, state.lang);
  } catch {
    // ignore
  }
}

function loadCompareIds() {
  try {
    const raw = localStorage.getItem(COMPARE_STORAGE_KEY);
    if (!raw) return ['tyrannosaurus', 'triceratops', 'mosasaurus'];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.filter((id) => DINOSAURS.some((d) => d.id === id)).slice(0, 3);
    }
  } catch {
    // ignore
  }
  return ['tyrannosaurus', 'triceratops', 'mosasaurus'];
}

function saveCompareIds() {
  try {
    localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(state.compareIds));
  } catch {
    // ignore
  }
}

function loadFeedStats() {
  try {
    const raw = localStorage.getItem(FEED_STATS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        streak: Number(parsed.streak) || 0,
        totalFed: Number(parsed.totalFed) || 0,
      };
    }
  } catch {
    // ignore
  }
  return { streak: 0, totalFed: 0 };
}

function saveFeedStats() {
  try {
    localStorage.setItem(FEED_STATS_KEY, JSON.stringify(state.feedStats));
  } catch {
    // ignore
  }
}

function pick(localizedObj) {
  if (!localizedObj) return '';
  if (typeof localizedObj === 'string') return localizedObj;
  return localizedObj[state.lang] || localizedObj.zh || localizedObj.en || '';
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
    const val = Number.isInteger(tons) ? tons : tons.toFixed(1);
    return `${val} ${t(state.lang, 'tonUnit')}`;
  }
  return `${weightKg} ${t(state.lang, 'kgUnit')}`;
}

function getCategoryLabel(cat) {
  if (cat === 'carnivore') return t(state.lang, 'catCarnivore');
  if (cat === 'herbivore') return t(state.lang, 'catHerbivore');
  if (cat === 'aquatic') return t(state.lang, 'catAquatic');
  return t(state.lang, 'catAll');
}

function getSpecimenImage(dino, mode = state.imageMode) {
  return mode === 'fossil' ? dino.fossilImage : dino.livingImage;
}

/* ============================================================================
   Gentle Web Audio Synthesizer for Feeding Feedback (zero external files)
   ============================================================================ */
let audioCtx = null;

function playSound(type) {
  if (!state.feedSoundEnabled) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    if (!audioCtx) audioCtx = new AudioContextClass();
    if (audioCtx.state === 'suspended') audioCtx.resume();

    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    if (type === 'eat') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.24);
    } else if (type === 'wrong') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.linearRampToValueAtTime(130, now + 0.18);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.24);
    } else if (type === 'pet') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(660, now + 0.18);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.start(now);
      osc.stop(now + 0.26);
    }
  } catch {
    // Ignore audio context restrictions
  }
}

/* ============================================================================
   Language Application
   ============================================================================ */
function applyLanguage() {
  document.documentElement.lang = t(state.lang, 'htmlLang');
  document.title = t(state.lang, 'pageTitle');

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) {
      el.textContent = t(state.lang, key);
    }
  });

  const searchInput = document.getElementById('search-input');
  if (searchInput) {
    searchInput.placeholder = t(state.lang, 'searchPlaceholder');
  }

  const statTotalEl = document.getElementById('stat-total-species');
  if (statTotalEl) {
    statTotalEl.textContent = `${DINOSAURS.length} ${t(state.lang, 'statSpeciesUnit')}`;
  }

  // Rebuild continent dropdown options in current language
  const contSelect = document.getElementById('filter-continent');
  if (contSelect) {
    const currentVal = state.continentFilter;
    contSelect.innerHTML = CONTINENTS.map((c) => {
      const label = c.id === 'all' ? t(state.lang, 'continentAll') : pick(c.name);
      return `<option value="${escapeHtml(c.id)}" ${c.id === currentVal ? 'selected' : ''}>${escapeHtml(label)}</option>`;
    }).join('');
  }

  // Update active language button
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-lang') === state.lang);
  });

  // Update habitat tab labels with counts
  const counts = {
    all: DINOSAURS.length,
    carnivore: DINOSAURS.filter((d) => d.habitatCategory === 'carnivore').length,
    herbivore: DINOSAURS.filter((d) => d.habitatCategory === 'herbivore').length,
    aquatic: DINOSAURS.filter((d) => d.habitatCategory === 'aquatic').length,
  };

  document.querySelectorAll('#habitat-tabs .segmented-btn').forEach((btn) => {
    const cat = btn.getAttribute('data-habitat');
    if (cat && counts[cat] !== undefined) {
      btn.textContent = `${getCategoryLabel(cat)} (${counts[cat]})`;
    }
  });

  document.querySelectorAll('#feeding-category-tabs .segmented-btn').forEach((btn) => {
    const cat = btn.getAttribute('data-feed-cat');
    if (cat && counts[cat] !== undefined) {
      btn.textContent = `${getCategoryLabel(cat)} (${counts[cat]})`;
    }
  });

  document.querySelectorAll('#sim5d-cat-tabs .sim5d-chip').forEach((btn) => {
    const cat = btn.getAttribute('data-sim5d-cat');
    if (cat && counts[cat] !== undefined) {
      btn.textContent = `${getCategoryLabel(cat)} (${counts[cat]})`;
    }
  });

  // Re-render current active views
  renderCatalog();
  if (state.route === 'feeding') renderFeedingView();
  if (state.route === 'timeline') renderTimelineView();
  if (state.route === 'atlas') renderAtlasView();
  if (state.route === 'compare') renderCompareView();
  if (state.route === 'sim5d') renderSim5dUI();
  if (state.activeSpecimenId) openSpecimenModal(state.activeSpecimenId, false);
}

/* ============================================================================
   Catalog Filtering & Rendering
   ============================================================================ */
function getFilteredDinosaurs() {
  const q = state.searchQuery.trim().toLowerCase();

  const filtered = DINOSAURS.filter((dino) => {
    if (state.habitatFilter !== 'all' && dino.habitatCategory !== state.habitatFilter) return false;
    if (state.cladeFilter !== 'all' && dino.clade !== state.cladeFilter) return false;
    if (state.eraFilter !== 'all' && dino.era !== state.eraFilter) return false;
    if (state.continentFilter !== 'all' && dino.continent !== state.continentFilter) return false;

    if (q) {
      const searchable = [
        dino.names.zh,
        dino.names.vi,
        dino.names.en,
        dino.nameEn,
        pick(dino.meanings),
        pick(dino.cladeLabels),
        pick(dino.eraLabels),
        pick(dino.continentLabels),
        pick(dino.discoverySites),
        pick(dino.summaries),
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
    state.habitatFilter !== 'all' ||
    state.cladeFilter !== 'all' ||
    state.eraFilter !== 'all' ||
    state.continentFilter !== 'all'
  );
}

function updateCompareNavBadge() {
  const badge = document.getElementById('compare-nav-count');
  if (!badge) return;
  badge.textContent = state.compareIds.length > 0 ? ` (${state.compareIds.length})` : '';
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

function renderCatalog() {
  const list = getFilteredDinosaurs();
  const gridEl = document.getElementById('catalog-grid');
  const tableWrapEl = document.getElementById('catalog-table-wrap');
  const emptyEl = document.getElementById('catalog-empty');
  const countEl = document.getElementById('results-count');
  const resetBtn = document.getElementById('btn-reset-filters');

  if (!gridEl || !tableWrapEl || !emptyEl || !countEl || !resetBtn) return;

  countEl.textContent = t(state.lang, 'resultsShowing', {
    n: list.length,
    total: DINOSAURS.length,
  });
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
        const imgSrc = getSpecimenImage(dino, state.imageMode);
        const displayName = pick(dino.names);
        return `
          <article class="specimen-card">
            <button
              type="button"
              class="card-plate-btn"
              data-open-specimen="${escapeHtml(dino.id)}"
              aria-label="${escapeHtml(displayName)}"
            >
              <div class="card-image-wrap ${state.imageMode === 'fossil' ? 'is-framed-contain' : ''}">
                <img
                  src="${escapeHtml(imgSrc)}"
                  alt="${escapeHtml(displayName)} (${escapeHtml(dino.nameEn)})"
                  loading="lazy"
                  referrerpolicy="no-referrer"
                  onload="fitPlateImage(this, ${state.imageMode === 'fossil'})"
                  onerror="this.parentElement.classList.add('is-fallback')"
                />
                <div class="image-fallback-plate" aria-hidden="true">
                  <span class="fallback-code">${escapeHtml(dino.accessionNo)}</span>
                  <span class="fallback-title">${escapeHtml(displayName)}</span>
                </div>
              </div>
            </button>

            <div class="card-body">
              <div class="card-kicker-line">
                <span>${escapeHtml(getCategoryLabel(dino.habitatCategory))} · ${escapeHtml(pick(dino.eraLabels))} · ${escapeHtml(pick(dino.continentLabels))}</span>
                <span class="card-accession">${escapeHtml(dino.accessionNo)}</span>
              </div>

              <button
                type="button"
                class="card-title-btn"
                data-open-specimen="${escapeHtml(dino.id)}"
              >
                <h3 class="card-title">${escapeHtml(displayName)}</h3>
              </button>
              <p class="card-latin">${escapeHtml(dino.nameEn)}</p>
              <p class="card-summary">${escapeHtml(pick(dino.summaries))}</p>

              <div class="card-metrics-row tabular-nums">
                <span>${t(state.lang, 'lengthLabel')} ${dino.lengthM.toFixed(1)} ${t(state.lang, 'meterUnit')}</span>
                <span>${t(state.lang, 'weightLabel')} ${escapeHtml(formatWeight(dino.weightKg))}</span>
                <span>${escapeHtml(pick(dino.cladeLabels))}</span>
              </div>

              <div class="card-actions-row">
                <button
                  type="button"
                  class="card-detail-btn"
                  data-open-specimen="${escapeHtml(dino.id)}"
                >
                  ${escapeHtml(t(state.lang, 'btnViewDetail'))}
                </button>
                <button
                  type="button"
                  class="card-compare-toggle"
                  data-sim5d-specimen="${escapeHtml(dino.id)}"
                >
                  ${escapeHtml(t(state.lang, 'btnSim5dThis'))}
                </button>
                <button
                  type="button"
                  class="card-compare-toggle"
                  data-feed-specimen="${escapeHtml(dino.id)}"
                >
                  ${escapeHtml(t(state.lang, 'btnFeedThis'))}
                </button>
                <button
                  type="button"
                  class="card-compare-toggle ${isCompared ? 'is-selected' : ''}"
                  data-toggle-compare="${escapeHtml(dino.id)}"
                  aria-pressed="${isCompared ? 'true' : 'false'}"
                >
                  ${escapeHtml(isCompared ? t(state.lang, 'btnAddedCompare') : t(state.lang, 'btnAddCompare'))}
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
            <th>${escapeHtml(t(state.lang, 'tableThumb'))}</th>
            <th>${escapeHtml(t(state.lang, 'tableAcc'))}</th>
            <th>${escapeHtml(t(state.lang, 'tableName'))}</th>
            <th>${escapeHtml(t(state.lang, 'tableCategory'))}</th>
            <th>${escapeHtml(t(state.lang, 'tableClade'))}</th>
            <th>${escapeHtml(t(state.lang, 'tableEra'))}</th>
            <th>${escapeHtml(t(state.lang, 'tableContinent'))}</th>
            <th>${escapeHtml(t(state.lang, 'tableLength'))}</th>
            <th>${escapeHtml(t(state.lang, 'tableWeight'))}</th>
            <th>${escapeHtml(t(state.lang, 'tableAction'))}</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map((dino) => {
              const isCompared = state.compareIds.includes(dino.id);
              const imgSrc = getSpecimenImage(dino, state.imageMode);
              const displayName = pick(dino.names);
              return `
                <tr>
                  <td>
                    <img
                      class="table-thumb"
                      src="${escapeHtml(imgSrc)}"
                      alt="${escapeHtml(displayName)}"
                      loading="lazy"
                      referrerpolicy="no-referrer"
                      onload="fitThumbImage(this, ${state.imageMode === 'fossil'})"
                    />
                  </td>
                  <td class="card-accession tabular-nums">${escapeHtml(dino.accessionNo)}</td>
                  <td>
                    <button
                      type="button"
                      class="table-species-link"
                      data-open-specimen="${escapeHtml(dino.id)}"
                    >
                      ${escapeHtml(displayName)}
                    </button>
                    <div class="card-latin" style="margin: 2px 0 0; font-size: 0.8125rem;">
                      ${escapeHtml(dino.nameEn)}
                    </div>
                  </td>
                  <td>${escapeHtml(getCategoryLabel(dino.habitatCategory))}</td>
                  <td>${escapeHtml(pick(dino.cladeLabels))}</td>
                  <td>${escapeHtml(pick(dino.eraLabels))}</td>
                  <td>${escapeHtml(pick(dino.continentLabels))}</td>
                  <td class="tabular-nums">${dino.lengthM.toFixed(1)} ${escapeHtml(t(state.lang, 'meterUnit'))}</td>
                  <td class="tabular-nums">${escapeHtml(formatWeight(dino.weightKg))}</td>
                  <td>
                    <button
                      type="button"
                      class="card-compare-toggle ${isCompared ? 'is-selected' : ''}"
                      data-toggle-compare="${escapeHtml(dino.id)}"
                    >
                      ${escapeHtml(isCompared ? t(state.lang, 'btnAddedCompare') : t(state.lang, 'btnAddCompare'))}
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
   View 2: Interactive Dinosaur Feeding Sanctuary
   ============================================================================ */
function renderFoodSvg(iconType) {
  switch (iconType) {
    case 'meat':
      return `<svg class="food-svg-icon" viewBox="0 0 48 48" aria-hidden="true"><ellipse cx="24" cy="24" rx="18" ry="13" fill="#B91C1C" stroke="#7F1D1D" stroke-width="2"/><ellipse cx="22" cy="24" rx="10" ry="7" fill="#FCA5A5"/><circle cx="22" cy="24" r="3.5" fill="#FFFBEB"/></svg>`;
    case 'bone':
      return `<svg class="food-svg-icon" viewBox="0 0 48 48" aria-hidden="true"><path d="M12 19a4 4 0 1 1 5-5l14 14a4 4 0 1 1 5 5 4 4 0 1 1-5 5L17 24a4 4 0 1 1-5-5z" fill="#F5EFE6" stroke="#78716C" stroke-width="2"/></svg>`;
    case 'egg':
      return `<svg class="food-svg-icon" viewBox="0 0 48 48" aria-hidden="true"><path d="M10 30c6-7 14-8 22-4l7-4-3 7 4 5-7-1c-7 5-16 4-23-3z" fill="#65A30D" stroke="#365314" stroke-width="2"/><circle cx="31" cy="25" r="1.5" fill="#1C1917"/></svg>`;
    case 'fern':
      return `<svg class="food-svg-icon" viewBox="0 0 48 48" aria-hidden="true"><path d="M12 38C18 24 26 14 38 10" stroke="#15803D" stroke-width="2.5" fill="none"/><path d="M16 32c-4-4-2-9 3-8m1 4c-3-5 1-10 6-8m1 3c-2-5 2-9 7-6m-10 11c5 1 9-3 6-7m-10 11c5 1 8-3 5-7" stroke="#166534" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;
    case 'pinecone':
      return `<svg class="food-svg-icon" viewBox="0 0 48 48" aria-hidden="true"><ellipse cx="24" cy="26" rx="10" ry="14" fill="#92400E" stroke="#451A03" stroke-width="2"/><path d="M16 20h16M15 26h18M17 32h14" stroke="#FDE68A" stroke-width="1.5" opacity="0.7"/><path d="M24 12c-4-4-8-2-9 2M24 12c4-4 8-2 9 2" stroke="#15803D" stroke-width="2.5" fill="none"/></svg>`;
    case 'blossom':
      return `<svg class="food-svg-icon" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="14" r="6" fill="#F59E0B"/><circle cx="34" cy="22" r="6" fill="#F59E0B"/><circle cx="30" cy="33" r="6" fill="#F59E0B"/><circle cx="18" cy="33" r="6" fill="#F59E0B"/><circle cx="14" cy="22" r="6" fill="#F59E0B"/><circle cx="24" cy="24" r="5" fill="#78350F"/></svg>`;
    case 'fish':
      return `<svg class="food-svg-icon" viewBox="0 0 48 48" aria-hidden="true"><path d="M8 24c7-9 18-10 26-3l7-6v18l-7-6c-8 7-19 6-26-3z" fill="#0369A1" stroke="#0C4A6E" stroke-width="2"/><circle cx="15" cy="22" r="2" fill="#FFFFFF"/></svg>`;
    case 'ammonite':
      return `<svg class="food-svg-icon" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="14" fill="#D97706" stroke="#78350F" stroke-width="2"/><path d="M24 24c0-3 4-3 4 0 0 5-7 5-7 0 0-8 10-8 10 0 0 10-13 10-13 0" fill="none" stroke="#FEF3C7" stroke-width="2"/></svg>`;
    case 'squid':
    default:
      return `<svg class="food-svg-icon" viewBox="0 0 48 48" aria-hidden="true"><path d="M24 8c7 5 9 14 5 20H19c-4-6-2-15 5-20z" fill="#BE185D" stroke="#831843" stroke-width="2"/><path d="M19 28c-2 5-1 9-3 12m6-12v12m4-12v12m3-12c2 5 1 9 3 12" stroke="#BE185D" stroke-width="2" stroke-linecap="round"/></svg>`;
  }
}

function renderDinoFaceExpression(mood, energy, eyeX, eyeY, isAquatic) {
  const isHappy = mood === 'eating' || mood === 'petted' || (mood === 'idle' && energy >= 100);
  const isRefusing = mood === 'refusing';
  const isExcited = mood === 'excited';

  if (isRefusing) {
    return `
      <g>
        <path d="M ${eyeX - 8} ${eyeY - 10} L ${eyeX + 8} ${eyeY - 5}" stroke="#1C1917" stroke-width="3" stroke-linecap="round" />
        <path d="M ${eyeX - 6} ${eyeY - 3} L ${eyeX + 5} ${eyeY + 2} L ${eyeX - 6} ${eyeY + 7}" fill="none" stroke="#1C1917" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M ${eyeX - 24} ${eyeY - 12} C ${eyeX - 28} ${eyeY - 3}, ${eyeX - 20} ${eyeY - 3}, ${eyeX - 24} ${eyeY - 12} Z" fill="#38BDF8" stroke="#0284C7" stroke-width="1.5" />
      </g>
    `;
  }

  if (isHappy) {
    return `
      <g>
        <path d="M ${eyeX - 8} ${eyeY + 2} Q ${eyeX} ${eyeY - 9} ${eyeX + 8} ${eyeY + 2}" fill="none" stroke="#1C1917" stroke-width="3.2" stroke-linecap="round" />
        <ellipse cx="${eyeX - 10}" cy="${eyeY + 12}" rx="8" ry="4.5" fill="#FB7185" opacity="0.65" />
      </g>
    `;
  }

  if (isExcited) {
    return `
      <g>
        <circle cx="${eyeX}" cy="${eyeY}" r="9.5" fill="#FFFBEB" stroke="#1C1917" stroke-width="2" />
        <circle cx="${eyeX + 2}" cy="${eyeY}" r="5.5" fill="#1C1917" />
        <circle cx="${eyeX + 4}" cy="${eyeY - 3}" r="2.5" fill="#FFFFFF" />
        <circle cx="${eyeX - 1}" cy="${eyeY + 2}" r="1.4" fill="#FFFFFF" />
      </g>
    `;
  }

  return `
    <g class="dino-eye-idle dino-eye-blink">
      <circle cx="${eyeX}" cy="${eyeY}" r="8" fill="${isAquatic ? '#FEF3C7' : '#FFFBEB'}" stroke="#1C1917" stroke-width="1.8" />
      <circle cx="${eyeX + 1.5}" cy="${eyeY}" r="4.5" fill="#1C1917" />
      <circle cx="${eyeX + 3}" cy="${eyeY - 2}" r="1.8" fill="#FFFFFF" />
    </g>
    <g class="dino-eye-excited">
      <circle cx="${eyeX}" cy="${eyeY}" r="9.5" fill="#FFFBEB" stroke="#1C1917" stroke-width="2" />
      <circle cx="${eyeX + 2}" cy="${eyeY}" r="5.5" fill="#1C1917" />
      <circle cx="${eyeX + 4}" cy="${eyeY - 3}" r="2.5" fill="#FFFFFF" />
      <circle cx="${eyeX - 1}" cy="${eyeY + 2}" r="1.4" fill="#FFFFFF" />
    </g>
  `;
}

function renderAnimatedDinoSvg(dino, mood, energy) {
  const effectiveMood = state.feedHovering && mood === 'idle' ? 'excited' : mood;
  const cat = dino.habitatCategory;

  // Color themes matched cleanly to species category
  const paletteMap = {
    carnivore: { body: '#7C4D33', belly: '#D6B89C', accent: '#9A3412', crest: '#B91C1C' },
    herbivore: { body: '#4D7C52', belly: '#C9DEC0', accent: '#2D5A34', crest: '#D97706' },
    aquatic: { body: '#2B6E84', belly: '#B8DCE6', accent: '#164E63', crest: '#0EA5E9' },
  };
  const pal = paletteMap[cat] || paletteMap.carnivore;

  // Backdrop elements
  const backdrop =
    cat === 'aquatic'
      ? `
        <circle cx="80" cy="70" r="10" fill="#FFFFFF" opacity="0.35" />
        <circle cx="112" cy="48" r="6" fill="#FFFFFF" opacity="0.35" />
        <circle cx="330" cy="65" r="8" fill="#FFFFFF" opacity="0.35" />
        <path d="M 0 250 Q 100 236 200 250 T 400 250 L 400 300 L 0 300 Z" fill="#508B9F" opacity="0.45" />
      `
      : `
        <ellipse cx="200" cy="264" rx="158" ry="18" fill="#1C1917" opacity="0.1" />
        <path d="M 28 260 Q 45 210 62 260 M 44 260 Q 65 220 78 260 M 335 260 Q 350 212 368 260" fill="none" stroke="${cat === 'herbivore' ? '#4D7C52' : '#78716C'}" stroke-width="3" stroke-linecap="round" opacity="0.55" />
      `;

  // Aquatic Marine Reptile / Spinosaurus Rig
  if (cat === 'aquatic') {
    const isLongNeck = dino.id === 'plesiosaurus' || dino.id === 'elasmosaurus';
    const isSpino = dino.id === 'spinosaurus';
    const eyeX = isLongNeck ? 298 : 284;
    const eyeY = isLongNeck ? 100 : 122;

    return `
      <svg class="feeding-character-svg" viewBox="0 0 400 300" aria-hidden="true">
        ${backdrop}
        <g class="dino-body-bob">
          <g class="dino-tail-wag">
            <path d="M 105 162 Q 52 152 24 128 Q 38 164 16 196 Q 55 178 108 178 Z" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" stroke-linejoin="round" />
          </g>
          ${
            isSpino
              ? `<path d="M 110 144 Q 145 64 195 72 Q 230 82 238 144 Z" fill="${pal.crest}" stroke="#1C1917" stroke-width="2.5" />`
              : ''
          }
          <ellipse cx="185" cy="166" rx="88" ry="38" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" />
          <path d="M 116 174 Q 185 198 248 174 Q 210 202 145 196 Z" fill="${pal.belly}" />
          <!-- Flippers -->
          <path d="M 218 182 Q 238 228 206 238 Q 190 216 198 186 Z" fill="${pal.accent}" stroke="#1C1917" stroke-width="2.2" />
          <path d="M 140 182 Q 152 220 124 228 Q 112 208 124 184 Z" fill="${pal.accent}" stroke="#1C1917" stroke-width="2.2" />
          ${
            isLongNeck
              ? `<path d="M 232 156 Q 252 104 276 98 L 284 122 Q 262 128 246 174 Z" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" />`
              : ''
          }
          <!-- Articulated Head & Jaw -->
          <g class="dino-head-group">
            <!-- Lower Jaw -->
            <g class="dino-jaw-group">
              <path d="M ${eyeX - 24} ${eyeY + 14} L ${eyeX + 56} ${eyeY + 14} Q ${eyeX + 46} ${eyeY + 28} ${eyeX - 18} ${eyeY + 27} Z" fill="${pal.belly}" stroke="#1C1917" stroke-width="2.4" stroke-linejoin="round" />
              <path d="M ${eyeX + 4} ${eyeY + 14} l 5 -6 l 5 6 l 5 -6 l 5 6 l 5 -6 l 5 6" fill="#FFFFFF" stroke="#1C1917" stroke-width="1.2" />
            </g>
            <!-- Upper Head -->
            <path d="M ${eyeX - 32} ${eyeY + 14} Q ${eyeX - 26} ${eyeY - 22} ${eyeX + 10} ${eyeY - 18} Q ${eyeX + 48} ${eyeY - 12} ${eyeX + 60} ${eyeY + 12} L ${eyeX - 24} ${eyeY + 14} Z" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" stroke-linejoin="round" />
            <path d="M ${eyeX + 6} ${eyeY + 13} l 5 7 l 5 -7 l 5 7 l 5 -7 l 5 7 l 5 -7" fill="#FFFFFF" stroke="#1C1917" stroke-width="1.2" />
            ${renderDinoFaceExpression(effectiveMood, energy, eyeX, eyeY, true)}
          </g>
        </g>
      </svg>
    `;
  }

  // Herbivore Rig (Long-neck Sauropods vs. Ceratopsian / Stegosaur / Ornithopod)
  if (cat === 'herbivore') {
    const isSauropod = dino.clade === 'sauropods';
    const isCeratopsian = dino.clade === 'ceratopsians';
    const isStego = dino.id === 'stegosaurus';
    const isAnkylo = dino.id === 'ankylosaurus';
    const isPara = dino.id === 'parasaurolophus';

    if (isSauropod) {
      return `
        <svg class="feeding-character-svg" viewBox="0 0 400 300" aria-hidden="true">
          ${backdrop}
          <g class="dino-body-bob">
            <g class="dino-tail-wag">
              <path d="M 118 184 Q 58 176 22 152 Q 52 198 118 206 Z" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" stroke-linejoin="round" />
            </g>
            <!-- Legs -->
            <rect x="130" y="198" width="24" height="58" rx="8" fill="${pal.accent}" stroke="#1C1917" stroke-width="2.4" />
            <rect x="196" y="198" width="24" height="58" rx="8" fill="${pal.body}" stroke="#1C1917" stroke-width="2.4" />
            <!-- Body -->
            <ellipse cx="174" cy="184" rx="64" ry="40" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" />
            <path d="M 126 196 Q 174 222 222 196 Q 194 226 150 222 Z" fill="${pal.belly}" />
            <!-- Long Neck -->
            <path d="M 212 170 Q 238 96 266 72 L 288 86 Q 260 124 234 190 Z" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" />
            <!-- Head & Jaw -->
            <g class="dino-head-group">
              <g class="dino-jaw-group">
                <path d="M 272 86 L 328 86 Q 320 98 272 97 Z" fill="${pal.belly}" stroke="#1C1917" stroke-width="2.2" />
              </g>
              <path d="M 260 86 Q 266 54 294 56 Q 322 60 332 84 L 272 86 Z" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" stroke-linejoin="round" />
              ${renderDinoFaceExpression(effectiveMood, energy, 286, 72, false)}
            </g>
          </g>
        </svg>
      `;
    }

    return `
      <svg class="feeding-character-svg" viewBox="0 0 400 300" aria-hidden="true">
        ${backdrop}
        <g class="dino-body-bob">
          <g class="dino-tail-wag">
            <path d="M 118 184 Q 62 184 26 164 Q 56 204 120 206 Z" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" stroke-linejoin="round" />
            ${
              isStego
                ? `<path d="M 46 172 L 32 148 M 62 176 L 54 150" stroke="#FFFBEB" stroke-width="4" stroke-linecap="round" />`
                : isAnkylo
                ? `<circle cx="32" cy="174" r="14" fill="${pal.crest}" stroke="#1C1917" stroke-width="2.4" />`
                : ''
            }
          </g>
          ${
            isStego
              ? `
                <polygon points="130,148 144,110 160,148" fill="${pal.crest}" stroke="#1C1917" stroke-width="2" />
                <polygon points="158,144 176,100 194,144" fill="${pal.crest}" stroke="#1C1917" stroke-width="2" />
                <polygon points="190,148 206,112 220,148" fill="${pal.crest}" stroke="#1C1917" stroke-width="2" />
              `
              : ''
          }
          <rect x="128" y="198" width="22" height="58" rx="8" fill="${pal.accent}" stroke="#1C1917" stroke-width="2.4" />
          <rect x="200" y="198" width="22" height="58" rx="8" fill="${pal.body}" stroke="#1C1917" stroke-width="2.4" />
          <ellipse cx="174" cy="180" rx="64" ry="42" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" />
          <path d="M 124 196 Q 174 220 224 196 Q 194 224 148 220 Z" fill="${pal.belly}" />

          <!-- Articulated Head & Jaw -->
          <g class="dino-head-group">
            ${
              isCeratopsian
                ? `<path d="M 224 152 Q 204 102 246 98 Q 262 124 252 156 Z" fill="${pal.accent}" stroke="#1C1917" stroke-width="2.5" />`
                : isPara
                ? `<path d="M 250 124 Q 202 88 192 98 Q 206 122 248 142 Z" fill="${pal.crest}" stroke="#1C1917" stroke-width="2.4" />`
                : ''
            }
            <g class="dino-jaw-group">
              <path d="M 258 158 L 316 158 Q 308 172 256 170 Z" fill="${pal.belly}" stroke="#1C1917" stroke-width="2.4" />
            </g>
            <path d="M 232 158 Q 238 118 276 120 Q 314 124 324 156 L 256 158 Z" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" stroke-linejoin="round" />
            ${
              isCeratopsian
                ? `
                  <path d="M 274 124 L 314 96 L 288 128 Z" fill="#FFFBEB" stroke="#1C1917" stroke-width="2" />
                  <path d="M 312 138 L 330 122 L 320 144 Z" fill="#FFFBEB" stroke="#1C1917" stroke-width="2" />
                `
                : ''
            }
            ${renderDinoFaceExpression(effectiveMood, energy, 276, 138, false)}
          </g>
        </g>
      </svg>
    `;
  }

  // Carnivore Theropod Rig
  const hasDoubleCrest = dino.id === 'dilophosaurus' || dino.id === 'cryolophosaurus';
  const hasHorns = dino.id === 'carnotaurus';
  const hasFeathers = dino.id === 'velociraptor' || dino.id === 'yutyrannus' || dino.id === 'deinonychus';

  return `
    <svg class="feeding-character-svg" viewBox="0 0 400 300" aria-hidden="true">
      ${backdrop}
      <g class="dino-body-bob">
        <g class="dino-tail-wag">
          <path d="M 134 176 Q 68 164 26 130 Q 60 190 138 202 Z" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" stroke-linejoin="round" />
          ${
            hasFeathers
              ? `<path d="M 26 130 Q 14 118 28 144 Q 18 156 42 162 Z" fill="${pal.crest}" stroke="#1C1917" stroke-width="2" />`
              : ''
          }
        </g>
        <!-- Strong Hind Legs -->
        <path d="M 150 198 L 140 256 L 166 256 L 172 198 Z" fill="${pal.accent}" stroke="#1C1917" stroke-width="2.4" stroke-linejoin="round" />
        <path d="M 186 198 L 182 256 L 208 256 L 210 198 Z" fill="${pal.body}" stroke="#1C1917" stroke-width="2.4" stroke-linejoin="round" />
        <!-- Torso -->
        <ellipse cx="176" cy="176" rx="52" ry="38" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" />
        <path d="M 140 192 Q 182 212 216 190 Q 192 214 156 208 Z" fill="${pal.belly}" />
        <!-- Arms -->
        <path d="M 216 172 L 240 186 L 234 194 L 212 182 Z" fill="${pal.accent}" stroke="#1C1917" stroke-width="2" stroke-linejoin="round" />
        <!-- Neck -->
        <path d="M 196 154 Q 214 114 230 104 L 252 118 Q 238 142 222 172 Z" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" />

        <!-- Articulated Head & Jaw -->
        <g class="dino-head-group">
          <!-- Lower Jaw -->
          <g class="dino-jaw-group">
            <path d="M 244 128 L 324 128 Q 314 146 244 144 Z" fill="${pal.belly}" stroke="#1C1917" stroke-width="2.5" stroke-linejoin="round" />
            <path d="M 268 128 l 6 -8 l 6 8 l 6 -8 l 6 8 l 6 -8 l 6 8" fill="#FFFFFF" stroke="#1C1917" stroke-width="1.3" />
          </g>
          <!-- Upper Skull -->
          <path d="M 226 128 Q 232 74 274 78 Q 320 82 332 124 L 244 128 Z" fill="${pal.body}" stroke="#1C1917" stroke-width="2.5" stroke-linejoin="round" />
          <!-- Upper Teeth -->
          <path d="M 264 126 l 6 9 l 6 -9 l 6 9 l 6 -9 l 6 9 l 6 -9" fill="#FFFFFF" stroke="#1C1917" stroke-width="1.3" />
          ${
            hasDoubleCrest
              ? `<path d="M 252 80 Q 272 48 298 78 Z" fill="${pal.crest}" stroke="#1C1917" stroke-width="2" />`
              : hasHorns
              ? `<path d="M 258 84 L 248 60 L 270 80 Z" fill="#FFFBEB" stroke="#1C1917" stroke-width="2" />`
              : hasFeathers
              ? `<path d="M 232 94 L 214 78 M 236 86 L 222 68" stroke="${pal.crest}" stroke-width="3.5" stroke-linecap="round" />`
              : ''
          }
          ${renderDinoFaceExpression(effectiveMood, energy, 268, 102, false)}
        </g>
      </g>
    </svg>
  `;
}

function handleFeedAttempt(foodId) {
  const dino = DINOSAURS.find((d) => d.id === state.feedSpeciesId);
  const food = FOOD_ITEMS.find((f) => f.id === foodId);
  if (!dino || !food) return;

  const isMatch = dino.habitatCategory === food.dietGroup;
  state.lastFedFoodIcon = food.icon;
  state.feedHovering = false;

  if (isMatch) {
    state.feedEnergy = Math.min(100, state.feedEnergy + 25);
    state.feedMood = 'eating';
    state.feedMessageKey = '';
    state.feedCustomMessage = pick(dino.feedingFacts);
    state.feedStats.streak += 1;
    state.feedStats.totalFed += 1;
    saveFeedStats();
    playSound('eat');
  } else {
    state.feedMood = 'refusing';
    state.feedStats.streak = 0;
    saveFeedStats();
    state.feedMessageKey = '';
    if (dino.habitatCategory === 'carnivore') {
      state.feedCustomMessage = t(state.lang, 'feedingWrongCarnivore');
    } else if (dino.habitatCategory === 'herbivore') {
      state.feedCustomMessage = t(state.lang, 'feedingWrongHerbivore');
    } else {
      state.feedCustomMessage = t(state.lang, 'feedingWrongAquatic');
    }
    playSound('wrong');
  }

  renderFeedingView();
  if (feedResetTimer) clearTimeout(feedResetTimer);
  feedResetTimer = setTimeout(() => {
    state.lastFedFoodIcon = '';
    if (state.feedMood === 'eating' || state.feedMood === 'refusing' || state.feedMood === 'petted') {
      state.feedMood = 'idle';
      const vp = document.getElementById('feeding-habitat-viewport');
      vp?.classList.remove('is-eating', 'is-refusing', 'is-petted');
      renderFeedingView();
    }
  }, 950);
}

function renderFeedingView() {
  const selectEl = document.getElementById('feeding-species-select');
  const stageEl = document.getElementById('feeding-stage-card');
  const trayEl = document.getElementById('feeding-food-tray');
  const soundBtn = document.getElementById('btn-feeding-sound');

  if (!selectEl || !stageEl || !trayEl) return;

  const list =
    state.feedCategory === 'all'
      ? DINOSAURS
      : DINOSAURS.filter((d) => d.habitatCategory === state.feedCategory);

  if (!list.some((d) => d.id === state.feedSpeciesId) && list.length > 0) {
    state.feedSpeciesId = list[0].id;
    state.feedEnergy = 35;
    state.feedMood = 'idle';
    state.feedMessageKey = 'feedingStatusIdle';
    state.feedCustomMessage = '';
  }

  selectEl.innerHTML = list
    .map((d) => {
      return `<option value="${escapeHtml(d.id)}" ${d.id === state.feedSpeciesId ? 'selected' : ''}>${escapeHtml(pick(d.names))} · ${escapeHtml(getCategoryLabel(d.habitatCategory))}</option>`;
    })
    .join('');

  if (soundBtn) {
    soundBtn.textContent = state.feedSoundEnabled
      ? t(state.lang, 'feedingSoundOn')
      : t(state.lang, 'feedingSoundOff');
    soundBtn.setAttribute('aria-pressed', String(state.feedSoundEnabled));
  }

  const dino = DINOSAURS.find((d) => d.id === state.feedSpeciesId) || DINOSAURS[0];
  const displayName = pick(dino.names);
  const habitatClass =
    dino.habitatCategory === 'aquatic'
      ? 'is-aquatic'
      : dino.habitatCategory === 'herbivore'
      ? 'is-herbivore'
      : '';
  const moodAnimClass =
    state.feedMood === 'eating'
      ? 'is-eating'
      : state.feedMood === 'refusing'
      ? 'is-refusing'
      : state.feedMood === 'petted'
      ? 'is-petted'
      : '';
  const mouthOpenClass = state.feedHovering ? 'is-mouth-open' : '';

  let messageText = state.feedCustomMessage;
  if (!messageText) {
    messageText =
      state.feedEnergy >= 100
        ? t(state.lang, 'feedingStatusFull')
        : t(state.lang, state.feedMessageKey || 'feedingStatusIdle');
  }

  let reactionBadge = '';
  if (state.feedMood === 'eating') {
    reactionBadge = `<span class="feeding-reaction-chip">+25% ♥</span>`;
  } else if (state.feedMood === 'refusing') {
    reactionBadge = `<span class="feeding-reaction-chip">✕</span>`;
  } else if (state.feedMood === 'petted') {
    reactionBadge = `<span class="feeding-reaction-chip">♥ +10%</span>`;
  } else if (state.feedHovering) {
    reactionBadge = `<span class="feeding-reaction-chip">!</span>`;
  }

  const flyingFoodHtml =
    state.lastFedFoodIcon && state.feedMood === 'eating'
      ? `<div class="flying-food-burst">${renderFoodSvg(state.lastFedFoodIcon)}</div>`
      : '';

  stageEl.innerHTML = `
    <div
      id="feeding-habitat-viewport"
      class="feeding-habitat-viewport ${habitatClass} ${moodAnimClass} ${mouthOpenClass}"
    >
      ${renderAnimatedDinoSvg(dino, state.feedMood, state.feedEnergy)}
      ${flyingFoodHtml}
      ${reactionBadge}
      <span class="feeding-float-badge tabular-nums">${escapeHtml(getCategoryLabel(dino.habitatCategory))}</span>
      <img
        class="feeding-ref-photo"
        src="${escapeHtml(dino.livingImage)}"
        alt="${escapeHtml(displayName)}"
        referrerpolicy="no-referrer"
      />
      <div class="feeding-drop-overlay">
        ${escapeHtml(t(state.lang, 'feedingDropHint'))}
      </div>
    </div>

    <div class="feeding-status-panel">
      <div>
        <h2 class="feeding-dino-heading">${escapeHtml(displayName)}</h2>
        <p class="feeding-dino-meta">${escapeHtml(dino.nameEn)} · ${escapeHtml(pick(dino.eraLabels))} · ${escapeHtml(pick(dino.continentLabels))}</p>

        <div class="meter-block">
          <div class="meter-header">
            <span>${escapeHtml(t(state.lang, 'feedingHunger'))}</span>
            <span class="tabular-nums">${state.feedEnergy}%</span>
          </div>
          <div class="meter-track">
            <div class="meter-fill" style="width: ${state.feedEnergy}%;"></div>
          </div>
        </div>
      </div>

      <div class="feeding-stats-row">
        <div class="feeding-stat-box">
          <div class="feeding-stat-label">${escapeHtml(t(state.lang, 'feedingStreak'))}</div>
          <div class="feeding-stat-val tabular-nums">${state.feedStats.streak}</div>
        </div>
        <div class="feeding-stat-box">
          <div class="feeding-stat-label">${escapeHtml(t(state.lang, 'feedingTotalFed'))}</div>
          <div class="feeding-stat-val tabular-nums">${state.feedStats.totalFed}</div>
        </div>
      </div>

      <div class="feeding-speech-box" aria-live="polite">
        ${escapeHtml(messageText)}
      </div>

      <div class="feeding-action-buttons">
        <button type="button" id="btn-pet-dino" class="btn-primary">
          ${escapeHtml(t(state.lang, 'feedingPetBtn'))}
        </button>
        <button type="button" id="btn-reset-appetite" class="btn-secondary">
          ${escapeHtml(t(state.lang, 'feedingResetBtn'))}
        </button>
        <button type="button" class="btn-secondary" data-open-specimen="${escapeHtml(dino.id)}">
          ${escapeHtml(t(state.lang, 'btnViewDetail'))}
        </button>
      </div>
    </div>
  `;

  // Setup Drag & Drop events on the newly rendered drop zone
  const viewport = document.getElementById('feeding-habitat-viewport');
  if (viewport) {
    viewport.addEventListener('dragover', (e) => {
      e.preventDefault();
      viewport.classList.add('is-dragover', 'is-mouth-open');
    });
    viewport.addEventListener('dragleave', () => {
      viewport.classList.remove('is-dragover', 'is-mouth-open');
    });
    viewport.addEventListener('drop', (e) => {
      e.preventDefault();
      viewport.classList.remove('is-dragover', 'is-mouth-open');
      const foodId = e.dataTransfer?.getData('text/plain');
      if (foodId) handleFeedAttempt(foodId);
    });
  }

  trayEl.innerHTML = FOOD_ITEMS.map((food) => {
    return `
      <button
        type="button"
        class="food-item-btn"
        draggable="true"
        data-food-id="${escapeHtml(food.id)}"
      >
        ${renderFoodSvg(food.icon)}
        <div>
          <div class="food-item-name">${escapeHtml(pick(food.name))}</div>
          <div class="food-item-desc">${escapeHtml(getCategoryLabel(food.dietGroup))} · ${escapeHtml(pick(food.desc))}</div>
        </div>
      </button>
    `;
  }).join('');

  trayEl.querySelectorAll('.food-item-btn').forEach((btn) => {
    btn.addEventListener('dragstart', (e) => {
      const fid = btn.getAttribute('data-food-id') || '';
      e.dataTransfer?.setData('text/plain', fid);
    });
    btn.addEventListener('mouseenter', () => {
      state.feedHovering = true;
      const vp = document.getElementById('feeding-habitat-viewport');
      vp?.classList.add('is-mouth-open');
    });
    btn.addEventListener('mouseleave', () => {
      state.feedHovering = false;
      const vp = document.getElementById('feeding-habitat-viewport');
      vp?.classList.remove('is-mouth-open');
    });
  });
}

/* ============================================================================
   View 3: Stratigraphic Timeline Rendering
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
            <h2 class="era-stratum-title">${escapeHtml(pick(era.name))} (${speciesInEra.length})</h2>
            <span class="era-stratum-span tabular-nums">${escapeHtml(pick(era.span))}</span>
          </header>
          <p class="era-stratum-summary">${escapeHtml(pick(era.summary))}</p>

          <div class="timeline-entries-grid">
            ${speciesInEra
              .map((dino) => {
                const spanText =
                  dino.myaStart === dino.myaEnd
                    ? t(state.lang, 'myaSingle', { a: dino.myaStart })
                    : t(state.lang, 'myaRange', { a: dino.myaStart, b: dino.myaEnd });
                const displayName = pick(dino.names);
                return `
                  <button
                    type="button"
                    class="timeline-entry-card"
                    data-open-specimen="${escapeHtml(dino.id)}"
                  >
                    <img
                      class="timeline-entry-thumb"
                      src="${escapeHtml(dino.livingImage)}"
                      alt="${escapeHtml(displayName)}"
                      loading="lazy"
                      referrerpolicy="no-referrer"
                      onload="fitThumbImage(this, false)"
                    />
                    <div>
                      <div class="timeline-entry-meta tabular-nums">${escapeHtml(spanText)}</div>
                      <h3 class="timeline-entry-name">${escapeHtml(displayName)}</h3>
                      <div class="timeline-entry-sub">
                        ${escapeHtml(getCategoryLabel(dino.habitatCategory))} · ${escapeHtml(pick(dino.continentLabels))}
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
   View 4: World Fossil Atlas Rendering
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

  activeLabelEl.textContent = `${pick(activeRegion.name)} (${speciesList.length} ${t(state.lang, 'atlasCountUnit')})`;

  const continentShapes = [
    {
      id: 'north-america',
      path: 'M 75 55 L 250 42 L 295 82 L 265 148 L 220 198 L 178 212 L 152 175 L 112 152 L 62 108 Z',
      cx: 175,
      cy: 120,
    },
    {
      id: 'south-america',
      path: 'M 218 228 L 288 238 L 325 292 L 295 362 L 256 418 L 236 412 L 228 334 L 204 274 Z',
      cx: 264,
      cy: 312,
    },
    {
      id: 'europe',
      path: 'M 435 58 L 548 52 L 564 115 L 520 144 L 448 142 L 424 106 Z',
      cx: 492,
      cy: 98,
    },
    {
      id: 'africa',
      path: 'M 436 164 L 548 162 L 588 222 L 566 322 L 516 376 L 478 332 L 468 258 L 422 224 Z',
      cx: 508,
      cy: 256,
    },
    {
      id: 'asia',
      path: 'M 568 48 L 828 52 L 882 118 L 832 198 L 762 232 L 696 218 L 622 204 L 572 152 Z',
      cx: 718,
      cy: 136,
    },
    {
      id: 'oceania',
      path: 'M 744 278 L 856 274 L 876 346 L 818 378 L 748 352 Z',
      cx: 810,
      cy: 326,
    },
    {
      id: 'antarctica',
      path: 'M 248 446 L 740 446 L 768 474 L 222 474 Z',
      cx: 494,
      cy: 462,
    },
  ];

  svgWrap.innerHTML = `
    <svg class="world-atlas-svg" viewBox="0 0 960 490" role="img" aria-label="World Fossil Atlas">
      <g opacity="0.35" stroke="#b5aa98" stroke-width="0.6" stroke-dasharray="4 4">
        <line x1="0" y1="230" x2="960" y2="230" />
        <line x1="410" y1="0" x2="410" y2="490" />
      </g>
      ${continentShapes
        .map((c) => {
          const regionObj = CONTINENTS.find((r) => r.id === c.id);
          const name = regionObj ? pick(regionObj.name) : c.id;
          const activeClass = state.atlasContinent === c.id ? 'is-active' : '';
          const count = getContinentCount(c.id);
          return `
            <g data-atlas-continent="${c.id}" tabindex="0" role="button" aria-label="${escapeHtml(name)} (${count})">
              <path class="continent-shape ${activeClass}" d="${c.path}" />
              <g class="continent-marker-group">
                <text class="continent-marker-text" x="${c.cx}" y="${c.cy - 4}" text-anchor="middle">${escapeHtml(name)}</text>
                <text class="continent-marker-count" x="${c.cx}" y="${c.cy + 14}" text-anchor="middle">${count} ${escapeHtml(t(state.lang, 'atlasCountUnit'))}</text>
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
        ${escapeHtml(pick(c.name))} (${getContinentCount(c.id)})
      </button>
    `;
  }).join('');

  detailEl.innerHTML = `
    <div class="atlas-region-head">
      <h2>${escapeHtml(pick(activeRegion.name))} (${speciesList.length} ${escapeHtml(t(state.lang, 'atlasCountUnit'))})</h2>
      <p style="margin-bottom: 6px; font-weight: 500; color: var(--accent-bronze);">
        ${escapeHtml(t(state.lang, 'atlasFormations'))}${escapeHtml(pick(activeRegion.formations))}
      </p>
      <p>${escapeHtml(pick(activeRegion.summary))}</p>
    </div>

    <div class="timeline-entries-grid">
      ${speciesList
        .map((dino) => {
          const displayName = pick(dino.names);
          return `
            <button
              type="button"
              class="timeline-entry-card"
              data-open-specimen="${escapeHtml(dino.id)}"
            >
              <img
                class="timeline-entry-thumb"
                src="${escapeHtml(dino.livingImage)}"
                alt="${escapeHtml(displayName)}"
                loading="lazy"
                referrerpolicy="no-referrer"
                onload="fitThumbImage(this, false)"
              />
              <div>
                <div class="timeline-entry-meta">${escapeHtml(pick(dino.eraLabels))} · ${escapeHtml(getCategoryLabel(dino.habitatCategory))}</div>
                <h3 class="timeline-entry-name">${escapeHtml(displayName)}</h3>
                <div class="timeline-entry-sub">${escapeHtml(pick(dino.discoverySites))}</div>
              </div>
            </button>
          `;
        })
        .join('')}
    </div>
  `;
}

/* ============================================================================
   View 5: Morphometric Comparison Studio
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
          <label class="control-label" for="compare-slot-${slotIndex}">${escapeHtml(t(state.lang, 'compareSlot', { n: slotIndex + 1 }))}</label>
          <select id="compare-slot-${slotIndex}" class="select-control" data-compare-slot="${slotIndex}">
            <option value="">${escapeHtml(t(state.lang, 'compareNone'))}</option>
            ${DINOSAURS.map(
              (dino) => `
                <option value="${escapeHtml(dino.id)}" ${dino.id === currentId ? 'selected' : ''}>
                  ${escapeHtml(pick(dino.names))} (${dino.lengthM}m · ${escapeHtml(getCategoryLabel(dino.habitatCategory))})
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
    stageEl.innerHTML = `<p style="margin: 0; color: var(--ink-secondary);">${escapeHtml(t(state.lang, 'compareLead'))}</p>`;
    tableEl.innerHTML = '';
    return;
  }

  const maxLength = Math.max(10, ...selectedDinos.map((d) => d.lengthM));

  stageEl.innerHTML = `
    <h2 style="margin: 0 0 18px; font-family: var(--font-serif); font-size: 1.375rem;">
      ${escapeHtml(t(state.lang, 'compareScaleTitle'))}
    </h2>
    <div class="scale-bars-list">
      <div class="scale-row">
        <div>
          <div class="scale-label-name">${escapeHtml(t(state.lang, 'compareHumanName'))}</div>
          <div class="scale-label-sub">${escapeHtml(t(state.lang, 'compareHumanSub'))}</div>
        </div>
        <div class="scale-track">
          <div class="scale-bar-fill is-human" style="width: ${Math.max(3, (1.75 / maxLength) * 100).toFixed(2)}%;"></div>
        </div>
        <div class="scale-value tabular-nums">1.75 ${escapeHtml(t(state.lang, 'meterUnit'))} · 70 ${escapeHtml(t(state.lang, 'kgUnit'))}</div>
      </div>

      ${selectedDinos
        .map((dino) => {
          const widthPct = Math.max(4, (dino.lengthM / maxLength) * 100);
          return `
            <div class="scale-row">
              <div>
                <div class="scale-label-name">${escapeHtml(pick(dino.names))}</div>
                <div class="scale-label-sub">${escapeHtml(getCategoryLabel(dino.habitatCategory))} · ${escapeHtml(pick(dino.eraLabels))}</div>
              </div>
              <div class="scale-track">
                <div class="scale-bar-fill" style="width: ${widthPct.toFixed(2)}%;"></div>
              </div>
              <div class="scale-value tabular-nums">
                ${dino.lengthM.toFixed(1)} ${escapeHtml(t(state.lang, 'meterUnit'))} · ${escapeHtml(formatWeight(dino.weightKg))}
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
          <th>${escapeHtml(t(state.lang, 'compareMetric'))}</th>
          ${selectedDinos
            .map(
              (dino) => `
              <th>
                <button type="button" class="table-species-link" data-open-specimen="${escapeHtml(dino.id)}">
                  ${escapeHtml(pick(dino.names))}
                </button>
              </th>
            `
            )
            .join('')}
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>${escapeHtml(t(state.lang, 'compareRowImg'))}</td>
          ${selectedDinos
            .map(
              (dino) => `
              <td>
                <img class="table-thumb" style="width: 120px; height: 84px;" src="${escapeHtml(dino.livingImage)}" alt="${escapeHtml(pick(dino.names))}" referrerpolicy="no-referrer" onload="fitThumbImage(this, false)" />
              </td>
            `
            )
            .join('')}
        </tr>
        <tr>
          <td>${escapeHtml(t(state.lang, 'compareRowLatin'))}</td>
          ${selectedDinos.map((d) => `<td style="font-style: italic;">${escapeHtml(d.nameEn)}</td>`).join('')}
        </tr>
        <tr>
          <td>${escapeHtml(t(state.lang, 'compareRowCat'))}</td>
          ${selectedDinos.map((d) => `<td>${escapeHtml(getCategoryLabel(d.habitatCategory))}</td>`).join('')}
        </tr>
        <tr>
          <td>${escapeHtml(t(state.lang, 'compareRowClade'))}</td>
          ${selectedDinos.map((d) => `<td>${escapeHtml(pick(d.cladeLabels))}</td>`).join('')}
        </tr>
        <tr>
          <td>${escapeHtml(t(state.lang, 'compareRowEra'))}</td>
          ${selectedDinos.map((d) => `<td>${escapeHtml(pick(d.periodDetails))}</td>`).join('')}
        </tr>
        <tr>
          <td>${escapeHtml(t(state.lang, 'compareRowLen'))}</td>
          ${selectedDinos.map((d) => `<td class="tabular-nums">${d.lengthM.toFixed(1)} ${escapeHtml(t(state.lang, 'meterUnit'))}</td>`).join('')}
        </tr>
        <tr>
          <td>${escapeHtml(t(state.lang, 'compareRowHgt'))}</td>
          ${selectedDinos.map((d) => `<td class="tabular-nums">${d.heightM.toFixed(1)} ${escapeHtml(t(state.lang, 'meterUnit'))}</td>`).join('')}
        </tr>
        <tr>
          <td>${escapeHtml(t(state.lang, 'compareRowWgt'))}</td>
          ${selectedDinos.map((d) => `<td class="tabular-nums">${escapeHtml(formatWeight(d.weightKg))}</td>`).join('')}
        </tr>
        <tr>
          <td>${escapeHtml(t(state.lang, 'compareRowSite'))}</td>
          ${selectedDinos.map((d) => `<td>${escapeHtml(pick(d.discoverySites))}</td>`).join('')}
        </tr>
        <tr>
          <td>${escapeHtml(t(state.lang, 'compareRowAnatomy'))}</td>
          ${selectedDinos.map((d) => `<td>${escapeHtml(pick(d.anatomies))}</td>`).join('')}
        </tr>
      </tbody>
    </table>
  `;
}

/* ============================================================================
   Specimen Detail Modal (Living + Fossil Toggle)
   ============================================================================ */
function updateModalCompareButton() {
  const btn = document.getElementById('modal-compare-btn');
  if (!btn || !state.activeSpecimenId) return;
  const isSelected = state.compareIds.includes(state.activeSpecimenId);
  btn.textContent = isSelected
    ? t(state.lang, 'modalRemoveCompare')
    : t(state.lang, 'modalAddCompare');
}

function openSpecimenModal(id, pushHash = true) {
  const dino = DINOSAURS.find((d) => d.id === id);
  if (!dino) return;

  if (state.activeSpecimenId !== id) {
    state.modalImageMode = state.imageMode;
  }
  state.activeSpecimenId = id;
  if (pushHash) {
    history.replaceState(null, '', `#specimen/${id}`);
  }

  const modal = document.getElementById('specimen-modal');
  const accessionEl = document.getElementById('modal-accession-no');
  const bodyEl = document.getElementById('modal-body');

  if (!modal || !accessionEl || !bodyEl) return;

  const displayName = pick(dino.names);
  accessionEl.textContent = `ACCESSION NO. ${dino.accessionNo} · ${getCategoryLabel(dino.habitatCategory)}`;
  updateModalCompareButton();

  const relatedSpecies = DINOSAURS.filter(
    (other) =>
      other.id !== dino.id &&
      (other.habitatCategory === dino.habitatCategory || other.continent === dino.continent)
  ).slice(0, 3);

  const imgSrc = getSpecimenImage(dino, state.modalImageMode);

  bodyEl.innerHTML = `
    <div class="modal-hero-grid">
      <figure style="margin: 0;">
        <div class="modal-plate-frame ${state.modalImageMode === 'fossil' ? 'is-framed-contain' : ''}">
          <img
            id="modal-plate-img"
            src="${escapeHtml(imgSrc)}"
            alt="${escapeHtml(displayName)}"
            referrerpolicy="no-referrer"
            onload="fitPlateImage(this, ${state.modalImageMode === 'fossil'})"
            onerror="this.parentElement.classList.add('is-fallback')"
          />
          <div class="image-fallback-plate" aria-hidden="true">
            <span class="fallback-code">${escapeHtml(dino.accessionNo)}</span>
            <span class="fallback-title">${escapeHtml(displayName)}</span>
          </div>
        </div>
        <div class="modal-plate-toggle-row">
          <div class="segmented-bar" role="group" aria-label="Plate Mode">
            <button
              type="button"
              class="segmented-btn ${state.modalImageMode === 'living' ? 'is-active' : ''}"
              data-modal-plate="living"
            >
              ${escapeHtml(t(state.lang, 'imgModeLiving'))}
            </button>
            <button
              type="button"
              class="segmented-btn ${state.modalImageMode === 'fossil' ? 'is-active' : ''}"
              data-modal-plate="fossil"
            >
              ${escapeHtml(t(state.lang, 'imgModeFossil'))}
            </button>
          </div>
          <span class="figure-caption" style="margin: 0;">${escapeHtml(dino.imageSource)}</span>
        </div>
      </figure>

      <div>
        <h2 id="modal-species-title" class="modal-species-title">${escapeHtml(displayName)}</h2>
        <p class="modal-species-latin">${escapeHtml(dino.nameEn)}</p>
        <p class="modal-meaning">${escapeHtml(t(state.lang, 'modalEtymology'))}「${escapeHtml(pick(dino.meanings))}」</p>

        <dl class="accession-dl">
          <div class="accession-dl-row">
            <dt>${escapeHtml(t(state.lang, 'modalMetaCategory'))}</dt>
            <dd>${escapeHtml(getCategoryLabel(dino.habitatCategory))}</dd>
          </div>
          <div class="accession-dl-row">
            <dt>${escapeHtml(t(state.lang, 'modalMetaClade'))}</dt>
            <dd>${escapeHtml(pick(dino.cladeLabels))}</dd>
          </div>
          <div class="accession-dl-row">
            <dt>${escapeHtml(t(state.lang, 'modalMetaEra'))}</dt>
            <dd class="tabular-nums">${escapeHtml(pick(dino.periodDetails))}</dd>
          </div>
          <div class="accession-dl-row">
            <dt>${escapeHtml(t(state.lang, 'modalMetaSize'))}</dt>
            <dd class="tabular-nums">
              ${escapeHtml(t(state.lang, 'lengthLabel'))} ${dino.lengthM.toFixed(1)} ${escapeHtml(t(state.lang, 'meterUnit'))} ·
              ${escapeHtml(t(state.lang, 'heightLabel'))} ${dino.heightM.toFixed(1)} ${escapeHtml(t(state.lang, 'meterUnit'))} ·
              ${escapeHtml(formatWeight(dino.weightKg))}
            </dd>
          </div>
          <div class="accession-dl-row">
            <dt>${escapeHtml(t(state.lang, 'modalMetaSite'))}</dt>
            <dd>${escapeHtml(pick(dino.continentLabels))} — ${escapeHtml(pick(dino.discoverySites))}</dd>
          </div>
          <div class="accession-dl-row">
            <dt>${escapeHtml(t(state.lang, 'modalMetaNamed'))}</dt>
            <dd class="tabular-nums">${escapeHtml(dino.namer)} (${dino.yearNamed})</dd>
          </div>
        </dl>
      </div>
    </div>

    <div class="modal-essay-grid">
      <section class="essay-block">
        <h3>${escapeHtml(t(state.lang, 'modalEssaySummary'))}</h3>
        <p>${escapeHtml(pick(dino.summaries))}</p>
      </section>
      <section class="essay-block">
        <h3>${escapeHtml(t(state.lang, 'modalEssayAnatomy'))}</h3>
        <p>${escapeHtml(pick(dino.anatomies))}</p>
      </section>
    </div>

    <section class="essay-block" style="margin-top: 22px;">
      <h3>${escapeHtml(t(state.lang, 'modalEssayEcology'))}</h3>
      <p>${escapeHtml(pick(dino.ecologies))}</p>
    </section>

    <section class="modal-related-section">
      <h3 class="modal-related-title">${escapeHtml(t(state.lang, 'modalRelated'))}</h3>
      <div class="related-list">
        ${relatedSpecies
          .map(
            (rel) => `
            <button type="button" class="related-btn" data-open-specimen="${escapeHtml(rel.id)}">
              <img src="${escapeHtml(rel.livingImage)}" alt="${escapeHtml(pick(rel.names))}" referrerpolicy="no-referrer" />
              <div>
                <div class="related-btn-name">${escapeHtml(pick(rel.names))}</div>
                <div class="related-btn-sub">${escapeHtml(getCategoryLabel(rel.habitatCategory))} · ${escapeHtml(pick(rel.continentLabels))}</div>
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

function ensureSim5dController() {
  if (!sim5dController) {
    const host = document.getElementById('sim5d-canvas-host');
    if (!host) return null;
    sim5dController = createSim5dController(host, {
      onSpeciesSync: () => renderSim5dHudOnly(),
    });
  }
  return sim5dController;
}

function renderSim5dHudOnly() {
  const dino = DINOSAURS.find((d) => d.id === state.sim5dSpeciesId) || DINOSAURS[0];
  if (!dino) return;
  const titleEl = document.getElementById('sim5d-species-title');
  const subEl = document.getElementById('sim5d-species-sub');
  const metricsEl = document.getElementById('sim5d-species-metrics');
  if (titleEl) titleEl.textContent = pick(dino.names);
  if (subEl) subEl.textContent = `${dino.nameEn} · ${getCategoryLabel(dino.habitatCategory)} · ${pick(dino.eraLabels)}`;
  if (metricsEl) {
    const humanNote = state.sim5dHumanScale ? `<span>${escapeHtml(t(state.lang, 'sim5dHumanBadge'))}</span>` : '';
    metricsEl.innerHTML = `
      <span>${escapeHtml(t(state.lang, 'lengthLabel'))}: ${dino.lengthM.toFixed(1)} ${escapeHtml(t(state.lang, 'meterUnit'))}</span>
      <span>${escapeHtml(t(state.lang, 'heightLabel'))}: ${dino.heightM.toFixed(1)} ${escapeHtml(t(state.lang, 'meterUnit'))}</span>
      <span>${escapeHtml(t(state.lang, 'weightLabel'))}: ${escapeHtml(formatWeight(dino.weightKg))}</span>
      ${humanNote}
    `;
  }
}

function renderSim5dUI() {
  const selectEl = document.getElementById('sim5d-species-select');
  const list =
    state.sim5dCategory === 'all'
      ? DINOSAURS
      : DINOSAURS.filter((d) => d.habitatCategory === state.sim5dCategory);

  if (!list.some((d) => d.id === state.sim5dSpeciesId) && list.length > 0) {
    state.sim5dSpeciesId = list[0].id;
  }

  if (selectEl) {
    selectEl.innerHTML = list
      .map((d) => `<option value="${escapeHtml(d.id)}" ${d.id === state.sim5dSpeciesId ? 'selected' : ''}>${escapeHtml(pick(d.names))} · ${escapeHtml(getCategoryLabel(d.habitatCategory))}</option>`)
      .join('');
  }

  document.querySelectorAll('#sim5d-cat-tabs .sim5d-chip').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-sim5d-cat') === state.sim5dCategory);
  });

  document.querySelectorAll('[data-sim5d-action]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-sim5d-action') === state.sim5dAction);
  });
  document.querySelectorAll('[data-sim5d-time]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-sim5d-time') === state.sim5dTime);
  });
  document.querySelectorAll('[data-sim5d-weather]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-sim5d-weather') === state.sim5dWeather);
  });

  document.getElementById('btn-sim5d-skin')?.classList.toggle('is-active', state.sim5dLayer === 'skin');
  document.getElementById('btn-sim5d-xray')?.classList.toggle('is-active', state.sim5dLayer === 'xray');

  const humanBtn = document.getElementById('btn-sim5d-human');
  if (humanBtn) {
    humanBtn.classList.toggle('is-active', state.sim5dHumanScale);
    humanBtn.setAttribute('aria-pressed', String(state.sim5dHumanScale));
  }

  const soundBtn = document.getElementById('btn-sim5d-sound');
  if (soundBtn) {
    soundBtn.classList.toggle('is-active', state.sim5dSound);
    soundBtn.setAttribute('aria-pressed', String(state.sim5dSound));
    soundBtn.textContent = state.sim5dSound ? t(state.lang, 'sim5dSoundOn') : t(state.lang, 'sim5dSoundOff');
  }

  const dock = document.getElementById('sim5d-dock');
  const toggleBtn = document.getElementById('btn-sim5d-toggle-hud');
  const toggleLabel = document.getElementById('sim5d-toggle-label');
  if (dock && toggleBtn && toggleLabel) {
    dock.classList.toggle('is-collapsed', state.sim5dHudCollapsed);
    toggleBtn.setAttribute('aria-expanded', String(!state.sim5dHudCollapsed));
    toggleLabel.textContent = state.sim5dHudCollapsed ? t(state.lang, 'sim5dShowHud') : t(state.lang, 'sim5dHideHud');
  }

  renderSim5dHudOnly();
}

function renderSim5dView() {
  renderSim5dUI();
  const dino = DINOSAURS.find((d) => d.id === state.sim5dSpeciesId) || DINOSAURS[0];
  const ctrl = ensureSim5dController();
  if (ctrl && dino) {
    ctrl.start(dino);
  }
}

/* ============================================================================
   SPA Routing & Event Delegation
   ============================================================================ */
function switchRoute(routeName, updateHash = true) {
  const validRoutes = ['catalog', 'sim5d', 'feeding', 'timeline', 'atlas', 'compare'];
  const targetRoute = validRoutes.includes(routeName) ? routeName : 'catalog';
  state.route = targetRoute;

  if (targetRoute !== 'sim5d' && sim5dController) {
    sim5dController.pause();
  }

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
  if (targetRoute === 'sim5d') renderSim5dView();
  if (targetRoute === 'feeding') renderFeedingView();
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

  if (['catalog', 'sim5d', 'feeding', 'timeline', 'atlas', 'compare'].includes(hash)) {
    closeSpecimenModal();
    switchRoute(hash, false);
  } else {
    switchRoute('catalog', false);
  }
}

function setHabitatTab(cat) {
  state.habitatFilter = cat;
  document.querySelectorAll('#habitat-tabs .segmented-btn').forEach((item) => {
    const active = item.getAttribute('data-habitat') === cat;
    item.classList.toggle('is-active', active);
    item.setAttribute('aria-selected', String(active));
  });
}

function resetAllFilters() {
  state.searchQuery = '';
  state.habitatFilter = 'all';
  state.cladeFilter = 'all';
  state.eraFilter = 'all';
  state.continentFilter = 'all';
  state.sortBy = 'accession';

  const searchInput = document.getElementById('search-input');
  const cladeSelect = document.getElementById('filter-clade');
  const eraSelect = document.getElementById('filter-era');
  const continentSelect = document.getElementById('filter-continent');
  const sortSelect = document.getElementById('sort-select');

  if (searchInput) searchInput.value = '';
  if (cladeSelect) cladeSelect.value = 'all';
  if (eraSelect) eraSelect.value = 'all';
  if (continentSelect) continentSelect.value = 'all';
  if (sortSelect) sortSelect.value = 'accession';

  setHabitatTab('all');
  renderCatalog();
}

function bindEvents() {
  document.addEventListener('click', (event) => {
    // Language switch
    const langBtn = event.target.closest('[data-lang]');
    if (langBtn) {
      const nextLang = langBtn.getAttribute('data-lang');
      if (nextLang && UI_TEXT[nextLang]) {
        state.lang = nextLang;
        saveLang();
        applyLanguage();
      }
      return;
    }

    // Quick jump ecological category from utility bar
    const jumpCatBtn = event.target.closest('[data-jump-category]');
    if (jumpCatBtn) {
      const cat = jumpCatBtn.getAttribute('data-jump-category') || 'all';
      closeSpecimenModal();
      switchRoute('catalog', true);
      setHabitatTab(cat);
      renderCatalog();
      document.getElementById('catalog-controls')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }

    // Route links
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

    // Direct jump to 5D Simulator for a specific dinosaur
    const sim5dSpecBtn = event.target.closest('[data-sim5d-specimen]');
    if (sim5dSpecBtn) {
      const id = sim5dSpecBtn.getAttribute('data-sim5d-specimen');
      if (id && DINOSAURS.some((d) => d.id === id)) {
        state.sim5dCategory = 'all';
        state.sim5dSpeciesId = id;
        closeSpecimenModal();
        switchRoute('sim5d', true);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    // Direct jump to Feeding Sanctuary for a specific dinosaur
    const feedSpecBtn = event.target.closest('[data-feed-specimen]');
    if (feedSpecBtn) {
      const id = feedSpecBtn.getAttribute('data-feed-specimen');
      if (id) {
        const target = DINOSAURS.find((d) => d.id === id);
        if (target) {
          state.feedCategory = 'all';
          state.feedSpeciesId = id;
          state.feedEnergy = 35;
          state.feedMood = 'idle';
          state.feedMessageKey = 'feedingStatusIdle';
          state.feedCustomMessage = '';
          closeSpecimenModal();
          switchRoute('feeding', true);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }
      return;
    }

    // Food item clicked in tray
    const foodBtn = event.target.closest('[data-food-id]');
    if (foodBtn) {
      const fid = foodBtn.getAttribute('data-food-id');
      if (fid) handleFeedAttempt(fid);
      return;
    }

    // Pet Dinosaur button
    if (event.target.id === 'btn-pet-dino') {
      const dino = DINOSAURS.find((d) => d.id === state.feedSpeciesId);
      if (dino) {
        state.feedEnergy = Math.min(100, state.feedEnergy + 10);
        state.feedMood = 'petted';
        state.feedMessageKey = '';
        state.feedCustomMessage = t(state.lang, 'feedingPetReact', { name: pick(dino.names) });
        playSound('pet');
        renderFeedingView();
        if (feedResetTimer) clearTimeout(feedResetTimer);
        feedResetTimer = setTimeout(() => {
          if (state.feedMood === 'petted') {
            state.feedMood = 'idle';
            const vp = document.getElementById('feeding-habitat-viewport');
            vp?.classList.remove('is-petted');
            renderFeedingView();
          }
        }, 1050);
      }
      return;
    }

    // Reset Appetite button
    if (event.target.id === 'btn-reset-appetite') {
      state.feedEnergy = 25;
      state.feedMood = 'idle';
      state.feedMessageKey = 'feedingStatusIdle';
      state.feedCustomMessage = '';
      renderFeedingView();
      return;
    }

    // Modal Living vs Fossil image toggle
    const plateBtn = event.target.closest('[data-modal-plate]');
    if (plateBtn && state.activeSpecimenId) {
      state.modalImageMode = plateBtn.getAttribute('data-modal-plate') || 'living';
      openSpecimenModal(state.activeSpecimenId, false);
      return;
    }

    // Open specimen modal
    const openSpecimenTrigger = event.target.closest('[data-open-specimen]');
    if (openSpecimenTrigger) {
      const id = openSpecimenTrigger.getAttribute('data-open-specimen');
      if (id) openSpecimenModal(id, true);
      return;
    }

    // Compare toggle
    const compareToggleTrigger = event.target.closest('[data-toggle-compare]');
    if (compareToggleTrigger) {
      const id = compareToggleTrigger.getAttribute('data-toggle-compare');
      if (id) toggleCompareSpecimen(id);
      return;
    }

    // Atlas continent select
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

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeSpecimenModal();
    if (
      (event.key === 'h' || event.key === 'H') &&
      state.route === 'sim5d' &&
      !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName || '')
    ) {
      state.sim5dHudCollapsed = !state.sim5dHudCollapsed;
      renderSim5dUI();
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

  // Catalog Filters
  document.getElementById('search-input')?.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderCatalog();
  });

  document.getElementById('filter-clade')?.addEventListener('change', (e) => {
    state.cladeFilter = e.target.value;
    renderCatalog();
  });

  document.getElementById('filter-era')?.addEventListener('change', (e) => {
    state.eraFilter = e.target.value;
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

  document.getElementById('habitat-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-habitat]');
    if (!btn) return;
    setHabitatTab(btn.getAttribute('data-habitat') || 'all');
    renderCatalog();
  });

  // Living vs Fossil global catalog toggle
  document.getElementById('btn-img-living')?.addEventListener('click', () => {
    state.imageMode = 'living';
    document.getElementById('btn-img-living')?.classList.add('is-active');
    document.getElementById('btn-img-fossil')?.classList.remove('is-active');
    document.getElementById('btn-img-living')?.setAttribute('aria-pressed', 'true');
    document.getElementById('btn-img-fossil')?.setAttribute('aria-pressed', 'false');
    renderCatalog();
  });

  document.getElementById('btn-img-fossil')?.addEventListener('click', () => {
    state.imageMode = 'fossil';
    document.getElementById('btn-img-fossil')?.classList.add('is-active');
    document.getElementById('btn-img-living')?.classList.remove('is-active');
    document.getElementById('btn-img-fossil')?.setAttribute('aria-pressed', 'true');
    document.getElementById('btn-img-living')?.setAttribute('aria-pressed', 'false');
    renderCatalog();
  });

  // Grid vs Table layout switch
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

  document.getElementById('btn-reset-filters')?.addEventListener('click', resetAllFilters);
  document.getElementById('btn-empty-reset')?.addEventListener('click', resetAllFilters);

  document.getElementById('btn-random-specimen')?.addEventListener('click', () => {
    const pickDino = DINOSAURS[Math.floor(Math.random() * DINOSAURS.length)];
    if (pickDino) openSpecimenModal(pickDino.id, true);
  });

  document.getElementById('btn-mobile-menu')?.addEventListener('click', () => {
    const drawer = document.getElementById('mobile-nav-drawer');
    const btn = document.getElementById('btn-mobile-menu');
    if (!drawer || !btn) return;
    const isHidden = drawer.hidden;
    drawer.hidden = !isHidden;
    btn.setAttribute('aria-expanded', String(isHidden));
  });

  // Feeding View controls
  document.getElementById('feeding-category-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-feed-cat]');
    if (!btn) return;
    state.feedCategory = btn.getAttribute('data-feed-cat') || 'all';
    document.querySelectorAll('#feeding-category-tabs .segmented-btn').forEach((item) => {
      item.classList.toggle('is-active', item === btn);
    });
    renderFeedingView();
  });

  document.getElementById('feeding-species-select')?.addEventListener('change', (e) => {
    state.feedSpeciesId = e.target.value;
    state.feedEnergy = 35;
    state.feedMood = 'idle';
    state.feedMessageKey = 'feedingStatusIdle';
    state.feedCustomMessage = '';
    renderFeedingView();
  });

  document.getElementById('btn-feeding-sound')?.addEventListener('click', () => {
    state.feedSoundEnabled = !state.feedSoundEnabled;
    renderFeedingView();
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
      state.compareIds = ['tyrannosaurus', 'giganotosaurus', 'allosaurus'];
    } else if (preset === 'giants') {
      state.compareIds = ['argentinosaurus', 'diplodocus', 'brachiosaurus'];
    } else if (preset === 'aquatic') {
      state.compareIds = ['mosasaurus', 'spinosaurus', 'elasmosaurus'];
    }
    saveCompareIds();
    updateCompareNavBadge();
    renderCompareView();
  });

  document.getElementById('modal-compare-btn')?.addEventListener('click', () => {
    if (state.activeSpecimenId) toggleCompareSpecimen(state.activeSpecimenId);
  });

  document.getElementById('modal-sim5d-btn')?.addEventListener('click', () => {
    if (state.activeSpecimenId) {
      state.sim5dCategory = 'all';
      state.sim5dSpeciesId = state.activeSpecimenId;
      closeSpecimenModal();
      switchRoute('sim5d', true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  document.getElementById('modal-feed-btn')?.addEventListener('click', () => {
    if (state.activeSpecimenId) {
      state.feedCategory = 'all';
      state.feedSpeciesId = state.activeSpecimenId;
      state.feedEnergy = 35;
      state.feedMood = 'idle';
      state.feedMessageKey = 'feedingStatusIdle';
      state.feedCustomMessage = '';
      closeSpecimenModal();
      switchRoute('feeding', true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  // 5D Simulator Bottom Dock Controls
  document.getElementById('btn-sim5d-toggle-hud')?.addEventListener('click', () => {
    state.sim5dHudCollapsed = !state.sim5dHudCollapsed;
    renderSim5dUI();
  });

  document.getElementById('sim5d-cat-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sim5d-cat]');
    if (!btn) return;
    state.sim5dCategory = btn.getAttribute('data-sim5d-cat') || 'all';
    renderSim5dView();
  });

  document.getElementById('sim5d-species-select')?.addEventListener('change', (e) => {
    state.sim5dSpeciesId = e.target.value;
    renderSim5dView();
  });

  document.getElementById('sim5d-dock')?.addEventListener('click', (e) => {
    const actionBtn = e.target.closest('[data-sim5d-action]');
    if (actionBtn) {
      const act = actionBtn.getAttribute('data-sim5d-action') || 'idle';
      state.sim5dAction = act;
      ensureSim5dController()?.setActionMode(act);
      renderSim5dUI();
      return;
    }

    const timeBtn = e.target.closest('[data-sim5d-time]');
    if (timeBtn) {
      const tm = timeBtn.getAttribute('data-sim5d-time') || 'noon';
      state.sim5dTime = tm;
      ensureSim5dController()?.setTimeMode(tm);
      renderSim5dUI();
      return;
    }

    const weatherBtn = e.target.closest('[data-sim5d-weather]');
    if (weatherBtn) {
      const wt = weatherBtn.getAttribute('data-sim5d-weather') || 'clear';
      state.sim5dWeather = wt;
      ensureSim5dController()?.setWeatherMode(wt);
      renderSim5dUI();
      return;
    }

    const layerBtn = e.target.closest('[data-sim5d-layer]');
    if (layerBtn) {
      const ly = layerBtn.getAttribute('data-sim5d-layer') || 'skin';
      state.sim5dLayer = ly;
      ensureSim5dController()?.setLayerMode(ly);
      renderSim5dUI();
      return;
    }

    const camBtn = e.target.closest('[data-sim5d-cam]');
    if (camBtn) {
      const cm = camBtn.getAttribute('data-sim5d-cam') || 'hero';
      document.querySelectorAll('[data-sim5d-cam]').forEach((b) => b.classList.toggle('is-active', b === camBtn));
      ensureSim5dController()?.setCameraPreset(cm);
      return;
    }
  });

  document.getElementById('btn-sim5d-human')?.addEventListener('click', () => {
    state.sim5dHumanScale = !state.sim5dHumanScale;
    ensureSim5dController()?.setShowHuman(state.sim5dHumanScale);
    renderSim5dUI();
  });

  document.getElementById('btn-sim5d-sound')?.addEventListener('click', () => {
    state.sim5dSound = !state.sim5dSound;
    ensureSim5dController()?.setSoundEnabled(state.sim5dSound);
    renderSim5dUI();
  });

  document.getElementById('btn-sim5d-detail')?.addEventListener('click', () => {
    if (state.sim5dSpeciesId) openSpecimenModal(state.sim5dSpeciesId, true);
  });

  window.addEventListener('hashchange', handleHashChange);
}

function init() {
  updateCompareNavBadge();
  bindEvents();
  applyLanguage();
  handleHashChange();
}

init();
