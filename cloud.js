/**
 * cloud.js - Arquitectura de Almacenamiento Centralizado en la Nube (Zero-Config Cloud Storage)
 * - API REST Pública Principal: https://api.restful-api.dev/objects + Índice KV Global Multi-Dispositivo
 * - En el celular (Módulo Público): Realiza POST con { name: "SignFlow_Registro", data: { id, eventoId, nombre, carrera, noControl, firmaBase64, timestamp } }
 * - En la computadora (Panel Admin): Realiza GET cada 2.5 segundos para obtener los objetos de la nube, filtrar por eventoId y deduplicar por noControl o id
 */

const CLOUD_STORAGE_KEY = 'signflow_supabase_config_v2';
const RESTFUL_OBJECTS_KEY = 'signflow_restful_object_ids_v1';
const IDB_NAME = 'SignFlowProOfflineDB';
const IDB_VERSION = 1;

// Endpoint principal RESTful público sin autenticación obligatoria
const RESTFUL_API_URL = 'https://api.restful-api.dev/objects';

// Servidores de índice global KV públicos (permiten descubrir al instante los IDs creados desde cualquier celular externo)
const CLOUD_INDEX_SERVERS = [
  'https://ntfy.sh',
  'https://ntfy.envs.net'
];
const CLOUD_GLOBAL_TOPIC = 'signflow_pro_v6_restful_sync';

// Canales históricos previos para recuperación automática sin pérdida de registros
const LEGACY_CLOUD_TOPICS = [
  'signflow_pro_v6_restful_sync',
  'signflow_pro_v5_global_db',
  'signflow_pro_v4_cloud_db_primary',
  'signflow_pro_v4_cloud_db_mirror',
  'signflow_pro_v3_cloud_sync_mx'
];

/**
 * Normaliza cualquier identificador o título de evento para comparaciones universales
 */
function normalizeEventKey(str) {
  if (!str) return '';
  const clean = String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (
    clean === 'dia-en-la-cultura' ||
    clean === 'dia-de-la-cultura' ||
    clean.startsWith('dia-de-la-cultura') ||
    clean.startsWith('dia-en-la-cultura')
  ) {
    return 'dia-de-la-cultura';
  }
  return clean;
}

window.normalizeEventKey = normalizeEventKey;

/**
 * Almacenamiento de respaldo local (IndexedDB + localStorage)
 */
const OfflineDB = {
  dbPromise: null,
  syncChannel: null,

  init() {
    if (typeof window === 'undefined') return Promise.resolve(null);

    if ('BroadcastChannel' in window && !this.syncChannel) {
      try {
        this.syncChannel = new BroadcastChannel('signflow_offline_sync');
      } catch (e) {}
    }

    if (!('indexedDB' in window)) return Promise.resolve(null);
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      };
      const timer = setTimeout(() => done(null), 5000);

      try {
        const request = window.indexedDB.open(IDB_NAME, IDB_VERSION);
        request.onupgradeneeded = (event) => {
          const db = event.target.result;
          if (!db.objectStoreNames.contains('kv')) {
            db.createObjectStore('kv');
          }
        };
        request.onsuccess = (event) => done(event.target.result);
        request.onerror = () => done(null);
        request.onblocked = () => done(null);
      } catch (e) {
        done(null);
      }
    });

    return this.dbPromise;
  },

  async getAllKeys() {
    try {
      const db = await this.init();
      if (!db) return [];
      return await new Promise((resolve) => {
        let settled = false;
        const done = (v) => { if (!settled) { settled = true; clearTimeout(t); resolve(v); } };
        const t = setTimeout(() => done([]), 6000);
        try {
          const tx = db.transaction('kv', 'readonly');
          const store = tx.objectStore('kv');
          const req = store.getAllKeys();
          req.onsuccess = () => done(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => done([]);
        } catch (e) {
          done([]);
        }
      });
    } catch (e) {
      return [];
    }
  },

  async getItem(key) {
    try {
      const db = await this.init();
      if (db) {
        const val = await new Promise((resolve) => {
          let settled = false;
          const done = (v) => { if (!settled) { settled = true; clearTimeout(t); resolve(v); } };
          const t = setTimeout(() => done(null), 15000);
          try {
            const tx = db.transaction('kv', 'readonly');
            const store = tx.objectStore('kv');
            const req = store.get(key);
            req.onsuccess = () => done(req.result ?? null);
            req.onerror = () => done(null);
          } catch (e) {
            done(null);
          }
        });
        if (val !== null && val !== undefined) return val;
      }
    } catch (e) {}

    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  },

  async setItem(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}

    try {
      const db = await this.init();
      if (db) {
        await new Promise((resolve) => {
          let settled = false;
          const done = (v) => { if (!settled) { settled = true; clearTimeout(t); resolve(v); } };
          const t = setTimeout(() => done(false), 15000);
          try {
            const tx = db.transaction('kv', 'readwrite');
            const store = tx.objectStore('kv');
            store.put(value, key);
            // Copia espejo protegida cuando hay registros no vacíos (evita pérdidas accidentales)
            if (key === 'signflow_multilist_records_v3' && Array.isArray(value) && value.length > 0) {
              store.put(value, 'signflow_records_backup_v3');
            }
            tx.oncomplete = () => done(true);
            tx.onerror = () => done(false);
          } catch (e) {
            done(false);
          }
        });
      }
    } catch (e) {}

    if (this.syncChannel) {
      try {
        this.syncChannel.postMessage({ key, timestamp: Date.now() });
      } catch (e) {}
    }
  }
};

window.OfflineDB = OfflineDB;

function getSafeEnvConfig() {
  try {
    const winEnv = (typeof window !== 'undefined' && (window.__ENV__ || window.ENV)) || {};
    const urlParams = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');

    const paramUrl = urlParams.get('sb_url') || '';
    const paramKey = urlParams.get('sb_key') || '';

    const rawUrl = paramUrl || winEnv.VITE_SUPABASE_URL || winEnv.NEXT_PUBLIC_SUPABASE_URL || winEnv.SUPABASE_URL || '';
    const rawKey = paramKey || winEnv.VITE_SUPABASE_ANON_KEY || winEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY || winEnv.SUPABASE_ANON_KEY || '';

    return {
      url: sanitizeHttpsUrl(rawUrl),
      key: (rawKey || '').trim()
    };
  } catch (e) {
    return { url: '', key: '' };
  }
}

function sanitizeHttpsUrl(url) {
  if (!url || typeof url !== 'string') return '';
  let clean = url.trim();
  if (!clean) return '';
  if (clean.startsWith('http://') && !clean.includes('localhost') && !clean.includes('127.0.0.1') && !clean.startsWith('http://192.168.')) {
    clean = clean.replace(/^http:\/\//i, 'https://');
  } else if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
    clean = 'https://' + clean;
  }
  return clean.replace(/\/+$/, '');
}

const CloudManager = {
  client: null,
  realtimeChannel: null,
  sseSources: [],
  isLive: true,
  lastError: null,
  localApiAvailable: false,
  serverPollIndex: 0,
  lastServerPollTime: {},
  lastServerCursor: {},
  lastRestfulPollTime: 0,
  seenEnvelopeIds: new Set(),
  knownRestfulIds: new Set(),
  fetchedRestfulObjects: new Map(),
  cachedCloudActions: [],
  chunkBuffer: new Map(),
  cloudCallbacks: null,
  lastSyncTimestamp: null,

  getConfig() {
    try {
      const envCfg = getSafeEnvConfig();
      const rawLocal = localStorage.getItem(CLOUD_STORAGE_KEY);
      const saved = rawLocal ? JSON.parse(rawLocal) : { url: '', key: '' };

      const finalUrl = sanitizeHttpsUrl(envCfg.url || saved.url || '');
      const finalKey = (envCfg.key || saved.key || '').trim();

      if (envCfg.url && envCfg.key && (!saved.url || !saved.key)) {
        try {
          localStorage.setItem(CLOUD_STORAGE_KEY, JSON.stringify({ url: finalUrl, key: finalKey }));
        } catch (err) {}
      }

      return { url: finalUrl, key: finalKey };
    } catch (e) {
      return { url: '', key: '' };
    }
  },

  saveConfig(url, key) {
    const config = {
      url: sanitizeHttpsUrl(url),
      key: (key || '').trim()
    };
    try {
      localStorage.setItem(CLOUD_STORAGE_KEY, JSON.stringify(config));
    } catch (e) {}
    return this.init();
  },

  isConfigured() {
    const config = this.getConfig();
    return Boolean(config.url && config.key);
  },

  getSupabaseRestHeaders(preferHeader = 'return=representation') {
    const config = this.getConfig();
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'apikey': config.key,
      'Authorization': `Bearer ${config.key}`
    };
    if (preferHeader) {
      headers['Prefer'] = preferHeader;
    }
    return headers;
  },

  init() {
    this.lastError = null;
    try {
      const savedIds = JSON.parse(localStorage.getItem(RESTFUL_OBJECTS_KEY) || '[]');
      if (Array.isArray(savedIds)) {
        savedIds.forEach(id => this.knownRestfulIds.add(id));
      }
    } catch (e) {}

    const config = this.getConfig();
    if (config.url && config.key && typeof window !== 'undefined' && window.supabase) {
      try {
        this.client = window.supabase.createClient(config.url, config.key, {
          auth: {
            persistSession: false,
            autoRefreshToken: false
          },
          global: {
            headers: {
              'apikey': config.key,
              'Authorization': `Bearer ${config.key}`
            }
          }
        });
        return true;
      } catch (err) {
        this.client = null;
        return false;
      }
    }
    this.client = null;
    return false;
  },

  saveKnownRestfulId(restfulId) {
    if (!restfulId) return;
    this.knownRestfulIds.add(restfulId);
    try {
      localStorage.setItem(RESTFUL_OBJECTS_KEY, JSON.stringify(Array.from(this.knownRestfulIds).slice(-2000)));
    } catch (e) {}
  },

  async testConnection(url, key) {
    const cleanUrl = sanitizeHttpsUrl(url);
    const cleanKey = (key || '').trim();
    if (!cleanUrl || !cleanKey) {
      throw new Error('Debes ingresar la URL (https://...) y la Clave Anónima Pública (anon key).');
    }

    const headers = {
      'Accept': 'application/json',
      'apikey': cleanKey,
      'Authorization': `Bearer ${cleanKey}`
    };

    const resListas = await fetch(`${cleanUrl}/rest/v1/listas?select=id&limit=1`, { mode: 'cors', headers });
    if (!resListas.ok) {
      const txt = await resListas.text().catch(() => '');
      throw new Error('Error al verificar tabla "listas": ' + (txt || resListas.statusText));
    }

    const resReg = await fetch(`${cleanUrl}/rest/v1/registros?select=id&limit=1`, { mode: 'cors', headers });
    if (!resReg.ok) {
      const txt = await resReg.text().catch(() => '');
      throw new Error('Error al verificar tabla "registros": ' + (txt || resReg.statusText));
    }

    return true;
  },

  // ================= 1. API REST PÚBLICA ZERO-CONFIG (https://api.restful-api.dev/objects + KV SYNC) =================

  /**
   * Envía un objeto { name: "SignFlow_Registro", data: { id, eventoId, nombre, carrera, noControl, firmaBase64, timestamp } }
   * mediante POST a https://api.restful-api.dev/objects y al almacén KV global para sincronización entre dispositivos.
   */
  async postToRestfulApiObject(signFlowObject) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 7500);

      const res = await fetch(RESTFUL_API_URL, {
        method: 'POST',
        mode: 'cors',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify(signFlowObject),
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (res.status >= 400) {
        return { ok: false, status: res.status };
      }

      if (res.status === 200 || res.status === 201) {
        const createdObj = await res.json().catch(() => null);
        const restfulId = createdObj && createdObj.id ? String(createdObj.id) : null;
        if (restfulId) {
          this.saveKnownRestfulId(restfulId);
          this.fetchedRestfulObjects.set(restfulId, createdObj);
        }
        return { ok: true, status: res.status, restfulId, createdObj };
      }

      return { ok: false, status: res.status };
    } catch (e) {
      return { ok: false, status: 500, error: e.message };
    }
  },

  /**
   * Consulta por GET los objetos almacenados en https://api.restful-api.dev/objects
   */
  async fetchRestfulApiObjects(force = false) {
    const now = Date.now();
    // Evitar saturar el límite de restful-api.dev consultando únicamente IDs nuevos o cada 6s
    const unfetchedIds = Array.from(this.knownRestfulIds).filter(id => !this.fetchedRestfulObjects.has(id));
    if (!force && unfetchedIds.length === 0 && (now - this.lastRestfulPollTime < 6000)) {
      return Array.from(this.fetchedRestfulObjects.values());
    }

    this.lastRestfulPollTime = now;

    try {
      const idsToQuery = unfetchedIds.length > 0 ? unfetchedIds.slice(0, 20) : Array.from(this.knownRestfulIds).slice(-15);
      let url = RESTFUL_API_URL;
      if (idsToQuery.length > 0) {
        const query = idsToQuery.map(id => `id=${encodeURIComponent(id)}`).join('&');
        url = `${RESTFUL_API_URL}?${query}`;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4500);

      const res = await fetch(url, {
        method: 'GET',
        mode: 'cors',
        headers: { 'Accept': 'application/json' },
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (res.status === 200) {
        const items = await res.json();
        if (Array.isArray(items)) {
          items.forEach(obj => {
            if (obj && obj.name === 'SignFlow_Registro' && obj.data) {
              this.fetchedRestfulObjects.set(String(obj.id), obj);
            }
          });
        }
      }
    } catch (e) {}

    return Array.from(this.fetchedRestfulObjects.values());
  },

  /**
   * Publica el objeto en el índice KV global en la nube para que todas las computadoras reciban el registro y el restfulId al instante
   */
  async publishToGlobalCloud(actionPayload) {
    const jsonStr = JSON.stringify(actionPayload);
    const maxChunkSize = 3300;
    const messagesToSend = [];

    if (jsonStr.length <= maxChunkSize) {
      messagesToSend.push(`SF3|${jsonStr}`);
    } else {
      const msgId = 'm_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4);
      const totalChunks = Math.ceil(jsonStr.length / maxChunkSize);
      for (let i = 0; i < totalChunks; i++) {
        const slice = jsonStr.slice(i * maxChunkSize, (i + 1) * maxChunkSize);
        messagesToSend.push(`SF3C|${msgId}|${i}|${totalChunks}|${slice}`);
      }
    }

    const postToServer = async (baseUrl) => {
      let lastStatus = 200;
      for (const msgBody of messagesToSend) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 7000);

        const res = await fetch(`${baseUrl}/${CLOUD_GLOBAL_TOPIC}`, {
          method: 'POST',
          mode: 'cors',
          headers: {
            'Content-Type': 'text/plain;charset=UTF-8'
          },
          body: msgBody,
          signal: controller.signal
        });
        clearTimeout(timeoutId);

        lastStatus = res.status;
        if (res.status >= 400 || (res.status !== 200 && res.status !== 201)) {
          const err = new Error(`HTTP ${res.status}`);
          err.status = res.status;
          throw err;
        }

        const data = await res.json();
        if (!data || !data.id) {
          throw new Error('Invalid cloud response');
        }
        this.seenEnvelopeIds.add(data.id);
      }
      return { ok: true, status: lastStatus };
    };

    this.cachedCloudActions.push(actionPayload);

    const results = await Promise.allSettled(
      CLOUD_INDEX_SERVERS.map(serverUrl => postToServer(serverUrl))
    );

    const successResult = results.find(r => r.status === 'fulfilled' && r.value && r.value.ok);
    if (successResult) {
      return { ok: true, status: successResult.value.status || 200 };
    }

    return { ok: false, status: 500, error: 'Error de red: no se pudo guardar en la nube' };
  },

  /**
   * Decodifica un mensaje o registro proveniente de la nube
   */
  decodeCloudMessageString(rawMessageStr) {
    if (!rawMessageStr || typeof rawMessageStr !== 'string') return null;
    const str = rawMessageStr.trim();

    if (str.startsWith('SF3|')) {
      try {
        return JSON.parse(str.slice(4));
      } catch (e) {
        return null;
      }
    }

    if (str.startsWith('SF3C|')) {
      const parts = str.split('|');
      if (parts.length >= 5) {
        const msgId = parts[1];
        const idx = parseInt(parts[2], 10);
        const total = parseInt(parts[3], 10);
        const chunkData = parts.slice(4).join('|');

        if (!this.chunkBuffer.has(msgId)) {
          this.chunkBuffer.set(msgId, { total, chunks: new Array(total).fill(null), resolved: null });
        }
        const entry = this.chunkBuffer.get(msgId);
        if (entry.resolved) return entry.resolved;

        entry.chunks[idx] = chunkData;

        if (entry.chunks.every(c => c !== null)) {
          const fullJson = entry.chunks.join('');
          try {
            const parsed = JSON.parse(fullJson);
            entry.resolved = parsed;
            return parsed;
          } catch (e) {
            return null;
          }
        }
      }
      return null;
    }

    if (str.startsWith('{')) {
      try {
        return JSON.parse(str);
      } catch (e) {
        return null;
      }
    }

    return null;
  },

  /**
   * Convierte un objeto { name: "SignFlow_Registro", data: { ... } } al formato estándar de registro
   */
  normalizeRestfulDataToRecord(dataObj) {
    if (!dataObj) return null;
    const d = dataObj.data ? dataObj.data : dataObj;
    const ts = d.timestamp || Date.now();
    const evId = d.eventoId || d.listaId || 'dia-de-la-cultura';
    const ctrl = String(d.noControl || d.numControl || '').trim().toUpperCase();
    const sig = d.firmaBase64 || d.firma || '';

    return {
      id: d.id || ('rec_' + ts),
      listaId: evId,
      eventoId: evId,
      listaTitulo: d.listaTitulo || '',
      listaSubtitulo: d.listaSubtitulo || '',
      nombre: d.nombre || 'Participante',
      carrera: d.carrera || 'General',
      semestre: d.semestre || 'No especificado',
      numControl: ctrl,
      noControl: ctrl,
      firma: sig,
      firmaBase64: sig,
      estado: d.estado || 'completado',
      notas: d.notas || '',
      fechaHora: d.fechaHora || new Date(ts).toLocaleString('es-MX'),
      timestamp: ts
    };
  },

  /**
   * Hace GET a la API en la nube para obtener los objetos SignFlow_Registro y eventos sincronizados
   */
  async fetchGlobalCloudEvents(forceFullHistory = false) {
    const now = Date.now();
    this.lastSyncTimestamp = now;

    const serverUrl = CLOUD_INDEX_SERVERS[this.serverPollIndex % CLOUD_INDEX_SERVERS.length];
    this.serverPollIndex = (this.serverPollIndex + 1) % CLOUD_INDEX_SERVERS.length;

    const lastPollForServer = this.lastServerPollTime[serverUrl] || 0;
    const minIntervalMs = forceFullHistory ? 800 : 4500;

    if (now - lastPollForServer >= minIntervalMs) {
      this.lastServerPollTime[serverUrl] = now;
      const prevCursor = this.lastServerCursor[serverUrl];
      const sinceParam = (forceFullHistory || !prevCursor) ? 'all' : `${Math.max(1, prevCursor - 15)}`;

      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);

        const res = await fetch(`${serverUrl}/${CLOUD_GLOBAL_TOPIC}/json?poll=1&since=${sinceParam}`, {
          method: 'GET',
          mode: 'cors',
          signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (res.status === 200) {
          const text = await res.text();
          if (text && text.trim()) {
            const lines = text.trim().split('\n');
            let maxTime = prevCursor || 0;

            for (const line of lines) {
              if (!line.trim()) continue;
              try {
                const envelope = JSON.parse(line);
                if (envelope.time && envelope.time > maxTime) {
                  maxTime = envelope.time;
                }
                if (envelope.event === 'message' && envelope.message) {
                  if (envelope.id && this.seenEnvelopeIds.has(envelope.id)) {
                    continue;
                  }
                  const payload = this.decodeCloudMessageString(envelope.message);
                  if (payload) {
                    if (envelope.id) this.seenEnvelopeIds.add(envelope.id);
                    if (payload.restfulId) {
                      this.saveKnownRestfulId(payload.restfulId);
                    }
                    // Soportar tanto objetos directos { name: "SignFlow_Registro", data: {...} } como acciones tipadas
                    if (payload.name === 'SignFlow_Registro' && payload.data) {
                      const rec = this.normalizeRestfulDataToRecord(payload.data);
                      this.cachedCloudActions.push({
                        type: 'NEW_RECORD',
                        record: rec,
                        list: payload.list || null
                      });
                    } else if (payload.type) {
                      this.cachedCloudActions.push(payload);
                    }
                  }
                }
              } catch (err) {}
            }

            if (maxTime > 0) {
              this.lastServerCursor[serverUrl] = maxTime;
            }
          }
        }
      } catch (e) {}
    }

    // Consultar también GET https://api.restful-api.dev/objects para cualquier ID conocido
    const restfulObjects = await this.fetchRestfulApiObjects(forceFullHistory);
    if (Array.isArray(restfulObjects) && restfulObjects.length > 0) {
      for (const obj of restfulObjects) {
        if (obj && obj.name === 'SignFlow_Registro' && obj.data) {
          const rec = this.normalizeRestfulDataToRecord(obj.data);
          if (rec) {
            this.cachedCloudActions.push({
              type: 'NEW_RECORD',
              record: rec
            });
          }
        }
      }
    }

    return this.cachedCloudActions;
  },

  /**
   * Recupera registros y listas desde TODOS los canales históricos de la nube (v3, v4, v5, v6)
   * y todos los IDs guardados en restful-api.dev para garantizar recuperación completa sin pérdidas.
   */
  async recoverAllHistoricalCloudData() {
    const recoveredActions = [];
    const tasks = [];

    for (const serverUrl of CLOUD_INDEX_SERVERS) {
      for (const topic of LEGACY_CLOUD_TOPICS) {
        tasks.push((async () => {
          try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 5000);
            const res = await fetch(`${serverUrl}/${topic}/json?poll=1&since=all`, {
              method: 'GET',
              mode: 'cors',
              signal: controller.signal
            });
            clearTimeout(timeoutId);
            if (!res.ok) return;
            const text = await res.text();
            if (!text || !text.trim()) return;
            const lines = text.trim().split('\n');
            for (const line of lines) {
              if (!line.trim()) continue;
              try {
                const envelope = JSON.parse(line);
                if (envelope.event === 'message' && envelope.message) {
                  const payload = this.decodeCloudMessageString(envelope.message);
                  if (payload) {
                    if (payload.restfulId) this.saveKnownRestfulId(payload.restfulId);
                    if (payload.name === 'SignFlow_Registro' && payload.data) {
                      const rec = this.normalizeRestfulDataToRecord(payload.data);
                      if (rec) recoveredActions.push({ type: 'NEW_RECORD', record: rec, list: payload.list || null });
                    } else if (payload.type) {
                      recoveredActions.push(payload);
                    }
                  }
                }
              } catch (e) {}
            }
          } catch (e) {}
        })());
      }
    }

    await Promise.allSettled(tasks);

    // Recuperar TODOS los objetos guardados en restful-api.dev en lotes de 20
    const allKnownIds = Array.from(this.knownRestfulIds);
    for (let i = 0; i < allKnownIds.length; i += 20) {
      const batch = allKnownIds.slice(i, i + 20);
      try {
        const query = batch.map(id => `id=${encodeURIComponent(id)}`).join('&');
        const res = await fetch(`${RESTFUL_API_URL}?${query}`, {
          method: 'GET',
          mode: 'cors',
          headers: { 'Accept': 'application/json' }
        });
        if (res.ok) {
          const items = await res.json();
          if (Array.isArray(items)) {
            items.forEach(obj => {
              if (obj && obj.name === 'SignFlow_Registro' && obj.data) {
                this.fetchedRestfulObjects.set(String(obj.id), obj);
                const rec = this.normalizeRestfulDataToRecord(obj.data);
                if (rec) recoveredActions.push({ type: 'NEW_RECORD', record: rec });
              }
            });
          }
        }
      } catch (e) {}
    }

    return recoveredActions;
  },

  dispatchCloudAction(payload, callbacks) {
    if (!payload || !callbacks) return;

    if (payload.name === 'SignFlow_Registro' && payload.data && callbacks.onRecordInsert) {
      const rec = this.normalizeRestfulDataToRecord(payload.data);
      if (rec) callbacks.onRecordInsert(rec);
      return;
    }

    if (!payload.type) return;

    if (payload.type === 'NEW_RECORD' && payload.record && callbacks.onRecordInsert) {
      if (payload.list && callbacks.onListInsert) {
        callbacks.onListInsert(payload.list);
      }
      const rec = this.normalizeRestfulDataToRecord(payload.record);
      callbacks.onRecordInsert(rec);
    } else if (payload.type === 'UPSERT_LIST' && payload.list && callbacks.onListInsert) {
      callbacks.onListInsert(payload.list);
    } else if (payload.type === 'DELETE_RECORD' && payload.id && callbacks.onRecordDelete) {
      callbacks.onRecordDelete(payload.id);
    } else if (payload.type === 'DELETE_LIST' && payload.id && callbacks.onListDelete) {
      callbacks.onListDelete(payload.id);
    } else if (payload.type === 'CLEAR_LIST' && payload.listaId && callbacks.onListClear) {
      callbacks.onListClear(payload.listaId);
    } else if (payload.type === 'ADD_COMMENT' && payload.listaId && payload.comment && callbacks.onCommentAdd) {
      callbacks.onCommentAdd(payload.listaId, payload.comment);
    } else if (payload.type === 'DELETE_COMMENT' && payload.listaId && payload.commentId && callbacks.onCommentDelete) {
      callbacks.onCommentDelete(payload.listaId, payload.commentId);
    } else if (payload.type === 'UPDATE_PROGRESS' && payload.listaId && payload.progress && callbacks.onProgressUpdate) {
      callbacks.onProgressUpdate(payload.listaId, payload.progress, payload.action || 'add');
    } else if (payload.type === 'UPDATE_RECORD_META' && payload.id && payload.patch && callbacks.onRecordMetaUpdate) {
      callbacks.onRecordMetaUpdate(payload.id, payload.patch);
    }
  },

  // ================= SINCRONIZACIÓN CON SERVIDOR WI-FI LOCAL (OPCIONAL EN PUERTO 8000) =================

  isLocalPythonServer() {
    if (typeof window === 'undefined' || window.location.protocol === 'file:') return false;
    return window.location.port === '8000' && (
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname.startsWith('192.168.') ||
      window.location.hostname.startsWith('10.')
    );
  },

  async fetchLocalServerData() {
    if (!this.isLocalPythonServer()) return null;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1800);
      const res = await fetch('./api/datos', {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      if (res.status !== 200) return null;
      const data = await res.json();
      this.localApiAvailable = true;
      return data;
    } catch (e) {
      return null;
    }
  },

  async pushListsToLocalServer(lists) {
    if (!this.isLocalPythonServer()) return false;
    try {
      const res = await fetch('./api/listas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(lists)
      });
      return res.status === 200 || res.status === 201;
    } catch (e) {
      return false;
    }
  },

  async pushRecordToLocalServer(record) {
    if (!this.isLocalPythonServer()) return { ok: false, status: 0 };
    try {
      const res = await fetch('./api/registro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(record)
      });
      return { ok: res.status === 200 || res.status === 201, status: res.status };
    } catch (e) {
      return { ok: false, status: 0 };
    }
  },

  // ================= MÉTODOS DE LISTAS / EVENTOS =================

  async fetchListById(listId) {
    if (!listId) return null;

    if (this.isConfigured()) {
      const cfg = this.getConfig();
      try {
        const res = await fetch(
          `${cfg.url}/rest/v1/listas?id=eq.${encodeURIComponent(listId)}&select=*&limit=1`,
          { method: 'GET', mode: 'cors', headers: this.getSupabaseRestHeaders(null) }
        );
        if (res.status === 200) {
          const rows = await res.json();
          if (Array.isArray(rows) && rows.length > 0) {
            const data = rows[0];
            return {
              id: data.id,
              titulo: data.titulo,
              subtitulo: data.subtitulo || '',
              descripcion: data.descripcion || '',
              estado: data.estado || (data.activa === false ? 'completado' : 'en_proceso'),
              etiquetas: Array.isArray(data.etiquetas) ? data.etiquetas : [],
              comentarios: Array.isArray(data.comentarios) ? data.comentarios : [],
              avances: Array.isArray(data.avances) ? data.avances : [],
              activa: data.activa ?? true,
              timestamp: data.timestamp,
              fechaCreacion: new Date(data.timestamp || Date.now()).toLocaleString('es-MX', {
                dateStyle: 'short',
                timeStyle: 'short'
              })
            };
          }
        }
      } catch (e) {}
    }

    const actions = await this.fetchGlobalCloudEvents(true);
    if (Array.isArray(actions)) {
      const targetKey = normalizeEventKey(listId);
      for (let i = actions.length - 1; i >= 0; i--) {
        const act = actions[i];
        if (act.list && (normalizeEventKey(act.list.id) === targetKey || normalizeEventKey(act.list.titulo) === targetKey)) {
          return act.list;
        }
      }
    }

    return null;
  },

  async fetchLists() {
    if (!this.isConfigured()) return null;
    const cfg = this.getConfig();
    try {
      const res = await fetch(`${cfg.url}/rest/v1/listas?select=*&order=timestamp.desc`, {
        method: 'GET',
        mode: 'cors',
        headers: this.getSupabaseRestHeaders(null)
      });
      if (res.status !== 200) return null;
      const data = await res.json();

      return (data || []).map(item => ({
        id: item.id,
        titulo: item.titulo,
        subtitulo: item.subtitulo || '',
        descripcion: item.descripcion || '',
        estado: item.estado || (item.activa === false ? 'completado' : 'en_proceso'),
        etiquetas: Array.isArray(item.etiquetas) ? item.etiquetas : [],
        comentarios: Array.isArray(item.comentarios) ? item.comentarios : [],
        avances: Array.isArray(item.avances) ? item.avances : [],
        activa: item.activa ?? true,
        timestamp: item.timestamp,
        fechaCreacion: new Date(item.timestamp || Date.now()).toLocaleString('es-MX', {
          dateStyle: 'short',
          timeStyle: 'short'
        })
      }));
    } catch (e) {
      return null;
    }
  },

  async insertList(list) {
    if (!list || !list.id) return false;

    const listMeta = {
      id: list.id,
      titulo: list.titulo,
      subtitulo: list.subtitulo || '',
      descripcion: list.descripcion || '',
      estado: list.estado || (list.activa === false ? 'completado' : 'en_proceso'),
      etiquetas: Array.isArray(list.etiquetas) ? list.etiquetas : [],
      activa: list.activa ?? true,
      timestamp: list.timestamp || Date.now(),
      fechaCreacion: list.fechaCreacion || ''
    };

    const cloudPromise = this.publishToGlobalCloud({
      v: 6,
      type: 'UPSERT_LIST',
      list: listMeta
    });

    if (this.isConfigured()) {
      const cfg = this.getConfig();
      try {
        const enrichedPayload = {
          id: list.id,
          titulo: list.titulo,
          subtitulo: list.subtitulo || '',
          descripcion: list.descripcion || '',
          estado: listMeta.estado,
          etiquetas: listMeta.etiquetas,
          comentarios: Array.isArray(list.comentarios) ? list.comentarios : [],
          avances: Array.isArray(list.avances) ? list.avances : [],
          activa: list.activa ?? true,
          timestamp: list.timestamp || Date.now()
        };
        const res = await fetch(`${cfg.url}/rest/v1/listas?on_conflict=id`, {
          method: 'POST',
          mode: 'cors',
          headers: this.getSupabaseRestHeaders('resolution=merge-duplicates,return=minimal'),
          body: JSON.stringify(enrichedPayload)
        });
        // Compatibilidad hacia atrás si la tabla en Supabase aún no tiene las nuevas columnas
        if (!res.ok) {
          await fetch(`${cfg.url}/rest/v1/listas?on_conflict=id`, {
            method: 'POST',
            mode: 'cors',
            headers: this.getSupabaseRestHeaders('resolution=merge-duplicates,return=minimal'),
            body: JSON.stringify({
              id: list.id,
              titulo: list.titulo,
              subtitulo: list.subtitulo || '',
              activa: list.activa ?? true,
              timestamp: list.timestamp || Date.now()
            })
          }).catch(() => {});
        }
      } catch (e) {}
    }

    const res = await cloudPromise;
    return Boolean(res && res.ok);
  },

  async addComment(listaId, comment) {
    if (!listaId || !comment) return false;
    const res = await this.publishToGlobalCloud({
      v: 6,
      type: 'ADD_COMMENT',
      listaId,
      comment
    });
    return Boolean(res && res.ok);
  },

  async deleteComment(listaId, commentId) {
    if (!listaId || !commentId) return false;
    const res = await this.publishToGlobalCloud({
      v: 6,
      type: 'DELETE_COMMENT',
      listaId,
      commentId
    });
    return Boolean(res && res.ok);
  },

  async updateListProgress(listaId, progress, action = 'add') {
    if (!listaId || !progress) return false;
    const res = await this.publishToGlobalCloud({
      v: 6,
      type: 'UPDATE_PROGRESS',
      listaId,
      progress,
      action
    });
    return Boolean(res && res.ok);
  },

  async updateRecordMeta(recordId, patch) {
    if (!recordId || !patch) return false;
    const res = await this.publishToGlobalCloud({
      v: 6,
      type: 'UPDATE_RECORD_META',
      id: recordId,
      patch
    });
    if (this.isConfigured()) {
      const cfg = this.getConfig();
      try {
        await fetch(`${cfg.url}/rest/v1/registros?id=eq.${encodeURIComponent(recordId)}`, {
          method: 'PATCH',
          mode: 'cors',
          headers: this.getSupabaseRestHeaders('return=minimal'),
          body: JSON.stringify({
            estado: patch.estado,
            notas: patch.notas
          })
        }).catch(() => {});
      } catch (e) {}
    }
    return Boolean(res && res.ok);
  },

  async deleteList(id) {
    this.publishToGlobalCloud({ v: 6, type: 'DELETE_LIST', id }).catch(() => {});

    if (!this.isConfigured()) return true;
    const cfg = this.getConfig();
    try {
      const res = await fetch(`${cfg.url}/rest/v1/listas?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        mode: 'cors',
        headers: this.getSupabaseRestHeaders('return=minimal')
      });
      return res.ok;
    } catch (e) {
      return false;
    }
  },

  // ================= MÉTODOS DE REGISTROS (POST Y GET DE OBJETOS SIGNFLOW_REGISTRO) =================

  async fetchAllRecords(eventoId = null) {
    if (!this.isConfigured()) return null;
    const cfg = this.getConfig();
    try {
      let queryUrl = `${cfg.url}/rest/v1/registros?select=*&order=timestamp.desc`;
      if (eventoId) {
        queryUrl += `&lista_id=eq.${encodeURIComponent(eventoId)}`;
      }
      const res = await fetch(queryUrl, {
        method: 'GET',
        mode: 'cors',
        headers: this.getSupabaseRestHeaders(null)
      });

      if (!res.ok) return null;
      const data = await res.json();

      return (data || []).map(item => ({
        id: item.id,
        listaId: item.lista_id,
        eventoId: item.lista_id,
        nombre: item.nombre,
        carrera: item.carrera,
        semestre: item.semestre || 'No especificado',
        numControl: item.num_control,
        noControl: item.num_control,
        firma: item.firma,
        firmaBase64: item.firma,
        estado: item.estado || 'completado',
        notas: item.notas || '',
        fechaHora: item.fecha_hora,
        timestamp: item.timestamp
      }));
    } catch (e) {
      return null;
    }
  },

  /**
   * Guarda un registro desde el Módulo Público realizando un POST con:
   * { name: "SignFlow_Registro", data: { id, eventoId, nombre, carrera, noControl, firmaBase64, timestamp } }
   * Devuelve { ok: true, status: 200/201 } si fue exitoso, o { ok: false, status: >=400 } si falló la red/nube.
   */
  async insertRecord(record, currentListObj = null, compactFirma = null) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { ok: false, status: 503, error: 'Error de red: no se pudo guardar en la nube' };
    }

    const targetEventoId = record.eventoId || record.listaId || (currentListObj && currentListObj.id) || 'dia-de-la-cultura';
    const finalFirmaBase64 = compactFirma || record.firmaBase64 || record.firma || '';
    const finalNoControl = String(record.noControl || record.numControl || '').trim().toUpperCase();
    const finalTimestamp = record.timestamp || Date.now();

    // Estructura exacta solicitada para la API REST en la nube
    const signFlowCloudObject = {
      name: 'SignFlow_Registro',
      data: {
        id: record.id,
        eventoId: targetEventoId,
        listaId: targetEventoId,
        listaTitulo: (currentListObj && currentListObj.titulo) || record.listaTitulo || '',
        listaSubtitulo: (currentListObj && currentListObj.subtitulo) || record.listaSubtitulo || '',
        nombre: record.nombre,
        carrera: record.carrera,
        semestre: record.semestre || 'No especificado',
        noControl: finalNoControl,
        numControl: finalNoControl,
        firmaBase64: finalFirmaBase64,
        firma: finalFirmaBase64,
        fechaHora: record.fechaHora || new Date(finalTimestamp).toLocaleString('es-MX'),
        timestamp: finalTimestamp
      }
    };

    // 1. Ejecutar POST a https://api.restful-api.dev/objects y al almacén KV global en paralelo
    const [restfulRes, kvSyncRes] = await Promise.all([
      this.postToRestfulApiObject(signFlowCloudObject),
      this.publishToGlobalCloud({
        v: 6,
        type: 'NEW_RECORD',
        name: 'SignFlow_Registro',
        data: signFlowCloudObject.data,
        record: signFlowCloudObject.data,
        list: currentListObj ? {
          id: currentListObj.id,
          titulo: currentListObj.titulo,
          subtitulo: currentListObj.subtitulo || '',
          activa: true,
          timestamp: currentListObj.timestamp || Date.now()
        } : null
      })
    ]);

    // Si restful-api.dev devolvió un ID único, notificarlo en segundo plano para vinculación directa
    if (restfulRes && restfulRes.ok && restfulRes.restfulId) {
      this.publishToGlobalCloud({
        v: 6,
        type: 'RESTFUL_ID_REF',
        restfulId: restfulRes.restfulId
      }).catch(() => {});
    }

    // 2. Si Supabase está configurado opcionalmente, enviar también ahí
    let supabaseOk = false;
    if (this.isConfigured()) {
      const cfg = this.getConfig();
      try {
        let res = await fetch(`${cfg.url}/rest/v1/registros`, {
          method: 'POST',
          mode: 'cors',
          headers: this.getSupabaseRestHeaders('return=representation'),
          body: JSON.stringify({
            id: record.id,
            lista_id: targetEventoId,
            nombre: record.nombre,
            carrera: record.carrera,
            semestre: record.semestre || 'No especificado',
            num_control: finalNoControl,
            firma: record.firma || finalFirmaBase64,
            fecha_hora: signFlowCloudObject.data.fechaHora,
            timestamp: finalTimestamp
          })
        });
        if (!res.ok) {
          res = await fetch(`${cfg.url}/rest/v1/registros`, {
            method: 'POST',
            mode: 'cors',
            headers: this.getSupabaseRestHeaders('return=representation'),
            body: JSON.stringify({
              id: record.id,
              lista_id: targetEventoId,
              nombre: record.nombre,
              carrera: record.carrera,
              num_control: finalNoControl,
              firma: record.firma || finalFirmaBase64,
              fecha_hora: signFlowCloudObject.data.fechaHora,
              timestamp: finalTimestamp
            })
          });
        }
        supabaseOk = (res.status === 200 || res.status === 201 || res.status === 204);
      } catch (e) {}
    }

    // 3. Validar que la petición HTTP a la nube fue exitosa (200 / 201)
    if ((restfulRes && restfulRes.ok) || (kvSyncRes && kvSyncRes.ok) || supabaseOk) {
      const status = (restfulRes && restfulRes.ok) ? restfulRes.status : ((kvSyncRes && kvSyncRes.status) || 200);
      return { ok: true, status };
    }

    const failedStatus = (restfulRes && restfulRes.status >= 400) ? restfulRes.status : 500;
    return {
      ok: false,
      status: failedStatus,
      error: 'Error de red: no se pudo guardar en la nube'
    };
  },

  async deleteRecord(id) {
    this.publishToGlobalCloud({ v: 6, type: 'DELETE_RECORD', id }).catch(() => {});

    if (!this.isConfigured()) return true;
    const cfg = this.getConfig();
    try {
      const res = await fetch(`${cfg.url}/rest/v1/registros?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        mode: 'cors',
        headers: this.getSupabaseRestHeaders('return=minimal')
      });
      return res.ok;
    } catch (e) {
      return false;
    }
  },

  async clearRecordsByList(listaId) {
    this.publishToGlobalCloud({ v: 6, type: 'CLEAR_LIST', listaId }).catch(() => {});

    if (!this.isConfigured()) return true;
    const cfg = this.getConfig();
    try {
      const res = await fetch(`${cfg.url}/rest/v1/registros?lista_id=eq.${encodeURIComponent(listaId)}`, {
        method: 'DELETE',
        mode: 'cors',
        headers: this.getSupabaseRestHeaders('return=minimal')
      });
      return res.ok;
    } catch (e) {
      return false;
    }
  },

  // ================= ESCUCHA EN TIEMPO REAL (SSE STREAM MULTI-SERVIDOR) =================

  subscribeToChanges(callbacks) {
    this.cloudCallbacks = callbacks;

    if (typeof window !== 'undefined' && 'EventSource' in window) {
      if (Array.isArray(this.sseSources)) {
        this.sseSources.forEach(s => {
          try { s.close(); } catch (e) {}
        });
      }
      this.sseSources = [];

      CLOUD_INDEX_SERVERS.forEach((serverUrl) => {
        try {
          const sseUrl = `${serverUrl}/${CLOUD_GLOBAL_TOPIC}/sse?since=all`;
          const source = new EventSource(sseUrl);

          source.onopen = () => {
            this.isLive = true;
          };

          source.onmessage = (event) => {
            if (!event || !event.data) return;
            try {
              const envelope = JSON.parse(event.data);
              if (envelope && envelope.time) {
                const cur = this.lastServerCursor[serverUrl] || 0;
                if (envelope.time > cur) this.lastServerCursor[serverUrl] = envelope.time;
              }
              if (envelope && envelope.message) {
                if (envelope.id && this.seenEnvelopeIds.has(envelope.id)) {
                  return;
                }
                const payload = this.decodeCloudMessageString(envelope.message);
                if (payload) {
                  if (envelope.id) this.seenEnvelopeIds.add(envelope.id);
                  if (payload.restfulId) {
                    this.saveKnownRestfulId(payload.restfulId);
                  }
                  this.cachedCloudActions.push(payload);
                  this.dispatchCloudAction(payload, this.cloudCallbacks);
                }
              }
            } catch (e) {}
          };

          this.sseSources.push(source);
        } catch (e) {}
      });
    }
  }
};

window.CloudManager = CloudManager;
