/* ==========================================================================
   Happy Kids Moda Infantil - Core Application Controller + Cloud Database Sync
   Santa Fé do Sul - SP | WhatsApp: (17) 99773-2964
   ========================================================================== */

const STORAGE_KEYS = {
  CLOUD_CACHE: "happykids_cloud_state_v4_clean",
  CART: "happykids_cart_v3_clean",
  FAVORITES: "happykids_favorites_v3_clean"
};

// Categorias padrão + suporte nativo à categoria Calçados (13 ao 18)
const DEFAULT_CATEGORIES = [
  { value: "Calçados", label: "Calçados", icon: "👟" }
];

function isFootwearCategory(catName) {
  if (!catName) return false;
  const norm = String(catName)
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return (
    norm === "calcados" ||
    norm === "calcado" ||
    norm.includes("calcado") ||
    norm.includes("sapatinho") ||
    norm.includes("sapato") ||
    norm.includes("tenis") ||
    norm.includes("sandalia")
  );
}

function isFootwearProduct(product) {
  if (!product) return false;
  return isFootwearCategory(product.category);
}

function getShoeSizesList() {
  return typeof SHOE_SIZES !== "undefined" && Array.isArray(SHOE_SIZES)
    ? SHOE_SIZES
    : ["13", "14", "15", "16", "17", "18"];
}

function getClothingSizesList() {
  return typeof CLOTHING_SIZES !== "undefined" && Array.isArray(CLOTHING_SIZES)
    ? CLOTHING_SIZES
    : ["RN", "P", "M", "G", "1", "2", "3", "4", "6", "8", "10", "12", "14", "16", "18"];
}

// Estado do Banco de Dados em Nuvem (Sincronizado para Todos os Clientes)
const CloudDB = {
  sha: null,
  unlockedToken: null,
  isSyncing: false,
  lastSyncedAt: null,
  loadedFromAuthoritativeRemote: false,
  hasPendingLocalChanges: false,
  baseState: null,
  writeQueue: Promise.resolve(),
  state: {
    version: 2,
    updatedAt: null,
    soldOutIds: [],        // IDs de produtos retirados do catálogo (vendidos/esgotados)
    productOverrides: {},  // Alterações de preço, tamanhos disponíveis, nome, destaque por ID
    customProducts: [],    // Novos produtos cadastrados pelo painel do lojista
    customCategories: [],  // Novas categorias criadas pela lojista no painel
    customBrands: [],      // Novas marcas criadas pela lojista no painel
    heroBanners: null,     // Fotos/slides personalizados do Banner do Topo (null = usar padrão)
    deletedIds: []         // IDs excluídos permanentemente
  }
};

// Estado Global da Aplicação
const AppState = {
  currentView: "home", // 'home' | 'catalog' | 'product' | 'about' | 'contact' | 'admin'
  allProducts: [],     // Todos os produtos (incluindo os marcados como vendidos/esgotados para o lojista)
  products: [],        // Apenas produtos ativos/disponíveis exibidos para os clientes na vitrine
  cart: [],
  favorites: [],
  heroSlideIndex: 0,
  heroTimer: null,
  homeTab: "destaques", // 'destaques' | 'meninas' | 'meninos' | 'bebe' | 'juvenil'

  // Estado dos Filtros da Vitrine / Catálogo
  filters: {
    search: "",
    gender: "todos",
    ageGroup: "todos",
    size: "todos",
    season: "todos",
    category: "todos",
    brand: "todos",
    onSale: false,
    sortBy: "relevancia"
  },

  // Estado da Página de Detalhes do Produto Atual
  activeProduct: {
    id: null,
    selectedSize: null,
    selectedImageIndex: 0,
    quantity: 1,
    activeTab: "descricao"
  },

  // Estado do Painel do Lojista (CMS) com proteção por senha (210845)
  admin: {
    isAuthenticated: false,
    quickCodeQuery: "",
    showOnlySoldOutInQuick: false,
    editingId: null,
    searchQuery: "",
    filterSeason: "todos",
    filterCategory: "todos",
    filterBrand: "todos",
    filterStockStatus: "todos", // 'todos' | 'ativos' | 'vendidos'
    uploadedImageDataUrl: "",
    uploadedBannerDataUrl: "",
    pendingImageUploadPromise: null,
    pendingBannerUploadPromise: null,
    analytics: {
      loading: false,
      error: null,
      data: null,
      chartMode: "days",
      lastFetchedAt: 0
    }
  }
};

/* ==========================================================================
   1. Inicialização, Banco de Dados em Nuvem e Persistência
   ========================================================================== */

function initApp() {
  loadLocalCache();
  initNavHistory();
  rebuildCatalogFromState();
  renderAll();
  startHeroCarousel();
  setupGlobalListeners();

  // Busca o estado atualizado do Banco de Dados na Nuvem em tempo real
  fetchCloudDatabaseState();
}

function fixMojibake(val) {
  if (!val) return val;
  if (Array.isArray(val)) return val.map(fixMojibake);
  if (typeof val !== "string") return val;
  if (!val.includes("Ã") && !val.includes("Â") && !val.includes("â€") && !val.includes("\u00C3")) return val;
  return val
    .replace(/\u00C3\u00A7/g, "ç")
    .replace(/\u00C3\u0087/g, "Ç")
    .replace(/\u00C3\u00A3/g, "ã")
    .replace(/\u00C3\u0083/g, "Ã")
    .replace(/\u00C3\u00A1/g, "á")
    .replace(/\u00C3\u0081/g, "Á")
    .replace(/\u00C3\u00A9/g, "é")
    .replace(/\u00C3\u0089/g, "É")
    .replace(/\u00C3\u00AD/g, "í")
    .replace(/\u00C3\u008D/g, "Í")
    .replace(/\u00C3\u00B3/g, "ó")
    .replace(/\u00C3\u0093/g, "Ó")
    .replace(/\u00C3\u00B5/g, "õ")
    .replace(/\u00C3\u0095/g, "Õ")
    .replace(/\u00C3\u00BA/g, "ú")
    .replace(/\u00C3\u009A/g, "Ú")
    .replace(/\u00C3\u00AA/g, "ê")
    .replace(/\u00C3\u008A/g, "Ê")
    .replace(/\u00C3\u00A2/g, "â")
    .replace(/\u00C3\u0082/g, "Â")
    .replace(/\u00C3\u00B4/g, "ô")
    .replace(/\u00C3\u0094/g, "Ô")
    .replace(/\u00C3\u00A0/g, "à")
    .replace(/\u00C3 /g, "à")
    .replace(/\u00C3\u0080/g, "À")
    .replace(/\u00C2\u00BA/g, "º")
    .replace(/\u00C2\u00AA/g, "ª")
    .replace(/\u00C2\u00B0/g, "°")
    .replace(/â€“/g, "–")
    .replace(/â€”/g, "—")
    .replace(/â€œ/g, "“")
    .replace(/â€/g, "”")
    .replace(/â€˜/g, "‘")
    .replace(/â€™/g, "’");
}

function loadLocalCache() {
  try {
    localStorage.removeItem("happykids_products_v1");
    localStorage.removeItem("happykids_products_v2_real");

    const cachedCloud = localStorage.getItem(STORAGE_KEYS.CLOUD_CACHE);
    if (cachedCloud) {
      const parsed = JSON.parse(cachedCloud);
      if (parsed && typeof parsed === "object") {
        CloudDB.state = normalizeCloudStateShape(parsed);
        CloudDB.baseState = cloneCloudStateSnapshot(CloudDB.state);
      }
    }

    const savedCart = localStorage.getItem(STORAGE_KEYS.CART);
    AppState.cart = savedCart ? JSON.parse(savedCart) : [];

    const savedFavs = localStorage.getItem(STORAGE_KEYS.FAVORITES);
    AppState.favorites = savedFavs ? JSON.parse(savedFavs) : [];
  } catch (err) {
    console.warn("Inicializando estado padrão:", err);
  }
}

function saveCloudCacheLocally() {
  try {
    localStorage.setItem(STORAGE_KEYS.CLOUD_CACHE, JSON.stringify(CloudDB.state));
  } catch (e) {}
}

function sortSizesInOfficialOrder(sizesArr) {
  const unique = [...new Set(Array.isArray(sizesArr) ? sizesArr : [])];
  return unique.sort((a, b) => {
    const ia = ALL_SIZES.indexOf(a);
    const ib = ALL_SIZES.indexOf(b);
    if (ia === -1 && ib === -1) return String(a).localeCompare(String(b));
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
}

// Reconstrói a lista de produtos combinando o catálogo base + alterações da nuvem
function rebuildCatalogFromState() {
  const soldOutSet = new Set(CloudDB.state.soldOutIds || []);
  const deletedSet = new Set(CloudDB.state.deletedIds || []);
  const overrides = CloudDB.state.productOverrides || {};
  const customList = Array.isArray(CloudDB.state.customProducts) ? CloudDB.state.customProducts : [];

  const buildMergedProduct = (p) => {
    const ov = overrides[p.id] || {};
    const baseRegistered =
      Array.isArray(ov.registeredSizes) && ov.registeredSizes.length > 0
        ? ov.registeredSizes
        : Array.isArray(p.registeredSizes) && p.registeredSizes.length > 0
        ? p.registeredSizes
        : Array.isArray(p.sizes)
        ? p.sizes
        : [];
    const activeSizes = Array.isArray(ov.sizes)
      ? ov.sizes
      : Array.isArray(p.sizes)
      ? p.sizes
      : [];
    const allSizes = sortSizesInOfficialOrder([...baseRegistered, ...activeSizes]);

    let finalPrice = Number(ov.price !== undefined ? ov.price : p.price);
    let onSale = ov.onSale !== undefined ? Boolean(ov.onSale) : Boolean(p.onSale);
    let finalOldPrice = ov.oldPrice !== undefined ? ov.oldPrice : p.oldPrice;

    if (!onSale) {
      finalOldPrice = null;
    } else if (finalOldPrice !== null && finalOldPrice !== undefined && finalOldPrice !== "") {
      const numOld = Number(finalOldPrice);
      if (!isNaN(numOld) && numOld > 0) {
        if (numOld < finalPrice) {
          // Inversão humana detectada automaticamente (ex: "De" preenchido com o valor com desconto)
          finalOldPrice = finalPrice;
          finalPrice = numOld;
          onSale = true;
        } else if (numOld > finalPrice) {
          finalOldPrice = numOld;
          onSale = true;
        }
      }
    }

    const finalColor = ov.color !== undefined ? (ov.color ? String(ov.color).trim() : null) : (p.color ? String(p.color).trim() : null);
    const finalSku = ov.sku !== undefined ? ov.sku : (p.sku !== undefined ? p.sku : null);

    return {
      ...p,
      ...ov,
      name: fixMojibake(ov.name !== undefined ? ov.name : p.name),
      category: fixMojibake(ov.category !== undefined ? ov.category : p.category),
      brand: fixMojibake(ov.brand !== undefined ? ov.brand : p.brand),
      description: fixMojibake(ov.description !== undefined ? ov.description : p.description),
      fabric: fixMojibake(ov.fabric !== undefined ? ov.fabric : p.fabric),
      washing: fixMojibake(ov.washing !== undefined ? ov.washing : p.washing),
      price: finalPrice,
      oldPrice: finalOldPrice,
      onSale,
      color: fixMojibake(finalColor),
      sku: finalSku,
      sizes: sortSizesInOfficialOrder(activeSizes),
      registeredSizes: allSizes,
      allSizes,
      isSoldOut: soldOutSet.has(p.id)
    };
  };

  const mergedBase = INITIAL_PRODUCTS.filter((p) => !deletedSet.has(p.id)).map(buildMergedProduct);
  const mergedCustom = customList.filter((p) => p && !deletedSet.has(p.id)).map(buildMergedProduct);

  // Lista completa (para o Painel do Lojista poder ver tanto ativos quanto vendidos/retirados)
  AppState.allProducts = [...mergedCustom, ...mergedBase];

  // Lista apenas de produtos em estoque (visível para os clientes da loja)
  AppState.products = AppState.allProducts.filter((p) => !p.isSoldOut && p.sizes && p.sizes.length > 0);

  // Mantém sacola sincronizada com alterações do lojista (ex: cor atualizada, preço alterado)
  syncCartWithCatalog();
}

function syncCartWithCatalog() {
  if (!AppState.cart || AppState.cart.length === 0 || !AppState.allProducts) return;
  let changed = false;
  AppState.cart = AppState.cart.map((item) => {
    const live = AppState.allProducts.find((p) => p.id === item.productId);
    if (!live) return item;
    const liveColor = (live.color && String(live.color).trim()) || (typeof getProductColorOrVariant === "function" ? getProductColorOrVariant(live) : null);
    const livePrice = Number(live.price);
    const liveName = live.name;
    const liveSku = live.sku || item.sku;
    const liveImage = (live.images && live.images[0]) || item.image;

    const hasNewColor = liveColor && liveColor !== "Padrão" && liveColor !== "Única" && item.color !== liveColor;
    const hasNewPrice = !isNaN(livePrice) && livePrice > 0 && item.price !== livePrice;
    const hasNewName = liveName && item.name !== liveName;
    const hasNewImage = liveImage && item.image !== liveImage;
    const hasNewSku = liveSku && item.sku !== liveSku;

    if (hasNewColor || hasNewPrice || hasNewName || hasNewImage || hasNewSku) {
      changed = true;
      return {
        ...item,
        price: !isNaN(livePrice) && livePrice > 0 ? livePrice : item.price,
        name: liveName || item.name,
        color: (liveColor && liveColor !== "Padrão" && liveColor !== "Única") ? liveColor : item.color,
        image: liveImage || item.image,
        sku: liveSku || item.sku
      };
    }
    return item;
  });

  if (changed && typeof saveCartToStorage === "function") {
    saveCartToStorage();
  }
}

// Descriptografa a chave de gravação na nuvem usando a senha do lojista (210845)
function unlockCloudWriteToken(password) {
  const hex = STORE_CONFIG.encryptedCloudKey || "";
  if (!hex) return null;
  const key = `${password}_happykids_salt`;
  let out = "";
  for (let i = 0; i < hex.length; i += 2) {
    const byteVal = parseInt(hex.substr(i, 2), 16);
    const keyChar = key.charCodeAt((i / 2) % key.length);
    out += String.fromCharCode(byteVal ^ keyChar);
  }
  return out;
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary);
}

function base64ToUtf8(b64) {
  const clean = b64.replace(/\s/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function normalizeCloudStateShape(parsed) {
  if (!parsed || typeof parsed !== "object") return null;
  return {
    version: 2,
    updatedAt: parsed.updatedAt || null,
    soldOutIds: Array.isArray(parsed.soldOutIds) ? [...parsed.soldOutIds] : [],
    productOverrides: parsed.productOverrides && typeof parsed.productOverrides === "object" ? { ...parsed.productOverrides } : {},
    customProducts: Array.isArray(parsed.customProducts) ? [...parsed.customProducts] : [],
    customCategories: Array.isArray(parsed.customCategories) ? parsed.customCategories.map(fixMojibake) : [],
    customBrands: Array.isArray(parsed.customBrands) ? parsed.customBrands.map(fixMojibake) : [],
    heroBanners: Array.isArray(parsed.heroBanners) ? [...parsed.heroBanners] : null,
    deletedIds: Array.isArray(parsed.deletedIds) ? [...parsed.deletedIds] : []
  };
}

function cloneCloudStateSnapshot(state) {
  if (!state || typeof state !== "object") return null;
  try {
    return JSON.parse(JSON.stringify(state));
  } catch (e) {
    return null;
  }
}

function enqueueGitHubWrite(taskFn) {
  const next = CloudDB.writeQueue.catch(() => {}).then(() => taskFn());
  CloudDB.writeQueue = next.catch(() => {});
  return next;
}

async function fetchGitHubBlobJson(sha, authHeaders) {
  if (!sha || !STORE_CONFIG.cloudRepoApiUrl) return null;
  const repoRoot = STORE_CONFIG.cloudRepoApiUrl.split("/contents/")[0];
  const blobUrl = `${repoRoot}/git/blobs/${sha}?t=${Date.now()}`;
  const blobRes = await fetch(blobUrl, { headers: authHeaders, cache: "no-store" });
  if (!blobRes.ok) return null;
  const blobData = await blobRes.json();
  if (!blobData || !blobData.content) return null;
  const decoded = base64ToUtf8(blobData.content);
  return JSON.parse(decoded);
}

async function fetchRemoteCloudStateWithSha() {
  const headers = { Accept: "application/vnd.github+json" };
  if (CloudDB.unlockedToken) {
    headers.Authorization = `token ${CloudDB.unlockedToken}`;
  }

  // 1. Leitura principal via API de Contents do GitHub (funciona até 1 MB em 1 requisição)
  try {
    const apiUrl = `${STORE_CONFIG.cloudRepoApiUrl}?t=${Date.now()}`;
    const res = await fetch(apiUrl, { headers, cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (data && data.content && String(data.content).trim().length > 0) {
        const decodedJson = base64ToUtf8(data.content);
        const parsed = normalizeCloudStateShape(JSON.parse(decodedJson));
        if (parsed) {
          return { parsed, sha: data.sha || null, authoritative: true, source: "github-contents" };
        }
      }
      // Arquivos > 1 MB retornam content vazio na API Contents -> ler via Git Blobs API (suporta até 100 MB)
      if (data && data.sha) {
        const blobParsed = normalizeCloudStateShape(await fetchGitHubBlobJson(data.sha, headers));
        if (blobParsed) {
          return { parsed: blobParsed, sha: data.sha, authoritative: true, source: "github-blob" };
        }
      }
    } else if (res.status === 403 || res.status === 422) {
      // Fallback para arquivos > 1 MB quando Contents retorna 403 too_large: listar pasta db/ para obter o SHA atual
      try {
        const dirUrl = STORE_CONFIG.cloudRepoApiUrl.replace(/\/[^/]+$/, `?ref=main&t=${Date.now()}`);
        const dirRes = await fetch(dirUrl, { headers, cache: "no-store" });
        if (dirRes.ok) {
          const entries = await dirRes.json();
          const entry = Array.isArray(entries) ? entries.find((item) => item.name === "catalog-state.json") : null;
          if (entry && entry.sha) {
            const blobParsed = normalizeCloudStateShape(await fetchGitHubBlobJson(entry.sha, headers));
            if (blobParsed) {
              return { parsed: blobParsed, sha: entry.sha, authoritative: true, source: "github-dir-blob" };
            }
          }
        }
      } catch (dirErr) {
        console.warn("Falha ao ler via pasta/blob do GitHub:", dirErr);
      }
    }
  } catch (apiErr) {
    console.warn("Falha na leitura via API GitHub:", apiErr);
  }

  // 2. Fallback para raw.githubusercontent.com (atualizado com main mesmo em rate-limit anônimo ou > 1 MB)
  try {
    const rawBase = (STORE_CONFIG.cloudUploadsCdnBaseUrl || "https://raw.githubusercontent.com/felipesfs7/happy-kids-moda-infantil/main/assets/uploads")
      .replace(/\/assets\/uploads\/?$/, "");
    const rawRes = await fetch(`${rawBase}/db/catalog-state.json?t=${Date.now()}`, { cache: "no-store" });
    if (rawRes.ok) {
      const rawJson = await rawRes.json();
      const parsed = normalizeCloudStateShape(rawJson);
      if (parsed) {
        return { parsed, sha: null, authoritative: false, source: "github-raw" };
      }
    }
  } catch (rawErr) {
    console.warn("Falha na leitura via raw.githubusercontent:", rawErr);
  }

  // 3. Último fallback: JSON estático hospedado junto ao site
  const fallbackRes = await fetch(`db/catalog-state.json?t=${Date.now()}`, { cache: "no-store" });
  if (fallbackRes.ok) {
    const parsed = normalizeCloudStateShape(await fallbackRes.json());
    if (parsed) {
      return { parsed, sha: null, authoritative: false, source: "local-static" };
    }
  }

  return null;
}

function mergeOrderedStringSets(baseArr, remoteArr, localArr, caseInsensitive = false) {
  const norm = (v) => {
    const s = String(v || "").trim();
    return caseInsensitive ? s.toLowerCase() : s;
  };
  const baseKeys = new Set((baseArr || []).map(norm).filter(Boolean));
  const localKeys = new Set((localArr || []).map(norm).filter(Boolean));
  const removedByLocal = new Set([...baseKeys].filter((k) => !localKeys.has(k)));
  const addedByLocal = (localArr || []).filter((item) => {
    const k = norm(item);
    return k && !baseKeys.has(k);
  });

  const out = [];
  const seen = new Set();
  for (const item of remoteArr || []) {
    const k = norm(item);
    if (!k || removedByLocal.has(k) || seen.has(k)) continue;
    seen.add(k);
    out.push(String(item).trim());
  }
  for (const item of addedByLocal) {
    const k = norm(item);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(String(item).trim());
  }
  return out;
}

function mergeCloudStates(baseState, remoteState, localState) {
  const base = normalizeCloudStateShape(baseState) || {
    version: 2,
    updatedAt: null,
    soldOutIds: [],
    productOverrides: {},
    customProducts: [],
    customCategories: [],
    customBrands: [],
    heroBanners: null,
    deletedIds: []
  };
  const remote = normalizeCloudStateShape(remoteState) || base;
  const local = normalizeCloudStateShape(localState) || base;

  const baseDeleted = new Set(base.deletedIds || []);
  const localDeleted = new Set(local.deletedIds || []);
  const deletedRemovedLocally = new Set([...baseDeleted].filter((id) => !localDeleted.has(id)));
  const deletedAddedLocally = [...localDeleted].filter((id) => !baseDeleted.has(id));

  const mergedDeletedIds = [];
  const deletedSeen = new Set();
  for (const id of [...(remote.deletedIds || []), ...deletedAddedLocally]) {
    if (!id || deletedRemovedLocally.has(id) || deletedSeen.has(id)) continue;
    deletedSeen.add(id);
    mergedDeletedIds.push(id);
  }
  const mergedDeletedSet = new Set(mergedDeletedIds);

  const mergedSoldOut = mergeOrderedStringSets(base.soldOutIds, remote.soldOutIds, local.soldOutIds, false)
    .filter((id) => !mergedDeletedSet.has(id));
  const mergedCategories = mergeOrderedStringSets(base.customCategories, remote.customCategories, local.customCategories, true);
  const mergedBrands = mergeOrderedStringSets(base.customBrands, remote.customBrands, local.customBrands, true);

  // Merge productOverrides
  const mergedOverrides = { ...(remote.productOverrides || {}) };
  const baseOv = base.productOverrides || {};
  const localOv = local.productOverrides || {};
  Object.keys(baseOv).forEach((k) => {
    if (!(k in localOv)) {
      delete mergedOverrides[k];
    }
  });
  Object.keys(localOv).forEach((k) => {
    if (mergedDeletedSet.has(k)) {
      delete mergedOverrides[k];
      return;
    }
    const baseStr = JSON.stringify(baseOv[k] || null);
    const localStr = JSON.stringify(localOv[k] || null);
    if (localStr !== baseStr || !(k in mergedOverrides)) {
      mergedOverrides[k] = cloneCloudStateSnapshot(localOv[k]);
    }
  });

  // Merge customProducts (3-way por ID: preserva tudo do servidor + edições/novos produtos locais)
  const baseProdMap = new Map();
  (base.customProducts || []).forEach((p) => { if (p && p.id) baseProdMap.set(p.id, p); });

  const localEditedMap = new Map();
  const localAddedList = [];
  (local.customProducts || []).forEach((p) => {
    if (!p || !p.id || mergedDeletedSet.has(p.id)) return;
    const baseItem = baseProdMap.get(p.id);
    if (!baseItem) {
      localAddedList.push(cloneCloudStateSnapshot(p));
    } else if (JSON.stringify(p) !== JSON.stringify(baseItem)) {
      localEditedMap.set(p.id, cloneCloudStateSnapshot(p));
    }
  });

  const mergedProducts = [];
  const prodSeen = new Set();
  for (const p of localAddedList) {
    if (!p || !p.id || mergedDeletedSet.has(p.id) || prodSeen.has(p.id)) continue;
    prodSeen.add(p.id);
    mergedProducts.push(p);
  }
  for (const p of remote.customProducts || []) {
    if (!p || !p.id || mergedDeletedSet.has(p.id) || prodSeen.has(p.id)) continue;
    prodSeen.add(p.id);
    if (localEditedMap.has(p.id)) {
      mergedProducts.push(localEditedMap.get(p.id));
    } else {
      mergedProducts.push(cloneCloudStateSnapshot(p));
    }
  }

  // Merge heroBanners se houve alteração local em relação ao base
  let mergedHeroBanners = Array.isArray(remote.heroBanners) ? cloneCloudStateSnapshot(remote.heroBanners) : null;
  if (JSON.stringify(local.heroBanners || null) !== JSON.stringify(base.heroBanners || null)) {
    if (local.heroBanners === null) {
      mergedHeroBanners = null;
    } else if (Array.isArray(local.heroBanners) && Array.isArray(remote.heroBanners)) {
      const baseBannerMap = new Map((base.heroBanners || []).map((b) => [String(b.id), b]));
      const localBannerIds = new Set(local.heroBanners.map((b) => String(b.id)));
      const removedBannerIds = new Set([...baseBannerMap.keys()].filter((id) => !localBannerIds.has(id)));
      const addedBanners = local.heroBanners.filter((b) => !baseBannerMap.has(String(b.id)));

      const outBanners = [];
      const bSeen = new Set();
      for (const b of addedBanners) {
        const bid = String(b.id);
        if (!bSeen.has(bid)) {
          bSeen.add(bid);
          outBanners.push(cloneCloudStateSnapshot(b));
        }
      }
      for (const b of remote.heroBanners) {
        const bid = String(b.id);
        if (removedBannerIds.has(bid) || bSeen.has(bid)) continue;
        bSeen.add(bid);
        outBanners.push(cloneCloudStateSnapshot(b));
      }
      mergedHeroBanners = outBanners;
    } else {
      mergedHeroBanners = cloneCloudStateSnapshot(local.heroBanners);
    }
  }

  return {
    version: 2,
    updatedAt: new Date().toISOString(),
    soldOutIds: mergedSoldOut,
    productOverrides: mergedOverrides,
    customProducts: mergedProducts,
    customCategories: mergedCategories,
    customBrands: mergedBrands,
    heroBanners: mergedHeroBanners,
    deletedIds: mergedDeletedIds
  };
}

// Lê o estado mais recente do Banco de Dados na Nuvem (para todos os clientes)
async function fetchCloudDatabaseState() {
  if (CloudDB.isSyncing) return;
  updateCloudSyncBadge("syncing", "Sincronizando estoque...");
  try {
    const result = await fetchRemoteCloudStateWithSha();
    if (!result || !result.parsed) {
      updateCloudSyncBadge("local", "Modo Local");
      return;
    }

    const incomingTs = result.parsed.updatedAt ? new Date(result.parsed.updatedAt).getTime() : 0;
    const localTs = CloudDB.state && CloudDB.state.updatedAt ? new Date(CloudDB.state.updatedAt).getTime() : 0;
    const hasLocalProducts = Array.isArray(CloudDB.state.customProducts) && CloudDB.state.customProducts.length > 0;

    if (!result.authoritative) {
      // NUNCA sobrescreve cache local mais recente com fallback estático/CDN mais antigo
      if (hasLocalProducts && localTs > incomingTs) {
        updateCloudSyncBadge("online", "Catálogo Sincronizado (Cache Atualizado)");
        return;
      }
      if (!CloudDB.baseState) {
        CloudDB.baseState = cloneCloudStateSnapshot(result.parsed);
      }
      applyIncomingCloudState(result.parsed);
      updateCloudSyncBadge("online", "Catálogo Sincronizado");
      return;
    }

    // Leitura autoritativa direto do GitHub (API Contents ou Blobs até 100 MB)
    CloudDB.sha = result.sha;
    CloudDB.loadedFromAuthoritativeRemote = true;

    if (CloudDB.hasPendingLocalChanges && CloudDB.baseState) {
      const merged = mergeCloudStates(CloudDB.baseState, result.parsed, CloudDB.state);
      CloudDB.baseState = cloneCloudStateSnapshot(result.parsed);
      applyIncomingCloudState(merged);
    } else {
      CloudDB.baseState = cloneCloudStateSnapshot(result.parsed);
      applyIncomingCloudState(result.parsed);
    }

    updateCloudSyncBadge("online", "Banco em Nuvem Conectado (Tempo Real)");
  } catch (err) {
    console.warn("Modo offline/cache local ativo:", err);
    updateCloudSyncBadge("local", "Modo Local");
  }
}

function applyIncomingCloudState(parsed) {
  const normalized = normalizeCloudStateShape(parsed);
  if (!normalized) return;
  CloudDB.state = {
    ...normalized,
    updatedAt: normalized.updatedAt || new Date().toISOString()
  };
  saveCloudCacheLocally();
  rebuildCatalogFromState();
  renderAll();
  checkDeepLinkProduct();
}

// Salva imediatamente qualquer alteração do lojista no Banco de Dados em Nuvem (enfileirado + 3-way merge)
async function syncCloudDatabase(actionDescription = "Atualização de estoque pelo Painel do Lojista") {
  CloudDB.state.updatedAt = new Date().toISOString();
  CloudDB.hasPendingLocalChanges = true;
  saveCloudCacheLocally();
  rebuildCatalogFromState();
  renderAll();

  if (!CloudDB.unlockedToken) {
    CloudDB.unlockedToken = unlockCloudWriteToken(STORE_CONFIG.adminPassword || "210845");
  }

  updateCloudSyncBadge("syncing", "Salvando no banco em nuvem...");

  return enqueueGitHubWrite(async () => {
    CloudDB.isSyncing = true;
    try {
      // Se esta sessão nunca carregou o estado autoritativo do GitHub ou não tem SHA,
      // lê o remoto antes de gravar e faz 3-way merge para JAMAIS apagar produtos recentes.
      if (!CloudDB.loadedFromAuthoritativeRemote || !CloudDB.sha) {
        const preCheck = await fetchRemoteCloudStateWithSha();
        if (preCheck && preCheck.authoritative && preCheck.parsed) {
          CloudDB.sha = preCheck.sha;
          CloudDB.loadedFromAuthoritativeRemote = true;
          const remoteTs = preCheck.parsed.updatedAt ? new Date(preCheck.parsed.updatedAt).getTime() : 0;
          const baseTs = CloudDB.baseState && CloudDB.baseState.updatedAt ? new Date(CloudDB.baseState.updatedAt).getTime() : 0;
          if (!CloudDB.baseState || remoteTs > baseTs || (preCheck.parsed.customProducts || []).length !== (CloudDB.baseState.customProducts || []).length) {
            const mergedBeforePut = mergeCloudStates(CloudDB.baseState, preCheck.parsed, CloudDB.state);
            CloudDB.state = mergedBeforePut;
            CloudDB.baseState = cloneCloudStateSnapshot(preCheck.parsed);
            saveCloudCacheLocally();
            rebuildCatalogFromState();
            renderAll();
          }
        }
      }

      const doPut = async (shaToUse) => {
        const jsonString = JSON.stringify(CloudDB.state, null, 2);
        const bodyPayload = {
          message: `CMS Happy Kids: ${actionDescription}`,
          content: utf8ToBase64(jsonString),
          branch: "main"
        };
        if (shaToUse) {
          bodyPayload.sha = shaToUse;
        }
        return fetch(STORE_CONFIG.cloudRepoApiUrl, {
          method: "PUT",
          headers: {
            Authorization: `token ${CloudDB.unlockedToken}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json"
          },
          body: JSON.stringify(bodyPayload)
        });
      };

      let putRes = await doPut(CloudDB.sha);
      if (putRes.ok) {
        const putData = await putRes.json();
        if (putData && putData.content && putData.content.sha) {
          CloudDB.sha = putData.content.sha;
        }
        CloudDB.lastSyncedAt = new Date();
        CloudDB.loadedFromAuthoritativeRemote = true;
        CloudDB.hasPendingLocalChanges = false;
        CloudDB.baseState = cloneCloudStateSnapshot(CloudDB.state);
        updateCloudSyncBadge("online", "Salvo na Nuvem! Visível para todos os clientes");
        return;
      }

      // Em conflito de SHA (409/422), busca remoto atualizado (suportando > 1 MB) e faz 3-way merge sem perder nada!
      const conflictRemote = await fetchRemoteCloudStateWithSha();
      if (conflictRemote && conflictRemote.authoritative && conflictRemote.parsed) {
        const merged = mergeCloudStates(CloudDB.baseState, conflictRemote.parsed, CloudDB.state);
        CloudDB.state = merged;
        CloudDB.sha = conflictRemote.sha;
        CloudDB.baseState = cloneCloudStateSnapshot(conflictRemote.parsed);
        saveCloudCacheLocally();
        rebuildCatalogFromState();
        renderAll();

        const retryPut = await doPut(CloudDB.sha);
        if (retryPut.ok) {
          const retryPutData = await retryPut.json();
          if (retryPutData && retryPutData.content && retryPutData.content.sha) {
            CloudDB.sha = retryPutData.content.sha;
          }
          CloudDB.lastSyncedAt = new Date();
          CloudDB.loadedFromAuthoritativeRemote = true;
          CloudDB.hasPendingLocalChanges = false;
          CloudDB.baseState = cloneCloudStateSnapshot(CloudDB.state);
          updateCloudSyncBadge("online", "Salvo na Nuvem! Visível para todos os clientes");
          return;
        }
      }

      updateCloudSyncBadge("warning", "Salvo neste aparelho (aguardando rede)");
    } catch (err) {
      console.warn("Erro ao sincronizar na nuvem:", err);
      updateCloudSyncBadge("warning", "Salvo neste aparelho (sem conexão)");
    } finally {
      CloudDB.isSyncing = false;
    }
  });
}

function updateCloudSyncBadge(status, text) {
  const badge = document.getElementById("admin-cloud-status-badge");
  if (!badge) return;

  if (status === "syncing") {
    badge.className =
      "inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-500/25 border border-amber-300/40 text-amber-100 font-heading font-bold text-xs";
    badge.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping"></span><span>${text}</span>`;
  } else if (status === "online") {
    badge.className =
      "inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/25 border border-emerald-300/40 text-emerald-100 font-heading font-bold text-xs";
    badge.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-emerald-400"></span><span>${text}</span>`;
  } else {
    badge.className =
      "inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/15 border border-white/20 text-slate-200 font-heading font-bold text-xs";
    badge.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-sky-400"></span><span>${text}</span>`;
  }
}

function saveCartToStorage() {
  try {
    localStorage.setItem(STORAGE_KEYS.CART, JSON.stringify(AppState.cart));
  } catch (e) {}
  updateHeaderBadges();
}

function saveFavoritesToStorage() {
  try {
    localStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(AppState.favorites));
  } catch (e) {}
  updateHeaderBadges();
}

/* ==========================================================================
   2. Utilitários de Formatação e Links de WhatsApp (Sem Emojis / Sem '')
   ========================================================================== */

function formatCurrency(value) {
  const num = Number(value) || 0;
  return num
    .toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    .replace(/\u00A0/g, " ");
}

function calculateInstallment(price) {
  const installmentValue = price / STORE_CONFIG.maxInstallments;
  return `${STORE_CONFIG.maxInstallments}x de ${formatCurrency(installmentValue)} sem juros`;
}

function calculatePixPrice(price) {
  const discounted = price * (1 - STORE_CONFIG.pixDiscountPercent / 100);
  return formatCurrency(discounted);
}

function isProductOnSale(product) {
  if (!product) return false;
  if (product.onSale === true) return true;
  const p = Number(product.price);
  const old = Number(product.oldPrice);
  if (!isNaN(p) && !isNaN(old) && old > 0 && p > 0 && old !== p) {
    return true;
  }
  return false;
}

function getProductDiscountPercent(product) {
  if (!product) return 0;
  const p1 = Number(product.price);
  const p2 = Number(product.oldPrice);
  if (isNaN(p1) || isNaN(p2) || p1 <= 0 || p2 <= 0 || p1 === p2) return 0;
  const high = Math.max(p1, p2);
  const low = Math.min(p1, p2);
  return Math.round(((high - low) / high) * 100);
}

function sanitizeWhatsAppText(text) {
  return String(text || "")
    .replace(/\u00A0/g, " ")
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "")
    .replace(/[\u2600-\u27BF]/g, "")
    .replace(/\uFE0F/g, "");
}

function buildWhatsAppUrl(message) {
  const cleanMessage = sanitizeWhatsAppText(message);
  const encoded = encodeURIComponent(cleanMessage);
  return `https://wa.me/${STORE_CONFIG.whatsappNumber}?text=${encoded}`;
}

function trackVercelEvent(name, data = {}) {
  try {
    if (typeof window !== "undefined" && typeof window.va === "function") {
      window.va("event", { name, data });
    }
  } catch (err) {
    // Fail silently sem interferir na experiência do usuário
  }
}

function openStoreWhatsApp(customText) {
  trackVercelEvent("whatsapp_click", { source: customText ? "contextual" : "direct" });
  const defaultMsg =
    customText ||
    `Olá, equipe da *${STORE_CONFIG.name}*!\nEstou visitando o site da loja e gostaria de atendimento para escolher looks infantis.`;
  window.open(buildWhatsAppUrl(defaultMsg), "_blank", "noopener,noreferrer");
}

function shareProductOnWhatsApp(productId) {
  const product = AppState.products.find((p) => p.id === productId) || AppState.allProducts.find((p) => p.id === productId);
  if (!product) return;
  const baseUrl = STORE_CONFIG.siteUrl || (window.location.origin + window.location.pathname);
  const shareUrl = `${baseUrl.replace(/\/$/, "")}/?produto=${encodeURIComponent(product.id)}`;
  const text =
    `Olha que peça linda da *${STORE_CONFIG.name}*:\n` +
    `*${product.name}* (${product.sku})\n` +
    `Valor: ${formatCurrency(product.price)} (ou ${calculateInstallment(product.price)})\n` +
    `Veja no catálogo online: ${shareUrl}`;
  window.open(`https://wa.me/?text=${encodeURIComponent(sanitizeWhatsAppText(text))}`, "_blank", "noopener,noreferrer");
}

let hasHandledInitialDeepLink = false;
function checkDeepLinkProduct() {
  if (hasHandledInitialDeepLink) return;
  try {
    const params = new URLSearchParams(window.location.search);
    const prodId = params.get("produto") || (typeof NavHistory !== "undefined" ? NavHistory.pendingDeepLinkId : null);
    if (prodId && AppState.allProducts.length > 0) {
      const target = AppState.products.find((p) => p.id === prodId) || AppState.allProducts.find((p) => p.id === prodId);
      if (target) {
        hasHandledInitialDeepLink = true;
        if (typeof NavHistory !== "undefined") NavHistory.pendingDeepLinkId = null;
        openProductDetail(target.id);
      }
    }
  } catch (e) {}
}

/* ==========================================================================
   3. Proteção por Senha do Painel do Lojista (Senha: 210845)
   ========================================================================== */

function openAdminPasswordModal() {
  closeMobileMenu();
  const modal = document.getElementById("admin-auth-modal");
  const input = document.getElementById("admin-password-input");
  const errEl = document.getElementById("admin-auth-error");

  if (errEl) errEl.classList.add("hidden");
  if (input) input.value = "";
  if (modal) modal.classList.remove("hidden");

  setTimeout(() => {
    if (input) input.focus();
  }, 80);
}

function closeAdminPasswordModal() {
  const modal = document.getElementById("admin-auth-modal");
  if (modal) modal.classList.add("hidden");
}

function toggleAdminPasswordVisibility() {
  const input = document.getElementById("admin-password-input");
  if (!input) return;
  input.type = input.type === "password" ? "text" : "password";
}

function handleAdminPasswordSubmit(event) {
  if (event) event.preventDefault();
  const input = document.getElementById("admin-password-input");
  const errEl = document.getElementById("admin-auth-error");
  if (!input) return;

  const entered = input.value.trim();
  const requiredPass = STORE_CONFIG.adminPassword || "210845";

  if (entered === requiredPass) {
    AppState.admin.isAuthenticated = true;
    CloudDB.unlockedToken = unlockCloudWriteToken(entered);
    closeAdminPasswordModal();
    navigateTo("admin");
    fetchCloudDatabaseState();
    showToast("Acesso liberado ao Painel do Lojista!", "success");
  } else {
    if (errEl) errEl.classList.remove("hidden");
    input.value = "";
    input.focus();
  }
}

function lockAdminPanel() {
  AppState.admin.isAuthenticated = false;
  navigateTo("home");
  showToast("Painel do Lojista bloqueado com segurança.", "info");
}

/* ==========================================================================
   4. Baixa Rápida de Estoque por Código (CÓD.) - Função Solicitada pela Lojista
   ========================================================================== */

function handleQuickCodeSearchInput(val) {
  AppState.admin.quickCodeQuery = val;
  AppState.admin.showOnlySoldOutInQuick = false;
  renderQuickCodeManager();
}

function showAllSoldOutItemsInQuick() {
  AppState.admin.quickCodeQuery = "";
  AppState.admin.showOnlySoldOutInQuick = !AppState.admin.showOnlySoldOutInQuick;
  const input = document.getElementById("admin-quick-code-input");
  if (input) input.value = "";
  renderQuickCodeManager();
}

// Retira uma peça vendida do catálogo (ou coloca de volta no catálogo com 1 clique)
function toggleProductSoldOut(productId) {
  const product = AppState.allProducts.find((p) => p.id === productId);
  if (!product) return;

  const list = CloudDB.state.soldOutIds || [];
  const idx = list.indexOf(productId);

  if (idx >= 0) {
    // Estava retirado/esgotado -> Reativar no catálogo!
    list.splice(idx, 1);
    CloudDB.state.soldOutIds = list;

    // Se todos os tamanhos estavam riscados/zerados, restaura os tamanhos cadastrados da peça
    if (!product.sizes || product.sizes.length === 0) {
      const restoredSizes =
        product.allSizes && product.allSizes.length > 0 ? [...product.allSizes] : ["U"];
      const customIdx = (CloudDB.state.customProducts || []).findIndex((c) => c.id === productId);
      if (customIdx >= 0) {
        CloudDB.state.customProducts[customIdx].sizes = restoredSizes;
        CloudDB.state.customProducts[customIdx].registeredSizes = restoredSizes;
        delete CloudDB.state.productOverrides[productId];
      } else {
        if (!CloudDB.state.productOverrides[productId]) CloudDB.state.productOverrides[productId] = {};
        CloudDB.state.productOverrides[productId].sizes = restoredSizes;
      }
    }

    showToast(`Peça "${product.name}" (${product.sku}) REATIVADA no catálogo!`, "success");
    syncCloudDatabase(`Reativou ${product.sku} - ${product.name}`);
  } else {
    // Está ativo -> Retirar do catálogo (vendido/esgotado)!
    list.push(productId);
    CloudDB.state.soldOutIds = list;
    // Remove também de sacolas locais se estiver
    AppState.cart = AppState.cart.filter((item) => item.productId !== productId);
    saveCartToStorage();
    showToast(`Peça "${product.name}" (${product.sku}) RETIRADA do catálogo!`, "info");
    syncCloudDatabase(`Baixa de estoque: retirou ${product.sku}`);
  }
}

// Retira ou Reativa TODAS as peças/cores que possuem o mesmo CÓD. de uma só vez
function markEntireCodeSoldOut(skuCode, makeSoldOut = true) {
  const matching = AppState.allProducts.filter((p) => (p.sku || "").toLowerCase() === skuCode.toLowerCase());
  if (matching.length === 0) return;

  const set = new Set(CloudDB.state.soldOutIds || []);
  matching.forEach((p) => {
    if (makeSoldOut) {
      set.add(p.id);
    } else {
      set.delete(p.id);
    }
  });

  CloudDB.state.soldOutIds = Array.from(set);
  showToast(
    makeSoldOut
      ? `Todas as ${matching.length} peças do ${skuCode} foram retiradas do catálogo!`
      : `Todas as ${matching.length} peças do ${skuCode} voltaram ao catálogo!`,
    makeSoldOut ? "info" : "success"
  );
  syncCloudDatabase(`${makeSoldOut ? "Retirou" : "Reativou"} todo o ${skuCode}`);
}

// Permite desativar/ativar apenas 1 tamanho específico de uma peça (ex: vendeu só o Tam. 6)
function toggleSingleSizeStock(productId, size) {
  const product = AppState.allProducts.find((p) => p.id === productId);
  if (!product) return;

  const allRegistered = sortSizesInOfficialOrder(
    product.allSizes && product.allSizes.length > 0
      ? [...product.allSizes, size]
      : [...(product.sizes || []), size]
  );

  let currentSizes = Array.isArray(product.sizes) ? [...product.sizes] : [];

  // Se a peça inteira estava marcada como retirada/esgotada e a lojista clicou num tamanho para reativá-lo:
  if (product.isSoldOut) {
    CloudDB.state.soldOutIds = (CloudDB.state.soldOutIds || []).filter((id) => id !== productId);
    if (!currentSizes.includes(size)) {
      currentSizes.push(size);
    } else {
      // Se todos os tamanhos ainda constavam no array mas o card estava "isSoldOut", ativa apenas o tamanho clicado
      currentSizes = [size];
    }
  } else {
    const idx = currentSizes.indexOf(size);
    if (idx >= 0) {
      // Risca (desativa) este tamanho
      currentSizes.splice(idx, 1);
      if (currentSizes.length === 0) {
        // Se todos os tamanhos foram riscados, marca também como esgotado no catálogo público
        if (!CloudDB.state.soldOutIds.includes(productId)) {
          CloudDB.state.soldOutIds.push(productId);
        }
      }
    } else {
      // Tira o risco (reativa) este tamanho
      currentSizes.push(size);
      CloudDB.state.soldOutIds = (CloudDB.state.soldOutIds || []).filter((id) => id !== productId);
    }
  }

  currentSizes = sortSizesInOfficialOrder(currentSizes);

  // Atualiza diretamente no produto customizado (mantendo registeredSizes intacto para o botão nunca sumir!)
  const customIdx = (CloudDB.state.customProducts || []).findIndex((c) => c.id === productId);
  if (customIdx >= 0) {
    CloudDB.state.customProducts[customIdx] = {
      ...CloudDB.state.customProducts[customIdx],
      sizes: currentSizes,
      registeredSizes: allRegistered
    };
    delete CloudDB.state.productOverrides[productId];
  } else {
    if (!CloudDB.state.productOverrides[productId]) {
      CloudDB.state.productOverrides[productId] = {};
    }
    CloudDB.state.productOverrides[productId].sizes = currentSizes;
    CloudDB.state.productOverrides[productId].registeredSizes = allRegistered;
  }

  if (currentSizes.length === 0) {
    showToast(`Todos os tamanhos de ${product.sku} foram riscados (peça esgotada). Clique num tamanho para reativar!`, "info");
  } else {
    showToast(`Tamanhos disponíveis de ${product.sku}: ${currentSizes.join(", ")}`, "success");
  }
  syncCloudDatabase(`Atualizou tamanhos de ${product.sku}`);
}

function compareSkusAscending(skuA, skuB) {
  const a = normalizeSku(skuA);
  const b = normalizeSku(skuB);

  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;

  const aIsPureNum = /^\d+$/.test(a);
  const bIsPureNum = /^\d+$/.test(b);

  if (aIsPureNum && bIsPureNum) {
    const numDiff = Number(a) - Number(b);
    if (numDiff !== 0) return numDiff;
    return a.localeCompare(b);
  }

  // Códigos puramente numéricos vêm antes de códigos com prefixo de letra (ex.: C1, M1)
  if (aIsPureNum !== bIsPureNum) {
    return aIsPureNum ? -1 : 1;
  }

  // Comparação alfanumérica natural (ex.: C1, C2, ..., C10, C18, M1, M2)
  const tokensA = a.match(/[A-Z]+|\d+/g) || [a];
  const tokensB = b.match(/[A-Z]+|\d+/g) || [b];
  const maxLen = Math.max(tokensA.length, tokensB.length);
  for (let i = 0; i < maxLen; i++) {
    if (i >= tokensA.length) return -1;
    if (i >= tokensB.length) return 1;
    const ta = tokensA[i];
    const tb = tokensB[i];
    const taNum = /^\d+$/.test(ta);
    const tbNum = /^\d+$/.test(tb);
    if (taNum && tbNum) {
      const diff = Number(ta) - Number(tb);
      if (diff !== 0) return diff;
    } else if (taNum !== tbNum) {
      return taNum ? -1 : 1;
    } else {
      const cmp = ta.localeCompare(tb, "pt-BR", { sensitivity: "base" });
      if (cmp !== 0) return cmp;
    }
  }
  return a.localeCompare(b);
}

function getQuickCodeMatchTier(product, normQuery, cleanCodeQuery) {
  if (!normQuery && !cleanCodeQuery) return 0;
  const normSku = normalizeSku(product.sku);
  const skuNoPrefix = (product.sku || "").toLowerCase().replace(/^c[oó]d\.?\s*/i, "").trim();

  // 0: Correspondência exata com o código digitado (ex.: digitar "1" -> "CÓD. 1" sempre no topo)
  if (normQuery && normSku === normQuery) return 0;
  // 1: Correspondência parcial no código (ex.: "10", "11", "41", "C1", "M1")
  if ((normQuery && normSku.includes(normQuery)) || (cleanCodeQuery && skuNoPrefix.includes(cleanCodeQuery))) {
    return 1;
  }
  // 2: Correspondência apenas no nome do produto
  return 2;
}

function sortProductsAscendingBySku(products, normQuery = "", cleanCodeQuery = "") {
  return [...products].sort((a, b) => {
    if (normQuery || cleanCodeQuery) {
      const tierDiff =
        getQuickCodeMatchTier(a, normQuery, cleanCodeQuery) -
        getQuickCodeMatchTier(b, normQuery, cleanCodeQuery);
      if (tierDiff !== 0) return tierDiff;
    }

    const skuDiff = compareSkusAscending(a.sku, b.sku);
    if (skuDiff !== 0) return skuDiff;

    // Mantém variações/cores do mesmo código agrupadas em ordem alfabética
    const colorA = String(a.color || getProductColorOrVariant(a) || a.name || "");
    const colorB = String(b.color || getProductColorOrVariant(b) || b.name || "");
    const colorDiff = colorA.localeCompare(colorB, "pt-BR", { numeric: true, sensitivity: "base" });
    if (colorDiff !== 0) return colorDiff;

    return String(a.name || "").localeCompare(String(b.name || ""), "pt-BR", { numeric: true, sensitivity: "base" });
  });
}

function renderQuickCodeManager() {
  const container = document.getElementById("admin-quick-code-results");
  const soldOutCounter = document.getElementById("admin-soldout-count-badge");
  if (!container) return;

  const soldOutProducts = AppState.allProducts.filter((p) => p.isSoldOut);
  if (soldOutCounter) {
    soldOutCounter.textContent = soldOutProducts.length;
  }

  const rawQuery = (AppState.admin.quickCodeQuery || "").trim().toLowerCase();
  const cleanCodeQuery = rawQuery.replace(/^c[oó]d\.?\s*/i, "").trim();
  const normQuery = normalizeSku(rawQuery) || cleanCodeQuery.replace(/[^a-z0-9]/gi, "").toUpperCase();

  let matches = [];
  if (AppState.admin.showOnlySoldOutInQuick) {
    matches = sortProductsAscendingBySku(soldOutProducts);
  } else if (cleanCodeQuery.length > 0) {
    const filtered = AppState.allProducts.filter((p) => {
      const skuClean = (p.sku || "").toLowerCase();
      const normSku = normalizeSku(p.sku);
      const nameClean = (p.name || "").toLowerCase();
      return (
        skuClean.includes(cleanCodeQuery) ||
        (normQuery && normSku.includes(normQuery)) ||
        nameClean.includes(cleanCodeQuery)
      );
    });
    matches = sortProductsAscendingBySku(filtered, normQuery, cleanCodeQuery);
  }

  if (!AppState.admin.showOnlySoldOutInQuick && cleanCodeQuery.length === 0) {
    container.innerHTML = `
      <div class="bg-slate-50 rounded-2xl p-4 sm:p-5 border border-dashed border-slate-300 text-center">
        <p class="text-xs sm:text-sm text-slate-600">
          Digite acima os números do código da roupa (ex: <strong>21823</strong>, <strong>21889</strong>, <strong>21845</strong>) para dar baixa imediata nas peças vendidas.
        </p>
      </div>
    `;
    return;
  }

  if (matches.length === 0) {
    container.innerHTML = `
      <div class="bg-rose-50/60 rounded-2xl p-5 border border-rose-200 text-center">
        <p class="font-heading font-bold text-sm text-rose-800">
          ${
            AppState.admin.showOnlySoldOutInQuick
              ? "Nenhuma peça está marcada como esgotada/retirada no momento."
              : `Nenhum produto encontrado com o código "${AppState.admin.quickCodeQuery}".`
          }
        </p>
      </div>
    `;
    return;
  }

  // Verifica se todas as peças encontradas compartilham um mesmo código para oferecer botão em lote
  const uniqueSkus = [...new Set(matches.map((m) => m.sku))];
  const batchBarHTML =
    uniqueSkus.length === 1 && matches.length > 1
      ? `
      <div class="flex flex-wrap items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 mb-4">
        <span class="text-xs sm:text-sm font-heading font-bold text-amber-900">
          Encontradas <strong>${matches.length} variações/cores</strong> com o <strong>${uniqueSkus[0]}</strong>:
        </span>
        <div class="flex flex-wrap gap-2">
          <button onclick="markEntireCodeSoldOut('${uniqueSkus[0]}', true)"
            class="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-heading font-bold text-xs shadow-xs cursor-pointer">
            Retirar TODAS do ${uniqueSkus[0]}
          </button>
          <button onclick="markEntireCodeSoldOut('${uniqueSkus[0]}', false)"
            class="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-heading font-bold text-xs shadow-xs cursor-pointer">
            Reativar TODAS do ${uniqueSkus[0]}
          </button>
        </div>
      </div>
    `
      : "";

  container.innerHTML = `
    ${batchBarHTML}
    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      ${matches
        .map((p) => {
          const img = p.images && p.images[0] ? p.images[0] : "";
          const allPossibleSizesForProd =
            p.allSizes && p.allSizes.length > 0 ? p.allSizes : p.sizes || [];

          return `
            <div class="rounded-2xl border-2 p-4 flex flex-col justify-between gap-3 transition ${
              p.isSoldOut ? "bg-rose-50/50 border-rose-300" : "bg-white border-slate-200 shadow-xs"
            }">
              <div class="flex gap-3.5">
                <img src="${img}" alt="${p.name}" class="w-20 h-20 rounded-xl object-contain bg-white border border-slate-200 shrink-0" />
                <div class="min-w-0 flex-1">
                  <div class="flex items-center justify-between gap-1 mb-1">
                    <span class="px-2.5 py-0.5 rounded-md bg-slate-900 text-white font-heading font-extrabold text-xs">
                      ${p.sku}
                    </span>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-heading font-bold ${
                      p.isSoldOut ? "bg-rose-600 text-white" : "bg-emerald-100 text-emerald-800"
                    }">
                      ${p.isSoldOut ? "RETIRADO (VENDIDO)" : "VISÍVEL NA LOJA"}
                    </span>
                  </div>
                  <h4 class="font-heading font-bold text-slate-900 text-xs sm:text-sm line-clamp-2 leading-snug">${p.name}</h4>
                  <p class="font-heading font-extrabold text-[#C84B00] text-sm mt-1">${formatCurrency(p.price)}</p>
                </div>
              </div>

              <!-- Controle Rápido de Tamanhos Individuais da Peça -->
              <div class="bg-slate-50 rounded-xl p-2.5 border border-slate-200/80">
                <p class="text-[11px] font-semibold text-slate-500 mb-1.5">
                  Tamanhos disponíveis (toque para desativar só 1 tamanho):
                </p>
                <div class="flex flex-wrap gap-1.5">
                  ${allPossibleSizesForProd
                    .map((sz) => {
                      const hasSize = p.sizes && p.sizes.includes(sz);
                      return `
                        <button type="button" onclick="toggleSingleSizeStock('${p.id}', '${sz}')"
                          class="px-2.5 py-1 rounded-lg font-heading font-bold text-xs border transition cursor-pointer ${
                            hasSize && !p.isSoldOut
                              ? "bg-white border-emerald-400 text-emerald-800 shadow-2xs hover:bg-rose-50"
                              : "bg-slate-200/70 border-slate-300 text-slate-400 line-through"
                          }">
                          ${sz}
                        </button>
                      `;
                    })
                    .join("")}
                </div>
              </div>

              <!-- Botão Principal de 1 Clique: Retirar do Catálogo ou Reativar -->
              ${
                p.isSoldOut
                  ? `
                  <button type="button" onclick="toggleProductSoldOut('${p.id}')"
                    class="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-heading font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm transition cursor-pointer">
                    <i data-lucide="rotate-ccw" class="w-4 h-4"></i>
                    <span>Colocar de Volta no Catálogo</span>
                  </button>
                `
                  : `
                  <button type="button" onclick="toggleProductSoldOut('${p.id}')"
                    class="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-heading font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm transition cursor-pointer">
                    <i data-lucide="eye-off" class="w-4 h-4"></i>
                    <span>Retirar do Catálogo (Já Vendido)</span>
                  </button>
                `
              }
            </div>
          `;
        })
        .join("")}
    </div>
  `;

  refreshIcons();
}

/* ==========================================================================
   5. Navegação SPA entre Páginas e Filtros Rápidos
   ========================================================================== */

/* --------------------------------------------------------------------------
   Histórico do navegador (botão "voltar" do celular / navegador)
   Cada tela do site (home, catálogo, produto...) vira uma entrada no histórico,
   então voltar retorna à tela anterior em vez de sair do site.
   -------------------------------------------------------------------------- */
const NavHistory = { restoring: false, scrollTimer: null, pendingDeepLinkId: null };
const NAV_VIEWS = ["home", "catalog", "product", "about", "contact", "admin"];

function getNavUrl(view, productId) {
  const base = window.location.pathname;
  if (view === "product" && productId) return `${base}?produto=${encodeURIComponent(productId)}`;
  return base;
}

function buildNavState(extra = {}) {
  const view = AppState.currentView;
  return {
    hk: 1,
    view,
    filters: { ...AppState.filters },
    productId: view === "product" ? AppState.activeProduct.id : null,
    from: null,
    scrollY: 0,
    ...extra
  };
}

function syncHistoryState() {
  if (NavHistory.restoring || !window.history || !window.history.replaceState) return;
  const prev = window.history.state && window.history.state.hk ? window.history.state : {};
  try {
    const next = buildNavState({ from: prev.from || null, scrollY: prev.scrollY || 0 });
    window.history.replaceState(next, "", getNavUrl(next.view, next.productId));
  } catch (e) {}
}

function saveScrollToHistory() {
  if (NavHistory.restoring || !window.history || !window.history.replaceState) return;
  const st = window.history.state;
  if (!st || !st.hk) return;
  try {
    window.history.replaceState({ ...st, scrollY: window.scrollY || 0 }, "");
  } catch (e) {}
}

function pushHistoryEntry(prevView) {
  if (!window.history || !window.history.pushState) return;
  try {
    const state = buildNavState({ from: prevView || null });
    window.history.pushState(state, "", getNavUrl(state.view, state.productId));
  } catch (e) {}
}

function initNavHistory() {
  if (!window.history) return;
  try {
    const initialParams = new URLSearchParams(window.location.search);
    const deepId = initialParams.get("produto");
    if (deepId) {
      NavHistory.pendingDeepLinkId = deepId;
    }
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
    // Entrada base do histórico = Início (remove ?produto= da URL; o produto vira uma entrada própria)
    window.history.replaceState(buildNavState(), "", getNavUrl("home"));
  } catch (e) {}

  window.addEventListener("popstate", handleNavPopState);
  window.addEventListener(
    "scroll",
    () => {
      clearTimeout(NavHistory.scrollTimer);
      NavHistory.scrollTimer = setTimeout(saveScrollToHistory, 250);
    },
    { passive: true }
  );
}

function handleNavPopState(event) {
  const st = event.state;
  if (!st || !st.hk) return;

  NavHistory.restoring = true;
  try {
    let view = NAV_VIEWS.includes(st.view) ? st.view : "home";
    if (view === "admin" && !AppState.admin.isAuthenticated) view = "home";

    if (st.filters) AppState.filters = { ...AppState.filters, ...st.filters };

    if (view === "product") {
      const product =
        AppState.products.find((p) => p.id === st.productId) ||
        AppState.allProducts.find((p) => p.id === st.productId);
      if (product) {
        AppState.activeProduct = {
          id: product.id,
          selectedSize: product.sizes && product.sizes.length > 0 ? product.sizes[0] : null,
          selectedImageIndex: 0,
          quantity: 1,
          activeTab: "descricao"
        };
      } else {
        view = "catalog";
      }
    }

    navigateTo(view, { fromHistory: true, scrollY: st.scrollY || 0 });
  } finally {
    NavHistory.restoring = false;
  }
}

// Botão "Voltar ao Catálogo": volta no histórico quando veio do catálogo (mantém filtros e posição)
function goBackToCatalog() {
  const st = window.history && window.history.state;
  if (st && st.hk && st.from === "catalog") {
    window.history.back();
  } else {
    navigateTo("catalog");
  }
}

function navigateTo(viewName, options = {}) {
  if (viewName === "admin" && !AppState.admin.isAuthenticated) {
    openAdminPasswordModal();
    return;
  }

  const prevView = AppState.currentView;
  const fromHistory = Boolean(options.fromHistory);

  if (!fromHistory) saveScrollToHistory();

  AppState.currentView = viewName;
  trackVercelEvent("view_changed", { view: viewName });

  // Registra a nova tela no histórico (antes de renderizar, para o estado ficar na entrada certa)
  if (!fromHistory) {
    const cur = window.history && window.history.state;
    const sameEntry =
      cur &&
      cur.hk &&
      cur.view === viewName &&
      viewName !== "product" &&
      JSON.stringify(cur.filters || {}) === JSON.stringify(AppState.filters);
    if (!sameEntry) {
      pushHistoryEntry(prevView);
    } else {
      syncHistoryState();
    }
  }

  const views = NAV_VIEWS;
  views.forEach((v) => {
    const el = document.getElementById(`view-${v}`);
    if (el) {
      if (v === viewName) {
        el.classList.remove("hidden");
      } else {
        el.classList.add("hidden");
      }
    }
  });

  updateActiveNavLinks();
  closeMobileMenu();

  if (viewName === "home") {
    renderHomeProducts();
    renderSizeQuickBar();
  } else if (viewName === "catalog") {
    renderCatalogView();
  } else if (viewName === "product") {
    renderProductDetailView();
  } else if (viewName === "admin") {
    renderAdminView();
  }

  if (fromHistory) {
    const y = options.scrollY || 0;
    window.scrollTo({ top: y, behavior: "auto" });
    requestAnimationFrame(() => window.scrollTo({ top: y, behavior: "auto" }));
    setTimeout(() => window.scrollTo({ top: y, behavior: "auto" }), 150);
  } else if (!options.keepScroll) {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

function navigateWithFilter(preset = {}) {
  AppState.filters = {
    search: preset.search !== undefined ? preset.search : "",
    gender: preset.gender || "todos",
    ageGroup: preset.ageGroup || "todos",
    size: preset.size || "todos",
    season: preset.season || "todos",
    category: preset.category || "todos",
    brand: preset.brand || "todos",
    onSale: Boolean(preset.onSale),
    sortBy: preset.sortBy || "relevancia"
  };
  navigateTo("catalog");
}

function updateActiveNavLinks() {
  document.querySelectorAll("[data-nav-btn]").forEach((btn) => {
    const target = btn.getAttribute("data-nav-btn");
    let isActive = false;

    if (target === "home" && AppState.currentView === "home") isActive = true;
    if (target === "catalog" && AppState.currentView === "catalog" && AppState.filters.gender === "todos" && AppState.filters.ageGroup === "todos" && AppState.filters.category === "todos" && !AppState.filters.onSale) isActive = true;
    if (target === "promocoes" && AppState.currentView === "catalog" && AppState.filters.onSale) isActive = true;
    if (target === "calcados" && AppState.currentView === "catalog" && isFootwearCategory(AppState.filters.category)) isActive = true;
    if (target === "meninas" && AppState.currentView === "catalog" && AppState.filters.gender === "Feminino" && !isFootwearCategory(AppState.filters.category)) isActive = true;
    if (target === "meninos" && AppState.currentView === "catalog" && AppState.filters.gender === "Masculino" && !isFootwearCategory(AppState.filters.category)) isActive = true;
    if (target === "bebes" && AppState.currentView === "catalog" && AppState.filters.ageGroup === "bebe") isActive = true;
    if (target === "juvenil" && AppState.currentView === "catalog" && AppState.filters.ageGroup === "juvenil") isActive = true;
    if (target === "about" && AppState.currentView === "about") isActive = true;
    if (target === "contact" && AppState.currentView === "contact") isActive = true;
    if (target === "admin" && AppState.currentView === "admin") isActive = true;

    if (isActive) {
      btn.classList.add("text-[#C84B00]", "font-bold");
      btn.classList.remove("text-slate-700");
    } else {
      btn.classList.remove("text-[#C84B00]", "font-bold");
      btn.classList.add("text-slate-700");
    }
  });
}

/* ==========================================================================
   6. Renderização Global & Carrossel Hero (Home)
   ========================================================================== */

function renderAll() {
  updateHeaderBadges();
  renderHeroSlide();
  renderSizeQuickBar();
  renderHomeProducts();
  renderCatalogFiltersUI();
  renderCatalogView();
  renderAdminView();
}

function getActiveHeroSlides() {
  if (Array.isArray(CloudDB.state.heroBanners)) {
    return CloudDB.state.heroBanners;
  }
  return HERO_SLIDES;
}

function renderHeroSlide() {
  const container = document.getElementById("hero-carousel-container");
  if (!container) return;

  const slides = getActiveHeroSlides();
  if (AppState.heroSlideIndex >= slides.length) {
    AppState.heroSlideIndex = 0;
  }

  const fallbackSlide = HERO_SLIDES[0];
  const slide = slides.length > 0 ? slides[AppState.heroSlideIndex] : { ...fallbackSlide, image: "" };
  const hasImage = Boolean(slide && slide.image && String(slide.image).trim() !== "");

  container.innerHTML = `
    <div class="relative overflow-hidden rounded-3xl bg-gradient-to-r ${slide.bgClass || fallbackSlide.bgClass} border border-orange-100/80 shadow-sm transition-all duration-500">
      <div class="grid grid-cols-1 lg:grid-cols-12 items-center min-h-[420px] lg:min-h-[470px]">
        
        <!-- Coluna de Texto e Chamada (CTA) -->
        <div class="${hasImage ? "lg:col-span-7" : "lg:col-span-12"} p-6 sm:p-10 lg:p-14 z-10 animate-fade-in">
          <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-white/95 border border-amber-900/15 text-[11px] sm:text-xs font-heading font-bold uppercase tracking-wider text-[#C84B00] shadow-2xs mb-4">
            <i data-lucide="sparkles" class="w-3.5 h-3.5 text-[#C84B00]"></i>
            <span>${slide.badge || fallbackSlide.badge}</span>
          </div>
          
          <h1 class="font-heading text-2xl sm:text-4xl lg:text-[40px] font-bold text-slate-900 leading-[1.15] tracking-tight mb-4">
            ${slide.title || fallbackSlide.title}
          </h1>
          
          <p class="text-slate-600 text-sm sm:text-base lg:text-lg leading-relaxed mb-7 max-w-xl">
            ${slide.subtitle || fallbackSlide.subtitle}
          </p>
          
          <div class="flex flex-wrap items-center gap-3.5">
            <button onclick='navigateWithFilter(${JSON.stringify(slide.filterPreset || fallbackSlide.filterPreset)})'
              class="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-[#C84B00] hover:bg-[#AD3F00] text-white font-heading font-bold text-sm sm:text-base shadow-lg shadow-orange-500/25 transition-all transform hover:-translate-y-0.5 cursor-pointer">
              <i data-lucide="sparkles" class="w-5 h-5"></i>
              <span>${slide.ctaPrimary || "Ver Catálogo Completo"}</span>
            </button>
            
            <button onclick="openStoreWhatsApp('Olá! Vi o destaque no site da Happy Kids e gostaria de atendimento!')"
              class="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl bg-white hover:bg-emerald-50 text-slate-800 hover:text-emerald-700 border-2 border-slate-200 hover:border-emerald-400 font-heading font-semibold text-sm sm:text-base transition-all cursor-pointer">
              <i data-lucide="message-circle" class="w-5 h-5 text-[#25D366]"></i>
              <span>Atendimento no WhatsApp</span>
            </button>
          </div>

          <!-- Selos Rápidos no Banner -->
          <div class="mt-7 pt-5 border-t border-slate-200/70 flex flex-wrap items-center gap-4 sm:gap-6 text-xs sm:text-sm font-medium text-slate-600">
            <div class="flex items-center gap-1.5">
              <span class="w-2.5 h-2.5 rounded-full bg-[#2CB667]"></span>
              <span>Estoque em Tempo Real</span>
            </div>
            <div class="flex items-center gap-1.5">
              <span class="w-2.5 h-2.5 rounded-full bg-[#2B6EB5]"></span>
              <span>10x Sem Juros</span>
            </div>
            <div class="flex items-center gap-1.5">
              <span class="w-2.5 h-2.5 rounded-full bg-[#C84B00]"></span>
              <span>Santa Fé do Sul - SP</span>
            </div>
          </div>
        </div>

        ${
          hasImage
            ? `
        <!-- Coluna da Imagem em Destaque com Selo de Grife -->
        <div class="lg:col-span-5 relative h-80 sm:h-96 lg:h-[470px] w-full overflow-hidden bg-white/40 flex items-center justify-center p-4">
          <img src="${slide.image}" alt="${slide.title || "Coleção Happy Kids"}" fetchpriority="high" decoding="async"
            class="w-full h-full object-contain rounded-2xl transform hover:scale-105 transition-transform duration-700" />
          
          <!-- Selo Flutuante de Grife Infantil -->
          <div class="absolute bottom-4 right-4 sm:bottom-6 sm:right-6 bg-white/95 backdrop-blur-md px-3.5 py-2.5 rounded-2xl shadow-lg border border-slate-200/80 flex items-center gap-2.5 animate-float">
            <span class="w-8 h-8 rounded-xl bg-orange-100 text-[#C84B00] flex items-center justify-center font-heading font-bold text-xs shrink-0">
              RN-18
            </span>
            <div class="text-left">
              <p class="text-[10px] font-heading font-bold uppercase tracking-wider text-[#1E548F]">${slide.floatingTag || "Boutique Infantil"}</p>
              <p class="text-xs font-heading font-bold text-slate-900">${slide.floatingPrice || "Santa Fé do Sul - SP"}</p>
            </div>
          </div>
        </div>
        `
            : ""
        }
      </div>

      ${
        slides.length > 1
          ? `
      <!-- Controles do Carrossel com Hitboxes Acessíveis de 44px (WCAG 2.1 AA) -->
      <div class="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center bg-white/85 backdrop-blur-sm px-2 py-0.5 rounded-full shadow-sm border border-slate-200/60">
        ${slides
          .map(
            (s, idx) => `
          <button onclick="goToHeroSlide(${idx})" aria-label="Ir para o slide ${idx + 1}"
            class="min-w-[44px] min-h-[44px] flex items-center justify-center p-1.5 cursor-pointer">
            <span class="h-2.5 rounded-full transition-all block ${
              idx === AppState.heroSlideIndex ? "w-7 bg-[#C84B00]" : "w-2.5 bg-slate-300 hover:bg-slate-400"
            }"></span>
          </button>
        `
          )
          .join("")}
      </div>

      <button onclick="prevHeroSlide()" aria-label="Slide Anterior"
        class="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 z-20 w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-white/90 hover:bg-white text-slate-800 shadow-md items-center justify-center transition cursor-pointer">
        <i data-lucide="chevron-left" class="w-5 h-5"></i>
      </button>
      <button onclick="nextHeroSlide()" aria-label="Próximo Slide"
        class="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 z-20 w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-white/90 hover:bg-white text-slate-800 shadow-md items-center justify-center transition cursor-pointer">
        <i data-lucide="chevron-right" class="w-5 h-5"></i>
      </button>
      `
          : ""
      }
    </div>
  `;

  refreshIcons();
}

function startHeroCarousel() {
  if (AppState.heroTimer) clearInterval(AppState.heroTimer);
  AppState.heroTimer = setInterval(() => {
    const slides = getActiveHeroSlides();
    if (AppState.currentView === "home" && slides.length > 1) {
      AppState.heroSlideIndex = (AppState.heroSlideIndex + 1) % slides.length;
      renderHeroSlide();
    }
  }, 6500);
}

function nextHeroSlide() {
  const slides = getActiveHeroSlides();
  if (slides.length <= 1) return;
  AppState.heroSlideIndex = (AppState.heroSlideIndex + 1) % slides.length;
  renderHeroSlide();
  startHeroCarousel();
}

function prevHeroSlide() {
  const slides = getActiveHeroSlides();
  if (slides.length <= 1) return;
  AppState.heroSlideIndex = (AppState.heroSlideIndex - 1 + slides.length) % slides.length;
  renderHeroSlide();
  startHeroCarousel();
}

function goToHeroSlide(index) {
  AppState.heroSlideIndex = index;
  renderHeroSlide();
  startHeroCarousel();
}

function renderSizeQuickBar() {
  const container = document.getElementById("home-size-ruler");
  if (!container) return;

  const clothingRuler = getClothingSizesList();
  const rulerButtonsHTML = clothingRuler
    .map((sz) => {
      const isBaby = ["RN", "P", "M", "G"].includes(sz);
      const isTeen = ["12", "14", "16", "18"].includes(sz);
      const colorClasses = isBaby
        ? "bg-sky-50 border-sky-200 text-sky-800 hover:bg-[#2B6EB5] hover:text-white hover:border-[#2B6EB5]"
        : isTeen
        ? "bg-pink-50 border-pink-200 text-pink-800 hover:bg-[#E84C93] hover:text-white hover:border-[#E84C93]"
        : "bg-orange-50 border-orange-200 text-orange-800 hover:bg-[#C84B00] hover:text-white hover:border-[#C84B00]";

      return `
        <button onclick="navigateWithFilter({ size: '${sz}' })"
          class="group flex flex-col items-center justify-center min-w-[54px] sm:min-w-[62px] h-[58px] sm:h-[64px] rounded-2xl border-2 ${colorClasses} font-heading transition-all transform hover:-translate-y-1 shadow-xs cursor-pointer">
          <span class="text-[10px] uppercase tracking-wider opacity-75 font-semibold">${isBaby ? "Bebê" : "Tam."}</span>
          <span class="text-base sm:text-lg font-extrabold leading-none mt-0.5">${sz}</span>
        </button>
      `;
    })
    .join("");

  container.innerHTML = rulerButtonsHTML;
}

/* ==========================================================================
   7. Cards de Produto e Vitrine em Destaque na Home
   ========================================================================== */

function setHomeTab(tabName) {
  AppState.homeTab = tabName;
  document.querySelectorAll("[data-home-tab]").forEach((btn) => {
    const t = btn.getAttribute("data-home-tab");
    if (t === tabName) {
      if (tabName === "promocoes") {
        btn.className =
          "px-4 py-2 rounded-full font-heading font-bold text-xs sm:text-sm bg-rose-600 text-white shadow-sm transition cursor-pointer";
      } else {
        btn.className =
          "px-4 py-2 rounded-full font-heading font-bold text-xs sm:text-sm bg-[#C84B00] text-white shadow-sm transition cursor-pointer";
      }
    } else {
      if (t === "promocoes") {
        btn.className =
          "px-4 py-2 rounded-full font-heading font-bold text-xs sm:text-sm bg-rose-50 text-rose-600 hover:bg-rose-100 border border-rose-200 transition cursor-pointer";
      } else {
        btn.className =
          "px-4 py-2 rounded-full font-heading font-semibold text-xs sm:text-sm bg-white text-slate-600 hover:bg-orange-50 hover:text-[#C84B00] border border-slate-200 transition cursor-pointer";
      }
    }
  });
  renderHomeProducts();
}

/* ==========================================================================
   Módulo de Variação de Cores e Modelos por CÓD. / SKU (Benchmark Tip Top)
   ========================================================================== */

function normalizeSku(sku) {
  if (!sku) return "";
  const str = String(sku).trim();
  if (/^(s\/?n|sem\s*c[oó]d(igo)?)$/i.test(str)) return "";
  return str.replace(/c[oó]d\.?/gi, "").replace(/[^a-zA-Z0-9]/g, "").trim().toUpperCase();
}

function getProductColorOrVariant(product, allSisterVariants = null) {
  if (!product) return "Padrão";

  // Se a cor foi cadastrada explicitamente pelo lojista, tem prioridade absoluta
  if (product.color && String(product.color).trim()) {
    const c = String(product.color).trim();
    if (c.toLowerCase() !== "padrão" && c.toLowerCase() !== "padrao" && c.toLowerCase() !== "única" && c.toLowerCase() !== "unica") {
      return c;
    }
  }
  if (product.colorName && String(product.colorName).trim()) {
    const c = String(product.colorName).trim();
    if (c.toLowerCase() !== "padrão" && c.toLowerCase() !== "padrao" && c.toLowerCase() !== "única" && c.toLowerCase() !== "unica") {
      return c;
    }
  }

  // Auto-resolve produtos irmãos se a lista não foi passada explicitamente
  if (!allSisterVariants || allSisterVariants.length === 0) {
    if (typeof getProductVariants === "function" && typeof AppState !== "undefined" && (AppState.products || AppState.allProducts)) {
      allSisterVariants = getProductVariants(product, AppState.allProducts || AppState.products);
    }
  }

  const name = (product.name || "").trim();

  // 1. Dicionário refinado de cores comuns em moda infantil
  const commonColors = [
    "Rosa Claro", "Rosa Bebê", "Rosa Pink", "Rosa Chiclete", "Rosa Seco", "Rosa",
    "Preto Mescla", "Preto Grafite", "Preto", "Preta",
    "Branco Off", "Off White", "Branco", "Branca",
    "Azul Marinho", "Azul Royal", "Azul Bebê", "Azul Céu", "Azul Claro", "Azul Bic", "Azul Turquesa", "Azul",
    "Verde Militar", "Verde Musgo", "Verde Água", "Verde Menta", "Verde Lima", "Verde Bandeira", "Verde",
    "Amarelo Canário", "Amarelo Bebê", "Amarelo Mostarda", "Amarelo Ouro", "Amarelo",
    "Vermelho", "Vermelha", "Bordô", "Vinho", "Marsala", "Rubi",
    "Cinza Mescla", "Cinza Chumbo", "Cinza Claro", "Cinza",
    "Bege", "Nude", "Creme", "Marfim", "Cru", "Areia",
    "Lilás", "Lavanda", "Roxo", "Roxa", "Violeta",
    "Mostarda", "Laranja", "Salmão", "Coral", "Terracota", "Caramelo", "Marrom",
    "Dourado", "Dourada", "Prata", "Prateado", "Prateada", "Bronze", "Metalizado", "Metalizada",
    "Perolado", "Perolada", "Verniz", "Jeans", "Camurça", "Marinho"
  ];

  for (const c of commonColors) {
    const regex = new RegExp(`\\b${c}\\b`, "i");
    if (regex.test(name)) {
      return c.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
    }
  }

  // 2. Estampas e temas lúdicos
  const commonPrints = [
    "Cerejas", "Cereja", "Ursos", "Urso", "Ovelhas", "Ovelha", "Gatinhos", "Gatinho", "Gatos",
    "Cachorrinhos", "Cachorro", "Dinossauros", "Dinossauro", "Dino", "Estrelas", "Estrela",
    "Corações", "Coração", "Floral", "Flores", "Borboletas", "Borboleta", "Safari", "Selva",
    "Listrado", "Listras", "Poá", "Bolinhas", "Frutas", "Arco-íris", "Tubarão", "Espacial"
  ];

  for (const p of commonPrints) {
    const regex = new RegExp(`\\b${p}\\b`, "i");
    if (regex.test(name)) {
      return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
    }
  }

  // 3. Diferenciação léxica inteligente entre produtos irmãos com mesmo SKU
  if (allSisterVariants && allSisterVariants.length > 1) {
    const currentWords = name
      .split(/\s+/)
      .map((w) => w.replace(/[^\wÀ-ú]/gi, ""))
      .filter((w) => w.length > 2);
    const otherNames = allSisterVariants
      .filter((p) => p.id !== product.id)
      .map((p) => (p.name || "").toLowerCase());

    const uniqueWords = currentWords.filter((w) => {
      const lower = w.toLowerCase();
      return !otherNames.some((on) => on.includes(lower));
    });

    if (uniqueWords.length > 0) {
      return uniqueWords.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
    }
  }

  return "Padrão";
}

function getProductVariants(product, productList = AppState.products) {
  if (!product) return [];
  // Agrupamento por cor desativado: cada item é exibido separadamente
  if (!STORE_CONFIG.groupColorVariants) return [product];
  const norm = normalizeSku(product.sku);
  if (!norm) return [product];

  const pool = productList && productList.length > 0 ? productList : AppState.allProducts;
  const variants = pool.filter((p) => normalizeSku(p.sku) === norm);
  return variants.length > 0 ? variants : [product];
}

function groupProductsBySku(productsList) {
  if (!Array.isArray(productsList)) return [];
  // Agrupamento por cor desativado: cada item é exibido separadamente
  if (!STORE_CONFIG.groupColorVariants) {
    return productsList.map((product) => ({ ...product, variants: [product] }));
  }
  const groups = new Map();
  const result = [];

  for (const product of productsList) {
    const skuKey = normalizeSku(product.sku);
    if (!skuKey) {
      result.push({
        ...product,
        variants: [product]
      });
      continue;
    }

    if (!groups.has(skuKey)) {
      const groupData = {
        primary: product,
        variants: [product]
      };
      groups.set(skuKey, groupData);
      result.push(groupData);
    } else {
      groups.get(skuKey).variants.push(product);
    }
  }

  return result.map((g) => {
    if (g.primary) {
      return {
        ...g.primary,
        variants: g.variants
      };
    }
    return g;
  });
}

function switchProductColorVariant(variantId) {
  const variant =
    AppState.products.find((p) => p.id === variantId) ||
    AppState.allProducts.find((p) => p.id === variantId);
  if (!variant) return;

  AppState.activeProduct.id = variant.id;
  AppState.activeProduct.selectedImageIndex = 0;

  // Preserva tamanho se a nova variação também o tiver; caso contrário escolhe o primeiro disponível
  const currentSize = AppState.activeProduct.selectedSize;
  if (!variant.sizes || !variant.sizes.includes(currentSize)) {
    AppState.activeProduct.selectedSize = variant.sizes && variant.sizes.length > 0 ? variant.sizes[0] : null;
  }

  renderProductDetailView();

  // Mantém a entrada atual do histórico apontando para a cor escolhida (sem criar nova entrada)
  syncHistoryState();

  if (navigator.vibrate) {
    try { navigator.vibrate(15); } catch (e) {}
  }
}

function renderHomeProducts() {
  const grid = document.getElementById("home-featured-grid");
  if (!grid) return;

  let list = [...AppState.products];

  if (AppState.homeTab === "destaques") {
    const featuredOnly = list.filter((p) => p.featured);
    list = featuredOnly.length > 0 ? featuredOnly : list;
  } else if (AppState.homeTab === "promocoes") {
    list = list.filter((p) => isProductOnSale(p));
  } else if (AppState.homeTab === "meninas") {
    list = list.filter((p) => p.gender === "Feminino" || p.gender === "Unissex");
  } else if (AppState.homeTab === "meninos") {
    list = list.filter((p) => p.gender === "Masculino" || p.gender === "Unissex");
  } else if (AppState.homeTab === "bebe") {
    list = list.filter((p) => p.ageGroup === "bebe" || (p.sizes && p.sizes.some((s) => ["RN", "P", "M", "G"].includes(s))));
  } else if (AppState.homeTab === "calcados") {
    list = list.filter((p) => isFootwearProduct(p));
  } else if (AppState.homeTab === "juvenil") {
    list = list.filter((p) => p.ageGroup === "juvenil" || (!isFootwearProduct(p) && p.sizes && p.sizes.some((s) => ["10", "12", "14", "16", "18"].includes(s))));
  }

  // Agrupa peças com o mesmo CÓD./SKU para que fiquem consolidadas em 1 card com indicador de cores
  const groupedList = groupProductsBySku(list);
  const displayList = groupedList.slice(0, 12);

  if (displayList.length === 0) {
    if (AppState.allProducts.length === 0) {
      grid.innerHTML = `
        <div class="col-span-full bg-white rounded-3xl p-10 sm:p-12 text-center border border-slate-200 shadow-xs">
          <div class="w-16 h-16 rounded-2xl bg-orange-50 text-[#C84B00] flex items-center justify-center mx-auto mb-4">
            <i data-lucide="sparkles" class="w-8 h-8"></i>
          </div>
          <h3 class="font-heading text-xl font-extrabold text-slate-900 mb-2">Nova Coleção sendo atualizada!</h3>
          <p class="text-slate-600 text-sm max-w-md mx-auto mb-6">
            Estamos cadastrando as novidades da estação em nossa vitrine! Enquanto isso, chame nossa equipe no WhatsApp para receber fotos das peças disponíveis na loja.
          </p>
          <div class="flex flex-wrap justify-center gap-3">
            <button onclick="openStoreWhatsApp('Olá! Gostaria de ver as novidades da coleção Happy Kids!')"
              class="px-5 py-3 rounded-xl bg-[#25D366] hover:bg-[#1DA851] text-white font-heading font-bold text-xs sm:text-sm flex items-center gap-2 cursor-pointer">
              <i data-lucide="message-circle" class="w-4 h-4"></i>
              <span>Atendimento no WhatsApp</span>
            </button>
            <button onclick="navigateTo('admin')"
              class="px-5 py-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-heading font-bold text-xs sm:text-sm flex items-center gap-2 cursor-pointer">
              <i data-lucide="sliders-horizontal" class="w-4 h-4 text-[#C84B00]"></i>
              <span>Cadastrar Peças (Painel Lojista)</span>
            </button>
          </div>
        </div>
      `;
    } else {
      grid.innerHTML = `
        <div class="col-span-full bg-white rounded-3xl p-10 text-center border border-slate-200">
          <p class="text-slate-600 font-medium mb-4">Nenhum produto encontrado nesta categoria no momento.</p>
          <button onclick="setHomeTab('destaques')" class="px-5 py-2.5 rounded-xl bg-[#C84B00] text-white font-bold text-sm cursor-pointer">
            Ver Todos os Destaques
          </button>
        </div>
      `;
    }
    refreshIcons();
    return;
  }

  grid.innerHTML = displayList.map((product) => createProductCardHTML(product)).join("");
  refreshIcons();
}

function createProductCardHTML(product) {
  const isFav = AppState.favorites.includes(product.id);
  const variants = product.variants && product.variants.length > 0 ? product.variants : getProductVariants(product);
  const hasVariants = variants.length > 1;

  const mainImage =
    product.images && product.images.length > 0
      ? product.images[0]
      : "assets/produtos/prod-001.jpg";

  const hasDiscount = isProductOnSale(product);
  const discountPercent = getProductDiscountPercent(product);

  // Grade consolidada de tamanhos de todas as variações deste modelo
  const allSizesSet = new Set();
  variants.forEach((v) => (v.sizes || []).forEach((s) => allSizesSet.add(s)));
  const combinedSizes = sortSizesInOfficialOrder(Array.from(allSizesSet));
  const sizesPreview = (combinedSizes.length > 0 ? combinedSizes : product.sizes || []).slice(0, 6);
  const totalSizesCount = (combinedSizes.length > 0 ? combinedSizes : product.sizes || []).length;
  const extraSizesCount = totalSizesCount - sizesPreview.length;

  // Badge único inteligente estilo etiqueta têxtil de boutique (Woven Patch)
  let primaryBadgeHTML = "";
  if (hasDiscount) {
    primaryBadgeHTML = `
      <span class="badge-woven-discount">
        -${discountPercent}% OFF
      </span>`;
  } else if (product.badge) {
    primaryBadgeHTML = `
      <span class="badge-woven-tag">
        ${product.badge}
      </span>`;
  } else if (hasVariants) {
    primaryBadgeHTML = `
      <span class="badge-woven-tag bg-slate-900/85 text-white">
        ${variants.length} Cores
      </span>`;
  }

  // Linha editorial sutil (Marca + Categoria)
  const metaLabel = [product.brand, product.category].filter(Boolean).join(" • ");

  return `
    <article class="product-card bg-white rounded-2xl border border-slate-200/80 overflow-hidden flex flex-col justify-between group relative">
      
      <!-- Topo / Fotografia Limpa em Destaque -->
      <div>
        <div class="relative aspect-square bg-[#FAF8F5]/60 overflow-hidden cursor-pointer border-b border-slate-100/80" onclick="openProductDetail('${product.id}')">
          <img src="${mainImage}" alt="${product.name}" width="400" height="400" loading="lazy" decoding="async"
            class="product-img-zoom w-full h-full object-contain object-center p-2" />
          
          <!-- Selo Único no Topo Esquerdo -->
          ${
            primaryBadgeHTML
              ? `<div class="absolute top-3 left-3 z-10 pointer-events-none">${primaryBadgeHTML}</div>`
              : ""
          }

          <!-- Botão Favoritar no Topo Direito -->
          <button onclick="event.stopPropagation(); toggleFavorite('${product.id}')"
            aria-label="Adicionar aos Favoritos"
            class="absolute top-3 right-3 z-10 w-11 h-11 min-w-[44px] min-h-[44px] rounded-full ${
              isFav
                ? "bg-rose-500 text-white shadow-sm"
                : "bg-white/90 hover:bg-white text-slate-500 hover:text-rose-500 shadow-xs border border-slate-200/60"
            } flex items-center justify-center transition cursor-pointer">
            <i data-lucide="heart" class="w-4 h-4 ${isFav ? "fill-current" : ""}"></i>
          </button>
        </div>

        <!-- Corpo Editorial do Card -->
        <div class="p-4 sm:p-5">
          <!-- Metadados Sutis -->
          <div class="flex items-center justify-between gap-2 text-[11px] text-slate-600 mb-1.5">
            <span class="font-semibold uppercase tracking-wider text-[#1E548F] truncate">
              ${metaLabel || "Moda Infantil"}
            </span>
            ${
              product.sku
                ? `<span class="text-slate-600 font-medium shrink-0 font-mono text-[11px]">${product.sku}</span>`
                : product.season
                ? `<span class="text-slate-600 font-medium shrink-0">${
                    product.season === "Inverno" ? "❄️ Inverno" : "☀️ Verão"
                  }</span>`
                : ""
            }
          </div>

          <!-- Nome da Peça -->
          <h3 onclick="openProductDetail('${product.id}')"
            class="font-heading font-semibold text-slate-800 group-hover:text-[#C84B00] text-sm sm:text-[15px] line-clamp-2 min-h-[42px] leading-snug transition cursor-pointer mb-2.5">
            ${product.name}
          </h3>

          <!-- Miniaturas de Cores (Benchmark Tip Top na Vitrine) -->
          ${
            hasVariants
              ? `
              <div class="flex items-center gap-2 mb-3">
                <span class="text-[11px] font-semibold text-slate-500">Cores:</span>
                <div class="flex items-center gap-1.5">
                  ${variants
                    .slice(0, 5)
                    .map((v) => {
                      const vImg = (v.images && v.images[0]) || "assets/produtos/prod-001.jpg";
                      const vColor = getProductColorOrVariant(v, variants);
                      const isSelected = v.id === product.id;
                      return `
                        <button
                          type="button"
                          onclick="event.stopPropagation(); openProductDetail('${v.id}')"
                          title="${vColor}"
                          aria-label="Ver cor ${vColor}"
                          class="w-6 h-6 rounded-full p-0.5 border ${
                            isSelected
                              ? "border-[#C84B00] ring-1 ring-[#C84B00]"
                              : "border-slate-200 hover:border-slate-400"
                          } transition cursor-pointer shrink-0">
                          <img src="${vImg}" alt="${vColor}" class="w-full h-full rounded-full object-cover" />
                        </button>
                      `;
                    })
                    .join("")}
                  ${
                    variants.length > 5
                      ? `<span class="text-[10px] font-bold text-slate-500 ml-0.5">+${variants.length - 5}</span>`
                      : ""
                  }
                </div>
              </div>
            `
              : (product.color && String(product.color).trim() && !["padrão", "padrao", "única", "unica"].includes(String(product.color).trim().toLowerCase()))
              ? `<p class="text-[11px] font-semibold text-slate-500 mb-3">Cor: <span class="text-slate-700">${String(product.color).trim()}</span></p>`
              : ""
          }

          <!-- Tamanhos Disponíveis (Pílulas Leves) -->
          <div class="flex flex-wrap items-center gap-1 mb-3.5">
            ${sizesPreview
              .map(
                (sz) =>
                  `<span class="px-2 py-0.5 text-[11px] font-medium rounded-md bg-slate-100/90 text-slate-700">${sz}</span>`
              )
              .join("")}
            ${
              extraSizesCount > 0
                ? `<span class="px-1.5 py-0.5 text-[11px] font-semibold rounded-md bg-orange-50 text-[#C84B00]">+${extraSizesCount}</span>`
                : ""
            }
          </div>

          <!-- Bloco de Preço & Condições -->
          <div class="pt-3 border-t border-slate-100">
            ${
              hasDiscount
                ? `<p class="text-xs text-rose-600 font-medium line-through mb-0.5">De: ${formatCurrency(product.oldPrice)}</p>`
                : ""
            }
            <div class="flex flex-wrap items-baseline gap-2">
              <span class="font-heading text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                ${formatCurrency(product.price)}
              </span>
              <span class="text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md">
                ${calculatePixPrice(product.price)} no PIX
              </span>
            </div>
            <p class="text-xs text-slate-600 mt-1">
              ou <span class="font-medium text-slate-800">${calculateInstallment(product.price)}</span>
            </p>
          </div>
        </div>
      </div>

      <!-- Ação Única de Conversão com 44px de Touch Target -->
      <div class="px-4 pb-4 sm:px-5 sm:pb-5 pt-0">
        <button onclick="openProductDetail('${product.id}')"
          class="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-slate-900 group-hover:bg-[#C84B00] text-white font-heading font-semibold text-xs sm:text-[13px] flex items-center justify-center gap-2 transition-colors duration-200 cursor-pointer">
          <i data-lucide="${hasVariants ? "palette" : "shopping-bag"}" class="w-4 h-4"></i>
          <span>${hasVariants ? "Ver Cores e Tamanhos" : "Escolher Tamanho"}</span>
        </button>
      </div>
    </article>
  `;
}

/* ==========================================================================
   8. Página de Catálogo / Vitrine com Filtros e Ordenação (Requisito B)
   ========================================================================== */

function getAllCategories() {
  const customCats = Array.isArray(CloudDB.state.customCategories) ? CloudDB.state.customCategories : [];
  const map = new Map();

  DEFAULT_CATEGORIES.forEach((c) => {
    map.set(c.value.toLowerCase(), {
      value: c.value,
      label: c.label,
      icon: c.icon || (isFootwearCategory(c.value) ? "👟" : "🏷️"),
      isCustom: false
    });
  });

  customCats.forEach((rawName) => {
    const clean = String(rawName || "").trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!map.has(key)) {
      map.set(key, {
        value: clean,
        label: clean,
        icon: isFootwearCategory(clean) ? "👟" : "🏷️",
        isCustom: true
      });
    } else if (isFootwearCategory(clean)) {
      map.get(key).icon = "👟";
    }
  });

  // Garante que qualquer categoria já associada a um produto ativo apareça nos filtros
  (AppState.allProducts || []).forEach((p) => {
    const cat = String((p && p.category) || "").trim();
    if (!cat) return;
    const key = cat.toLowerCase();
    if (!map.has(key)) {
      map.set(key, {
        value: cat,
        label: cat,
        icon: isFootwearCategory(cat) ? "👟" : "🏷️",
        isCustom: true
      });
    }
  });

  return Array.from(map.values());
}

function renderCategoryOptionsUI() {
  const categories = getAllCategories();

  // 1. Filtro lateral do catálogo público
  const catListEl = document.getElementById("catalog-filter-categories-list");
  if (catListEl) {
    const activeCat = AppState.filters.category || "todos";
    const btnClass = (isActive) =>
      `w-full text-left min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition cursor-pointer ${
        isActive ? "bg-orange-50 text-[#C84B00] font-bold border border-orange-200" : "text-slate-600 hover:bg-slate-50"
      }`;

    catListEl.innerHTML = `
      <button onclick="setCatalogFilter('category', 'todos')" data-filter-category="todos" class="${btnClass(activeCat === "todos")}">
        <span>Todas as Categorias</span>
      </button>
      ${categories
        .map((c) => {
          const safeVal = c.value.replace(/'/g, "\\'");
          const isActive = activeCat === c.value || (isFootwearCategory(activeCat) && isFootwearCategory(c.value));
          return `
            <button onclick="setCatalogFilter('category', '${safeVal}')" data-filter-category="${c.value}" class="${btnClass(isActive)}">
              <span>${c.icon} ${c.label}</span>
            </button>
          `;
        })
        .join("")}
    `;
  }

  // 2. Select de Categoria no formulário do Painel do Lojista
  const adminSelect = document.getElementById("admin-prod-category");
  if (adminSelect) {
    const currentVal = adminSelect.value || "";
    if (categories.length === 0) {
      adminSelect.innerHTML = `<option value="">Adicione uma categoria em "+ Categoria"</option>`;
    } else {
      adminSelect.innerHTML = categories
        .map((c) => `<option value="${c.value}">${c.label}</option>`)
        .join("");
      if (categories.some((c) => c.value === currentVal)) {
        adminSelect.value = currentVal;
      }
    }
  }

  // 3. Select de Filtro de Categoria na Tabela do Painel do Lojista
  const adminFilterSelect = document.getElementById("admin-filter-category");
  if (adminFilterSelect) {
    const currentFilterVal = AppState.admin.filterCategory || "todos";
    adminFilterSelect.innerHTML = `
      <option value="todos">Todas Categorias</option>
      ${categories.map((c) => `<option value="${c.value}">${c.label}</option>`).join("")}
    `;
    adminFilterSelect.value = categories.some((c) => c.value === currentFilterVal) ? currentFilterVal : "todos";
  }

  // 4. Chips discretos de categorias criadas pela lojista dentro da aba "+ Categoria"
  const customChipsEl = document.getElementById("admin-custom-categories-chips");
  if (customChipsEl) {
    const customList = Array.isArray(CloudDB.state.customCategories) ? CloudDB.state.customCategories : [];
    if (customList.length === 0) {
      customChipsEl.innerHTML = `<span class="text-[11px] text-slate-400">Nenhuma categoria criada ainda. Digite o nome acima e clique em <strong>Adicionar</strong>.</span>`;
    } else {
      customChipsEl.innerHTML = customList
        .map((catName) => {
          const safeCat = String(catName).replace(/'/g, "\\'");
          return `
            <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-[11px] font-heading font-bold text-[#2B6EB5] shadow-2xs">
              <span>${isFootwearCategory(catName) ? "👟 " : ""}${catName}</span>
              <button type="button" onclick="removeCustomCategoryFromAdmin('${safeCat}')"
                title="Remover categoria ${catName}"
                class="ml-0.5 text-slate-400 hover:text-rose-500 font-extrabold cursor-pointer">×</button>
            </span>
          `;
        })
        .join("");
    }
  }
}

function getAllBrands() {
  const customBrands = Array.isArray(CloudDB.state.customBrands) ? CloudDB.state.customBrands : [];
  const map = new Map();

  customBrands.forEach((rawName) => {
    const clean = String(rawName || "").trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!map.has(key)) {
      map.set(key, {
        value: clean,
        label: clean
      });
    }
  });

  (AppState.allProducts || []).forEach((p) => {
    const br = String((p && p.brand) || "").trim();
    if (!br) return;
    const key = br.toLowerCase();
    if (!map.has(key)) {
      map.set(key, {
        value: br,
        label: br
      });
    }
  });

  return Array.from(map.values());
}

function renderBrandOptionsUI() {
  const brands = getAllBrands();

  // 1. Filtro lateral de Marcas no catálogo público
  const brandListEl = document.getElementById("catalog-filter-brands-list");
  if (brandListEl) {
    const activeBrand = AppState.filters.brand || "todos";
    const btnClass = (isActive) =>
      `w-full text-left min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition cursor-pointer ${
        isActive ? "bg-orange-50 text-[#C84B00] font-bold border border-orange-200" : "text-slate-600 hover:bg-slate-50"
      }`;

    brandListEl.innerHTML = `
      <button onclick="setCatalogFilter('brand', 'todos')" data-filter-brand="todos" class="${btnClass(activeBrand === "todos")}">
        <span>Todas as Marcas</span>
      </button>
      ${brands
        .map((b) => {
          const safeVal = b.value.replace(/'/g, "\\'");
          const isActive = activeBrand === b.value;
          return `
            <button onclick="setCatalogFilter('brand', '${safeVal}')" data-filter-brand="${b.value}" class="${btnClass(isActive)}">
              <span>✨ ${b.label}</span>
            </button>
          `;
        })
        .join("")}
    `;
  }

  // 2. Select de Marca no formulário do Painel do Lojista
  const adminBrandSelect = document.getElementById("admin-prod-brand");
  if (adminBrandSelect) {
    const currentVal = adminBrandSelect.value || "";
    if (brands.length === 0) {
      adminBrandSelect.innerHTML = `<option value="">Adicione uma marca em "+ Marca"</option>`;
    } else {
      adminBrandSelect.innerHTML = brands
        .map((b) => `<option value="${b.value}">${b.label}</option>`)
        .join("");
      if (brands.some((b) => b.value === currentVal)) {
        adminBrandSelect.value = currentVal;
      }
    }
  }

  // 3. Select de Filtro de Marca na Tabela do Painel do Lojista
  const adminFilterBrandSelect = document.getElementById("admin-filter-brand");
  if (adminFilterBrandSelect) {
    const currentFilterVal = AppState.admin.filterBrand || "todos";
    adminFilterBrandSelect.innerHTML = `
      <option value="todos">Todas Marcas</option>
      ${brands.map((b) => `<option value="${b.value}">${b.label}</option>`).join("")}
    `;
    adminFilterBrandSelect.value = brands.some((b) => b.value === currentFilterVal) ? currentFilterVal : "todos";
  }

  // 4. Chips discretos de marcas criadas pela lojista dentro da aba "+ Marca"
  const customBrandChipsEl = document.getElementById("admin-custom-brands-chips");
  if (customBrandChipsEl) {
    const customList = Array.isArray(CloudDB.state.customBrands) ? CloudDB.state.customBrands : [];
    if (customList.length === 0) {
      customBrandChipsEl.innerHTML = `<span class="text-[11px] text-slate-400">Nenhuma marca criada ainda. Digite o nome acima e clique em <strong>Adicionar</strong>.</span>`;
    } else {
      customBrandChipsEl.innerHTML = customList
        .map((brandName) => {
          const safeBrand = String(brandName).replace(/'/g, "\\'");
          return `
            <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-orange-200 text-[11px] font-heading font-bold text-[#C84B00] shadow-2xs">
              <span>${brandName}</span>
              <button type="button" onclick="removeCustomBrandFromAdmin('${safeBrand}')"
                title="Remover marca ${brandName}"
                class="ml-0.5 text-slate-400 hover:text-rose-500 font-extrabold cursor-pointer">×</button>
            </span>
          `;
        })
        .join("");
    }
  }
}

function renderCatalogFiltersUI() {
  renderCategoryOptionsUI();
  renderBrandOptionsUI();
  const sizeFilterContainer = document.getElementById("catalog-filter-sizes");
  if (sizeFilterContainer) {
    const activeCategory = AppState.filters.category || "todos";
    const sizesToShow = isFootwearCategory(activeCategory)
      ? getShoeSizesList()
      : activeCategory !== "todos"
      ? getClothingSizesList()
      : ALL_SIZES;

    sizeFilterContainer.innerHTML = `
      <button onclick="setCatalogFilter('size', 'todos')"
        class="min-w-[44px] min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border flex items-center justify-center transition cursor-pointer ${
          AppState.filters.size === "todos"
            ? "bg-[#C84B00] text-white border-[#C84B00]"
            : "bg-white text-slate-700 border-slate-200 hover:border-orange-300"
        }">
        Todos
      </button>
      ${sizesToShow.map(
        (sz) => `
        <button onclick="setCatalogFilter('size', '${sz}')"
          aria-label="Filtrar tamanho ${sz}"
          class="min-w-[44px] min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-bold border flex items-center justify-center transition cursor-pointer ${
            AppState.filters.size === sz
              ? "bg-[#C84B00] text-white border-[#C84B00] shadow-xs"
              : "bg-white text-slate-700 border-slate-200 hover:border-orange-300"
          }">
          ${sz}
        </button>
      `
      ).join("")}
    `;
  }
}

function setCatalogFilter(key, value) {
  AppState.filters[key] = value;
  renderCatalogFiltersUI();
  renderCatalogView();
  updateActiveNavLinks();
  if (AppState.currentView === "catalog") syncHistoryState();
}

function resetCatalogFilters() {
  AppState.filters = {
    search: "",
    gender: "todos",
    ageGroup: "todos",
    size: "todos",
    season: "todos",
    category: "todos",
    brand: "todos",
    onSale: false,
    sortBy: "relevancia"
  };
  const searchInput = document.getElementById("catalog-search-input");
  if (searchInput) searchInput.value = "";
  const headerSearch = document.getElementById("header-search-input");
  if (headerSearch) headerSearch.value = "";

  renderCatalogFiltersUI();
  renderCatalogView();
  updateActiveNavLinks();
  if (AppState.currentView === "catalog") syncHistoryState();
}

function toggleCatalogPromoFilter() {
  AppState.filters.onSale = !AppState.filters.onSale;
  renderCatalogFiltersUI();
  renderCatalogView();
  updateActiveNavLinks();
  if (AppState.currentView === "catalog") syncHistoryState();
}

function getFilteredAndSortedProducts() {
  const { search, gender, ageGroup, size, season, category, brand, onSale, sortBy } = AppState.filters;
  const query = (search || "").trim().toLowerCase();

  let filtered = AppState.products.filter((p) => {
    if (onSale && !isProductOnSale(p)) return false;

    if (query) {
      const hay = `${p.name} ${p.category} ${p.brand || ""} ${p.season || ""} ${p.gender} ${p.description} ${p.sku || ""} ${p.ageLabel || ""} ${p.color || ""}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }

    if (gender !== "todos") {
      if (gender === "Unissex" && p.gender !== "Unissex") return false;
      if (gender === "Feminino" && p.gender !== "Feminino" && p.gender !== "Unissex") return false;
      if (gender === "Masculino" && p.gender !== "Masculino" && p.gender !== "Unissex") return false;
    }

    if (ageGroup !== "todos") {
      if (isFootwearProduct(p)) {
        // Sapatinhos infantis (13 ao 18) não devem cair por engano em 4-a-10 anos por causa dos números 14, 16 e 18
        if (p.ageGroup !== ageGroup) return false;
      } else {
        const groupObj = AGE_GROUPS.find((g) => g.id === ageGroup);
        const matchesGroup = p.ageGroup === ageGroup || (groupObj && p.sizes.some((s) => groupObj.sizes.includes(s)));
        if (!matchesGroup) return false;
      }
    }

    if (size !== "todos") {
      if (!p.sizes || !p.sizes.includes(size)) return false;
    }

    if (season && season !== "todos") {
      if (p.season !== season) return false;
    }

    if (category !== "todos") {
      if (isFootwearCategory(category)) {
        if (!isFootwearProduct(p)) return false;
      } else if (String(p.category || "").toLowerCase() !== String(category || "").toLowerCase()) {
        return false;
      }
    }

    if (brand && brand !== "todos") {
      if (p.brand !== brand) return false;
    }

    return true;
  });

  if (sortBy === "menor-preco") {
    filtered.sort((a, b) => Number(a.price) - Number(b.price));
  } else if (sortBy === "maior-preco") {
    filtered.sort((a, b) => Number(b.price) - Number(a.price));
  } else if (sortBy === "mais-recentes") {
    filtered.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  } else {
    filtered.sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  }

  return filtered;
}

function renderCatalogView() {
  document.querySelectorAll("[data-filter-gender]").forEach((el) => {
    const val = el.getAttribute("data-filter-gender");
    const active = AppState.filters.gender === val;
    el.className = `w-full text-left min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition cursor-pointer ${
      active ? "bg-orange-50 text-[#C84B00] font-bold border border-orange-200" : "text-slate-600 hover:bg-slate-50"
    }`;
  });

  document.querySelectorAll("[data-filter-age]").forEach((el) => {
    const val = el.getAttribute("data-filter-age");
    const active = AppState.filters.ageGroup === val;
    el.className = `w-full text-left min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition cursor-pointer ${
      active ? "bg-blue-50 text-[#2B6EB5] font-bold border border-blue-200" : "text-slate-600 hover:bg-slate-50"
    }`;
  });

  document.querySelectorAll("[data-filter-season]").forEach((el) => {
    const val = el.getAttribute("data-filter-season");
    const active = (AppState.filters.season || "todos") === val;
    el.className = `w-full text-left min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition cursor-pointer ${
      active ? "bg-amber-50 text-[#C84B00] font-bold border border-amber-200" : "text-slate-600 hover:bg-slate-50"
    }`;
  });

  document.querySelectorAll("[data-filter-category]").forEach((el) => {
    const val = el.getAttribute("data-filter-category");
    const active = AppState.filters.category === val || (isFootwearCategory(AppState.filters.category) && isFootwearCategory(val));
    el.className = `w-full text-left min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition cursor-pointer ${
      active ? "bg-orange-50 text-[#C84B00] font-bold border border-orange-200" : "text-slate-600 hover:bg-slate-50"
    }`;
  });

  document.querySelectorAll("[data-filter-brand]").forEach((el) => {
    const val = el.getAttribute("data-filter-brand");
    const active = (AppState.filters.brand || "todos") === val;
    el.className = `w-full text-left min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition cursor-pointer ${
      active ? "bg-orange-50 text-[#C84B00] font-bold border border-orange-200" : "text-slate-600 hover:bg-slate-50"
    }`;
  });

  const sortSelect = document.getElementById("catalog-sort-select");
  if (sortSelect) sortSelect.value = AppState.filters.sortBy;

  const searchInput = document.getElementById("catalog-search-input");
  if (searchInput && document.activeElement !== searchInput) {
    searchInput.value = AppState.filters.search;
  }

  renderCatalogFiltersUI();

  // Sub-barra dedicada para Calçados (Feminino / Masculino / Numeração 13 ao 18)
  const footwearSubbar = document.getElementById("catalog-footwear-subbar");
  const isFootwearActive = isFootwearCategory(AppState.filters.category);
  if (footwearSubbar) {
    if (isFootwearActive) {
      const curGender = AppState.filters.gender || "todos";
      const curSize = AppState.filters.size || "todos";
      const shoeSizes = getShoeSizesList();
      footwearSubbar.classList.remove("hidden");
      footwearSubbar.innerHTML = `
        <div class="bg-gradient-to-r from-[#FFF5EC] via-white to-[#EBF4FF] rounded-2xl border border-orange-200/80 p-3.5 sm:p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <span class="inline-flex items-center gap-1.5 text-xs font-heading font-extrabold text-slate-800 mr-1">
              <span>👟 Calçados Infantis:</span>
            </span>
            <button onclick="setCatalogFilter('gender', 'todos')"
              class="px-3 py-1.5 rounded-xl text-xs font-heading font-bold border transition cursor-pointer ${
                curGender === "todos"
                  ? "bg-[#C84B00] text-white border-[#C84B00] shadow-2xs"
                  : "bg-white text-slate-700 border-slate-200 hover:border-orange-300"
              }">
              Todos
            </button>
            <button onclick="setCatalogFilter('gender', 'Feminino')"
              class="px-3 py-1.5 rounded-xl text-xs font-heading font-bold border transition cursor-pointer ${
                curGender === "Feminino"
                  ? "bg-pink-600 text-white border-pink-600 shadow-2xs"
                  : "bg-white text-slate-700 border-slate-200 hover:border-pink-300"
              }">
              👧 Feminino (Meninas)
            </button>
            <button onclick="setCatalogFilter('gender', 'Masculino')"
              class="px-3 py-1.5 rounded-xl text-xs font-heading font-bold border transition cursor-pointer ${
                curGender === "Masculino"
                  ? "bg-[#2B6EB5] text-white border-[#2B6EB5] shadow-2xs"
                  : "bg-white text-slate-700 border-slate-200 hover:border-blue-300"
              }">
              👦 Masculino (Meninos)
            </button>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[11px] font-heading font-bold text-slate-500 mr-1">Numeração (13 ao 18):</span>
            <button onclick="setCatalogFilter('size', 'todos')"
              class="px-2.5 py-1 rounded-lg text-xs font-heading font-bold border transition cursor-pointer ${
                curSize === "todos"
                  ? "bg-slate-800 text-white border-slate-800"
                  : "bg-white text-slate-600 border-slate-200 hover:border-orange-300"
              }">
              Todas
            </button>
            ${shoeSizes
              .map(
                (sz) => `
              <button onclick="setCatalogFilter('size', '${sz}')"
                class="min-w-[34px] px-2.5 py-1 rounded-lg text-xs font-heading font-bold border transition cursor-pointer ${
                  curSize === sz
                    ? "bg-[#C84B00] text-white border-[#C84B00] shadow-2xs"
                    : "bg-white text-slate-700 border-slate-200 hover:border-orange-300"
                }">
                ${sz}
              </button>
            `
              )
              .join("")}
          </div>
        </div>
      `;
    } else {
      footwearSubbar.classList.add("hidden");
      footwearSubbar.innerHTML = "";
    }
  }

  const promoBtn = document.getElementById("catalog-filter-promo-btn");
  const promoIndicator = document.getElementById("catalog-promo-indicator");
  if (promoBtn && promoIndicator) {
    if (AppState.filters.onSale) {
      promoIndicator.className = "w-4 h-4 rounded-full bg-rose-600 flex items-center justify-center text-[10px] text-white font-bold";
      promoIndicator.innerHTML = "✓";
      promoBtn.parentElement.className = "p-3 rounded-2xl bg-rose-100 border-2 border-rose-400";
    } else {
      promoIndicator.className = "w-4 h-4 rounded-full border-2 border-rose-400 flex items-center justify-center text-[10px] text-white";
      promoIndicator.innerHTML = "";
      promoBtn.parentElement.className = "p-3 rounded-2xl bg-rose-50/80 border border-rose-200";
    }
  }

  const chipsContainer = document.getElementById("catalog-active-chips");
  const activeChips = [];
  if (AppState.filters.onSale) activeChips.push({ label: "🔥 Promoções (% OFF)", key: "onSale", reset: false });
  if (AppState.filters.search) activeChips.push({ label: `Busca: "${AppState.filters.search}"`, key: "search", reset: "" });
  if (AppState.filters.gender !== "todos") activeChips.push({ label: `Gênero: ${AppState.filters.gender}`, key: "gender", reset: "todos" });
  if (AppState.filters.ageGroup !== "todos") {
    const g = AGE_GROUPS.find((x) => x.id === AppState.filters.ageGroup);
    activeChips.push({ label: `Idade: ${g ? g.shortLabel : AppState.filters.ageGroup}`, key: "ageGroup", reset: "todos" });
  }
  if (AppState.filters.size !== "todos") activeChips.push({ label: `Tamanho: ${AppState.filters.size}`, key: "size", reset: "todos" });
  if (AppState.filters.season && AppState.filters.season !== "todos") activeChips.push({ label: `Estação: ${AppState.filters.season}`, key: "season", reset: "todos" });
  if (AppState.filters.category !== "todos") activeChips.push({ label: `Categoria: ${AppState.filters.category}`, key: "category", reset: "todos" });
  if (AppState.filters.brand && AppState.filters.brand !== "todos") activeChips.push({ label: `Marca: ${AppState.filters.brand}`, key: "brand", reset: "todos" });

  if (chipsContainer) {
    if (activeChips.length === 0) {
      chipsContainer.innerHTML = `<span class="text-xs text-slate-500">Mostrando catálogo oficial Happy Kids em estoque</span>`;
    } else {
      chipsContainer.innerHTML =
        activeChips
          .map(
            (chip) => `
          <button onclick="setCatalogFilter('${chip.key}', '${chip.reset}')"
            class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-orange-100/80 hover:bg-orange-200 text-[#C84B00] text-xs font-bold transition cursor-pointer">
            <span>${chip.label}</span>
            <i data-lucide="x" class="w-3.5 h-3.5"></i>
          </button>
        `
          )
          .join("") +
        `<button onclick="resetCatalogFilters()" class="text-xs font-semibold text-slate-500 hover:text-rose-600 underline ml-2 cursor-pointer">Limpar tudo</button>`;
    }
  }

  const results = getFilteredAndSortedProducts();
  const groupedResults = groupProductsBySku(results);
  const countEl = document.getElementById("catalog-results-count");
  if (countEl) {
    const noun = STORE_CONFIG.groupColorVariants
      ? (groupedResults.length === 1 ? "modelo disponível" : "modelos disponíveis")
      : (groupedResults.length === 1 ? "peça disponível" : "peças disponíveis");
    countEl.textContent = `${groupedResults.length} ${noun}`;
  }

  const grid = document.getElementById("catalog-products-grid");
  if (!grid) return;

  if (groupedResults.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full bg-white rounded-3xl p-10 sm:p-14 text-center border border-slate-200 shadow-xs">
        <div class="w-16 h-16 rounded-2xl bg-orange-50 text-[#C84B00] flex items-center justify-center mx-auto mb-4">
          <i data-lucide="search-x" class="w-8 h-8"></i>
        </div>
        <h3 class="font-heading text-xl font-bold text-slate-800 mb-2">${
          isFootwearActive ? "Nenhum calçado infantil encontrado com esses filtros" : "Nenhuma roupinha encontrada com esses filtros"
        }</h3>
        <p class="text-slate-500 text-sm max-w-md mx-auto mb-6">
          ${
            isFootwearActive
              ? "Experimente alternar entre Feminino e Masculino, escolher outra numeração (13 ao 18) ou chamar nossa equipe no WhatsApp!"
              : "Experimente limpar algum filtro ou chame nossa equipe no WhatsApp — recebemos novidades toda semana na loja em Santa Fé do Sul!"
          }
        </p>
        <div class="flex flex-wrap justify-center gap-3">
          <button onclick="resetCatalogFilters()"
            class="px-5 py-2.5 rounded-xl bg-[#C84B00] text-white font-heading font-bold text-sm cursor-pointer">
            Limpar Filtros e Ver Tudo
          </button>
          <button onclick="openStoreWhatsApp('Olá! Estou procurando ${isFootwearActive ? "um sapatinho infantil (13 ao 18)" : "uma peça específica"} no site da Happy Kids e gostaria de ajuda!')"
            class="px-5 py-2.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 font-heading font-bold text-sm cursor-pointer">
            Consultar Estoque no WhatsApp
          </button>
        </div>
      </div>
    `;
  } else {
    grid.innerHTML = groupedResults.map((p) => createProductCardHTML(p)).join("");
  }

  refreshIcons();
}

/* ==========================================================================
   9. Página de Detalhes do Produto com Zoom e Compra Direta no WhatsApp
   ========================================================================== */

function openProductDetail(productId) {
  const product = AppState.products.find((p) => p.id === productId) || AppState.allProducts.find((p) => p.id === productId);
  if (!product) return;

  let initialSize = product.sizes && product.sizes.length > 0 ? product.sizes[0] : "P";
  if (AppState.filters.size && AppState.filters.size !== "todos" && product.sizes && product.sizes.includes(AppState.filters.size)) {
    initialSize = AppState.filters.size;
  }

  AppState.activeProduct = {
    id: product.id,
    selectedSize: initialSize,
    selectedImageIndex: 0,
    quantity: 1,
    activeTab: "descricao"
  };

  navigateTo("product");
}

function quickBuyProduct(productId) {
  openProductDetail(productId);
}

function selectProductSize(size) {
  AppState.activeProduct.selectedSize = size;
  renderProductDetailView();
}

function selectProductImage(index) {
  AppState.activeProduct.selectedImageIndex = index;
  renderProductDetailView();
}

function changeProductQuantity(delta) {
  const next = AppState.activeProduct.quantity + delta;
  if (next >= 1 && next <= 20) {
    AppState.activeProduct.quantity = next;
    renderProductDetailView();
  }
}

function setProductDetailTab(tabName) {
  AppState.activeProduct.activeTab = tabName;
  renderProductDetailView();
}

function renderProductDetailView() {
  const container = document.getElementById("product-detail-container");
  if (!container) return;

  const product =
    AppState.products.find((p) => p.id === AppState.activeProduct.id) ||
    AppState.allProducts.find((p) => p.id === AppState.activeProduct.id) ||
    AppState.products[0];
  if (!product) return;

  AppState.activeProduct.id = product.id;

  // Busca todas as variações/cores irmãs com o mesmo CÓD. / SKU (Benchmark Tip Top)
  const variants = getProductVariants(product);
  const activeColorName = getProductColorOrVariant(product, variants);

  if (!AppState.activeProduct.selectedSize && product.sizes && product.sizes.length > 0) {
    AppState.activeProduct.selectedSize = product.sizes[0];
  }

  const images =
    product.images && product.images.length > 0
      ? product.images
      : ["assets/produtos/prod-001.jpg"];

  const currentImg = images[AppState.activeProduct.selectedImageIndex] || images[0];
  const isFav = AppState.favorites.includes(product.id);
  const hasDiscount = isProductOnSale(product);
  const discountPercent = getProductDiscountPercent(product);

  const related = AppState.products
    .filter(
      (p) =>
        p.id !== product.id &&
        (!STORE_CONFIG.groupColorVariants || normalizeSku(p.sku) !== normalizeSku(product.sku)) &&
        (p.category === product.category || p.ageGroup === product.ageGroup)
    )
    .slice(0, 4);

  container.innerHTML = `
    <!-- Breadcrumb -->
    <nav class="flex flex-wrap items-center justify-between gap-2 mb-6 text-xs sm:text-sm text-slate-500">
      <div class="flex items-center gap-2">
        <button onclick="navigateTo('home')" class="hover:text-[#C84B00] cursor-pointer">Início</button>
        <i data-lucide="chevron-right" class="w-4 h-4 text-slate-400"></i>
        <button onclick="navigateWithFilter({ category: '${product.category}' })" class="hover:text-[#C84B00] cursor-pointer">${product.category}</button>
        <i data-lucide="chevron-right" class="w-4 h-4 text-slate-400"></i>
        <span class="text-slate-800 font-semibold line-clamp-1">${product.name}</span>
      </div>
      <button onclick="goBackToCatalog()" class="inline-flex items-center gap-1.5 text-[#2B6EB5] font-semibold hover:underline cursor-pointer">
        <i data-lucide="arrow-left" class="w-4 h-4"></i>
        <span>Voltar ao Catálogo</span>
      </button>
    </nav>

    <!-- Card Principal do Produto -->
    <div class="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-8 lg:p-10 shadow-xs mb-12">
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
        
        <!-- Galeria de Imagens com Zoom (Coluna Esquerda - 6 cols) -->
        <div class="lg:col-span-6 flex flex-col gap-4">
          <div id="product-zoom-box"
            onmousemove="handleImageZoomMove(event)"
            onmouseleave="handleImageZoomLeave(event)"
            onclick="openLightbox('${currentImg}', '${product.name.replace(/'/g, "")}')"
            class="zoom-container relative aspect-square rounded-3xl bg-white border border-slate-200/80 overflow-hidden shadow-inner group">
            <img id="product-main-image" src="${currentImg}" alt="${product.name}" width="600" height="600" fetchpriority="high" decoding="async"
              class="w-full h-full object-contain object-center" />
            
            <div class="absolute top-4 left-4 flex flex-col gap-2 pointer-events-none">
              ${
                product.badge
                  ? `<span class="badge-woven-tag">${product.badge}</span>`
                  : ""
              }
            </div>

            <div class="absolute bottom-3 right-3 bg-slate-900/75 backdrop-blur-xs text-white text-xs px-3 py-1.5 rounded-full flex items-center gap-1.5 pointer-events-none">
              <i data-lucide="zoom-in" class="w-3.5 h-3.5"></i>
              <span>Passe o mouse ou toque para ampliar</span>
            </div>
          </div>

          ${
            images.length > 1
              ? `
            <div>
              <p class="text-xs font-heading font-bold text-slate-500 mb-2">Fotos e ângulos desta peça:</p>
              <div class="flex items-center gap-3 overflow-x-auto pb-1">
                ${images
                  .map(
                    (imgUrl, idx) => `
                  <button onclick="selectProductImage(${idx})"
                    class="relative w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden border-2 bg-white transition shrink-0 cursor-pointer ${
                      idx === AppState.activeProduct.selectedImageIndex
                        ? "border-[#C84B00] ring-2 ring-orange-200"
                        : "border-slate-200 opacity-75 hover:opacity-100"
                    }">
                    <img src="${imgUrl}" alt="Foto ${idx + 1}" class="w-full h-full object-contain" />
                  </button>
                `
                  )
                  .join("")}
              </div>
            </div>
          `
              : ""
          }
        </div>

        <!-- Informações, Seletor RN-18 e Botões de Conversão (Coluna Direita - 6 cols) -->
        <div class="lg:col-span-6 flex flex-col justify-between">
          <div>
            <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class="px-3 py-1 rounded-full text-xs font-bold bg-blue-50 text-[#2B6EB5]">${product.category}</span>
                ${
                  product.brand
                    ? `<span class="px-3 py-1 rounded-full text-xs font-bold bg-orange-50 text-[#C84B00]">${product.brand}</span>`
                    : ""
                }
                ${
                  product.season
                    ? `<span class="px-3 py-1 rounded-full text-xs font-bold ${
                        product.season === "Inverno" ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-700"
                      }">${product.season === "Inverno" ? "❄️ Inverno" : "☀️ Verão"}</span>`
                    : ""
                }
                <span class="px-3 py-1 rounded-full text-xs font-bold bg-orange-50 text-[#C84B00]">${product.gender}</span>
                ${
                  activeColorName && activeColorName !== "Padrão" && activeColorName !== "Única"
                    ? `<span class="px-3 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200/60">🎨 ${activeColorName}</span>`
                    : ""
                }
                <span class="px-2.5 py-0.5 rounded-md bg-slate-100 text-xs font-extrabold text-slate-700 font-mono">${product.sku || product.id}</span>
              </div>
              <div class="flex items-center gap-1.5">
                <button onclick="shareProductOnWhatsApp('${product.id}')" title="Compartilhar peça no WhatsApp"
                  class="inline-flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-full border border-slate-200 bg-white text-slate-600 hover:text-[#25D366] transition cursor-pointer">
                  <i data-lucide="share-2" class="w-3.5 h-3.5"></i>
                  <span>Compartilhar</span>
                </button>
                <button onclick="toggleFavorite('${product.id}'); renderProductDetailView();"
                  class="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full border transition cursor-pointer ${
                    isFav
                      ? "bg-rose-50 border-rose-200 text-rose-600"
                      : "bg-white border-slate-200 text-slate-600 hover:text-rose-500"
                  }">
                  <i data-lucide="heart" class="w-4 h-4 ${isFav ? "fill-current" : ""}"></i>
                  <span>${isFav ? "Favorito" : "Favoritar"}</span>
                </button>
              </div>
            </div>

            <h1 class="font-heading text-2xl sm:text-3xl font-extrabold text-slate-900 leading-tight mb-4">
              ${product.name}
            </h1>

            <!-- Bloco de Preços de Alta Conversão -->
            <div class="bg-[#FAF8F5] rounded-2xl p-4 sm:p-5 border border-slate-200/80 mb-6">
              ${
                hasDiscount
                  ? `<div class="flex items-center gap-2 mb-1">
                      <span class="text-xs sm:text-sm text-slate-500 line-through">De: ${formatCurrency(product.oldPrice)}</span>
                      <span class="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 font-extrabold text-xs">-${discountPercent}% OFF</span>
                    </div>`
                  : ""
              }
              <div class="flex flex-wrap items-baseline gap-3">
                <span class="font-heading text-3xl sm:text-4xl font-extrabold text-slate-900">
                  ${formatCurrency(product.price)}
                </span>
                <span class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-heading font-bold text-xs sm:text-sm">
                  ${calculatePixPrice(product.price)} no PIX (5% OFF)
                </span>
              </div>
              <p class="text-xs sm:text-sm text-slate-600 mt-1.5 flex items-center gap-1.5">
                <i data-lucide="credit-card" class="w-4 h-4 text-[#2B6EB5]"></i>
                <span>Em até <strong>${calculateInstallment(product.price)}</strong> no cartão</span>
              </p>
            </div>

            <!-- Seletor de Cores e Estampas (Benchmark Tip Top) -->
            ${
              variants.length > 1
                ? `
              <div class="mb-6 bg-slate-50/90 rounded-2xl p-4 sm:p-5 border border-slate-200/80">
                <div class="flex items-center justify-between gap-2 mb-3">
                  <label class="font-heading font-bold text-sm text-slate-800 flex items-center gap-2">
                    <span>Cor / Estampa:</span>
                    <span class="px-2.5 py-0.5 rounded-md bg-orange-100 text-[#C84B00] text-xs font-extrabold" id="selected-variant-color-label">
                      ${activeColorName}
                    </span>
                  </label>
                  <span class="text-xs text-slate-500 font-medium">
                    ${variants.length} opções disponíveis
                  </span>
                </div>

                <div class="flex flex-wrap items-center gap-3" role="radiogroup" aria-label="Selecione a cor ou estampa">
                  ${variants
                    .map((v) => {
                      const vColor = (v.color && String(v.color).trim()) || getProductColorOrVariant(v, variants);
                      const isSelected = v.id === product.id;
                      const vImg = (v.images && v.images[0]) || "assets/produtos/prod-001.jpg";
                      return `
                        <button
                          type="button"
                          onclick="switchProductColorVariant('${v.id}')"
                          role="radio"
                          aria-checked="${isSelected}"
                          aria-label="Cor ${vColor}"
                          title="Cor: ${vColor}"
                          class="color-swatch-btn group relative w-12 h-12 min-w-[48px] min-h-[48px] rounded-full p-0.5 transition-all duration-200 cursor-pointer flex items-center justify-center ${
                            isSelected
                              ? "ring-2 ring-[#C84B00] ring-offset-2 border-2 border-white shadow-sm"
                              : "border-2 border-slate-200 hover:border-slate-400 opacity-80 hover:opacity-100"
                          }">
                          <img src="${vImg}" alt="${vColor}" class="w-full h-full rounded-full object-cover object-center" />
                          <span class="sr-only">${vColor}</span>
                          ${
                            isSelected
                              ? `<span class="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[#C84B00] text-white flex items-center justify-center text-[9px] shadow-xs">✓</span>`
                              : ""
                          }
                        </button>
                      `;
                    })
                    .join("")}
                </div>
              </div>
            `
                : (activeColorName && activeColorName !== "Padrão" && activeColorName !== "Única")
                ? `
              <div class="mb-6 bg-slate-50/90 rounded-2xl p-3.5 px-4 border border-slate-200/80 flex items-center justify-between gap-3">
                <div class="flex items-center gap-2">
                  <span class="font-heading font-bold text-sm text-slate-800">Cor / Estampa:</span>
                  <span class="px-2.5 py-0.5 rounded-md bg-orange-100 text-[#C84B00] text-xs font-extrabold">
                    ${activeColorName}
                  </span>
                </div>
                <span class="text-xs text-slate-400 font-medium">Opção selecionada</span>
              </div>
            `
                : ""
            }

            <!-- Seletor Completo de Tamanhos (Roupas RN ao 18 / Calçados 13 ao 18) -->
            <div class="mb-6">
              <div class="flex items-center justify-between mb-2.5">
                <label class="font-heading font-bold text-sm text-slate-800 flex items-center gap-2">
                  <span>${isFootwearProduct(product) ? "Escolha a Numeração (13 ao 18):" : "Escolha o Tamanho:"}</span>
                  <span class="px-2.5 py-0.5 rounded-md bg-orange-100 text-[#C84B00] text-xs font-extrabold">
                    Selecionado: ${AppState.activeProduct.selectedSize || "Nenhum"}
                  </span>
                </label>
                <button onclick="openSizeGuideModal()"
                  class="inline-flex items-center gap-1 text-xs font-bold text-[#2B6EB5] hover:underline cursor-pointer">
                  <i data-lucide="ruler" class="w-3.5 h-3.5"></i>
                  <span>${isFootwearProduct(product) ? "Tabela de Calçados (13 ao 18)" : "Guia de Medidas (RN ao 18)"}</span>
                </button>
              </div>

              <p class="text-xs text-slate-500 mb-3">
                ${
                  isFootwearProduct(product)
                    ? `Numeração infantil disponível em estoque (${product.ageLabel || "Tam. 13 ao 18"}). Toque no número desejado:`
                    : `Grade disponível em estoque nesta opção (${product.ageLabel || "infantil"}). Toque no tamanho desejado:`
                }
              </p>

              <div class="grid ${isFootwearProduct(product) ? "grid-cols-6 sm:grid-cols-6" : "grid-cols-5 sm:grid-cols-8"} gap-2">
                ${(() => {
                  const baseGrid = isFootwearProduct(product) ? getShoeSizesList() : getClothingSizesList();
                  const extraSizes = [
                    ...(Array.isArray(product.sizes) ? product.sizes : []),
                    ...(Array.isArray(product.allSizes) ? product.allSizes : [])
                  ];
                  const mergedGrid = sortSizesInOfficialOrder([...new Set([...baseGrid, ...extraSizes])]);
                  return mergedGrid
                    .map((sz) => {
                      const isAvailable = product.sizes && product.sizes.includes(sz);
                      const isSelected = AppState.activeProduct.selectedSize === sz;
                      return `
                        <button
                          ${isAvailable ? `onclick="selectProductSize('${sz}')"` : "disabled"}
                          aria-label="Tamanho ${sz} ${isAvailable ? "disponível" : "indisponível nesta cor"}"
                          class="size-pill rounded-xl border-2 font-heading font-bold text-xs sm:text-sm flex items-center justify-center cursor-pointer ${
                            isSelected
                              ? "selected"
                              : isAvailable
                              ? "bg-white border-slate-200 text-slate-800 hover:border-orange-300"
                              : "border-slate-200 text-slate-300 opacity-40 cursor-not-allowed line-through"
                          }">
                          ${sz}
                        </button>
                      `;
                    })
                    .join("");
                })()}
              </div>
            </div>

            <!-- Quantidade e Estoque -->
            <div class="flex flex-wrap items-center gap-4 mb-6">
              <div class="flex items-center border-2 border-slate-200 rounded-xl bg-white">
                <button onclick="changeProductQuantity(-1)" aria-label="Diminuir quantidade" class="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-700 hover:text-[#C84B00] font-bold text-base cursor-pointer">-</button>
                <span class="w-10 text-center font-heading font-bold text-sm text-slate-900">${AppState.activeProduct.quantity}</span>
                <button onclick="changeProductQuantity(1)" aria-label="Aumentar quantidade" class="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-700 hover:text-[#C84B00] font-bold text-base cursor-pointer">+</button>
              </div>
              <div class="text-xs text-emerald-700 font-semibold flex items-center gap-1.5">
                <span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>Disponível na loja física e para envio imediato!</span>
              </div>
            </div>

            <!-- Botões Principais de Conversão (Sacola + WhatsApp Direto Formatado) -->
            <div class="flex flex-col sm:flex-row gap-3 mb-6">
              <button onclick="addActiveProductToCart()"
                class="flex-1 py-4 px-6 rounded-2xl bg-[#C84B00] hover:bg-[#AD3F00] text-white font-heading font-bold text-sm sm:text-base shadow-lg shadow-orange-500/25 flex items-center justify-center gap-2.5 transition transform hover:-translate-y-0.5 cursor-pointer">
                <i data-lucide="shopping-bag" class="w-5 h-5"></i>
                <span>Adicionar à Sacola</span>
              </button>

              <button onclick="buyActiveProductViaWhatsApp()"
                class="flex-1 py-4 px-6 rounded-2xl bg-[#25D366] hover:bg-[#1DA851] text-white font-heading font-bold text-sm sm:text-base shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2.5 transition transform hover:-translate-y-0.5 cursor-pointer">
                <i data-lucide="message-circle" class="w-5 h-5"></i>
                <span>Comprar direto pelo WhatsApp</span>
              </button>
            </div>

            <!-- Diferenciais Rápidos na Página de Produto -->
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-4 border-t border-slate-100 text-xs text-slate-600">
              <div class="flex items-center gap-2 bg-slate-50 p-2.5 rounded-xl">
                <i data-lucide="truck" class="w-4 h-4 text-[#2B6EB5] shrink-0"></i>
                <span>Enviamos para <strong>todo o Brasil</strong> com rastreio</span>
              </div>
              <div class="flex items-center gap-2 bg-slate-50 p-2.5 rounded-xl">
                <i data-lucide="map-pin" class="w-4 h-4 text-[#C84B00] shrink-0"></i>
                <span>Retire Grátis: <strong>Rua 09, nº 865 - Santa Fé do Sul</strong></span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Abas de Descrição Detalhada, Composição do Tecido e Instruções de Lavagem -->
      <div class="mt-10 pt-8 border-t border-slate-200">
        <div class="flex flex-wrap gap-2 border-b border-slate-200 pb-3 mb-6">
          <button onclick="setProductDetailTab('descricao')"
            class="px-4 py-2.5 rounded-xl font-heading font-bold text-xs sm:text-sm transition cursor-pointer ${
              AppState.activeProduct.activeTab === "descricao"
                ? "bg-[#2B6EB5] text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }">
            Descrição & Detalhes
          </button>
          <button onclick="setProductDetailTab('tecido')"
            class="px-4 py-2.5 rounded-xl font-heading font-bold text-xs sm:text-sm transition cursor-pointer ${
              AppState.activeProduct.activeTab === "tecido"
                ? "bg-[#2B6EB5] text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }">
            Tecido & Composição
          </button>
          <button onclick="setProductDetailTab('lavagem')"
            class="px-4 py-2.5 rounded-xl font-heading font-bold text-xs sm:text-sm transition cursor-pointer ${
              AppState.activeProduct.activeTab === "lavagem"
                ? "bg-[#2B6EB5] text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }">
            Instruções de Lavagem
          </button>
        </div>

        <div class="bg-[#FAF8F5] rounded-2xl p-5 sm:p-7 border border-slate-200/70">
          ${
            AppState.activeProduct.activeTab === "descricao"
              ? `
              <h3 class="font-heading font-bold text-lg text-slate-900 mb-2">Sobre a peça: ${product.name}</h3>
              <p class="text-slate-700 text-sm sm:text-base leading-relaxed mb-4">${product.description}</p>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4 pt-4 border-t border-slate-200/70 text-xs sm:text-sm">
                <div><strong class="text-slate-900">Código:</strong> ${product.sku || product.id}</div>
                <div><strong class="text-slate-900">Gênero:</strong> ${product.gender}</div>
                <div><strong class="text-slate-900">Grade disponível:</strong> ${(product.sizes || []).join(", ")}</div>
              </div>
            `
              : AppState.activeProduct.activeTab === "tecido"
              ? `
              <h3 class="font-heading font-bold text-lg text-slate-900 mb-2">Qualidade do Tecido e Composição</h3>
              <p class="text-slate-700 text-sm sm:text-base leading-relaxed mb-3">${
                product.fabric || "Tecido selecionado 100% pensado no conforto térmico e liberdade de movimentos da criança."
              }</p>
              <p class="text-xs text-slate-500">
                Todas as peças da Happy Kids Moda Infantil passam por curadoria rigorosa de acabamento, costuras macias e toque gentil na pele infantil.
              </p>
            `
              : `
              <h3 class="font-heading font-bold text-lg text-slate-900 mb-3">Cuidados e Instruções de Lavagem</h3>
              <ul class="space-y-2 text-sm text-slate-700">
                ${(
                  product.washing || [
                    "Lavar com cores similares e sabão neutro",
                    "Não utilizar alvejante à base de cloro",
                    "Secar preferencialmente à sombra"
                  ]
                )
                  .map(
                    (item) => `
                  <li class="flex items-center gap-2.5">
                    <span class="w-5 h-5 rounded-full bg-sky-100 text-[#2B6EB5] flex items-center justify-center text-xs font-bold">✓</span>
                    <span>${item}</span>
                  </li>
                `
                  )
                  .join("")}
              </ul>
            `
          }
        </div>
      </div>
    </div>

    <!-- Produtos Relacionados -->
    ${
      related.length > 0
        ? `
      <div class="mt-8">
        <h2 class="font-heading text-xl sm:text-2xl font-extrabold text-slate-900 mb-5">
          Combine o Look / Veja Também
        </h2>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          ${related.map((p) => createProductCardHTML(p)).join("")}
        </div>
      </div>
    `
        : ""
    }
  `;

  refreshIcons();
}

function handleImageZoomMove(event) {
  const box = document.getElementById("product-zoom-box");
  const img = document.getElementById("product-main-image");
  if (!box || !img) return;

  const rect = box.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * 100;
  const y = ((event.clientY - rect.top) / rect.height) * 100;

  box.classList.add("zoomed");
  img.style.transformOrigin = `${x}% ${y}%`;
}

function handleImageZoomLeave() {
  const box = document.getElementById("product-zoom-box");
  const img = document.getElementById("product-main-image");
  if (!box || !img) return;

  box.classList.remove("zoomed");
  img.style.transformOrigin = "center center";
}

function openLightbox(imageUrl, caption) {
  const modal = document.getElementById("lightbox-modal");
  const img = document.getElementById("lightbox-image");
  const cap = document.getElementById("lightbox-caption");
  if (!modal || !img) return;

  img.src = imageUrl;
  if (cap) cap.textContent = caption || "";
  modal.classList.remove("hidden");
}

function closeLightbox() {
  const modal = document.getElementById("lightbox-modal");
  if (modal) modal.classList.add("hidden");
}

function buyActiveProductViaWhatsApp() {
  const product = AppState.products.find((p) => p.id === AppState.activeProduct.id) || AppState.allProducts.find((p) => p.id === AppState.activeProduct.id);
  if (!product) return;

  const size = AppState.activeProduct.selectedSize || (product.sizes && product.sizes[0]) || "Único";
  const qty = AppState.activeProduct.quantity || 1;
  const total = product.price * qty;
  const variants = getProductVariants(product);
  const color = (product.color && String(product.color).trim()) || getProductColorOrVariant(product, variants);
  const hasValidColor = color && color !== "Padrão" && color !== "padrao" && color !== "Única" && color !== "unica";

  const message =
    `Olá, *${STORE_CONFIG.name}*!\n` +
    `Quero comprar este produto que vi no site:\n\n` +
    `- *Produto:* ${product.name}\n` +
    `- *Código:* ${product.sku || product.id}\n` +
    (hasValidColor ? `- *Cor / Estampa:* ${color}\n` : "") +
    `- *Tamanho Escolhido:* ${size}\n` +
    `- *Quantidade:* ${qty} un.\n` +
    `- *Valor Unitário:* ${formatCurrency(product.price)} (${formatCurrency(total)} no total)\n\n` +
    `Podem me confirmar a disponibilidade para envio/retirada?`;

  trackVercelEvent("buy_now_whatsapp", {
    product: product.name,
    sku: product.sku || product.id,
    color: hasValidColor ? color : "Padrão",
    size: size,
    price: Number(product.price)
  });
  trackVercelEvent("checkout_whatsapp", {
    itemsCount: AppState.cart.length,
    subtotal: total
  });
  openStoreWhatsApp(message);
  const colorMsg = hasValidColor ? `Cor: ${color} - ` : "";
  showToast(`Redirecionando para o WhatsApp da Happy Kids (${colorMsg}Tam: ${size})!`, "success");
}

/* ==========================================================================
   10. Sacola de Compras (Carrinho) e Favoritos
   ========================================================================== */

function triggerTactilePulse(selector) {
  document.querySelectorAll(selector).forEach((el) => {
    el.classList.remove("hk-tactile-pop");
    void el.offsetWidth;
    el.classList.add("hk-tactile-pop");
  });
}

function addActiveProductToCart() {
  const product = AppState.products.find((p) => p.id === AppState.activeProduct.id) || AppState.allProducts.find((p) => p.id === AppState.activeProduct.id);
  if (!product) return;

  const size = AppState.activeProduct.selectedSize || (product.sizes && product.sizes[0]) || "U";
  const qty = AppState.activeProduct.quantity || 1;
  const variants = getProductVariants(product);
  const detectedColor = (product.color && String(product.color).trim()) || getProductColorOrVariant(product, variants);
  const color = (detectedColor && detectedColor !== "Padrão" && detectedColor !== "padrao" && detectedColor !== "Única" && detectedColor !== "unica") ? detectedColor : "Única";

  const existingIndex = AppState.cart.findIndex(
    (item) => item.productId === product.id && item.size === size && (item.color || "Única") === color
  );

  if (existingIndex >= 0) {
    AppState.cart[existingIndex].quantity += qty;
  } else {
    AppState.cart.push({
      productId: product.id,
      name: product.name,
      price: Number(product.price),
      image: product.images && product.images[0] ? product.images[0] : "",
      size: size,
      color: color,
      quantity: qty,
      sku: product.sku || product.id
    });
  }

  saveCartToStorage();
  triggerTactilePulse(".cart-count-badge");
  trackVercelEvent("add_to_cart", {
    product: product.name,
    sku: product.sku || product.id,
    color: color,
    size: size,
    quantity: qty,
    price: Number(product.price)
  });
  renderCartDrawer();
  openCartDrawer();
  const colorBadge = color && color !== "Única" ? `${color} - ` : "";
  showToast(`"${product.name}" (${colorBadge}Tam. ${size}) adicionado à sacola!`, "success");
}

function updateCartItemQty(index, delta) {
  if (!AppState.cart[index]) return;
  AppState.cart[index].quantity += delta;
  if (AppState.cart[index].quantity <= 0) {
    AppState.cart.splice(index, 1);
  }
  saveCartToStorage();
  renderCartDrawer();
}

function removeCartItem(index) {
  AppState.cart.splice(index, 1);
  saveCartToStorage();
  renderCartDrawer();
}

function clearCart() {
  AppState.cart = [];
  saveCartToStorage();
  renderCartDrawer();
}

function openCartDrawer() {
  renderCartDrawer();
  const drawer = document.getElementById("cart-drawer");
  if (drawer) drawer.classList.remove("hidden");
}

function closeCartDrawer() {
  const drawer = document.getElementById("cart-drawer");
  if (drawer) drawer.classList.add("hidden");
}

function renderCartDrawer() {
  const listEl = document.getElementById("cart-items-list");
  const footerEl = document.getElementById("cart-drawer-footer");
  if (!listEl || !footerEl) return;

  if (AppState.cart.length === 0) {
    listEl.innerHTML = `
      <div class="text-center py-14 px-4">
        <div class="w-16 h-16 rounded-full bg-orange-50 text-[#C84B00] flex items-center justify-center mx-auto mb-4">
          <i data-lucide="shopping-bag" class="w-8 h-8"></i>
        </div>
        <h4 class="font-heading font-bold text-slate-800 text-lg mb-1">Sua sacola está vazia</h4>
        <p class="text-slate-500 text-xs sm:text-sm mb-6">
          Escolha looks lindos no catálogo e adicione à sua sacola!
        </p>
        <button onclick="closeCartDrawer(); navigateTo('catalog');"
          class="px-5 py-2.5 rounded-xl bg-[#C84B00] text-white font-heading font-bold text-sm cursor-pointer">
          Explorar Catálogo
        </button>
      </div>
    `;
    footerEl.innerHTML = "";
    refreshIcons();
    return;
  }

  let subtotal = 0;
  listEl.innerHTML = AppState.cart
    .map((item, idx) => {
      const liveProduct = (AppState.allProducts && AppState.allProducts.find((p) => p.id === item.productId)) ||
                          (AppState.products && AppState.products.find((p) => p.id === item.productId));
      const currentPrice = liveProduct && liveProduct.price !== undefined ? Number(liveProduct.price) : Number(item.price);
      const currentName = (liveProduct && liveProduct.name) || item.name;
      const currentSku = (liveProduct && (liveProduct.sku || liveProduct.id)) || item.sku || "";
      const currentColor = (liveProduct && liveProduct.color && String(liveProduct.color).trim()) || item.color;
      const currentImage = (liveProduct && liveProduct.images && liveProduct.images[0]) || item.image || "assets/produtos/prod-001.jpg";

      const itemTotal = currentPrice * item.quantity;
      subtotal += itemTotal;
      const showColor = currentColor && currentColor !== "Padrão" && currentColor !== "padrao" && currentColor !== "Única" && currentColor !== "unica";

      return `
        <div class="flex gap-3.5 p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
          <img src="${currentImage}" alt="${currentName}" class="w-18 h-20 rounded-xl object-contain shrink-0 bg-white p-1 border border-slate-100" />
          <div class="flex-1 min-w-0">
            <h4 class="font-heading font-bold text-slate-800 text-xs sm:text-sm line-clamp-1">${currentName}</h4>
            <p class="text-xs text-slate-500 mt-0.5">
              Tamanho: <strong class="text-[#C84B00]">${item.size}</strong>
              ${showColor ? ` • Cor: <strong class="text-slate-700">${currentColor}</strong>` : ""}
              ${currentSku ? ` • <span class="text-slate-400 font-mono text-[11px]">${currentSku}</span>` : ""}
            </p>
            <p class="font-heading font-extrabold text-slate-900 text-sm mt-1">${formatCurrency(itemTotal)}</p>
            
            <div class="flex items-center justify-between mt-2">
              <div class="inline-flex items-center border border-slate-200 rounded-xl bg-white">
                <button onclick="updateCartItemQty(${idx}, -1)" aria-label="Diminuir quantidade" class="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-sm font-bold text-slate-700 hover:text-[#C84B00] cursor-pointer">-</button>
                <span class="px-2.5 text-xs font-bold text-slate-900">${item.quantity}</span>
                <button onclick="updateCartItemQty(${idx}, 1)" aria-label="Aumentar quantidade" class="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-sm font-bold text-slate-700 hover:text-[#C84B00] cursor-pointer">+</button>
              </div>
              <button onclick="removeCartItem(${idx})" aria-label="Remover item da sacola" class="min-h-[44px] px-2.5 rounded-xl text-xs text-rose-600 hover:bg-rose-50 font-medium flex items-center gap-1 transition cursor-pointer">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                <span>Remover</span>
              </button>
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  const deliveryOptionEl = document.querySelector('input[name="cart-delivery-mode"]:checked');
  const deliveryMode = deliveryOptionEl ? deliveryOptionEl.value : "retirada";

  footerEl.innerHTML = `
    <div class="space-y-3 border-t border-slate-200 pt-4">
      <div class="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1.5">
        <p class="font-heading font-bold text-slate-700">Modalidade de Entrega:</p>
        <label class="flex items-center gap-2 cursor-pointer">
          <input type="radio" name="cart-delivery-mode" value="envio" ${deliveryMode === "envio" ? "checked" : ""} class="accent-[#C84B00]" />
          <span>Envio para meu endereço (Correios / Transportadora)</span>
        </label>
        <label class="flex items-center gap-2 cursor-pointer">
          <input type="radio" name="cart-delivery-mode" value="retirada" ${deliveryMode !== "envio" ? "checked" : ""} class="accent-[#C84B00]" />
          <span>Retirar Grátis na Loja (Santa Fé do Sul - SP)</span>
        </label>
      </div>

      <div class="flex items-center justify-between text-sm">
        <span class="text-slate-600">Total do Pedido:</span>
        <div class="text-right">
          <p class="font-heading text-xl font-extrabold text-slate-900">${formatCurrency(subtotal)}</p>
          <p class="text-[11px] text-emerald-700 font-semibold">${calculatePixPrice(subtotal)} no PIX ou ${calculateInstallment(subtotal)}</p>
        </div>
      </div>

      <button onclick="checkoutCartViaWhatsApp()"
        class="w-full py-3.5 px-5 rounded-2xl bg-[#25D366] hover:bg-[#1DA851] text-white font-heading font-bold text-sm shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 transition cursor-pointer">
        <i data-lucide="message-circle" class="w-5 h-5"></i>
        <span>Finalizar Pedido pelo WhatsApp</span>
      </button>

      <button onclick="clearCart()" class="w-full text-center text-xs text-slate-400 hover:text-rose-500 py-1 cursor-pointer">
        Esvaziar Sacola
      </button>
    </div>
  `;

  refreshIcons();
}

function checkoutCartViaWhatsApp() {
  if (AppState.cart.length === 0) return;

  const deliveryOptionEl = document.querySelector('input[name="cart-delivery-mode"]:checked');
  const deliveryText =
    deliveryOptionEl && deliveryOptionEl.value === "envio"
      ? "Envio pelos Correios / Transportadora"
      : "Retirada na Loja Física (Rua 09, nº 865 - Santa Fé do Sul)";

  let subtotal = 0;
  const itemsLines = AppState.cart
    .map((item, i) => {
      const liveProduct = (AppState.allProducts && AppState.allProducts.find((p) => p.id === item.productId)) ||
                          (AppState.products && AppState.products.find((p) => p.id === item.productId));
      const currentPrice = liveProduct && liveProduct.price !== undefined ? Number(liveProduct.price) : Number(item.price);
      const currentName = (liveProduct && liveProduct.name) || item.name;
      const currentSku = (liveProduct && (liveProduct.sku || liveProduct.id)) || item.sku || "";
      const currentColor = (liveProduct && liveProduct.color && String(liveProduct.color).trim()) || item.color;

      const lineTotal = currentPrice * item.quantity;
      subtotal += lineTotal;
      const showColor = currentColor && currentColor !== "Padrão" && currentColor !== "padrao" && currentColor !== "Única" && currentColor !== "unica";
      const colorPart = showColor ? ` | Cor: *${currentColor}*` : "";
      return `${i + 1}. *${currentName}* (${currentSku})${colorPart} | Tam: *${item.size}* | Qtd: ${item.quantity} | ${formatCurrency(lineTotal)}`;
    })
    .join("\n");

  const message =
    `Olá, *${STORE_CONFIG.name}*!\n` +
    `Montei minha sacola no site e gostaria de finalizar meu pedido:\n\n` +
    `${itemsLines}\n\n` +
    `- *Subtotal:* ${formatCurrency(subtotal)}\n` +
    `- *Opção no PIX (5% OFF):* ${calculatePixPrice(subtotal)}\n` +
    `- *Parcelamento:* até ${calculateInstallment(subtotal)}\n` +
    `- *Entrega:* ${deliveryText}\n\n` +
    `Aguardo retorno para combinarmos o pagamento!`;

  trackVercelEvent("checkout_whatsapp", {
    itemsCount: AppState.cart.length,
    subtotal: subtotal
  });
  openStoreWhatsApp(message);
}

function toggleFavorite(productId) {
  const idx = AppState.favorites.indexOf(productId);
  if (idx >= 0) {
    AppState.favorites.splice(idx, 1);
    showToast("Item removido dos seus Favoritos.", "info");
  } else {
    AppState.favorites.push(productId);
    showToast("Salvo na sua lista de Favoritos!", "success");
  }
  saveFavoritesToStorage();
  triggerTactilePulse(".fav-count-badge");
  trackVercelEvent("toggle_favorite", {
    productId: productId,
    action: idx >= 0 ? "removed" : "added"
  });
  if (AppState.currentView === "home") renderHomeProducts();
  if (AppState.currentView === "catalog") renderCatalogView();
}

function openFavoritesDrawer() {
  renderFavoritesDrawer();
  const el = document.getElementById("favorites-drawer");
  if (el) el.classList.remove("hidden");
}

function closeFavoritesDrawer() {
  const el = document.getElementById("favorites-drawer");
  if (el) el.classList.add("hidden");
}

function renderFavoritesDrawer() {
  const listEl = document.getElementById("favorites-items-list");
  if (!listEl) return;

  const favProducts = AppState.products.filter((p) => AppState.favorites.includes(p.id));

  if (favProducts.length === 0) {
    listEl.innerHTML = `
      <div class="text-center py-14 px-4">
        <div class="w-16 h-16 rounded-full bg-rose-50 text-rose-500 flex items-center justify-center mx-auto mb-4">
          <i data-lucide="heart" class="w-8 h-8"></i>
        </div>
        <h4 class="font-heading font-bold text-slate-800 text-lg mb-1">Sua lista de desejos está vazia</h4>
        <p class="text-slate-500 text-xs sm:text-sm mb-6">
          Toque no coração nos produtos que você mais gostar para guardar aqui!
        </p>
      </div>
    `;
    refreshIcons();
    return;
  }

  listEl.innerHTML = favProducts
    .map(
      (p) => `
      <div class="flex items-center gap-3.5 p-3 rounded-2xl bg-slate-50 border border-slate-200">
        <img src="${p.images && p.images[0] ? p.images[0] : ""}" alt="${p.name}" class="w-16 h-16 rounded-xl object-contain bg-white shrink-0" />
        <div class="flex-1 min-w-0">
          <h4 class="font-heading font-bold text-slate-800 text-xs sm:text-sm line-clamp-1">${p.name}</h4>
          <p class="text-xs text-[#C84B00] font-bold mt-0.5">${formatCurrency(p.price)}</p>
          <div class="flex items-center gap-2 mt-2">
            <button onclick="closeFavoritesDrawer(); openProductDetail('${p.id}');"
              class="text-xs font-bold text-[#2B6EB5] hover:underline cursor-pointer">
              Ver Produto
            </button>
            <span class="text-slate-300">•</span>
            <button onclick="toggleFavorite('${p.id}'); renderFavoritesDrawer();"
              class="text-xs text-rose-500 hover:underline cursor-pointer">
              Remover
            </button>
          </div>
        </div>
      </div>
    `
    )
    .join("");

  refreshIcons();
}

function updateHeaderBadges() {
  const totalCartItems = AppState.cart.reduce((acc, item) => acc + item.quantity, 0);
  const cartBadges = document.querySelectorAll(".cart-count-badge");
  cartBadges.forEach((b) => {
    b.textContent = totalCartItems;
    b.classList.toggle("hidden", totalCartItems === 0);
  });

  const favCount = AppState.favorites.length;
  const favBadges = document.querySelectorAll(".fav-count-badge");
  favBadges.forEach((b) => {
    b.textContent = favCount;
    b.classList.toggle("hidden", favCount === 0);
  });
}

/* ==========================================================================
   11. Painel Administrativo / CMS do Lojista c/ Sincronização em Nuvem
   ========================================================================== */

function renderAdminView() {
  const totalActive = AppState.products.length;
  const totalSoldOut = AppState.allProducts.filter((p) => p.isSoldOut).length;
  const featuredCount = AppState.products.filter((p) => p.featured).length;
  const avgPrice =
    totalActive > 0
      ? AppState.products.reduce((acc, p) => acc + Number(p.price || 0), 0) / totalActive
      : 0;

  const kpiTotal = document.getElementById("admin-kpi-total");
  const kpiSoldOut = document.getElementById("admin-kpi-soldout");
  const kpiFeatured = document.getElementById("admin-kpi-featured");
  const kpiAvg = document.getElementById("admin-kpi-avg");

  if (kpiTotal) kpiTotal.textContent = totalActive;
  if (kpiSoldOut) kpiSoldOut.textContent = totalSoldOut;
  if (kpiFeatured) kpiFeatured.textContent = featuredCount;
  if (kpiAvg) kpiAvg.textContent = formatCurrency(avgPrice);

  renderCategoryOptionsUI();
  renderBrandOptionsUI();

  const adminCatSelect = document.getElementById("admin-prod-category");
  const currentlyChecked = Array.from(document.querySelectorAll('input[name="admin-size-item"]:checked')).map((cb) => cb.value);
  renderAdminSizesCheckboxes(adminCatSelect ? adminCatSelect.value : "", currentlyChecked);

  renderAdminHeroBannersManager();
  renderQuickCodeManager();
  renderAdminProductsTable();
  renderAdminAnalytics();
  if (AppState.admin.isAuthenticated && !AppState.admin.analytics.loading) {
    const ageMs = Date.now() - (AppState.admin.analytics.lastFetchedAt || 0);
    if (!AppState.admin.analytics.data || ageMs > 60000) {
      fetchAdminAnalytics(false);
    }
  }
}

function setAdminAnalyticsChartMode(mode) {
  AppState.admin.analytics.chartMode = mode === "hours" ? "hours" : "days";
  const btnDays = document.getElementById("admin-analytics-mode-days");
  const btnHours = document.getElementById("admin-analytics-mode-hours");
  if (btnDays && btnHours) {
    const activeCls = "px-3 py-1.5 rounded-lg bg-white text-slate-900 shadow-2xs transition cursor-pointer";
    const idleCls = "px-3 py-1.5 rounded-lg text-slate-600 hover:text-slate-900 transition cursor-pointer";
    btnDays.className = AppState.admin.analytics.chartMode === "days" ? activeCls : idleCls;
    btnHours.className = AppState.admin.analytics.chartMode === "hours" ? activeCls : idleCls;
  }
  renderAdminAnalytics();
}

async function fetchAdminAnalytics(forceRefresh = false) {
  if (!AppState.admin.isAuthenticated) return;
  if (AppState.admin.analytics.loading) return;
  if (!forceRefresh && AppState.admin.analytics.data && Date.now() - AppState.admin.analytics.lastFetchedAt < 45000) {
    renderAdminAnalytics();
    return;
  }

  AppState.admin.analytics.loading = true;
  AppState.admin.analytics.error = null;
  renderAdminAnalytics();

  try {
    if (window.location.protocol === "file:") {
      throw new Error("A leitura do Vercel Analytics funciona apenas no site publicado (https://happykidssfs.com.br).");
    }

    const res = await fetch(`/api/analytics?t=${Date.now()}`, {
      method: "GET",
      headers: {
        "x-admin-password": STORE_CONFIG.adminPassword || "210845"
      },
      cache: "no-store"
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok || !payload || !payload.ok) {
      throw new Error((payload && (payload.error || payload.detail)) || "Não foi possível carregar as visitas agora.");
    }

    AppState.admin.analytics.data = payload;
    AppState.admin.analytics.lastFetchedAt = Date.now();
    AppState.admin.analytics.error = null;
  } catch (err) {
    AppState.admin.analytics.error = (err && err.message) || "Erro ao consultar Vercel Analytics.";
  } finally {
    AppState.admin.analytics.loading = false;
    renderAdminAnalytics();
  }
}

function renderAdminAnalytics() {
  const { loading, error, data, chartMode } = AppState.admin.analytics;
  const updatedLabel = document.getElementById("admin-analytics-updated-label");
  const todayVisitorsEl = document.getElementById("admin-analytics-today-visitors");
  const todayViewsEl = document.getElementById("admin-analytics-today-views");
  const todayDeltaEl = document.getElementById("admin-analytics-today-delta");
  const yestVisitorsEl = document.getElementById("admin-analytics-yesterday-visitors");
  const yestViewsEl = document.getElementById("admin-analytics-yesterday-views");
  const d7VisitorsEl = document.getElementById("admin-analytics-7d-visitors");
  const d7ViewsEl = document.getElementById("admin-analytics-7d-views");
  const d30VisitorsEl = document.getElementById("admin-analytics-30d-visitors");
  const devicesEl = document.getElementById("admin-analytics-devices-summary");
  const chartEl = document.getElementById("admin-analytics-chart-container");

  if (!updatedLabel || !chartEl) return;

  if (loading && !data) {
    updatedLabel.textContent = "Consultando movimentação real no Vercel Analytics...";
    chartEl.innerHTML = `<div class="py-6 text-center text-xs text-slate-500">Carregando dados de visitação de hoje e dos últimos 7 dias...</div>`;
    return;
  }

  if (error && !data) {
    updatedLabel.textContent = "Aguardando conexão com o Vercel Analytics";
    chartEl.innerHTML = `
      <div class="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
        <span>${error}</span>
        <button type="button" onclick="fetchAdminAnalytics(true)" class="px-3 py-1 rounded-lg bg-amber-600 text-white font-heading font-bold cursor-pointer">
          Tentar novamente
        </button>
      </div>
    `;
    return;
  }

  if (!data) return;

  const todayV = Number(data.today && data.today.visitors) || 0;
  const todayPv = Number(data.today && data.today.pageviews) || 0;
  const yestV = Number(data.yesterday && data.yesterday.visitors) || 0;
  const yestPv = Number(data.yesterday && data.yesterday.pageviews) || 0;
  const d7V = Number(data.last7Days && data.last7Days.visitors) || 0;
  const d7Pv = Number(data.last7Days && data.last7Days.pageviews) || 0;
  const d30V = Number(data.last30Days && data.last30Days.visitors) || 0;

  if (todayVisitorsEl) todayVisitorsEl.textContent = todayV.toLocaleString("pt-BR");
  if (todayViewsEl) todayViewsEl.textContent = `${todayPv.toLocaleString("pt-BR")} ${todayPv === 1 ? "visualização hoje" : "visualizações hoje"}`;
  if (yestVisitorsEl) yestVisitorsEl.textContent = yestV.toLocaleString("pt-BR");
  if (yestViewsEl) yestViewsEl.textContent = `${yestPv.toLocaleString("pt-BR")} ${yestPv === 1 ? "visualização" : "visualizações"}`;
  if (d7VisitorsEl) d7VisitorsEl.textContent = d7V.toLocaleString("pt-BR");
  if (d7ViewsEl) d7ViewsEl.textContent = `${d7Pv.toLocaleString("pt-BR")} ${d7Pv === 1 ? "visualização" : "visualizações"}`;
  if (d30VisitorsEl) d30VisitorsEl.textContent = d30V.toLocaleString("pt-BR");

  if (todayDeltaEl) {
    if (yestV === 0 && todayV > 0) {
      todayDeltaEl.className = "text-[11px] font-heading font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800";
      todayDeltaEl.textContent = "Em alta";
    } else if (todayV > yestV) {
      const diff = todayV - yestV;
      todayDeltaEl.className = "text-[11px] font-heading font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800";
      todayDeltaEl.textContent = `+${diff} vs ontem`;
    } else if (todayV === yestV) {
      todayDeltaEl.className = "text-[11px] font-heading font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700";
      todayDeltaEl.textContent = "Igual a ontem";
    } else {
      todayDeltaEl.className = "text-[11px] font-heading font-bold px-2 py-0.5 rounded-full bg-blue-50 text-[#2B6EB5]";
      todayDeltaEl.textContent = "Dia em andamento";
    }
  }

  if (devicesEl && data.devices7d) {
    const mob = Number(data.devices7d.mobile) || 0;
    const desk = Number(data.devices7d.desktop) || 0;
    devicesEl.textContent = `7 dias: ${mob} celular • ${desk} PC`;
  }

  if (data.updatedAt) {
    const dt = new Date(data.updatedAt);
    const timeStr = isNaN(dt.getTime())
      ? ""
      : dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    updatedLabel.textContent = `${loading ? "Atualizando..." : `Atualizado às ${timeStr}`} (horário de Brasília)`;
  }

  // Renderização das barras (Últimos 7 dias ou Hoje por hora)
  const rawSeries =
    chartMode === "hours"
      ? (Array.isArray(data.today && data.today.hourly) ? data.today.hourly : [])
      : (Array.isArray(data.dailySeries) ? data.dailySeries.slice(-7) : []);

  if (rawSeries.length === 0) {
    chartEl.innerHTML = `<p class="text-xs text-slate-500 py-3">Ainda não há registros detalhados para o período selecionado.</p>`;
    return;
  }

  const maxVisitors = Math.max(1, ...rawSeries.map((r) => Number(r.visitors || 0)));
  const barsHTML = rawSeries
    .map((item) => {
      const v = Number(item.visitors || 0);
      const pv = Number(item.pageviews || 0);
      const pct = Math.max(v > 0 ? 12 : 4, Math.round((v / maxVisitors) * 100));
      let label = item.hour || "";
      if (!label && item.date) {
        const parts = String(item.date).split("-");
        label = parts.length === 3 ? `${parts[2]}/${parts[1]}` : item.date;
      }
      const isTodayBar = chartMode === "days" && item.date && data.today && item.date === data.today.date;
      return `
        <div class="flex-1 min-w-[26px] flex flex-col items-center gap-1 group" title="${label}: ${v} pessoas (${pv} visualizações)">
          <span class="text-[11px] font-heading font-bold ${v > 0 ? "text-slate-800" : "text-slate-400"}">${v}</span>
          <div class="w-full h-20 flex items-end justify-center px-0.5">
            <div style="height: ${pct}%"
              class="w-full max-w-[34px] rounded-t-lg transition-all ${
                isTodayBar
                  ? "bg-[#C84B00]"
                  : v > 0
                  ? "bg-[#2B6EB5]/80 group-hover:bg-[#2B6EB5]"
                  : "bg-slate-200"
              }"></div>
          </div>
          <span class="text-[10px] font-semibold ${isTodayBar ? "text-[#C84B00] font-bold" : "text-slate-500"}">${label}</span>
        </div>
      `;
    })
    .join("");

  chartEl.innerHTML = `
    <div class="flex items-center justify-between gap-2 mb-3">
      <p class="text-xs font-heading font-bold text-slate-700">
        ${chartMode === "hours" ? "Movimentação de hoje por horário (pessoas/hora)" : "Pessoas por dia nos últimos 7 dias"}
      </p>
      <span class="text-[11px] text-slate-500">${chartMode === "days" ? "Laranja = hoje" : "Fuso: Brasília"}</span>
    </div>
    <div class="flex items-end gap-1.5 sm:gap-2 overflow-x-auto pb-1">
      ${barsHTML}
    </div>
  `;
}

function renderAdminSizesCheckboxes(categoryVal, selectedSizesArr) {
  const sizesCheckContainer = document.getElementById("admin-sizes-checkboxes");
  if (!sizesCheckContainer) return;

  const isShoe = isFootwearCategory(categoryVal);
  const baseSizes = isShoe ? getShoeSizesList() : getClothingSizesList();
  const selected = Array.isArray(selectedSizesArr)
    ? selectedSizesArr.map(String)
    : Array.from(document.querySelectorAll('input[name="admin-size-item"]:checked')).map((cb) => String(cb.value));

  const mergedSizes = sortSizesInOfficialOrder([...new Set([...baseSizes, ...selected.filter((s) => baseSizes.includes(s) || ALL_SIZES.includes(s))])]);
  // Se estiver na categoria Calçados e não houver tamanhos extras fora de 13..18 explicitamente passados na edição, mostra apenas 13..18 (ou roupas RN..18)
  const finalGrid = Array.isArray(selectedSizesArr) && selectedSizesArr.length > 0
    ? sortSizesInOfficialOrder([...new Set([...baseSizes, ...selectedSizesArr.map(String)])])
    : baseSizes;

  sizesCheckContainer.className = isShoe
    ? "grid grid-cols-6 sm:grid-cols-6 gap-2"
    : "grid grid-cols-5 sm:grid-cols-8 gap-2";

  sizesCheckContainer.innerHTML = finalGrid
    .map((sz) => {
      const isChecked = selected.includes(String(sz));
      return `
        <label class="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:border-[#C84B00] cursor-pointer select-none text-xs font-heading font-bold text-slate-700 has-[:checked]:bg-orange-50 has-[:checked]:border-[#C84B00] has-[:checked]:text-[#C84B00]">
          <input type="checkbox" name="admin-size-item" value="${sz}" ${isChecked ? "checked" : ""} class="accent-[#C84B00] w-3.5 h-3.5" />
          <span>${sz}</span>
        </label>
      `;
    })
    .join("");

  const hintEl = document.getElementById("admin-sizes-mode-hint");
  if (hintEl) {
    if (isShoe) {
      hintEl.className = "text-[11px] text-[#C84B00] mb-2 font-bold";
      hintEl.textContent = "👟 Grade de Calçados Infantis ativa: selecione as numerações disponíveis (13 ao 18).";
    } else {
      hintEl.className = "text-[11px] text-slate-500 mb-2 font-medium";
      hintEl.textContent = "👕 Grade de Roupas ativa: selecione os tamanhos disponíveis (RN ao 18).";
    }
  }
}

function handleAdminCategoryChange(categoryVal) {
  const currentlyChecked = Array.from(document.querySelectorAll('input[name="admin-size-item"]:checked')).map((cb) => cb.value);
  const isShoe = isFootwearCategory(categoryVal);
  const validBase = isShoe ? getShoeSizesList() : getClothingSizesList();
  const filteredChecked = currentlyChecked.filter((sz) => validBase.includes(sz));
  renderAdminSizesCheckboxes(categoryVal, filteredChecked);

  if (isShoe && !AppState.admin.editingId) {
    const ageSelect = document.getElementById("admin-prod-age-group");
    if (ageSelect && ageSelect.value === "4-a-10") {
      ageSelect.value = "bebe";
    }
  }
}

function toggleAdminHeroBannerBox(forceState) {
  const box = document.getElementById("admin-hero-banner-box");
  if (!box) return;
  const shouldOpen = typeof forceState === "boolean" ? forceState : box.classList.contains("hidden");
  if (shouldOpen) {
    box.classList.remove("hidden");
    renderAdminHeroBannersManager();
    refreshIcons();
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } else {
    box.classList.add("hidden");
  }
}

function updateAdminBannerPreview(src) {
  const previewImg = document.getElementById("admin-banner-preview");
  const placeholder = document.getElementById("admin-banner-placeholder");
  if (!previewImg || !placeholder) return;

  if (src && src.trim() !== "") {
    previewImg.src = src;
    previewImg.classList.remove("hidden");
    placeholder.classList.add("hidden");
  } else {
    previewImg.src = "";
    previewImg.classList.add("hidden");
    placeholder.classList.remove("hidden");
  }
}

function handleAdminBannerImageUpload(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function (e) {
    const img = new Image();
    img.onload = async function () {
      const canvas = document.createElement("canvas");
      const maxDim = 1200;
      let width = img.width;
      let height = img.height;

      if (width > height && width > maxDim) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else if (height > maxDim) {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);

      AppState.admin.uploadedBannerDataUrl = dataUrl;
      const urlInput = document.getElementById("admin-banner-image-url");
      if (urlInput) urlInput.value = dataUrl;
      updateAdminBannerPreview(dataUrl);

      showToast("Otimizando foto da coleção na nuvem...", "info");
      const uploadPromise = uploadImageToCloudStorage(dataUrl);
      AppState.admin.pendingBannerUploadPromise = uploadPromise;
      const cloudImageUrl = await uploadPromise;
      if (AppState.admin.pendingBannerUploadPromise === uploadPromise) {
        AppState.admin.pendingBannerUploadPromise = null;
      }
      if (cloudImageUrl) {
        AppState.admin.uploadedBannerDataUrl = cloudImageUrl;
        if (urlInput) urlInput.value = cloudImageUrl;
        updateAdminBannerPreview(cloudImageUrl);
        showToast("Foto da coleção pronta! Clique em 'Adicionar Foto ao Banner do Topo'.", "success");
      } else {
        showToast("Foto carregada! Clique em 'Adicionar Foto ao Banner do Topo'.", "success");
      }
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

async function addHeroBannerFromAdmin() {
  const urlInput = document.getElementById("admin-banner-image-url");
  const badgeInput = document.getElementById("admin-banner-badge");
  const tagInput = document.getElementById("admin-banner-tag");
  const titleInput = document.getElementById("admin-banner-title");

  let imageUrl = (urlInput && urlInput.value.trim()) || AppState.admin.uploadedBannerDataUrl || "";
  if (!imageUrl) {
    showToast("Escolha uma foto do celular/computador ou cole o link da imagem primeiro.", "warning");
    return;
  }

  if (imageUrl.startsWith("data:image/")) {
    showToast("Finalizando envio da foto do banner para a nuvem...", "info");
    if (AppState.admin.pendingBannerUploadPromise) {
      const pendingUrl = await AppState.admin.pendingBannerUploadPromise;
      if (pendingUrl) {
        imageUrl = pendingUrl;
      }
    }
    if (imageUrl.startsWith("data:image/")) {
      const uploadedUrl = await uploadImageToCloudStorage(imageUrl);
      if (uploadedUrl) {
        imageUrl = uploadedUrl;
      }
    }
  }

  if (!Array.isArray(CloudDB.state.heroBanners)) {
    CloudDB.state.heroBanners = HERO_SLIDES.map((s) => ({ ...s }));
  }

  const baseSlide = HERO_SLIDES[0];
  const bgClasses = [
    "from-[#FFF5EC] via-[#FFF9F2] to-[#EBF4FF]",
    "from-[#EBF4FF] via-[#F5FAFF] to-[#FDF0F6]",
    "from-[#FDF0F6] via-[#FFF8FA] to-[#FEFBEA]"
  ];
  const bgClass = bgClasses[CloudDB.state.heroBanners.length % bgClasses.length];

  const newBanner = {
    id: "banner-" + Date.now(),
    badge: (badgeInput && badgeInput.value.trim()) || baseSlide.badge,
    title: (titleInput && titleInput.value.trim()) || baseSlide.title,
    subtitle: baseSlide.subtitle,
    ctaPrimary: "Ver Catálogo Completo",
    ctaSecondary: "Chamar no WhatsApp",
    filterPreset: { gender: "todos", ageGroup: "todos", category: "todos" },
    bgClass,
    accentColor: "#C84B00",
    image: imageUrl,
    floatingTag: (tagInput && tagInput.value.trim()) || "Coleção Oficial Happy Kids",
    floatingPrice: "Parcelamento em até 10x Sem Juros"
  };

  CloudDB.state.heroBanners.unshift(newBanner);
  AppState.heroSlideIndex = 0;
  AppState.admin.uploadedBannerDataUrl = "";

  if (urlInput) urlInput.value = "";
  if (badgeInput) badgeInput.value = "";
  if (tagInput) tagInput.value = "";
  if (titleInput) titleInput.value = "";
  updateAdminBannerPreview("");

  renderHeroSlide();
  renderAdminHeroBannersManager();
  showToast("Nova foto de coleção adicionada ao Banner do Topo!", "success");
  syncCloudDatabase("Adicionou foto de colecao ao banner do topo");
}

function removeHeroBannerFromAdmin(bannerId) {
  if (!Array.isArray(CloudDB.state.heroBanners)) {
    CloudDB.state.heroBanners = HERO_SLIDES.map((s) => ({ ...s }));
  }

  CloudDB.state.heroBanners = CloudDB.state.heroBanners.filter((b) => String(b.id) !== String(bannerId));
  AppState.heroSlideIndex = 0;

  renderHeroSlide();
  renderAdminHeroBannersManager();
  showToast("Foto removida do carrossel do topo.", "info");
  syncCloudDatabase("Removeu foto do banner do topo");
}

function restoreDefaultHeroBanners() {
  CloudDB.state.heroBanners = null;
  AppState.heroSlideIndex = 0;
  renderHeroSlide();
  renderAdminHeroBannersManager();
  showToast("Banners padrão restaurados com sucesso!", "success");
  syncCloudDatabase("Restaurou banners padrao do topo");
}

function renderAdminHeroBannersManager() {
  const listEl = document.getElementById("admin-hero-banners-list");
  const countEl = document.getElementById("admin-banner-count");
  if (!listEl) return;

  const slides = getActiveHeroSlides();
  if (countEl) countEl.textContent = slides.length;

  if (slides.length === 0) {
    listEl.innerHTML = `
      <div class="col-span-full p-6 rounded-2xl bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-500">
        Nenhuma foto ativa no banner no momento. Use o formulário ao lado para enviar as fotos de coleção da loja!
      </div>
    `;
    return;
  }

  listEl.innerHTML = slides
    .map(
      (s, idx) => `
      <div class="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
        <div class="w-16 h-16 rounded-xl bg-white border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
          <img src="${s.image}" alt="Banner ${idx + 1}" class="w-full h-full object-contain" />
        </div>
        <div class="flex-1 min-w-0">
          <span class="inline-block px-2 py-0.5 rounded bg-sky-100 text-[#2B6EB5] font-heading font-bold text-[10px] mb-0.5">
            Slide ${idx + 1} • ${s.floatingTag || "Coleção"}
          </span>
          <p class="font-heading font-bold text-slate-800 text-xs line-clamp-1">${s.title || "Coleção Happy Kids"}</p>
          <button type="button" onclick="removeHeroBannerFromAdmin('${s.id}')"
            class="mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white font-heading font-bold text-[11px] transition cursor-pointer">
            <i data-lucide="trash-2" class="w-3 h-3"></i>
            <span>Remover Foto</span>
          </button>
        </div>
      </div>
    `
    )
    .join("");

  refreshIcons();
}

function toggleAdminNewCategoryBox(forceState) {
  const box = document.getElementById("admin-new-category-box");
  if (!box) return;
  const shouldOpen = typeof forceState === "boolean" ? forceState : box.classList.contains("hidden");
  if (shouldOpen) {
    box.classList.remove("hidden");
    renderCategoryOptionsUI();
    refreshIcons();
    const input = document.getElementById("admin-new-category-input");
    if (input) {
      setTimeout(() => input.focus(), 50);
    }
  } else {
    box.classList.add("hidden");
  }
}

function addCustomCategoryFromAdmin() {
  const input = document.getElementById("admin-new-category-input");
  if (!input) return;

  const rawName = input.value.trim();
  if (!rawName) {
    showToast("Digite o nome da nova categoria para adicionar.", "warning");
    input.focus();
    return;
  }

  // Formata com a primeira letra maiúscula
  const cleanName = rawName.charAt(0).toUpperCase() + rawName.slice(1);

  if (!Array.isArray(CloudDB.state.customCategories)) {
    CloudDB.state.customCategories = [];
  }

  const allExisting = getAllCategories();
  const alreadyExists = allExisting.some((c) => c.value.toLowerCase() === cleanName.toLowerCase());

  if (!alreadyExists) {
    CloudDB.state.customCategories.push(cleanName);
  }

  input.value = "";
  renderCategoryOptionsUI();

  const adminSelect = document.getElementById("admin-prod-category");
  if (adminSelect) {
    const matched = getAllCategories().find((c) => c.value.toLowerCase() === cleanName.toLowerCase());
    adminSelect.value = matched ? matched.value : cleanName;
    handleAdminCategoryChange(adminSelect.value);
  }

  showToast(`Categoria "${cleanName}" adicionada e selecionada!`, "success");
  syncCloudDatabase(`Adicionou categoria ${cleanName}`);
}

function removeCustomCategoryFromAdmin(catName) {
  if (!Array.isArray(CloudDB.state.customCategories)) return;
  CloudDB.state.customCategories = CloudDB.state.customCategories.filter(
    (c) => String(c).toLowerCase() !== String(catName).toLowerCase()
  );
  renderCategoryOptionsUI();
  showToast(`Categoria "${catName}" removida.`, "info");
  syncCloudDatabase(`Removeu categoria ${catName}`);
}

function toggleAdminNewBrandBox(forceState) {
  const box = document.getElementById("admin-new-brand-box");
  if (!box) return;
  const shouldOpen = typeof forceState === "boolean" ? forceState : box.classList.contains("hidden");
  if (shouldOpen) {
    box.classList.remove("hidden");
    renderBrandOptionsUI();
    refreshIcons();
    const input = document.getElementById("admin-new-brand-input");
    if (input) {
      setTimeout(() => input.focus(), 50);
    }
  } else {
    box.classList.add("hidden");
  }
}

function addCustomBrandFromAdmin() {
  const input = document.getElementById("admin-new-brand-input");
  if (!input) return;

  const rawName = input.value.trim();
  if (!rawName) {
    showToast("Digite o nome da nova marca para adicionar.", "warning");
    input.focus();
    return;
  }

  const cleanName = rawName.charAt(0).toUpperCase() + rawName.slice(1);

  if (!Array.isArray(CloudDB.state.customBrands)) {
    CloudDB.state.customBrands = [];
  }

  const allExisting = getAllBrands();
  const alreadyExists = allExisting.some((b) => b.value.toLowerCase() === cleanName.toLowerCase());

  if (!alreadyExists) {
    CloudDB.state.customBrands.push(cleanName);
  }

  input.value = "";
  renderBrandOptionsUI();

  const adminBrandSelect = document.getElementById("admin-prod-brand");
  if (adminBrandSelect) {
    const matched = getAllBrands().find((b) => b.value.toLowerCase() === cleanName.toLowerCase());
    adminBrandSelect.value = matched ? matched.value : cleanName;
  }

  showToast(`Marca "${cleanName}" adicionada e selecionada!`, "success");
  syncCloudDatabase(`Adicionou marca ${cleanName}`);
}

function removeCustomBrandFromAdmin(brandName) {
  if (!Array.isArray(CloudDB.state.customBrands)) return;
  CloudDB.state.customBrands = CloudDB.state.customBrands.filter(
    (b) => String(b).toLowerCase() !== String(brandName).toLowerCase()
  );
  renderBrandOptionsUI();
  showToast(`Marca "${brandName}" removida.`, "info");
  syncCloudDatabase(`Removeu marca ${brandName}`);
}

function selectAdminSizePreset(preset) {
  const catSelect = document.getElementById("admin-prod-category");
  if (preset === "calcados") {
    if (catSelect && !isFootwearCategory(catSelect.value)) {
      const shoeOpt = Array.from(catSelect.options).find((o) => isFootwearCategory(o.value));
      if (shoeOpt) {
        catSelect.value = shoeOpt.value;
      }
    }
    const shoeSizes = getShoeSizesList();
    renderAdminSizesCheckboxes(catSelect ? catSelect.value : "Calçados", shoeSizes);
    const ageSelect = document.getElementById("admin-prod-age-group");
    if (ageSelect && !AppState.admin.editingId && ageSelect.value === "4-a-10") {
      ageSelect.value = "bebe";
    }
    return;
  }

  if (["bebe", "1-3", "4-10", "12-18", "12-16", "juvenil"].includes(preset) && catSelect && isFootwearCategory(catSelect.value)) {
    const nonShoeOpt = Array.from(catSelect.options).find((o) => !isFootwearCategory(o.value) && o.value !== "");
    if (nonShoeOpt) {
      catSelect.value = nonShoeOpt.value;
    }
    renderAdminSizesCheckboxes(catSelect ? catSelect.value : "", []);
  }

  const checkboxes = document.querySelectorAll('input[name="admin-size-item"]');
  checkboxes.forEach((cb) => {
    const val = cb.value;
    if (preset === "all") cb.checked = true;
    else if (preset === "none") cb.checked = false;
    else if (preset === "bebe") cb.checked = ["RN", "P", "M", "G"].includes(val);
    else if (preset === "1-3") cb.checked = ["1", "2", "3"].includes(val);
    else if (preset === "4-10") cb.checked = ["4", "6", "8", "10"].includes(val);
    else if (preset === "12-18" || preset === "12-16" || preset === "juvenil") cb.checked = ["12", "14", "16", "18"].includes(val);
  });
}

async function uploadImageToCloudStorage(dataUrl) {
  return enqueueGitHubWrite(async () => {
    try {
      if (!CloudDB.unlockedToken) {
        CloudDB.unlockedToken = unlockCloudWriteToken(STORE_CONFIG.adminPassword || "210845");
      }
      const base64Content = dataUrl && dataUrl.includes(",") ? dataUrl.split(",")[1] : "";
      if (!base64Content || !CloudDB.unlockedToken) return null;

      const apiBase =
        STORE_CONFIG.cloudUploadsApiBaseUrl ||
        "https://api.github.com/repos/felipesfs7/happy-kids-moda-infantil/contents/assets/uploads";
      const cdnBase =
        STORE_CONFIG.cloudUploadsCdnBaseUrl ||
        "https://raw.githubusercontent.com/felipesfs7/happy-kids-moda-infantil/main/assets/uploads";

      for (let attempt = 0; attempt < 2; attempt++) {
        const fileName = `hk-${Date.now()}-${Math.floor(100 + Math.random() * 899)}.jpg`;
        const res = await fetch(`${apiBase}/${fileName}`, {
          method: "PUT",
          headers: {
            Authorization: `token ${CloudDB.unlockedToken}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            message: `Upload de foto do produto: ${fileName}`,
            content: base64Content,
            branch: "main"
          })
        });

        if (res.ok) {
          return `${cdnBase}/${fileName}`;
        }
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 500));
        }
      }
    } catch (err) {
      console.warn("Fallback local para imagem:", err);
    }
    return null;
  });
}

function handleAdminImageUpload(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function (e) {
    const img = new Image();
    img.onload = async function () {
      const canvas = document.createElement("canvas");
      const maxDim = 800;
      let width = img.width;
      let height = img.height;

      if (width > height && width > maxDim) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else if (height > maxDim) {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.82);

      AppState.admin.uploadedImageDataUrl = dataUrl;
      const urlInput = document.getElementById("admin-prod-image-url");
      if (urlInput) urlInput.value = dataUrl;
      updateAdminImagePreview(dataUrl);

      showToast("Otimizando e salvando foto na nuvem...", "info");
      const uploadPromise = uploadImageToCloudStorage(dataUrl);
      AppState.admin.pendingImageUploadPromise = uploadPromise;
      const cloudImageUrl = await uploadPromise;
      if (AppState.admin.pendingImageUploadPromise === uploadPromise) {
        AppState.admin.pendingImageUploadPromise = null;
      }
      if (cloudImageUrl) {
        AppState.admin.uploadedImageDataUrl = cloudImageUrl;
        if (urlInput) urlInput.value = cloudImageUrl;
        updateAdminImagePreview(cloudImageUrl);
        showToast("Foto enviada e otimizada na nuvem com sucesso!", "success");
      } else {
        showToast("Foto carregada com sucesso!", "success");
      }
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function updateAdminImagePreview(src) {
  const previewImg = document.getElementById("admin-image-preview");
  const placeholder = document.getElementById("admin-image-placeholder");
  if (!previewImg || !placeholder) return;

  if (src && src.trim() !== "") {
    previewImg.src = src;
    previewImg.classList.remove("hidden");
    placeholder.classList.add("hidden");
  } else {
    previewImg.src = "";
    previewImg.classList.add("hidden");
    placeholder.classList.remove("hidden");
  }
}

function toggleAdminPromoBox(checked) {
  const box = document.getElementById("admin-promo-fields-box");
  const chk = document.getElementById("admin-prod-is-promo");
  if (chk) chk.checked = Boolean(checked);
  if (!box) return;

  if (checked) {
    box.classList.remove("hidden");
    const normalPriceInput = document.getElementById("admin-prod-price");
    const oldPriceInput = document.getElementById("admin-prod-old-price");
    if (normalPriceInput && normalPriceInput.value && oldPriceInput && !oldPriceInput.value) {
      oldPriceInput.value = normalPriceInput.value;
    }
  } else {
    box.classList.add("hidden");
    const badge = document.getElementById("admin-promo-calc-badge");
    if (badge) badge.classList.add("hidden");
  }
  updateAdminPromoCalc();
}

function updateAdminPromoCalc() {
  const chk = document.getElementById("admin-prod-is-promo");
  const badge = document.getElementById("admin-promo-calc-badge");
  const calcText = document.getElementById("admin-promo-calc-text");
  const ecoText = document.getElementById("admin-promo-economy-text");
  if (!badge) return;

  if (!chk || !chk.checked) {
    badge.classList.add("hidden");
    return;
  }

  const normalPrice = parseFloat(document.getElementById("admin-prod-price").value) || 0;
  const oldPrice = parseFloat(document.getElementById("admin-prod-old-price").value) || normalPrice;
  const promoPrice = parseFloat(document.getElementById("admin-prod-promo-price").value) || 0;

  if (oldPrice > 0 && promoPrice > 0 && oldPrice !== promoPrice) {
    const high = Math.max(oldPrice, promoPrice);
    const low = Math.min(oldPrice, promoPrice);
    const pct = Math.round(((high - low) / high) * 100);
    const economy = high - low;

    badge.classList.remove("hidden");
    if (calcText) calcText.textContent = `🔥 -${pct}% OFF (De: ${formatCurrency(high)} por ${formatCurrency(low)})`;
    if (ecoText) ecoText.textContent = `Economia de ${formatCurrency(economy)} para o cliente`;
  } else {
    badge.classList.add("hidden");
  }
}

async function handleAdminFormSubmit(event) {
  event.preventDefault();

  const name = document.getElementById("admin-prod-name").value.trim();
  const normalPrice = parseFloat(document.getElementById("admin-prod-price").value);
  const isPromo = document.getElementById("admin-prod-is-promo") ? document.getElementById("admin-prod-is-promo").checked : false;
  const oldPriceRaw = document.getElementById("admin-prod-old-price") ? document.getElementById("admin-prod-old-price").value : "";
  const promoPriceRaw = document.getElementById("admin-prod-promo-price") ? document.getElementById("admin-prod-promo-price").value : "";

  let price = normalPrice;
  let oldPrice = null;
  let onSale = false;

  if (isPromo) {
    const pNormal = normalPrice;
    const pOld = oldPriceRaw ? parseFloat(oldPriceRaw) : pNormal;
    const pPromo = promoPriceRaw ? parseFloat(promoPriceRaw) : NaN;

    if (!isNaN(pPromo) && pPromo > 0) {
      const candidates = [pNormal, pOld, pPromo].filter((n) => !isNaN(n) && n > 0);
      const higher = Math.max(...candidates);
      const lower = Math.min(...candidates);
      if (higher > lower) {
        oldPrice = higher;
        price = lower;
        onSale = true;
      } else {
        price = pPromo;
        oldPrice = null;
        onSale = false;
      }
    } else if (!isNaN(pOld) && pOld > 0 && pOld !== pNormal) {
      oldPrice = Math.max(pNormal, pOld);
      price = Math.min(pNormal, pOld);
      onSale = true;
    }
  } else {
    // Promoção desmarcada na edição
    price = normalPrice;
    oldPrice = null;
    onSale = false;
  }

  const gender = document.getElementById("admin-prod-gender").value;
  const category = document.getElementById("admin-prod-category").value;
  const brandEl = document.getElementById("admin-prod-brand");
  const brand = brandEl ? brandEl.value.trim() : "";
  const seasonEl = document.getElementById("admin-prod-season");
  const season = seasonEl ? seasonEl.value : "Verão";
  const ageGroup = document.getElementById("admin-prod-age-group").value;
  const badge = document.getElementById("admin-prod-badge").value.trim();
  const featured = document.getElementById("admin-prod-featured").checked;
  const imageUrl = document.getElementById("admin-prod-image-url").value.trim();
  const description = document.getElementById("admin-prod-description").value.trim();
  const fabric = document.getElementById("admin-prod-fabric").value.trim();
  const colorInput = document.getElementById("admin-prod-color");
  const color = colorInput ? colorInput.value.trim() : "";

  const rawSelectedSizes = Array.from(document.querySelectorAll('input[name="admin-size-item"]:checked')).map(
    (cb) => cb.value
  );
  const selectedSizes = sortSizesInOfficialOrder(rawSelectedSizes);

  if (!name || isNaN(price) || price <= 0) {
    showToast("Por favor, preencha o nome e um preço válido.", "warning");
    return;
  }

  if (!category) {
    showToast("Adicione uma categoria clicando em '+ Categoria' antes de publicar.", "warning");
    toggleAdminNewCategoryBox(true);
    return;
  }

  if (!brand) {
    showToast("Adicione uma marca clicando em '+ Marca' antes de publicar.", "warning");
    toggleAdminNewBrandBox(true);
    return;
  }

  if (selectedSizes.length === 0) {
    showToast("Selecione pelo menos um tamanho disponível (do RN ao 18).", "warning");
    return;
  }

  const ageObj = AGE_GROUPS.find((g) => g.id === ageGroup);
  const ageLabel =
    selectedSizes.length === 1
      ? `Tam. ${selectedSizes[0]}`
      : `Tam. ${selectedSizes[0]} ao ${selectedSizes[selectedSizes.length - 1]}`;

  let finalImage =
    imageUrl ||
    AppState.admin.uploadedImageDataUrl ||
    "assets/produtos/prod-001.jpg";

  if (finalImage.startsWith("data:image/")) {
    showToast("Finalizando envio da foto para a nuvem...", "info");
    if (AppState.admin.pendingImageUploadPromise) {
      const pendingUrl = await AppState.admin.pendingImageUploadPromise;
      if (pendingUrl) {
        finalImage = pendingUrl;
      }
    }
    if (finalImage.startsWith("data:image/")) {
      const uploadedUrl = await uploadImageToCloudStorage(finalImage);
      if (uploadedUrl) {
        finalImage = uploadedUrl;
      }
    }
  }

  if (AppState.admin.editingId) {
    const prodId = AppState.admin.editingId;
    const existing = AppState.allProducts.find((p) => p.id === prodId);
    if (existing) {
      const customCodeInput = document.getElementById("admin-prod-sku");
      const rawCustomCode = customCodeInput ? customCodeInput.value.trim() : "";
      const updatedSku = rawCustomCode
        ? rawCustomCode.toUpperCase().startsWith("CÓD")
          ? rawCustomCode
          : `CÓD. ${rawCustomCode}`
        : existing.sku;

      const updatedImages = [finalImage, ...(existing.images ? existing.images.slice(1) : [])];
      const overridePayload = {
        sku: updatedSku,
        name,
        color: color ? color.trim() : null,
        price,
        oldPrice: oldPrice || null,
        onSale,
        gender,
        category,
        brand,
        season,
        ageGroup,
        ageLabel: ageLabel || (ageObj ? ageObj.shortLabel : "RN ao 18"),
        sizes: selectedSizes,
        registeredSizes: selectedSizes,
        badge: badge || "Destaque",
        featured,
        images: updatedImages,
        description:
          description ||
          "Peça confeccionada com carinho, conforto e alta durabilidade para acompanhar a criança em todos os momentos.",
        fabric: fabric || "Algodão Premium macio e respirável."
      };

      // Se a peça estava esgotada e agora recebeu tamanhos na edição, reativa automaticamente
      CloudDB.state.soldOutIds = (CloudDB.state.soldOutIds || []).filter((id) => id !== prodId);

      // Se for produto customizado, atualiza direto em customProducts e limpa qualquer override antigo de tamanhos
      const customIdx = CloudDB.state.customProducts.findIndex((c) => c.id === prodId);
      if (customIdx >= 0) {
        CloudDB.state.customProducts[customIdx] = {
          ...CloudDB.state.customProducts[customIdx],
          ...overridePayload
        };
        delete CloudDB.state.productOverrides[prodId];
      } else {
        CloudDB.state.productOverrides[prodId] = overridePayload;
      }

      showToast(`Produto "${name}" atualizado na nuvem!`, "success");
      resetAdminForm();
      syncCloudDatabase(`Editou produto ${updatedSku || prodId}`);
    }
  } else {
    const newId = "hk-custom-" + Date.now().toString().slice(-6);
    const customCodeInput = document.getElementById("admin-prod-sku");
    const rawCustomCode = customCodeInput ? customCodeInput.value.trim() : "";
    const newSku = rawCustomCode
      ? rawCustomCode.toUpperCase().startsWith("CÓD")
        ? rawCustomCode
        : `CÓD. ${rawCustomCode}`
      : `CÓD. ${Math.floor(21900 + Math.random() * 900)}`;

    const newProduct = {
      id: newId,
      sku: newSku,
      name,
      color: color ? color.trim() : null,
      price,
      oldPrice: oldPrice || null,
      onSale,
      gender,
      category,
      brand,
      season,
      ageGroup,
      ageLabel,
      sizes: selectedSizes,
      registeredSizes: selectedSizes,
      badge: badge || "Novo",
      featured,
      images: [finalImage],
      description:
        description ||
        "Peça especial da coleção Happy Kids Moda Infantil, unindo conforto, liberdade de movimento e muito estilo.",
      fabric: fabric || "Tecido selecionado de toque macio e alta durabilidade.",
      washing: [
        "Lavar com cores similares e sabão neutro",
        "Não utilizar alvejantes com cloro",
        "Secar à sombra"
      ],
      createdAt: new Date().toISOString().split("T")[0]
    };

    CloudDB.state.customProducts.unshift(newProduct);
    showToast(`Novo produto "${name}" (${newSku}) publicado na nuvem!`, "success");
    resetAdminForm();
    syncCloudDatabase(`Cadastrou novo produto ${newSku}`);
  }
}

function editProductInAdmin(productId) {
  const product = AppState.allProducts.find((p) => p.id === productId);
  if (!product) return;

  AppState.admin.editingId = product.id;

  document.getElementById("admin-form-title").textContent = `Editando: ${product.name}`;
  document.getElementById("admin-submit-btn-text").textContent = "Salvar Alterações na Nuvem";
  document.getElementById("admin-cancel-edit-btn").classList.remove("hidden");

  renderCategoryOptionsUI();
  renderBrandOptionsUI();

  document.getElementById("admin-prod-name").value = product.name || "";
  const skuInput = document.getElementById("admin-prod-sku");
  if (skuInput) skuInput.value = (product.sku || "").replace(/^CÓD\.\s*/i, "");
  const colorInput = document.getElementById("admin-prod-color");
  if (colorInput) {
    const rawCol = (product.color && String(product.color).trim()) || getProductColorOrVariant(product);
    colorInput.value = (rawCol && rawCol !== "Padrão" && rawCol !== "padrao" && rawCol !== "Única" && rawCol !== "unica") ? rawCol : "";
  }

  const isOnSale = isProductOnSale(product);
  const chkPromo = document.getElementById("admin-prod-is-promo");
  if (chkPromo) chkPromo.checked = isOnSale;

  const normalInput = document.getElementById("admin-prod-price");
  const oldPriceInput = document.getElementById("admin-prod-old-price");
  const promoPriceInput = document.getElementById("admin-prod-promo-price");

  if (isOnSale) {
    const high = Math.max(Number(product.oldPrice || product.price), Number(product.price));
    const low = Math.min(Number(product.oldPrice || product.price), Number(product.price));
    if (normalInput) normalInput.value = high;
    if (oldPriceInput) oldPriceInput.value = high;
    if (promoPriceInput) promoPriceInput.value = low;
    toggleAdminPromoBox(true);
  } else {
    if (normalInput) normalInput.value = product.price || "";
    if (oldPriceInput) oldPriceInput.value = "";
    if (promoPriceInput) promoPriceInput.value = "";
    toggleAdminPromoBox(false);
  }
  updateAdminPromoCalc();

  document.getElementById("admin-prod-gender").value = product.gender || "Feminino";

  const catSelect = document.getElementById("admin-prod-category");
  if (catSelect) {
    if (product.category && !Array.from(catSelect.options).some((o) => o.value === product.category)) {
      const opt = document.createElement("option");
      opt.value = product.category;
      opt.textContent = product.category;
      catSelect.appendChild(opt);
    }
    catSelect.value = product.category || "";
  }

  const brandSelect = document.getElementById("admin-prod-brand");
  if (brandSelect) {
    if (product.brand && !Array.from(brandSelect.options).some((o) => o.value === product.brand)) {
      const opt = document.createElement("option");
      opt.value = product.brand;
      opt.textContent = product.brand;
      brandSelect.appendChild(opt);
    }
    brandSelect.value = product.brand || "";
  }

  const seasonInput = document.getElementById("admin-prod-season");
  if (seasonInput) seasonInput.value = product.season || "Verão";
  document.getElementById("admin-prod-age-group").value = product.ageGroup || "4-a-10";
  document.getElementById("admin-prod-badge").value = product.badge || "";
  document.getElementById("admin-prod-featured").checked = Boolean(product.featured);

  const mainImg = product.images && product.images[0] ? product.images[0] : "";
  document.getElementById("admin-prod-image-url").value = mainImg;
  updateAdminImagePreview(mainImg);

  document.getElementById("admin-prod-description").value = product.description || "";
  document.getElementById("admin-prod-fabric").value = product.fabric || "";

  const availableSizes =
    product.sizes && product.sizes.length > 0
      ? product.sizes
      : (product.registeredSizes || product.allSizes || []);

  renderAdminSizesCheckboxes(product.category, availableSizes);

  const formCard = document.getElementById("admin-form-card");
  if (formCard) formCard.scrollIntoView({ behavior: "smooth", block: "start" });
}

function resetAdminForm() {
  AppState.admin.editingId = null;
  AppState.admin.uploadedImageDataUrl = "";
  AppState.admin.pendingImageUploadPromise = null;

  const form = document.getElementById("admin-product-form");
  if (form) form.reset();

  const colorInput = document.getElementById("admin-prod-color");
  if (colorInput) colorInput.value = "";

  toggleAdminPromoBox(false);
  const oldPriceInput = document.getElementById("admin-prod-old-price");
  if (oldPriceInput) oldPriceInput.value = "";
  const promoPriceInput = document.getElementById("admin-prod-promo-price");
  if (promoPriceInput) promoPriceInput.value = "";

  const title = document.getElementById("admin-form-title");
  if (title) title.textContent = "Cadastrar Novo Produto no Catálogo";

  const btnText = document.getElementById("admin-submit-btn-text");
  if (btnText) btnText.textContent = "Publicar Produto na Loja";

  const cancelBtn = document.getElementById("admin-cancel-edit-btn");
  if (cancelBtn) cancelBtn.classList.add("hidden");

  const catSelect = document.getElementById("admin-prod-category");
  renderAdminSizesCheckboxes(catSelect ? catSelect.value : "", []);

  updateAdminImagePreview("");
}

function deleteProductFromAdmin(productId) {
  // Em vez de apagar sem volta, alterna o status de Retirado/Vendido (ou reativa se já estava retirado)
  toggleProductSoldOut(productId);
}

function toggleProductFeaturedAdmin(productId) {
  const product = AppState.allProducts.find((p) => p.id === productId);
  if (!product) return;

  const nextFeatured = !product.featured;
  if (!CloudDB.state.productOverrides[productId]) {
    CloudDB.state.productOverrides[productId] = {};
  }
  CloudDB.state.productOverrides[productId].featured = nextFeatured;

  showToast(
    nextFeatured ? `"${product.name}" adicionado aos Destaques da Home!` : `"${product.name}" removido dos Destaques.`,
    "success"
  );
  syncCloudDatabase(`Alterou destaque de ${product.sku}`);
}

function restoreDefaultCatalog() {
  CloudDB.state.soldOutIds = [];
  CloudDB.state.updatedAt = new Date().toISOString();
  resetAdminForm();
  showToast("Todas as peças retiradas foram reativadas na vitrine!", "success");
  syncCloudDatabase("Reativou pecas no estoque");
}

function permanentlyDeleteProductFromAdmin(productId) {
  const product = AppState.allProducts.find((p) => p.id === productId);
  if (!product) return;

  CloudDB.state.customProducts = (CloudDB.state.customProducts || []).filter((c) => c.id !== productId);
  if (!CloudDB.state.deletedIds.includes(productId)) {
    CloudDB.state.deletedIds.push(productId);
  }
  CloudDB.state.soldOutIds = (CloudDB.state.soldOutIds || []).filter((id) => id !== productId);
  delete CloudDB.state.productOverrides[productId];

  showToast(`Produto "${product.name}" excluído permanentemente do catálogo.`, "info");
  syncCloudDatabase(`Excluiu produto ${product.sku || productId}`);
}

function renderAdminProductsTable() {
  const tbody = document.getElementById("admin-products-tbody");
  if (!tbody) return;

  const q = (AppState.admin.searchQuery || "").trim().toLowerCase();
  const seasonFilter = AppState.admin.filterSeason || "todos";
  const cat = AppState.admin.filterCategory || "todos";
  const brandFilter = AppState.admin.filterBrand || "todos";
  const stockFilter = AppState.admin.filterStockStatus || "todos";

  const filtered = AppState.allProducts.filter((p) => {
    if (seasonFilter !== "todos" && p.season !== seasonFilter) return false;
    if (cat !== "todos" && p.category !== cat) return false;
    if (brandFilter !== "todos" && p.brand !== brandFilter) return false;
    if (stockFilter === "ativos" && p.isSoldOut) return false;
    if (stockFilter === "vendidos" && !p.isSoldOut) return false;
    if (q) {
      const hay = `${p.name} ${p.sku || ""} ${p.category} ${p.brand || ""} ${p.season || ""} ${p.gender}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="py-10 text-center text-slate-500 text-sm">
          Nenhum produto encontrado com esses filtros no gerenciamento.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filtered
    .map((p) => {
      const img = p.images && p.images[0] ? p.images[0] : "";
      return `
        <tr class="border-b border-slate-100 transition ${
          p.isSoldOut ? "bg-rose-50/40 opacity-75" : "hover:bg-slate-50/80"
        }">
          <td class="py-3.5 px-4">
            <div class="flex items-center gap-3">
              <img src="${img}" alt="${p.name}" class="w-12 h-12 rounded-xl object-contain border border-slate-200 shrink-0 bg-white" />
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="px-2 py-0.5 rounded bg-slate-900 text-white font-heading font-bold text-[10px] font-mono">${p.sku || p.id}</span>
                  <span class="px-2 py-0.5 rounded bg-orange-100 text-[#C84B00] font-heading font-bold text-[10px]">Cor: ${p.color || getProductColorOrVariant(p)}</span>
                  ${
                    p.isSoldOut
                      ? `<span class="px-2 py-0.5 rounded bg-rose-600 text-white font-heading font-bold text-[10px]">RETIRADO / VENDIDO</span>`
                      : `<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-heading font-bold text-[10px]">EM ESTOQUE</span>`
                  }
                </div>
                <p class="font-heading font-bold text-slate-800 text-xs sm:text-sm line-clamp-1 mt-1">${p.name}</p>
              </div>
            </div>
          </td>
          <td class="py-3.5 px-4">
            <div class="flex flex-col items-start gap-1">
              <span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-50 text-[#2B6EB5]">${p.category}</span>
              <div class="flex flex-wrap items-center gap-1">
                ${
                  p.brand
                    ? `<span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-orange-50 text-[#C84B00]">${p.brand}</span>`
                    : ""
                }
                ${
                  p.season
                    ? `<span class="px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        p.season === "Inverno" ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-700"
                      }">${p.season === "Inverno" ? "❄️ Inverno" : "☀️ Verão"}</span>`
                    : ""
                }
              </div>
            </div>
          </td>
          <td class="py-3.5 px-4">
            <div class="flex flex-wrap gap-1 max-w-[190px]">
              ${((p.allSizes && p.allSizes.length > 0 ? p.allSizes : p.sizes) || [])
                .map((s) => {
                  const hasSize = p.sizes && p.sizes.includes(s) && !p.isSoldOut;
                  return `<button type="button" onclick="toggleSingleSizeStock('${p.id}', '${s}')" title="Clique para ativar/desativar o tamanho ${s}" class="px-1.5 py-0.5 text-[10px] font-bold rounded border transition cursor-pointer ${
                    hasSize
                      ? "bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-rose-50"
                      : "bg-slate-100 border-slate-200 text-slate-400 line-through hover:bg-emerald-50"
                  }">${s}</button>`;
                })
                .join("")}
            </div>
          </td>
          <td class="py-3.5 px-4">
            <p class="font-heading font-extrabold text-slate-900 text-sm">${formatCurrency(p.price)}</p>
          </td>
          <td class="py-3.5 px-4 text-center">
            <button onclick="toggleProductFeaturedAdmin('${p.id}')"
              title="Alternar Destaque na Home"
              class="p-2 rounded-xl border transition cursor-pointer ${
                p.featured
                  ? "bg-amber-50 border-amber-200 text-amber-500"
                  : "bg-white border-slate-200 text-slate-300 hover:text-amber-400"
              }">
              <i data-lucide="star" class="w-4 h-4 ${p.featured ? "fill-current" : ""}"></i>
            </button>
          </td>
          <td class="py-3.5 px-4 text-right">
            <div class="inline-flex items-center gap-1.5">
              <button onclick="editProductInAdmin('${p.id}')" title="Editar Preço / Tamanhos"
                class="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-[#2B6EB5] text-[#2B6EB5] hover:text-white font-heading font-bold text-xs flex items-center gap-1 transition cursor-pointer">
                <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
                <span>Editar</span>
              </button>
              ${
                p.isSoldOut
                  ? `
                  <button onclick="toggleProductSoldOut('${p.id}')" title="Reativar no Catálogo"
                    class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-heading font-bold text-xs flex items-center gap-1 transition cursor-pointer">
                    <i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i>
                    <span>Reativar</span>
                  </button>
                `
                  : `
                  <button onclick="toggleProductSoldOut('${p.id}')" title="Retirar do Catálogo (Peça Vendida)"
                    class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white font-heading font-bold text-xs flex items-center gap-1 transition cursor-pointer">
                    <i data-lucide="eye-off" class="w-3.5 h-3.5"></i>
                    <span>Retirar (Vendido)</span>
                  </button>
                `
              }
              <button onclick="permanentlyDeleteProductFromAdmin('${p.id}')" title="Excluir Produto Definitivamente"
                class="p-1.5 rounded-xl bg-slate-100 hover:bg-rose-600 text-slate-500 hover:text-white transition cursor-pointer">
                <i data-lucide="trash-2" class="w-4 h-4"></i>
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  refreshIcons();
}

/* ==========================================================================
   12. Modais, Menu Mobile, Guia de Tamanhos e Notificações (Toast)
   ========================================================================== */

function openMobileMenu() {
  const m = document.getElementById("mobile-menu-drawer");
  if (m) m.classList.remove("hidden");
}

function closeMobileMenu() {
  const m = document.getElementById("mobile-menu-drawer");
  if (m) m.classList.add("hidden");
}

function openSizeGuideModal() {
  const m = document.getElementById("size-guide-modal");
  if (m) m.classList.remove("hidden");
}

function closeSizeGuideModal() {
  const m = document.getElementById("size-guide-modal");
  if (m) m.classList.add("hidden");
}

function openMobileFiltersDrawer() {
  const sidebar = document.getElementById("catalog-filters-sidebar");
  if (sidebar) {
    sidebar.classList.remove("hidden");
    sidebar.classList.add("fixed", "inset-0", "z-50", "bg-white", "p-6", "overflow-y-auto");
  }
}

function closeMobileFiltersDrawer() {
  const sidebar = document.getElementById("catalog-filters-sidebar");
  if (sidebar) {
    sidebar.classList.add("hidden");
    sidebar.classList.remove("fixed", "inset-0", "z-50", "bg-white", "p-6", "overflow-y-auto");
  }
}

function showToast(message, type = "success") {
  const container = document.getElementById("toast-container");
  if (!container) return;

  const toast = document.createElement("div");
  const bgClass =
    type === "warning"
      ? "bg-amber-600 text-white"
      : type === "info"
      ? "bg-slate-800 text-white"
      : "bg-emerald-600 text-white";

  toast.className = `flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-xl font-heading font-semibold text-xs sm:text-sm ${bgClass} animate-fade-in`;
  toast.innerHTML = `
    <span class="w-2 h-2 rounded-full bg-white shrink-0"></span>
    <span>${message}</span>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transition = "opacity 0.3s ease";
    setTimeout(() => toast.remove(), 300);
  }, 3400);
}

function setupGlobalListeners() {
  const headerSearch = document.getElementById("header-search-input");
  if (headerSearch) {
    headerSearch.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        navigateWithFilter({ search: headerSearch.value });
      }
    });
  }

  const catalogSearch = document.getElementById("catalog-search-input");
  if (catalogSearch) {
    catalogSearch.addEventListener("input", (e) => {
      AppState.filters.search = e.target.value;
      renderCatalogView();
    });
  }

  const adminSearch = document.getElementById("admin-search-input");
  if (adminSearch) {
    adminSearch.addEventListener("input", (e) => {
      AppState.admin.searchQuery = e.target.value;
      renderAdminProductsTable();
    });
  }

  const adminSeasonFilter = document.getElementById("admin-filter-season");
  if (adminSeasonFilter) {
    adminSeasonFilter.addEventListener("change", (e) => {
      AppState.admin.filterSeason = e.target.value;
      renderAdminProductsTable();
    });
  }

  const adminCatFilter = document.getElementById("admin-filter-category");
  if (adminCatFilter) {
    adminCatFilter.addEventListener("change", (e) => {
      AppState.admin.filterCategory = e.target.value;
      renderAdminProductsTable();
    });
  }

  const adminBrandFilter = document.getElementById("admin-filter-brand");
  if (adminBrandFilter) {
    adminBrandFilter.addEventListener("change", (e) => {
      AppState.admin.filterBrand = e.target.value;
      renderAdminProductsTable();
    });
  }

  const adminStockFilter = document.getElementById("admin-filter-stock");
  if (adminStockFilter) {
    adminStockFilter.addEventListener("change", (e) => {
      AppState.admin.filterStockStatus = e.target.value;
      renderAdminProductsTable();
    });
  }

  const adminImgUrl = document.getElementById("admin-prod-image-url");
  if (adminImgUrl) {
    adminImgUrl.addEventListener("input", (e) => {
      updateAdminImagePreview(e.target.value);
    });
  }

  // Fechar modais e gavetas abertas ao pressionar a tecla Escape (Acessibilidade A11y)
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeLightbox();
      closeSizeGuideModal();
      closeCartDrawer();
      closeFavoritesDrawer();
      closeMobileMenu();
      closeMobileFiltersDrawer();
      if (typeof closeAdminPasswordModal === "function") {
        closeAdminPasswordModal();
      }
    } else if (e.key === "Tab") {
      // Focus Trap acessível para modais e gavetas ativas
      const activeDialog = document.querySelector(
        "#cart-drawer:not(.hidden), #favorites-drawer:not(.hidden), #mobile-menu-drawer:not(.hidden), #size-guide-modal:not(.hidden), #lightbox-modal:not(.hidden), #admin-auth-modal:not(.hidden)"
      );
      if (activeDialog) {
        const focusable = activeDialog.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
        if (focusable.length > 0) {
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    }
  });

  // Sincroniza automaticamente o estoque quando o cliente ou lojista volta para a aba do navegador
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      const now = Date.now();
      const last = CloudDB.lastSyncedAt ? new Date(CloudDB.lastSyncedAt).getTime() : 0;
      if (now - last > 20000) {
        fetchCloudDatabaseState();
      }
    }
  });

  // Inicia o Ticker Rotativo da Top Bar no mobile (Direção de Arte & Limpeza Visual)
  startMobileTopBarTicker();
}

let mobileTickerTimer = null;
function startMobileTopBarTicker() {
  const tickerEl = document.getElementById("mobile-topbar-ticker");
  if (!tickerEl) return;

  const announcements = [
    { icon: "truck", text: "Enviamos para <strong>todo o Brasil</strong>" },
    { icon: "credit-card", text: "Até <strong>10x sem juros</strong> ou <strong>5% OFF no PIX</strong>" },
    { icon: "sparkles", text: "Moda Infantil e Bebê do <strong>RN ao 18</strong>" },
    { icon: "map-pin", text: "Loja Física em <strong>Santa Fé do Sul - SP</strong>" }
  ];

  let currentIdx = 0;
  if (mobileTickerTimer) clearInterval(mobileTickerTimer);

  mobileTickerTimer = setInterval(() => {
    currentIdx = (currentIdx + 1) % announcements.length;
    const item = announcements[currentIdx];
    tickerEl.innerHTML = `
      <div class="ticker-slide flex items-center gap-1.5 font-medium animate-fade-in text-white/95">
        <i data-lucide="${item.icon}" class="w-3.5 h-3.5 text-[#FFE066] shrink-0"></i>
        <span>${item.text}</span>
      </div>
    `;
    refreshIcons();
  }, 3800);
}

function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === "function") {
    window.lucide.createIcons();
  }
}

document.addEventListener("DOMContentLoaded", initApp);
