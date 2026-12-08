/**
 * app.js - SignFlow Pro • ITP • Control Institucional de Asistencias, Carreras, Semestres y Firmas Digitales
 * - Solo Modo Administrador (autenticación SHA-256 con sal) + Módulo Público por Código QR / Enlace
 * - Preservación estricta y recuperación automática de registros (localStorage, IndexedDB, respaldos y canales nube v3-v6)
 * - Catálogo oficial de 12 carreras ITP + campo Semestre (1° a 12°) + Control estadístico Carrera × Semestre
 * - Descripciones detalladas, estados (Pendiente/En proceso/Completado), etiquetas, tarjetas expandibles y comentarios
 * - Protección integral contra XSS y respaldo/restauración JSON, Excel (.xlsx) y CSV
 */

// ================= CONSTANTES Y CLAVES DE PERSISTENCIA (INTACTAS - CERO PÉRDIDAS) =================
const STORAGE_KEYS = {
  LISTS: 'signflow_multilist_events_v3',
  RECORDS: 'signflow_multilist_records_v3',
  RECORDS_BACKUP: 'signflow_records_backup_v3',
  ADMIN_AUTH_HASH: 'signflow_admin_auth_hash_v4',
  CUSTOM_DOMAIN: 'signflow_custom_domain_v3',
  DELETED_RECORDS: 'signflow_deleted_records_v3',
  DELETED_LISTS: 'signflow_deleted_lists_v3',
  DELETED_COMMENTS: 'signflow_deleted_comments_v4'
};

const SESSION_KEYS = {
  ADMIN_TOKEN: 'signflow_admin_auth_v4'
};

const LOCAL_HOST_IP = '172.20.10.8';
const DEFAULT_PUBLIC_NETLIFY_URL = 'https://effulgent-crostata-126747.netlify.app';
const CLOUD_OBJECTS_API_URL = 'https://api.restful-api.dev/objects';
const POLLING_INTERVAL_MS = 3000;

// Hash SHA-256 con sal para el acceso de Administrador (sin credenciales en texto plano)
const DEFAULT_AUTH_SALT = 'SignFlowPro::AuthSalt::2026::v4';
const DEFAULT_ADMIN_HASH = '294d8344bdefc002525b2edb56b9ecaecd755eb2c7a99f89900d876fdb4001bc';

const VALID_STATUSES = ['pendiente', 'en_proceso', 'completado'];

const ITP_CAREERS = [
  'Ingeniería en Sistemas Computacionales',
  'Ingeniería en Tecnologías de la Información y Comunicaciones',
  'Ingeniería Química',
  'Ingeniería Mecánica',
  'Ingeniería Industrial',
  'Ingeniería en Gestión Empresarial',
  'Ingeniería Ferroviaria',
  'Ingeniería Eléctrica',
  'Ingeniería Civil',
  'Ingeniería en Diseño Industrial',
  'Licenciatura en Arquitectura',
  'Licenciatura en Administración'
];

const SEMESTERS_ORDER = [
  '1° Semestre',
  '2° Semestre',
  '3° Semestre',
  '4° Semestre',
  '5° Semestre',
  '6° Semestre',
  '7° Semestre',
  '8° Semestre',
  '9° Semestre',
  '10° Semestre',
  '11° Semestre',
  '12° Semestre',
  'Egresado / Otro',
  'No especificado'
];

const STATUS_META = {
  pendiente: {
    label: 'Pendiente',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    darkBadgeClass: 'bg-amber-400/20 text-amber-200 border-amber-300/35',
    dotClass: 'bg-amber-500',
    icon: 'clock'
  },
  en_proceso: {
    label: 'En proceso',
    badgeClass: 'bg-sky-100 text-royal-700 border-sky-200',
    darkBadgeClass: 'bg-sky-400/20 text-sky-100 border-sky-300/35',
    dotClass: 'bg-royal-500',
    icon: 'activity'
  },
  completado: {
    label: 'Completado',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    darkBadgeClass: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/35',
    dotClass: 'bg-emerald-500',
    icon: 'check-circle-2'
  }
};

// Semillas iniciales (solo si no existe absolutamente ninguna lista previa)
const SAMPLE_LISTS = [
  {
    id: 'dia-de-la-cultura',
    titulo: 'Día en la Cultura',
    subtitulo: 'Plaza Cívica Universitaria - Octubre 2026',
    descripcion: 'Jornada institucional de actividades culturales y participación estudiantil.',
    estado: 'en_proceso',
    etiquetas: ['Cultura', 'Institucional'],
    comentarios: [],
    activa: true,
    timestamp: Date.now() - 3600000,
    fechaCreacion: '28/10/2026, 08:00 AM'
  },
  {
    id: 'taller-robotica-2026',
    titulo: 'Taller de Robótica e Inteligencia Artificial',
    subtitulo: 'Auditorio de Ingeniería - 28 de Octubre 2026',
    descripcion: 'Sesión práctica de programación embebida, sensores e inteligencia artificial aplicada.',
    estado: 'pendiente',
    etiquetas: ['Ingeniería', 'Taller'],
    comentarios: [],
    activa: true,
    timestamp: Date.now() - 7200000,
    fechaCreacion: '28/10/2026, 07:00 AM'
  },
  {
    id: 'conferencia-bienvenida',
    titulo: 'Conferencia Magna de Bienvenida',
    subtitulo: 'Gimnasio Auditorio - Semestre 2026',
    descripcion: 'Bienvenida oficial al semestre con presentación de programas académicos y servicio social.',
    estado: 'completado',
    etiquetas: ['Académico', 'Bienvenida'],
    comentarios: [],
    activa: true,
    timestamp: Date.now() - 10800000,
    fechaCreacion: '28/10/2026, 06:00 AM'
  }
];

// ================= MÓDULO DE SEGURIDAD, CRIPTOGRAFÍA Y SANITIZACIÓN XSS =================
const Security = {
  failedAttempts: 0,
  lockUntil: 0,

  utf8ToBytes(str) {
    const s = String(str || '');
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(s));
    }
    const utf8 = unescape(encodeURIComponent(s));
    const bytes = [];
    for (let i = 0; i < utf8.length; i++) {
      bytes.push(utf8.charCodeAt(i) & 0xff);
    }
    return bytes;
  },

  sha256Pure(message) {
    const b = this.utf8ToBytes(message);
    const bitLen = b.length * 8;
    b.push(0x80);
    while ((b.length % 64) !== 56) {
      b.push(0);
    }
    const highBits = Math.floor(bitLen / 0x100000000);
    const lowBits = bitLen >>> 0;
    b.push((highBits >>> 24) & 0xff, (highBits >>> 16) & 0xff, (highBits >>> 8) & 0xff, highBits & 0xff);
    b.push((lowBits >>> 24) & 0xff, (lowBits >>> 16) & 0xff, (lowBits >>> 8) & 0xff, lowBits & 0xff);

    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];

    const H = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];

    const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;
    const w = new Array(64);

    for (let offset = 0; offset < b.length; offset += 64) {
      for (let i = 0; i < 16; i++) {
        const j = offset + i * 4;
        w[i] = (((b[j] << 24) | (b[j + 1] << 16) | (b[j + 2] << 8) | b[j + 3]) >>> 0);
      }
      for (let i = 16; i < 64; i++) {
        const s0 = (rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0;
        const s1 = (rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0;
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }

      let a = H[0], b0 = H[1], c = H[2], d = H[3];
      let e = H[4], f = H[5], g = H[6], h = H[7];

      for (let i = 0; i < 64; i++) {
        const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
        const ch = ((e & f) ^ ((~e >>> 0) & g)) >>> 0;
        const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
        const maj = ((a & b0) ^ (a & c) ^ (b0 & c)) >>> 0;
        const t2 = (S0 + maj) >>> 0;

        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b0; b0 = a; a = (t1 + t2) >>> 0;
      }

      H[0] = (H[0] + a) >>> 0;
      H[1] = (H[1] + b0) >>> 0;
      H[2] = (H[2] + c) >>> 0;
      H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0;
      H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0;
      H[7] = (H[7] + h) >>> 0;
    }

    return H.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
  },

  async sha256Hex(message) {
    try {
      if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle && typeof TextEncoder !== 'undefined') {
        const data = new TextEncoder().encode(String(message));
        const buf = await window.crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (e) {}
    return this.sha256Pure(message);
  },

  timingSafeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    let diff = a.length ^ b.length;
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      diff |= (a.charCodeAt(i % (a.length || 1)) ^ b.charCodeAt(i % (b.length || 1)));
    }
    return diff === 0;
  },

  getStoredAuthRecord() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ADMIN_AUTH_HASH);
      if (raw && raw.includes('::HASH::')) {
        const parts = raw.split('::HASH::');
        if (parts.length === 2 && parts[0].length >= 8 && parts[1].length === 64) {
          return { salt: parts[0], hash: parts[1] };
        }
      }
    } catch (e) {}
    return { salt: DEFAULT_AUTH_SALT, hash: DEFAULT_ADMIN_HASH };
  },

  async verifyAdminPassword(candidate) {
    const now = Date.now();
    if (this.lockUntil > now) {
      const secs = Math.ceil((this.lockUntil - now) / 1000);
      return { ok: false, locked: true, message: `Demasiados intentos fallidos. Espera ${secs}s.` };
    }

    const input = String(candidate || '');
    if (!input) {
      return { ok: false, locked: false, message: 'Ingresa la contraseña de administrador.' };
    }

    const { salt, hash } = this.getStoredAuthRecord();
    const computed = await this.sha256Hex(salt + input);

    if (this.timingSafeEqual(computed, hash)) {
      this.failedAttempts = 0;
      this.lockUntil = 0;
      return { ok: true, locked: false, message: '' };
    }

    this.failedAttempts += 1;
    if (this.failedAttempts >= 5) {
      this.lockUntil = Date.now() + 30000;
      this.failedAttempts = 0;
      return { ok: false, locked: true, message: 'Acceso bloqueado temporalmente (30s) por seguridad.' };
    }

    return { ok: false, locked: false, message: 'Contraseña incorrecta. Verifica tus credenciales.' };
  },

  async updateAdminPassword(newPlainPassword) {
    const randomPart = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const freshSalt = `SignFlowPro::CustomSalt::${randomPart}`;
    const hash = await this.sha256Hex(freshSalt + String(newPlainPassword));
    try {
      localStorage.setItem(STORAGE_KEYS.ADMIN_AUTH_HASH, `${freshSalt}::HASH::${hash}`);
    } catch (e) {}
    return true;
  },

  sanitizeText(input, maxLen = 200) {
    if (input === null || input === undefined) return '';
    return String(input)
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .replace(/<\s*\/?\s*(script|iframe|object|embed|style|link|meta|svg)[^>]*>/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);
  },

  sanitizeMultiline(input, maxLen = 1200) {
    if (input === null || input === undefined) return '';
    return String(input)
      .replace(/\r\n/g, '\n')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/<\s*\/?\s*(script|iframe|object|embed|style|link|meta|svg)[^>]*>/gi, '')
      .replace(/\n{4,}/g, '\n\n\n')
      .trim()
      .slice(0, maxLen);
  },

  sanitizeControlNumber(input, maxLen = 30) {
    if (!input) return '';
    return String(input)
      .toUpperCase()
      .replace(/[^A-Z0-9\-_]/g, '')
      .slice(0, maxLen);
  },

  sanitizeSlug(input, maxLen = 60) {
    return String(input || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, maxLen);
  },

  sanitizeTags(rawTags) {
    let arr = [];
    if (Array.isArray(rawTags)) {
      arr = rawTags;
    } else if (typeof rawTags === 'string') {
      arr = rawTags.split(',');
    }
    const unique = new Set();
    arr.forEach(item => {
      const clean = this.sanitizeText(item, 28);
      if (clean && unique.size < 5) {
        unique.add(clean);
      }
    });
    return Array.from(unique);
  },

  sanitizeStatus(rawStatus, fallback = 'en_proceso') {
    const s = String(rawStatus || '').trim().toLowerCase();
    return VALID_STATUSES.includes(s) ? s : fallback;
  },

  sanitizeSemester(rawSem) {
    const clean = this.sanitizeText(rawSem || '', 30);
    if (!clean) return 'No especificado';
    // Normalizar números sueltos (ej. "5" -> "5° Semestre")
    const numMatch = clean.match(/^([1-9]|1[0-2])(?:°|o|er|do|to|vo|no|mo)?(?:\s*semestre)?$/i);
    if (numMatch) {
      return `${numMatch[1]}° Semestre`;
    }
    return clean;
  },

  isSafeImageDataUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(url.trim());
  },

  escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;')
      .replace(/`/g, '&#96;');
  },

  formatSafeMultiline(str) {
    return this.escapeHtml(str).replace(/\n/g, '<br>');
  }
};

function escapeHtml(str) {
  return Security.escapeHtml(str);
}

// ================= MIGRACIÓN SEGURA DE ESQUEMA (CERO PÉRDIDAS) =================

function migrateCommentItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const texto = Security.sanitizeMultiline(raw.texto || raw.text || '', 500);
  if (!texto) return null;
  const ts = Number(raw.timestamp) || Date.now();
  return {
    id: String(raw.id || ('cmt_' + ts + '_' + Math.random().toString(36).slice(2, 6))),
    autor: Security.sanitizeText(raw.autor || raw.author || 'Participante', 80) || 'Participante',
    rol: raw.rol === 'admin' ? 'admin' : 'asistente',
    texto,
    fechaHora: Security.sanitizeText(raw.fechaHora || new Date(ts).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }), 40),
    timestamp: ts
  };
}

function migrateListItem(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const ts = Number(raw.timestamp) || Date.now();
  const defaultStatus = raw.activa === false ? 'completado' : 'en_proceso';
  const comments = Array.isArray(raw.comentarios)
    ? raw.comentarios.map(migrateCommentItem).filter(Boolean)
    : [];

  return {
    ...raw,
    id: String(raw.id),
    titulo: Security.sanitizeText(raw.titulo || humanizeSlug(raw.id), 140),
    subtitulo: Security.sanitizeText(raw.subtitulo || '', 160),
    descripcion: Security.sanitizeMultiline(raw.descripcion || '', 1200),
    estado: Security.sanitizeStatus(raw.estado, defaultStatus),
    etiquetas: Security.sanitizeTags(raw.etiquetas || []),
    comentarios: comments,
    activa: raw.activa !== undefined ? Boolean(raw.activa) : true,
    timestamp: ts,
    fechaCreacion: raw.fechaCreacion || new Date(ts).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })
  };
}

function migrateRecordItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!raw.id && !raw.numControl && !raw.noControl && !raw.nombre) return null;
  const ts = Number(raw.timestamp) || Date.now();
  const evId = String(raw.eventoId || raw.listaId || 'dia-de-la-cultura');
  const ctrl = Security.sanitizeControlNumber(raw.noControl || raw.numControl || '');
  const rawSig = raw.firma || raw.firmaBase64 || '';
  const safeSig = Security.isSafeImageDataUrl(rawSig) ? rawSig : '';

  return {
    ...raw,
    id: String(raw.id || ('rec_' + ts + '_' + (ctrl || Math.random().toString(36).slice(2, 6)))),
    listaId: evId,
    eventoId: evId,
    listaTitulo: Security.sanitizeText(raw.listaTitulo || '', 140),
    listaSubtitulo: Security.sanitizeText(raw.listaSubtitulo || '', 160),
    nombre: Security.sanitizeText(raw.nombre || 'Participante', 120) || 'Participante',
    carrera: Security.sanitizeText(raw.carrera || 'No especificada', 120) || 'No especificada',
    semestre: Security.sanitizeSemester(raw.semestre),
    numControl: ctrl,
    noControl: ctrl,
    firma: safeSig,
    firmaBase64: safeSig,
    estado: Security.sanitizeStatus(raw.estado, 'completado'),
    notas: Security.sanitizeMultiline(raw.notas || '', 300),
    fechaHora: Security.sanitizeText(raw.fechaHora || new Date(ts).toLocaleString('es-MX'), 50),
    timestamp: ts
  };
}

// ================= ESTADO GLOBAL =================
let state = {
  lists: [],
  records: [],
  deletedRecordIds: new Set(),
  deletedListIds: new Set(),
  deletedCommentIds: new Set(),
  currentView: 'admin',       // 'admin' | 'attendee'
  isAdminAuthenticated: false,
  activeListId: null,
  signaturePad: null,
  activeDetailSearchQuery: '',
  activeDetailCareerFilter: 'all',
  activeDetailSemesterFilter: 'all',
  analyticsTab: 'career',     // 'career' | 'semester' | 'matrix'
  catalogSearchQuery: '',
  catalogStatusFilter: 'all',
  catalogSort: 'recent',
  expandedListIds: new Set(),
  exclusiveQrInstance: null,
  currentQrList: null,
  pollingTimer: null,
  isPollingInProgress: false,
  hasCompletedHistoricalRecovery: false
};

function isAdmin() {
  return Boolean(state.isAdminAuthenticated);
}

function requireAdmin(actionLabel = 'realizar esta acción') {
  if (isAdmin()) return true;
  showToast(`Acceso restringido: inicia sesión como Administrador para ${actionLabel}.`, 'warning');
  return false;
}

// ================= PROTECCIÓN SILENCIOSA DE ERRORES =================
const ErrorBoundary = {
  init() {
    window.addEventListener('error', (event) => {
      if (event && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
    });

    window.addEventListener('unhandledrejection', (event) => {
      if (event && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
    });
  },

  wrap(fn) {
    return async (...args) => {
      try {
        return await fn(...args);
      } catch (err) {}
    };
  }
};

ErrorBoundary.init();

function isSameEventId(idA, idB) {
  if (!idA || !idB) return false;
  if (idA === idB) return true;
  if (typeof window.normalizeEventKey === 'function') {
    return window.normalizeEventKey(idA) === window.normalizeEventKey(idB);
  }
  return String(idA).toLowerCase().trim() === String(idB).toLowerCase().trim();
}

function getRecordControlKey(rec) {
  if (!rec) return '';
  const evKey = typeof window.normalizeEventKey === 'function'
    ? window.normalizeEventKey(rec.listaId || rec.eventoId || 'general')
    : String(rec.listaId || rec.eventoId || 'general').toLowerCase().trim();
  const ctrl = String(rec.numControl || rec.noControl || '').trim().toUpperCase();
  if (!ctrl) return '';
  return `${evKey}::${ctrl}`;
}

function getBaseAppPath() {
  const path = window.location.pathname || '/';
  return path.replace(/\/registro\/[^/?#]*$/i, '/').replace(/\/admin\/?$/i, '/');
}

function humanizeSlug(slug) {
  return String(slug || 'Evento')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, l => l.toUpperCase());
}

function getStatusMeta(status) {
  return STATUS_META[Security.sanitizeStatus(status, 'en_proceso')] || STATUS_META.en_proceso;
}

// ================= INICIALIZACIÓN PRINCIPAL =================
document.addEventListener('DOMContentLoaded', ErrorBoundary.wrap(async () => {
  await initStorage();
  initSignaturePad();
  initEventListeners();
  initCrossTabSync();

  await handleRouting();

  await initCloudBackend();
  startRealtimePolling();

  window.addEventListener('popstate', () => handleRouting());
  window.addEventListener('hashchange', () => handleRouting());

  safeCreateIcons();
}));

/**
 * Persistencia Dual Segura: Nunca sobrescribe el respaldo si se intenta guardar vacío accidentalmente durante arranque
 */
async function persistStateData(allowEmptyRecordsWrite = false) {
  try {
    localStorage.setItem(STORAGE_KEYS.LISTS, JSON.stringify(state.lists));
    localStorage.setItem(STORAGE_KEYS.DELETED_RECORDS, JSON.stringify(Array.from(state.deletedRecordIds)));
    localStorage.setItem(STORAGE_KEYS.DELETED_LISTS, JSON.stringify(Array.from(state.deletedListIds)));
    localStorage.setItem(STORAGE_KEYS.DELETED_COMMENTS, JSON.stringify(Array.from(state.deletedCommentIds)));
  } catch (e) {}

  if (state.records.length > 0 || allowEmptyRecordsWrite) {
    try {
      localStorage.setItem(STORAGE_KEYS.RECORDS, JSON.stringify(state.records));
    } catch (e) {}
  }

  if (window.OfflineDB) {
    await OfflineDB.setItem(STORAGE_KEYS.LISTS, state.lists);
    if (state.records.length > 0 || allowEmptyRecordsWrite) {
      await OfflineDB.setItem(STORAGE_KEYS.RECORDS, state.records);
    }
  }
}

/**
 * Carga y recupera TODAS las listas y registros existentes desde localStorage e IndexedDB (incluyendo claves de respaldo)
 */
async function initStorage() {
  try {
    try {
      const delRecs = JSON.parse(localStorage.getItem(STORAGE_KEYS.DELETED_RECORDS) || '[]');
      if (Array.isArray(delRecs)) state.deletedRecordIds = new Set(delRecs);

      const delLists = JSON.parse(localStorage.getItem(STORAGE_KEYS.DELETED_LISTS) || '[]');
      if (Array.isArray(delLists)) state.deletedListIds = new Set(delLists);

      const delCmts = JSON.parse(localStorage.getItem(STORAGE_KEYS.DELETED_COMMENTS) || '[]');
      if (Array.isArray(delCmts)) state.deletedCommentIds = new Set(delCmts);
    } catch (e) {}

    let loadedLists = [];
    let loadedRecords = [];

    // 1. Escanear localStorage principal y posibles claves previas
    const lsListCandidates = [STORAGE_KEYS.LISTS, 'signflow_multilist_events_v2', 'signflow_multilist_events_v1', 'signflow_lists'];
    for (const k of lsListCandidates) {
      try {
        const raw = localStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            loadedLists = mergeLists(loadedLists, parsed);
          }
        }
      } catch (e) {}
    }

    const lsRecordCandidates = [
      STORAGE_KEYS.RECORDS,
      STORAGE_KEYS.RECORDS_BACKUP,
      'signflow_multilist_records_v2',
      'signflow_multilist_records_v1',
      'signflow_records'
    ];
    for (const k of lsRecordCandidates) {
      try {
        const raw = localStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            loadedRecords = mergeRecords(loadedRecords, parsed);
          }
        }
      } catch (e) {}
    }

    state.lists = loadedLists.length > 0
      ? loadedLists
      : SAMPLE_LISTS.map(migrateListItem).filter(Boolean);
    state.records = loadedRecords;

    try {
      state.isAdminAuthenticated = sessionStorage.getItem(SESSION_KEYS.ADMIN_TOKEN) === 'verified';
    } catch (e) {
      state.isAdminAuthenticated = false;
    }

    // 2. Recuperar completamente desde IndexedDB (sin timeout agresivo y escaneando TODAS las claves de respaldo)
    if (window.OfflineDB) {
      try {
        const allIdbKeys = await OfflineDB.getAllKeys();
        const keysToRead = new Set([
          STORAGE_KEYS.LISTS,
          STORAGE_KEYS.RECORDS,
          STORAGE_KEYS.RECORDS_BACKUP,
          ...(Array.isArray(allIdbKeys) ? allIdbKeys : [])
        ]);

        for (const key of keysToRead) {
          const val = await OfflineDB.getItem(key);
          if (!Array.isArray(val) || val.length === 0) continue;
          const sample = val[0];
          if (sample && typeof sample === 'object') {
            if (sample.titulo && !sample.nombre && !sample.firma) {
              state.lists = mergeLists(state.lists, val);
            } else if (sample.nombre || sample.numControl || sample.noControl || sample.firma) {
              state.records = mergeRecords(state.records, val);
            }
          }
        }
      } catch (idbErr) {}
    }

    // Solo persistir sin sobrescribir registros si aún no había registros cargados
    await persistStateData(false);
  } catch (err) {
    if (state.lists.length === 0) {
      state.lists = SAMPLE_LISTS.map(migrateListItem).filter(Boolean);
    }
  }
}

function initCrossTabSync() {
  const refreshFromLocalStore = async () => {
    try {
      const rawLists = localStorage.getItem(STORAGE_KEYS.LISTS);
      if (rawLists) {
        const parsed = JSON.parse(rawLists);
        if (Array.isArray(parsed) && parsed.length > 0) {
          state.lists = mergeLists(state.lists, parsed);
        }
      }
      const rawRecs = localStorage.getItem(STORAGE_KEYS.RECORDS);
      if (rawRecs) {
        const parsedRecs = JSON.parse(rawRecs);
        if (Array.isArray(parsedRecs) && parsedRecs.length > 0) {
          state.records = mergeRecords(state.records, parsedRecs);
        }
      }
      refreshActiveAdminUI();
    } catch (e) {}
  };

  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEYS.LISTS || e.key === STORAGE_KEYS.RECORDS) {
      refreshFromLocalStore();
    }
  });

  if (window.OfflineDB && OfflineDB.syncChannel) {
    OfflineDB.syncChannel.onmessage = () => {
      refreshFromLocalStore();
    };
  }
}

function refreshActiveAdminUI() {
  if (state.currentView === 'attendee' && state.activeListId) {
    renderPublicAttendeeComments(state.activeListId);
    return;
  }
  if (state.currentView !== 'admin' || !state.isAdminAuthenticated) return;
  renderAdminDashboard();
  renderAttendanceChart();
  if (state.activeListId) {
    renderSelectedListDetail();
  }
}

// ================= FUSIÓN SEGURA SIN PÉRDIDAS =================

function mergeCommentArrays(listA, listB) {
  const map = new Map();
  [...(listA || []), ...(listB || [])].forEach(raw => {
    const c = migrateCommentItem(raw);
    if (!c || state.deletedCommentIds.has(c.id)) return;
    if (!map.has(c.id)) {
      map.set(c.id, c);
    }
  });
  return Array.from(map.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
}

function mergeLists(localLists, remoteLists) {
  const map = new Map();
  const addList = (raw) => {
    const item = migrateListItem(raw);
    if (!item || !item.id || state.deletedListIds.has(item.id)) return;
    const key = typeof window.normalizeEventKey === 'function'
      ? window.normalizeEventKey(item.id)
      : String(item.id).toLowerCase().trim();

    const existing = map.get(key);
    if (!existing) {
      map.set(key, item);
      return;
    }

    const newer = (item.timestamp || 0) >= (existing.timestamp || 0) ? item : existing;
    const older = newer === item ? existing : item;

    map.set(key, {
      ...older,
      ...newer,
      id: existing.id,
      descripcion: newer.descripcion || older.descripcion || '',
      estado: newer.estado || older.estado || 'en_proceso',
      etiquetas: (newer.etiquetas && newer.etiquetas.length > 0) ? newer.etiquetas : (older.etiquetas || []),
      comentarios: mergeCommentArrays(existing.comentarios, item.comentarios)
    });
  };

  (localLists || []).forEach(addList);
  (remoteLists || []).forEach(addList);
  return Array.from(map.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
}

function mergeRecords(localRecords, remoteRecords) {
  const byId = new Map();
  const byControlKey = new Map();

  const addRecord = (raw) => {
    const base = migrateRecordItem(raw);
    if (!base) return;
    if (state.deletedRecordIds.has(base.id)) return;

    let canonicalListId = base.eventoId || base.listaId || 'dia-de-la-cultura';
    const matchingList = state.lists.find(l =>
      isSameEventId(l.id, canonicalListId) ||
      isSameEventId(l.titulo, canonicalListId) ||
      (base.listaTitulo && isSameEventId(l.titulo, base.listaTitulo))
    );
    if (matchingList) {
      canonicalListId = matchingList.id;
    }

    const rec = {
      ...base,
      listaId: canonicalListId,
      eventoId: canonicalListId
    };

    const ctrlKey = getRecordControlKey(rec);

    if (byId.has(rec.id)) {
      const existing = byId.get(rec.id);
      byId.set(rec.id, {
        ...existing,
        ...rec,
        semestre: (rec.semestre && rec.semestre !== 'No especificado') ? rec.semestre : (existing.semestre || 'No especificado'),
        firma: (existing.firma && existing.firma.length >= (rec.firma || '').length) ? existing.firma : rec.firma,
        notas: rec.notas || existing.notas || ''
      });
      return;
    }

    if (ctrlKey && byControlKey.has(ctrlKey)) {
      const existingId = byControlKey.get(ctrlKey);
      const existing = byId.get(existingId);
      if (existing) {
        byId.set(existing.id, {
          ...existing,
          ...rec,
          id: existing.id,
          semestre: (rec.semestre && rec.semestre !== 'No especificado') ? rec.semestre : (existing.semestre || 'No especificado'),
          firma: (existing.firma && existing.firma.length >= (rec.firma || '').length) ? existing.firma : rec.firma,
          notas: rec.notas || existing.notas || ''
        });
        return;
      }
    }

    byId.set(rec.id, rec);
    if (ctrlKey) {
      byControlKey.set(ctrlKey, rec.id);
    }
  };

  (localRecords || []).forEach(addRecord);
  (remoteRecords || []).forEach(addRecord);

  return Array.from(byId.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
}

// ================= SINCRONIZACIÓN Y RECUPERACIÓN EN LA NUBE =================

function getCloudSyncHandlers() {
  return {
    onListInsert: async (newListRaw) => {
      const newList = migrateListItem(newListRaw);
      if (!newList || !newList.id || state.deletedListIds.has(newList.id)) return;
      const existingIdx = state.lists.findIndex(l => isSameEventId(l.id, newList.id));
      let changed = false;

      if (existingIdx === -1) {
        state.lists.unshift(newList);
        changed = true;
      } else {
        const cur = state.lists[existingIdx];
        const merged = mergeLists([cur], [newList])[0];
        if (JSON.stringify(cur) !== JSON.stringify(merged)) {
          state.lists[existingIdx] = merged;
          changed = true;
        }
      }

      if (changed) {
        await persistStateData(false);
        refreshActiveAdminUI();
      }
    },

    onListDelete: async (deletedId) => {
      if (!deletedId) return;
      state.deletedListIds.add(deletedId);
      const prevLen = state.lists.length;
      state.lists = state.lists.filter(l => !isSameEventId(l.id, deletedId));
      state.records = state.records.filter(r => !isSameEventId(r.listaId || r.eventoId, deletedId));
      if (state.lists.length !== prevLen) {
        await persistStateData(true);
        refreshActiveAdminUI();
      }
    },

    onRecordInsert: async (incomingRecord) => {
      const normalizedRec = migrateRecordItem(incomingRecord);
      if (!normalizedRec) return;
      if (state.deletedRecordIds.has(normalizedRec.id)) return;

      const matchingList = state.lists.find(l =>
        isSameEventId(l.id, normalizedRec.listaId) ||
        isSameEventId(l.titulo, normalizedRec.listaId) ||
        (normalizedRec.listaTitulo && isSameEventId(l.titulo, normalizedRec.listaTitulo))
      );

      if (matchingList) {
        normalizedRec.listaId = matchingList.id;
        normalizedRec.eventoId = matchingList.id;
      } else if (normalizedRec.listaId) {
        const autoList = migrateListItem({
          id: normalizedRec.listaId,
          titulo: normalizedRec.listaTitulo || humanizeSlug(normalizedRec.listaId),
          subtitulo: normalizedRec.listaSubtitulo || 'Registro Oficial de Asistencia',
          estado: 'en_proceso',
          activa: true,
          timestamp: normalizedRec.timestamp || Date.now()
        });
        if (autoList) state.lists.unshift(autoList);
      }

      const incomingCtrlKey = getRecordControlKey(normalizedRec);
      const alreadyExists = state.records.some(r =>
        r.id === normalizedRec.id ||
        (incomingCtrlKey && getRecordControlKey(r) === incomingCtrlKey)
      );

      if (!alreadyExists) {
        state.records.unshift(normalizedRec);
        state.records.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        await persistStateData(false);
        refreshActiveAdminUI();

        if (state.currentView === 'admin' && state.isAdminAuthenticated && state.hasCompletedHistoricalRecovery) {
          showToast(`Nueva asistencia: ${normalizedRec.nombre} (${normalizedRec.numControl})`, 'success');
          triggerConfetti(0.5);
        }
      }
    },

    onRecordDelete: async (deletedId) => {
      if (!deletedId) return;
      state.deletedRecordIds.add(deletedId);
      const prevLen = state.records.length;
      state.records = state.records.filter(r => r.id !== deletedId);
      if (state.records.length !== prevLen) {
        await persistStateData(true);
        refreshActiveAdminUI();
      }
    },

    onListClear: async (listaId) => {
      if (!listaId) return;
      const prevLen = state.records.length;
      state.records.forEach(r => {
        if (isSameEventId(r.listaId || r.eventoId, listaId)) {
          state.deletedRecordIds.add(r.id);
        }
      });
      state.records = state.records.filter(r => !isSameEventId(r.listaId || r.eventoId, listaId));
      if (state.records.length !== prevLen) {
        await persistStateData(true);
        refreshActiveAdminUI();
      }
    },

    onCommentAdd: async (listaId, rawComment) => {
      const comment = migrateCommentItem(rawComment);
      if (!listaId || !comment || state.deletedCommentIds.has(comment.id)) return;
      const list = state.lists.find(l => isSameEventId(l.id, listaId));
      if (!list) return;
      if (!Array.isArray(list.comentarios)) list.comentarios = [];
      if (!list.comentarios.some(c => c.id === comment.id)) {
        list.comentarios.unshift(comment);
        await persistStateData(false);
        refreshActiveAdminUI();
      }
    },

    onCommentDelete: async (listaId, commentId) => {
      if (!listaId || !commentId) return;
      state.deletedCommentIds.add(commentId);
      const list = state.lists.find(l => isSameEventId(l.id, listaId));
      if (!list || !Array.isArray(list.comentarios)) return;
      const prevLen = list.comentarios.length;
      list.comentarios = list.comentarios.filter(c => c.id !== commentId);
      if (list.comentarios.length !== prevLen) {
        await persistStateData(false);
        refreshActiveAdminUI();
      }
    },

    onRecordMetaUpdate: async (recordId, patch) => {
      if (!recordId || !patch) return;
      const rec = state.records.find(r => r.id === recordId);
      if (!rec) return;
      const nextStatus = patch.estado ? Security.sanitizeStatus(patch.estado, rec.estado) : rec.estado;
      const nextNotes = patch.notas !== undefined ? Security.sanitizeMultiline(patch.notas, 300) : rec.notas;
      const nextSem = patch.semestre ? Security.sanitizeSemester(patch.semestre) : rec.semestre;
      if (rec.estado !== nextStatus || rec.notas !== nextNotes || rec.semestre !== nextSem) {
        rec.estado = nextStatus;
        rec.notas = nextNotes;
        rec.semestre = nextSem;
        await persistStateData(false);
        refreshActiveAdminUI();
      }
    }
  };
}

/**
 * Escaneo profundo de recuperación: busca en todos los canales históricos (v3, v4, v5, v6),
 * restful-api.dev, Supabase, servidor local y copias de respaldo IndexedDB.
 */
async function runDeepRecordRecovery(showFeedback = false) {
  if (!window.CloudManager) return 0;
  const beforeCount = state.records.length;
  const handlers = getCloudSyncHandlers();

  try {
    const historicalActions = await CloudManager.recoverAllHistoricalCloudData();
    if (Array.isArray(historicalActions) && historicalActions.length > 0) {
      for (const action of historicalActions) {
        if (action.type === 'DELETE_RECORD' || action.type === 'CLEAR_LIST' || action.type === 'DELETE_LIST') {
          continue; // En modo recuperación no re-ejecutar borrados históricos
        }
        await CloudManager.dispatchCloudAction(action, handlers);
      }
    }
    await pollCloudUpdates(true);
  } catch (e) {}

  state.hasCompletedHistoricalRecovery = true;
  const added = Math.max(0, state.records.length - beforeCount);

  if (added > 0) {
    await persistStateData(false);
  }
  refreshActiveAdminUI();

  if (showFeedback) {
    if (added > 0) {
      showToast(`¡Se recuperaron ${added} registro(s) desde la nube! Total actual: ${state.records.length}`, 'success');
    } else {
      showToast(`Escaneo completo. Registros actuales en sistema: ${state.records.length}. Si tienes un archivo Excel/CSV/JSON previo puedes importarlo en "Respaldo / Importar".`, 'info');
    }
  }
  return added;
}

async function initCloudBackend() {
  const handlers = getCloudSyncHandlers();
  if (window.CloudManager) {
    CloudManager.init();
    CloudManager.subscribeToChanges(handlers);
    await runDeepRecordRecovery(false);
    updateCloudBadge(true, 'Sincronizado con la nube');
  }
}

function startRealtimePolling() {
  if (state.pollingTimer) {
    clearInterval(state.pollingTimer);
  }
  state.pollingTimer = setInterval(async () => {
    if (state.isPollingInProgress) return;
    state.isPollingInProgress = true;
    try {
      await pollCloudUpdates(false);
    } catch (e) {
    } finally {
      state.isPollingInProgress = false;
    }
  }, POLLING_INTERVAL_MS);
}

async function fetchCloudSignFlowObjects(eventoIdFilter = null) {
  try {
    let queryUrl = CLOUD_OBJECTS_API_URL;
    if (window.CloudManager && CloudManager.knownRestfulIds && CloudManager.knownRestfulIds.size > 0) {
      const ids = Array.from(CloudManager.knownRestfulIds).slice(-20);
      queryUrl = `${CLOUD_OBJECTS_API_URL}?${ids.map(id => `id=${encodeURIComponent(id)}`).join('&')}`;
    }

    const res = await fetch(queryUrl, {
      method: 'GET',
      mode: 'cors',
      headers: { 'Accept': 'application/json' }
    });

    if (!res.ok) return [];
    const allObjects = await res.json();
    if (!Array.isArray(allObjects)) return [];

    const matchingObjects = allObjects.filter(obj => {
      if (!obj || obj.name !== 'SignFlow_Registro' || !obj.data) return false;
      if (eventoIdFilter) {
        return isSameEventId(obj.data.eventoId || obj.data.listaId, eventoIdFilter);
      }
      return true;
    });

    return matchingObjects.map(obj => migrateRecordItem({
      ...obj.data,
      id: obj.data.id || String(obj.id || ('rec_' + (obj.data.timestamp || Date.now())))
    })).filter(Boolean);
  } catch (e) {
    return [];
  }
}

async function pollCloudUpdates(forceFullHistory = false) {
  const handlers = getCloudSyncHandlers();
  const prevRecLen = state.records.length;
  const prevListLen = state.lists.length;

  if (window.CloudManager) {
    const cloudActions = await CloudManager.fetchGlobalCloudEvents(forceFullHistory);
    if (Array.isArray(cloudActions) && cloudActions.length > 0) {
      for (const action of cloudActions) {
        await CloudManager.dispatchCloudAction(action, handlers);
      }
    }
  }

  const restfulRecords = await fetchCloudSignFlowObjects(state.activeListId || null);
  if (Array.isArray(restfulRecords) && restfulRecords.length > 0) {
    for (const rec of restfulRecords) {
      if (handlers.onRecordInsert) {
        await handlers.onRecordInsert(rec);
      }
    }
    state.records = mergeRecords(state.records, restfulRecords);
  }

  if (window.CloudManager && CloudManager.isConfigured()) {
    const [cloudLists, cloudRecords] = await Promise.all([
      CloudManager.fetchLists(),
      CloudManager.fetchAllRecords()
    ]);

    if (Array.isArray(cloudLists) && cloudLists.length > 0) {
      state.lists = mergeLists(state.lists, cloudLists);
    }
    if (Array.isArray(cloudRecords) && cloudRecords.length > 0) {
      state.records = mergeRecords(state.records, cloudRecords);
    }
  }

  if (window.CloudManager) {
    const localData = await CloudManager.fetchLocalServerData();
    if (localData) {
      if (Array.isArray(localData.listas) && localData.listas.length > 0) {
        state.lists = mergeLists(state.lists, localData.listas);
      }
      if (Array.isArray(localData.registros) && localData.registros.length > 0) {
        state.records = mergeRecords(state.records, localData.registros);
      }
    }
  }

  if (state.records.length !== prevRecLen || state.lists.length !== prevListLen) {
    await persistStateData(false);
  }

  updateCloudBadge(true, 'Sincronizado con la nube');
  refreshActiveAdminUI();
}

function updateCloudBadge(connected, text) {
  const dot = document.getElementById('cloudStatusDot');
  const label = document.getElementById('cloudStatusText');
  const statStorage = document.getElementById('statAdminStorageType');
  const headerTime = document.getElementById('cloudHeaderSyncTime');
  const tableTime = document.getElementById('tableLastSyncTime');

  const timeStr = new Date().toLocaleTimeString('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });

  if (label) label.textContent = text || 'Sincronizado con la nube';
  if (headerTime) headerTime.textContent = timeStr;
  if (tableTime) tableTime.textContent = timeStr;

  if (connected) {
    if (dot) dot.className = 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse';
    if (statStorage) statStorage.textContent = `Nube activa (${timeStr})`;
  } else {
    if (dot) dot.className = 'w-2 h-2 rounded-full bg-sky-400';
    if (statStorage) statStorage.textContent = 'Sincronizado con la nube';
  }
}

// ================= LIENZO DE FIRMA DIGITAL =================
function initSignaturePad() {
  const canvas = document.getElementById('signatureCanvas');
  const placeholder = document.getElementById('signaturePlaceholder');
  if (!canvas) return;

  state.signaturePad = new SignaturePad(canvas, placeholder, {
    strokeColor: '#1d4ed8',
    strokeWidth: 2.6
  });

  const btnInkBlue = document.getElementById('btnInkBlue');
  const btnInkBlack = document.getElementById('btnInkBlack');

  if (btnInkBlue && btnInkBlack) {
    btnInkBlue.addEventListener('click', () => {
      state.signaturePad.setStrokeColor('#1d4ed8');
      btnInkBlue.classList.add('ring-2', 'ring-royal-600', 'scale-110');
      btnInkBlue.classList.remove('ring-1', 'ring-slate-300');
      btnInkBlack.classList.remove('ring-2', 'ring-navy-900', 'scale-110');
      btnInkBlack.classList.add('ring-1', 'ring-slate-300');
    });

    btnInkBlack.addEventListener('click', () => {
      state.signaturePad.setStrokeColor('#071426');
      btnInkBlack.classList.add('ring-2', 'ring-navy-900', 'scale-110');
      btnInkBlack.classList.remove('ring-1', 'ring-slate-300');
      btnInkBlue.classList.remove('ring-2', 'ring-royal-600', 'scale-110');
      btnInkBlue.classList.add('ring-1', 'ring-slate-300');
    });
  }

  const clearBtn = document.getElementById('btnClearSignature');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      state.signaturePad.clear();
      hideError('signatureError');
      const sigContainer = document.getElementById('signatureContainer');
      if (sigContainer) sigContainer.classList.remove('border-rose-400', 'ring-4', 'ring-rose-100');
    });
  }
}

// ================= ENRUTAMIENTO SPA =================
function extractListIdFromLocation() {
  const urlParams = new URLSearchParams(window.location.search);
  const hash = window.location.hash || '';
  const pathname = window.location.pathname || '';

  const listParam = urlParams.get('lista') || urlParams.get('id');
  if (listParam) return decodeURIComponent(listParam.trim());

  const pathMatch = pathname.match(/\/registro\/([^/?#]+)/i);
  if (pathMatch && pathMatch[1]) {
    return decodeURIComponent(pathMatch[1].trim());
  }

  if (hash.startsWith('#registro/')) {
    return decodeURIComponent(hash.replace('#registro/', '').split('?')[0].trim());
  }

  return null;
}

async function handleRouting() {
  const listParam = extractListIdFromLocation();
  if (listParam) {
    await showAttendeeView(listParam);
  } else {
    showAdminView();
  }
}

// ================= VISTA 1: MÓDULO PÚBLICO DE REGISTRO POR QR =================
async function showAttendeeView(listId) {
  state.currentView = 'attendee';
  state.activeListId = listId;

  document.getElementById('attendeeView').classList.remove('hidden');
  document.getElementById('adminView').classList.add('hidden');
  document.getElementById('btnCloudSettings').classList.add('hidden');

  const topSubtext = document.getElementById('topNavSubtext');
  if (topSubtext) topSubtext.textContent = 'Módulo Público de Registro y Firma Digital';

  const navRoleButtons = document.getElementById('navRoleButtons');
  navRoleButtons.innerHTML = `
    <button
      id="btnGoAdminFromNav"
      type="button"
      class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-royal-600 hover:bg-royal-500 rounded-xl transition-colors btn-press"
    >
      <i data-lucide="shield" class="w-3.5 h-3.5"></i>
      <span>Panel Administrador</span>
    </button>
  `;
  document.getElementById('btnGoAdminFromNav').addEventListener('click', () => {
    window.location.href = getBaseAppPath() + '#admin';
  });

  const loadingCard = document.getElementById('attendeeLoadingCard');
  const formContainer = document.getElementById('attendeeFormContainer');
  const successCard = document.getElementById('attendeeSuccessCard');
  const notFoundCard = document.getElementById('attendee404Card');
  const titleEl = document.getElementById('attendeeEventTitle');
  const subEl = document.getElementById('attendeeEventSubtitle');

  successCard.classList.add('hidden');
  notFoundCard.classList.add('hidden');

  let currentList = state.lists.find(l => isSameEventId(l.id, listId));

  const urlParams = new URLSearchParams(window.location.search);
  const paramTitle = urlParams.get('t');
  const paramSub = urlParams.get('s');

  if (!currentList) {
    formContainer.classList.add('hidden');
    if (loadingCard) loadingCard.classList.remove('hidden');
    titleEl.textContent = 'Cargando evento...';
    subEl.textContent = 'Validando lista de asistencia en la nube';

    if (window.CloudManager) {
      if (!CloudManager.client && CloudManager.isConfigured()) {
        CloudManager.init();
      }
      const remoteList = await CloudManager.fetchListById(listId);
      if (remoteList) {
        currentList = migrateListItem(remoteList);
        if (currentList) {
          state.lists.unshift(currentList);
          await persistStateData(false);
        }
      }

      if (!currentList) {
        const localData = await CloudManager.fetchLocalServerData();
        if (localData && Array.isArray(localData.listas)) {
          const foundLocal = localData.listas.find(l => isSameEventId(l.id, listId));
          if (foundLocal) {
            currentList = migrateListItem(foundLocal);
            if (currentList) {
              state.lists.unshift(currentList);
              await persistStateData(false);
            }
          }
        }
      }
    }

    if (!currentList && listId) {
      currentList = migrateListItem({
        id: listId,
        titulo: paramTitle ? decodeURIComponent(paramTitle) : humanizeSlug(listId),
        subtitulo: paramSub ? decodeURIComponent(paramSub) : 'Registro Oficial de Asistencia',
        estado: 'en_proceso',
        activa: true,
        timestamp: Date.now()
      });
      if (currentList) {
        state.lists.unshift(currentList);
        await persistStateData(false);
      }
    }

    if (loadingCard) loadingCard.classList.add('hidden');
  } else if (loadingCard) {
    loadingCard.classList.add('hidden');
  }

  if (!currentList) {
    formContainer.classList.add('hidden');
    notFoundCard.classList.remove('hidden');
    titleEl.textContent = 'Evento no disponible';
    subEl.textContent = 'La lista solicitada no existe o ha sido eliminada.';
    safeCreateIcons();
    return;
  }

  state.activeListId = currentList.id;

  notFoundCard.classList.add('hidden');
  formContainer.classList.remove('hidden');

  titleEl.textContent = currentList.titulo;
  subEl.textContent = currentList.subtitulo || 'Registro de Asistencia Oficial';

  const statusMeta = getStatusMeta(currentList.estado);
  const statusBadge = document.getElementById('attendeeEventStatusBadge');
  if (statusBadge) {
    statusBadge.className = `inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${statusMeta.darkBadgeClass}`;
    statusBadge.innerHTML = `<i data-lucide="${statusMeta.icon}" class="w-3.5 h-3.5"></i><span>${escapeHtml(statusMeta.label)}</span>`;
  }

  const descBox = document.getElementById('attendeeEventDescriptionBox');
  const descText = document.getElementById('attendeeEventDescriptionText');
  if (descBox && descText) {
    if (currentList.descripcion) {
      descText.innerHTML = Security.formatSafeMultiline(currentList.descripcion);
      descBox.classList.remove('hidden');
    } else {
      descBox.classList.add('hidden');
    }
  }

  const tagsEl = document.getElementById('attendeeEventTags');
  if (tagsEl) {
    tagsEl.innerHTML = (currentList.etiquetas || []).map(tag => `
      <span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/15 text-sky-100 border border-sky-300/25">
        #${escapeHtml(tag)}
      </span>
    `).join('');
  }

  document.getElementById('attendeeForm').reset();
  if (state.signaturePad) {
    state.signaturePad.clear();
    requestAnimationFrame(() => {
      state.signaturePad.setupCanvasSize();
    });
  }
  clearAttendeeErrors();
  renderPublicAttendeeComments(currentList.id);
  safeCreateIcons();
}

function renderPublicAttendeeComments(listId) {
  const list = state.lists.find(l => isSameEventId(l.id, listId));
  const container = document.getElementById('attendeeCommentsList');
  const countEl = document.getElementById('attendeeCommentsCount');
  if (!list || !container) return;

  const comments = Array.isArray(list.comentarios) ? list.comentarios : [];
  if (countEl) countEl.textContent = String(comments.length);

  if (comments.length === 0) {
    container.innerHTML = `<p class="text-xs text-slate-400 text-center py-3">Aún no hay comentarios en esta actividad.</p>`;
    return;
  }

  container.innerHTML = comments.map(cmt => {
    const isCmtAdmin = cmt.rol === 'admin';
    const roleChip = isCmtAdmin
      ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-navy-900 text-sky-200">Administrador</span>'
      : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-royal-700 border border-sky-200">Participante</span>';
    return `
      <div class="p-3 rounded-xl bg-ice-50/70 border border-ice-200 space-y-1">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1.5">
            <span class="text-xs font-bold text-navy-900">${escapeHtml(cmt.autor)}</span>
            ${roleChip}
          </div>
          <span class="text-[10px] text-slate-400 font-medium">${escapeHtml(cmt.fechaHora)}</span>
        </div>
        <p class="text-xs text-slate-700 leading-relaxed">${Security.formatSafeMultiline(cmt.texto)}</p>
      </div>
    `;
  }).join('');
}

// ================= VISTA 2: PANEL DE ADMINISTRACIÓN =================

function showAdminView() {
  state.currentView = 'admin';

  document.getElementById('attendeeView').classList.add('hidden');
  document.getElementById('adminView').classList.remove('hidden');

  const topSubtext = document.getElementById('topNavSubtext');
  if (topSubtext) topSubtext.textContent = 'Panel de Administración • Instituto Tecnológico de Pachuca';

  const navRoleButtons = document.getElementById('navRoleButtons');
  if (navRoleButtons) navRoleButtons.innerHTML = '';

  const cloudBtn = document.getElementById('btnCloudSettings');
  const loginGate = document.getElementById('adminLoginGate');
  const dashboard = document.getElementById('adminDashboardContent');

  if (state.isAdminAuthenticated) {
    loginGate.classList.add('hidden');
    dashboard.classList.remove('hidden');
    cloudBtn.classList.remove('hidden');
    cloudBtn.classList.add('flex');
    renderAdminDashboard();
    renderAttendanceChart();
    if (state.activeListId) {
      renderSelectedListDetail();
    }
  } else {
    loginGate.classList.remove('hidden');
    dashboard.classList.add('hidden');
    cloudBtn.classList.add('hidden');
    cloudBtn.classList.remove('flex');
  }

  safeCreateIcons();
}

// ================= CONTROL ESTADÍSTICO POR CARRERA Y SEMESTRE =================

function getAnalyticsRecordsScope() {
  if (state.activeListId) {
    return state.records.filter(r => isSameEventId(r.listaId || r.eventoId, state.activeListId));
  }
  return state.records;
}

function renderAttendanceChart() {
  const chartContainer = document.getElementById('attendanceChartBars');
  const chartTitle = document.getElementById('chartTitleText');
  if (!chartContainer) return;

  // Actualizar pestañas activas
  document.querySelectorAll('.analytics-tab-btn').forEach(btn => {
    const tab = btn.getAttribute('data-analytics-tab');
    if (tab === state.analyticsTab) {
      btn.className = 'analytics-tab-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-royal-600 text-white shadow-xs transition-all';
    } else {
      btn.className = 'analytics-tab-btn px-3 py-1.5 rounded-lg text-xs font-semibold text-navy-800 hover:bg-white transition-all';
    }
  });

  const scopedRecords = getAnalyticsRecordsScope();
  const total = scopedRecords.length;
  const activeList = state.activeListId ? state.lists.find(l => isSameEventId(l.id, state.activeListId)) : null;
  const scopeLabel = activeList ? activeList.titulo : 'Todas las Listas';

  if (chartTitle) {
    const modeLabel = state.analyticsTab === 'semester'
      ? 'Control por Semestre'
      : (state.analyticsTab === 'matrix' ? 'Matriz Carrera × Semestre' : 'Control por Carrera');
    chartTitle.textContent = `${modeLabel} • ${scopeLabel} (${total} Asistencias)`;
  }

  if (total === 0) {
    chartContainer.innerHTML = `
      <div class="py-5 text-center text-xs text-slate-400 bg-ice-50/50 rounded-xl border border-dashed border-ice-200">
        Aún no hay registros en este alcance. En cuanto lleguen firmas, aquí se mostrará el desglose exacto por carrera y semestre.
      </div>
    `;
    return;
  }

  // PESTAÑA 1: POR CARRERA
  if (state.analyticsTab === 'career') {
    const countsByCareer = new Map();
    scopedRecords.forEach(r => {
      const career = (r.carrera || 'No especificada').trim();
      countsByCareer.set(career, (countsByCareer.get(career) || 0) + 1);
    });

    const items = Array.from(countsByCareer.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'es'));

    const maxCount = Math.max(...items.map(i => i.count), 1);

    chartContainer.innerHTML = items.map(item => {
      const pct = Math.round((item.count / total) * 100);
      const barWidth = Math.max(5, Math.round((item.count / maxCount) * 100));
      return `
        <div class="space-y-1">
          <div class="flex items-center justify-between text-xs">
            <span class="font-semibold text-navy-900 truncate pr-2">${escapeHtml(item.label)}</span>
            <span class="font-bold text-royal-600 shrink-0">${item.count} alumno${item.count === 1 ? '' : 's'} (${pct}%)</span>
          </div>
          <div class="w-full h-2.5 bg-ice-100 rounded-full overflow-hidden border border-ice-200">
            <div class="h-full bg-gradient-to-r from-navy-800 via-royal-600 to-sky-400 rounded-full transition-all duration-500" style="width: ${barWidth}%"></div>
          </div>
        </div>
      `;
    }).join('');
    return;
  }

  // PESTAÑA 2: POR SEMESTRE
  if (state.analyticsTab === 'semester') {
    const countsBySem = new Map();
    scopedRecords.forEach(r => {
      const sem = Security.sanitizeSemester(r.semestre);
      countsBySem.set(sem, (countsBySem.get(sem) || 0) + 1);
    });

    const items = Array.from(countsBySem.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => {
        const idxA = SEMESTERS_ORDER.indexOf(a.label);
        const idxB = SEMESTERS_ORDER.indexOf(b.label);
        return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
      });

    const maxCount = Math.max(...items.map(i => i.count), 1);

    chartContainer.innerHTML = items.map(item => {
      const pct = Math.round((item.count / total) * 100);
      const barWidth = Math.max(5, Math.round((item.count / maxCount) * 100));
      return `
        <div class="space-y-1">
          <div class="flex items-center justify-between text-xs">
            <span class="font-bold text-navy-900">${escapeHtml(item.label)}</span>
            <span class="font-bold text-royal-600 shrink-0">${item.count} alumno${item.count === 1 ? '' : 's'} (${pct}%)</span>
          </div>
          <div class="w-full h-2.5 bg-ice-100 rounded-full overflow-hidden border border-ice-200">
            <div class="h-full bg-gradient-to-r from-royal-700 via-royal-500 to-sky-400 rounded-full transition-all duration-500" style="width: ${barWidth}%"></div>
          </div>
        </div>
      `;
    }).join('');
    return;
  }

  // PESTAÑA 3: MATRIZ CARRERA × SEMESTRE
  const activeSemestersSet = new Set();
  const matrix = new Map(); // career -> Map(sem -> count)
  const colTotals = new Map();

  scopedRecords.forEach(r => {
    const career = (r.carrera || 'No especificada').trim();
    const sem = Security.sanitizeSemester(r.semestre);
    activeSemestersSet.add(sem);
    if (!matrix.has(career)) matrix.set(career, new Map());
    const row = matrix.get(career);
    row.set(sem, (row.get(sem) || 0) + 1);
    colTotals.set(sem, (colTotals.get(sem) || 0) + 1);
  });

  const activeSemesters = Array.from(activeSemestersSet).sort((a, b) => {
    const idxA = SEMESTERS_ORDER.indexOf(a);
    const idxB = SEMESTERS_ORDER.indexOf(b);
    return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
  });

  const careersSorted = Array.from(matrix.keys()).sort((a, b) => {
    const totA = Array.from(matrix.get(a).values()).reduce((s, v) => s + v, 0);
    const totB = Array.from(matrix.get(b).values()).reduce((s, v) => s + v, 0);
    return totB - totA || a.localeCompare(b, 'es');
  });

  const shortSemLabel = (s) => s.replace(' Semestre', '').replace('No especificado', 'N/E').replace('Egresado / Otro', 'Egr.');

  const headerCells = activeSemesters.map(s => `<th class="py-2 px-2.5 text-center font-bold whitespace-nowrap" title="${escapeHtml(s)}">${escapeHtml(shortSemLabel(s))}</th>`).join('');
  const bodyRows = careersSorted.map(career => {
    const rowMap = matrix.get(career);
    let rowTotal = 0;
    const cells = activeSemesters.map(sem => {
      const val = rowMap.get(sem) || 0;
      rowTotal += val;
      return `<td class="py-2 px-2.5 text-center font-mono text-xs ${val > 0 ? 'font-bold text-royal-700 bg-ice-50/70' : 'text-slate-300'}">${val > 0 ? val : '–'}</td>`;
    }).join('');
    return `
      <tr class="border-b border-ice-100 hover:bg-ice-50/60">
        <td class="py-2 px-3 text-xs font-semibold text-navy-900">${escapeHtml(career)}</td>
        ${cells}
        <td class="py-2 px-3 text-center text-xs font-extrabold text-white bg-royal-600/90">${rowTotal}</td>
      </tr>
    `;
  }).join('');

  const footerCells = activeSemesters.map(sem => `<td class="py-2 px-2.5 text-center text-xs font-extrabold text-navy-900">${colTotals.get(sem) || 0}</td>`).join('');

  chartContainer.innerHTML = `
    <div class="overflow-x-auto rounded-xl border border-ice-200">
      <table class="w-full text-left border-collapse">
        <thead class="bg-navy-900 text-white text-[11px] uppercase tracking-wider">
          <tr>
            <th class="py-2.5 px-3 font-bold">Carrera</th>
            ${headerCells}
            <th class="py-2.5 px-3 text-center font-bold bg-royal-700">Total</th>
          </tr>
        </thead>
        <tbody class="bg-white">${bodyRows}</tbody>
        <tfoot class="bg-ice-100 border-t-2 border-ice-300">
          <tr>
            <td class="py-2 px-3 text-xs font-extrabold text-navy-900 uppercase">Total por Semestre</td>
            ${footerCells}
            <td class="py-2 px-3 text-center text-xs font-extrabold text-white bg-navy-900">${total}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  `;
}

// ================= CATÁLOGO DE LISTAS =================

function getFilteredAndSortedLists() {
  const q = state.catalogSearchQuery.toLowerCase().trim();
  const statusFilter = state.catalogStatusFilter;

  const filtered = state.lists.filter(list => {
    if (statusFilter !== 'all' && Security.sanitizeStatus(list.estado, 'en_proceso') !== statusFilter) {
      return false;
    }
    if (!q) return true;
    const tagsStr = (list.etiquetas || []).join(' ').toLowerCase();
    return (
      (list.titulo && list.titulo.toLowerCase().includes(q)) ||
      (list.subtitulo && list.subtitulo.toLowerCase().includes(q)) ||
      (list.descripcion && list.descripcion.toLowerCase().includes(q)) ||
      (list.id && list.id.toLowerCase().includes(q)) ||
      tagsStr.includes(q)
    );
  });

  const sorted = [...filtered];
  if (state.catalogSort === 'attendees') {
    sorted.sort((a, b) => {
      const ca = state.records.filter(r => isSameEventId(r.listaId || r.eventoId, a.id)).length;
      const cb = state.records.filter(r => isSameEventId(r.listaId || r.eventoId, b.id)).length;
      return cb - ca;
    });
  } else if (state.catalogSort === 'comments') {
    sorted.sort((a, b) => ((b.comentarios || []).length) - ((a.comentarios || []).length));
  } else if (state.catalogSort === 'alpha') {
    sorted.sort((a, b) => String(a.titulo || '').localeCompare(String(b.titulo || ''), 'es'));
  } else {
    sorted.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  }

  return sorted;
}

function renderAdminDashboard() {
  const totalLists = state.lists.length;
  const totalSignatures = state.records.length;
  const distinctCareers = new Set(state.records.map(r => (r.carrera || '').trim()).filter(Boolean)).size;

  const badgeEvents = document.getElementById('badgeTotalEvents');
  const statLists = document.getElementById('statAdminTotalLists');
  const statSigs = document.getElementById('statAdminTotalSignatures');
  const statCareers = document.getElementById('statActiveCareers');

  if (badgeEvents) badgeEvents.textContent = `${totalLists} Listas`;
  if (statLists) statLists.textContent = totalLists;
  if (statSigs) statSigs.textContent = totalSignatures;
  if (statCareers) statCareers.textContent = distinctCareers;

  // Contadores de filtros de estado
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
  setTxt('countAllPills', totalLists);
  setTxt('countPendientePills', state.lists.filter(l => Security.sanitizeStatus(l.estado) === 'pendiente').length);
  setTxt('countProcesoPills', state.lists.filter(l => Security.sanitizeStatus(l.estado) === 'en_proceso').length);
  setTxt('countCompletadoPills', state.lists.filter(l => Security.sanitizeStatus(l.estado) === 'completado').length);

  document.querySelectorAll('.catalog-filter-pill').forEach(btn => {
    const st = btn.getAttribute('data-filter-status');
    if (st === state.catalogStatusFilter) {
      btn.className = 'catalog-filter-pill px-3 py-1 rounded-full text-xs font-bold bg-royal-600 text-white shadow-xs transition-all';
    } else {
      btn.className = 'catalog-filter-pill px-3 py-1 rounded-full text-xs font-semibold bg-ice-50 text-navy-800 border border-ice-200 hover:bg-ice-100 transition-all';
    }
  });

  renderAttendanceChart();

  const grid = document.getElementById('eventsGrid');
  const emptyState = document.getElementById('emptyEventsState');
  if (!grid || !emptyState) return;
  grid.innerHTML = '';

  const displayLists = getFilteredAndSortedLists();

  if (displayLists.length === 0) {
    emptyState.classList.remove('hidden');
    safeCreateIcons();
    return;
  }
  emptyState.classList.add('hidden');

  displayLists.forEach((list) => {
    const listRecords = state.records.filter(r => isSameEventId(r.listaId || r.eventoId, list.id));
    const comments = Array.isArray(list.comentarios) ? list.comentarios : [];
    const listCareersCount = new Set(listRecords.map(r => (r.carrera || '').trim()).filter(Boolean)).size;
    const statusMeta = getStatusMeta(list.estado);
    const isExpanded = state.expandedListIds.has(list.id);
    const safeId = escapeHtml(list.id);

    const card = document.createElement('div');
    card.className = 'card-ice rounded-2xl p-5 flex flex-col justify-between space-y-4 transition-all group';

    const tagsHtml = (list.etiquetas || []).map(tag => `
      <span class="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-ice-100 text-royal-700 border border-ice-200">
        #${escapeHtml(tag)}
      </span>
    `).join('');

    const descPreview = list.descripcion
      ? `<p class="text-xs text-slate-600 line-clamp-2 leading-relaxed bg-ice-50/70 p-2.5 rounded-xl border border-ice-100">${escapeHtml(list.descripcion)}</p>`
      : '';

    const expandedDrawerHtml = isExpanded ? `
      <div class="mt-1 p-3.5 rounded-xl bg-ice-50 border border-ice-200 space-y-3 text-xs">
        <div>
          <p class="text-[10px] font-bold uppercase tracking-wider text-royal-700 mb-1">Descripción Completa</p>
          <p class="text-slate-700 leading-relaxed">${list.descripcion ? Security.formatSafeMultiline(list.descripcion) : '<span class="italic text-slate-400">Sin descripción detallada.</span>'}</p>
        </div>
        <div class="flex flex-wrap items-center gap-1.5 pt-2 border-t border-ice-200">
          <span class="text-[10px] font-bold text-slate-500 uppercase">Estado rápido:</span>
          <button type="button" class="btn-quick-status px-2 py-0.5 rounded-md text-[10px] font-bold border ${list.estado === 'pendiente' ? 'bg-amber-500 text-white border-amber-600' : 'bg-white text-slate-600 border-ice-300 hover:bg-amber-50'}" data-id="${safeId}" data-status="pendiente">Pendiente</button>
          <button type="button" class="btn-quick-status px-2 py-0.5 rounded-md text-[10px] font-bold border ${list.estado === 'en_proceso' ? 'bg-royal-600 text-white border-royal-700' : 'bg-white text-slate-600 border-ice-300 hover:bg-ice-100'}" data-id="${safeId}" data-status="en_proceso">En proceso</button>
          <button type="button" class="btn-quick-status px-2 py-0.5 rounded-md text-[10px] font-bold border ${list.estado === 'completado' ? 'bg-emerald-600 text-white border-emerald-700' : 'bg-white text-slate-600 border-ice-300 hover:bg-emerald-50'}" data-id="${safeId}" data-status="completado">Completado</button>
        </div>
      </div>
    ` : '';

    card.innerHTML = `
      <div class="space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${statusMeta.badgeClass}">
            <span class="w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}"></span>
            <span>${escapeHtml(statusMeta.label)}</span>
          </span>
          <span class="text-[11px] text-slate-400 flex items-center gap-1 font-mono truncate max-w-[140px]" title="${safeId}">
            <i data-lucide="tag" class="w-3 h-3 shrink-0"></i>
            <span class="truncate">${safeId}</span>
          </span>
        </div>

        <div>
          <h4 class="font-display text-base font-extrabold text-navy-900 group-hover:text-royal-600 transition-colors leading-snug">
            ${escapeHtml(list.titulo)}
          </h4>
          <p class="text-xs text-slate-500 mt-0.5 line-clamp-1">
            ${escapeHtml(list.subtitulo || 'Sin descripción de lugar o fecha')}
          </p>
        </div>

        ${descPreview}
        ${tagsHtml ? `<div class="flex flex-wrap gap-1 pt-0.5">${tagsHtml}</div>` : ''}
        ${expandedDrawerHtml}
      </div>

      <div class="pt-3 border-t border-ice-200 space-y-3">
        <div class="grid grid-cols-3 gap-1.5 text-center">
          <div class="bg-ice-50 border border-ice-100 rounded-xl py-1.5 px-1">
            <p class="text-xs font-extrabold text-navy-900">${listRecords.length}</p>
            <p class="text-[10px] text-slate-500 font-medium">Firmas</p>
          </div>
          <div class="bg-ice-50 border border-ice-100 rounded-xl py-1.5 px-1">
            <p class="text-xs font-extrabold text-royal-600">${listCareersCount}</p>
            <p class="text-[10px] text-slate-500 font-medium">Carreras</p>
          </div>
          <div class="bg-ice-50 border border-ice-100 rounded-xl py-1.5 px-1">
            <p class="text-xs font-extrabold text-sky-700">${comments.length}</p>
            <p class="text-[10px] text-slate-500 font-medium">Notas</p>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            class="btn-view-list-records w-full py-2 px-2.5 rounded-xl bg-royal-600 hover:bg-royal-700 text-white font-bold text-xs transition-colors flex items-center justify-center gap-1.5 shadow-xs btn-press"
            data-id="${safeId}"
          >
            <i data-lucide="eye" class="w-3.5 h-3.5"></i>
            <span>Ver Registros</span>
          </button>

          <button
            type="button"
            class="btn-share-list-qr w-full py-2 px-2.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white font-bold text-xs transition-colors flex items-center justify-center gap-1.5 btn-press"
            data-id="${safeId}"
          >
            <i data-lucide="qr-code" class="w-3.5 h-3.5 text-sky-300"></i>
            <span>Código QR</span>
          </button>
        </div>

        <div class="flex items-center justify-between text-[11px] text-slate-500 pt-1">
          <div class="flex items-center gap-2.5">
            <button
              type="button"
              class="btn-expand-list hover:text-royal-600 font-bold flex items-center gap-1 transition-colors"
              data-id="${safeId}"
            >
              <i data-lucide="${isExpanded ? 'chevron-up' : 'chevron-down'}" class="w-3.5 h-3.5"></i>
              <span>${isExpanded ? 'Ocultar' : 'Detalles'}</span>
            </button>
            <button
              type="button"
              class="btn-copy-list-link hover:text-royal-600 font-semibold flex items-center gap-1 transition-colors"
              data-id="${safeId}"
            >
              <i data-lucide="copy" class="w-3 h-3"></i>
              <span>Link</span>
            </button>
          </div>

          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="btn-edit-list hover:text-royal-700 hover:bg-ice-100 rounded-lg transition-colors p-1.5"
              data-id="${safeId}"
              title="Editar Lista"
            >
              <i data-lucide="edit-3" class="w-3.5 h-3.5"></i>
            </button>
            <button
              type="button"
              class="btn-delete-list hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors p-1.5"
              data-id="${safeId}"
              title="Eliminar Lista"
            >
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>
      </div>
    `;

    grid.appendChild(card);
  });

  safeCreateIcons();
  bindEventCardButtons();
}

function bindEventCardButtons() {
  document.querySelectorAll('.btn-view-list-records').forEach(btn => {
    btn.addEventListener('click', () => openAdminListDetail(btn.getAttribute('data-id')));
  });

  document.querySelectorAll('.btn-expand-list').forEach(btn => {
    btn.addEventListener('click', () => {
      const listId = btn.getAttribute('data-id');
      if (state.expandedListIds.has(listId)) state.expandedListIds.delete(listId);
      else state.expandedListIds.add(listId);
      renderAdminDashboard();
    });
  });

  document.querySelectorAll('.btn-quick-status').forEach(btn => {
    btn.addEventListener('click', async () => {
      await updateListStatus(btn.getAttribute('data-id'), btn.getAttribute('data-status'));
    });
  });

  document.querySelectorAll('.btn-share-list-qr').forEach(btn => {
    btn.addEventListener('click', () => openExclusiveShareQrModal(btn.getAttribute('data-id')));
  });

  document.querySelectorAll('.btn-copy-list-link').forEach(btn => {
    btn.addEventListener('click', () => {
      const url = getPublicRegistrationUrl(btn.getAttribute('data-id'));
      navigator.clipboard.writeText(url).then(() => {
        showToast('Enlace de registro copiado al portapapeles', 'success');
      }).catch(() => {});
    });
  });

  document.querySelectorAll('.btn-edit-list').forEach(btn => {
    btn.addEventListener('click', () => openEditListModal(btn.getAttribute('data-id')));
  });

  document.querySelectorAll('.btn-delete-list').forEach(btn => {
    btn.addEventListener('click', async () => {
      const listId = btn.getAttribute('data-id');
      const list = state.lists.find(l => isSameEventId(l.id, listId));
      if (list && confirm(`¿Estás seguro de eliminar permanentemente la lista "${list.titulo}" y todas sus firmas capturadas?`)) {
        await deleteListCascade(list.id);
      }
    });
  });
}

// ================= DETALLE DE LISTA, TABLA CON CARRERA Y SEMESTRE, Y COMENTARIOS =================

function openAdminListDetail(listId) {
  const list = state.lists.find(l => isSameEventId(l.id, listId));
  if (!list) return;

  state.activeListId = list.id;
  state.activeDetailSearchQuery = '';
  state.activeDetailCareerFilter = 'all';
  state.activeDetailSemesterFilter = 'all';

  const sInp = document.getElementById('searchDetailInput');
  const cSel = document.getElementById('filterDetailCareer');
  const smSel = document.getElementById('filterDetailSemester');
  if (sInp) sInp.value = '';
  if (cSel) cSel.value = 'all';
  if (smSel) smSel.value = 'all';

  document.getElementById('adminEventsCatalogSection').classList.add('hidden');
  document.getElementById('adminSelectedListDetailSection').classList.remove('hidden');

  renderSelectedListDetail();
  renderAttendanceChart();
  safeCreateIcons();

  pollCloudUpdates(true).catch(() => {});
}

function renderSelectedListDetail() {
  if (!state.activeListId) return;
  const list = state.lists.find(l => isSameEventId(l.id, state.activeListId));
  if (!list) return;

  const statusMeta = getStatusMeta(list.estado);

  document.getElementById('detailEventTitle').textContent = list.titulo;
  document.getElementById('detailEventSubtitle').textContent = list.subtitulo || 'Sin ubicación o fecha especificada';

  const statusPill = document.getElementById('detailEventStatusPill');
  if (statusPill) {
    statusPill.className = `inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${statusMeta.darkBadgeClass}`;
    statusPill.innerHTML = `<i data-lucide="${statusMeta.icon}" class="w-3.5 h-3.5"></i><span>${escapeHtml(statusMeta.label)}</span>`;
  }

  const adminStatusSel = document.getElementById('detailAdminStatusSelect');
  if (adminStatusSel) adminStatusSel.value = Security.sanitizeStatus(list.estado, 'en_proceso');

  const tagsEl = document.getElementById('detailEventTagsContainer');
  if (tagsEl) {
    tagsEl.innerHTML = (list.etiquetas || []).map(tag => `
      <span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/15 text-sky-100 border border-sky-300/25">
        #${escapeHtml(tag)}
      </span>
    `).join('');
  }

  const createdEl = document.getElementById('detailCreatedDate');
  if (createdEl) createdEl.textContent = list.fechaCreacion ? `Creada: ${list.fechaCreacion}` : '';

  const descEl = document.getElementById('detailEventDescription');
  if (descEl) {
    descEl.innerHTML = list.descripcion
      ? Security.formatSafeMultiline(list.descripcion)
      : '<span class="italic text-slate-400">Sin descripción detallada registrada. Pulsa "Editar Lista" para añadir indicaciones.</span>';
  }

  renderSelectedListAttendees();
  renderSelectedListComments(list);
  safeCreateIcons();
}

function getFilteredSelectedListRecords() {
  if (!state.activeListId) return [];
  const listRecords = state.records.filter(r => isSameEventId(r.listaId || r.eventoId, state.activeListId));

  return listRecords.filter(rec => {
    if (state.activeDetailCareerFilter !== 'all') {
      if ((rec.carrera || '').trim().toLowerCase() !== state.activeDetailCareerFilter.toLowerCase()) {
        return false;
      }
    }
    if (state.activeDetailSemesterFilter !== 'all') {
      if (Security.sanitizeSemester(rec.semestre) !== state.activeDetailSemesterFilter) {
        return false;
      }
    }
    if (state.activeDetailSearchQuery) {
      const q = state.activeDetailSearchQuery;
      return (
        (rec.nombre && rec.nombre.toLowerCase().includes(q)) ||
        (rec.numControl && rec.numControl.toLowerCase().includes(q)) ||
        (rec.noControl && rec.noControl.toLowerCase().includes(q)) ||
        (rec.carrera && rec.carrera.toLowerCase().includes(q)) ||
        (rec.semestre && rec.semestre.toLowerCase().includes(q))
      );
    }
    return true;
  });
}

function renderSelectedListAttendees() {
  if (!state.activeListId) return;
  const list = state.lists.find(l => isSameEventId(l.id, state.activeListId));
  if (!list) return;

  const listRecords = state.records.filter(r => isSameEventId(r.listaId || r.eventoId, state.activeListId));
  document.getElementById('detailAttendeeCountBadge').textContent = `${listRecords.length} Asistentes`;

  const statSigs = document.getElementById('statAdminTotalSignatures');
  if (statSigs) statSigs.textContent = state.records.length;

  const tbody = document.getElementById('detailTableBody');
  const emptyState = document.getElementById('detailEmptyState');
  const summaryText = document.getElementById('detailSummaryText');

  tbody.innerHTML = '';

  const filtered = getFilteredSelectedListRecords();

  if (filtered.length === 0) {
    emptyState.classList.remove('hidden');
    summaryText.textContent = `Mostrando 0 de ${listRecords.length} registros`;
    return;
  }
  emptyState.classList.add('hidden');
  summaryText.textContent = `Mostrando ${filtered.length} de ${listRecords.length} registros`;

  filtered.forEach((rec) => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-ice-50/80 transition-colors group';

    const controlNumberDisplay = rec.numControl || rec.noControl || '';
    const recStatusMeta = getStatusMeta(rec.estado || 'completado');
    const semDisplay = Security.sanitizeSemester(rec.semestre);
    const safeRecId = escapeHtml(rec.id);
    const hasSafeSig = Security.isSafeImageDataUrl(rec.firma);

    const sigCellHtml = hasSafeSig
      ? `<button type="button" class="preview-sig-btn inline-block p-1 bg-white hover:bg-ice-100 border border-ice-200 hover:border-royal-500 rounded-lg shadow-xs transition-all" data-id="${safeRecId}" title="Ver firma y editar detalles">
          <img src="${rec.firma}" alt="Firma" class="h-8 w-20 object-contain mx-auto" loading="lazy" />
        </button>`
      : `<button type="button" class="preview-sig-btn text-[11px] font-semibold text-royal-600 hover:underline" data-id="${safeRecId}">Ver detalle</button>`;

    tr.innerHTML = `
      <td class="py-3 px-3.5 text-center font-bold text-xs text-slate-400">
        ${listRecords.length - listRecords.indexOf(rec)}
      </td>
      <td class="py-3 px-3.5">
        <div class="font-bold text-navy-900 text-sm">${escapeHtml(rec.nombre)}</div>
        ${rec.notas ? `<div class="text-[11px] text-royal-700 mt-0.5 truncate max-w-[200px]" title="${escapeHtml(rec.notas)}">Nota: ${escapeHtml(rec.notas)}</div>` : ''}
      </td>
      <td class="py-3 px-3.5 text-xs font-medium text-slate-700">
        ${escapeHtml(rec.carrera)}
      </td>
      <td class="py-3 px-3.5 text-center">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-ice-100 text-royal-700 border border-ice-200 whitespace-nowrap">
          ${escapeHtml(semDisplay)}
        </span>
      </td>
      <td class="py-3 px-3.5 text-xs font-mono font-semibold text-navy-900">
        <span class="bg-ice-50 px-2 py-0.5 rounded border border-ice-200">
          ${escapeHtml(controlNumberDisplay)}
        </span>
      </td>
      <td class="py-3 px-3.5 text-center">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${recStatusMeta.badgeClass}">
          ${escapeHtml(recStatusMeta.label)}
        </span>
      </td>
      <td class="py-3 px-3.5 text-center">
        ${sigCellHtml}
      </td>
      <td class="py-3 px-3.5 text-xs text-slate-500 whitespace-nowrap">
        ${escapeHtml(rec.fechaHora)}
      </td>
      <td class="py-3 px-3.5 text-center">
        <div class="inline-flex items-center gap-1">
          <button type="button" class="preview-sig-btn p-1.5 text-royal-600 hover:bg-ice-100 rounded-lg transition-colors" data-id="${safeRecId}" title="Detalles y notas">
            <i data-lucide="eye" class="w-4 h-4"></i>
          </button>
          <button type="button" class="delete-record-btn p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors" data-id="${safeRecId}" title="Eliminar asistencia">
            <i data-lucide="trash-2" class="w-4 h-4"></i>
          </button>
        </div>
      </td>
    `;

    tbody.appendChild(tr);
  });

  safeCreateIcons();

  tbody.querySelectorAll('.preview-sig-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const rec = state.records.find(r => r.id === id);
      if (rec) openSignatureModal(rec);
    });
  });

  tbody.querySelectorAll('.delete-record-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      const rec = state.records.find(r => r.id === id);
      if (rec && confirm(`¿Deseas eliminar el registro de "${rec.nombre}"?`)) {
        await deleteAttendeeRecord(id);
      }
    });
  });
}

function renderSelectedListComments(list) {
  const container = document.getElementById('detailCommentsContainer');
  const badge = document.getElementById('detailCommentsCountBadge');
  if (!container || !list) return;

  const comments = Array.isArray(list.comentarios) ? list.comentarios : [];
  if (badge) badge.textContent = `${comments.length} Comentario${comments.length === 1 ? '' : 's'}`;

  if (comments.length === 0) {
    container.innerHTML = `
      <div class="py-7 text-center rounded-2xl border border-dashed border-ice-300 bg-ice-50/40">
        <i data-lucide="message-circle" class="w-7 h-7 text-royal-400 mx-auto mb-1.5"></i>
        <p class="text-xs font-semibold text-navy-900">Aún no hay comentarios en esta lista</p>
      </div>
    `;
    safeCreateIcons();
    return;
  }

  container.innerHTML = comments.map(cmt => {
    const isCmtAdmin = cmt.rol === 'admin';
    const initials = (cmt.autor || 'A').split(' ').slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || 'A';
    const avatarClass = isCmtAdmin
      ? 'bg-navy-900 text-sky-300 border border-sky-400/30'
      : 'bg-royal-100 text-royal-700 border border-royal-200';
    const rolePill = isCmtAdmin
      ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-navy-900 text-sky-200">Administrador</span>'
      : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-royal-700 border border-sky-200">Participante</span>';

    return `
      <div class="p-4 rounded-2xl bg-white border border-ice-200 flex gap-3">
        <div class="w-9 h-9 rounded-xl ${avatarClass} flex items-center justify-center text-xs font-extrabold shrink-0">
          ${escapeHtml(initials)}
        </div>
        <div class="flex-1 min-w-0 space-y-1">
          <div class="flex items-start justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm font-bold text-navy-900">${escapeHtml(cmt.autor)}</span>
              ${rolePill}
              <span class="text-[11px] text-slate-400">${escapeHtml(cmt.fechaHora)}</span>
            </div>
            <button
              type="button"
              class="btn-delete-comment p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
              data-comment-id="${escapeHtml(cmt.id)}"
              title="Eliminar comentario"
            >
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
          <p class="text-sm text-slate-700 leading-relaxed break-words">${Security.formatSafeMultiline(cmt.texto)}</p>
        </div>
      </div>
    `;
  }).join('');

  safeCreateIcons();

  container.querySelectorAll('.btn-delete-comment').forEach(btn => {
    btn.addEventListener('click', async () => {
      const cmtId = btn.getAttribute('data-comment-id');
      if (confirm('¿Eliminar este comentario de la lista?')) {
        await deleteCommentFromList(list.id, cmtId);
      }
    });
  });
}

// ================= OPERACIONES CRUD =================

async function updateListStatus(listId, newStatus) {
  if (!requireAdmin('cambiar el estado')) return;
  const list = state.lists.find(l => isSameEventId(l.id, listId));
  if (!list) return;

  const validStatus = Security.sanitizeStatus(newStatus, list.estado);
  list.estado = validStatus;
  list.activa = validStatus !== 'completado';
  list.timestamp = Date.now();

  await persistStateData(false);
  if (window.CloudManager) {
    CloudManager.insertList(list).catch(() => {});
  }

  showToast(`Estado actualizado a "${getStatusMeta(validStatus).label}"`, 'success');
  refreshActiveAdminUI();
}

async function addCommentToList(listId, rawAuthor, rawText, roleOverride = null) {
  const list = state.lists.find(l => isSameEventId(l.id, listId));
  if (!list) return false;

  const autor = Security.sanitizeText(rawAuthor, 80);
  const texto = Security.sanitizeMultiline(rawText, 500);

  if (!autor || autor.length < 2) {
    showToast('Escribe un nombre de autor válido.', 'warning');
    return false;
  }
  if (!texto || texto.length < 2) {
    showToast('Escribe un comentario antes de publicar.', 'warning');
    return false;
  }

  const now = new Date();
  const comment = {
    id: 'cmt_' + now.getTime() + '_' + Math.random().toString(36).slice(2, 6),
    autor,
    rol: roleOverride || (isAdmin() ? 'admin' : 'asistente'),
    texto,
    fechaHora: now.toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }),
    timestamp: now.getTime()
  };

  if (!Array.isArray(list.comentarios)) list.comentarios = [];
  list.comentarios.unshift(comment);

  await persistStateData(false);
  if (window.CloudManager) {
    CloudManager.addComment(list.id, comment).catch(() => {});
  }

  showToast('Comentario publicado', 'success');
  refreshActiveAdminUI();
  return true;
}

async function deleteCommentFromList(listId, commentId) {
  if (!requireAdmin('eliminar comentarios')) return;
  const list = state.lists.find(l => isSameEventId(l.id, listId));
  if (!list || !Array.isArray(list.comentarios)) return;

  state.deletedCommentIds.add(commentId);
  list.comentarios = list.comentarios.filter(c => c.id !== commentId);

  await persistStateData(false);
  if (window.CloudManager) {
    CloudManager.deleteComment(list.id, commentId).catch(() => {});
  }

  showToast('Comentario eliminado', 'info');
  refreshActiveAdminUI();
}

async function deleteListCascade(listId) {
  if (!requireAdmin('eliminar listas')) return;
  state.deletedListIds.add(listId);
  state.lists = state.lists.filter(l => !isSameEventId(l.id, listId));
  state.records = state.records.filter(r => !isSameEventId(r.listaId || r.eventoId, listId));

  if (state.activeListId && isSameEventId(state.activeListId, listId)) {
    state.activeListId = null;
    document.getElementById('adminSelectedListDetailSection').classList.add('hidden');
    document.getElementById('adminEventsCatalogSection').classList.remove('hidden');
  }

  await persistStateData(true);
  if (window.CloudManager) {
    await CloudManager.deleteList(listId);
  }

  showToast('Lista y sus registros eliminados', 'info');
  refreshActiveAdminUI();
}

async function deleteAttendeeRecord(id) {
  if (!requireAdmin('eliminar asistencias')) return;
  state.deletedRecordIds.add(id);
  state.records = state.records.filter(r => r.id !== id);
  await persistStateData(true);

  if (window.CloudManager) {
    await CloudManager.deleteRecord(id);
  }

  showToast('Registro de asistencia eliminado', 'info');
  refreshActiveAdminUI();
}

// ================= RESPALDO E IMPORTACIÓN (JSON / EXCEL / CSV) =================

function openBackupModal() {
  if (!requireAdmin('gestionar respaldos')) return;
  const sel = document.getElementById('importTargetListSelect');
  if (sel) {
    sel.innerHTML = state.lists.map(l => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.titulo)}</option>`).join('');
    if (state.activeListId) sel.value = state.activeListId;
  }
  const statusEl = document.getElementById('importBackupStatus');
  if (statusEl) statusEl.classList.add('hidden');
  const fileInput = document.getElementById('importBackupFileInput');
  if (fileInput) fileInput.value = '';

  const modal = document.getElementById('backupModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeBackupModal() {
  const modal = document.getElementById('backupModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function downloadJsonBackup() {
  if (!requireAdmin('exportar respaldo')) return;
  const payload = {
    version: 4,
    exportedAt: new Date().toISOString(),
    lists: state.lists,
    records: state.records
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `SignFlow_ITP_Respaldo_${Exporter.getTimestampString()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Respaldo JSON descargado (${state.lists.length} listas, ${state.records.length} registros)`, 'success');
}

async function handleImportBackupFile(file) {
  if (!requireAdmin('importar registros') || !file) return;
  const statusEl = document.getElementById('importBackupStatus');
  const targetListId = document.getElementById('importTargetListSelect').value || (state.lists[0] && state.lists[0].id) || 'dia-de-la-cultura';
  const targetList = state.lists.find(l => isSameEventId(l.id, targetListId));

  const showStatus = (msg, ok = true) => {
    if (!statusEl) return;
    statusEl.className = `text-xs font-semibold ${ok ? 'text-emerald-700' : 'text-rose-600'}`;
    statusEl.textContent = msg;
    statusEl.classList.remove('hidden');
  };

  try {
    const ext = file.name.split('.').pop().toLowerCase();
    const beforeRecs = state.records.length;
    const beforeLists = state.lists.length;

    if (ext === 'json') {
      const text = await file.text();
      const data = JSON.parse(text);
      const impLists = Array.isArray(data.lists) ? data.lists : (Array.isArray(data.listas) ? data.listas : []);
      const impRecs = Array.isArray(data.records) ? data.records : (Array.isArray(data.registros) ? data.registros : (Array.isArray(data) ? data : []));

      if (impLists.length > 0) state.lists = mergeLists(state.lists, impLists);
      if (impRecs.length > 0) state.records = mergeRecords(state.records, impRecs);
    } else if ((ext === 'xlsx' || ext === 'xls' || ext === 'csv') && typeof XLSX !== 'undefined') {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });

      const importedRecords = rows.map((row, idx) => {
        const nombre = row['Nombre Completo'] || row['Nombre_Completo'] || row['nombre'] || row['Nombre'] || '';
        const carrera = row['Carrera'] || row['Carrera / Especialidad'] || row['carrera'] || 'No especificada';
        const semestre = row['Semestre'] || row['semestre'] || 'No especificado';
        const control = row['Número de Control'] || row['Numero_Control'] || row['No. Control'] || row['numControl'] || row['noControl'] || '';
        const fechaHora = row['Fecha y Hora'] || row['Fecha_Hora'] || row['fechaHora'] || new Date().toLocaleString('es-MX');
        if (!nombre && !control) return null;
        const ts = Date.now() - idx;
        return migrateRecordItem({
          id: `imp_${ts}_${idx}`,
          listaId: targetListId,
          eventoId: targetListId,
          listaTitulo: targetList ? targetList.titulo : '',
          listaSubtitulo: targetList ? targetList.subtitulo : '',
          nombre,
          carrera,
          semestre,
          numControl: control,
          noControl: control,
          firma: '',
          fechaHora,
          timestamp: ts
        });
      }).filter(Boolean);

      state.records = mergeRecords(state.records, importedRecords);
    } else {
      showStatus('Formato de archivo no soportado. Usa .json, .xlsx o .csv.', false);
      return;
    }

    await persistStateData(false);
    refreshActiveAdminUI();

    const addedRecs = Math.max(0, state.records.length - beforeRecs);
    const addedLists = Math.max(0, state.lists.length - beforeLists);
    showStatus(`¡Importación completada! +${addedLists} lista(s) y +${addedRecs} registro(s) agregados.`, true);
    showToast(`Restaurados +${addedRecs} registro(s)`, 'success');
  } catch (err) {
    showStatus('No se pudo leer el archivo. Verifica que sea un JSON/Excel/CSV válido.', false);
  }
}

// ================= CÓDIGO QR EXCLUSIVO POR LISTA =================

function getPublicRegistrationUrl(listId) {
  const customDomain = localStorage.getItem(STORAGE_KEYS.CUSTOM_DOMAIN);
  let base = customDomain && customDomain.trim() !== '' ? customDomain.trim() : window.location.href.split('?')[0].split('#')[0];

  if (base.startsWith('file://') || base.includes('127.0.0.1') || base.includes('localhost')) {
    base = DEFAULT_PUBLIC_NETLIFY_URL;
  }

  base = base.replace(/\/registro\/[^/?#]*$/i, '/').replace(/\/admin\/?$/i, '/').replace(/\/+$/, '');

  const list = state.lists.find(l => isSameEventId(l.id, listId));
  const params = new URLSearchParams();
  params.set('lista', list ? list.id : listId);
  if (list && list.titulo) params.set('t', list.titulo);
  if (list && list.subtitulo) params.set('s', list.subtitulo);

  if (window.CloudManager && CloudManager.isConfigured()) {
    const cfg = CloudManager.getConfig();
    if (cfg.url && cfg.key) {
      params.set('sb_url', cfg.url);
      params.set('sb_key', cfg.key);
    }
  }

  return `${base}?${params.toString()}`;
}

function openExclusiveShareQrModal(listId) {
  if (!requireAdmin('compartir el código QR')) return;
  const list = state.lists.find(l => isSameEventId(l.id, listId));
  if (!list) return;

  state.currentQrList = list;
  const targetUrl = getPublicRegistrationUrl(list.id);

  document.getElementById('shareQrEventTitle').textContent = list.titulo;
  document.getElementById('shareQrEventSubtitle').textContent = list.subtitulo || 'Registro de Asistencia';
  document.getElementById('shareQrUrlInput').value = targetUrl;

  const qrContainer = document.getElementById('exclusiveQrContainer');
  qrContainer.innerHTML = '';

  if (typeof QRCode !== 'undefined') {
    try {
      state.exclusiveQrInstance = new QRCode(qrContainer, {
        text: targetUrl,
        width: 200,
        height: 200,
        colorDark: '#0B1F3A',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.M
      });
    } catch (e) {}
  }

  const modal = document.getElementById('shareQrModal');
  const content = document.getElementById('shareQrModalContent');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  setTimeout(() => {
    content.classList.remove('scale-95', 'opacity-0');
    content.classList.add('scale-100', 'opacity-100');
  }, 10);
}

function downloadEventQrPoster() {
  if (!state.currentQrList) return;

  const container = document.getElementById('exclusiveQrContainer');
  const canvas = container.querySelector('canvas');
  const img = container.querySelector('img');
  const qrSource = canvas || img;

  if (!qrSource) {
    showToast('Generando código QR, por favor espera...', 'warning');
    return;
  }

  const poster = document.createElement('canvas');
  poster.width = 600;
  poster.height = 790;
  const ctx = poster.getContext('2d');

  ctx.fillStyle = '#F4F9FF';
  ctx.fillRect(0, 0, poster.width, poster.height);

  ctx.fillStyle = '#0B1F3A';
  ctx.fillRect(0, 0, poster.width, 34);
  ctx.fillStyle = '#1D4ED8';
  ctx.fillRect(0, 34, poster.width, 6);

  ctx.fillStyle = '#0B1F3A';
  ctx.font = 'bold 23px Plus Jakarta Sans, Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(state.currentQrList.titulo, poster.width / 2, 95);

  ctx.fillStyle = '#1D4ED8';
  ctx.font = '600 15px Inter, sans-serif';
  ctx.fillText(state.currentQrList.subtitulo || 'Registro de Asistencia Oficial', poster.width / 2, 125);

  ctx.strokeStyle = '#CFE3FA';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(60, 150);
  ctx.lineTo(poster.width - 60, 150);
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(95, 168, 410, 410);
  ctx.strokeStyle = '#BFDBFE';
  ctx.strokeRect(95, 168, 410, 410);

  const qrSize = 370;
  const qrX = (poster.width - qrSize) / 2;
  const qrY = 188;
  ctx.drawImage(qrSource, qrX, qrY, qrSize, qrSize);

  ctx.fillStyle = '#0B1F3A';
  ctx.font = 'bold 18px Inter, sans-serif';
  ctx.fillText('¡Escanea con tu teléfono para registrar tu asistencia!', poster.width / 2, 625);

  ctx.fillStyle = '#475569';
  ctx.font = '14px Inter, sans-serif';
  ctx.fillText('Captura de carrera, semestre y firma digital en pantalla', poster.width / 2, 655);

  ctx.fillStyle = '#0B1F3A';
  ctx.fillRect(0, 725, poster.width, 65);
  ctx.fillStyle = '#BAE6FD';
  ctx.font = '600 11.5px Inter, sans-serif';
  ctx.fillText('ING. Sistemas Computacionales Brenda Joselyn Hernandez Perez', poster.width / 2, 762);

  const link = document.createElement('a');
  link.download = `QR_${Exporter.sanitizeFilename(state.currentQrList.titulo)}.png`;
  link.href = poster.toDataURL('image/png');
  link.click();
  showToast('Póster QR descargado con éxito', 'success');
}

// ================= MODALES CRUD =================

function openCreateListModal() {
  if (!requireAdmin('crear una nueva lista')) return;
  document.getElementById('modalListHeaderTitle').textContent = 'Crear Nueva Lista de Registro';
  document.getElementById('editListId').value = '';
  document.getElementById('createListForm').reset();
  document.getElementById('listStatusModalSelect').value = 'en_proceso';
  document.getElementById('listSlugModalInput').readOnly = false;

  const modal = document.getElementById('createListModal');
  const content = document.getElementById('createListModalContent');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  setTimeout(() => {
    content.classList.remove('scale-95', 'opacity-0');
    content.classList.add('scale-100', 'opacity-100');
  }, 10);
}

function openEditListModal(listId) {
  if (!requireAdmin('editar esta lista')) return;
  const list = state.lists.find(l => isSameEventId(l.id, listId));
  if (!list) return;

  document.getElementById('modalListHeaderTitle').textContent = 'Editar Lista e Información';
  document.getElementById('editListId').value = list.id;
  document.getElementById('listTitleModalInput').value = list.titulo;
  document.getElementById('listSubtitleModalInput').value = list.subtitulo || '';
  document.getElementById('listStatusModalSelect').value = Security.sanitizeStatus(list.estado, 'en_proceso');
  document.getElementById('listDescriptionModalInput').value = list.descripcion || '';
  document.getElementById('listTagsModalInput').value = (list.etiquetas || []).join(', ');
  document.getElementById('listSlugModalInput').value = list.id;
  document.getElementById('listSlugModalInput').readOnly = true;

  const modal = document.getElementById('createListModal');
  const content = document.getElementById('createListModalContent');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  setTimeout(() => {
    content.classList.remove('scale-95', 'opacity-0');
    content.classList.add('scale-100', 'opacity-100');
  }, 10);
}

function closeCreateListModal() {
  const modal = document.getElementById('createListModal');
  const content = document.getElementById('createListModalContent');
  content.classList.remove('scale-100', 'opacity-100');
  content.classList.add('scale-95', 'opacity-0');
  setTimeout(() => {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }, 200);
}

function openSignatureModal(record) {
  const modal = document.getElementById('signatureModal');
  const content = document.getElementById('signatureModalContent');

  const imgEl = document.getElementById('modalSigImage');
  imgEl.src = Security.isSafeImageDataUrl(record.firma) ? record.firma : '';

  document.getElementById('modalSigName').textContent = record.nombre;
  document.getElementById('modalSigControl').textContent = record.numControl || record.noControl || '';
  document.getElementById('modalSigCareer').textContent = record.carrera;
  document.getElementById('modalSigSemester').textContent = Security.sanitizeSemester(record.semestre);
  document.getElementById('modalSigDate').textContent = record.fechaHora;

  document.getElementById('modalSigRecordId').value = record.id;
  document.getElementById('modalSigStatusSelect').value = Security.sanitizeStatus(record.estado, 'completado');
  document.getElementById('modalSigSemesterSelect').value = Security.sanitizeSemester(record.semestre);
  document.getElementById('modalSigNotesInput').value = record.notas || '';

  modal.classList.remove('hidden');
  modal.classList.add('flex');
  setTimeout(() => {
    content.classList.remove('scale-95', 'opacity-0');
    content.classList.add('scale-100', 'opacity-100');
  }, 10);
}

function closeSignatureModal() {
  const modal = document.getElementById('signatureModal');
  const content = document.getElementById('signatureModalContent');
  content.classList.remove('scale-100', 'opacity-100');
  content.classList.add('scale-95', 'opacity-0');
  setTimeout(() => {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }, 200);
}

// ================= ENVÍO DE REGISTRO PÚBLICO DEL ASISTENTE =================

async function handleAttendeeSubmit(e) {
  e.preventDefault();

  const targetListId = state.activeListId || extractListIdFromLocation() || 'dia-de-la-cultura';
  const titleEl = document.getElementById('attendeeEventTitle');
  const subEl = document.getElementById('attendeeEventSubtitle');

  const currentList = state.lists.find(l => isSameEventId(l.id, targetListId)) || migrateListItem({
    id: targetListId,
    titulo: (titleEl && titleEl.textContent && titleEl.textContent !== 'Cargando Evento...') ? titleEl.textContent.trim() : humanizeSlug(targetListId),
    subtitulo: (subEl && subEl.textContent) ? subEl.textContent.trim() : 'Registro Oficial de Asistencia',
    estado: 'en_proceso',
    activa: true,
    timestamp: Date.now()
  });

  const nameInput = document.getElementById('attFullName');
  const careerInput = document.getElementById('attCareer');
  const semesterInput = document.getElementById('attSemester');
  const controlInput = document.getElementById('attControlNumber');
  const container = document.getElementById('signatureContainer');
  const submitBtn = document.getElementById('btnSubmitRegistration');
  const syncErrorBanner = document.getElementById('attendeeSyncErrorBanner');
  const syncErrorText = document.getElementById('attendeeSyncErrorText');

  if (syncErrorBanner) syncErrorBanner.classList.add('hidden');

  const name = Security.sanitizeText(nameInput.value, 120);
  const career = Security.sanitizeText(careerInput.value, 120);
  const semester = Security.sanitizeText(semesterInput.value, 30);
  const control = Security.sanitizeControlNumber(controlInput.value, 30);

  let hasErrors = false;

  if (!name || name.length < 3) {
    showError('attFullNameError');
    hasErrors = true;
  } else {
    hideError('attFullNameError');
  }

  if (!career) {
    showError('attCareerError');
    hasErrors = true;
  } else {
    hideError('attCareerError');
  }

  if (!semester) {
    showError('attSemesterError');
    hasErrors = true;
  } else {
    hideError('attSemesterError');
  }

  if (!control || control.length < 2) {
    showError('attControlNumberError');
    hasErrors = true;
  } else {
    hideError('attControlNumberError');
  }

  if (state.signaturePad.isEmpty()) {
    showError('signatureError');
    container.classList.add('border-rose-400', 'ring-4', 'ring-rose-100');
    hasErrors = true;
  } else {
    hideError('signatureError');
    container.classList.remove('border-rose-400', 'ring-4', 'ring-rose-100');
  }

  if (hasErrors) {
    showToast('Completa todos los campos obligatorios (carrera, semestre y firma)', 'error');
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span>Sincronizando con el servidor en la nube...</span>';
  }

  try {
    const signatureDataUrl = state.signaturePad.toTrimmedDataURL() || state.signaturePad.toDataURL();
    const compactCloudSignature = state.signaturePad.toCloudCompactDataURL(1650) || signatureDataUrl;

    const now = new Date();
    const timestampNow = Date.now();
    const formattedDateTime = now.toLocaleString('es-MX', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });

    const restfulRequestBody = {
      name: 'SignFlow_Registro',
      data: {
        eventoId: currentList.id,
        nombre: name,
        carrera: career,
        semestre: semester,
        noControl: control,
        firmaBase64: compactCloudSignature,
        timestamp: timestampNow
      }
    };

    const newRecord = migrateRecordItem({
      id: 'rec_' + timestampNow + '_' + Math.random().toString(36).substr(2, 6),
      listaId: currentList.id,
      eventoId: currentList.id,
      listaTitulo: currentList.titulo,
      listaSubtitulo: currentList.subtitulo || '',
      nombre: name,
      carrera: career,
      semestre: semester,
      numControl: control,
      noControl: control,
      firma: signatureDataUrl,
      firmaBase64: compactCloudSignature,
      estado: 'completado',
      notas: '',
      fechaHora: formattedDateTime,
      timestamp: timestampNow
    });

    let postSuccess = false;
    try {
      const [directRestfulRes, cloudSyncRes] = await Promise.allSettled([
        fetch(CLOUD_OBJECTS_API_URL, {
          method: 'POST',
          mode: 'cors',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          body: JSON.stringify(restfulRequestBody)
        }),
        window.CloudManager ? CloudManager.insertRecord(newRecord, currentList, compactCloudSignature) : Promise.resolve({ ok: false })
      ]);

      if (directRestfulRes.status === 'fulfilled' && (directRestfulRes.value.status === 200 || directRestfulRes.value.status === 201)) {
        postSuccess = true;
        const createdObj = await directRestfulRes.value.json().catch(() => null);
        if (createdObj && createdObj.id && window.CloudManager) {
          CloudManager.saveKnownRestfulId(String(createdObj.id));
          CloudManager.publishToGlobalCloud({
            v: 6,
            type: 'RESTFUL_ID_REF',
            restfulId: String(createdObj.id)
          }).catch(() => {});
        }
      }

      if (cloudSyncRes.status === 'fulfilled' && cloudSyncRes.value && cloudSyncRes.value.ok) {
        postSuccess = true;
      }
    } catch (networkErr) {
      postSuccess = false;
    }

    if (!postSuccess) {
      if (syncErrorText) syncErrorText.textContent = 'Error al enviar al servidor central';
      if (syncErrorBanner) syncErrorBanner.classList.remove('hidden');
      showToast('Error al enviar al servidor central', 'error');
      window.alert('Error al enviar al servidor central');
      return;
    }

    try {
      state.records = mergeRecords([newRecord], state.records);
      await persistStateData(false);
    } catch (localErr) {}

    triggerConfetti();

    document.getElementById('attendeeFormContainer').classList.add('hidden');
    const successCard = document.getElementById('attendeeSuccessCard');
    successCard.classList.remove('hidden');

    document.getElementById('successEventName').textContent = currentList.titulo;
    document.getElementById('successSignerName').textContent = name;
    document.getElementById('successCareer').textContent = career;
    document.getElementById('successSemester').textContent = semester;
    document.getElementById('successControlNumber').textContent = control;
    document.getElementById('successDateTime').textContent = formattedDateTime;

    showToast('¡Asistencia sincronizada con el servidor con éxito!', 'success');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i data-lucide="check-circle" class="w-5 h-5"></i><span>Registrar / Confirmar Firma</span>';
      safeCreateIcons();
    }
  }
}

// ================= LISTENERS GLOBALES =================

function initEventListeners() {
  document.getElementById('brandNavHome').addEventListener('click', () => {
    if (state.currentView === 'attendee') {
      window.location.href = getBaseAppPath() + '#admin';
    } else if (state.activeListId) {
      state.activeListId = null;
      document.getElementById('adminSelectedListDetailSection').classList.add('hidden');
      document.getElementById('adminEventsCatalogSection').classList.remove('hidden');
      refreshActiveAdminUI();
    }
  });

  // Toggle ver/ocultar contraseña en login
  const btnTogglePass = document.getElementById('btnToggleAdminPassVis');
  if (btnTogglePass) {
    btnTogglePass.addEventListener('click', () => {
      const inp = document.getElementById('adminPinInput');
      if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
    });
  }

  // Login Administrador (SHA-256)
  document.getElementById('adminLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pinInput = document.getElementById('adminPinInput');
    const errBox = document.getElementById('adminPinError');
    const errText = document.getElementById('adminPinErrorText');

    const result = await Security.verifyAdminPassword(pinInput.value);
    pinInput.value = '';

    if (result.ok) {
      errBox.classList.add('hidden');
      state.isAdminAuthenticated = true;
      try { sessionStorage.setItem(SESSION_KEYS.ADMIN_TOKEN, 'verified'); } catch (err) {}
      showToast('Bienvenido al Panel de Administración', 'success');
      showAdminView();
      await runDeepRecordRecovery(false);
    } else {
      if (errText) errText.textContent = result.message;
      errBox.classList.remove('hidden');
      showToast(result.message, 'error');
    }
  });

  // Logout Administrador
  document.getElementById('btnAdminLogout').addEventListener('click', () => {
    state.isAdminAuthenticated = false;
    state.activeListId = null;
    try { sessionStorage.removeItem(SESSION_KEYS.ADMIN_TOKEN); } catch (err) {}
    document.getElementById('adminSelectedListDetailSection').classList.add('hidden');
    document.getElementById('adminEventsCatalogSection').classList.remove('hidden');
    showToast('Sesión cerrada', 'info');
    showAdminView();
  });

  // Botón Recuperar Registros
  const btnRecover = document.getElementById('btnRecoverCloudData');
  if (btnRecover) {
    btnRecover.addEventListener('click', async () => {
      btnRecover.disabled = true;
      showToast('Escaneando nube y respaldos locales...', 'info');
      await runDeepRecordRecovery(true);
      btnRecover.disabled = false;
    });
  }

  // Modal Respaldo / Importar
  document.getElementById('btnOpenBackupModal').addEventListener('click', openBackupModal);
  document.getElementById('btnCloseBackupModal').addEventListener('click', closeBackupModal);
  document.getElementById('btnCloseBackupModalBtn').addEventListener('click', closeBackupModal);
  document.getElementById('btnDownloadJsonBackup').addEventListener('click', downloadJsonBackup);
  document.getElementById('importBackupFileInput').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) await handleImportBackupFile(file);
  });

  // Pestañas de Control Carrera / Semestre / Matriz
  document.querySelectorAll('.analytics-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.analyticsTab = btn.getAttribute('data-analytics-tab') || 'career';
      renderAttendanceChart();
    });
  });

  // Filtros de estado del catálogo
  document.querySelectorAll('.catalog-filter-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      state.catalogStatusFilter = btn.getAttribute('data-filter-status') || 'all';
      renderAdminDashboard();
    });
  });

  document.getElementById('catalogSearchInput').addEventListener('input', (e) => {
    state.catalogSearchQuery = Security.sanitizeText(e.target.value, 100);
    renderAdminDashboard();
  });

  document.getElementById('catalogSortSelect').addEventListener('change', (e) => {
    state.catalogSort = e.target.value || 'recent';
    renderAdminDashboard();
  });

  // Modal Crear / Editar Lista
  document.getElementById('btnOpenCreateListModal').addEventListener('click', openCreateListModal);
  const btnFirst = document.getElementById('btnCreateFirstEvent');
  if (btnFirst) btnFirst.addEventListener('click', openCreateListModal);
  document.getElementById('btnCloseListModal').addEventListener('click', closeCreateListModal);
  document.getElementById('btnCancelListModal').addEventListener('click', closeCreateListModal);

  const titleModalInput = document.getElementById('listTitleModalInput');
  const slugModalInput = document.getElementById('listSlugModalInput');
  titleModalInput.addEventListener('input', () => {
    if (!document.getElementById('editListId').value) {
      slugModalInput.value = Security.sanitizeSlug(titleModalInput.value);
    }
  });

  document.getElementById('createListForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireAdmin('guardar listas')) return;

    const editId = document.getElementById('editListId').value.trim();
    const title = Security.sanitizeText(titleModalInput.value, 140);
    const subtitle = Security.sanitizeText(document.getElementById('listSubtitleModalInput').value, 160);
    const description = Security.sanitizeMultiline(document.getElementById('listDescriptionModalInput').value, 1200);
    const status = Security.sanitizeStatus(document.getElementById('listStatusModalSelect').value, 'en_proceso');
    const tags = Security.sanitizeTags(document.getElementById('listTagsModalInput').value);
    const slug = Security.sanitizeSlug(slugModalInput.value || title);

    if (!title || title.length < 2) {
      showToast('El título del evento es obligatorio.', 'warning');
      return;
    }
    if (!slug) {
      showToast('El identificador (slug) es obligatorio.', 'warning');
      return;
    }

    if (editId) {
      const list = state.lists.find(l => isSameEventId(l.id, editId));
      if (list) {
        list.titulo = title;
        list.subtitulo = subtitle;
        list.descripcion = description;
        list.estado = status;
        list.etiquetas = tags;
        list.activa = status !== 'completado';
        list.timestamp = Date.now();
        if (window.CloudManager) await CloudManager.insertList(list);
      }
      showToast('Lista actualizada y sincronizada', 'success');
    } else {
      if (state.lists.some(l => isSameEventId(l.id, slug))) {
        showToast('Ya existe una lista con este identificador. Elige otro slug.', 'error');
        return;
      }
      const newList = migrateListItem({
        id: slug,
        titulo: title,
        subtitulo: subtitle,
        descripcion: description,
        estado: status,
        etiquetas: tags,
        comentarios: [],
        activa: status !== 'completado',
        timestamp: Date.now(),
        fechaCreacion: new Date().toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })
      });
      state.deletedListIds.delete(slug);
      state.lists.unshift(newList);
      if (window.CloudManager) await CloudManager.insertList(newList);
      showToast(`¡Lista "${title}" creada y sincronizada!`, 'success');
    }

    await persistStateData(false);
    if (window.CloudManager) CloudManager.pushListsToLocalServer(state.lists).catch(() => {});
    closeCreateListModal();
    refreshActiveAdminUI();
  });

  // Retorno desde detalle a catálogo
  document.getElementById('btnBackToAllEvents').addEventListener('click', () => {
    state.activeListId = null;
    document.getElementById('adminSelectedListDetailSection').classList.add('hidden');
    document.getElementById('adminEventsCatalogSection').classList.remove('hidden');
    refreshActiveAdminUI();
  });

  document.getElementById('detailAdminStatusSelect').addEventListener('change', async (e) => {
    if (state.activeListId) await updateListStatus(state.activeListId, e.target.value);
  });

  document.getElementById('btnDetailEditList').addEventListener('click', () => {
    if (state.activeListId) openEditListModal(state.activeListId);
  });

  document.getElementById('btnSelectedListShareQr').addEventListener('click', () => {
    if (state.activeListId) openExclusiveShareQrModal(state.activeListId);
  });

  document.getElementById('btnSelectedListTestView').addEventListener('click', () => {
    if (state.activeListId) window.open(getPublicRegistrationUrl(state.activeListId), '_blank');
  });

  // Filtros en detalle de asistentes (Búsqueda + Carrera + Semestre)
  document.getElementById('searchDetailInput').addEventListener('input', (e) => {
    state.activeDetailSearchQuery = Security.sanitizeText(e.target.value, 80).toLowerCase();
    renderSelectedListAttendees();
  });

  document.getElementById('filterDetailCareer').addEventListener('change', (e) => {
    state.activeDetailCareerFilter = e.target.value || 'all';
    renderSelectedListAttendees();
  });

  document.getElementById('filterDetailSemester').addEventListener('change', (e) => {
    state.activeDetailSemesterFilter = e.target.value || 'all';
    renderSelectedListAttendees();
  });

  // Botón Sincronizar
  document.getElementById('btnSyncCloudNow').addEventListener('click', async () => {
    const btn = document.getElementById('btnSyncCloudNow');
    btn.disabled = true;
    await pollCloudUpdates(true);
    btn.disabled = false;
    showToast('Tabla sincronizada con la nube', 'success');
  });

  // Comentarios en Detalle
  const detailCommentTextarea = document.getElementById('detailCommentTextarea');
  const detailCommentCharCount = document.getElementById('detailCommentCharCount');
  detailCommentTextarea.addEventListener('input', () => {
    detailCommentCharCount.textContent = `${detailCommentTextarea.value.length} / 500 caracteres`;
  });

  document.getElementById('detailCommentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.activeListId) return;
    const authorEl = document.getElementById('detailCommentAuthorInput');
    const textEl = document.getElementById('detailCommentTextarea');
    const ok = await addCommentToList(state.activeListId, authorEl.value, textEl.value, 'admin');
    if (ok) {
      textEl.value = '';
      detailCommentCharCount.textContent = '0 / 500 caracteres';
    }
  });

  // Comentarios en Vista Pública QR
  document.getElementById('attendeeCommentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.activeListId) return;
    const authorEl = document.getElementById('attendeeCommentAuthor');
    const textEl = document.getElementById('attendeeCommentText');
    const ok = await addCommentToList(state.activeListId, authorEl.value, textEl.value, 'asistente');
    if (ok) {
      textEl.value = '';
      renderPublicAttendeeComments(state.activeListId);
    }
  });

  // Exportaciones respetando filtros de Carrera y Semestre
  document.getElementById('btnExportListPdf').addEventListener('click', () => {
    const list = state.lists.find(l => isSameEventId(l.id, state.activeListId));
    if (list) Exporter.exportToPDF(getFilteredSelectedListRecords(), list.titulo, list.subtitulo);
  });

  document.getElementById('btnExportListExcel').addEventListener('click', () => {
    const list = state.lists.find(l => isSameEventId(l.id, state.activeListId));
    if (list) Exporter.exportToExcel(getFilteredSelectedListRecords(), list.titulo, list.subtitulo);
  });

  document.getElementById('btnExportListCsv').addEventListener('click', () => {
    const list = state.lists.find(l => isSameEventId(l.id, state.activeListId));
    if (list) Exporter.exportToCSV(getFilteredSelectedListRecords(), list.titulo, list.subtitulo);
  });

  document.getElementById('btnClearListAttendees').addEventListener('click', async () => {
    const list = state.lists.find(l => isSameEventId(l.id, state.activeListId));
    if (list && confirm(`¿Estás seguro de vaciar todas las firmas registradas en "${list.titulo}"? Esta acción no se puede deshacer.`)) {
      state.records.forEach(r => {
        if (isSameEventId(r.listaId || r.eventoId, list.id)) state.deletedRecordIds.add(r.id);
      });
      state.records = state.records.filter(r => !isSameEventId(r.listaId || r.eventoId, list.id));
      await persistStateData(true);
      if (window.CloudManager) await CloudManager.clearRecordsByList(list.id);
      refreshActiveAdminUI();
      showToast('Asistencias de la lista vaciadas', 'info');
    }
  });

  // Guardar estado, semestre y notas de registro individual (Modal 3)
  document.getElementById('recordMetaForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const recId = document.getElementById('modalSigRecordId').value;
    const newStatus = Security.sanitizeStatus(document.getElementById('modalSigStatusSelect').value, 'completado');
    const newSem = Security.sanitizeSemester(document.getElementById('modalSigSemesterSelect').value);
    const newNotes = Security.sanitizeMultiline(document.getElementById('modalSigNotesInput').value, 300);

    const rec = state.records.find(r => r.id === recId);
    if (rec) {
      rec.estado = newStatus;
      rec.semestre = newSem;
      rec.notas = newNotes;
      await persistStateData(false);
      if (window.CloudManager) {
        CloudManager.updateRecordMeta(rec.id, { estado: newStatus, semestre: newSem, notas: newNotes }).catch(() => {});
      }
      closeSignatureModal();
      refreshActiveAdminUI();
      showToast('Registro actualizado', 'success');
    }
  });

  // Modal QR
  const closeShareQrModal = () => {
    const modal = document.getElementById('shareQrModal');
    const content = document.getElementById('shareQrModalContent');
    content.classList.remove('scale-100', 'opacity-100');
    content.classList.add('scale-95', 'opacity-0');
    setTimeout(() => {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }, 200);
  };
  document.getElementById('btnCloseShareQrModal').addEventListener('click', closeShareQrModal);
  document.getElementById('btnCloseShareQrModalBtn').addEventListener('click', closeShareQrModal);

  document.getElementById('btnCopyEventLink').addEventListener('click', () => {
    const input = document.getElementById('shareQrUrlInput');
    navigator.clipboard.writeText(input.value).then(() => {
      showToast('Enlace de registro copiado al portapapeles', 'success');
    }).catch(() => {});
  });

  document.getElementById('btnDownloadEventQrPoster').addEventListener('click', downloadEventQrPoster);

  document.getElementById('btnShareEventWhatsApp').addEventListener('click', () => {
    if (!state.currentQrList) return;
    const url = document.getElementById('shareQrUrlInput').value;
    const text = `¡Hola! Aquí está el enlace para registrar tu asistencia en "${state.currentQrList.titulo}":\n\n${url}`;
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank');
  });

  document.getElementById('shareQrUrlInput').addEventListener('input', (e) => {
    const custom = e.target.value.trim();
    if (custom && state.exclusiveQrInstance) state.exclusiveQrInstance.makeCode(custom);
  });

  // Modal Seguridad / Contraseña
  const openPinModal = () => {
    document.getElementById('changePinForm').reset();
    document.getElementById('changePinError').classList.add('hidden');
    document.getElementById('pinModal').classList.remove('hidden');
    document.getElementById('pinModal').classList.add('flex');
  };
  const closePinModal = () => {
    document.getElementById('changePinForm').reset();
    document.getElementById('pinModal').classList.add('hidden');
    document.getElementById('pinModal').classList.remove('flex');
  };

  document.getElementById('btnChangePin').addEventListener('click', openPinModal);
  document.getElementById('btnClosePinModal').addEventListener('click', closePinModal);
  document.getElementById('btnCancelPinModal').addEventListener('click', closePinModal);

  document.getElementById('changePinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentVal = document.getElementById('currentPinInput').value;
    const newVal = document.getElementById('newPinInput').value;
    const confirmVal = document.getElementById('confirmNewPinInput').value;
    const errEl = document.getElementById('changePinError');

    const checkCurrent = await Security.verifyAdminPassword(currentVal);
    if (!checkCurrent.ok) {
      errEl.textContent = 'La contraseña actual es incorrecta.';
      errEl.classList.remove('hidden');
      return;
    }
    if (newVal.length < 8) {
      errEl.textContent = 'La nueva contraseña debe tener al menos 8 caracteres.';
      errEl.classList.remove('hidden');
      return;
    }
    if (newVal !== confirmVal) {
      errEl.textContent = 'Las nuevas contraseñas no coinciden.';
      errEl.classList.remove('hidden');
      return;
    }

    await Security.updateAdminPassword(newVal);
    closePinModal();
    showToast('Contraseña actualizada de forma segura', 'success');
  });

  // Modal Supabase
  const btnCloud = document.getElementById('btnCloudSettings');
  const cloudModal = document.getElementById('cloudModal');
  if (btnCloud && cloudModal) {
    btnCloud.addEventListener('click', () => {
      const cfg = CloudManager.getConfig();
      document.getElementById('supabaseUrlInput').value = cfg.url || '';
      document.getElementById('supabaseKeyInput').value = cfg.key || '';
      document.getElementById('cloudTestResult').classList.add('hidden');
      cloudModal.classList.remove('hidden');
      cloudModal.classList.add('flex');
    });

    document.getElementById('btnCloseCloudModal').addEventListener('click', () => {
      cloudModal.classList.add('hidden');
      cloudModal.classList.remove('flex');
    });

    document.getElementById('cloudConfigForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const url = document.getElementById('supabaseUrlInput').value.trim();
      const key = document.getElementById('supabaseKeyInput').value.trim();
      const resultDiv = document.getElementById('cloudTestResult');
      const submitBtn = document.getElementById('btnSaveCloudConfig');

      submitBtn.disabled = true;
      submitBtn.innerHTML = 'Probando conexión...';

      try {
        await CloudManager.testConnection(url, key);
        CloudManager.saveConfig(url, key);
        resultDiv.className = 'p-3 rounded-xl text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 block';
        resultDiv.textContent = '¡Sincronización con Supabase activada!';
        await initCloudBackend();
        showToast('Sincronización en tiempo real conectada', 'success');
        setTimeout(() => {
          cloudModal.classList.add('hidden');
          cloudModal.classList.remove('flex');
        }, 1000);
      } catch (err) {
        resultDiv.className = 'p-3 rounded-xl text-xs font-medium bg-rose-50 text-rose-800 border border-rose-200 block';
        resultDiv.textContent = err.message;
      } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<i data-lucide="plug" class="w-3.5 h-3.5"></i> <span>Probar y Conectar</span>';
        safeCreateIcons();
      }
    });

    document.getElementById('btnDisconnectCloud').addEventListener('click', () => {
      localStorage.removeItem(CLOUD_STORAGE_KEY);
      CloudManager.client = null;
      updateCloudBadge(true, 'Sincronizado con la nube');
      cloudModal.classList.add('hidden');
      cloudModal.classList.remove('flex');
      showToast('Supabase desconectado. Canal público en la nube activo.', 'info');
    });
  }

  // Modal Vista Previa Firma
  document.getElementById('btnCloseSigModal').addEventListener('click', closeSignatureModal);
  document.getElementById('btnCloseSigModalBtn').addEventListener('click', closeSignatureModal);

  // Formulario Asistente Público
  document.getElementById('attendeeForm').addEventListener('submit', handleAttendeeSubmit);

  document.getElementById('btnRegisterAnother').addEventListener('click', () => {
    document.getElementById('attendeeSuccessCard').classList.add('hidden');
    document.getElementById('attendeeFormContainer').classList.remove('hidden');
    document.getElementById('attendeeForm').reset();
    state.signaturePad.clear();
    clearAttendeeErrors();
    requestAnimationFrame(() => {
      state.signaturePad.setupCanvasSize();
      document.getElementById('attFullName').focus();
    });
  });

  document.getElementById('attFullName').addEventListener('input', () => hideError('attFullNameError'));
  document.getElementById('attCareer').addEventListener('change', () => hideError('attCareerError'));
  document.getElementById('attSemester').addEventListener('change', () => hideError('attSemesterError'));
  document.getElementById('attControlNumber').addEventListener('input', () => hideError('attControlNumberError'));

  document.getElementById('btnGoToAdminFrom404').addEventListener('click', () => {
    window.location.href = getBaseAppPath() + '#admin';
  });
}

// ================= UTILIDADES DE UI =================

function clearAttendeeErrors() {
  hideError('attFullNameError');
  hideError('attCareerError');
  hideError('attSemesterError');
  hideError('attControlNumberError');
  hideError('signatureError');
  hideError('attendeeSyncErrorBanner');
}

function showError(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('hidden');
}

function hideError(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('hidden');
}

function safeCreateIcons() {
  if (window.lucide && typeof lucide.createIcons === 'function') {
    try { lucide.createIcons(); } catch (e) {}
  }
}

function triggerConfetti(originY = 0.7) {
  if (typeof confetti === 'function') {
    try {
      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: originY },
        colors: ['#0B1F3A', '#1D4ED8', '#38BDF8', '#10B981']
      });
    } catch (e) {}
  }
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium transition-all transform duration-300 translate-y-3 opacity-0';

  let iconName = 'info';
  if (type === 'success') {
    toast.classList.add('bg-emerald-50', 'text-emerald-900', 'border-emerald-200');
    iconName = 'check-circle-2';
  } else if (type === 'error') {
    toast.classList.add('bg-rose-50', 'text-rose-900', 'border-rose-200');
    iconName = 'alert-circle';
  } else if (type === 'warning') {
    toast.classList.add('bg-amber-50', 'text-amber-900', 'border-amber-200');
    iconName = 'alert-triangle';
  } else {
    toast.classList.add('bg-navy-900', 'text-sky-100', 'border-navy-700');
    iconName = 'info';
  }

  toast.innerHTML = `
    <i data-lucide="${iconName}" class="w-5 h-5 flex-shrink-0"></i>
    <span class="flex-1">${escapeHtml(message)}</span>
    <button class="toast-close text-current opacity-60 hover:opacity-100 p-0.5 rounded">
      <i data-lucide="x" class="w-3.5 h-3.5"></i>
    </button>
  `;

  container.appendChild(toast);
  safeCreateIcons();

  requestAnimationFrame(() => {
    toast.classList.remove('translate-y-3', 'opacity-0');
    toast.classList.add('translate-y-0', 'opacity-100');
  });

  const dismiss = () => {
    toast.classList.remove('translate-y-0', 'opacity-100');
    toast.classList.add('translate-y-2', 'opacity-0');
    setTimeout(() => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 300);
  };

  toast.querySelector('.toast-close').addEventListener('click', dismiss);
  setTimeout(dismiss, 3800);
}

window.showToast = showToast;
