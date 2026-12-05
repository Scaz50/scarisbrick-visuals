let exifLookup = null;
let refreshCaptionExif = null;
let pendingExifData = null;
let galleryItemsReady = false;
let exifFiltersInitialized = false;

const tryInitExifFilters = () => {
  if (exifFiltersInitialized) return;
  if (!galleryItemsReady || !pendingExifData) return;
  exifFiltersInitialized = true;
  initExifFilters(pendingExifData);
};

const normalizeImagePath = value => {
  if (!value) return '';
  const normalized = decodeURIComponent(String(value)).replace(/\\/g, '/');
  const imagesIndex = normalized.toLowerCase().lastIndexOf('/images/');
  if (imagesIndex >= 0) {
    return normalized.slice(imagesIndex + 1).toLowerCase();
  }
  return normalized.replace(/^\/+/, '').toLowerCase();
};

const buildExifLookup = data => {
  if (!Array.isArray(data)) return new Map();
  const map = new Map();
  data.forEach(entry => {
    if (!entry || !entry.SourceFile) return;
    const key = normalizeImagePath(entry.SourceFile);
    if (key) map.set(key, entry);
  });
  return map;
};

const getExifForImage = img => {
  if (!img || !exifLookup) return null;
  const fullSrc = img.getAttribute('data-full') || img.getAttribute('src');
  const key = normalizeImagePath(fullSrc);
  return exifLookup.get(key) || null;
};

const formatShutter = exposure => {
  if (exposure === null || exposure === undefined || exposure === '') return '';
  if (typeof exposure === 'string') {
    const trimmed = exposure.trim();
    if (trimmed.includes('/')) return `${trimmed}s`;
    const parsed = Number(trimmed);
    if (!Number.isNaN(parsed)) return formatShutter(parsed);
    return '';
  }
  const value = Number(exposure);
  if (Number.isNaN(value) || value <= 0) return '';
  if (value >= 1) {
    return `${value % 1 === 0 ? value.toFixed(0) : value.toFixed(1)}s`;
  }
  const reciprocal = Math.round(1 / value);
  return `1/${reciprocal}s`;
};

const formatExposureData = exif => {
  if (!exif) return '';
  const parts = [];
  const fNumber = exif.FNumber;
  if (fNumber) {
    const fValue = Number(fNumber);
    parts.push(`ƒ/${Number.isNaN(fValue) ? fNumber : fValue}`);
  }
  const shutter = formatShutter(exif.ExposureTime);
  if (shutter) parts.push(shutter);
  const iso = exif.ISO;
  if (iso) parts.push(`ISO ${iso}`);
  const focal = exif.FocalLength;
  if (focal) {
    const focalValue = Number(focal);
    const label = Number.isNaN(focalValue)
      ? focal
      : focalValue % 1 === 0
        ? focalValue.toFixed(0)
        : focalValue.toFixed(1);
    parts.push(`${label}mm`);
  }
  return parts.join(' · ');
};

// Build a "field-log" caption fragment: location/caption text + EXIF read-out.
const buildFieldLog = (locText, exifLabel) => {
  const frag = document.createDocumentFragment();
  const loc = document.createElement('span');
  loc.className = 'cap-loc';
  loc.textContent = locText || '';
  frag.appendChild(loc);
  if (exifLabel) {
    const sep = document.createElement('span');
    sep.className = 'cap-sep';
    sep.textContent = '·';
    const exifSpan = document.createElement('span');
    exifSpan.className = 'cap-exif';
    exifSpan.textContent = exifLabel;
    frag.appendChild(sep);
    frag.appendChild(exifSpan);
  }
  return frag;
};

function initExifFilters(data) {
  const gallery = document.querySelector('.gallery');
  const grid = gallery ? gallery.querySelector('.grid') : null;
  if (!gallery || !grid) return;

  const exifByPath = buildExifLookup(data);

  const buildImageItem = img => {
    const src = img.getAttribute('src') || '';
    const key = normalizeImagePath(src);
    const exif = exifByPath.get(key) || null;
    const target = img.closest('.gallery-item') || img;
    return { target, exifEntries: exif ? [exif] : [] };
  };

  const items = Array.from(grid.querySelectorAll('img')).map(buildImageItem);

  const lensValues = new Set();
  items.forEach(({ exifEntries }) => {
    exifEntries.forEach(exif => {
      const lens = exif.LensModel || exif.LensID;
      if (lens) lensValues.add(lens);
    });
  });

  const filters = document.createElement('div');
  filters.className = 'exif-filters';
  filters.innerHTML = `
    <div class="exif-filters-header">
      <h3>Filter by lens</h3>
      <button type="button" class="exif-reset">Reset filters</button>
    </div>
    <div class="exif-lens-groups" role="group" aria-label="Lens"></div>
    <input type="hidden" name="lens" value="">
  `;

  const filterToggle = document.createElement('button');
  filterToggle.type = 'button';
  filterToggle.className = 'exif-filters-toggle';
  const setFilterToggleLabel = () => {
    const isVisible = document.body.classList.contains('show-exif-filters');
    filterToggle.textContent = isVisible ? 'Hide lens filters' : 'Show lens filters';
  };
  setFilterToggleLabel();
  filterToggle.addEventListener('click', () => {
    document.body.classList.toggle('show-exif-filters');
    setFilterToggleLabel();
  });

  const lensNote = document.createElement('div');
  lensNote.className = 'lens-note';
  lensNote.textContent = 'Photography nerds only';

  const toggleRow = document.createElement('div');
  toggleRow.className = 'exif-toggle-row';
  toggleRow.appendChild(filterToggle);
  toggleRow.appendChild(lensNote);

  const sectionHead = gallery.querySelector('.section-head');
  const anchor = sectionHead || grid;
  anchor.insertAdjacentElement('afterend', toggleRow);
  toggleRow.insertAdjacentElement('afterend', filters);

  const summary = document.createElement('p');
  summary.className = 'exif-summary';
  summary.innerHTML = `Showing <span class="exif-visible-count">${items.length}</span> of ${items.length}`;
  grid.insertAdjacentElement('beforebegin', summary);

  const lensGroups = new Map([
    ['Mavic2Pro 28mm', ['28.0 mm f/2.8', '28.0 mm f/2.8-11.0']]
  ]);
  const lensLabels = new Map([
    ['NIKKOR Z 14-24mm f/2.8 S', 'Z 14-24mm f/2.8 S'],
    ['NIKKOR Z 24-70mm f/2.8 S', 'Z 24-70mm f/2.8 S'],
    ['NIKKOR Z 70-200mm f/2.8 VR S', 'Z 70-200mm f/2.8 VR S'],
    ['NIKKOR Z 85mm f/1.8 S', 'Z 85mm f/1.8 S'],
    ['NIKKOR Z 100-400mm f/4.5-5.6 VR S', 'Z 100-400mm f/4.5-5.6 VR S'],
    ['NIKKOR Z 180-600mm f/5.6-6.3 VR', 'Z 180-600mm f/5.6-6.3 VR']
  ]);
  const lensCategories = [
    { title: 'Drone', items: ['Mavic2Pro 28mm'] },
    { title: 'Wide Angle Zoom', items: ['NIKKOR Z 14-24mm f/2.8 S'] },
    { title: 'Standard Zoom', items: ['NIKKOR Z 24-70mm f/2.8 S'] },
    {
      title: 'Telephoto Zoom',
      items: ['NIKKOR Z 70-200mm f/2.8 VR S', 'NIKKOR Z 100-400mm f/4.5-5.6 VR S']
    },
    { title: 'Super Telephoto Zoom', items: ['NIKKOR Z 180-600mm f/5.6-6.3 VR'] },
    { title: 'Prime', items: ['NIKKOR Z 85mm f/1.8 S'] }
  ];
  const lensOrder = [
    'NIKKOR Z 14-24mm f/2.8 S',
    'NIKKOR Z 24-70mm f/2.8 S',
    'NIKKOR Z 70-200mm f/2.8 VR S',
    'NIKKOR Z 85mm f/1.8 S',
    'NIKKOR Z 100-400mm f/4.5-5.6 VR S',
    'NIKKOR Z 180-600mm f/5.6-6.3 VR'
  ];

  const lensButtons = filters.querySelector('.exif-lens-groups');
  const lensInput = filters.querySelector('[name="lens"]');
  const groupedLensValues = new Set(Array.from(lensGroups.values()).flat());
  const lensesToRender = [
    ...Array.from(lensGroups.keys()).filter(label => lensGroups.get(label).some(value => lensValues.has(value))),
    ...lensOrder.filter(value => lensValues.has(value)),
    ...Array.from(lensValues)
      .filter(value => !groupedLensValues.has(value) && !lensOrder.includes(value))
      .sort()
  ];

  const buildLensButton = value => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'exif-lens-button';
    button.dataset.value = value;
    button.textContent = lensLabels.get(value) || value;
    button.setAttribute('aria-pressed', 'false');
    return button;
  };

  const renderLensGroup = (title, items) => {
    const filtered = items.filter(item => lensesToRender.includes(item));
    if (filtered.length === 0) return [];
    const group = document.createElement('div');
    group.className = 'exif-lens-group';
    const heading = document.createElement('h4');
    heading.textContent = title;
    group.appendChild(heading);
    const buttons = document.createElement('div');
    buttons.className = 'exif-lens-buttons';
    filtered.forEach(item => buttons.appendChild(buildLensButton(item)));
    group.appendChild(buttons);
    lensButtons.appendChild(group);
    return filtered;
  };

  const usedLabels = new Set();
  lensCategories.forEach(category => {
    const added = renderLensGroup(category.title, category.items);
    added.forEach(item => usedLabels.add(item));
  });
  const extras = lensesToRender.filter(item => !usedLabels.has(item));
  if (extras.length > 0) {
    renderLensGroup('Other', extras);
  }

  const matchesExif = (exif, values) => {
    const lens = exif.LensModel || exif.LensID || '';
    if (values.lens) {
      const group = lensGroups.get(values.lens);
      if (group) {
        if (!group.includes(lens)) return false;
      } else if (lens !== values.lens) {
        return false;
      }
    }
    return true;
  };

  const applyFilters = () => {
    const values = { lens: lensInput ? lensInput.value : '' };
    const active = Boolean(values.lens);
    document.body.classList.toggle('show-exif-results', active);
    grid.classList.toggle('is-filtered', active);

    let visible = 0;
    items.forEach(({ target, exifEntries }) => {
      const match = !active || (exifEntries.length > 0 && exifEntries.some(exif => matchesExif(exif, values)));
      target.style.display = match ? '' : 'none';
      if (match) visible += 1;
    });
    summary.innerHTML = `Showing <span class="exif-visible-count">${visible}</span> of ${items.length}`;
  };

  const setActiveLens = value => {
    if (!lensInput || !lensButtons) return;
    lensInput.value = value || '';
    Array.from(lensButtons.querySelectorAll('button')).forEach(button => {
      const isActive = button.dataset.value === lensInput.value;
      button.classList.toggle('is-active', isActive);
      button.setAttribute('aria-pressed', String(isActive));
    });
  };

  if (lensButtons) {
    lensButtons.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || !lensButtons.contains(button)) return;
      const nextValue = button.dataset.value;
      const shouldClear = lensInput && lensInput.value === nextValue;
      setActiveLens(shouldClear ? '' : nextValue);
      applyFilters();
    });
  }

  filters.querySelector('.exif-reset').addEventListener('click', () => {
    setActiveLens('');
    applyFilters();
  });

  setActiveLens('');
  applyFilters();
}

// Load EXIF data for captions and lens filtering.
const EXIF_DATA_URL = 'data/exif.json?v=20261205-public';
fetch(EXIF_DATA_URL)
  .then(response => {
    if (!response.ok) {
      throw new Error(`Failed to load EXIF data: ${response.status}`);
    }
    return response.json();
  })
  .then(data => {
    window.exifData = data;
    exifLookup = buildExifLookup(data);
    pendingExifData = data;
    if (refreshCaptionExif) refreshCaptionExif();
    tryInitExifFilters();
  })
  .catch(error => {
    console.warn(error.message);
  });

const initGalleryCaptions = async () => {
  const gallery = document.querySelector('.gallery');
  const grid = gallery ? gallery.querySelector('.grid') : null;
  if (!gallery || !grid) return;

  const pageName = window.location.pathname.split('/').pop() || 'gallery';
  const pageKey = pageName.replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
  const storageKey = `galleryCaptions:${pageKey}`;
  const tagsStorageKey = `galleryTags:${pageKey}`;
  const normalizeSrc = normalizeImagePath;
  const galleryHeading = gallery.querySelector('h2');
  const defaultTag = galleryHeading
    ? galleryHeading.textContent.replace(/\s+Gallery\s*$/i, '').trim()
    : '';

  let sharedCaptions = {};
  try {
    const response = await fetch('data/captions.json', { cache: 'no-store' });
    if (response.ok) {
      const data = await response.json();
      if (data && typeof data === 'object') {
        if (data[pageName] && typeof data[pageName] === 'object') {
          sharedCaptions = data[pageName];
        } else {
          const flattened = {};
          Object.keys(data).forEach(key => {
            const entry = data[key];
            if (entry && typeof entry === 'object') {
              Object.keys(entry).forEach(pathKey => {
                flattened[pathKey] = entry[pathKey];
              });
            }
          });
          sharedCaptions = Object.keys(flattened).length > 0 ? flattened : data;
        }
      }
    }
  } catch (error) {
    sharedCaptions = {};
  }

  let localCaptions = {};
  try {
    localCaptions = JSON.parse(localStorage.getItem(storageKey)) || {};
  } catch (error) {
    localCaptions = {};
  }
  const normalizeCaptions = source => {
    const next = {};
    Object.keys(source || {}).forEach(key => {
      const normalizedKey = normalizeSrc(key);
      if (!normalizedKey) return;
      next[normalizedKey] = source[key];
    });
    return next;
  };

  let captions = {
    ...normalizeCaptions(sharedCaptions),
    ...normalizeCaptions(localCaptions)
  };
  window.galleryCaptionsByKey = captions;

  let localTags = {};
  try {
    localTags = JSON.parse(localStorage.getItem(tagsStorageKey)) || {};
  } catch (error) {
    localTags = {};
  }
  let tags = { ...localTags };
  window.galleryTagsByKey = tags;
  let allTagsByKey = {};
  try {
    const response = await fetch('data/images.json', { cache: 'no-store' });
    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data)) {
        const next = {};
        data.forEach(item => {
          const src = item && item.src ? item.src : '';
          const key = normalizeSrc(src);
          if (!key || !Array.isArray(item.tags)) return;
          next[key] = item.tags.filter(Boolean);
        });
        allTagsByKey = next;
      }
    }
  } catch (error) {
    allTagsByKey = {};
  }

  const toolbar = document.createElement('div');
  toolbar.className = 'caption-editor';
  toolbar.innerHTML = `
    <div class="caption-editor-info">
      <strong>Metadata</strong>
      <span class="caption-status" aria-live="polite"></span>
    </div>
    <div class="caption-editor-actions">
      <button type="button" class="caption-toggle">Edit metadata</button>
      <button type="button" class="caption-save">Save to repo</button>
    </div>
  `;
  grid.insertAdjacentElement('beforebegin', toolbar);

  const captionEntries = [];
  const tagEntries = [];
  let isEditing = false;
  const updateTagsEmptyState = (field, hasTags) => {
    field.classList.toggle('is-empty', !hasTags);
  };
  const canEditTags = () => document.body.classList.contains('show-caption-editor');
  const parseTags = value =>
    String(value || '')
      .split(/[,;\n]+/)
      .map(tag => tag.trim())
      .filter(Boolean);
  const joinTags = values => values.join(', ');
  const uniqueTags = values => {
    const seen = new Set();
    return values.filter(tag => {
      const key = tag.toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  let metaTagCache = [];
  const EXCLUDE_TAG = 'Exclude';
  const getAvailableTags = () => {
    const set = new Set();
    if (defaultTag) set.add(defaultTag);
    metaTagCache.forEach(tag => set.add(tag));
    Object.keys(tags).forEach(key => {
      parseTags(tags[key]).forEach(tag => set.add(tag));
    });
    set.add(EXCLUDE_TAG);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  };
  const fetchMetaTags = async () => {
    try {
      const response = await fetch('data/gallery-meta.json', { cache: 'no-store' });
      if (!response.ok) return [];
      const data = await response.json();
      if (!data || typeof data !== 'object') return [];
      return Object.keys(data).map(label => {
        const meta = data[label];
        return meta && meta.title ? meta.title : label;
      });
    } catch (error) {
      return [];
    }
  };
  const syncTagSelectOptions = select => {
    const options = getAvailableTags();
    const currentValue = select.value;
    select.innerHTML = '<option value="">Add existing...</option>';
    options.forEach(tag => {
      const option = document.createElement('option');
      option.value = tag;
      option.textContent = tag;
      select.appendChild(option);
    });
    select.value = options.includes(currentValue) ? currentValue : '';
  };

  function renderTags(entry) {
    const tagList = parseTags(tags[entry.key]);
    entry.tagsField.dataset.label = 'Categories';
    entry.tagsField.innerHTML = '';
    const hasExclude = tagList.some(tag => tag.toLowerCase() === EXCLUDE_TAG.toLowerCase());
    const excludeToggle = document.createElement('button');
    excludeToggle.type = 'button';
    excludeToggle.className = `tag-pill tag-pill-exclude${hasExclude ? ' is-active' : ''}`;
    excludeToggle.textContent = hasExclude ? 'Excluded' : 'Exclude from All Photos';
    excludeToggle.setAttribute('aria-pressed', hasExclude ? 'true' : 'false');
    excludeToggle.addEventListener('click', () => {
      if (!canEditTags()) return;
      if (hasExclude) {
        const next = tagList.filter(tag => tag.toLowerCase() !== EXCLUDE_TAG.toLowerCase());
        applyTagValue(entry, joinTags(next));
      } else {
        applyTagValue(entry, joinTags(uniqueTags([...tagList, EXCLUDE_TAG])));
      }
    });
    entry.tagsField.appendChild(excludeToggle);
    tagList.forEach(tag => {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'tag-pill';
      pill.textContent = tag;
      pill.addEventListener('click', () => {
        if (!canEditTags()) return;
        const next = tagList.filter(item => item.toLowerCase() !== tag.toLowerCase());
        applyTagValue(entry, joinTags(next));
      });
      entry.tagsField.appendChild(pill);
    });

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'tag-pill-input';
    input.placeholder = 'Add category';
    input.setAttribute('aria-label', 'Add category');
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ',') {
        event.preventDefault();
        const value = input.value.trim().replace(/^#+/, '');
        if (!value) return;
        applyTagValue(entry, joinTags(uniqueTags([...tagList, value])));
        input.value = '';
      }
    });
    input.addEventListener('blur', () => {
      const value = input.value.trim().replace(/^#+/, '');
      if (!value) return;
      applyTagValue(entry, joinTags(uniqueTags([...tagList, value])));
      input.value = '';
    });
    input.disabled = !canEditTags();
    entry.tagsInput = input;
    entry.tagsField.appendChild(input);

    const select = document.createElement('select');
    select.className = 'tag-pill-select';
    select.setAttribute('aria-label', 'Add existing category');
    syncTagSelectOptions(select);
    select.addEventListener('change', () => {
      const value = select.value;
      if (!value) return;
      applyTagValue(entry, joinTags(uniqueTags([...tagList, value])));
      select.value = '';
    });
    select.disabled = !canEditTags();
    entry.tagsSelect = select;
    entry.tagsField.appendChild(select);
    updateTagsEmptyState(entry.tagsField, tagList.length > 0);
  }

  function renderCaption(entry) {
    const captionText = (captions[entry.key] || '').trim();
    const exif = exifLookup ? exifLookup.get(entry.key) : null;
    const exifLabel = formatExposureData(exif);
    entry.exifLabel = exifLabel;
    entry.caption.innerHTML = '';
    entry.caption.appendChild(buildFieldLog(captionText, exifLabel));
    entry.caption.classList.toggle('is-empty', !captionText && !exifLabel);
    entry.img.dataset.caption = captionText;
    const loc = entry.caption.querySelector('.cap-loc');
    if (loc) loc.contentEditable = String(isEditing);
  }

  const images = Array.from(grid.querySelectorAll('img'));
  images.forEach(img => {
    const existingFigure = img.closest('figure.gallery-item');
    if (existingFigure) return;

    const figure = document.createElement('figure');
    figure.className = 'gallery-item';
    const key = normalizeSrc(img.getAttribute('src'));
    figure.dataset.captionKey = key;

    const caption = document.createElement('figcaption');
    caption.className = 'gallery-caption';

    const tagsField = document.createElement('div');
    tagsField.className = 'gallery-tags';
    const currentTags = parseTags(tags[key]);
    const nextTags = new Set(currentTags);
    (allTagsByKey[key] || []).forEach(tag => {
      nextTags.add(tag);
    });
    if (defaultTag) {
      nextTags.add(defaultTag);
    }
    const mergedTags = Array.from(nextTags);
    if (mergedTags.length > 0 && mergedTags.join(', ') !== currentTags.join(', ')) {
      tags[key] = joinTags(mergedTags);
      if (!localTags[key]) {
        localTags[key] = tags[key];
      }
      allTagsByKey[key] = parseTags(tags[key]);
    }
    img.dataset.tags = tags[key] || '';

    const media = document.createElement('div');
    media.className = 'gallery-media';

    img.parentNode.insertBefore(figure, img);
    figure.appendChild(media);
    media.appendChild(img);
    figure.appendChild(caption);
    figure.appendChild(tagsField);
    const entry = { caption, key, img };
    captionEntries.push(entry);
    renderCaption(entry);
    const tagEntry = { tagsField, key, img, tagsInput: null, tagsSelect: null };
    tagEntries.push(tagEntry);
    renderTags(tagEntry);
  });

  refreshCaptionExif = () => {
    captionEntries.forEach(renderCaption);
  };

  galleryItemsReady = true;
  tryInitExifFilters();

  const saveCaptions = () => {
    localStorage.setItem(storageKey, JSON.stringify(localCaptions));
  };
  const saveTags = () => {
    localStorage.setItem(tagsStorageKey, JSON.stringify(localTags));
  };

  const toggleButton = toolbar.querySelector('.caption-toggle');
  const saveRepoButton = toolbar.querySelector('.caption-save');
  const status = toolbar.querySelector('.caption-status');
  const localSaveBase = 'http://localhost:5179';

  const updateEditingState = nextState => {
    isEditing = nextState;
    document.body.classList.toggle('show-caption-editor', isEditing);
    gallery.classList.toggle('caption-editing', isEditing);
    toggleButton.textContent = isEditing ? 'Done editing' : 'Edit metadata';
    captionEntries.forEach(entry => {
      const loc = entry.caption.querySelector('.cap-loc');
      if (loc) loc.contentEditable = String(isEditing);
    });
    tagEntries.forEach(entry => {
      renderTags(entry);
    });
  };

  captionEntries.forEach(entry => {
    entry.caption.addEventListener('input', event => {
      if (!event.target.classList.contains('cap-loc')) return;
      const value = event.target.textContent.trim();
      if (value) {
        localCaptions[entry.key] = value;
      } else {
        delete localCaptions[entry.key];
      }
      captions = {
        ...normalizeCaptions(sharedCaptions),
        ...normalizeCaptions(localCaptions)
      };
      window.galleryCaptionsByKey = captions;
      entry.img.dataset.caption = value;
      entry.caption.classList.toggle('is-empty', !value && !entry.exifLabel);
      saveCaptions();
      status.textContent = 'Saved locally. Download to publish.';
    });
  });

  function applyTagValue(entry, value) {
    const normalized = joinTags(uniqueTags(parseTags(value)));
    if (normalized) {
      localTags[entry.key] = normalized;
      tags[entry.key] = normalized;
      allTagsByKey[entry.key] = parseTags(normalized);
    } else {
      delete localTags[entry.key];
      delete tags[entry.key];
      delete allTagsByKey[entry.key];
    }
    window.galleryTagsByKey = tags;
    if (entry.img) {
      entry.img.dataset.tags = normalized;
    }
    renderTags(entry);
    saveTags();
    status.textContent = 'Saved locally. Download to publish.';
    tagEntries.forEach(existing => {
      if (existing.tagsSelect) {
        syncTagSelectOptions(existing.tagsSelect);
      }
    });
  }

  toggleButton.addEventListener('click', () => {
    updateEditingState(!isEditing);
  });

  const isFormField = target => {
    if (!target) return false;
    const tag = target.tagName ? target.tagName.toLowerCase() : '';
    return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
  };

  document.addEventListener('keydown', event => {
    if (isFormField(event.target)) return;
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'm') {
      event.preventDefault();
      updateEditingState(!isEditing);
    }
  });

  const buildExportTags = () => {
    const normalizeTagValue = value => {
      const list = Array.isArray(value) ? value : parseTags(value);
      return joinTags(uniqueTags(list));
    };
    const exportTags = {};
    Object.keys(allTagsByKey).forEach(key => {
      const normalized = normalizeTagValue(allTagsByKey[key]);
      if (normalized) {
        exportTags[key] = normalized;
      }
    });
    Object.keys(tags).forEach(key => {
      const normalized = normalizeTagValue(tags[key]);
      if (normalized) {
        exportTags[key] = normalized;
      } else {
        delete exportTags[key];
      }
    });
    return exportTags;
  };

  const postJson = async (path, payload) => {
    const response = await fetch(`${localSaveBase}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      const message = result.error || `Request failed: ${response.status}`;
      throw new Error(message);
    }
  };

  saveRepoButton.addEventListener('click', async () => {
    try {
      saveRepoButton.disabled = true;
      status.textContent = 'Saving captions and tags to repo...';
      const exportTags = buildExportTags();
      await postJson('/save-captions', captions);
      await postJson('/save-tags', exportTags);
      status.textContent = 'Saved to repo. Commit and push when ready.';
    } catch (error) {
      status.textContent = `Save failed. Is the local server running? (${error.message})`;
    } finally {
      saveRepoButton.disabled = false;
    }
  });

  fetch('data/tags/all-tags.json', { method: 'HEAD', cache: 'no-store' })
    .catch(() => {});

  fetchMetaTags().then(tagsFromMeta => {
    metaTagCache = tagsFromMeta;
    tagEntries.forEach(entry => {
      if (entry.tagsSelect) {
        syncTagSelectOptions(entry.tagsSelect);
      }
    });
  });

  updateEditingState(false);
};

initGalleryCaptions();

// Mobile nav menu
const navToggle = document.querySelector('.nav-toggle');
if (navToggle) {
  const closeNav = () => {
    document.body.classList.remove('nav-open');
    navToggle.setAttribute('aria-expanded', 'false');
  };

  navToggle.addEventListener('click', () => {
    const isOpen = document.body.classList.toggle('nav-open');
    navToggle.setAttribute('aria-expanded', String(isOpen));
  });

  document.querySelectorAll('nav.site-index a').forEach(link => {
    link.addEventListener('click', closeNav);
  });
}

// Nav active-state
const navBar = document.querySelector('nav.site-index');
if (navBar) {
  const navLinks = Array.from(navBar.querySelectorAll('a')).filter(link => !link.closest('.dropdown'));
  const setActive = link => {
    navLinks.forEach(l => l.classList.remove('is-active'));
    if (link) link.classList.add('is-active');
  };

  const path = window.location.pathname.split('/').pop() || 'index.html';
  if (path.endsWith('-gallery.html')) {
    setActive(navLinks.find(link => (link.getAttribute('href') || '').includes('#index')));
  } else if (path === 'contact.html') {
    setActive(navLinks.find(link => link.getAttribute('href') === 'contact.html'));
  } else {
    const sections = ['index', 'about'].map(id => document.getElementById(id)).filter(Boolean);
    if (sections.length > 0) {
      const observer = new IntersectionObserver(
        entries => {
          entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            const link = navLinks.find(l => (l.getAttribute('href') || '').endsWith(`#${entry.target.id}`));
            if (link) setActive(link);
          });
        },
        { rootMargin: '-40% 0px -55% 0px' }
      );
      sections.forEach(section => observer.observe(section));
    }
  }
}

// Gallery lightbox
const hasLightboxTargets = Boolean(document.querySelector('.grid'));
if (hasLightboxTargets) {
  const lightbox = document.createElement('div');
  lightbox.className = 'lightbox';
  lightbox.setAttribute('role', 'dialog');
  lightbox.setAttribute('aria-label', 'Photo viewer');
  lightbox.setAttribute('aria-hidden', 'true');
  lightbox.innerHTML = `
    <button class="lightbox-close" type="button" aria-label="Close">×</button>
    <button class="lightbox-info" type="button" aria-label="Photo details"
      aria-controls="lightbox-photo-details" aria-expanded="false" hidden>ⓘ</button>
    <button class="lightbox-prev" aria-label="Previous">&lt;</button>
    <div class="lightbox-swipe">
      <div class="lightbox-track">
        <img class="lightbox-photo-current" alt="Gallery image" draggable="false" />
      </div>
    </div>
    <div class="lightbox-counter"><span class="current"></span> / <span class="total"></span></div>
    <div id="lightbox-photo-details" class="lightbox-caption" aria-live="polite"></div>
    <button class="lightbox-next" aria-label="Next">&gt;</button>
  `;
  document.body.appendChild(lightbox);

  const swipeSurface = lightbox.querySelector('.lightbox-swipe');
  const track = lightbox.querySelector('.lightbox-track');
  let lightboxImg = track.querySelector('img');
  const lightboxCaption = lightbox.querySelector('.lightbox-caption');
  const lightboxCurrent = lightbox.querySelector('.lightbox-counter .current');
  const lightboxTotal = lightbox.querySelector('.lightbox-counter .total');
  const closeBtn = lightbox.querySelector('.lightbox-close');
  const prevBtn = lightbox.querySelector('.lightbox-prev');
  const nextBtn = lightbox.querySelector('.lightbox-next');
  const infoBtn = lightbox.querySelector('.lightbox-info');
  const phoneViewer = window.matchMedia(
    '(max-width: 700px), (max-height: 500px) and (orientation: landscape) and (pointer: coarse)'
  );
  let previousFocus = null;

  function setDetailsOpen(open) {
    lightbox.classList.toggle('show-details', open);
    infoBtn.setAttribute('aria-expanded', String(open));
  }
  let currentIndex = 0;
  let galleryImages = [];

  const getLightboxImages = () =>
    Array.from(document.querySelectorAll('.grid img, .exif-matches-grid img'));

  const getCaptionForImage = target => {
    if (!target) return '';
    const datasetCaption = target.getAttribute('data-caption') || '';
    if (datasetCaption.trim()) return datasetCaption.trim();
    const figure = target.closest('figure');
    if (figure) {
      const loc = figure.querySelector('.gallery-caption .cap-loc');
      if (loc && loc.textContent.trim()) {
        return loc.textContent.trim();
      }
    }
    const captionsByKey = window.galleryCaptionsByKey || {};
    const fullSrc = target.getAttribute('data-full') || target.getAttribute('src');
    const key = normalizeImagePath(fullSrc);
    return captionsByKey[key] || '';
  };

  const pad = (value, total) => String(value).padStart(String(total).length, '0');

  function setSlideSource(slide, target) {
    const src = getImageSrcKey(target);
    const srcset = target.dataset.viewSrcset || '';
    if (slide.getAttribute('src') === src && (slide.getAttribute('srcset') || '') === srcset) {
      return false;
    }
    if (srcset) {
      // Match the uncropped photo, not the black bars around it.
      const aspect = Number(target.getAttribute('width')) / Number(target.getAttribute('height'));
      const heightWidth = Number.isFinite(aspect) && aspect > 0 ? aspect : 1.5;
      const mobile = `min(100vw, ${(heightWidth * 100).toFixed(2)}vh)`;
      const desktop = maxHeight => `min(92vw, ${(heightWidth * maxHeight).toFixed(2)}vh)`;
      slide.sizes = `(max-width: 700px) ${mobile}, ` +
        `(max-height: 500px) and (orientation: landscape) and (pointer: coarse) ${mobile}, ` +
        `(max-height: 500px) ${desktop(68)}, ${desktop(82)}`;
      slide.srcset = srcset;
    } else {
      slide.removeAttribute('srcset');
      slide.removeAttribute('sizes');
    }
    slide.src = src;
    return true;
  }

  const setLightboxContent = target => {
    if (setSlideSource(lightboxImg, target)) photoReady.delete(lightboxImg);
    lightboxImg.alt = target.getAttribute('alt') || 'Gallery image';

    const captionText = getCaptionForImage(target);
    const exifLabel = formatExposureData(getExifForImage(target));
    lightboxCaption.innerHTML = '';
    lightboxCaption.appendChild(buildFieldLog(captionText, exifLabel));
    const hasDetails = Boolean(captionText || exifLabel);
    lightboxCaption.classList.toggle('is-empty', !hasDetails);
    if (!hasDetails && document.activeElement === infoBtn) closeBtn.focus({ preventScroll: true });
    infoBtn.hidden = !hasDetails;
    if (!hasDetails) setDetailsOpen(false);

    lightboxCurrent.textContent = pad(currentIndex + 1, galleryImages.length);
    lightboxTotal.textContent = galleryImages.length;
  };

  function openLightbox(index, images) {
    galleryImages = images || getLightboxImages();
    if (galleryImages.length === 0) return;
    currentIndex = index;
    setLightboxContent(galleryImages[currentIndex]);
    lightbox.classList.add('is-open');
    lightbox.setAttribute('aria-hidden', 'false');
    document.body.classList.add('no-scroll', 'lightbox-open');
    setDetailsOpen(false);
    if (phoneViewer.matches) {
      previousFocus = document.activeElement;
      document.documentElement.classList.add('phone-lightbox-open');
      lightbox.setAttribute('aria-modal', 'true');
      closeBtn.focus({ preventScroll: true });
      prepareNeighbours();
    }
  }

  function closeLightbox() {
    lightbox.classList.remove('is-open');
    document.body.classList.remove('no-scroll', 'lightbox-open');
    document.documentElement.classList.remove('phone-lightbox-open');
    if (lightbox.hasAttribute('aria-modal')) {
      lightbox.removeAttribute('aria-modal');
      if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
      if (lightbox.contains(document.activeElement)) document.activeElement.blur();
    }
    lightbox.setAttribute('aria-hidden', 'true');
    setDetailsOpen(false);
    resetTouch();
    cancelSwipe();
    for (const slide of [previousPhoto, nextPhoto]) {
      if (!slide) continue;
      slide.removeAttribute('srcset');
      slide.removeAttribute('sizes');
      slide.removeAttribute('src');
      photoReady.delete(slide);
    }
    previousFocus = null;
  }

  function stepLightbox(delta) {
    if (galleryImages.length === 0) return;
    cancelSwipe();
    updateLightboxIndex(delta);
  }

  function wrapIndex(index) {
    return (index + galleryImages.length) % galleryImages.length;
  }

  function updateLightboxIndex(delta) {
    currentIndex = wrapIndex(currentIndex + delta);
    setLightboxContent(galleryImages[currentIndex]);
    if (phoneViewer.matches) prepareNeighbours();
  }

  const getImageSrcKey = img => {
    if (!img) return '';
    return img.getAttribute('data-full') || img.getAttribute('src') || '';
  };

  document.addEventListener(
    'click',
    event => {
      if (event.target.closest('.lightbox')) return;
      const imgTarget =
        event.target.closest('.grid img, .exif-matches-grid img') ||
        (event.target.closest('.gallery-media')
          ? event.target.closest('.gallery-media').querySelector('img')
          : null);
      if (!imgTarget) return;
      if (!imgTarget.closest('.grid') && !imgTarget.closest('.exif-matches-grid')) return;
      const images = getLightboxImages();
      let index = images.indexOf(imgTarget);
      if (index === -1) {
        const targetKey = getImageSrcKey(imgTarget);
        if (targetKey) {
          index = images.findIndex(img => getImageSrcKey(img) === targetKey);
        }
      }
      if (index === -1) {
        openLightbox(0, [imgTarget]);
        return;
      }
      openLightbox(index, images);
    },
    true
  );

  closeBtn.addEventListener('click', closeLightbox);
  infoBtn.addEventListener('click', () => {
    setDetailsOpen(infoBtn.getAttribute('aria-expanded') !== 'true');
  });
  prevBtn.addEventListener('click', () => stepLightbox(-1));
  nextBtn.addEventListener('click', () => stepLightbox(1));

  let previousPhoto;
  let nextPhoto;
  let swipe = null;
  let dragOffset = 0;
  let settlingWidth = 0;
  let swipeGeneration = 0;
  let slideAnimation;
  let dragFrame = 0;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const photoReady = new WeakMap();

  function positionPhoto(slide, position) {
    slide.className = 'lightbox-photo-' + position;
    if (position === 'current') slide.removeAttribute('aria-hidden');
    else {
      slide.alt = '';
      slide.setAttribute('aria-hidden', 'true');
    }
  }

  function preloadPhoto(slide, index) {
    if (!setSlideSource(slide, galleryImages[wrapIndex(index)])) return;
    // Decode the chosen size before bringing the adjacent photograph into view.
    const state = { ready: false };
    state.decoded = slide.decode().then(() => (state.ready = true), () => false);
    photoReady.set(slide, state);
  }

  function isSlideReady(slide) {
    return photoReady.get(slide)?.ready ?? Boolean(slide?.complete && slide.naturalWidth);
  }

  function prepareNeighbours() {
    if (galleryImages.length < 2) return;
    if (!previousPhoto) {
      previousPhoto = new Image();
      nextPhoto = new Image();
      positionPhoto(previousPhoto, 'previous');
      positionPhoto(nextPhoto, 'next');
      track.append(previousPhoto, nextPhoto);
    }
    preloadPhoto(previousPhoto, currentIndex - 1);
    preloadPhoto(nextPhoto, currentIndex + 1);
  }

  const translate = offset => `translate3d(${offset}px, 0, 0)`;

  function cancelSwipe() {
    swipeGeneration++;
    slideAnimation?.cancel();
    slideAnimation = null;
    cancelAnimationFrame(dragFrame);
    dragFrame = 0;
    track.style.transform = '';
    dragOffset = 0;
    swipe = null;
    settlingWidth = 0;
  }

  function settleSwipe(direction, width) {
    swipe = null;
    settlingWidth = width;
    cancelAnimationFrame(dragFrame);
    dragFrame = 0;
    if (!reducedMotion.matches) track.style.transform = translate(dragOffset);
    const generation = ++swipeGeneration;
    const incoming = direction < 0 ? previousPhoto : nextPhoto;

    function finish(delta) {
      if (generation !== swipeGeneration) return;
      if (delta) {
        const outgoing = lightboxImg;
        lightboxImg = incoming;
        if (delta > 0) {
          nextPhoto = previousPhoto;
          previousPhoto = outgoing;
        } else {
          previousPhoto = nextPhoto;
          nextPhoto = outgoing;
        }
        positionPhoto(previousPhoto, 'previous');
        positionPhoto(nextPhoto, 'next');
        positionPhoto(lightboxImg, 'current');
        updateLightboxIndex(delta);
      }
      cancelSwipe();
    }

    function animate(delta) {
      if (generation !== swipeGeneration) return;
      if (reducedMotion.matches || !track.animate || (!delta && !dragOffset)) {
        finish(delta);
        return;
      }
      slideAnimation = track.animate(
        [{ transform: translate(dragOffset) }, { transform: translate(-delta * width) }],
        { duration: delta ? 220 : 160, easing: 'cubic-bezier(.22,.72,.28,1)', fill: 'forwards' }
      );
      slideAnimation.finished.then(() => finish(delta), () => {});
    }

    if (!direction || isSlideReady(incoming)) {
      animate(direction);
    } else {
      // Leave the current photo in view rather than sliding to an empty frame.
      let timeout;
      Promise.race([photoReady.get(incoming)?.decoded, new Promise(resolve => {
        timeout = setTimeout(() => resolve(false), 500);
      })]).then(ready => {
        clearTimeout(timeout);
        animate(ready ? direction : 0);
      });
    }
  }

  function onPhoneTouchStart(event) {
    if (!phoneViewer.matches || !lightbox.classList.contains('is-open') ||
        settlingWidth || galleryImages.length < 2) return;
    if (event.touches.length !== 1 || window.visualViewport?.scale > 1.01) {
      cancelSwipe();
      return;
    }
    const touch = event.touches[0];
    swipe = {
      id: touch.identifier, x: touch.clientX, y: touch.clientY,
      width: swipeSurface.clientWidth, axis: null, started: event.timeStamp
    };
  }

  function onPhoneTouchMove(event) {
    if (!swipe) return;
    if (event.touches.length !== 1 || window.visualViewport?.scale > 1.01) {
      cancelSwipe();
      return;
    }
    const touch = event.touches[0];
    const dx = touch.clientX - swipe.x;
    const dy = touch.clientY - swipe.y;
    if (!swipe.axis && Math.max(Math.abs(dx), Math.abs(dy)) >= 8) {
      swipe.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (swipe.axis !== 'x' || reducedMotion.matches) return;
    const neighbour = dx < 0 ? nextPhoto : previousPhoto;
    const limit = isSlideReady(neighbour) ? swipe.width : 28;
    dragOffset = Math.max(-limit, Math.min(limit, dx));
    if (!dragFrame) {
      dragFrame = requestAnimationFrame(() => {
        dragFrame = 0;
        track.style.transform = translate(dragOffset);
      });
    }
  }

  function onPhoneTouchEnd(event) {
    if (!swipe) return;
    const touch = Array.from(event.changedTouches).find(point => point.identifier === swipe.id);
    if (!touch) return;
    const dx = touch.clientX - swipe.x;
    const dy = touch.clientY - swipe.y;
    const distance = Math.abs(dx);
    const fast = distance >= 25 && distance / Math.max(1, event.timeStamp - swipe.started) > 0.45;
    const horizontal = swipe.axis === 'x' || (swipe.axis === null && distance > Math.abs(dy));
    const advance = horizontal && (distance >= Math.min(68, swipe.width * 0.17) || fast);
    settleSwipe(advance ? (dx < 0 ? 1 : -1) : 0, swipe.width);
  }

  function onPhoneTouchCancel() {
    if (swipe) settleSwipe(0, swipe.width);
  }

  // Preserve the existing interactions on large touch-enabled screens.
  let desktopTouch = null;

  function resetTouch() {
    desktopTouch = null;
    lightboxImg.style.transition = '';
    lightboxImg.style.transform = '';
  }

  function onDesktopTouchStart(event) {
    if (phoneViewer.matches || event.target !== lightboxImg) return;
    resetTouch();
    if (event.touches.length !== 1) return;
    desktopTouch = event.touches[0];
    lightboxImg.style.transition = 'none';
  }

  function onDesktopTouchMove(event) {
    if (!desktopTouch) return;
    if (event.touches.length !== 1) return resetTouch();
    const dx = event.touches[0].clientX - desktopTouch.clientX;
    const dy = event.touches[0].clientY - desktopTouch.clientY;
    if (Math.abs(dx) > Math.abs(dy)) lightboxImg.style.transform = `translateX(${dx}px)`;
  }

  function onDesktopTouchEnd(event) {
    if (!desktopTouch) return;
    const dx = event.changedTouches[0].clientX - desktopTouch.clientX;
    const dy = event.changedTouches[0].clientY - desktopTouch.clientY;
    resetTouch();
    if (Math.abs(dx) > 50 && Math.abs(dy) < 40) stepLightbox(dx > 0 ? -1 : 1);
    else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) stepLightbox(1);
  }

  lightbox.addEventListener('click', event => {
    if (event.target === lightbox) {
      closeLightbox();
    }
  });

  document.addEventListener('keydown', event => {
    if (!lightbox.classList.contains('is-open')) return;
    if (event.key === 'Tab' && lightbox.hasAttribute('aria-modal')) {
      const controls = [closeBtn, infoBtn, prevBtn, nextBtn].filter(button => !button.hidden && button.offsetWidth);
      const first = controls[0];
      const last = controls[controls.length - 1];
      const active = document.activeElement;
      if (!controls.includes(active) || (event.shiftKey ? active === first : active === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus({ preventScroll: true });
      }
    }
    if (event.key === 'Escape') closeLightbox();
    if (event.key === 'ArrowLeft') stepLightbox(-1);
    if (event.key === 'ArrowRight') stepLightbox(1);
  });

  swipeSurface.addEventListener('touchstart', onPhoneTouchStart, { passive: true });
  swipeSurface.addEventListener('touchmove', onPhoneTouchMove, { passive: true });
  swipeSurface.addEventListener('touchend', onPhoneTouchEnd, { passive: true });
  swipeSurface.addEventListener('touchcancel', onPhoneTouchCancel);
  swipeSurface.addEventListener('touchstart', onDesktopTouchStart, { passive: true });
  swipeSurface.addEventListener('touchmove', onDesktopTouchMove, { passive: true });
  swipeSurface.addEventListener('touchend', onDesktopTouchEnd, { passive: true });
  swipeSurface.addEventListener('touchcancel', resetTouch);
  phoneViewer.addEventListener('change', () => {
    cancelSwipe();
    resetTouch();
    const mobileOpen = phoneViewer.matches && lightbox.classList.contains('is-open');
    document.documentElement.classList.toggle('phone-lightbox-open', mobileOpen);
    if (mobileOpen) {
      lightbox.setAttribute('aria-modal', 'true');
      prepareNeighbours();
    } else {
      lightbox.removeAttribute('aria-modal');
    }
  });
  window.addEventListener('resize', () => {
    // A URL bar changing the available height doesn't interrupt a swipe.
    const activeWidth = swipe?.width || settlingWidth;
    if (activeWidth && activeWidth !== swipeSurface.clientWidth) cancelSwipe();
  });

}
