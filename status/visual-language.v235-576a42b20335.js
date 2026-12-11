/**
 * Origin visual language, v235.
 *
 * Resolves a visual from meaning, purpose, theme and mode.
 * No network, no private content, no Pierloom imports.
 * Another Origin project can load this file and use the same contract.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) root.OriginVisualLanguage = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  'use strict';

  const VERSION = 'v235';
  const MODES = Object.freeze(['adaptive', 'icons', 'text']);
  const THEMES = Object.freeze(['light', 'dark']);
  const MAX_ASSET_BYTES = 200000;
  const BACKGROUNDS = Object.freeze({
    light: Object.freeze([255, 255, 255]),
    dark: Object.freeze([17, 26, 43]),
  });
  const PROMPTS = Object.freeze({
    'state.first-use:light': 'A small flat geometric diagram on a pure white background. No letters, no numbers, no words, no watermark, no people. Three simple outlined shapes in a horizontal row joined by one thin horizontal line: a browser window, a diamond, and a rounded square. Every stroke is exactly the blue #2D6CDF. Calm, minimal, generous margin, not a photograph, not 3D.',
    'state.first-use:dark': 'A small flat geometric diagram on a solid navy background #111A2B. No letters, no numbers, no words, no watermark, no people. Three simple outlined shapes in a horizontal row joined by one thin horizontal line: a browser window, a diamond, and a rounded square. Every stroke is exactly the blue #6AA6FF. Calm, minimal, generous margin, not a photograph, not 3D.',
    'state.unavailable:light': 'A small flat geometric icon on a pure white background. No letters, no numbers, no words, no watermark. A document rectangle with a folded top-right corner and one empty circle in the center, drawn only with the blue #2D6CDF. Minimal, calm, generous margin, not a photograph.',
    'state.unavailable:dark': 'A small flat geometric icon on a solid navy background #111A2B. No letters, no numbers, no words, no watermark. A document rectangle with a folded top-right corner and one empty circle in the center, drawn only with the blue #6AA6FF. Minimal, calm, generous margin, not a photograph.',
  });

  function sha256Hex(text) {
    if (typeof require !== 'function') return null;
    return require('node:crypto').createHash('sha256').update(text).digest('hex');
  }

  function promptRecord(meaning, theme) {
    const text = PROMPTS[meaning + ':' + theme];
    return Object.freeze({
      promptHash: sha256Hex(text),
      tool: 'GenerateImage 2026-12-10; sips PNG; eXIf removed',
      prompt: text,
    });
  }

  const REGISTRY = Object.freeze({
    'section.workspace': Object.freeze({ icon: 'activity', label: 'Workspace evidence', purposes: Object.freeze(['section']) }),
    'section.applications': Object.freeze({ icon: 'boxes', label: 'Applications', purposes: Object.freeze(['section']) }),
    'section.conflicts': Object.freeze({ icon: 'alert-triangle', label: 'Route conflicts', purposes: Object.freeze(['section']) }),
    'section.settings': Object.freeze({ icon: 'settings', label: 'Settings', purposes: Object.freeze(['section']) }),
    'attention.failing': Object.freeze({ icon: 'alert-octagon', label: 'Reported server error', purposes: Object.freeze(['card']) }),
    'attention.mixed': Object.freeze({ icon: 'git-compare', label: 'Mixed observation', purposes: Object.freeze(['card']) }),
    'attention.warning': Object.freeze({ icon: 'alert-triangle', label: 'Integration warning', purposes: Object.freeze(['card']) }),
    'attention.unknown': Object.freeze({ icon: 'help-circle', label: 'Unknown', purposes: Object.freeze(['card']) }),
    'attention.reported': Object.freeze({ icon: 'message-square', label: 'Reported client response', purposes: Object.freeze(['card']) }),
    'attention.ok-reported': Object.freeze({ icon: 'check-circle', label: 'Reported reachable', purposes: Object.freeze(['card']) }),
    'attention.transport': Object.freeze({ icon: 'unplug', label: 'Transport problem', purposes: Object.freeze(['card']) }),
    'attention.stale': Object.freeze({ icon: 'clock', label: 'Stale scan', purposes: Object.freeze(['card']) }),
    'role.mcp': Object.freeze({ icon: 'plug', label: 'MCP integration', purposes: Object.freeze(['navigation']) }),
    'role.api': Object.freeze({ icon: 'braces', label: 'API route', purposes: Object.freeze(['navigation']) }),
    'role.assets': Object.freeze({ icon: 'image', label: 'Asset route', purposes: Object.freeze(['navigation']) }),
    'role.discovery': Object.freeze({ icon: 'compass', label: 'Discovery route', purposes: Object.freeze(['navigation']) }),
    'role.route': Object.freeze({ icon: 'route', label: 'Route', purposes: Object.freeze(['navigation']) }),
    'nav.infrastructure': Object.freeze({ icon: 'server', label: 'Infrastructure', purposes: Object.freeze(['navigation']) }),
    'nav.ungrouped': Object.freeze({ icon: 'layers', label: 'Not grouped', purposes: Object.freeze(['navigation']) }),
    'nav.applications': Object.freeze({ icon: 'boxes', label: 'Applications', purposes: Object.freeze(['navigation']) }),
    'nav.technical': Object.freeze({ icon: 'route', label: 'Technical routes', purposes: Object.freeze(['navigation']) }),
    'state.first-use': Object.freeze({ icon: 'route', label: 'How a request reaches an application', purposes: Object.freeze(['state']) }),
    'state.empty': Object.freeze({ icon: 'search', label: 'No matching application', purposes: Object.freeze(['state']) }),
    'state.unavailable': Object.freeze({ icon: 'file-question', label: 'Report unavailable', purposes: Object.freeze(['state']) }),
    'path.browser': Object.freeze({ icon: 'monitor', label: 'Browser or tunnel', purposes: Object.freeze(['transition']) }),
    'path.route': Object.freeze({ icon: 'route', label: 'Pierloom route', purposes: Object.freeze(['transition']) }),
    'path.application': Object.freeze({ icon: 'box', label: 'Application', purposes: Object.freeze(['transition']) }),
    'control.listen': Object.freeze({ icon: 'volume-2', label: 'Listen', purposes: Object.freeze(['control']) }),
    'control.evidence': Object.freeze({ icon: 'list', label: 'View evidence', purposes: Object.freeze(['control']) }),
  });

  function variant(file, sha256, theme) {
    const record = promptRecord(arguments[3], theme);
    return Object.freeze({
      file: file,
      sha256: sha256,
      background: BACKGROUNDS[theme],
      promptHash: record.promptHash,
      tool: record.tool,
    });
  }

  const ILLUSTRATIONS = Object.freeze({
    'state.first-use': Object.freeze({
      addsInformation: true,
      reason: 'The drawing shows browser, route and application in that order. One icon cannot show the order.',
      alt: 'A request goes from a browser, through the Pierloom route, to the application. This diagram is not a live measurement.',
      fallback: 'route',
      variants: Object.freeze({
        light: variant('visuals/first-use-light.v233-df164e26826b.png', 'df164e26826be09359fb242ec70910221e9141ff6786bf46ff59be99d43277a8', 'light', 'state.first-use'),
        dark: variant('visuals/first-use-dark.v233-c8852196ad3e.png', 'c8852196ad3e9feffce6e5943c34c689ba60af801917295eef3449ef7448b0df', 'dark', 'state.first-use'),
      }),
    }),
    'state.unavailable': Object.freeze({
      addsInformation: true,
      reason: 'The drawing shows a report page with an empty status, which is different from a missing application.',
      alt: 'The last scan report is unavailable. The empty mark is not an application count.',
      fallback: 'file-question',
      variants: Object.freeze({
        light: variant('visuals/unavailable-light.v233-f3b6936265d1.png', 'f3b6936265d1d2f67b4f11bf220629aadafde95b15039eb84b1f9646f86f0182', 'light', 'state.unavailable'),
        dark: variant('visuals/unavailable-dark.v233-418dc65d1255.png', '418dc65d125502390bb3ffc6d67b92a4ab696cdc1e3618e8702af3bd958fe24c', 'dark', 'state.unavailable'),
      }),
    }),
    'state.empty': Object.freeze({
      addsInformation: false,
      reason: 'A search miss is already a sentence. A picture would not add a fact.',
      alt: '',
      fallback: 'search',
      variants: Object.freeze({}),
    }),
  });

  const cache = new Map();

  function clearCache() {
    cache.clear();
  }

  function normalizeMode(mode) {
    return MODES.includes(mode) ? mode : 'text';
  }

  function normalizeTheme(theme) {
    return theme === 'light' ? 'light' : 'dark';
  }

  function resolveVisual(meaning, purpose, theme, mode, options) {
    const safeTheme = normalizeTheme(theme);
    const safeMode = normalizeMode(mode);
    const forced = Boolean(options && options.forcedColors);
    const key = [meaning, purpose, safeTheme, safeMode, forced ? '1' : '0'].join('\0');
    if (cache.has(key)) return cache.get(key);
    const entry = REGISTRY[meaning];
    let result;
    if (!entry || (purpose && !entry.purposes.includes(purpose))) {
      result = { kind: 'text', label: '', reason: 'unknown-meaning' };
    } else if (safeMode === 'text') {
      result = { kind: 'text', label: entry.label, reason: 'text-mode' };
    } else {
      const illustration = ILLUSTRATIONS[meaning];
      const chosen = illustration && illustration.variants[safeTheme];
      if (safeMode === 'adaptive' && !forced && illustration && illustration.addsInformation && chosen) {
        result = {
          kind: 'illustration',
          file: chosen.file,
          sha256: chosen.sha256,
          alt: illustration.alt,
          icon: entry.icon,
          label: entry.label,
          reason: 'adaptive',
        };
      } else {
        result = {
          kind: 'icon',
          icon: entry.icon,
          label: entry.label,
          reason: forced ? 'forced-colors' : (safeMode === 'icons' ? 'icons-mode' : 'no-illustration'),
        };
      }
    }
    const frozen = Object.freeze(result);
    cache.set(key, frozen);
    return frozen;
  }

  function meaningForAttention(attention, disposition) {
    if (disposition === 'transport') return 'attention.transport';
    const key = 'attention.' + attention;
    return REGISTRY[key] ? key : 'attention.unknown';
  }

  function meaningForRole(route) {
    const path = String(route || '').toLowerCase();
    if (/(^|\/)mcp\/?$/.test(path)) return 'role.mcp';
    if (path.startsWith('/.well-known/') || path === '/.well-known') return 'role.discovery';
    if (/(^|\/)api(\/|$)/.test(path)) return 'role.api';
    if (/(^|\/)(assets|static)(\/|$)/.test(path)) return 'role.assets';
    return 'role.route';
  }

  function readingOf(signal) {
    if (!signal || typeof signal !== 'object') return 'not recorded';
    if (signal.kind === 'http' && Number.isInteger(signal.status)) return String(signal.status);
    if (signal.kind === 'transport_error') return 'transport problem';
    return 'unmeasured';
  }

  function evidenceSteps(card, options) {
    const source = card && typeof card === 'object' ? card : {};
    const signals = source.signals && typeof source.signals === 'object' ? source.signals : {};
    const advanced = Boolean(options && options.detailLevel === 'advanced');
    const route = typeof source.route === 'string' && source.route ? source.route : 'route not recorded';
    const upstream = advanced && options && typeof options.upstream === 'string' && options.upstream
      ? ' · upstream ' + options.upstream
      : '';
    return Object.freeze([
      Object.freeze({ meaning: 'path.browser', name: 'Browser or tunnel', reading: readingOf(signals.ngrok || signals.tunnel) }),
      Object.freeze({ meaning: 'path.route', name: 'Pierloom route', reading: route + upstream }),
      Object.freeze({ meaning: 'path.application', name: 'Application', reading: readingOf(signals['local-proxy']) }),
    ]);
  }

  function evidenceSentence(steps) {
    return steps.map((step) => step.name + ' ' + step.reading).join('. ') + '. Last scan only; not live health.';
  }

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (const value of bytes) c = CRC_TABLE[(c ^ value) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function pngChunks(buffer) {
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (!Buffer.isBuffer(buffer) || buffer.length < 8 || !buffer.subarray(0, 8).equals(signature)) {
      return { ok: false, reason: 'signature' };
    }
    const chunks = [];
    let offset = 8;
    while (offset + 12 <= buffer.length) {
      const length = buffer.readUInt32BE(offset);
      if (length > buffer.length || offset + 12 + length > buffer.length) return { ok: false, reason: 'truncated' };
      const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
      const data = buffer.subarray(offset + 8, offset + 8 + length);
      const recorded = buffer.readUInt32BE(offset + 8 + length);
      const expect = crc32(Buffer.concat([buffer.subarray(offset + 4, offset + 8), data]));
      if (recorded !== expect) return { ok: false, reason: 'crc' };
      chunks.push({ type, data });
      offset += 12 + length;
      if (type === 'IEND') return { ok: true, chunks };
    }
    return { ok: false, reason: 'truncated' };
  }

  function paeth(left, up, corner) {
    const estimate = left + up - corner;
    const leftDistance = Math.abs(estimate - left);
    const upDistance = Math.abs(estimate - up);
    const cornerDistance = Math.abs(estimate - corner);
    if (leftDistance <= upDistance && leftDistance <= cornerDistance) return left;
    return upDistance <= cornerDistance ? up : corner;
  }

  function decodePng(buffer) {
    const parsed = pngChunks(buffer);
    if (!parsed.ok) return parsed;
    const forbidden = parsed.chunks.find((chunk) => chunk.type === 'tEXt' || chunk.type === 'iTXt' || chunk.type === 'zTXt' || chunk.type === 'eXIf');
    if (forbidden) return { ok: false, reason: 'metadata' };
    const header = parsed.chunks.find((chunk) => chunk.type === 'IHDR');
    if (!header || header.data.length < 13) return { ok: false, reason: 'ihdr' };
    const width = header.data.readUInt32BE(0);
    const height = header.data.readUInt32BE(4);
    const depth = header.data[8];
    const color = header.data[9];
    const interlace = header.data[12];
    if (depth !== 8 || interlace !== 0 || (color !== 2 && color !== 6)) return { ok: false, reason: 'format' };
    if (width < 64 || width > 800 || height < 64 || height > 800) return { ok: false, reason: 'dimensions' };
    const channels = color === 6 ? 4 : 3;
    const raw = require('node:zlib').inflateSync(Buffer.concat(parsed.chunks.filter((chunk) => chunk.type === 'IDAT').map((chunk) => chunk.data)));
    const rowBytes = width * channels;
    const pixels = Buffer.alloc(height * rowBytes);
    let source = 0;
    for (let y = 0; y < height; y += 1) {
      const filter = raw[source];
      source += 1;
      const dest = y * rowBytes;
      for (let x = 0; x < rowBytes; x += 1) {
        const value = raw[source];
        source += 1;
        const left = x >= channels ? pixels[dest + x - channels] : 0;
        const up = y ? pixels[dest - rowBytes + x] : 0;
        const corner = x >= channels && y ? pixels[dest - rowBytes + x - channels] : 0;
        let next = value;
        if (filter === 1) next = (value + left) & 255;
        else if (filter === 2) next = (value + up) & 255;
        else if (filter === 3) next = (value + ((left + up) >> 1)) & 255;
        else if (filter === 4) next = (value + paeth(left, up, corner)) & 255;
        else if (filter !== 0) return { ok: false, reason: 'filter' };
        pixels[dest + x] = next;
      }
    }
    return { ok: true, width, height, channels, pixels };
  }

  function channel(value) {
    const scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  }

  function luminance(red, green, blue) {
    return (0.2126 * channel(red)) + (0.7152 * channel(green)) + (0.0722 * channel(blue));
  }

  function contrastRatio(first, second) {
    const lighter = Math.max(first, second);
    const darker = Math.min(first, second);
    return (lighter + 0.05) / (darker + 0.05);
  }

  function validateAsset(buffer, spec) {
    if (!Buffer.isBuffer(buffer)) return { ok: false, reason: 'bytes' };
    if (buffer.length > MAX_ASSET_BYTES) return { ok: false, reason: 'size' };
    if (!spec || typeof spec.sha256 !== 'string' || spec.sha256.length !== 64) return { ok: false, reason: 'hash' };
    const actual = require('node:crypto').createHash('sha256').update(buffer).digest('hex');
    if (actual !== spec.sha256) return { ok: false, reason: 'hash' };
    if (typeof spec.alt !== 'string' || !spec.alt.trim() || typeof spec.fallback !== 'string' || !spec.fallback) {
      return { ok: false, reason: 'alt' };
    }
    const image = decodePng(buffer);
    if (!image.ok) return image;
    const background = spec.background;
    if (!Array.isArray(background) || background.length !== 3) return { ok: false, reason: 'background' };
    const counts = new Map();
    let foreground = 0;
    let foregroundLuminance = 0;
    const samples = (image.width * image.height);
    for (let index = 0; index < image.pixels.length; index += image.channels) {
      const red = image.pixels[index];
      const green = image.pixels[index + 1];
      const blue = image.pixels[index + 2];
      const alpha = image.channels === 4 ? image.pixels[index + 3] : 255;
      if (alpha < 128) continue;
      const key = ((red >> 4) << 8) | ((green >> 4) << 4) | (blue >> 4);
      counts.set(key, (counts.get(key) || 0) + 1);
      const ratio = contrastRatio(luminance(red, green, blue), luminance(background[0], background[1], background[2]));
      if (ratio >= 2) {
        foreground += 1;
        foregroundLuminance += luminance(red, green, blue);
      }
    }
    let dominant = 0;
    let dominantCount = 0;
    for (const [key, count] of counts) {
      if (count > dominantCount) {
        dominant = key;
        dominantCount = count;
      }
    }
    const dominantColor = [(dominant >> 8) << 4, ((dominant >> 4) & 15) << 4, (dominant & 15) << 4];
    const delta = Math.max(
      Math.abs(dominantColor[0] - background[0]),
      Math.abs(dominantColor[1] - background[1]),
      Math.abs(dominantColor[2] - background[2]),
    );
    if (delta > 40) return { ok: false, reason: 'theme', delta };
    const share = foreground / samples;
    if (share < 0.008) return { ok: false, reason: 'information', share };
    const ratio = contrastRatio(foregroundLuminance / foreground, luminance(background[0], background[1], background[2]));
    if (ratio < 3) return { ok: false, reason: 'contrast', ratio };
    return { ok: true, contrast: ratio, foreground: share, delta };
  }

  function replaceWithIcon(image, resolution, size) {
    if (!image.parentNode) return;
    const icon = document.createElement('i');
    icon.setAttribute('data-lucide', resolution.icon);
    icon.setAttribute('stroke-width', '2.5');
    icon.setAttribute('aria-hidden', 'true');
    icon.style.width = size + 'px';
    icon.style.height = size + 'px';
    image.replaceWith(icon);
    if (globalThis.lucide && typeof globalThis.lucide.createIcons === 'function') globalThis.lucide.createIcons();
  }

  function verifyIllustration(image, resolution, size) {
    if (!globalThis.crypto || !globalThis.crypto.subtle || typeof globalThis.fetch !== 'function') return;
    globalThis.fetch(image.src).then((response) => response.arrayBuffer()).then((bytes) => {
      return globalThis.crypto.subtle.digest('SHA-256', bytes);
    }).then((digest) => {
      const hex = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
      if (hex !== resolution.sha256) replaceWithIcon(image, resolution, size);
    }).catch(() => {});
  }

  function createMark(resolution, options) {
    if (typeof document === 'undefined') return null;
    if (!resolution || resolution.kind === 'text') return null;
    const size = options && Number.isInteger(options.size) ? options.size : 16;
    if (resolution.kind === 'illustration') {
      const image = document.createElement('img');
      image.className = 'visual-state';
      image.src = '/status/' + resolution.file;
      image.alt = resolution.alt || '';
      image.dataset.expectedSha256 = resolution.sha256;
      if (options && options.meaning) image.dataset.meaning = options.meaning;
      image.addEventListener('error', () => replaceWithIcon(image, resolution, size));
      image.addEventListener('load', () => verifyIllustration(image, resolution, size));
      return image;
    }
    const icon = document.createElement('i');
    icon.setAttribute('data-lucide', resolution.icon);
    icon.setAttribute('stroke-width', '2.5');
    icon.setAttribute('aria-hidden', 'true');
    icon.style.width = size + 'px';
    icon.style.height = size + 'px';
    return icon;
  }


  const EXPRESSION_SCHEMA = Object.freeze({
    iconography: Object.freeze(['adaptive', 'icons', 'text']),
    inlineWords: Object.freeze(['on', 'off']),
    depth: Object.freeze(['brief', 'standard', 'guided']),
    density: Object.freeze(['comfortable', 'compact']),
    layout: Object.freeze(['grid', 'column']),
  });
  const EXPRESSION_DEFAULTS = Object.freeze({
    iconography: 'adaptive',
    inlineWords: 'off',
    depth: 'standard',
    density: 'comfortable',
    layout: 'grid',
  });
  const THEME_DEFAULTS = Object.freeze({
    light: EXPRESSION_DEFAULTS,
    dark: EXPRESSION_DEFAULTS,
  });
  const EXPLANATIONS = Object.freeze({
    'attention.failing': 'A reported server error means the last scan reached the application and it answered with an error. This is not a live check.',
    'attention.mixed': 'A mixed observation means the last scan did not record the same kind of answer on every route of this application.',
    'attention.warning': 'An integration warning means a route answered, and the last scan recorded something to check before relying on it.',
    'attention.unknown': 'Unknown means the last scan did not record a usable answer for this application. Nothing new was measured.',
    'attention.reported': 'A reported client response means the last scan reached the application and recorded the answer it returned.',
    'attention.ok-reported': 'Reported reachable means the last scan reached this application and recorded a successful answer.',
    'attention.transport': 'A transport problem means the last scan could not finish the connection. The application itself was not measured.',
    'attention.stale': 'A stale scan means this reading is older than the latest report. It is not a new or live check.',
    'state.first-use': 'No owned application was recorded in the last scan. This does not measure that nothing is configured.',
    'state.empty': 'No application or route matched that search. The recorded inventory itself is unchanged.',
    'state.unavailable': 'The last scan report could not be read. Nothing was changed, and this is not live health.',
  });
  const INLINE_TERMS = Object.freeze([
    Object.freeze({ term: 'last scan', meaning: 'section.workspace' }),
    Object.freeze({ term: 'application', meaning: 'nav.applications' }),
    Object.freeze({ term: 'upstream', meaning: 'path.application' }),
    Object.freeze({ term: 'tunnel', meaning: 'path.browser' }),
    Object.freeze({ term: 'route', meaning: 'role.route' }),
    Object.freeze({ term: 'MCP', meaning: 'role.mcp' }),
  ]);

  function normalizeExplicit(raw) {
    const explicit = {};
    if (!raw || typeof raw !== 'object') return explicit;
    for (const key of Object.keys(EXPRESSION_SCHEMA)) {
      const value = raw[key];
      if (typeof value === 'string' && EXPRESSION_SCHEMA[key].includes(value)) explicit[key] = value;
    }
    return explicit;
  }

  function consentAllows(consent) {
    return Boolean(
      consent
      && consent.source === 'vites'
      && consent.scope === 'expression'
      && typeof consent.receipt === 'string'
      && consent.receipt.trim().length > 0
    );
  }

  const CONTEXTS = Object.freeze(['navigation', 'discovery', 'explanation']);
  const CONTEXT_STRATEGIES = Object.freeze({
    navigation: Object.freeze({ iconography: 'icons', inlineWords: 'off', depth: 'brief' }),
    discovery: Object.freeze({ iconography: 'adaptive', depth: 'guided' }),
    explanation: Object.freeze({ inlineWords: 'on', depth: 'standard' }),
  });
  const SUGGESTION_BASES = Object.freeze(['content', 'platform', 'feedback', 'vites']);
  const SUGGESTION_RULES = Object.freeze([
    Object.freeze({
      id: 'content:navigation:depth:brief',
      basis: 'content',
      context: 'navigation',
      key: 'depth',
      value: 'brief',
      reason: 'Routine navigation stays brief so the page stays quiet.',
    }),
    Object.freeze({
      id: 'content:discovery:depth:guided',
      basis: 'content',
      context: 'discovery',
      key: 'depth',
      value: 'guided',
      reason: 'A first look has more to explain than a routine page.',
    }),
    Object.freeze({
      id: 'content:explanation:depth:guided',
      basis: 'content',
      context: 'explanation',
      key: 'depth',
      value: 'guided',
      reason: 'A complex explanation can take one more sentence.',
    }),
    Object.freeze({
      id: 'content:explanation:inlineWords:on',
      basis: 'content',
      context: 'explanation',
      key: 'inlineWords',
      value: 'on',
      reason: 'An explanation can show the word it is talking about.',
    }),
    Object.freeze({
      id: 'platform:contrast:iconography:text',
      basis: 'platform',
      context: '',
      key: 'iconography',
      value: 'text',
      reason: 'Your display asked for stronger contrast, so pictures stay off.',
      applies(input) {
        return Boolean(input.platform && (input.platform.forcedColors || input.platform.moreContrast));
      },
    }),
    Object.freeze({
      id: 'platform:motion:iconography:icons',
      basis: 'platform',
      context: '',
      key: 'iconography',
      value: 'icons',
      reason: 'Your display asked for less motion, so moving pictures stay off.',
      applies(input, resolved) {
        return Boolean(input.platform && input.platform.reducedMotion && resolved.values.iconography === 'adaptive');
      },
    }),
    Object.freeze({
      id: 'feedback:explanation:depth:guided',
      basis: 'feedback',
      context: 'explanation',
      key: 'depth',
      value: 'guided',
      reason: 'You marked an explanation hard to follow.',
      applies(input) {
        const counts = input.feedback && input.feedback.explanation;
        return Boolean(counts && counts.hard >= 1);
      },
    }),
  ]);

  function normalizeContexts(raw) {
    const contexts = {};
    if (!raw || typeof raw !== 'object') return contexts;
    for (const context of CONTEXTS) {
      const values = normalizeExplicit(raw[context]);
      if (Object.keys(values).length) contexts[context] = values;
    }
    return contexts;
  }

  function normalizeDismissed(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const dismissed = [];
    for (const item of raw) {
      if (!item || typeof item.id !== 'string' || item.id.trim() === '') continue;
      if (!SUGGESTION_BASES.includes(item.basis)) continue;
      const token = item.id + '\n' + item.basis;
      if (seen.has(token)) continue;
      seen.add(token);
      dismissed.push({ id: item.id, basis: item.basis });
    }
    return dismissed;
  }

  function normalizeFeedback(raw) {
    const feedback = {};
    if (!raw || typeof raw !== 'object') return feedback;
    for (const context of CONTEXTS) {
      const counts = raw[context];
      if (!counts || typeof counts !== 'object') continue;
      const clear = Number.isInteger(counts.clear) && counts.clear > 0 ? counts.clear : 0;
      const hard = Number.isInteger(counts.hard) && counts.hard > 0 ? counts.hard : 0;
      if (!clear && !hard) continue;
      feedback[context] = { clear, hard };
    }
    return feedback;
  }

  function emptyRecord(explicit) {
    return {
      version: 2,
      explicit: explicit || {},
      contexts: {},
      dismissed: [],
      feedback: {},
    };
  }

  function resolveExpression(input) {
    const source = input && typeof input === 'object' ? input : {};
    const theme = source.theme === 'light' ? 'light' : 'dark';
    const defaults = Object.assign({}, EXPRESSION_DEFAULTS);
    if (source.defaults && typeof source.defaults === 'object') Object.assign(defaults, normalizeExplicit(source.defaults));
    else Object.assign(defaults, THEME_DEFAULTS[theme]);
    const explicit = normalizeExplicit(source.explicit);
    const contexts = normalizeContexts(source.contexts);
    const context = CONTEXTS.includes(source.context) ? source.context : '';
    const contextual = context ? normalizeExplicit(contexts[context]) : {};
    const strategy = context && CONTEXT_STRATEGIES[context] ? CONTEXT_STRATEGIES[context] : {};
    const inferred = normalizeExplicit(source.inferred);
    const allowed = consentAllows(source.consent);
    const ignored = [];
    for (const key of Object.keys(inferred)) {
      ignored.push(Object.freeze({ key, reason: allowed ? 'suggestion-only' : 'consent-required' }));
    }
    const trial = source.trial && typeof source.trial === 'object' ? source.trial : null;
    const trialKey = trial && typeof trial.key === 'string' ? trial.key : '';
    const trialApplies = Boolean(
      trial
      && context
      && trial.context === context
      && EXPRESSION_SCHEMA[trialKey]
      && EXPRESSION_SCHEMA[trialKey].includes(trial.value)
    );
    const values = {};
    const sources = {};
    for (const key of Object.keys(EXPRESSION_SCHEMA)) {
      if (trialApplies && trialKey === key) {
        values[key] = trial.value;
        sources[key] = 'trial';
      } else if (Object.prototype.hasOwnProperty.call(contextual, key)) {
        values[key] = contextual[key];
        sources[key] = 'explicit-context';
      } else if (Object.prototype.hasOwnProperty.call(explicit, key)) {
        values[key] = explicit[key];
        sources[key] = 'explicit';
      } else if (Object.prototype.hasOwnProperty.call(strategy, key)) {
        values[key] = strategy[key];
        sources[key] = 'context-default';
      } else {
        values[key] = defaults[key];
        sources[key] = 'theme-default';
      }
    }
    return Object.freeze({
      values: Object.freeze(values),
      sources: Object.freeze(sources),
      ignored: Object.freeze(ignored),
    });
  }

  function migrateStored(prefs) {
    const stored = prefs && typeof prefs === 'object' ? prefs : {};
    const record = stored.expression;
    if (record && record.version === 2) {
      return {
        version: 2,
        explicit: normalizeExplicit(record.explicit),
        contexts: normalizeContexts(record.contexts),
        dismissed: normalizeDismissed(record.dismissed),
        feedback: normalizeFeedback(record.feedback),
      };
    }
    if (record && record.version === 1) return emptyRecord(normalizeExplicit(record.explicit));
    const explicit = {};
    if (stored.visualMode === 'adaptive' || stored.visualMode === 'icons' || stored.visualMode === 'text') {
      explicit.iconography = stored.visualMode;
    }
    return emptyRecord(explicit);
  }

  function asRecord(record) {
    if (record && record.version === 2) return migrateStored({ expression: record });
    return migrateStored(record);
  }

  function isDismissed(dismissed, suggestion) {
    return dismissed.some((item) => item.id === suggestion.id && item.basis === suggestion.basis);
  }

  function suggest(input) {
    const source = input && typeof input === 'object' ? input : {};
    const context = CONTEXTS.includes(source.context) ? source.context : '';
    const resolved = source.resolved && source.resolved.values
      ? source.resolved
      : resolveExpression({ context, explicit: source.explicit, contexts: source.contexts });
    const dismissed = normalizeDismissed(source.dismissed);
    const results = [];
    for (const rule of SUGGESTION_RULES) {
      if (rule.context && rule.context !== context) continue;
      if (typeof rule.applies === 'function' && !rule.applies(source, resolved)) continue;
      if (!context || resolved.values[rule.key] === rule.value) continue;
      const suggestion = {
        id: rule.id,
        key: rule.key,
        value: rule.value,
        context,
        basis: rule.basis,
        reason: rule.reason,
      };
      if (isDismissed(dismissed, suggestion)) continue;
      results.push(Object.freeze(suggestion));
    }
    const now = Number.isFinite(source.now) ? source.now : Date.now();
    for (const item of vitesSuggestions(source.vites, now)) {
      if (!item || item.context !== context) continue;
      if (resolved.values[item.key] === item.value) continue;
      if (isDismissed(dismissed, item)) continue;
      results.push(Object.freeze({
        id: item.id,
        key: item.key,
        value: item.value,
        context: item.context,
        basis: item.basis,
        reason: item.reason,
      }));
    }
    return Object.freeze(results);
  }

  function createTrial(resolved, suggestion) {
    const priorValues = Object.assign({}, resolved.values);
    const priorSources = Object.assign({}, resolved.sources);
    const values = Object.assign({}, priorValues);
    const sources = Object.assign({}, priorSources);
    if (suggestion && EXPRESSION_SCHEMA[suggestion.key] && EXPRESSION_SCHEMA[suggestion.key].includes(suggestion.value)) {
      values[suggestion.key] = suggestion.value;
      sources[suggestion.key] = 'trial';
    }
    return Object.freeze({
      suggestion: suggestion || null,
      values: Object.freeze(values),
      sources: Object.freeze(sources),
      undo() {
        return Object.freeze({
          values: Object.freeze(Object.assign({}, priorValues)),
          sources: Object.freeze(Object.assign({}, priorSources)),
        });
      },
    });
  }

  function compare(current, proposed, render) {
    const currentFacts = render(current);
    const proposedFacts = render(proposed);
    return Object.freeze({
      equal: currentFacts === proposedFacts,
      currentFacts,
      proposedFacts,
    });
  }

  function recordFeedback(record, context, vote) {
    const current = asRecord(record);
    if (!CONTEXTS.includes(context) || (vote !== 'clear' && vote !== 'hard')) return current;
    const previous = current.feedback[context] || { clear: 0, hard: 0 };
    const feedback = Object.assign({}, current.feedback);
    feedback[context] = {
      clear: previous.clear + (vote === 'clear' ? 1 : 0),
      hard: previous.hard + (vote === 'hard' ? 1 : 0),
    };
    return Object.assign({}, current, { feedback });
  }

  function clearFeedback(record) {
    return Object.assign({}, asRecord(record), { feedback: {} });
  }

  function keepSuggestion(record, suggestion) {
    const current = asRecord(record);
    if (!suggestion || !CONTEXTS.includes(suggestion.context)) return current;
    if (!EXPRESSION_SCHEMA[suggestion.key] || !EXPRESSION_SCHEMA[suggestion.key].includes(suggestion.value)) return current;
    const contexts = {};
    for (const name of Object.keys(current.contexts)) contexts[name] = Object.assign({}, current.contexts[name]);
    contexts[suggestion.context] = Object.assign({}, contexts[suggestion.context], {
      [suggestion.key]: suggestion.value,
    });
    return Object.assign({}, current, { contexts });
  }

  function dismissSuggestion(record, suggestion) {
    const current = asRecord(record);
    if (!suggestion || typeof suggestion.id !== 'string' || suggestion.id.trim() === '') return current;
    if (!SUGGESTION_BASES.includes(suggestion.basis)) return current;
    const dismissed = current.dismissed.slice();
    if (!isDismissed(dismissed, suggestion)) dismissed.push({ id: suggestion.id, basis: suggestion.basis });
    return Object.assign({}, current, { dismissed });
  }

  function removeContext(record, context) {
    const current = asRecord(record);
    const contexts = Object.assign({}, current.contexts);
    delete contexts[context];
    return Object.assign({}, current, { contexts });
  }

  function restoreDefaults(record) {
    return Object.assign({}, asRecord(record), { explicit: {}, contexts: {} });
  }

  function vitesAccept(payload, now) {
    if (!payload || typeof payload !== 'object') return { rejected: true, reason: 'missing' };
    if (payload.source !== 'vites') return { rejected: true, reason: 'wrong-source' };
    if (payload.scope !== 'expression') return { rejected: true, reason: 'wrong-scope' };
    if (typeof payload.receipt !== 'string' || payload.receipt.trim() === '') {
      return { rejected: true, reason: 'missing-receipt' };
    }
    const issued = Date.parse(payload.issuedAt);
    const expires = Date.parse(payload.expiresAt);
    const at = Number.isFinite(now) ? now : Date.now();
    if (!Number.isFinite(issued) || !Number.isFinite(expires) || issued > at || expires <= at) {
      return { rejected: true, reason: 'expired' };
    }
    const values = normalizeExplicit(payload.values);
    const keys = Object.keys(EXPRESSION_SCHEMA).filter((key) => Object.prototype.hasOwnProperty.call(values, key));
    if (!keys.length) return { rejected: true, reason: 'invalid-value' };
    const context = CONTEXTS.includes(payload.context) ? payload.context : 'explanation';
    const receipt = payload.receipt.trim();
    const suggestions = keys.map((key) => Object.freeze({
      id: 'vites:' + receipt + ':' + key + ':' + values[key],
      key,
      value: values[key],
      context,
      basis: 'vites',
      reason: 'A consented VITES reading suggested this.',
      provenance: Object.freeze({ source: 'vites', receipt }),
    }));
    return {
      suggestions,
      provenance: { source: 'vites', receipt, keys },
    };
  }

  function vitesSuggestions(vites, now) {
    if (!vites || typeof vites !== 'object') return [];
    if (Array.isArray(vites.suggestions)) return vites.suggestions;
    if (vites.source === 'vites') {
      const accepted = vitesAccept(vites, now);
      return accepted.suggestions || [];
    }
    return [];
  }

  function explanation(meaning) {
    return Object.prototype.hasOwnProperty.call(EXPLANATIONS, meaning) ? EXPLANATIONS[meaning] : '';
  }

  function planInlineWords(text) {
    const sourceText = String(text || '');
    const marks = [];
    for (const entry of INLINE_TERMS) {
      const pattern = new RegExp('\\b' + entry.term.replace(/\s+/g, '\\s+') + '\\b', 'i');
      const match = pattern.exec(sourceText);
      if (!match) continue;
      marks.push(Object.freeze({
        term: entry.term,
        meaning: entry.meaning,
        index: match.index,
        length: match[0].length,
      }));
    }
    marks.sort((left, right) => left.index - right.index);
    return Object.freeze(marks);
  }

  function clearInlineWords(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return 0;
    const marks = root.querySelectorAll('.inline-word');
    marks.forEach((mark) => mark.remove());
    return marks.length;
  }

  function decorateProse(node) {
    node.querySelectorAll('.inline-word').forEach((mark) => mark.remove());
    const textNode = [...node.childNodes].find((child) => child.nodeType === 3 && String(child.nodeValue || '').trim());
    if (!textNode) return 0;
    const marks = planInlineWords(textNode.nodeValue);
    let placed = 0;
    for (let i = marks.length - 1; i >= 0; i -= 1) {
      const mark = marks[i];
      const entry = REGISTRY[mark.meaning];
      const resolved = resolveVisual(mark.meaning, entry.purposes[0], 'dark', 'icons');
      if (!resolved || resolved.kind !== 'icon') continue;
      const after = textNode.splitText(mark.index);
      const icon = createMark(resolved, { size: 16, meaning: mark.meaning });
      if (!icon) continue;
      icon.style.width = '1em';
      icon.style.height = '1em';
      const wrap = document.createElement('span');
      wrap.className = 'inline-word';
      wrap.setAttribute('aria-hidden', 'true');
      wrap.appendChild(icon);
      after.parentNode.insertBefore(wrap, after);
      placed += 1;
    }
    return placed;
  }

  function applyInlineWords(root) {
    if (!root || typeof document === 'undefined' || typeof root.querySelectorAll !== 'function') return 0;
    let placed = 0;
    root.querySelectorAll('[data-expression-prose]').forEach((node) => {
      placed += decorateProse(node);
    });
    return placed;
  }

  function splitSentences(text) {
    const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
    if (!cleaned) return Object.freeze([]);
    return Object.freeze(cleaned.split(/(?<=[.!?])\s+/).map((part) => part.trim()).filter(Boolean));
  }

  function localVoices(synth) {
    if (!synth || typeof synth.getVoices !== 'function') return Object.freeze([]);
    const voices = synth.getVoices();
    if (!Array.isArray(voices)) return Object.freeze([]);
    return Object.freeze(voices.filter((voice) => voice && voice.localService === true));
  }

  function createPlayer(synth, options) {
    const notify = options && typeof options.onChange === 'function' ? options.onChange : function () {};
    let sentences = [];
    let index = 0;
    let state = 'idle';
    let reason = '';
    let generation = 0;
    function snapshot() {
      return Object.freeze({ state, index, total: sentences.length, reason });
    }
    function emit() { notify(snapshot()); }
    function available() {
      return localVoices(synth).length > 0 && typeof globalThis.SpeechSynthesisUtterance === 'function';
    }
    function speakAt(nextIndex) {
      const voice = localVoices(synth)[0];
      if (!voice || typeof globalThis.SpeechSynthesisUtterance !== 'function' || !synth || typeof synth.speak !== 'function') {
        state = 'unavailable';
        reason = 'unavailable';
        emit();
        return;
      }
      index = nextIndex;
      const utterance = new globalThis.SpeechSynthesisUtterance(sentences[index]);
      utterance.voice = voice;
      const current = ++generation;
      utterance.onend = () => {
        if (current !== generation || state !== 'playing') return;
        if (index < sentences.length - 1) speakAt(index + 1);
        else {
          state = 'idle';
          reason = 'ended';
          emit();
        }
      };
      state = 'playing';
      reason = '';
      emit();
      synth.speak(utterance);
    }
    return Object.freeze({
      load(text) {
        generation += 1;
        if (synth && typeof synth.cancel === 'function' && (state === 'playing' || state === 'paused')) synth.cancel();
        sentences = splitSentences(text).slice();
        index = 0;
        state = 'idle';
        reason = '';
        emit();
      },
      play() {
        if (!available() || !sentences.length || state === 'playing') return;
        if (state === 'paused') { this.resume(); return; }
        speakAt(0);
      },
      pause() {
        if (state !== 'playing') return;
        generation += 1;
        if (synth && typeof synth.cancel === 'function') synth.cancel();
        state = 'paused';
        reason = '';
        emit();
      },
      resume() {
        if (state !== 'paused' || !sentences.length) return;
        speakAt(index);
      },
      stop(message) {
        generation += 1;
        if (synth && typeof synth.cancel === 'function') synth.cancel();
        state = 'idle';
        index = 0;
        reason = typeof message === 'string' ? message : 'stopped';
        emit();
      },
      snapshot,
      available,
    });
  }

  return Object.freeze({
    VERSION,
    MODES,
    THEMES,
    BACKGROUNDS,
    REGISTRY,
    ILLUSTRATIONS,
    PROMPTS,
    resolveVisual,
    clearCache,
    meaningForAttention,
    meaningForRole,
    evidenceSteps,
    evidenceSentence,
    validateAsset,
    createMark,
    expression: Object.freeze({
      SCHEMA: EXPRESSION_SCHEMA,
      THEME_DEFAULTS,
      CONTEXTS,
      STRATEGIES: CONTEXT_STRATEGIES,
      normalizeExplicit,
      resolveExpression,
      migrateStored,
      explanation,
      suggest,
      createTrial,
      compare,
      recordFeedback,
      clearFeedback,
      keepSuggestion,
      dismissSuggestion,
      removeContext,
      restoreDefaults,
      vites: Object.freeze({ accept: vitesAccept }),
    }),
    inlineWords: Object.freeze({
      TERMS: INLINE_TERMS,
      plan: planInlineWords,
      apply: applyInlineWords,
      clear: clearInlineWords,
    }),
    readAloud: Object.freeze({ splitSentences, localVoices, createPlayer }),
  });
});
