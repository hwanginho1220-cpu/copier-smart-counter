/**
 * 스마트 부품 구매이력 매니저 (복사기 부품 / 컴퓨터 부품 / 거래명세서 AI 스캔)
 * - 전역 식별자 충돌 방지를 위해 IIFE 및 window.PurchaseManagerApp 네임스페이스 사용
 * - UI 기본 조작(탭 전환, 모달, 폼 이벤트)을 DOMContentLoaded 최상단에 우선 등록 및 try-catch 격리
 */
(function () {
  'use strict';

  var STORAGE_KEYS = {
    RECORDS: 'pm_purchase_records_v1',
    VENDORS: 'pm_frequent_vendors_v1',
    CATEGORIES: 'pm_custom_categories_v1',
    GEMINI_KEY: 'pm_gemini_api_key_v1',
    WORKSPACE: 'pm_cloud_workspace_v1',
    MY_COMPANY: 'pm_my_company_name_v1',
    HISTORY_VIEW_MODE: 'pm_history_view_mode_v1'
  };

  // ==================== IndexedDB 대용량 저장소 (브라우저 용량 초과 오류 원천 해결) ====================
  var IDB_NAME = 'PurchaseManagerLocalDB';
  var IDB_VERSION = 1;
  var IDB_STORE_RECORDS = 'records';
  var idbInstance = null;
  var idbAvailable = typeof window !== 'undefined' && !!window.indexedDB;

  function openLocalIdb() {
    if (!idbAvailable) return Promise.resolve(null);
    if (idbInstance) return Promise.resolve(idbInstance);
    return new Promise(function (resolve) {
      try {
        var req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = function (e) {
          var db = e.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE_RECORDS)) {
            db.createObjectStore(IDB_STORE_RECORDS, { keyPath: 'id' });
          }
        };
        req.onsuccess = function (e) {
          idbInstance = e.target.result;
          resolve(idbInstance);
        };
        req.onerror = function () {
          idbAvailable = false;
          resolve(null);
        };
      } catch (err) {
        idbAvailable = false;
        resolve(null);
      }
    });
  }

  function saveRecordsToIndexedDB(recordsList) {
    if (!idbAvailable || !Array.isArray(recordsList)) return Promise.resolve(false);
    return openLocalIdb().then(function (db) {
      if (!db) return false;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction([IDB_STORE_RECORDS], 'readwrite');
          var store = tx.objectStore(IDB_STORE_RECORDS);
          store.clear();
          recordsList.forEach(function (rec) {
            if (rec && rec.id) {
              store.put(rec);
            }
          });
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
        } catch (err) {
          resolve(false);
        }
      });
    });
  }

  function loadRecordsFromIndexedDB() {
    if (!idbAvailable) return Promise.resolve([]);
    return openLocalIdb().then(function (db) {
      if (!db) return [];
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction([IDB_STORE_RECORDS], 'readonly');
          var store = tx.objectStore(IDB_STORE_RECORDS);
          var req = store.getAll();
          req.onsuccess = function () {
            resolve(Array.isArray(req.result) ? req.result : []);
          };
          req.onerror = function () {
            resolve([]);
          };
        } catch (err) {
          resolve([]);
        }
      });
    });
  }

  function stripPhotosForLightCache(recordsList) {
    return (recordsList || []).map(function (r) {
      if (!r) return r;
      var copy = {};
      Object.keys(r).forEach(function (k) {
        if (k !== 'photoDataUrl') {
          copy[k] = r[k];
        }
      });
      copy.hasPhotoCachedInIdb = Boolean(r.photoDataUrl || r.hasPhotoCachedInIdb);
      copy.photoDataUrl = '';
      return copy;
    });
  }

  var DEFAULT_CATEGORIES = [
    '복사기 부품',
    '컴퓨터 부품',
    '프린터/소모품',
    '공구/자재',
    '기타'
  ];

  var DEFAULT_VENDORS = [
    '대원오피스(복사기부품)',
    '신도테크',
    '캐논파트너스',
    '컴퓨존',
    '다나와/아이코다',
    '쿠팡비즈',
    '네이버스마트스토어'
  ];

  var state = {
    records: [],
    vendors: [],
    categories: [],
    currentPhotoDataUrl: '',
    currentLineItems: [],
    geminiApiKey: '',
    workspaceCode: 'default-parts-room',
    myCompanyName: '하영통신',
    db: null,
    unsubscribeSnapshot: null,
    isCloudConnected: false
  };

  var historyViewState = {
    mode: 'vendor', // 'vendor' | 'month' | 'list'
    sortBy: 'amount_desc', // 'amount_desc' | 'date_desc' | 'count_desc' | 'name_asc'
    collapsedGroups: {}
  };

  // ==================== 유틸리티 함수 ====================
  function getTodayStr() {
    var now = new Date();
    var yyyy = now.getFullYear();
    var mm = String(now.getMonth() + 1).padStart(2, '0');
    var dd = String(now.getDate()).padStart(2, '0');
    return yyyy + '-' + mm + '-' + dd;
  }

  function formatNumber(num) {
    var n = Number(String(num || 0).replace(/[^0-9.-]/g, ''));
    if (isNaN(n)) return '0';
    return n.toLocaleString('ko-KR');
  }

  function parseAmount(val) {
    var str = String(val || '').trim();
    var isNeg = str.indexOf('-') !== -1;
    var digits = str.replace(/[^0-9]/g, '');
    if (!digits) return 0;
    var n = parseInt(digits, 10);
    return isNeg ? -n : n;
  }

  function parseSignedQty(val, fallback) {
    if (val === undefined || val === null || val === '') return fallback !== undefined ? fallback : 1;
    var n = Number(val);
    return isNaN(n) ? (fallback !== undefined ? fallback : 1) : n;
  }

  function isRecordCancelled(r) {
    return Boolean(r && r.status === 'cancelled');
  }

  function isRecordReturn(r) {
    if (!r || isRecordCancelled(r)) return false;
    if (r.recordType === 'return' || (Number(r.amount) || 0) < 0) return true;
    if (Array.isArray(r.lineItems) && r.lineItems.some(function (li) { return Number(li && li.qty) < 0 || Number(li && li.amount) < 0; })) {
      return true;
    }
    return false;
  }

  function getEffectiveAmount(r) {
    if (!r || isRecordCancelled(r)) return 0;
    return Number(r.amount) || 0;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(message, type) {
    try {
      var container = document.getElementById('toast-container');
      if (!container) return;
      var toast = document.createElement('div');
      var bgClass = type === 'error' ? 'bg-red-600' : (type === 'info' ? 'bg-indigo-600' : 'bg-slate-900');
      toast.className = bgClass + ' text-white text-xs sm:text-sm font-bold px-4 py-3 rounded-xl shadow-lg border border-white/10 animate-fade-in pointer-events-auto';
      toast.textContent = message;
      container.appendChild(toast);
      setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 3200);
    } catch (e) {
      console.error('Toast Error:', e);
    }
  }

  // ==================== 로컬 스토리지 + IndexedDB 대용량 저장 관리 ====================
  function loadLocalData() {
    var hadLegacyPhotosInLs = false;
    try {
      var rawRecords = localStorage.getItem(STORAGE_KEYS.RECORDS);
      state.records = rawRecords ? JSON.parse(rawRecords) : [];
      if (!Array.isArray(state.records)) state.records = [];
      hadLegacyPhotosInLs = state.records.some(function (r) {
        return r && r.photoDataUrl && r.photoDataUrl.length > 200;
      });
    } catch (e) {
      state.records = [];
    }

    try {
      var rawVendors = localStorage.getItem(STORAGE_KEYS.VENDORS);
      state.vendors = rawVendors ? JSON.parse(rawVendors) : DEFAULT_VENDORS.slice();
      if (!Array.isArray(state.vendors) || state.vendors.length === 0) {
        state.vendors = DEFAULT_VENDORS.slice();
      }
    } catch (e) {
      state.vendors = DEFAULT_VENDORS.slice();
    }

    try {
      var rawCats = localStorage.getItem(STORAGE_KEYS.CATEGORIES);
      state.categories = rawCats ? JSON.parse(rawCats) : DEFAULT_CATEGORIES.slice();
      if (!Array.isArray(state.categories) || state.categories.length === 0) {
        state.categories = DEFAULT_CATEGORIES.slice();
      }
    } catch (e) {
      state.categories = DEFAULT_CATEGORIES.slice();
    }

    try {
      state.geminiApiKey = localStorage.getItem(STORAGE_KEYS.GEMINI_KEY) || '';
      var urlParams = new URLSearchParams(window.location.search);
      var roomParam = urlParams.get('room');
      var savedWs = localStorage.getItem(STORAGE_KEYS.WORKSPACE);
      if (roomParam && roomParam.trim()) {
        state.workspaceCode = roomParam.trim();
        localStorage.setItem(STORAGE_KEYS.WORKSPACE, state.workspaceCode);
      } else if (savedWs && savedWs.trim()) {
        state.workspaceCode = savedWs.trim();
      }
      var savedMyCompany = localStorage.getItem(STORAGE_KEYS.MY_COMPANY);
      if (savedMyCompany && savedMyCompany.trim()) {
        state.myCompanyName = savedMyCompany.trim();
      }
      var savedViewMode = localStorage.getItem(STORAGE_KEYS.HISTORY_VIEW_MODE);
      if (savedViewMode === 'vendor' || savedViewMode === 'month' || savedViewMode === 'list') {
        historyViewState.mode = savedViewMode;
      }
    } catch (e) {
      // ignore storage errors
    }

    cleanupAndMergeDuplicateVendors(false);

    // 구버전 localStorage에 사진이 통째로 들어있던 경우 즉시 IndexedDB로 이관하고 localStorage 공간 확보
    if (hadLegacyPhotosInLs) {
      saveLocalRecords();
    }
  }

  function hydrateRecordsFromIndexedDB() {
    return loadRecordsFromIndexedDB().then(function (idbRecords) {
      if (!Array.isArray(idbRecords) || idbRecords.length === 0) {
        if (state.records.length > 0) {
          saveRecordsToIndexedDB(state.records);
        }
        return;
      }

      var changed = false;
      idbRecords.forEach(function (idbRec) {
        if (!idbRec || !idbRec.id) return;
        var idx = state.records.findIndex(function (r) { return r && r.id === idbRec.id; });
        if (idx === -1) {
          state.records.push(idbRec);
          changed = true;
        } else {
          var cur = state.records[idx];
          var curTime = cur.updatedAt || '';
          var idbTime = idbRec.updatedAt || '';
          if (idbTime > curTime) {
            state.records[idx] = idbRec;
            changed = true;
          } else if (!cur.photoDataUrl && idbRec.photoDataUrl) {
            cur.photoDataUrl = idbRec.photoDataUrl;
            changed = true;
          }
        }
      });

      if (changed) {
        cleanupAndMergeDuplicateVendors(false);
        renderAllViews();
      }
    }).catch(function () {});
  }

  function saveLocalRecords() {
    // 1) 대용량 IndexedDB에 사진 포함 전체 레코드를 안전하게 저장 (용량 제한 문제 원천 차단)
    saveRecordsToIndexedDB(state.records);

    // 2) localStorage에는 사진 데이터를 제외한 초경량 메타데이터만 저장하여 5MB 초과 오류를 원천 방지
    try {
      var lightRecords = stripPhotosForLightCache(state.records);
      localStorage.setItem(STORAGE_KEYS.RECORDS, JSON.stringify(lightRecords));
    } catch (e) {
      // localStorage가 다른 데이터로 가득 찬 경우 레코드 캐시 키만 비워 설정 저장 공간을 보호 (에러 알림 표시 안 함)
      try {
        localStorage.removeItem(STORAGE_KEYS.RECORDS);
      } catch (e2) {}
    }
  }

  // ==================== 거래처명 표기 표준화 (디지탈↔디지털 등 OCR 오타 통합) ====================
  function applyStandardVendorSpelling(name) {
    if (!name) return '';
    return String(name)
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/디지탈/g, '디지털')
      .replace(/솔루선|솔류션/g, '솔루션')
      .replace(/씨스템/g, '시스템')
      .replace(/오피쓰/g, '오피스')
      .replace(/테크놀러지/g, '테크놀로지');
  }

  function getVendorCanonicalKey(name) {
    var spelled = applyStandardVendorSpelling(name);
    if (!spelled) return '';
    return spelled
      .replace(/주식회사|\(주\)|㈜|\(유\)/g, '')
      .replace(/[\s\-_.,]/g, '')
      .toLowerCase();
  }

  function isMyCompanyName(name) {
    if (!name || !state.myCompanyName) return false;
    var k1 = getVendorCanonicalKey(name);
    var k2 = getVendorCanonicalKey(state.myCompanyName);
    return !!(k1 && k2 && (k1 === k2 || k1.indexOf(k2) !== -1 || k2.indexOf(k1) !== -1));
  }

  function normalizeVendorName(rawName) {
    var clean = applyStandardVendorSpelling(rawName);
    if (!clean) return '';
    var targetKey = getVendorCanonicalKey(clean);
    if (!targetKey) return clean;

    // 기존에 등록된 거래처 중 표준 키가 동일한 이름이 있으면 해당 대표 거래처명으로 자동 통일
    for (var i = 0; i < state.vendors.length; i++) {
      var v = applyStandardVendorSpelling(state.vendors[i]);
      if (v && getVendorCanonicalKey(v) === targetKey) {
        // 만약 기존 거래처에 (주)가 없고 새 입력에도 (주)를 통일하고 싶다면 표준 철자 적용본 반환
        return v;
      }
    }
    for (var j = 0; j < state.records.length; j++) {
      var rec = state.records[j];
      if (rec && rec.vendor) {
        var rv = applyStandardVendorSpelling(rec.vendor);
        if (rv && getVendorCanonicalKey(rv) === targetKey) {
          return rv;
        }
      }
    }
    return clean;
  }

  function cleanupAndMergeDuplicateVendors(shouldSyncCloud) {
    var changed = false;

    // 1) 자주 쓰는 거래처 목록 표준화 및 중복 제거
    if (Array.isArray(state.vendors)) {
      var uniqueVendors = [];
      var seenVendorKeys = {};
      state.vendors.forEach(function (v) {
        var normV = applyStandardVendorSpelling(v);
        if (!normV) return;
        var vKey = getVendorCanonicalKey(normV);
        if (!seenVendorKeys[vKey]) {
          seenVendorKeys[vKey] = normV;
          uniqueVendors.push(normV);
        }
      });
      if (JSON.stringify(uniqueVendors) !== JSON.stringify(state.vendors)) {
        state.vendors = uniqueVendors;
        try {
          localStorage.setItem(STORAGE_KEYS.VENDORS, JSON.stringify(state.vendors));
        } catch (e) {}
        changed = true;
      }
    }

    // 2) 모든 구매내역의 거래처명 표준화 (예: '디지탈솔루션' -> '디지털솔루션')
    var canonicalMap = {};
    state.records.forEach(function (r) {
      if (!r || !r.vendor) return;
      var spelled = applyStandardVendorSpelling(r.vendor);
      var key = getVendorCanonicalKey(spelled);
      if (key && !canonicalMap[key]) {
        canonicalMap[key] = spelled;
      }
    });

    state.records.forEach(function (r) {
      if (!r || !r.vendor) return;
      var spelled = applyStandardVendorSpelling(r.vendor);
      var key = getVendorCanonicalKey(spelled);
      var unifiedVendor = (key && canonicalMap[key]) ? canonicalMap[key] : spelled;
      if (unifiedVendor && r.vendor !== unifiedVendor) {
        r.vendor = unifiedVendor;
        r.updatedAt = new Date().toISOString();
        changed = true;
        if (shouldSyncCloud) {
          syncRecordToCloud(r);
        }
      }
    });

    // 3) 동일 거래처 + 동일 날짜 + 동일 합계금액(>0) 중복 스캔 레코드 자동 병합/제거
    // (예: 2026-07 디지탈솔루션 2,937,000원 & 디지털솔루션 2,937,000원 중복 스캔 건 정리)
    var seenInvoiceMap = {};
    var dedupedRecords = [];
    var removedDupIds = [];

    state.records.forEach(function (r) {
      if (!r) return;
      var amt = Number(r.amount) || 0;
      var dateStr = r.date || '';
      var vKey = getVendorCanonicalKey(r.vendor || '');

      if (amt > 0 && dateStr && vKey) {
        var dupSig = dateStr + '|' + vKey + '|' + amt + '|' + (r.status || 'active');
        if (seenInvoiceMap[dupSig]) {
          var kept = seenInvoiceMap[dupSig];
          // 만약 기존 레코드에는 사진이나 세부품목이 없고 중복 레코드에 있으면 보강
          if ((!kept.lineItems || kept.lineItems.length === 0) && r.lineItems && r.lineItems.length > 0) {
            kept.lineItems = r.lineItems;
          }
          if (!kept.photoDataUrl && r.photoDataUrl) {
            kept.photoDataUrl = r.photoDataUrl;
          }
          if (r.id) removedDupIds.push(r.id);
          changed = true;
          return;
        }
        seenInvoiceMap[dupSig] = r;
      }
      dedupedRecords.push(r);
    });

    if (removedDupIds.length > 0) {
      state.records = dedupedRecords;
      if (shouldSyncCloud) {
        removedDupIds.forEach(function (dupId) {
          deleteRecordFromCloud(dupId);
        });
      }
    }

    if (changed) {
      saveLocalRecords();
    }
    return changed;
  }

  function rememberVendor(vendorName) {
    if (!vendorName) return;
    var clean = normalizeVendorName(vendorName);
    if (!clean || clean === '미지정(사진기록)') return;
    var idx = state.vendors.indexOf(clean);
    if (idx !== -1) {
      state.vendors.splice(idx, 1);
    }
    state.vendors.unshift(clean);
    if (state.vendors.length > 12) {
      state.vendors = state.vendors.slice(0, 12);
    }
    try {
      localStorage.setItem(STORAGE_KEYS.VENDORS, JSON.stringify(state.vendors));
    } catch (e) {
      // ignore
    }
    renderVendorChips();
  }

  // ==================== 이미지 리사이즈/압축 및 가로 방향 자동 회전 ====================
  function compressImageFile(file, callback) {
    var reader = new FileReader();
    reader.onload = function (event) {
      var img = new Image();
      img.onload = function () {
        var origW = img.width;
        var origH = img.height;
        // 세로로 찍힌 사진(높이 > 너비)이면 거래명세서 가로 보기에 맞춰 자동으로 90도 가로 회전!
        var autoRotateToLandscape = origH > origW;
        var targetW = autoRotateToLandscape ? origH : origW;
        var targetH = autoRotateToLandscape ? origW : origH;

        var maxDim = 1024;
        if (targetW > maxDim || targetH > maxDim) {
          if (targetW > targetH) {
            targetH = Math.round((targetH * maxDim) / targetW);
            targetW = maxDim;
          } else {
            targetW = Math.round((targetW * maxDim) / targetH);
            targetH = maxDim;
          }
        }

        var canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        var ctx = canvas.getContext('2d');

        if (autoRotateToLandscape) {
          // 반시계 방향(-90도) 회전하여 세로로 찍은 가로 명세서를 똑바로 눕힘
          ctx.translate(targetW / 2, targetH / 2);
          ctx.rotate(-Math.PI / 2);
          ctx.drawImage(img, -targetH / 2, -targetW / 2, targetH, targetW);
        } else {
          ctx.drawImage(img, 0, 0, targetW, targetH);
        }

        var compressedDataUrl = canvas.toDataURL('image/jpeg', 0.75);
        callback(null, compressedDataUrl, targetW, targetH, autoRotateToLandscape);
      };
      img.onerror = function () {
        callback(new Error('이미지를 불러올 수 없습니다.'));
      };
      img.src = event.target.result;
    };
    reader.onerror = function () {
      callback(new Error('파일 읽기에 실패했습니다.'));
    };
    reader.readAsDataURL(file);
  }

  // 기존 DataURL 이미지를 지정 각도(90 또는 -90 또는 180)만큼 회전하는 함수
  function rotateDataUrlImage(dataUrl, degree, callback) {
    if (!dataUrl || !degree) {
      if (callback) callback(dataUrl);
      return;
    }
    var img = new Image();
    img.onload = function () {
      var w = img.width;
      var h = img.height;
      var canvas = document.createElement('canvas');
      var normDeg = ((degree % 360) + 360) % 360;

      if (normDeg === 90 || normDeg === 270) {
        canvas.width = h;
        canvas.height = w;
      } else {
        canvas.width = w;
        canvas.height = h;
      }

      var ctx = canvas.getContext('2d');
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((normDeg * Math.PI) / 180);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);

      var rotatedUrl = canvas.toDataURL('image/jpeg', 0.78);
      if (callback) callback(rotatedUrl, canvas.width, canvas.height);
    };
    img.src = dataUrl;
  }

  // ==================== Gemini Vision AI 거래명세서 초고속 스캔 (동적 모델 캐싱 + thinkingBudget:0) ====================
  var FAST_GEMINI_MODELS = [
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-1.5-flash'
  ];

  var cachedModelList = null;
  var cachedKeyForModels = '';

  function resolveAvailableModels(cleanKey) {
    if (cachedModelList && cachedModelList.length > 0 && cachedKeyForModels === cleanKey) {
      return Promise.resolve(cachedModelList.slice());
    }
    var listUrl = 'https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(cleanKey);
    return fetch(listUrl)
      .then(function (res) {
        if (!res.ok) return FAST_GEMINI_MODELS.slice();
        return res.json().then(function (data) {
          if (!data || !Array.isArray(data.models)) return FAST_GEMINI_MODELS.slice();
          var supported = data.models
            .filter(function (m) {
              return m && m.name && Array.isArray(m.supportedGenerationMethods) &&
                m.supportedGenerationMethods.indexOf('generateContent') !== -1 &&
                m.name.indexOf('gemini') !== -1 &&
                m.name.indexOf('embedding') === -1 &&
                m.name.indexOf('tts') === -1 &&
                m.name.indexOf('image-generation') === -1 &&
                m.name.indexOf('audio') === -1 &&
                m.name.indexOf('robotics') === -1 &&
                m.name.indexOf('computer-use') === -1;
            })
            .map(function (m) {
              return m.name.replace(/^models\//, '');
            });

          var ordered = [];
          // 1순위: FAST_GEMINI_MODELS에 있으면서 실제 키가 지원하는 모델
          FAST_GEMINI_MODELS.forEach(function (pref) {
            if (supported.indexOf(pref) !== -1 && ordered.indexOf(pref) === -1) {
              ordered.push(pref);
            }
          });
          // 2순위: 이름에 flash-lite가 들어간 모델 (가장 빠름)
          supported.forEach(function (s) {
            if (s.indexOf('flash-lite') !== -1 && ordered.indexOf(s) === -1) {
              ordered.push(s);
            }
          });
          // 3순위: 이름에 flash가 들어간 모델
          supported.forEach(function (s) {
            if (s.indexOf('flash') !== -1 && ordered.indexOf(s) === -1) {
              ordered.push(s);
            }
          });
          // 4순위: 나머지 지원 모델
          supported.forEach(function (s) {
            if (ordered.indexOf(s) === -1) {
              ordered.push(s);
            }
          });

          if (ordered.length > 0) {
            cachedModelList = ordered;
            cachedKeyForModels = cleanKey;
            return ordered.slice();
          }
          return FAST_GEMINI_MODELS.slice();
        });
      })
      .catch(function () {
        return FAST_GEMINI_MODELS.slice();
      });
  }

  function sendSingleGeminiRequest(cleanKey, modelName, payload, useNoThinking) {
    var apiUrl = 'https://generativelanguage.googleapis.com/v1beta/models/' + modelName + ':generateContent?key=' + encodeURIComponent(cleanKey);
    var bodyCopy = JSON.parse(JSON.stringify(payload));
    if (useNoThinking) {
      bodyCopy.generationConfig = bodyCopy.generationConfig || {};
      bodyCopy.generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timeoutId = controller ? setTimeout(function () { controller.abort(); }, 18000) : null;

    return fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyCopy),
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (timeoutId) clearTimeout(timeoutId);
      if (res.ok) {
        return res.json();
      }
      return res.json().catch(function () { return {}; }).then(function (errJson) {
        var detailMsg = (errJson && errJson.error && errJson.error.message) ? errJson.error.message : ('HTTP ' + res.status);
        // 만약 thinkingConfig 파라미터 자체를 지원하지 않는 모델이어서 400이 났다면, thinkingConfig 없이 즉시 재호출
        if (useNoThinking && res.status === 400 && detailMsg.toLowerCase().indexOf('thinking') !== -1) {
          return sendSingleGeminiRequest(cleanKey, modelName, payload, false);
        }
        var err = new Error('API 오류 (' + res.status + '): ' + detailMsg);
        err.status = res.status;
        throw err;
      });
    }).catch(function (err) {
      if (timeoutId) clearTimeout(timeoutId);
      throw err;
    });
  }

  function callGeminiWithModels(cleanKey, requestBody, modelList, idx) {
    var currentIdx = idx || 0;
    var modelName = modelList[currentIdx];
    // 2.5 또는 3 계열 모델이면 기본적으로 thinkingBudget: 0 (생각 시간 0초)을 켜서 2~3초 내 즉시 응답 유도
    var shouldDisableThinking = (modelName.indexOf('2.5') !== -1 || modelName.indexOf('3') !== -1);

    return sendSingleGeminiRequest(cleanKey, modelName, requestBody, shouldDisableThinking)
      .catch(function (err) {
        var st = err && err.status;
        var isTimeout = err && err.name === 'AbortError';
        if (currentIdx + 1 < modelList.length && (isTimeout || st === 404 || st === 429 || st === 503 || st === 400)) {
          console.warn('Model ' + modelName + ' failed, switching to ' + modelList[currentIdx + 1]);
          return callGeminiWithModels(cleanKey, requestBody, modelList, currentIdx + 1);
        }
        throw err;
      });
  }

  function callGeminiModelWithFallback(cleanKey, requestBody) {
    // 실제 API 키가 지원하는 모델 목록을 조회(1회 조회 후 메모리에 캐싱되어 0초 소요)한 뒤 호출하여 404 원천 차단!
    return resolveAvailableModels(cleanKey).then(function (models) {
      return callGeminiWithModels(cleanKey, requestBody, models, 0);
    });
  }

  function analyzeInvoiceWithGemini() {
    if (!state.currentPhotoDataUrl) {
      showToast('먼저 거래명세서나 영수증 사진을 첨부해주세요.', 'error');
      return;
    }

    var cleanKey = String(state.geminiApiKey || '').replace(/\s+/g, '');
    if (!cleanKey) {
      showToast('AI 자동 인식을 위해 우측 상단 [설정/연동]에서 Gemini API 키를 입력해주세요.', 'info');
      openSettingsModal();
      return;
    }

    var btn = document.getElementById('btn-run-ai-ocr');
    var statusMsg = document.getElementById('ai-ocr-status-msg');
    var originalBtnHtml = btn ? btn.innerHTML : '';

    var elapsedSec = 0;
    var timerInterval = null;

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span>⚡</span><span>초고속 AI 스캔 중... (0초)</span>';
      timerInterval = setInterval(function () {
        elapsedSec += 1;
        btn.innerHTML = '<span>⚡</span><span>초고속 AI 스캔 중... (' + elapsedSec + '초)</span>';
      }, 1000);
    }
    if (statusMsg) {
      statusMsg.innerHTML = '⚡ <strong>초고속 AI 스캔 중...</strong> 거래처, 품목, 수량, 단가, 합계금액을 즉시 추출하고 있습니다 (보통 2~4초 소요)';
    }

    var base64Data = state.currentPhotoDataUrl.split(',')[1];
    var mimeMatch = state.currentPhotoDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
    var mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

    var catListStr = state.categories.length > 0 ? state.categories.join('|') : '복사기 부품|컴퓨터 부품|프린터/소모품|공구/자재|기타';
    var myComp = state.myCompanyName || '하영통신';
    var promptText = [
      '한국 거래명세서/영수증/부품사진입니다. 순수 JSON만 출력하세요.',
      '중요 규칙: "' + myComp + '"은 우리 회사(공급받는자/구매자)입니다. 절대로 "' + myComp + '"을 vendor에 넣지 마세요!',
      'vendor에는 반드시 물건을 판매하고 명세서를 발행한 [공급자] 칸의 상호명만 적으세요.',
      '{"date":"YYYY-MM-DD","vendor":"공급자(판매처) 상호명","category":"' + catListStr + ' 중 가장 알맞은 1개","summary":"대표품목 요약","totalAmount":숫자총액(반품/취소명세서면음수),"paymentMethod":"세금계산서(월결제)|법인/사업자카드|계좌이체/현금|온라인결제","rotationNeeded":0또는90또는180또는270(글씨가똑바로보이려면시계방향으로몇도회전해야하는지),"items":[{"name":"품목명","qty":수량(반품/취소면음수),"unitPrice":단가,"amount":금액(반품/취소면음수)}]}'
    ].join('\n');

    var requestBody = {
      contents: [{
        parts: [
          { text: promptText },
          { inline_data: { mime_type: mimeType, data: base64Data } }
        ]
      }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 1024
      }
    };

    callGeminiModelWithFallback(cleanKey, requestBody)
      .then(function (data) {
        var rawText = '';
        if (
          data &&
          data.candidates &&
          data.candidates[0] &&
          data.candidates[0].content &&
          data.candidates[0].content.parts &&
          data.candidates[0].content.parts[0]
        ) {
          rawText = data.candidates[0].content.parts[0].text || '';
        }
        rawText = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
        var jsonStart = rawText.indexOf('{');
        var jsonEnd = rawText.lastIndexOf('}');
        if (jsonStart !== -1 && jsonEnd !== -1 && jsonEnd > jsonStart) {
          rawText = rawText.substring(jsonStart, jsonEnd + 1);
        }
        var parsed = JSON.parse(rawText);
        applyAiResultToForm(parsed);
        if (statusMsg) {
          statusMsg.innerHTML = '✅ <strong>AI 자동 인식 완료! (' + elapsedSec + '초 소요)</strong> 아래 채워진 내용을 확인 후 [구매이력 저장하기]를 눌러주세요.';
        }
        showToast('✨ ' + elapsedSec + '초 만에 거래명세서 내용을 자동 입력했습니다!', 'info');
      })
      .catch(function (err) {
        console.error('Gemini OCR Error:', err);
        if (statusMsg) {
          statusMsg.innerHTML = '⚠️ AI 자동 인식 실패: ' + escapeHtml(err.message) + ' (우측 상단 [설정/연동]에서 API 키를 확인해주세요)';
        }
        showToast('AI 인식 오류: ' + err.message, 'error');
      })
      .finally(function () {
        if (timerInterval) clearInterval(timerInterval);
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = originalBtnHtml;
        }
      });
  }

  function applyAiResultToForm(parsed) {
    if (!parsed || typeof parsed !== 'object') return;

    var dateInput = document.getElementById('input-date');
    var catInput = document.getElementById('input-category');
    var vendorInput = document.getElementById('input-vendor');
    var summaryInput = document.getElementById('input-summary');
    var amountInput = document.getElementById('input-amount');
    var paymentInput = document.getElementById('input-payment');

    if (parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) && dateInput) {
      dateInput.value = parsed.date;
    }
    if (parsed.category && catInput) {
      if (state.categories.indexOf(parsed.category) !== -1) {
        catInput.value = parsed.category;
      }
    }
    if (parsed.vendor && vendorInput) {
      var normV = normalizeVendorName(parsed.vendor);
      if (isMyCompanyName(normV)) {
        vendorInput.value = '';
        showToast('⚠️ 공급받는자(' + (state.myCompanyName || '하영통신') + ')는 제외했습니다. 실제 공급자(거래처)를 확인해주세요.', 'info');
      } else {
        vendorInput.value = normV;
      }
    }
    if (parsed.summary && summaryInput) {
      summaryInput.value = parsed.summary;
    }
    if (parsed.totalAmount !== undefined && amountInput) {
      amountInput.value = formatNumber(parsed.totalAmount);
    }
    if (parsed.paymentMethod && paymentInput) {
      paymentInput.value = parsed.paymentMethod;
    }

    if (Array.isArray(parsed.items) && parsed.items.length > 0) {
      state.currentLineItems = parsed.items.map(function (item) {
        var qty = parseSignedQty(item.qty, 1);
        var unitPrice = parseAmount(item.unitPrice);
        var amount = (item.amount !== undefined && item.amount !== null && item.amount !== '') ? parseAmount(item.amount) : (qty * unitPrice);
        return {
          name: item.name || '',
          qty: qty,
          unitPrice: unitPrice,
          amount: amount
        };
      });
      renderLineItems();
    }
    var parsedAmt = parseAmount(parsed.totalAmount);
    if (parsedAmt < 0 || state.currentLineItems.some(function (it) { return Number(it.qty) < 0 || Number(it.amount) < 0; })) {
      setFormRecordType('return', false);
    }
    updateAmountInputStyle();

    // AI가 이미지 상하좌우 뒤집힘(90, 180, 270도)을 감지한 경우 자동으로 정방향 회전
    var rot = Number(parsed.rotationNeeded) || 0;
    if ((rot === 90 || rot === 180 || rot === 270) && state.currentPhotoDataUrl) {
      rotateDataUrlImage(state.currentPhotoDataUrl, rot, function (rotatedUrl) {
        state.currentPhotoDataUrl = rotatedUrl;
        updatePhotoPreviewUI();
      });
    }
  }

  // ==================== 다량 PDF(50장+) 및 다중 이미지 일괄 처리 엔진 ====================
  var batchState = {
    queue: [], // [{ id, label, dataUrl, status: 'pending'|'running'|'done'|'error', resultText: '' }]
    isRunning: false,
    stopRequested: false
  };

  function ensurePdfJsWorker() {
    if (typeof pdfjsLib !== 'undefined' && pdfjsLib.GlobalWorkerOptions && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }
  }

  function extractPagesFromPdfFile(file, onPageExtracted) {
    ensurePdfJsWorker();
    if (typeof pdfjsLib === 'undefined') {
      return Promise.reject(new Error('PDF 변환 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해주세요.'));
    }

    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function (e) {
        var typedArray = new Uint8Array(e.target.result);
        pdfjsLib.getDocument({ data: typedArray }).promise
          .then(function (pdfDoc) {
            var totalPages = pdfDoc.numPages;
            var currentPage = 1;

            function processNextPage() {
              if (currentPage > totalPages) {
                resolve(totalPages);
                return;
              }
              var pageNum = currentPage;
              currentPage += 1;

              pdfDoc.getPage(pageNum).then(function (page) {
                var unscaledViewport = page.getViewport({ scale: 1 });
                var maxDim = 1150;
                var scale = maxDim / Math.max(unscaledViewport.width, unscaledViewport.height);
                if (scale < 1.1) scale = 1.1;
                var viewport = page.getViewport({ scale: scale });

                var rawCanvas = document.createElement('canvas');
                rawCanvas.width = Math.round(viewport.width);
                rawCanvas.height = Math.round(viewport.height);
                var rawCtx = rawCanvas.getContext('2d');

                page.render({ canvasContext: rawCtx, viewport: viewport }).promise
                  .then(function () {
                    var w = rawCanvas.width;
                    var h = rawCanvas.height;
                    var finalDataUrl = '';

                    // 세로로 스캔된 가로 명세서인 경우 가로 방향으로 자동 90도 회전
                    if (h > w) {
                      var rotCanvas = document.createElement('canvas');
                      rotCanvas.width = h;
                      rotCanvas.height = w;
                      var rotCtx = rotCanvas.getContext('2d');
                      rotCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
                      rotCtx.rotate(-Math.PI / 2);
                      rotCtx.drawImage(rawCanvas, -w / 2, -h / 2, w, h);
                      finalDataUrl = rotCanvas.toDataURL('image/jpeg', 0.72);
                    } else {
                      finalDataUrl = rawCanvas.toDataURL('image/jpeg', 0.72);
                    }

                    onPageExtracted(pageNum, totalPages, finalDataUrl);
                    processNextPage();
                  })
                  .catch(reject);
              }).catch(reject);
            }

            processNextPage();
          })
          .catch(reject);
      };
      reader.onerror = function () {
        reject(new Error('PDF 파일을 읽을 수 없습니다.'));
      };
      reader.readAsArrayBuffer(file);
    });
  }

  function renderBatchPanelUI() {
    var panel = document.getElementById('batch-processor-panel');
    var listEl = document.getElementById('batch-items-list');
    var progText = document.getElementById('batch-progress-text');
    var progPct = document.getElementById('batch-progress-percent');
    var progBar = document.getElementById('batch-progress-bar');
    var btnStart = document.getElementById('btn-start-batch-ocr');
    var btnStop = document.getElementById('btn-stop-batch-ocr');

    if (!panel || !listEl) return;

    if (batchState.queue.length === 0) {
      panel.classList.add('hidden');
      return;
    }

    panel.classList.remove('hidden');

    var total = batchState.queue.length;
    var doneCount = batchState.queue.filter(function (q) { return q.status === 'done'; }).length;
    var errCount = batchState.queue.filter(function (q) { return q.status === 'error'; }).length;
    var finishedCount = doneCount + errCount;
    var pct = total > 0 ? Math.round((finishedCount / total) * 100) : 0;

    if (progText) {
      progText.textContent = '총 ' + total + '장 중 ' + doneCount + '장 저장 완료' + (errCount > 0 ? ' (실패 ' + errCount + '장)' : '');
    }
    if (progPct) progPct.textContent = pct + '%';
    if (progBar) progBar.style.width = pct + '%';

    if (btnStart && btnStop) {
      if (batchState.isRunning) {
        btnStart.classList.add('hidden');
        btnStop.classList.remove('hidden');
      } else {
        btnStart.classList.remove('hidden');
        btnStop.classList.add('hidden');
        var pendingCount = batchState.queue.filter(function (q) { return q.status === 'pending' || q.status === 'error'; }).length;
        if (pendingCount === 0) {
          btnStart.innerHTML = '<span>✅</span> <span>모든 명세서(' + doneCount + '건) 자동 등록 완료!</span>';
          btnStart.disabled = true;
        } else {
          btnStart.disabled = false;
          btnStart.innerHTML = '<span>🚀</span> <span>대기 중인 ' + pendingCount + '장 AI 자동 스캔 & 일괄 저장 시작</span>';
        }
      }
    }

    listEl.innerHTML = batchState.queue.map(function (item, idx) {
      var badge = '';
      if (item.status === 'pending') {
        badge = '<span class="px-2 py-0.5 rounded bg-indigo-800 text-indigo-200 font-semibold">대기</span>';
      } else if (item.status === 'running') {
        badge = '<span class="px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-extrabold animate-pulse">⚡ AI 분석중...</span>';
      } else if (item.status === 'done') {
        badge = '<span class="px-2 py-0.5 rounded bg-emerald-500 text-slate-950 font-extrabold">✅ 저장됨</span>';
      } else if (item.status === 'error') {
        badge = '<span class="px-2 py-0.5 rounded bg-red-500 text-white font-bold">⚠️ 실패</span>';
      }

      return (
        '<div class="flex items-center justify-between gap-2 bg-indigo-950/80 px-3 py-2 rounded-lg border border-indigo-800/60">' +
          '<div class="flex items-center gap-2 min-w-0 flex-1">' +
            '<span class="text-indigo-400 font-mono text-[11px] shrink-0">#' + (idx + 1) + '</span>' +
            '<span class="font-bold text-white truncate">' + escapeHtml(item.label) + '</span>' +
            (item.resultText ? '<span class="text-emerald-300 truncate text-[11px]">→ ' + escapeHtml(item.resultText) + '</span>' : '') +
          '</div>' +
          '<div class="shrink-0">' + badge + '</div>' +
        '</div>'
      );
    }).join('');
  }

  function handleBatchFilesSelected(fileList) {
    if (!fileList || fileList.length === 0) return;
    var files = Array.prototype.slice.call(fileList);

    batchState.queue = [];
    batchState.isRunning = false;
    batchState.stopRequested = false;

    var panel = document.getElementById('batch-processor-panel');
    var progText = document.getElementById('batch-progress-text');
    if (panel) panel.classList.remove('hidden');
    if (progText) progText.textContent = '⏳ 파일에서 명세서 페이지를 분리하고 있습니다...';

    var seq = Promise.resolve();

    files.forEach(function (file) {
      var isPdf = (file.type === 'application/pdf') || /\.pdf$/i.test(file.name);
      if (isPdf) {
        seq = seq.then(function () {
          return extractPagesFromPdfFile(file, function (pageNum, totalPages, pageDataUrl) {
            batchState.queue.push({
              id: 'batch_' + Date.now() + '_' + pageNum + '_' + Math.random().toString(36).substring(2, 6),
              label: file.name + ' - ' + pageNum + '/' + totalPages + '쪽',
              dataUrl: pageDataUrl,
              status: 'pending',
              resultText: ''
            });
            renderBatchPanelUI();
          });
        });
      } else if (file.type.indexOf('image/') === 0) {
        seq = seq.then(function () {
          return new Promise(function (resolve) {
            compressImageFile(file, function (err, dataUrl) {
              if (!err && dataUrl) {
                batchState.queue.push({
                  id: 'batch_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
                  label: file.name,
                  dataUrl: dataUrl,
                  status: 'pending',
                  resultText: ''
                });
                renderBatchPanelUI();
              }
              resolve();
            });
          });
        });
      }
    });

    seq.then(function () {
      renderBatchPanelUI();
      showToast('📚 총 ' + batchState.queue.length + '장의 명세서가 준비되었습니다! [일괄 저장 시작]을 눌러주세요.', 'info');
    }).catch(function (err) {
      showToast('파일 준비 중 오류: ' + err.message, 'error');
    });
  }

  function createThumbnailForBatchStorage(dataUrl, callback) {
    // 50장 이상의 대량 명세서를 브라우저 로컬 스토리지(5MB 한도)에도 무리 없이 저장하기 위해
    // 일괄 등록 시에는 보관용 이미지를 720px / 55% 품질(약 35~50KB)로 경량화합니다.
    var img = new Image();
    img.onload = function () {
      var maxDim = 720;
      var w = img.width;
      var h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      var canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      var ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      callback(canvas.toDataURL('image/jpeg', 0.55));
    };
    img.onerror = function () {
      callback(dataUrl);
    };
    img.src = dataUrl;
  }

  function processSingleBatchItemWithAi(item, cleanKey) {
    var base64Data = item.dataUrl.split(',')[1];
    var catListStr = state.categories.length > 0 ? state.categories.join('|') : '복사기 부품|컴퓨터 부품|프린터/소모품|공구/자재|기타';
    var myComp = state.myCompanyName || '하영통신';

    // 한 페이지 안에 1개 또는 여러 개의 명세서가 있을 수 있으므로 invoices 배열 형태로도 수용
    var promptText = [
      '한국 거래명세서/영수증 이미지입니다. 이미지 안의 거래명세서를 분석하여 순수 JSON만 출력하세요.',
      '중요 규칙: "' + myComp + '"은 우리 회사(공급받는자/구매자)입니다. 절대로 "' + myComp + '"을 vendor에 넣지 마세요!',
      'vendor에는 반드시 물건을 판매하고 명세서를 발행한 [공급자] 칸의 상호명만 적으세요.',
      '만약 한 페이지에 여러 건의 독립된 명세서가 있다면 invoices 배열에 각각 넣고, 1건이면 1개만 넣으세요:',
      '{"rotationNeeded":0또는90또는180또는270,"invoices":[{"date":"YYYY-MM-DD","vendor":"공급자(판매처) 상호명","category":"' + catListStr + ' 중 1개","summary":"대표품목 요약","totalAmount":숫자총액,"paymentMethod":"세금계산서(월결제)|법인/사업자카드|계좌이체/현금|온라인결제","items":[{"name":"품목명","qty":수량,"unitPrice":단가,"amount":금액}]}]}'
    ].join('\n');

    var requestBody = {
      contents: [{
        parts: [
          { text: promptText },
          { inline_data: { mime_type: 'image/jpeg', data: base64Data } }
        ]
      }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 1536
      }
    };

    return callGeminiModelWithFallback(cleanKey, requestBody).then(function (data) {
      var rawText = '';
      if (
        data &&
        data.candidates &&
        data.candidates[0] &&
        data.candidates[0].content &&
        data.candidates[0].content.parts &&
        data.candidates[0].content.parts[0]
      ) {
        rawText = data.candidates[0].content.parts[0].text || '';
      }
      rawText = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
      var jsonStart = rawText.indexOf('{');
      var jsonEnd = rawText.lastIndexOf('}');
      if (jsonStart !== -1 && jsonEnd !== -1 && jsonEnd > jsonStart) {
        rawText = rawText.substring(jsonStart, jsonEnd + 1);
      }
      var parsed = JSON.parse(rawText);
      var invoices = Array.isArray(parsed.invoices) ? parsed.invoices : [parsed];
      var rot = Number(parsed.rotationNeeded) || 0;

      return new Promise(function (resolve) {
        var finalizeSave = function (finalPhotoUrl) {
          createThumbnailForBatchStorage(finalPhotoUrl, function (lightPhotoUrl) {
            var savedSummaries = [];
            invoices.forEach(function (inv, subIdx) {
              if (!inv || typeof inv !== 'object') return;
              var dateVal = (inv.date && /^\d{4}-\d{2}-\d{2}$/.test(inv.date)) ? inv.date : getTodayStr();
              var catVal = (inv.category && state.categories.indexOf(inv.category) !== -1) ? inv.category : (state.categories[0] || '복사기 부품');
              var rawVendorVal = (inv.vendor && String(inv.vendor).trim()) ? String(inv.vendor).trim() : '미상(명세서스캔)';
              var vendorVal = normalizeVendorName(rawVendorVal) || rawVendorVal;
              if (isMyCompanyName(vendorVal)) {
                vendorVal = '공급자 확인필요';
              }
              var summaryVal = (inv.summary && String(inv.summary).trim()) ? String(inv.summary).trim() : item.label;
              var lineItems = Array.isArray(inv.items) ? inv.items.map(function (li) {
                var q = parseSignedQty(li.qty, 1);
                var up = parseAmount(li.unitPrice);
                var amt = (li.amount !== undefined && li.amount !== null && li.amount !== '') ? parseAmount(li.amount) : (q * up);
                return { name: li.name || '', qty: q, unitPrice: up, amount: amt };
              }) : [];
              var totalAmt = parseAmount(inv.totalAmount);
              if (totalAmt === 0 && lineItems.length > 0) {
                totalAmt = lineItems.reduce(function (a, c) { return a + (Number(c.amount) || 0); }, 0);
              }

              // 동일 거래처 + 동일 날짜 + 동일 합계금액(>0) 중복 스캔 방지
              var vKey = getVendorCanonicalKey(vendorVal);
              var existingDupIdx = -1;
              if (totalAmt > 0 && vKey) {
                existingDupIdx = state.records.findIndex(function (r) {
                  return r && r.date === dateVal && (Number(r.amount) || 0) === totalAmt && getVendorCanonicalKey(r.vendor || '') === vKey;
                });
              }

              if (existingDupIdx !== -1) {
                var existingRec = state.records[existingDupIdx];
                existingRec.vendor = vendorVal;
                if ((!existingRec.lineItems || existingRec.lineItems.length === 0) && lineItems.length > 0) {
                  existingRec.lineItems = lineItems;
                }
                if (!existingRec.photoDataUrl && lightPhotoUrl) {
                  existingRec.photoDataUrl = lightPhotoUrl;
                }
                existingRec.updatedAt = new Date().toISOString();
                syncRecordToCloud(existingRec);
                savedSummaries.push(vendorVal + ' ' + formatNumber(totalAmt) + '원 (중복병합)');
                return;
              }

              var recObj = {
                id: 'pm_' + Date.now() + '_' + subIdx + '_' + Math.random().toString(36).substring(2, 6),
                date: dateVal,
                category: catVal,
                vendor: vendorVal,
                summary: summaryVal,
                amount: totalAmt,
                payment: inv.paymentMethod || '세금계산서(월결제)',
                memo: '일괄스캔 (' + item.label + ')',
                lineItems: lineItems,
                photoDataUrl: lightPhotoUrl,
                updatedAt: new Date().toISOString()
              };

              state.records.unshift(recObj);
              rememberVendor(vendorVal);
              syncRecordToCloud(recObj);
              savedSummaries.push(vendorVal + ' ' + formatNumber(totalAmt) + '원');
            });

            saveLocalRecords();
            renderAllViews();
            resolve(savedSummaries.join(' / '));
          });
        };

        if (rot === 90 || rot === 180 || rot === 270) {
          rotateDataUrlImage(item.dataUrl, rot, function (rotatedUrl) {
            finalizeSave(rotatedUrl);
          });
        } else {
          finalizeSave(item.dataUrl);
        }
      });
    });
  }

  function startBatchOcrProcess() {
    var cleanKey = String(state.geminiApiKey || '').replace(/\s+/g, '');
    if (!cleanKey) {
      showToast('일괄 AI 스캔을 위해 먼저 우측 상단 [설정/연동]에서 Gemini API 키를 입력해주세요.', 'info');
      openSettingsModal();
      return;
    }

    if (batchState.isRunning) return;
    batchState.isRunning = true;
    batchState.stopRequested = false;
    renderBatchPanelUI();

    function nextStep() {
      if (batchState.stopRequested) {
        batchState.isRunning = false;
        renderBatchPanelUI();
        showToast('⏸️ 일괄 스캔이 일시정지되었습니다.');
        return;
      }

      var nextItem = batchState.queue.find(function (q) {
        return q.status === 'pending' || q.status === 'error';
      });

      if (!nextItem) {
        batchState.isRunning = false;
        renderBatchPanelUI();
        showToast('🎉 모든 거래명세서 일괄 스캔 및 구매이력 저장이 완료되었습니다!', 'info');
        return;
      }

      nextItem.status = 'running';
      renderBatchPanelUI();

      processSingleBatchItemWithAi(nextItem, cleanKey)
        .then(function (summaryStr) {
          nextItem.status = 'done';
          nextItem.resultText = summaryStr;
          renderBatchPanelUI();
          // API 무료 등급 속도 제한(RPM)을 피하기 위해 페이지 간 1.2초 안전 간격 후 다음 장 진행
          setTimeout(nextStep, 1200);
        })
        .catch(function (err) {
          console.error('Batch item error:', err);
          nextItem.status = 'error';
          nextItem.resultText = err.message || '오류';
          renderBatchPanelUI();
          setTimeout(nextStep, 2000);
        });
    }

    nextStep();
  }

  // ==================== 세부 품목(거래명세서 행) 렌더링 ====================
  function renderLineItems() {
    var wrapper = document.getElementById('line-items-wrapper');
    var listEl = document.getElementById('line-items-list');
    if (!wrapper || !listEl) return;

    if (!state.currentLineItems || state.currentLineItems.length === 0) {
      wrapper.classList.add('hidden');
      listEl.innerHTML = '';
      return;
    }

    wrapper.classList.remove('hidden');
    listEl.innerHTML = '';

    state.currentLineItems.forEach(function (item, idx) {
      var qtyVal = parseSignedQty(item.qty, 1);
      var amtVal = Number(item.amount) || 0;
      var isNegQty = qtyVal < 0;
      var isNegAmt = amtVal < 0;
      var row = document.createElement('div');
      row.className = 'grid grid-cols-12 gap-1.5 items-center bg-white p-2 rounded-lg border ' + (isNegQty || isNegAmt ? 'border-rose-200 bg-rose-50/30' : 'border-slate-200');
      row.innerHTML =
        '<div class="col-span-12 sm:col-span-5">' +
          '<input type="text" data-idx="' + idx + '" data-field="name" value="' + escapeHtml(item.name) + '" placeholder="품목명/규격 (예: IR2525 드럼)" class="line-item-input w-full px-2.5 py-1.5 rounded border border-slate-200 text-xs font-medium">' +
        '</div>' +
        '<div class="col-span-3 sm:col-span-2">' +
          '<input type="number" step="1" data-idx="' + idx + '" data-field="qty" value="' + qtyVal + '" placeholder="수량(±)" class="line-item-input w-full px-2 py-1.5 rounded border text-xs text-right ' + (isNegQty ? 'border-rose-300 text-rose-600 font-extrabold bg-rose-50/50' : 'border-slate-200') + '">' +
        '</div>' +
        '<div class="col-span-4 sm:col-span-2">' +
          '<input type="text" inputmode="text" data-idx="' + idx + '" data-field="unitPrice" value="' + formatNumber(item.unitPrice || 0) + '" placeholder="단가" class="line-item-input w-full px-2 py-1.5 rounded border border-slate-200 text-xs text-right">' +
        '</div>' +
        '<div class="col-span-4 sm:col-span-2">' +
          '<input type="text" inputmode="text" data-idx="' + idx + '" data-field="amount" value="' + formatNumber(amtVal) + '" placeholder="합계" class="line-item-input w-full px-2 py-1.5 rounded border text-xs font-bold text-right ' + (isNegAmt ? 'border-rose-300 text-rose-600 bg-rose-50/60' : 'border-slate-200 text-blue-700 bg-blue-50/40') + '">' +
        '</div>' +
        '<div class="col-span-1 text-right">' +
          '<button type="button" data-remove-idx="' + idx + '" class="btn-remove-line-item text-slate-400 hover:text-red-600 text-xs font-bold p-1" title="줄 삭제">✕</button>' +
        '</div>';
      listEl.appendChild(row);
    });

    // 이벤트 바인딩
    var inputs = listEl.querySelectorAll('.line-item-input');
    inputs.forEach(function (inp) {
      inp.addEventListener('input', function (e) {
        var idx = parseInt(e.target.getAttribute('data-idx'), 10);
        var field = e.target.getAttribute('data-field');
        if (isNaN(idx) || !state.currentLineItems[idx]) return;

        if (field === 'name') {
          state.currentLineItems[idx].name = e.target.value;
        } else if (field === 'qty') {
          var rawQty = String(e.target.value || '').trim();
          if (rawQty === '' || rawQty === '-') {
            state.currentLineItems[idx].qty = 0;
          } else {
            state.currentLineItems[idx].qty = parseSignedQty(rawQty, 0);
          }
          state.currentLineItems[idx].amount = state.currentLineItems[idx].qty * state.currentLineItems[idx].unitPrice;
          if (state.currentLineItems[idx].qty < 0) {
            e.target.className = 'line-item-input w-full px-2 py-1.5 rounded border text-xs text-right border-rose-300 text-rose-600 font-extrabold bg-rose-50/50';
          } else {
            e.target.className = 'line-item-input w-full px-2 py-1.5 rounded border text-xs text-right border-slate-200';
          }
          updateLineItemRowDisplay(idx);
        } else if (field === 'unitPrice') {
          var rawUp = String(e.target.value || '').trim();
          if (rawUp === '-') return;
          var up = parseAmount(rawUp);
          state.currentLineItems[idx].unitPrice = up;
          state.currentLineItems[idx].amount = state.currentLineItems[idx].qty * up;
          e.target.value = rawUp ? formatNumber(up) : '';
          updateLineItemRowDisplay(idx);
        } else if (field === 'amount') {
          var rawAmt = String(e.target.value || '').trim();
          if (rawAmt === '-') return;
          var amt = parseAmount(rawAmt);
          state.currentLineItems[idx].amount = amt;
          e.target.value = rawAmt ? formatNumber(amt) : '';
          if (amt < 0) {
            e.target.className = 'line-item-input w-full px-2 py-1.5 rounded border text-xs font-bold text-right border-rose-300 text-rose-600 bg-rose-50/60';
          } else {
            e.target.className = 'line-item-input w-full px-2 py-1.5 rounded border text-xs font-bold text-right border-slate-200 text-blue-700 bg-blue-50/40';
          }
          recalculateTotalFromLineItems();
        }
        autoFillSummaryFromLineItems();
      });
    });

    var removeBtns = listEl.querySelectorAll('.btn-remove-line-item');
    removeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var idx = parseInt(btn.getAttribute('data-remove-idx'), 10);
        if (!isNaN(idx)) {
          state.currentLineItems.splice(idx, 1);
          renderLineItems();
          recalculateTotalFromLineItems();
        }
      });
    });
  }

  function updateLineItemRowDisplay(idx) {
    var listEl = document.getElementById('line-items-list');
    if (!listEl || !state.currentLineItems[idx]) return;
    var amtVal = Number(state.currentLineItems[idx].amount) || 0;
    var amtInput = listEl.querySelector('input[data-idx="' + idx + '"][data-field="amount"]');
    if (amtInput) {
      amtInput.value = formatNumber(amtVal);
      if (amtVal < 0) {
        amtInput.className = 'line-item-input w-full px-2 py-1.5 rounded border text-xs font-bold text-right border-rose-300 text-rose-600 bg-rose-50/60';
      } else {
        amtInput.className = 'line-item-input w-full px-2 py-1.5 rounded border text-xs font-bold text-right border-slate-200 text-blue-700 bg-blue-50/40';
      }
    }
    recalculateTotalFromLineItems();
  }

  function recalculateTotalFromLineItems() {
    if (!state.currentLineItems || state.currentLineItems.length === 0) return;
    var sum = state.currentLineItems.reduce(function (acc, cur) {
      return acc + (Number(cur.amount) || 0);
    }, 0);
    var amountInput = document.getElementById('input-amount');
    if (amountInput) {
      amountInput.value = formatNumber(sum);
      updateAmountInputStyle();
    }
    var hasNeg = sum < 0 || state.currentLineItems.some(function (it) { return Number(it.qty) < 0 || Number(it.amount) < 0; });
    if (hasNeg) {
      setFormRecordType('return', false);
    }
  }

  function autoFillSummaryFromLineItems() {
    var summaryInput = document.getElementById('input-summary');
    if (!summaryInput) return;
    var validNames = state.currentLineItems
      .map(function (i) { return (i.name || '').trim(); })
      .filter(Boolean);
    if (validNames.length === 0) return;
    if (validNames.length === 1) {
      summaryInput.value = validNames[0];
    } else {
      summaryInput.value = validNames[0] + ' 외 ' + (validNames.length - 1) + '건';
    }
  }

  // ==================== 카테고리 관리 및 렌더링 ====================
  function getCategoryIcon(cat) {
    if (!cat) return '📦';
    if (cat.indexOf('복사기') !== -1) return '🖨️';
    if (cat.indexOf('컴퓨터') !== -1 || cat.indexOf('PC') !== -1) return '💻';
    if (cat.indexOf('프린터') !== -1 || cat.indexOf('소모품') !== -1 || cat.indexOf('토너') !== -1) return '🖨️';
    if (cat.indexOf('공구') !== -1 || cat.indexOf('자재') !== -1) return '🔧';
    return '🏷️';
  }

  function saveCategories() {
    try {
      localStorage.setItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(state.categories));
    } catch (e) {}
    syncSharedConfigToCloud();
  }

  function renderCategoryOptionsAndChips() {
    var selectInput = document.getElementById('input-category');
    var filterSelect = document.getElementById('filter-category');
    var chipsContainer = document.getElementById('category-quick-chips-container');

    if (selectInput) {
      var prevVal = selectInput.value;
      selectInput.innerHTML = '';
      state.categories.forEach(function (cat) {
        var opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = getCategoryIcon(cat) + ' ' + cat;
        selectInput.appendChild(opt);
      });
      if (prevVal && state.categories.indexOf(prevVal) !== -1) {
        selectInput.value = prevVal;
      } else if (state.categories.length > 0) {
        selectInput.value = state.categories[0];
      }
    }

    if (filterSelect) {
      var prevFilter = filterSelect.value || 'ALL';
      filterSelect.innerHTML = '<option value="ALL">전체 카테고리</option>';
      state.categories.forEach(function (cat) {
        var opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = getCategoryIcon(cat) + ' ' + cat;
        filterSelect.appendChild(opt);
      });
      if (prevFilter === 'ALL' || state.categories.indexOf(prevFilter) !== -1) {
        filterSelect.value = prevFilter;
      } else {
        filterSelect.value = 'ALL';
      }
    }

    if (chipsContainer) {
      chipsContainer.innerHTML = '';
      var chipColors = [
        'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100',
        'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100',
        'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100',
        'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100',
        'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100',
        'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
      ];
      state.categories.forEach(function (cat, idx) {
        var btn = document.createElement('button');
        btn.type = 'button';
        var colorClass = chipColors[idx % chipColors.length];
        btn.className = 'category-quick-chip text-[11px] px-2.5 py-1 rounded-full border font-semibold transition ' + colorClass;
        btn.textContent = getCategoryIcon(cat) + ' ' + cat;
        btn.addEventListener('click', function () {
          if (selectInput) selectInput.value = cat;
        });
        chipsContainer.appendChild(btn);
      });
    }
  }

  function renderCategoryManagerModalList() {
    var listEl = document.getElementById('category-manager-list');
    if (!listEl) return;
    listEl.innerHTML = '';

    state.categories.forEach(function (cat, idx) {
      var row = document.createElement('div');
      row.className = 'flex items-center gap-2 bg-slate-50 p-2 rounded-xl border border-slate-200';
      row.innerHTML =
        '<span class="text-sm pl-1">' + getCategoryIcon(cat) + '</span>' +
        '<input type="text" data-cat-idx="' + idx + '" value="' + escapeHtml(cat) + '" class="cat-rename-input flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-bold text-slate-800 focus:ring-2 focus:ring-blue-500 outline-none">' +
        '<button type="button" data-save-idx="' + idx + '" class="btn-save-cat-name px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold shrink-0">이름변경</button>' +
        '<button type="button" data-del-idx="' + idx + '" class="btn-del-cat px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-bold shrink-0">삭제</button>';
      listEl.appendChild(row);
    });

    listEl.querySelectorAll('.btn-save-cat-name').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var idx = parseInt(btn.getAttribute('data-save-idx'), 10);
        var inp = listEl.querySelector('input[data-cat-idx="' + idx + '"]');
        if (!inp || isNaN(idx)) return;
        var oldName = state.categories[idx];
        var newName = inp.value.trim();
        if (!newName) {
          showToast('카테고리 이름을 입력해주세요.', 'error');
          return;
        }
        if (newName === oldName) {
          showToast('변경된 내용이 없습니다.');
          return;
        }
        if (state.categories.indexOf(newName) !== -1) {
          showToast('이미 존재하는 카테고리 이름입니다.', 'error');
          return;
        }
        state.categories[idx] = newName;
        // 기존 구매내역 중 oldName을 쓰던 항목들도 일괄 업데이트
        var updatedCount = 0;
        state.records.forEach(function (r) {
          if (r && r.category === oldName) {
            r.category = newName;
            r.updatedAt = new Date().toISOString();
            syncRecordToCloud(r);
            updatedCount += 1;
          }
        });
        saveCategories();
        if (updatedCount > 0) saveLocalRecords();
        renderCategoryManagerModalList();
        renderAllViews();
        showToast('✅ [' + oldName + '] → [' + newName + '] 변경 완료!');
      });
    });

    listEl.querySelectorAll('.btn-del-cat').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.categories.length <= 1) {
          showToast('최소 1개의 카테고리는 남아있어야 합니다.', 'error');
          return;
        }
        var idx = parseInt(btn.getAttribute('data-del-idx'), 10);
        if (isNaN(idx)) return;
        var targetName = state.categories[idx];
        if (!confirm('[' + targetName + '] 카테고리를 목록에서 삭제하시겠습니까?')) return;
        state.categories.splice(idx, 1);
        saveCategories();
        renderCategoryManagerModalList();
        renderAllViews();
        showToast('🗑️ [' + targetName + '] 카테고리가 삭제되었습니다.');
      });
    });
  }

  // ==================== 자주 쓰는 구매처 칩 렌더링 ====================
  function renderVendorChips() {
    var container = document.getElementById('recent-vendors-chips');
    if (!container) return;
    container.innerHTML = '';

    state.vendors.forEach(function (v) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'text-[11px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300 text-slate-700 border border-slate-200 font-semibold transition';
      btn.textContent = v;
      btn.addEventListener('click', function () {
        var vendorInput = document.getElementById('input-vendor');
        if (vendorInput) {
          vendorInput.value = v;
          vendorInput.focus();
        }
      });
      container.appendChild(btn);
    });
  }

  // ==================== 일반 구매 / 반품·취소(-) 모드 제어 ====================
  function updateAmountInputStyle() {
    var amountEl = document.getElementById('input-amount');
    if (!amountEl) return;
    var val = parseAmount(amountEl.value);
    var isNeg = val < 0 || String(amountEl.value || '').trim().indexOf('-') === 0;
    if (isNeg) {
      amountEl.className = 'w-full pl-3.5 pr-9 py-2.5 rounded-xl border-2 border-rose-300 bg-rose-50/40 text-base font-extrabold text-rose-600 focus:ring-2 focus:ring-rose-500 focus:border-rose-500 outline-none';
    } else {
      amountEl.className = 'w-full pl-3.5 pr-9 py-2.5 rounded-xl border border-slate-300 text-base font-extrabold text-blue-700 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none';
    }
  }

  function setFormRecordType(recordType, flipExistingValues) {
    var isReturn = recordType === 'return';
    var typeInput = document.getElementById('input-record-type');
    var btnPurchase = document.getElementById('btn-type-purchase');
    var btnReturn = document.getElementById('btn-type-return');
    var returnBanner = document.getElementById('return-mode-banner');
    var submitBtn = document.getElementById('btn-submit-purchase');
    var submitText = document.getElementById('btn-submit-text');
    var editIdEl = document.getElementById('edit-record-id');
    var cancelEditBtn = document.getElementById('btn-cancel-edit');
    var isEditMode = Boolean(editIdEl && editIdEl.value.trim());

    if (typeInput) typeInput.value = isReturn ? 'return' : 'purchase';

    if (btnPurchase && btnReturn) {
      if (isReturn) {
        btnPurchase.className = 'px-2.5 py-1 rounded-md text-xs font-bold text-slate-600 hover:text-blue-700 transition';
        btnReturn.className = 'px-2.5 py-1 rounded-md text-xs font-extrabold bg-rose-600 text-white shadow-2xs transition';
      } else {
        btnPurchase.className = 'px-2.5 py-1 rounded-md text-xs font-extrabold bg-blue-600 text-white shadow-2xs transition';
        btnReturn.className = 'px-2.5 py-1 rounded-md text-xs font-bold text-slate-600 hover:text-rose-700 transition';
      }
    }

    if (returnBanner) {
      if (isReturn) returnBanner.classList.remove('hidden');
      else returnBanner.classList.add('hidden');
    }

    if (submitBtn) {
      if (isReturn) {
        submitBtn.className = 'flex-1 py-3.5 px-5 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-[0.99] text-white font-extrabold text-sm sm:text-base shadow-lg shadow-rose-600/20 flex items-center justify-center gap-2 transition';
      } else {
        submitBtn.className = 'flex-1 py-3.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white font-extrabold text-sm sm:text-base shadow-lg shadow-blue-600/20 flex items-center justify-center gap-2 transition';
      }
    }

    if (submitText && !isEditMode) {
      submitText.textContent = isReturn ? '반품/취소(-) 내역 저장하기' : '구매이력 저장하기';
    }

    if (cancelEditBtn) {
      if (isEditMode || isReturn) cancelEditBtn.classList.remove('hidden');
      else cancelEditBtn.classList.add('hidden');
    }

    if (flipExistingValues) {
      if (state.currentLineItems.length > 0) {
        state.currentLineItems.forEach(function (li) {
          var absQty = Math.abs(parseSignedQty(li.qty, 1));
          li.qty = isReturn ? -absQty : absQty;
          var absUnit = Math.abs(Number(li.unitPrice) || 0);
          li.unitPrice = absUnit;
          var absAmt = Math.abs(Number(li.amount) || (absQty * absUnit));
          li.amount = isReturn ? -absAmt : absAmt;
        });
        renderLineItems();
      }
      var amountEl = document.getElementById('input-amount');
      if (amountEl && amountEl.value.trim()) {
        var curAmt = Math.abs(parseAmount(amountEl.value));
        if (curAmt > 0) {
          amountEl.value = formatNumber(isReturn ? -curAmt : curAmt);
        }
      }
    }
    updateAmountInputStyle();
  }

  function toggleAmountSign() {
    var amountEl = document.getElementById('input-amount');
    if (!amountEl) return;
    var curVal = parseAmount(amountEl.value);
    if (curVal === 0) {
      var trimmed = amountEl.value.trim();
      amountEl.value = (trimmed === '-') ? '' : '-';
      setFormRecordType(amountEl.value === '-' ? 'return' : 'purchase', false);
      amountEl.focus();
      return;
    }
    var nextVal = -curVal;
    amountEl.value = formatNumber(nextVal);
    if (state.currentLineItems.length > 0) {
      state.currentLineItems.forEach(function (li) {
        li.qty = -parseSignedQty(li.qty, 1);
        li.amount = -(Number(li.amount) || 0);
      });
      renderLineItems();
    }
    setFormRecordType(nextVal < 0 ? 'return' : 'purchase', false);
  }

  // ==================== 구매내역 저장 & 사진만 빠른 저장 ====================
  function savePurchaseRecord(isQuickPhotoOnly) {
    var editIdEl = document.getElementById('edit-record-id');
    var typeEl = document.getElementById('input-record-type');
    var dateEl = document.getElementById('input-date');
    var catEl = document.getElementById('input-category');
    var vendorEl = document.getElementById('input-vendor');
    var summaryEl = document.getElementById('input-summary');
    var amountEl = document.getElementById('input-amount');
    var paymentEl = document.getElementById('input-payment');
    var memoEl = document.getElementById('input-memo');

    var editId = editIdEl ? editIdEl.value.trim() : '';
    var recordType = (typeEl && typeEl.value === 'return') ? 'return' : 'purchase';
    var dateVal = (dateEl && dateEl.value) ? dateEl.value : getTodayStr();
    var catVal = (catEl && catEl.value) ? catEl.value : '복사기 부품';
    var vendorVal = (vendorEl && vendorEl.value.trim()) ? normalizeVendorName(vendorEl.value.trim()) : (isQuickPhotoOnly ? '미지정(사진기록)' : '');
    var summaryVal = (summaryEl && summaryEl.value.trim()) ? summaryEl.value.trim() : (isQuickPhotoOnly ? '거래명세서/부품 사진 간편등록 (추후확인)' : '');
    var amountVal = amountEl ? parseAmount(amountEl.value) : 0;
    var paymentVal = paymentEl ? paymentEl.value : '세금계산서(월결제)';
    var memoVal = memoEl ? memoEl.value.trim() : '';

    // 반품/취소 모드인데 금액을 양수로 입력했다면 자동으로 음수 처리
    if (recordType === 'return' && amountVal > 0) {
      amountVal = -amountVal;
    }
    if (amountVal < 0 || state.currentLineItems.some(function (li) { return Number(li.qty) < 0 || Number(li.amount) < 0; })) {
      recordType = 'return';
    }

    if (!isQuickPhotoOnly) {
      if (!vendorVal) {
        showToast('구매처(거래처)를 입력하거나 아래 버튼을 선택해주세요.', 'error');
        if (vendorEl) vendorEl.focus();
        return;
      }
      if (!summaryVal) {
        showToast('구매내용(부품명/품목 요약)을 입력해주세요.', 'error');
        if (summaryEl) summaryEl.focus();
        return;
      }
    } else if (!state.currentPhotoDataUrl) {
      showToast('사진만 바로 저장하려면 먼저 사진을 촬영하거나 선택해주세요.', 'error');
      return;
    }

    var recordId = editId || ('pm_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7));
    var existingIdx = state.records.findIndex(function (r) {
      return r && r.id === recordId;
    });
    var prevStatus = (existingIdx !== -1 && state.records[existingIdx] && state.records[existingIdx].status) ? state.records[existingIdx].status : 'active';

    var recordObj = {
      id: recordId,
      date: dateVal,
      category: catVal,
      vendor: vendorVal,
      summary: summaryVal,
      amount: amountVal,
      payment: paymentVal,
      memo: memoVal,
      recordType: recordType,
      status: prevStatus,
      lineItems: state.currentLineItems.slice(),
      photoDataUrl: state.currentPhotoDataUrl || '',
      updatedAt: new Date().toISOString()
    };

    if (existingIdx !== -1) {
      state.records[existingIdx] = recordObj;
    } else {
      state.records.unshift(recordObj);
    }

    rememberVendor(vendorVal);
    saveLocalRecords();
    syncRecordToCloud(recordObj);

    resetPurchaseForm();
    renderAllViews();

    if (editId) {
      showToast('✅ 구매내역이 수정되었습니다.');
    } else if (recordType === 'return') {
      showToast('↩️ 반품/취소(-) 내역이 저장되었습니다.', 'info');
    } else {
      showToast('✅ 구매이력이 저장되었습니다.');
    }
  }

  function resetPurchaseForm() {
    var editIdEl = document.getElementById('edit-record-id');
    var dateEl = document.getElementById('input-date');
    var vendorEl = document.getElementById('input-vendor');
    var summaryEl = document.getElementById('input-summary');
    var amountEl = document.getElementById('input-amount');
    var memoEl = document.getElementById('input-memo');
    var titleEl = document.getElementById('form-mode-title');
    var submitTextEl = document.getElementById('btn-submit-text');

    if (editIdEl) editIdEl.value = '';
    if (dateEl) dateEl.value = getTodayStr();
    if (vendorEl) vendorEl.value = '';
    if (summaryEl) summaryEl.value = '';
    if (amountEl) amountEl.value = '';
    if (memoEl) memoEl.value = '';
    if (titleEl) titleEl.innerHTML = '<span>✍️</span> 2단계: 구매 내역 확인 및 입력';
    if (submitTextEl) submitTextEl.textContent = '구매이력 저장하기';

    state.currentPhotoDataUrl = '';
    state.currentLineItems = [];
    setFormRecordType('purchase', false);
    updatePhotoPreviewUI();
    renderLineItems();
  }

  function updatePhotoPreviewUI() {
    var container = document.getElementById('photo-preview-container');
    var imgEl = document.getElementById('photo-preview-img');
    var camInput = document.getElementById('input-camera-photo');
    var galInput = document.getElementById('input-gallery-photo');

    if (!container || !imgEl) return;

    if (state.currentPhotoDataUrl) {
      imgEl.src = state.currentPhotoDataUrl;
      container.classList.remove('hidden');
    } else {
      imgEl.src = '';
      container.classList.add('hidden');
      if (camInput) camInput.value = '';
      if (galInput) galInput.value = '';
    }
  }

  // ==================== 수정 / 취소 / 반품 / 삭제 / 사진 확대 ====================
  var cancelModalTargetId = null;

  function openCancelModal(recordId) {
    var target = state.records.find(function (r) { return r && r.id === recordId; });
    if (!target) return;
    cancelModalTargetId = recordId;
    var modal = document.getElementById('modal-cancel-record');
    var summaryBox = document.getElementById('cancel-modal-target-summary');
    if (summaryBox) {
      summaryBox.innerHTML =
        '<div class="font-extrabold text-slate-900">' + escapeHtml(target.summary || '') + '</div>' +
        '<div class="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">' +
          '<span class="font-mono">' + escapeHtml(target.date || '') + '</span>' +
          '<span>·</span>' +
          '<span class="font-bold text-slate-700">🏢 ' + escapeHtml(target.vendor || '기타') + '</span>' +
          '<span>·</span>' +
          '<span class="font-extrabold text-blue-700 font-mono">' + formatNumber(target.amount || 0) + '원</span>' +
        '</div>';
    }
    if (modal) modal.classList.remove('hidden');
  }

  function closeCancelModal() {
    cancelModalTargetId = null;
    var modal = document.getElementById('modal-cancel-record');
    if (modal) modal.classList.add('hidden');
  }

  function markRecordCancelled(recordId) {
    var target = state.records.find(function (r) { return r && r.id === recordId; });
    if (!target) return;
    target.status = 'cancelled';
    target.cancelledAt = new Date().toISOString();
    target.updatedAt = new Date().toISOString();
    saveLocalRecords();
    syncRecordToCloud(target);
    closeCancelModal();
    renderAllViews();
    showToast('🚫 구매취소 처리되었습니다. (합계에서 제외 · 언제든 복구 가능)', 'info');
  }

  function restoreCancelledRecord(recordId) {
    var target = state.records.find(function (r) { return r && r.id === recordId; });
    if (!target) return;
    target.status = 'active';
    delete target.cancelledAt;
    target.updatedAt = new Date().toISOString();
    saveLocalRecords();
    syncRecordToCloud(target);
    renderAllViews();
    showToast('↩️ 구매취소가 복구되어 합계에 다시 반영되었습니다.');
  }

  function startReturnRecordFrom(recordId) {
    var target = state.records.find(function (r) { return r && r.id === recordId; });
    if (!target) return;
    closeCancelModal();
    switchTab('register');

    var editIdEl = document.getElementById('edit-record-id');
    var dateEl = document.getElementById('input-date');
    var catEl = document.getElementById('input-category');
    var vendorEl = document.getElementById('input-vendor');
    var summaryEl = document.getElementById('input-summary');
    var amountEl = document.getElementById('input-amount');
    var paymentEl = document.getElementById('input-payment');
    var memoEl = document.getElementById('input-memo');
    var titleEl = document.getElementById('form-mode-title');

    if (editIdEl) editIdEl.value = '';
    if (dateEl) dateEl.value = getTodayStr();
    if (catEl) catEl.value = target.category || '복사기 부품';
    if (vendorEl) vendorEl.value = target.vendor || '';
    var baseSummary = String(target.summary || '').replace(/^\[반품\/취소\]\s*/, '');
    if (summaryEl) summaryEl.value = '[반품/취소] ' + baseSummary;
    var negAmt = -Math.abs(Number(target.amount) || 0);
    if (amountEl) amountEl.value = formatNumber(negAmt);
    if (paymentEl) paymentEl.value = target.payment || '세금계산서(월결제)';
    if (memoEl) memoEl.value = '원본 반품/취소 (' + (target.date || '') + ' 구매건)';

    state.currentPhotoDataUrl = '';
    if (Array.isArray(target.lineItems) && target.lineItems.length > 0) {
      state.currentLineItems = target.lineItems.map(function (li) {
        var absQty = Math.abs(parseSignedQty(li.qty, 1));
        var absUp = Math.abs(Number(li.unitPrice) || 0);
        var absAmt = Math.abs(Number(li.amount) || (absQty * absUp));
        return {
          name: li.name || '',
          qty: -absQty,
          unitPrice: absUp,
          amount: -absAmt
        };
      });
    } else {
      state.currentLineItems = [{
        name: baseSummary,
        qty: -1,
        unitPrice: Math.abs(Number(target.amount) || 0),
        amount: negAmt
      }];
    }

    setFormRecordType('return', false);
    updatePhotoPreviewUI();
    renderLineItems();
    if (titleEl) titleEl.innerHTML = '<span>↩️</span> 반품/취소(-) 전표 등록 모드';

    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast('↩️ 마이너스(-) 반품/취소 전표를 준비했습니다. 수량을 확인 후 저장하세요.', 'info');
  }

  function startEditRecord(recordId) {
    var target = state.records.find(function (r) { return r && r.id === recordId; });
    if (!target) return;

    switchTab('register');

    var editIdEl = document.getElementById('edit-record-id');
    var dateEl = document.getElementById('input-date');
    var catEl = document.getElementById('input-category');
    var vendorEl = document.getElementById('input-vendor');
    var summaryEl = document.getElementById('input-summary');
    var amountEl = document.getElementById('input-amount');
    var paymentEl = document.getElementById('input-payment');
    var memoEl = document.getElementById('input-memo');
    var titleEl = document.getElementById('form-mode-title');
    var submitTextEl = document.getElementById('btn-submit-text');

    if (editIdEl) editIdEl.value = target.id;
    if (dateEl) dateEl.value = target.date || getTodayStr();
    if (catEl) catEl.value = target.category || '복사기 부품';
    if (vendorEl) vendorEl.value = target.vendor || '';
    if (summaryEl) summaryEl.value = target.summary || '';
    if (amountEl) amountEl.value = formatNumber(target.amount || 0);
    if (paymentEl) paymentEl.value = target.payment || '세금계산서(월결제)';
    if (memoEl) memoEl.value = target.memo || '';

    state.currentPhotoDataUrl = target.photoDataUrl || '';
    state.currentLineItems = Array.isArray(target.lineItems) ? JSON.parse(JSON.stringify(target.lineItems)) : [];

    setFormRecordType(isRecordReturn(target) ? 'return' : 'purchase', false);
    updatePhotoPreviewUI();
    renderLineItems();

    if (titleEl) titleEl.innerHTML = '<span>✏️</span> 구매 내역 수정 모드';
    if (submitTextEl) submitTextEl.textContent = '수정 내용 저장하기';

    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast('수정할 내역을 불러왔습니다.');
  }

  function deleteRecord(recordId) {
    if (!confirm('이 구매내역을 영구 삭제하시겠습니까?\n(취소 이력을 남기려면 [삭제] 대신 [취소] 버튼을 이용하세요)')) return;
    state.records = state.records.filter(function (r) {
      return r && r.id !== recordId;
    });
    saveLocalRecords();
    deleteRecordFromCloud(recordId);
    renderAllViews();
    showToast('구매내역이 삭제되었습니다.');
  }

  var currentViewingRecordId = null;

  function openPhotoViewer(dataUrl, caption, recordId) {
    if (!dataUrl) return;
    currentViewingRecordId = recordId || null;
    var modal = document.getElementById('modal-photo-viewer');
    var img = document.getElementById('modal-photo-img');
    var cap = document.getElementById('modal-photo-caption');
    if (!modal || !img) return;
    img.src = dataUrl;
    if (cap) cap.textContent = caption || '거래명세서 / 부품 사진';
    modal.classList.remove('hidden');
  }

  // ==================== 화면 렌더링 (헤더, 최근내역, 전체조회, 통계) ====================
  function getCategoryBadgeHtml(cat) {
    if (cat === '복사기 부품') {
      return '<span class="text-[11px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-bold">🖨️ 복사기 부품</span>';
    }
    if (cat === '컴퓨터 부품') {
      return '<span class="text-[11px] px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold">💻 컴퓨터 부품</span>';
    }
    if (cat === '프린터/소모품') {
      return '<span class="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">🖨️ 프린터/소모품</span>';
    }
    if (cat === '공구/자재') {
      return '<span class="text-[11px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-bold">🔧 공구/자재</span>';
    }
    return '<span class="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 font-bold">📦 ' + escapeHtml(cat || '기타') + '</span>';
  }

  function createRecordCardHtml(r) {
    var hasPhoto = Boolean(r.photoDataUrl);
    var hasLineItems = Array.isArray(r.lineItems) && r.lineItems.length > 0;
    var isCancelled = isRecordCancelled(r);
    var isReturn = isRecordReturn(r);
    var lineItemsHtml = '';

    if (hasLineItems) {
      var rows = r.lineItems.map(function (li) {
        var q = parseSignedQty(li.qty, 1);
        var amt = Number(li.amount) || 0;
        var negQtyClass = q < 0 ? 'text-rose-600 font-extrabold' : 'text-slate-800';
        var negAmtClass = amt < 0 ? 'text-rose-600 font-bold' : '';
        return '<div class="flex justify-between text-[11px] text-slate-600 py-0.5 border-b border-slate-100 last:border-0">' +
          '<span class="truncate pr-2">• ' + escapeHtml(li.name) + ' <strong class="' + negQtyClass + '">x' + q + '</strong></span>' +
          '<span class="shrink-0 font-mono ' + negAmtClass + '">' + formatNumber(amt) + '원</span>' +
        '</div>';
      }).join('');
      lineItemsHtml = '<div class="mt-2 bg-slate-50 rounded-lg p-2 border border-slate-200/80">' + rows + '</div>';
    }

    var cardClass = isCancelled
      ? 'bg-slate-50/90 rounded-xl p-3.5 sm:p-4 border border-rose-200/90 opacity-75 transition flex flex-col sm:flex-row gap-3 justify-between'
      : (isReturn
        ? 'bg-rose-50/25 rounded-xl p-3.5 sm:p-4 border border-rose-200 shadow-2xs hover:border-rose-300 transition flex flex-col sm:flex-row gap-3 justify-between'
        : 'bg-white rounded-xl p-3.5 sm:p-4 border border-slate-200 shadow-2xs hover:border-blue-300 transition flex flex-col sm:flex-row gap-3 justify-between');

    var amountClass = isCancelled
      ? 'text-base sm:text-lg font-extrabold text-slate-400 line-through font-mono'
      : (isReturn
        ? 'text-base sm:text-lg font-extrabold text-rose-600 font-mono'
        : 'text-base sm:text-lg font-extrabold text-blue-700 font-mono');

    var statusBadgeHtml = isCancelled
      ? '<span class="text-[11px] px-2 py-0.5 rounded-full bg-rose-600 text-white font-extrabold">🚫 구매취소</span>'
      : (isReturn
        ? '<span class="text-[11px] px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-300 font-extrabold">↩️ 반품/취소(-)</span>'
        : '');

    return (
      '<div class="' + cardClass + '">' +
        '<div class="flex gap-3 flex-1 min-w-0">' +
          (hasPhoto
            ? '<div class="w-16 h-16 sm:w-20 sm:h-20 rounded-lg overflow-hidden bg-slate-900 border border-slate-200 shrink-0 cursor-pointer relative group btn-view-photo" data-id="' + escapeHtml(r.id) + '" title="클릭하여 사진/명세서 확대">' +
                '<img src="' + r.photoDataUrl + '" alt="명세서 썸네일" class="w-full h-full object-cover group-hover:scale-105 transition">' +
                '<span class="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[10px] text-center py-0.5">🔍 확대</span>' +
              '</div>'
            : '<div class="w-12 h-12 sm:w-14 sm:h-14 rounded-xl ' + (isReturn ? 'bg-rose-100 text-rose-500' : 'bg-slate-100 text-slate-400') + ' flex items-center justify-center shrink-0 text-xl">' +
                (isCancelled ? '🚫' : (isReturn ? '↩️' : (r.category === '복사기 부품' ? '🖨️' : (r.category === '컴퓨터 부품' ? '💻' : '🧾')))) +
              '</div>') +
          '<div class="flex-1 min-w-0">' +
            '<div class="flex flex-wrap items-center gap-1.5 mb-1">' +
              statusBadgeHtml +
              '<span class="text-xs font-bold text-slate-500 font-mono">' + escapeHtml(r.date) + '</span>' +
              getCategoryBadgeHtml(r.category) +
              '<button type="button" data-vendor="' + escapeHtml(r.vendor || '기타') + '" class="btn-card-filter-vendor text-xs font-extrabold text-slate-900 bg-slate-100 hover:bg-blue-100 hover:text-blue-800 px-2 py-0.5 rounded-md transition cursor-pointer" title="클릭하여 이 업체 내역만 보기">🏢 ' + escapeHtml(r.vendor) + '</button>' +
              (r.payment ? '<span class="text-[11px] text-slate-400">' + escapeHtml(r.payment) + '</span>' : '') +
            '</div>' +
            '<div class="text-sm sm:text-base font-extrabold break-words ' + (isCancelled ? 'text-slate-400 line-through' : 'text-slate-900') + '">' + escapeHtml(r.summary) + '</div>' +
            (r.memo ? '<div class="text-xs text-slate-500 mt-0.5">📝 ' + escapeHtml(r.memo) + '</div>' : '') +
            lineItemsHtml +
          '</div>' +
        '</div>' +
        '<div class="flex sm:flex-col items-center sm:items-end justify-between border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100 shrink-0 gap-2">' +
          '<div class="' + amountClass + '">' + formatNumber(r.amount) + '원</div>' +
          '<div class="flex items-center gap-1.5 flex-wrap justify-end">' +
            (hasPhoto ? '<button type="button" data-id="' + escapeHtml(r.id) + '" class="btn-view-photo text-xs px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold">명세서 사진</button>' : '') +
            (isCancelled
              ? '<button type="button" data-id="' + escapeHtml(r.id) + '" class="btn-restore-record text-xs px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 font-bold">↩️ 취소복구</button>'
              : '<button type="button" data-id="' + escapeHtml(r.id) + '" class="btn-edit-record text-xs px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-semibold">수정</button>' +
                '<button type="button" data-id="' + escapeHtml(r.id) + '" class="btn-cancel-record text-xs px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 font-bold">취소</button>') +
            '<button type="button" data-id="' + escapeHtml(r.id) + '" class="btn-delete-record text-xs px-2.5 py-1 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 font-semibold">삭제</button>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function bindCardActionEvents(container) {
    if (!container) return;
    container.querySelectorAll('.btn-view-photo').forEach(function (el) {
      el.addEventListener('click', function () {
        var id = el.getAttribute('data-id');
        var rec = state.records.find(function (r) { return r && r.id === id; });
        if (rec && rec.photoDataUrl) {
          openPhotoViewer(rec.photoDataUrl, '[' + rec.date + '] ' + rec.vendor + ' - ' + rec.summary, rec.id);
        }
      });
    });

    container.querySelectorAll('.btn-edit-record').forEach(function (el) {
      el.addEventListener('click', function () {
        var id = el.getAttribute('data-id');
        startEditRecord(id);
      });
    });

    container.querySelectorAll('.btn-cancel-record').forEach(function (el) {
      el.addEventListener('click', function () {
        var id = el.getAttribute('data-id');
        openCancelModal(id);
      });
    });

    container.querySelectorAll('.btn-restore-record').forEach(function (el) {
      el.addEventListener('click', function () {
        var id = el.getAttribute('data-id');
        restoreCancelledRecord(id);
      });
    });

    container.querySelectorAll('.btn-delete-record').forEach(function (el) {
      el.addEventListener('click', function () {
        var id = el.getAttribute('data-id');
        deleteRecord(id);
      });
    });

    container.querySelectorAll('.btn-card-filter-vendor').forEach(function (el) {
      el.addEventListener('click', function () {
        var vName = el.getAttribute('data-vendor');
        if (vName) {
          jumpToHistoryByVendor(vName);
        }
      });
    });
  }

  function getSortedRecords() {
    return state.records.slice().sort(function (a, b) {
      var dA = (a && a.date) ? a.date : '';
      var dB = (b && b.date) ? b.date : '';
      if (dA !== dB) return dB.localeCompare(dA);
      var uA = (a && a.updatedAt) ? a.updatedAt : '';
      var uB = (b && b.updatedAt) ? b.updatedAt : '';
      return uB.localeCompare(uA);
    });
  }

  function renderHeaderSummary() {
    var currentMonth = getTodayStr().slice(0, 7);
    var monthRecords = state.records.filter(function (r) {
      return r && !isRecordCancelled(r) && r.date && r.date.slice(0, 7) === currentMonth;
    });
    var monthSum = monthRecords.reduce(function (acc, cur) {
      return acc + getEffectiveAmount(cur);
    }, 0);

    var uniqueVendors = {};
    var photoCount = 0;
    state.records.forEach(function (r) {
      if (!r) return;
      uniqueVendors[r.vendor || '기타'] = true;
      if (r.photoDataUrl) photoCount += 1;
    });
    var vendorTotalCount = Object.keys(uniqueVendors).length;

    var countEl = document.getElementById('header-month-count');
    var totalEl = document.getElementById('header-month-total');
    var totalCountEl = document.getElementById('header-total-count');
    var vendorCountEl = document.getElementById('header-vendor-count');
    var navHistoryBadge = document.getElementById('nav-badge-history');
    var navVendorsBadge = document.getElementById('nav-badge-vendors');
    var storagePhotoEl = document.getElementById('storage-photo-count');

    if (countEl) countEl.textContent = monthRecords.length + '건';
    if (totalEl) totalEl.textContent = formatNumber(monthSum) + '원';
    if (totalCountEl) totalCountEl.textContent = state.records.length + '건';
    if (vendorCountEl) vendorCountEl.textContent = vendorTotalCount + '개 업체';
    if (navHistoryBadge) navHistoryBadge.textContent = String(state.records.length);
    if (navVendorsBadge) navVendorsBadge.textContent = String(vendorTotalCount);
    if (storagePhotoEl) storagePhotoEl.textContent = '내역 ' + state.records.length + '건 · 사진 ' + photoCount + '장';

    renderVendorDatalist();
  }

  function renderVendorDatalist() {
    var dl = document.getElementById('vendor-datalist');
    if (!dl) return;
    var seen = {};
    var names = [];
    state.records.forEach(function (r) {
      if (r && r.vendor && !seen[r.vendor]) {
        seen[r.vendor] = true;
        names.push(r.vendor);
      }
    });
    state.vendors.forEach(function (v) {
      if (v && !seen[v]) {
        seen[v] = true;
        names.push(v);
      }
    });
    dl.innerHTML = '';
    names.forEach(function (n) {
      var opt = document.createElement('option');
      opt.value = n;
      dl.appendChild(opt);
    });
  }

  function renderRecentPreview() {
    var container = document.getElementById('recent-records-preview');
    if (!container) return;

    var sorted = getSortedRecords().slice(0, 5);
    if (sorted.length === 0) {
      container.innerHTML =
        '<div class="text-center py-8 text-xs sm:text-sm text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">' +
          '아직 등록된 구매이력이 없습니다.<br>위에서 거래명세서 사진을 찍거나 구매내역을 입력해보세요!' +
        '</div>';
      return;
    }

    container.innerHTML = sorted.map(createRecordCardHtml).join('');
    bindCardActionEvents(container);
  }

  function formatDateObj(d) {
    var yyyy = d.getFullYear();
    var mm = String(d.getMonth() + 1).padStart(2, '0');
    var dd = String(d.getDate()).padStart(2, '0');
    return yyyy + '-' + mm + '-' + dd;
  }

  function applyQuickDateRange(rangeKey) {
    var startEl = document.getElementById('filter-start-date');
    var endEl = document.getElementById('filter-end-date');
    var monthEl = document.getElementById('filter-month');
    var periodEl = document.getElementById('filter-quick-period');
    if (!startEl || !endEl) return;

    if (monthEl) monthEl.value = '';

    if (!rangeKey || rangeKey === 'ALL') {
      startEl.value = '';
      endEl.value = '';
      if (periodEl) periodEl.value = 'ALL';
      clearQuickDateRangeHighlight();
      renderHistoryList();
      return;
    }

    var now = new Date();
    var endStr = formatDateObj(now);
    var startStr = endStr;

    if (rangeKey === 'today') {
      startStr = endStr;
    } else if (rangeKey === '7days') {
      var d7 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
      startStr = formatDateObj(d7);
    } else if (rangeKey === '1month') {
      var d30 = new Date(now.getFullYear(), now.getMonth() - 1, now.getDate());
      startStr = formatDateObj(d30);
    } else if (rangeKey === '3months') {
      var d90 = new Date(now.getFullYear(), now.getMonth() - 3, now.getDate());
      startStr = formatDateObj(d90);
    } else if (rangeKey === 'thisMonth') {
      var firstThis = new Date(now.getFullYear(), now.getMonth(), 1);
      startStr = formatDateObj(firstThis);
    } else if (rangeKey === 'lastMonth') {
      var firstLast = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      var lastLast = new Date(now.getFullYear(), now.getMonth(), 0);
      startStr = formatDateObj(firstLast);
      endStr = formatDateObj(lastLast);
    } else if (rangeKey === 'thisYear') {
      startStr = now.getFullYear() + '-01-01';
      endStr = now.getFullYear() + '-12-31';
    }

    startEl.value = startStr;
    endEl.value = endStr;
    if (periodEl && periodEl.value !== rangeKey) {
      periodEl.value = rangeKey;
    }

    document.querySelectorAll('.btn-quick-date-range').forEach(function (btn) {
      if (btn.getAttribute('data-range') === rangeKey) {
        btn.className = 'btn-quick-date-range text-[11px] px-2.5 py-1 rounded-lg bg-blue-600 text-white border border-blue-600 font-bold transition shadow-2xs';
      } else {
        btn.className = 'btn-quick-date-range text-[11px] px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 hover:text-blue-700 text-slate-700 border border-slate-200 font-bold transition';
      }
    });

    renderHistoryList();
  }

  function clearQuickDateRangeHighlight() {
    document.querySelectorAll('.btn-quick-date-range').forEach(function (btn) {
      btn.className = 'btn-quick-date-range text-[11px] px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 hover:text-blue-700 text-slate-700 border border-slate-200 font-bold transition';
    });
  }

  function getFilteredRecords() {
    var kwEl = document.getElementById('filter-keyword');
    var vendorEl = document.getElementById('filter-vendor');
    var catEl = document.getElementById('filter-category');
    var monthEl = document.getElementById('filter-month');
    var startEl = document.getElementById('filter-start-date');
    var endEl = document.getElementById('filter-end-date');

    var kw = (kwEl && kwEl.value.trim()) ? kwEl.value.trim().toLowerCase() : '';
    var selectedVendor = (vendorEl && vendorEl.value) ? vendorEl.value : 'ALL';
    var cat = (catEl && catEl.value) ? catEl.value : 'ALL';
    var month = (monthEl && monthEl.value) ? monthEl.value : '';
    var startDate = (startEl && startEl.value) ? startEl.value : '';
    var endDate = (endEl && endEl.value) ? endEl.value : '';

    return getSortedRecords().filter(function (r) {
      if (!r) return false;
      if (selectedVendor !== 'ALL' && (r.vendor || '기타') !== selectedVendor) return false;
      if (cat !== 'ALL' && r.category !== cat) return false;
      if (month && (!r.date || r.date.slice(0, 7) !== month)) return false;
      if (startDate && (!r.date || r.date < startDate)) return false;
      if (endDate && (!r.date || r.date > endDate)) return false;
      if (kw) {
        var lineText = Array.isArray(r.lineItems)
          ? r.lineItems.map(function (li) { return li.name || ''; }).join(' ')
          : '';
        var haystack = [r.vendor, r.summary, r.memo, r.category, lineText].join(' ').toLowerCase();
        if (haystack.indexOf(kw) === -1) return false;
      }
      return true;
    });
  }

  function formatMonthLabel(ym) {
    if (!ym || ym.length < 7) return '날짜 미지정';
    var parts = ym.split('-');
    return parts[0] + '년 ' + parseInt(parts[1], 10) + '월';
  }

  function formatShortWon(amount) {
    var n = Number(amount) || 0;
    var sign = n < 0 ? '-' : '';
    var abs = Math.abs(n);
    if (abs >= 100000000) return sign + (abs / 100000000).toFixed(1).replace(/\.0$/, '') + '억';
    if (abs >= 10000) return sign + Math.round(abs / 10000).toLocaleString('ko-KR') + '만';
    return formatNumber(n) + '원';
  }

  function renderVendorFilterAndQuickTabs() {
    var vendorSelect = document.getElementById('filter-vendor');
    var quickBar = document.getElementById('vendor-quick-tabs');
    if (!vendorSelect && !quickBar) return;

    var currentSelected = (vendorSelect && vendorSelect.value) ? vendorSelect.value : 'ALL';
    var vendorMap = {};

    state.records.forEach(function (r) {
      if (!r) return;
      var vName = r.vendor || '기타';
      if (!vendorMap[vName]) vendorMap[vName] = { name: vName, count: 0, sum: 0, latestDate: '' };
      vendorMap[vName].count += 1;
      vendorMap[vName].sum += getEffectiveAmount(r);
      if (r.date && r.date > vendorMap[vName].latestDate) {
        vendorMap[vName].latestDate = r.date;
      }
    });

    var sortedVendors = Object.keys(vendorMap).map(function (k) {
      return vendorMap[k];
    }).sort(function (a, b) {
      if (b.sum !== a.sum) return b.sum - a.sum;
      return b.count - a.count;
    });

    if (vendorSelect) {
      vendorSelect.innerHTML = '';
      var allOpt = document.createElement('option');
      allOpt.value = 'ALL';
      allOpt.textContent = '🏢 전체 업체 (' + sortedVendors.length + '개 · ' + state.records.length + '건)';
      vendorSelect.appendChild(allOpt);

      sortedVendors.forEach(function (v) {
        var opt = document.createElement('option');
        opt.value = v.name;
        opt.textContent = v.name + ' (' + v.count + '건 · ' + formatNumber(v.sum) + '원)';
        vendorSelect.appendChild(opt);
      });

      if (currentSelected !== 'ALL' && vendorMap[currentSelected]) {
        vendorSelect.value = currentSelected;
      } else {
        vendorSelect.value = 'ALL';
        currentSelected = 'ALL';
      }
    }

    if (quickBar) {
      var html =
        '<button type="button" data-vendor="ALL" class="vendor-quick-btn shrink-0 text-xs px-3 py-1.5 rounded-full font-bold border transition ' +
          (currentSelected === 'ALL'
            ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
            : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200') +
        '">전체 업체 (' + sortedVendors.length + ')</button>';

      sortedVendors.forEach(function (v) {
        var active = currentSelected === v.name;
        html +=
          '<button type="button" data-vendor="' + escapeHtml(v.name) + '" class="vendor-quick-btn shrink-0 text-xs px-3 py-1.5 rounded-full font-bold border transition ' +
            (active
              ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
              : 'bg-blue-50/70 text-blue-900 border-blue-200 hover:bg-blue-100') +
          '">🏢 ' + escapeHtml(v.name) + ' <span class="' + (active ? 'text-blue-100' : 'text-blue-600/80') + ' font-normal">(' + v.count + '건 · ' + formatShortWon(v.sum) + ')</span></button>';
      });

      quickBar.innerHTML = html;

      quickBar.querySelectorAll('.vendor-quick-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var vVal = btn.getAttribute('data-vendor') || 'ALL';
          if (vendorSelect) vendorSelect.value = vVal;
          // 특정 업체 선택 시 해당 업체 그룹은 펼쳐진 상태로 보여줌
          if (vVal !== 'ALL') {
            delete historyViewState.collapsedGroups['v:' + vVal];
          }
          renderHistoryList();
        });
      });
    }
  }

  function updateHistoryViewModeUI() {
    document.querySelectorAll('.btn-history-view-mode').forEach(function (btn) {
      var mode = btn.getAttribute('data-view-mode');
      if (mode === historyViewState.mode) {
        btn.className = 'btn-history-view-mode px-3 py-1.5 rounded-lg text-xs font-extrabold bg-blue-600 text-white shadow-xs transition flex items-center gap-1';
      } else {
        btn.className = 'btn-history-view-mode px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:text-slate-900 transition flex items-center gap-1';
      }
    });

    var toggleAllBtn = document.getElementById('btn-toggle-all-groups');
    if (toggleAllBtn) {
      if (historyViewState.mode === 'list') {
        toggleAllBtn.classList.add('hidden');
      } else {
        toggleAllBtn.classList.remove('hidden');
      }
    }

    var sortEl = document.getElementById('history-sort-by');
    if (sortEl) {
      sortEl.value = historyViewState.sortBy;
    }
  }

  function updateAdvancedFilterBadge() {
    var catEl = document.getElementById('filter-category');
    var monthEl = document.getElementById('filter-month');
    var startEl = document.getElementById('filter-start-date');
    var endEl = document.getElementById('filter-end-date');
    var badge = document.getElementById('advanced-filter-badge');
    var kwEl = document.getElementById('filter-keyword');
    var clearKwBtn = document.getElementById('btn-clear-keyword');

    if (clearKwBtn && kwEl) {
      if (kwEl.value.trim()) clearKwBtn.classList.remove('hidden');
      else clearKwBtn.classList.add('hidden');
    }

    if (!badge) return;
    var activeCount = 0;
    if (catEl && catEl.value && catEl.value !== 'ALL') activeCount += 1;
    if (monthEl && monthEl.value) activeCount += 1;
    if ((startEl && startEl.value) || (endEl && endEl.value)) activeCount += 1;

    if (activeCount > 0) {
      badge.textContent = String(activeCount);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  function jumpToHistoryByVendor(vendorName) {
    if (!vendorName) return;
    switchTab('history');
    var vendorSelect = document.getElementById('filter-vendor');
    renderVendorFilterAndQuickTabs();
    if (vendorSelect) {
      vendorSelect.value = vendorName;
    }
    delete historyViewState.collapsedGroups['v:' + vendorName];
    renderHistoryList();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderMonthQuickTabs() {
    var tabBar = document.getElementById('month-quick-tabs');
    var monthInput = document.getElementById('filter-month');
    if (!tabBar) return;

    var currentSelectedMonth = (monthInput && monthInput.value) ? monthInput.value : '';
    var monthMap = {};

    state.records.forEach(function (r) {
      if (!r || !r.date || r.date.length < 7) return;
      var ym = r.date.slice(0, 7);
      if (!monthMap[ym]) monthMap[ym] = { count: 0, sum: 0 };
      monthMap[ym].count += 1;
      monthMap[ym].sum += getEffectiveAmount(r);
    });

    var sortedMonths = Object.keys(monthMap).sort(function (a, b) {
      return b.localeCompare(a);
    });

    var html =
      '<button type="button" data-ym="" class="month-quick-btn shrink-0 text-xs px-3 py-1.5 rounded-full font-bold border transition ' +
        (currentSelectedMonth === ''
          ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200') +
      '">전체 월 보기 (' + state.records.length + '건)</button>';

    sortedMonths.forEach(function (ym) {
      var active = currentSelectedMonth === ym;
      html +=
        '<button type="button" data-ym="' + escapeHtml(ym) + '" class="month-quick-btn shrink-0 text-xs px-3 py-1.5 rounded-full font-bold border transition ' +
          (active
            ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
            : 'bg-blue-50/60 text-blue-800 border-blue-200 hover:bg-blue-100') +
        '">📅 ' + escapeHtml(formatMonthLabel(ym)) + ' (' + monthMap[ym].count + '건 · ' + formatNumber(monthMap[ym].sum) + '원)</button>';
    });

    tabBar.innerHTML = html;

    tabBar.querySelectorAll('.month-quick-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var ym = btn.getAttribute('data-ym') || '';
        if (monthInput) monthInput.value = ym;
        var startEl = document.getElementById('filter-start-date');
        var endEl = document.getElementById('filter-end-date');
        var periodEl = document.getElementById('filter-quick-period');
        if (startEl) startEl.value = '';
        if (endEl) endEl.value = '';
        if (periodEl) periodEl.value = 'ALL';
        clearQuickDateRangeHighlight();
        renderHistoryList();
      });
    });
  }

  function renderHistoryList() {
    var container = document.getElementById('history-list-container');
    var countEl = document.getElementById('filtered-count');
    var vendorCountEl = document.getElementById('filtered-vendor-count');
    var sumEl = document.getElementById('filtered-sum');
    var focusBanner = document.getElementById('selected-vendor-focus-banner');
    var focusNameEl = document.getElementById('focus-vendor-name');
    var focusStatsEl = document.getElementById('focus-vendor-stats');
    var vendorSelect = document.getElementById('filter-vendor');
    var toggleAllBtn = document.getElementById('btn-toggle-all-groups');

    if (!container) return;

    updateHistoryViewModeUI();
    renderVendorFilterAndQuickTabs();
    renderMonthQuickTabs();
    updateAdvancedFilterBadge();

    var filtered = getFilteredRecords();
    var totalSum = 0;
    var filteredVendorSet = {};
    filtered.forEach(function (r) {
      totalSum += getEffectiveAmount(r);
      filteredVendorSet[r.vendor || '기타'] = true;
    });

    if (countEl) countEl.textContent = filtered.length + '건';
    if (vendorCountEl) vendorCountEl.textContent = Object.keys(filteredVendorSet).length + '개 업체';
    if (sumEl) sumEl.textContent = formatNumber(totalSum) + '원';

    var activeSingleVendor = (vendorSelect && vendorSelect.value && vendorSelect.value !== 'ALL') ? vendorSelect.value : '';
    if (focusBanner) {
      if (activeSingleVendor) {
        focusBanner.classList.remove('hidden');
        if (focusNameEl) focusNameEl.textContent = activeSingleVendor;
        if (focusStatsEl) focusStatsEl.textContent = '조회된 내역 ' + filtered.length + '건 · 합계 ' + formatNumber(totalSum) + '원';
      } else {
        focusBanner.classList.add('hidden');
      }
    }

    if (filtered.length === 0) {
      container.innerHTML =
        '<div class="bg-white rounded-2xl p-10 text-center text-sm text-slate-400 border border-slate-200 space-y-2">' +
          '<div class="text-2xl">🔍</div>' +
          '<div>조건에 맞는 구매이력이 없습니다.</div>' +
        '</div>';
      return;
    }

    var mode = historyViewState.mode || 'vendor';
    var sortBy = historyViewState.sortBy || 'amount_desc';

    if (mode === 'vendor') {
      // 업체(거래처)별 그룹핑 보기
      var vGroups = [];
      var vMap = {};

      filtered.forEach(function (r) {
        var vName = r.vendor || '기타';
        if (!vMap[vName]) {
          vMap[vName] = {
            key: 'v:' + vName,
            vendor: vName,
            records: [],
            sum: 0,
            latestDate: '',
            months: {}
          };
          vGroups.push(vMap[vName]);
        }
        var g = vMap[vName];
        g.records.push(r);
        var effAmt = getEffectiveAmount(r);
        g.sum += effAmt;
        if (r.date && r.date > g.latestDate) g.latestDate = r.date;
        var ym = (r.date && r.date.length >= 7) ? r.date.slice(0, 7) : '기타';
        if (!g.months[ym]) g.months[ym] = { count: 0, sum: 0 };
        g.months[ym].count += 1;
        g.months[ym].sum += effAmt;
      });

      vGroups.sort(function (a, b) {
        if (sortBy === 'date_desc') return (b.latestDate || '').localeCompare(a.latestDate || '');
        if (sortBy === 'count_desc') return b.records.length - a.records.length || b.sum - a.sum;
        if (sortBy === 'name_asc') return a.vendor.localeCompare(b.vendor, 'ko');
        return b.sum - a.sum || b.records.length - a.records.length;
      });

      var allCollapsed = vGroups.length > 0 && vGroups.every(function (g) {
        return !!historyViewState.collapsedGroups[g.key];
      });
      if (toggleAllBtn) {
        toggleAllBtn.textContent = allCollapsed ? '모두 펼치기' : '모두 접기';
      }

      container.innerHTML = vGroups.map(function (g) {
        var isCollapsed = !activeSingleVendor && !!historyViewState.collapsedGroups[g.key];
        var sortedMonths = Object.keys(g.months).sort(function (a, b) { return b.localeCompare(a); });
        var monthBadgesHtml = sortedMonths.slice(0, 6).map(function (ym) {
          var m = g.months[ym];
          return '<span class="text-[11px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-semibold whitespace-nowrap">' +
            escapeHtml(ym === '기타' ? '날짜미상' : ym.replace('-', '.')) + ': ' + m.count + '건 (' + formatShortWon(m.sum) + ')' +
          '</span>';
        }).join('');

        return (
          '<div class="vendor-group-card bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden ' + (isCollapsed ? 'vendor-group-collapsed' : '') + '">' +
            '<div data-group-key="' + escapeHtml(g.key) + '" class="btn-toggle-group cursor-pointer select-none px-4 py-3 bg-slate-900 text-white hover:bg-slate-800 transition flex flex-wrap items-center justify-between gap-2">' +
              '<div class="flex items-center gap-2 min-w-0 flex-1">' +
                '<span class="vendor-group-chevron text-xs text-slate-400 shrink-0">▼</span>' +
                '<span class="text-sm sm:text-base font-extrabold tracking-tight truncate">🏢 ' + escapeHtml(g.vendor) + '</span>' +
                '<span class="text-[11px] px-2 py-0.5 rounded-full bg-blue-500/25 text-blue-200 border border-blue-400/30 font-bold shrink-0">' + g.records.length + '건</span>' +
                (g.latestDate ? '<span class="hidden sm:inline text-[11px] text-slate-400 font-mono shrink-0">최근 ' + escapeHtml(g.latestDate) + '</span>' : '') +
              '</div>' +
              '<div class="flex items-center gap-2 shrink-0">' +
                '<span class="text-sm sm:text-base font-extrabold text-emerald-400 font-mono">' + formatNumber(g.sum) + '원</span>' +
                (!activeSingleVendor
                  ? '<button type="button" data-focus-vendor="' + escapeHtml(g.vendor) + '" class="btn-group-focus-vendor text-[11px] px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-bold transition" title="이 업체만 집중해서 보기">이 업체만</button>'
                  : '') +
                '<button type="button" data-csv-vendor="' + escapeHtml(g.vendor) + '" class="btn-group-csv-vendor text-[11px] px-2 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/30 font-bold transition" title="이 업체 조회내역 엑셀 다운로드">엑셀</button>' +
              '</div>' +
            '</div>' +
            '<div class="group-body ' + (isCollapsed ? 'hidden' : '') + ' p-3 bg-slate-50/70 space-y-2.5">' +
              (sortedMonths.length > 1
                ? '<div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 border-b border-slate-200/80">' +
                    '<span class="text-[11px] font-bold text-slate-400 shrink-0">월별 요약:</span>' +
                    monthBadgesHtml +
                  '</div>'
                : '') +
              g.records.map(createRecordCardHtml).join('') +
            '</div>' +
          '</div>'
        );
      }).join('');

      container.querySelectorAll('.btn-toggle-group').forEach(function (hdr) {
        hdr.addEventListener('click', function (e) {
          if (e.target.closest('button')) return;
          var key = hdr.getAttribute('data-group-key');
          if (!key) return;
          if (historyViewState.collapsedGroups[key]) {
            delete historyViewState.collapsedGroups[key];
          } else {
            historyViewState.collapsedGroups[key] = true;
          }
          renderHistoryList();
        });
      });

      container.querySelectorAll('.btn-group-focus-vendor').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          var vName = btn.getAttribute('data-focus-vendor');
          if (vName && vendorSelect) {
            vendorSelect.value = vName;
            delete historyViewState.collapsedGroups['v:' + vName];
            renderHistoryList();
          }
        });
      });

      container.querySelectorAll('.btn-group-csv-vendor').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          var vName = btn.getAttribute('data-csv-vendor');
          var targetRecs = filtered.filter(function (r) { return (r.vendor || '기타') === vName; });
          exportRecordsToCsv(targetRecs, vName);
        });
      });

      bindCardActionEvents(container);
      return;
    }

    if (mode === 'list') {
      // 그룹 없는 단순 목록 (최신순 또는 금액 높은순)
      var flatList = filtered.slice();
      if (sortBy === 'amount_desc') {
        flatList.sort(function (a, b) {
          return (Number(b.amount) || 0) - (Number(a.amount) || 0);
        });
      } else if (sortBy === 'name_asc') {
        flatList.sort(function (a, b) {
          return (a.vendor || '').localeCompare(b.vendor || '', 'ko');
        });
      }
      container.innerHTML = '<div class="space-y-2.5">' + flatList.map(createRecordCardHtml).join('') + '</div>';
      bindCardActionEvents(container);
      return;
    }

    // 월별(YYYY-MM) 그룹핑 보기
    var groups = [];
    var groupMap = {};

    filtered.forEach(function (r) {
      var ym = (r && r.date && r.date.length >= 7) ? r.date.slice(0, 7) : '기타';
      if (!groupMap[ym]) {
        groupMap[ym] = { key: 'm:' + ym, ym: ym, records: [], sum: 0 };
        groups.push(groupMap[ym]);
      }
      groupMap[ym].records.push(r);
      groupMap[ym].sum += getEffectiveAmount(r);
    });

    var allMonthsCollapsed = groups.length > 0 && groups.every(function (g) {
      return !!historyViewState.collapsedGroups[g.key];
    });
    if (toggleAllBtn) {
      toggleAllBtn.textContent = allMonthsCollapsed ? '모두 펼치기' : '모두 접기';
    }

    container.innerHTML = groups.map(function (g) {
      var isCollapsed = !!historyViewState.collapsedGroups[g.key];
      return (
        '<div class="vendor-group-card bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden ' + (isCollapsed ? 'vendor-group-collapsed' : '') + '">' +
          '<div data-group-key="' + escapeHtml(g.key) + '" class="btn-toggle-group cursor-pointer select-none flex items-center justify-between bg-slate-800 hover:bg-slate-700 text-white px-4 py-2.5 transition">' +
            '<div class="flex items-center gap-2">' +
              '<span class="vendor-group-chevron text-xs text-slate-400">▼</span>' +
              '<span class="text-sm">🗓️</span>' +
              '<span class="text-sm sm:text-base font-extrabold tracking-tight">' + escapeHtml(formatMonthLabel(g.ym)) + ' 구매내역</span>' +
              '<span class="text-xs px-2 py-0.5 rounded-full bg-white/15 text-slate-200 font-bold">' + g.records.length + '건</span>' +
            '</div>' +
            '<div class="text-xs sm:text-sm font-bold text-slate-300">' +
              '월 합계: <strong class="text-emerald-400 font-extrabold font-mono text-sm sm:text-base">' + formatNumber(g.sum) + '원</strong>' +
            '</div>' +
          '</div>' +
          '<div class="group-body ' + (isCollapsed ? 'hidden' : '') + ' p-3 bg-slate-50/70 space-y-2.5">' +
            g.records.map(createRecordCardHtml).join('') +
          '</div>' +
        '</div>'
      );
    }).join('');

    container.querySelectorAll('.btn-toggle-group').forEach(function (hdr) {
      hdr.addEventListener('click', function () {
        var key = hdr.getAttribute('data-group-key');
        if (!key) return;
        if (historyViewState.collapsedGroups[key]) {
          delete historyViewState.collapsedGroups[key];
        } else {
          historyViewState.collapsedGroups[key] = true;
        }
        renderHistoryList();
      });
    });

    bindCardActionEvents(container);
  }

  var selectedStatVendor = null;
  var selectedStatVendorMonth = '';

  function openVendorStatDetail(vendorName, ymFilter) {
    selectedStatVendor = vendorName || null;
    selectedStatVendorMonth = ymFilter || '';
    renderStatsView();
    var panel = document.getElementById('stat-vendor-detail-panel');
    if (panel && !panel.classList.contains('hidden')) {
      panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function renameOrMergeVendor(oldVendorName) {
    if (!oldVendorName) return;
    var inputName = window.prompt(
      '✏️ 거래처명 일괄 변경 / 통합\n\n[' + oldVendorName + '] 거래처의 이름을 무엇으로 변경(또는 기존 거래처로 통합)하시겠습니까?\n(기존 거래처명을 입력하면 두 거래처 내역이 하나로 자동 합쳐집니다)',
      oldVendorName
    );
    if (inputName === null) return;
    var newVendorName = applyStandardVendorSpelling(inputName);
    if (!newVendorName || newVendorName === oldVendorName) return;

    var updatedCount = 0;
    state.records.forEach(function (r) {
      if (r && (r.vendor || '기타') === oldVendorName) {
        r.vendor = newVendorName;
        r.updatedAt = new Date().toISOString();
        syncRecordToCloud(r);
        updatedCount += 1;
      }
    });

    var vIdx = state.vendors.indexOf(oldVendorName);
    if (vIdx !== -1) {
      if (state.vendors.indexOf(newVendorName) !== -1) {
        state.vendors.splice(vIdx, 1);
      } else {
        state.vendors[vIdx] = newVendorName;
      }
      try {
        localStorage.setItem(STORAGE_KEYS.VENDORS, JSON.stringify(state.vendors));
      } catch (e) {}
    }

    cleanupAndMergeDuplicateVendors(true);
    saveLocalRecords();
    syncSharedConfigToCloud();

    selectedStatVendor = newVendorName;
    var filterVendorEl = document.getElementById('filter-vendor');
    if (filterVendorEl && filterVendorEl.value === oldVendorName) {
      filterVendorEl.value = newVendorName;
    }
    renderAllViews();
    showToast('✅ [' + oldVendorName + '] → [' + newVendorName + '] (' + updatedCount + '건) 통합 완료!');
  }

  function reextractVendorsFromPhotos(targetVendorName) {
    var cleanKey = String(state.geminiApiKey || '').replace(/\s+/g, '');
    if (!cleanKey) {
      showToast('AI 재인식을 위해 먼저 [설정/연동]에서 Gemini API 키를 확인해주세요.', 'info');
      openSettingsModal();
      return;
    }

    var targets = state.records.filter(function (r) {
      return r && (r.vendor || '기타') === targetVendorName && r.photoDataUrl && r.photoDataUrl.indexOf('data:image/') === 0;
    });

    if (targets.length === 0) {
      showToast('첨부된 명세서 사진이 있는 내역이 없습니다. 개별 내역의 [수정] 버튼을 눌러 거래처를 직접 변경해주세요.', 'error');
      return;
    }

    var btn = document.getElementById('btn-reextract-vendor-from-photos');
    var origHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ 0/' + targets.length + '건 분석 중...';
    }

    var myComp = state.myCompanyName || '하영통신';
    var updatedCount = 0;
    var failedCount = 0;
    var movedDetails = [];
    var seq = Promise.resolve();

    targets.forEach(function (rec, idx) {
      seq = seq.then(function () {
        if (btn) btn.textContent = '⏳ ' + (idx + 1) + '/' + targets.length + '건 공급자 찾는 중...';
        var base64Data = rec.photoDataUrl.split(',')[1];
        var mimeMatch = rec.photoDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
        var mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

        var promptText = [
          '한국 거래명세서 이미지입니다.',
          '"' + myComp + '"은 우리 회사(공급받는자/구매자)이므로 절대로 추출하지 마세요.',
          '이 명세서에서 물건을 판매하고 발행한 실제 [공급자] 칸의 상호명만 찾아 순수 JSON으로 출력하세요:',
          '{"vendor":"실제공급자상호명"}'
        ].join('\n');

        var requestBody = {
          contents: [{
            parts: [
              { text: promptText },
              { inline_data: { mime_type: mimeType, data: base64Data } }
            ]
          }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 256
          }
        };

        return callGeminiModelWithFallback(cleanKey, requestBody)
          .then(function (data) {
            var rawText = '';
            if (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts[0]) {
              rawText = data.candidates[0].content.parts[0].text || '';
            }
            rawText = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
            var jsonStart = rawText.indexOf('{');
            var jsonEnd = rawText.lastIndexOf('}');
            if (jsonStart !== -1 && jsonEnd !== -1 && jsonEnd > jsonStart) {
              rawText = rawText.substring(jsonStart, jsonEnd + 1);
            }
            var parsed = JSON.parse(rawText);
            var foundVendor = parsed && parsed.vendor ? normalizeVendorName(parsed.vendor) : '';
            if (foundVendor && !isMyCompanyName(foundVendor)) {
              rec.vendor = foundVendor;
              rec.updatedAt = new Date().toISOString();
              rememberVendor(foundVendor);
              syncRecordToCloud(rec);
              updatedCount += 1;
              movedDetails.push({
                date: rec.date || '',
                summary: rec.summary || '',
                amount: Number(rec.amount) || 0,
                newVendor: foundVendor
              });
            } else {
              failedCount += 1;
            }
          })
          .catch(function () {
            failedCount += 1;
          });
      });
    });

    seq.finally(function () {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
      saveLocalRecords();

      var resultBanner = document.getElementById('reextract-result-banner');
      var resultTitle = document.getElementById('reextract-result-title');
      var resultList = document.getElementById('reextract-result-list');
      if (resultBanner && resultList && movedDetails.length > 0) {
        resultBanner.classList.remove('hidden');
        if (resultTitle) {
          resultTitle.textContent = '총 ' + updatedCount + '건이 실제 공급자(거래처)로 이동되었습니다! (명세서 사진 그대로 유지됨)';
        }
        resultList.innerHTML = movedDetails.map(function (md) {
          return (
            '<div class="flex flex-wrap items-center justify-between gap-2 bg-white/90 px-3 py-2 rounded-xl border border-emerald-200">' +
              '<div class="truncate">' +
                '<span class="font-mono text-slate-500 mr-1.5">' + escapeHtml(md.date) + '</span>' +
                '<span class="font-bold text-slate-800">' + escapeHtml(md.summary) + '</span>' +
                '<span class="text-slate-500 ml-1.5">(' + formatNumber(md.amount) + '원)</span>' +
              '</div>' +
              '<button type="button" data-jump-vendor="' + escapeHtml(md.newVendor) + '" class="btn-jump-reextracted-vendor px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[11px] shrink-0">' +
                '🏢 ' + escapeHtml(md.newVendor) + ' 보기 →' +
              '</button>' +
            '</div>'
          );
        }).join('');

        resultList.querySelectorAll('.btn-jump-reextracted-vendor').forEach(function (jBtn) {
          jBtn.addEventListener('click', function () {
            var vName = jBtn.getAttribute('data-jump-vendor');
            if (vName) openVendorStatDetail(vName, '');
          });
        });
      }

      // 이동된 첫 번째 거래처 상세를 자동으로 열어 사진과 내역이 그대로 유지됨을 즉시 확인시켜 줌
      if (movedDetails.length > 0) {
        selectedStatVendor = movedDetails[0].newVendor;
        selectedStatVendorMonth = '';
      }

      renderAllViews();
      if (updatedCount > 0) {
        showToast('✅ 총 ' + updatedCount + '건의 실제 공급자를 찾아 이동했습니다! (사진 유지됨)' + (failedCount > 0 ? ' (확인필요 ' + failedCount + '건)' : ''), 'info');
      } else {
        showToast('⚠️ 사진에서 실제 공급자를 찾지 못했습니다. 개별 [수정] 버튼으로 확인해주세요.', 'error');
      }
    });
  }

  function renderVendorDetailPanel() {
    var panel = document.getElementById('stat-vendor-detail-panel');
    var titleEl = document.getElementById('stat-vendor-detail-title');
    var summaryEl = document.getElementById('stat-vendor-detail-summary');
    var monthlyBreakdownEl = document.getElementById('stat-vendor-monthly-breakdown');
    var recordsHeadingEl = document.getElementById('stat-vendor-records-heading');
    var showAllMonthsBtn = document.getElementById('btn-vendor-detail-show-all-months');
    var recordsContainer = document.getElementById('stat-vendor-detail-records');

    if (!panel || !recordsContainer || !monthlyBreakdownEl) return;

    if (!selectedStatVendor) {
      panel.classList.add('hidden');
      return;
    }

    var vendorRecords = getSortedRecords().filter(function (r) {
      return r && (r.vendor || '기타') === selectedStatVendor;
    });

    if (vendorRecords.length === 0) {
      panel.classList.add('hidden');
      selectedStatVendor = null;
      return;
    }

    panel.classList.remove('hidden');

    var totalVendorAmt = 0;
    var vendorMonthMap = {};

    vendorRecords.forEach(function (r) {
      var amt = getEffectiveAmount(r);
      totalVendorAmt += amt;
      var ym = (r.date && r.date.length >= 7) ? r.date.slice(0, 7) : '기타';
      if (!vendorMonthMap[ym]) vendorMonthMap[ym] = { count: 0, amount: 0 };
      if (!isRecordCancelled(r)) vendorMonthMap[ym].count += 1;
      vendorMonthMap[ym].amount += amt;
    });

    if (titleEl) titleEl.textContent = '🏢 ' + selectedStatVendor;
    if (summaryEl) {
      summaryEl.innerHTML =
        '총 누적 <strong>' + vendorRecords.length + '건</strong> · 누적 합계 <strong class="text-blue-700 font-mono">' +
        formatNumber(totalVendorAmt) + '원</strong>';
    }

    var warningBanner = document.getElementById('vendor-mycompany-warning-banner');
    var warningTitle = document.getElementById('vendor-mycompany-warning-title');
    if (warningBanner) {
      if (isMyCompanyName(selectedStatVendor) || selectedStatVendor === '공급자 확인필요') {
        warningBanner.classList.remove('hidden');
        if (warningTitle) {
          warningTitle.textContent = '[' + selectedStatVendor + ']은(는) 우리 회사(공급받는자)로 잘못 인식된 내역(' + vendorRecords.length + '건)입니다.';
        }
      } else {
        warningBanner.classList.add('hidden');
      }
    }

    // 이 거래처의 월별 구매 현황 카드 렌더링
    var sortedVendorMonths = Object.keys(vendorMonthMap).sort(function (a, b) {
      return b.localeCompare(a);
    });

    monthlyBreakdownEl.innerHTML = sortedVendorMonths.map(function (ym) {
      var mObj = vendorMonthMap[ym];
      var isSelectedMonth = selectedStatVendorMonth === ym;
      return (
        '<button type="button" data-vendor-ym="' + escapeHtml(ym) + '" class="btn-vendor-month-card text-left p-3 rounded-xl border transition ' +
          (isSelectedMonth
            ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
            : 'bg-slate-50 hover:bg-blue-50/70 text-slate-800 border-slate-200 hover:border-blue-300') +
        '">' +
          '<div class="flex items-center justify-between text-xs font-bold">' +
            '<span>🗓️ ' + escapeHtml(formatMonthLabel(ym)) + '</span>' +
            '<span class="' + (isSelectedMonth ? 'text-blue-100' : 'text-slate-400') + '">' + mObj.count + '건</span>' +
          '</div>' +
          '<div class="text-sm sm:text-base font-extrabold font-mono mt-1 ' + (isSelectedMonth ? 'text-white' : 'text-blue-700') + '">' +
            formatNumber(mObj.amount) + '원' +
          '</div>' +
        '</button>'
      );
    }).join('');

    monthlyBreakdownEl.querySelectorAll('.btn-vendor-month-card').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var ym = btn.getAttribute('data-vendor-ym') || '';
        selectedStatVendorMonth = (selectedStatVendorMonth === ym) ? '' : ym;
        renderVendorDetailPanel();
      });
    });

    // 개별 세부내역 필터링 (특정 월 클릭 시 해당 월만, 아니면 전체 누적)
    var displayRecords = selectedStatVendorMonth
      ? vendorRecords.filter(function (r) {
          var ym = (r.date && r.date.length >= 7) ? r.date.slice(0, 7) : '기타';
          return ym === selectedStatVendorMonth;
        })
      : vendorRecords;

    if (recordsHeadingEl) {
      if (selectedStatVendorMonth) {
        var subSum = displayRecords.reduce(function (a, c) { return a + getEffectiveAmount(c); }, 0);
        recordsHeadingEl.innerHTML =
          '<span>📋</span> <span>[' + escapeHtml(selectedStatVendor) + '] ' +
          escapeHtml(formatMonthLabel(selectedStatVendorMonth)) + ' 구매 세부내역 (' +
          displayRecords.length + '건 · ' + formatNumber(subSum) + '원)</span>';
      } else {
        recordsHeadingEl.innerHTML =
          '<span>📋</span> <span>[' + escapeHtml(selectedStatVendor) + '] 누적 구매 개별 세부내역 (전체 ' +
          displayRecords.length + '건)</span>';
      }
    }

    if (showAllMonthsBtn) {
      if (selectedStatVendorMonth) {
        showAllMonthsBtn.classList.remove('hidden');
      } else {
        showAllMonthsBtn.classList.add('hidden');
      }
    }

    recordsContainer.innerHTML = displayRecords.map(createRecordCardHtml).join('');
    bindCardActionEvents(recordsContainer);
  }

  function renderStatsView() {
    var totalAmount = 0;
    var copierAmount = 0;
    var pcAmount = 0;
    var vendorMap = {};
    var catMap = {};
    var monthStatMap = {};
    var vendorMonthMatrix = {}; // vendor -> { ym -> { count, amount } }

    var activeRecordCount = 0;
    state.records.forEach(function (r) {
      if (!r || isRecordCancelled(r)) return;
      activeRecordCount += 1;
      var amt = Number(r.amount) || 0;
      totalAmount += amt;
      if (r.category === '복사기 부품') copierAmount += amt;
      if (r.category === '컴퓨터 부품') pcAmount += amt;

      var vName = r.vendor || '기타';
      if (!vendorMap[vName]) vendorMap[vName] = { count: 0, amount: 0 };
      vendorMap[vName].count += 1;
      vendorMap[vName].amount += amt;

      var cName = r.category || '기타';
      if (!catMap[cName]) catMap[cName] = { count: 0, amount: 0 };
      catMap[cName].count += 1;
      catMap[cName].amount += amt;

      var ym = (r.date && r.date.length >= 7) ? r.date.slice(0, 7) : '기타';
      if (!monthStatMap[ym]) monthStatMap[ym] = { count: 0, amount: 0, copier: 0, pc: 0 };
      monthStatMap[ym].count += 1;
      monthStatMap[ym].amount += amt;
      if (r.category === '복사기 부품') monthStatMap[ym].copier += amt;
      if (r.category === '컴퓨터 부품') monthStatMap[ym].pc += amt;

      if (!vendorMonthMatrix[vName]) vendorMonthMatrix[vName] = {};
      if (!vendorMonthMatrix[vName][ym]) vendorMonthMatrix[vName][ym] = { count: 0, amount: 0 };
      vendorMonthMatrix[vName][ym].count += 1;
      vendorMonthMatrix[vName][ym].amount += amt;
    });

    var totalAmtEl = document.getElementById('stat-total-amount');
    var totalCntEl = document.getElementById('stat-total-count');
    var copierAmtEl = document.getElementById('stat-copier-amount');
    var copierRatioEl = document.getElementById('stat-copier-ratio');
    var pcAmtEl = document.getElementById('stat-pc-amount');
    var pcRatioEl = document.getElementById('stat-pc-ratio');

    var cancelledCount = state.records.length - activeRecordCount;
    if (totalAmtEl) totalAmtEl.textContent = formatNumber(totalAmount) + '원';
    if (totalCntEl) totalCntEl.textContent = '유효 ' + activeRecordCount + '건' + (cancelledCount > 0 ? ' (취소 ' + cancelledCount + '건 제외)' : ' 기록됨');
    if (copierAmtEl) copierAmtEl.textContent = formatNumber(copierAmount) + '원';
    if (copierRatioEl) {
      var cRatio = totalAmount > 0 ? Math.round((copierAmount / totalAmount) * 100) : 0;
      copierRatioEl.textContent = '전체의 ' + cRatio + '%';
    }
    if (pcAmtEl) pcAmtEl.textContent = formatNumber(pcAmount) + '원';
    if (pcRatioEl) {
      var pRatio = totalAmount > 0 ? Math.round((pcAmount / totalAmount) * 100) : 0;
      pcRatioEl.textContent = '전체의 ' + pRatio + '%';
    }

    // 거래처별 리스트 (클릭 시 개별 세부사항 표시 + 검색 필터)
    var vendorSearchEl = document.getElementById('vendor-tab-search');
    var vendorSearchKw = (vendorSearchEl && vendorSearchEl.value.trim()) ? vendorSearchEl.value.trim().toLowerCase() : '';

    var vendorEntries = Object.keys(vendorMap).map(function (k) {
      return { name: k, count: vendorMap[k].count, amount: vendorMap[k].amount };
    }).sort(function (a, b) { return b.amount - a.amount; });

    var visibleVendorEntries = vendorSearchKw
      ? vendorEntries.filter(function (v) { return v.name.toLowerCase().indexOf(vendorSearchKw) !== -1; })
      : vendorEntries;

    var vendorListEl = document.getElementById('stat-vendor-list');
    if (vendorListEl) {
      if (visibleVendorEntries.length === 0) {
        vendorListEl.innerHTML = '<div class="col-span-full text-xs text-slate-400 py-6 text-center">일치하는 거래처가 없습니다.</div>';
      } else {
        vendorListEl.innerHTML = visibleVendorEntries.map(function (v) {
          var pct = totalAmount > 0 && v.amount > 0 ? Math.min(100, Math.max(4, Math.round((v.amount / totalAmount) * 100))) : 0;
          var isSelected = selectedStatVendor === v.name;
          return (
            '<div data-vendor-name="' + escapeHtml(v.name) + '" class="stat-vendor-row cursor-pointer p-2.5 rounded-xl border transition space-y-1.5 ' +
              (isSelected
                ? 'bg-blue-50/90 border-blue-500 ring-2 ring-blue-500/20'
                : 'bg-slate-50/60 hover:bg-blue-50/40 border-slate-200/80 hover:border-blue-300') +
            '" title="클릭하여 ' + escapeHtml(v.name) + ' 세부 구매내역 보기">' +
              '<div class="flex justify-between items-center text-xs">' +
                '<span class="font-extrabold text-slate-900 flex items-center gap-1">' +
                  '<span>🏢 ' + escapeHtml(v.name) + '</span>' +
                  '<span class="text-slate-400 font-normal">(' + v.count + '건)</span>' +
                  '<span class="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-bold ml-1">상세보기</span>' +
                '</span>' +
                '<span class="font-extrabold text-blue-700 font-mono">' + formatNumber(v.amount) + '원</span>' +
              '</div>' +
              '<div class="w-full bg-slate-200/80 h-2 rounded-full overflow-hidden">' +
                '<div class="bg-blue-600 h-full rounded-full" style="width:' + pct + '%"></div>' +
              '</div>' +
            '</div>'
          );
        }).join('');

        vendorListEl.querySelectorAll('.stat-vendor-row').forEach(function (row) {
          row.addEventListener('click', function () {
            var vName = row.getAttribute('data-vendor-name');
            if (selectedStatVendor === vName && !selectedStatVendorMonth) {
              selectedStatVendor = null;
              renderStatsView();
            } else {
              openVendorStatDetail(vName, '');
            }
          });
        });
      }
    }

    // 선택한 거래처 상세 패널 업데이트
    renderVendorDetailPanel();

    // 거래처별 × 월별 구매 현황 종합 매트릭스 테이블 렌더링
    var matrixEl = document.getElementById('stat-vendor-monthly-matrix');
    if (matrixEl) {
      var allMonthsSorted = Object.keys(monthStatMap).sort(function (a, b) {
        return b.localeCompare(a);
      });

      if (vendorEntries.length === 0 || allMonthsSorted.length === 0) {
        matrixEl.innerHTML = '<div class="text-xs text-slate-400 py-4 text-center">데이터가 없습니다.</div>';
      } else {
        var thMonths = allMonthsSorted.map(function (ym) {
          return '<th class="px-3 py-2.5 text-right font-extrabold text-slate-700 whitespace-nowrap border-b border-slate-200 bg-slate-100">' + escapeHtml(formatMonthLabel(ym)) + '</th>';
        }).join('');

        var tbodyRows = vendorEntries.map(function (v) {
          var isSelected = selectedStatVendor === v.name;
          var monthCells = allMonthsSorted.map(function (ym) {
            var cell = vendorMonthMatrix[v.name] && vendorMonthMatrix[v.name][ym];
            if (!cell || cell.amount === 0) {
              return '<td class="px-3 py-2.5 text-right text-slate-300 font-mono border-b border-slate-100">-</td>';
            }
            var isCellSelected = isSelected && selectedStatVendorMonth === ym;
            return (
              '<td data-matrix-vendor="' + escapeHtml(v.name) + '" data-matrix-ym="' + escapeHtml(ym) + '" class="matrix-cell-btn cursor-pointer px-3 py-2.5 text-right border-b border-slate-100 hover:bg-blue-50 transition ' +
                (isCellSelected ? 'bg-blue-100/80 font-extrabold' : '') +
              '" title="클릭하여 ' + escapeHtml(v.name) + '의 ' + escapeHtml(formatMonthLabel(ym)) + ' 내역 보기">' +
                '<div class="font-bold text-slate-900 font-mono">' + formatNumber(cell.amount) + '원</div>' +
                '<div class="text-[10px] text-slate-400">' + cell.count + '건</div>' +
              '</td>'
            );
          }).join('');

          return (
            '<tr class="hover:bg-slate-50/80 transition ' + (isSelected ? 'bg-blue-50/40' : '') + '">' +
              '<td data-matrix-vendor="' + escapeHtml(v.name) + '" data-matrix-ym="" class="matrix-cell-btn cursor-pointer px-3 py-2.5 font-extrabold text-slate-900 whitespace-nowrap border-b border-r border-slate-200 hover:text-blue-600">' +
                '🏢 ' + escapeHtml(v.name) +
              '</td>' +
              '<td data-matrix-vendor="' + escapeHtml(v.name) + '" data-matrix-ym="" class="matrix-cell-btn cursor-pointer px-3 py-2.5 text-right font-extrabold text-blue-700 font-mono whitespace-nowrap border-b border-r border-slate-200 bg-blue-50/30">' +
                formatNumber(v.amount) + '원 <span class="text-[10px] text-slate-400 font-sans">(' + v.count + '건)</span>' +
              '</td>' +
              monthCells +
            '</tr>'
          );
        }).join('');

        matrixEl.innerHTML =
          '<table class="w-full text-xs border-collapse border border-slate-200 rounded-xl overflow-hidden">' +
            '<thead>' +
              '<tr>' +
                '<th class="px-3 py-2.5 text-left font-extrabold text-slate-800 whitespace-nowrap border-b border-r border-slate-200 bg-slate-100">거래처명</th>' +
                '<th class="px-3 py-2.5 text-right font-extrabold text-blue-800 whitespace-nowrap border-b border-r border-slate-200 bg-blue-50">누적 합계</th>' +
                thMonths +
              '</tr>' +
            '</thead>' +
            '<tbody>' + tbodyRows + '</tbody>' +
          '</table>';

        matrixEl.querySelectorAll('.matrix-cell-btn').forEach(function (cellEl) {
          cellEl.addEventListener('click', function () {
            var vName = cellEl.getAttribute('data-matrix-vendor');
            var ym = cellEl.getAttribute('data-matrix-ym') || '';
            openVendorStatDetail(vName, ym);
          });
        });
      }
    }

    // 카테고리별 리스트
    var catListEl = document.getElementById('stat-category-list');
    if (catListEl) {
      var catEntries = Object.keys(catMap).map(function (k) {
        return { name: k, count: catMap[k].count, amount: catMap[k].amount };
      }).sort(function (a, b) { return b.amount - a.amount; });

      if (catEntries.length === 0) {
        catListEl.innerHTML = '<div class="text-xs text-slate-400 py-4 text-center">데이터가 없습니다.</div>';
      } else {
        catListEl.innerHTML = catEntries.map(function (c) {
          var pct = totalAmount > 0 && c.amount > 0 ? Math.min(100, Math.max(4, Math.round((c.amount / totalAmount) * 100))) : 0;
          return (
            '<div class="space-y-1">' +
              '<div class="flex justify-between text-xs">' +
                '<span class="font-bold text-slate-800">' + escapeHtml(c.name) + ' <span class="text-slate-400 font-normal">(' + c.count + '건)</span></span>' +
                '<span class="font-extrabold text-indigo-700 font-mono">' + formatNumber(c.amount) + '원</span>' +
              '</div>' +
              '<div class="w-full bg-slate-100 h-2 rounded-full overflow-hidden">' +
                '<div class="bg-indigo-600 h-full rounded-full" style="width:' + pct + '%"></div>' +
              '</div>' +
            '</div>'
          );
        }).join('');
      }
    }

    // 월별 리스트
    var monthlyListEl = document.getElementById('stat-monthly-list');
    if (monthlyListEl) {
      var monthEntries = Object.keys(monthStatMap).map(function (k) {
        return {
          ym: k,
          count: monthStatMap[k].count,
          amount: monthStatMap[k].amount,
          copier: monthStatMap[k].copier,
          pc: monthStatMap[k].pc
        };
      }).sort(function (a, b) { return b.ym.localeCompare(a.ym); });

      if (monthEntries.length === 0) {
        monthlyListEl.innerHTML = '<div class="text-xs text-slate-400 py-4 text-center">데이터가 없습니다.</div>';
      } else {
        monthlyListEl.innerHTML = monthEntries.map(function (m) {
          var pct = totalAmount > 0 && m.amount > 0 ? Math.min(100, Math.max(4, Math.round((m.amount / totalAmount) * 100))) : 0;
          return (
            '<div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">' +
              '<div class="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">' +
                '<span class="font-extrabold text-slate-900">🗓️ ' + escapeHtml(formatMonthLabel(m.ym)) + ' <span class="text-xs text-slate-500 font-semibold">(' + m.count + '건)</span></span>' +
                '<span class="font-extrabold text-blue-700 font-mono text-sm sm:text-base">' + formatNumber(m.amount) + '원</span>' +
              '</div>' +
              '<div class="flex flex-wrap gap-3 text-[11px] text-slate-500">' +
                '<span>🖨️ 복사기 부품: <strong class="text-slate-700">' + formatNumber(m.copier) + '원</strong></span>' +
                '<span>💻 컴퓨터 부품: <strong class="text-slate-700">' + formatNumber(m.pc) + '원</strong></span>' +
              '</div>' +
              '<div class="w-full bg-slate-200 h-2 rounded-full overflow-hidden">' +
                '<div class="bg-emerald-600 h-full rounded-full" style="width:' + pct + '%"></div>' +
              '</div>' +
            '</div>'
          );
        }).join('');
      }
    }
  }

  function renderAllViews() {
    renderCategoryOptionsAndChips();
    renderHeaderSummary();
    renderVendorChips();
    renderRecentPreview();
    renderHistoryList();
    renderStatsView();
  }

  // ==================== 엑셀(CSV) 내보내기 및 JSON 백업/복원 ====================
  function exportRecordsToCsv(recordsList, suffixLabel) {
    if (!Array.isArray(recordsList) || recordsList.length === 0) {
      showToast('내보낼 구매내역이 없습니다.', 'error');
      return;
    }

    var headers = ['구매일자', '상태', '카테고리', '구매처(거래처)', '구매내용(품목요약)', '세부품목내역', '구매금액(원)', '결제구분', '메모'];
    var rows = recordsList.map(function (r) {
      var detailStr = Array.isArray(r.lineItems)
        ? r.lineItems.map(function (li) {
            return (li.name || '') + '(' + parseSignedQty(li.qty, 1) + '개/' + (li.amount || 0) + '원)';
          }).join('; ')
        : '';
      var statusLabel = isRecordCancelled(r) ? '구매취소' : (isRecordReturn(r) ? '반품/취소(-)' : '정상');
      return [
        r.date || '',
        statusLabel,
        r.category || '',
        r.vendor || '',
        r.summary || '',
        detailStr,
        String(r.amount || 0),
        r.payment || '',
        r.memo || ''
      ].map(function (cell) {
        return '"' + String(cell).replace(/"/g, '""') + '"';
      }).join(',');
    });

    var csvContent = '\uFEFF' + headers.join(',') + '\n' + rows.join('\n');
    var blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var safeSuffix = suffixLabel ? ('_' + String(suffixLabel).replace(/[\\/:*?"<>|]/g, '_')) : '';
    a.href = url;
    a.download = '부품구매이력' + safeSuffix + '_' + getTodayStr() + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('📊 ' + (suffixLabel ? '[' + suffixLabel + '] ' : '') + '엑셀(CSV) 파일이 다운로드되었습니다.');
  }

  function exportToCsv() {
    var vendorEl = document.getElementById('filter-vendor');
    var selectedVendor = (vendorEl && vendorEl.value && vendorEl.value !== 'ALL') ? vendorEl.value : '';
    exportRecordsToCsv(getFilteredRecords(), selectedVendor);
  }

  function exportToJson() {
    var dataStr = JSON.stringify(state.records, null, 2);
    var blob = new Blob([dataStr], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '구매이력백업_' + getTodayStr() + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('백업 파일(.json)이 저장되었습니다.');
  }

  function importFromJsonFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function (e) {
      try {
        var imported = JSON.parse(e.target.result);
        if (!Array.isArray(imported)) throw new Error('올바른 백업 파일 형식이 아닙니다.');
        state.records = imported;
        saveLocalRecords();
        renderAllViews();
        showToast('✅ 총 ' + imported.length + '건의 구매내역이 복원되었습니다.');
      } catch (err) {
        showToast('복원 실패: ' + err.message, 'error');
      }
    };
    reader.readAsText(file);
  }

  // ==================== 샘플 데모 데이터 생성 ====================
  function seedSampleData() {
    var today = getTodayStr();
    var sampleRecords = [
      {
        id: 'pm_demo_1',
        date: today,
        category: '복사기 부품',
        vendor: '대원오피스(복사기부품)',
        summary: '캐논 IR ADV C3520 드럼유닛(검정) 외 2건',
        amount: 245000,
        payment: '세금계산서(월결제)',
        memo: '세무회계법인 정기점검 교체용',
        lineItems: [
          { name: '캐논 NPG-67 드럼유닛 (BK)', qty: 1, unitPrice: 125000, amount: 125000 },
          { name: '급지 픽업롤러 세트 (IR-C3520)', qty: 4, unitPrice: 15000, amount: 60000 },
          { name: '폐토너통 WT-202', qty: 2, unitPrice: 30000, amount: 60000 }
        ],
        photoDataUrl: '',
        updatedAt: new Date().toISOString()
      },
      {
        id: 'pm_demo_2',
        date: today,
        category: '컴퓨터 부품',
        vendor: '컴퓨존',
        summary: '삼성 DDR4 16GB 메모리 및 마이크론 SSD 500GB',
        amount: 198000,
        payment: '법인/사업자카드',
        memo: '거래처 사무용 PC 업그레이드 납품',
        lineItems: [
          { name: '삼성전자 DDR4-3200 16GB', qty: 2, unitPrice: 46000, amount: 92000 },
          { name: '마이크론 Crucial MX500 500GB SSD', qty: 1, unitPrice: 68000, amount: 68000 },
          { name: '마이크로닉스 Classic II 500W 파워', qty: 1, unitPrice: 38000, amount: 38000 }
        ],
        photoDataUrl: '',
        updatedAt: new Date().toISOString()
      },
      {
        id: 'pm_demo_3',
        date: today,
        category: '복사기 부품',
        vendor: '신도테크',
        summary: '신도리코 D420 정착기(퓨저) 어셈블리 1개',
        amount: 165000,
        payment: '세금계산서(월결제)',
        memo: '열롤러 손상 수리건',
        lineItems: [
          { name: '신도리코 D420 정착기 유닛', qty: 1, unitPrice: 165000, amount: 165000 }
        ],
        photoDataUrl: '',
        updatedAt: new Date().toISOString()
      }
    ];

    sampleRecords.forEach(function (sample) {
      var exists = state.records.some(function (r) { return r && r.id === sample.id; });
      if (!exists) {
        state.records.unshift(sample);
      }
    });

    saveLocalRecords();
    renderAllViews();
    showToast('✨ 복사기·컴퓨터 부품 샘플 구매내역 3건이 추가되었습니다!');
  }

  // ==================== 클라우드(Firebase Firestore) 실시간 연동 ====================
  function initCloudSync() {
    try {
      if (typeof firebase === 'undefined' || !window.PURCHASE_APP_FIREBASE_CONFIG) {
        updateSyncBadge(false, '로컬 저장 모드');
        return;
      }
      if (!firebase.apps || firebase.apps.length === 0) {
        firebase.initializeApp(window.PURCHASE_APP_FIREBASE_CONFIG);
      }
      state.db = firebase.firestore();
      subscribeWorkspaceCollection();
    } catch (e) {
      console.warn('Firebase Init Skipped:', e);
      updateSyncBadge(false, '로컬 저장 모드');
    }
  }

  var unsubscribeConfigSnapshot = null;

  function syncSharedConfigToCloud() {
    if (!state.db) return;
    try {
      var payload = {
        categories: state.categories,
        vendors: state.vendors,
        myCompanyName: state.myCompanyName || '하영통신',
        updatedAt: new Date().toISOString()
      };
      if (state.geminiApiKey) {
        payload.geminiApiKey = state.geminiApiKey;
      }
      state.db
        .collection('purchase_manager_workspaces')
        .doc(state.workspaceCode)
        .set(payload, { merge: true })
        .catch(function (err) {
          console.warn('Cloud config sync warning:', err);
        });
    } catch (e) {}
  }

  function subscribeWorkspaceCollection() {
    if (!state.db) return;
    try {
      if (state.unsubscribeSnapshot) {
        state.unsubscribeSnapshot();
        state.unsubscribeSnapshot = null;
      }
      if (unsubscribeConfigSnapshot) {
        unsubscribeConfigSnapshot();
        unsubscribeConfigSnapshot = null;
      }

      var wsDocRef = state.db
        .collection('purchase_manager_workspaces')
        .doc(state.workspaceCode);

      // 1) 워크스페이스 공통 설정(Gemini API 키, 커스텀 카테고리, 자주 쓰는 거래처) 실시간 영구 연동
      unsubscribeConfigSnapshot = wsDocRef.onSnapshot(
        function (docSnap) {
          if (docSnap && docSnap.exists) {
            var cfg = docSnap.data() || {};
            var uiNeedsUpdate = false;

            // 클라우드에 저장된 API 키가 있으면 자동으로 복원/유지 (한 번만 등록하면 다른 기기·새 브라우저에서도 영구 유지)
            if (cfg.geminiApiKey && String(cfg.geminiApiKey).trim()) {
              var remoteKey = String(cfg.geminiApiKey).replace(/\s+/g, '');
              if (state.geminiApiKey !== remoteKey) {
                state.geminiApiKey = remoteKey;
                try { localStorage.setItem(STORAGE_KEYS.GEMINI_KEY, remoteKey); } catch (e) {}
                uiNeedsUpdate = true;
              }
            } else if (state.geminiApiKey) {
              // 반대로 내 기기에는 키가 있는데 클라우드에 아직 없으면 클라우드에 자동 백업
              syncSharedConfigToCloud();
            }

            if (Array.isArray(cfg.categories) && cfg.categories.length > 0) {
              if (JSON.stringify(state.categories) !== JSON.stringify(cfg.categories)) {
                state.categories = cfg.categories;
                try { localStorage.setItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(state.categories)); } catch (e) {}
                uiNeedsUpdate = true;
              }
            }

            if (cfg.myCompanyName && String(cfg.myCompanyName).trim()) {
              var remoteCompany = String(cfg.myCompanyName).trim();
              if (state.myCompanyName !== remoteCompany) {
                state.myCompanyName = remoteCompany;
                try { localStorage.setItem(STORAGE_KEYS.MY_COMPANY, remoteCompany); } catch (e) {}
                uiNeedsUpdate = true;
              }
            }

            if (uiNeedsUpdate) {
              updateSyncBadge(state.isCloudConnected, state.isCloudConnected ? '클라우드 연동중' : '로컬 저장됨');
              renderAllViews();
            }
          } else if (state.geminiApiKey) {
            // 워크스페이스 문서가 처음 만들어질 때 기존 로컬 키를 클라우드에 자동 업로드
            syncSharedConfigToCloud();
          }
        },
        function () {}
      );

      // 2) 구매내역 레코드 실시간 연동
      var colRef = wsDocRef.collection('records');

      state.unsubscribeSnapshot = colRef.onSnapshot(
        function (snapshot) {
          state.isCloudConnected = true;
          updateSyncBadge(true, '클라우드 연동중');

          var changed = false;
          snapshot.docChanges().forEach(function (change) {
            var docData = change.doc.data();
            if (!docData || !docData.id) return;

            var idx = state.records.findIndex(function (r) { return r && r.id === docData.id; });
            if (change.type === 'removed') {
              if (idx !== -1) {
                state.records.splice(idx, 1);
                changed = true;
              }
            } else {
              if (idx === -1) {
                state.records.push(docData);
                changed = true;
              } else {
                var localTime = state.records[idx].updatedAt || '';
                var remoteTime = docData.updatedAt || '';
                if (remoteTime > localTime) {
                  state.records[idx] = docData;
                  changed = true;
                }
              }
            }
          });

          var dedupChanged = cleanupAndMergeDuplicateVendors(true);
          if (changed || dedupChanged) {
            saveLocalRecords();
            renderAllViews();
          }
        },
        function (err) {
          console.warn('Firestore snapshot fallback to local:', err);
          state.isCloudConnected = false;
          updateSyncBadge(false, '로컬 저장됨');
        }
      );
    } catch (e) {
      updateSyncBadge(false, '로컬 저장됨');
    }
  }

  function syncRecordToCloud(recordObj) {
    if (!state.db || !recordObj || !recordObj.id) return;
    try {
      state.db
        .collection('purchase_manager_workspaces')
        .doc(state.workspaceCode)
        .collection('records')
        .doc(recordObj.id)
        .set(recordObj)
        .catch(function (err) {
          console.warn('Cloud sync set warning:', err);
        });
    } catch (e) {
      // ignore cloud errors so UI never breaks
    }
  }

  function deleteRecordFromCloud(recordId) {
    if (!state.db || !recordId) return;
    try {
      state.db
        .collection('purchase_manager_workspaces')
        .doc(state.workspaceCode)
        .collection('records')
        .doc(recordId)
        .delete()
        .catch(function () {});
    } catch (e) {
      // ignore
    }
  }

  function updateSyncBadge(isOnline, labelText) {
    var dot = document.getElementById('sync-status-dot');
    var txt = document.getElementById('sync-status-text');
    var aiBadge = document.getElementById('ai-badge-status');

    if (dot) {
      dot.className = 'w-2 h-2 rounded-full ' + (isOnline ? 'bg-emerald-400' : 'bg-amber-400');
    }
    if (txt) {
      txt.textContent = labelText || '설정/연동';
    }
    if (aiBadge) {
      if (state.geminiApiKey) {
        aiBadge.textContent = '✨ Gemini AI 활성';
        aiBadge.className = 'text-[11px] px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 font-bold border border-emerald-200';
      } else {
        aiBadge.textContent = '⚙️ AI 키 설정 필요';
        aiBadge.className = 'text-[11px] px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 font-semibold border border-amber-200 cursor-pointer';
      }
    }
  }

  // ==================== 탭 전환 및 모달 조작 (최우선 보호) ====================
  function switchTab(tabName) {
    var buttons = document.querySelectorAll('.tab-nav-btn');
    buttons.forEach(function (btn) {
      var target = btn.getAttribute('data-tab');
      if (target === tabName) {
        btn.className = 'tab-nav-btn py-2.5 sm:py-3 px-1 sm:px-3 text-[11px] sm:text-sm font-bold border-b-2 border-blue-500 text-blue-400 bg-slate-800/60 flex items-center justify-center gap-1 sm:gap-1.5 transition';
      } else {
        btn.className = 'tab-nav-btn py-2.5 sm:py-3 px-1 sm:px-3 text-[11px] sm:text-sm font-semibold border-b-2 border-transparent text-slate-400 hover:text-slate-200 flex items-center justify-center gap-1 sm:gap-1.5 transition';
      }
    });

    var mobileButtons = document.querySelectorAll('.tab-nav-btn-mobile');
    mobileButtons.forEach(function (btn) {
      var target = btn.getAttribute('data-tab');
      if (target === tabName) {
        btn.className = 'tab-nav-btn-mobile py-2 flex flex-col items-center justify-center gap-0.5 text-blue-600 font-extrabold transition';
      } else {
        btn.className = 'tab-nav-btn-mobile py-2 flex flex-col items-center justify-center gap-0.5 text-slate-500 font-semibold transition';
      }
    });

    var panels = {
      register: document.getElementById('tab-register'),
      history: document.getElementById('tab-history'),
      vendors: document.getElementById('tab-vendors'),
      stats: document.getElementById('tab-stats')
    };

    Object.keys(panels).forEach(function (k) {
      if (!panels[k]) return;
      if (k === tabName) {
        panels[k].classList.remove('hidden');
      } else {
        panels[k].classList.add('hidden');
      }
    });

    if (tabName === 'history') renderHistoryList();
    if (tabName === 'vendors' || tabName === 'stats') renderStatsView();
  }

  function openSettingsModal() {
    var modal = document.getElementById('modal-settings');
    var keyInput = document.getElementById('input-gemini-key');
    var wsInput = document.getElementById('input-workspace-code');
    var myCompInput = document.getElementById('input-my-company-name');
    if (keyInput) keyInput.value = state.geminiApiKey || '';
    if (wsInput) wsInput.value = state.workspaceCode || 'default-parts-room';
    if (myCompInput) myCompInput.value = state.myCompanyName || '하영통신';
    if (modal) modal.classList.remove('hidden');
  }

  function closeSettingsModal() {
    var modal = document.getElementById('modal-settings');
    if (modal) modal.classList.add('hidden');
  }

  // ==================== 초기화 (DOMContentLoaded 최상단 UI 이벤트 보호) ====================
  document.addEventListener('DOMContentLoaded', function () {
    // 1. 탭 네비게이션 및 모달 닫기 등 기본 UI 이벤트 최우선 등록
    try {
      document.querySelectorAll('.tab-nav-btn, .tab-nav-btn-mobile').forEach(function (btn) {
        btn.addEventListener('click', function () {
          switchTab(btn.getAttribute('data-tab'));
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
      });

      var btnGoAllHistory = document.getElementById('btn-go-all-history');
      if (btnGoAllHistory) {
        btnGoAllHistory.addEventListener('click', function () {
          switchTab('history');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
      }

      var btnOpenSettings = document.getElementById('btn-open-settings');
      if (btnOpenSettings) btnOpenSettings.addEventListener('click', openSettingsModal);

      var aiBadge = document.getElementById('ai-badge-status');
      if (aiBadge) aiBadge.addEventListener('click', openSettingsModal);

      var btnCloseSettings = document.getElementById('btn-close-settings');
      if (btnCloseSettings) btnCloseSettings.addEventListener('click', closeSettingsModal);

      var btnClosePhotoModal = document.getElementById('btn-close-photo-modal');
      if (btnClosePhotoModal) {
        btnClosePhotoModal.addEventListener('click', function () {
          var m = document.getElementById('modal-photo-viewer');
          if (m) m.classList.add('hidden');
        });
      }

      // 통계 탭: 선택한 거래처 상세 닫기, 거래처명 일괄 수정/통합 & 전체 월 보기 버튼
      var btnRenameMergeVendor = document.getElementById('btn-rename-merge-vendor');
      if (btnRenameMergeVendor) {
        btnRenameMergeVendor.addEventListener('click', function () {
          if (selectedStatVendor) {
            renameOrMergeVendor(selectedStatVendor);
          }
        });
      }

      var btnJumpVendorToHistory = document.getElementById('btn-jump-vendor-to-history');
      if (btnJumpVendorToHistory) {
        btnJumpVendorToHistory.addEventListener('click', function () {
          if (selectedStatVendor) {
            jumpToHistoryByVendor(selectedStatVendor);
          }
        });
      }

      var vendorTabSearch = document.getElementById('vendor-tab-search');
      if (vendorTabSearch) {
        vendorTabSearch.addEventListener('input', renderStatsView);
      }

      var btnReextractVendor = document.getElementById('btn-reextract-vendor-from-photos');
      if (btnReextractVendor) {
        btnReextractVendor.addEventListener('click', function () {
          if (selectedStatVendor) {
            reextractVendorsFromPhotos(selectedStatVendor);
          }
        });
      }

      var btnCloseReextractBanner = document.getElementById('btn-close-reextract-banner');
      if (btnCloseReextractBanner) {
        btnCloseReextractBanner.addEventListener('click', function () {
          var b = document.getElementById('reextract-result-banner');
          if (b) b.classList.add('hidden');
        });
      }

      var btnCloseVendorDetail = document.getElementById('btn-close-vendor-detail');
      if (btnCloseVendorDetail) {
        btnCloseVendorDetail.addEventListener('click', function () {
          selectedStatVendor = null;
          selectedStatVendorMonth = '';
          renderStatsView();
        });
      }

      var btnVendorShowAllMonths = document.getElementById('btn-vendor-detail-show-all-months');
      if (btnVendorShowAllMonths) {
        btnVendorShowAllMonths.addEventListener('click', function () {
          selectedStatVendorMonth = '';
          renderVendorDetailPanel();
        });
      }

      // 카테고리 관리 모달 열기/닫기/추가/초기화 이벤트
      var openCategoryModal = function () {
        renderCategoryManagerModalList();
        var m = document.getElementById('modal-category-manager');
        if (m) m.classList.remove('hidden');
      };
      var closeCategoryModal = function () {
        var m = document.getElementById('modal-category-manager');
        if (m) m.classList.add('hidden');
      };

      var btnOpenCatModal = document.getElementById('btn-open-category-modal');
      var btnStatsOpenCatModal = document.getElementById('btn-stats-open-category-modal');
      var btnCloseCatModal = document.getElementById('btn-close-category-modal');
      var btnDoneCatModal = document.getElementById('btn-done-category-modal');
      if (btnOpenCatModal) btnOpenCatModal.addEventListener('click', openCategoryModal);
      if (btnStatsOpenCatModal) btnStatsOpenCatModal.addEventListener('click', openCategoryModal);
      if (btnCloseCatModal) btnCloseCatModal.addEventListener('click', closeCategoryModal);
      if (btnDoneCatModal) btnDoneCatModal.addEventListener('click', closeCategoryModal);

      var handleAddNewCategory = function () {
        var inp = document.getElementById('input-new-category-name');
        if (!inp) return;
        var val = inp.value.trim();
        if (!val) {
          showToast('추가할 카테고리 이름을 입력해주세요.', 'error');
          return;
        }
        if (state.categories.indexOf(val) !== -1) {
          showToast('이미 등록된 카테고리입니다.', 'error');
          return;
        }
        state.categories.push(val);
        inp.value = '';
        saveCategories();
        renderCategoryManagerModalList();
        renderAllViews();
        var selectInput = document.getElementById('input-category');
        if (selectInput) selectInput.value = val;
        showToast('➕ [' + val + '] 카테고리가 추가되었습니다!');
      };

      var btnAddCategory = document.getElementById('btn-add-category');
      var inputNewCatName = document.getElementById('input-new-category-name');
      if (btnAddCategory) btnAddCategory.addEventListener('click', handleAddNewCategory);
      if (inputNewCatName) {
        inputNewCatName.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') {
            e.preventDefault();
            handleAddNewCategory();
          }
        });
      }

      var btnResetDefaultCats = document.getElementById('btn-reset-default-categories');
      if (btnResetDefaultCats) {
        btnResetDefaultCats.addEventListener('click', function () {
          if (!confirm('카테고리 목록을 기본값(복사기 부품, 컴퓨터 부품 등 5개)으로 초기화하시겠습니까?')) return;
          state.categories = DEFAULT_CATEGORIES.slice();
          saveCategories();
          renderCategoryManagerModalList();
          renderAllViews();
          showToast('기본 카테고리로 복원되었습니다.');
        });
      }
    } catch (uiErr) {
      console.error('UI Navigation Binding Error:', uiErr);
    }

    // 2. 폼 기본값 및 빠른 칩 이벤트 등록
    try {
      var dateInput = document.getElementById('input-date');
      if (dateInput && !dateInput.value) {
        dateInput.value = getTodayStr();
      }

      // 카테고리 빠른 선택 칩
      document.querySelectorAll('.category-quick-chip').forEach(function (chip) {
        chip.addEventListener('click', function () {
          var catSelect = document.getElementById('input-category');
          if (catSelect) catSelect.value = chip.getAttribute('data-cat');
        });
      });

      // 자주 쓰는 부품 키워드 칩
      document.querySelectorAll('.part-quick-chip').forEach(function (chip) {
        chip.addEventListener('click', function () {
          var summaryInput = document.getElementById('input-summary');
          if (!summaryInput) return;
          var partName = chip.getAttribute('data-part') || '';
          summaryInput.value = summaryInput.value.trim()
            ? (summaryInput.value.trim() + ', ' + partName)
            : partName;
          summaryInput.focus();
        });
      });

      // 금액 입력 시 천단위 콤마 자동 포맷팅 (마이너스 음수 입력 완벽 지원)
      var amountInput = document.getElementById('input-amount');
      if (amountInput) {
        amountInput.addEventListener('input', function (e) {
          var raw = String(e.target.value || '').trim();
          if (raw === '' || raw === '-') {
            if (raw === '-') setFormRecordType('return', false);
            updateAmountInputStyle();
            return;
          }
          var num = parseAmount(raw);
          e.target.value = num !== 0 ? formatNumber(num) : '';
          if (num < 0) {
            setFormRecordType('return', false);
          }
          updateAmountInputStyle();
        });
      }

      // 일반 구매(+) / 반품·취소(-) 전환 버튼 및 금액 ± 부호 전환 버튼
      var btnTypePurchase = document.getElementById('btn-type-purchase');
      var btnTypeReturn = document.getElementById('btn-type-return');
      var btnToggleAmountSign = document.getElementById('btn-toggle-amount-sign');
      var btnCancelEdit = document.getElementById('btn-cancel-edit');

      if (btnTypePurchase) {
        btnTypePurchase.addEventListener('click', function () {
          setFormRecordType('purchase', true);
        });
      }
      if (btnTypeReturn) {
        btnTypeReturn.addEventListener('click', function () {
          setFormRecordType('return', true);
        });
      }
      if (btnToggleAmountSign) {
        btnToggleAmountSign.addEventListener('click', toggleAmountSign);
      }
      if (btnCancelEdit) {
        btnCancelEdit.addEventListener('click', function () {
          resetPurchaseForm();
          showToast('작업을 취소하고 입력 화면을 초기화했습니다.');
        });
      }

      // 구매내역 취소 처리 모달 이벤트
      var btnCloseCancelModal = document.getElementById('btn-close-cancel-modal');
      var btnDismissCancelModal = document.getElementById('btn-dismiss-cancel-modal');
      var btnConfirmMarkCancelled = document.getElementById('btn-confirm-mark-cancelled');
      var btnConfirmCreateReturn = document.getElementById('btn-confirm-create-return');
      if (btnCloseCancelModal) btnCloseCancelModal.addEventListener('click', closeCancelModal);
      if (btnDismissCancelModal) btnDismissCancelModal.addEventListener('click', closeCancelModal);
      if (btnConfirmMarkCancelled) {
        btnConfirmMarkCancelled.addEventListener('click', function () {
          if (cancelModalTargetId) markRecordCancelled(cancelModalTargetId);
        });
      }
      if (btnConfirmCreateReturn) {
        btnConfirmCreateReturn.addEventListener('click', function () {
          if (cancelModalTargetId) startReturnRecordFrom(cancelModalTargetId);
        });
      }

      // 세부 품목 줄 추가 버튼 (반품/취소 모드면 기본 수량 -1)
      var btnAddItemRow = document.getElementById('btn-add-item-row');
      if (btnAddItemRow) {
        btnAddItemRow.addEventListener('click', function () {
          var typeEl = document.getElementById('input-record-type');
          var defaultQty = (typeEl && typeEl.value === 'return') ? -1 : 1;
          state.currentLineItems.push({ name: '', qty: defaultQty, unitPrice: 0, amount: 0 });
          renderLineItems();
        });
      }

      // 사진 촬영 / 갤러리 선택 이벤트 (세로 사진은 자동으로 가로 회전, 다중 페이지 PDF는 자동으로 일괄 큐로 연결)
      var handleFileSelect = function (e) {
        var files = e.target.files;
        if (!files || files.length === 0) return;
        var file = files[0];
        var isPdf = (file.type === 'application/pdf') || /\.pdf$/i.test(file.name);

        if (isPdf || files.length > 1) {
          handleBatchFilesSelected(files);
          e.target.value = '';
          return;
        }

        compressImageFile(file, function (err, dataUrl, w, h, wasRotated) {
          if (err) {
            showToast(err.message, 'error');
            return;
          }
          state.currentPhotoDataUrl = dataUrl;
          updatePhotoPreviewUI();
          var sizeInfo = document.getElementById('photo-size-info');
          if (sizeInfo) {
            var kb = Math.round((dataUrl.length * 3) / 4 / 1024);
            sizeInfo.textContent = w + 'x' + h + 'px (' + kb + 'KB' + (wasRotated ? ' · 가로 자동회전됨' : ' 최적화됨') + ')';
          }
          if (wasRotated) {
            showToast('📸 명세서 사진을 보기 편하게 가로 방향으로 자동 회전했습니다!');
          } else {
            showToast('📸 사진이 첨부되었습니다. [AI 자동 입력] 또는 [사진만 바로 저장]을 선택하세요.');
          }
        });
      };

      var camInput = document.getElementById('input-camera-photo');
      var galInput = document.getElementById('input-gallery-photo');
      var batchInput = document.getElementById('input-batch-files');
      if (camInput) camInput.addEventListener('change', handleFileSelect);
      if (galInput) galInput.addEventListener('change', handleFileSelect);
      if (batchInput) {
        batchInput.addEventListener('change', function (e) {
          if (e.target.files && e.target.files.length > 0) {
            handleBatchFilesSelected(e.target.files);
            e.target.value = '';
          }
        });
      }

      var btnStartBatchOcr = document.getElementById('btn-start-batch-ocr');
      var btnStopBatchOcr = document.getElementById('btn-stop-batch-ocr');
      var btnCloseBatchPanel = document.getElementById('btn-close-batch-panel');

      if (btnStartBatchOcr) {
        btnStartBatchOcr.addEventListener('click', startBatchOcrProcess);
      }
      if (btnStopBatchOcr) {
        btnStopBatchOcr.addEventListener('click', function () {
          batchState.stopRequested = true;
        });
      }
      if (btnCloseBatchPanel) {
        btnCloseBatchPanel.addEventListener('click', function () {
          batchState.stopRequested = true;
          batchState.isRunning = false;
          batchState.queue = [];
          renderBatchPanelUI();
        });
      }

      var previewImg = document.getElementById('photo-preview-img');
      if (previewImg) {
        previewImg.addEventListener('click', function () {
          openPhotoViewer(state.currentPhotoDataUrl, '첨부된 거래명세서/부품 사진', null);
        });
      }

      // 미리보기 좌/우 회전 버튼
      var handlePreviewRotate = function (deg) {
        if (!state.currentPhotoDataUrl) return;
        rotateDataUrlImage(state.currentPhotoDataUrl, deg, function (rotatedUrl, rw, rh) {
          state.currentPhotoDataUrl = rotatedUrl;
          updatePhotoPreviewUI();
          var sizeInfo = document.getElementById('photo-size-info');
          if (sizeInfo && rw && rh) {
            var kb = Math.round((rotatedUrl.length * 3) / 4 / 1024);
            sizeInfo.textContent = rw + 'x' + rh + 'px (' + kb + 'KB · 회전됨)';
          }
        });
      };

      var btnRotateLeft = document.getElementById('btn-rotate-left');
      var btnRotateRight = document.getElementById('btn-rotate-right');
      if (btnRotateLeft) btnRotateLeft.addEventListener('click', function () { handlePreviewRotate(-90); });
      if (btnRotateRight) btnRotateRight.addEventListener('click', function () { handlePreviewRotate(90); });

      // 확대 모달 내 좌/우 회전 버튼 (저장된 내역 사진도 회전 즉시 반영)
      var handleModalRotate = function (deg) {
        var modalImg = document.getElementById('modal-photo-img');
        if (!modalImg || !modalImg.src) return;
        rotateDataUrlImage(modalImg.src, deg, function (rotatedUrl) {
          modalImg.src = rotatedUrl;
          if (currentViewingRecordId) {
            var rec = state.records.find(function (r) { return r && r.id === currentViewingRecordId; });
            if (rec) {
              rec.photoDataUrl = rotatedUrl;
              rec.updatedAt = new Date().toISOString();
              saveLocalRecords();
              syncRecordToCloud(rec);
              renderAllViews();
            }
          } else if (state.currentPhotoDataUrl) {
            state.currentPhotoDataUrl = rotatedUrl;
            updatePhotoPreviewUI();
          }
        });
      };

      var btnModalRotateLeft = document.getElementById('btn-modal-rotate-left');
      var btnModalRotateRight = document.getElementById('btn-modal-rotate-right');
      if (btnModalRotateLeft) btnModalRotateLeft.addEventListener('click', function () { handleModalRotate(-90); });
      if (btnModalRotateRight) btnModalRotateRight.addEventListener('click', function () { handleModalRotate(90); });

      var btnRemovePhoto = document.getElementById('btn-remove-photo');
      if (btnRemovePhoto) {
        btnRemovePhoto.addEventListener('click', function () {
          state.currentPhotoDataUrl = '';
          updatePhotoPreviewUI();
        });
      }

      // AI OCR 실행 버튼
      var btnRunAiOcr = document.getElementById('btn-run-ai-ocr');
      if (btnRunAiOcr) {
        btnRunAiOcr.addEventListener('click', analyzeInvoiceWithGemini);
      }

      // 사진만 바로 저장 버튼
      var btnQuickPhotoSave = document.getElementById('btn-quick-photo-save');
      if (btnQuickPhotoSave) {
        btnQuickPhotoSave.addEventListener('click', function () {
          savePurchaseRecord(true);
        });
      }

      // 폼 제출 저장
      var purchaseForm = document.getElementById('purchase-form');
      if (purchaseForm) {
        purchaseForm.addEventListener('submit', function (e) {
          e.preventDefault();
          savePurchaseRecord(false);
        });
      }

      // 폼 초기화
      var btnResetForm = document.getElementById('btn-reset-form');
      if (btnResetForm) {
        btnResetForm.addEventListener('click', resetPurchaseForm);
      }

      // 검색 필터, 업체별 보기, 정렬, 기간 지정 이벤트
      var filterKw = document.getElementById('filter-keyword');
      var btnClearKw = document.getElementById('btn-clear-keyword');
      var filterVendor = document.getElementById('filter-vendor');
      var filterQuickPeriod = document.getElementById('filter-quick-period');
      var filterCat = document.getElementById('filter-category');
      var filterMonth = document.getElementById('filter-month');
      var filterStartDate = document.getElementById('filter-start-date');
      var filterEndDate = document.getElementById('filter-end-date');
      var historySortBy = document.getElementById('history-sort-by');
      var btnToggleAllGroups = document.getElementById('btn-toggle-all-groups');
      var btnToggleAdvFilter = document.getElementById('btn-toggle-advanced-filter');
      var advFilterPanel = document.getElementById('advanced-filter-panel');

      // 보기 방식 전환 (업체별 / 월별 / 최신순)
      document.querySelectorAll('.btn-history-view-mode').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-view-mode');
          if (mode === 'vendor' || mode === 'month' || mode === 'list') {
            historyViewState.mode = mode;
            try { localStorage.setItem(STORAGE_KEYS.HISTORY_VIEW_MODE, mode); } catch (e) {}
            renderHistoryList();
          }
        });
      });

      // 정렬 변경
      if (historySortBy) {
        historySortBy.addEventListener('change', function () {
          historyViewState.sortBy = historySortBy.value || 'amount_desc';
          renderHistoryList();
        });
      }

      // 모든 그룹 접기/펼치기
      if (btnToggleAllGroups) {
        btnToggleAllGroups.addEventListener('click', function () {
          var filtered = getFilteredRecords();
          var keys = [];
          var seen = {};
          filtered.forEach(function (r) {
            if (!r) return;
            var k = historyViewState.mode === 'vendor'
              ? ('v:' + (r.vendor || '기타'))
              : ('m:' + ((r.date && r.date.length >= 7) ? r.date.slice(0, 7) : '기타'));
            if (!seen[k]) {
              seen[k] = true;
              keys.push(k);
            }
          });
          var allCollapsed = keys.length > 0 && keys.every(function (k) {
            return !!historyViewState.collapsedGroups[k];
          });
          if (allCollapsed) {
            keys.forEach(function (k) { delete historyViewState.collapsedGroups[k]; });
          } else {
            keys.forEach(function (k) { historyViewState.collapsedGroups[k] = true; });
          }
          renderHistoryList();
        });
      }

      // 상세필터 접기/펼치기
      if (btnToggleAdvFilter && advFilterPanel) {
        btnToggleAdvFilter.addEventListener('click', function () {
          advFilterPanel.classList.toggle('hidden');
        });
      }

      if (filterKw) filterKw.addEventListener('input', renderHistoryList);
      if (btnClearKw && filterKw) {
        btnClearKw.addEventListener('click', function () {
          filterKw.value = '';
          renderHistoryList();
          filterKw.focus();
        });
      }
      if (filterVendor) {
        filterVendor.addEventListener('change', function () {
          if (filterVendor.value && filterVendor.value !== 'ALL') {
            delete historyViewState.collapsedGroups['v:' + filterVendor.value];
          }
          renderHistoryList();
        });
      }
      if (filterQuickPeriod) {
        filterQuickPeriod.addEventListener('change', function () {
          var val = filterQuickPeriod.value;
          if (val === 'custom') {
            if (advFilterPanel) advFilterPanel.classList.remove('hidden');
            if (filterStartDate) filterStartDate.focus();
            return;
          }
          applyQuickDateRange(val);
        });
      }
      if (filterCat) filterCat.addEventListener('change', renderHistoryList);
      if (filterMonth) {
        filterMonth.addEventListener('change', function () {
          if (filterMonth.value) {
            if (filterStartDate) filterStartDate.value = '';
            if (filterEndDate) filterEndDate.value = '';
            if (filterQuickPeriod) filterQuickPeriod.value = 'ALL';
            clearQuickDateRangeHighlight();
          }
          renderHistoryList();
        });
      }
      if (filterStartDate) {
        filterStartDate.addEventListener('change', function () {
          if (filterStartDate.value && filterMonth) filterMonth.value = '';
          if (filterQuickPeriod) filterQuickPeriod.value = (filterStartDate.value || (filterEndDate && filterEndDate.value)) ? 'custom' : 'ALL';
          clearQuickDateRangeHighlight();
          renderHistoryList();
        });
      }
      if (filterEndDate) {
        filterEndDate.addEventListener('change', function () {
          if (filterEndDate.value && filterMonth) filterMonth.value = '';
          if (filterQuickPeriod) filterQuickPeriod.value = (filterEndDate.value || (filterStartDate && filterStartDate.value)) ? 'custom' : 'ALL';
          clearQuickDateRangeHighlight();
          renderHistoryList();
        });
      }

      // 선택된 단일 업체 집중 배너 버튼
      var btnFocusVendorClear = document.getElementById('btn-focus-vendor-clear');
      if (btnFocusVendorClear) {
        btnFocusVendorClear.addEventListener('click', function () {
          if (filterVendor) filterVendor.value = 'ALL';
          renderHistoryList();
        });
      }
      var btnFocusVendorRename = document.getElementById('btn-focus-vendor-rename');
      if (btnFocusVendorRename) {
        btnFocusVendorRename.addEventListener('click', function () {
          if (filterVendor && filterVendor.value && filterVendor.value !== 'ALL') {
            renameOrMergeVendor(filterVendor.value);
          }
        });
      }

      document.querySelectorAll('.btn-quick-date-range').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var rangeKey = btn.getAttribute('data-range');
          if (rangeKey) applyQuickDateRange(rangeKey);
        });
      });

      var btnClearFilters = document.getElementById('btn-clear-filters');
      if (btnClearFilters) {
        btnClearFilters.addEventListener('click', function () {
          if (filterKw) filterKw.value = '';
          if (filterVendor) filterVendor.value = 'ALL';
          if (filterQuickPeriod) filterQuickPeriod.value = 'ALL';
          if (filterCat) filterCat.value = 'ALL';
          if (filterMonth) filterMonth.value = '';
          if (filterStartDate) filterStartDate.value = '';
          if (filterEndDate) filterEndDate.value = '';
          clearQuickDateRangeHighlight();
          renderHistoryList();
        });
      }

      // 엑셀 다운로드 & 백업/복원
      var btnExportCsv = document.getElementById('btn-export-csv');
      if (btnExportCsv) btnExportCsv.addEventListener('click', exportToCsv);

      var btnStatsExportCsv = document.getElementById('btn-stats-export-csv');
      if (btnStatsExportCsv) {
        btnStatsExportCsv.addEventListener('click', function () {
          exportRecordsToCsv(getSortedRecords(), '전체');
        });
      }

      var btnExportJson = document.getElementById('btn-export-json');
      if (btnExportJson) btnExportJson.addEventListener('click', exportToJson);

      var inputImportJson = document.getElementById('input-import-json');
      if (inputImportJson) {
        inputImportJson.addEventListener('change', function (e) {
          var f = e.target.files && e.target.files[0];
          if (f) importFromJsonFile(f);
          e.target.value = '';
        });
      }

      // 스마트폰 접속 링크 복사 버튼
      var btnCopySyncLink = document.getElementById('btn-copy-sync-link');
      if (btnCopySyncLink) {
        btnCopySyncLink.addEventListener('click', function () {
          var wsInput = document.getElementById('input-workspace-code');
          var code = (wsInput && wsInput.value.trim()) ? wsInput.value.trim() : state.workspaceCode;
          var baseUrl = window.location.origin + window.location.pathname;
          var shareUrl = baseUrl + '?room=' + encodeURIComponent(code);
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(shareUrl).then(function () {
              showToast('🔗 연동 링크가 복사되었습니다! 카톡 나에게 보내기로 스마트폰에서 열어보세요.', 'info');
            }).catch(function () {
              prompt('아래 주소를 복사하여 스마트폰에서 접속하세요:', shareUrl);
            });
          } else {
            prompt('아래 주소를 복사하여 스마트폰에서 접속하세요:', shareUrl);
          }
        });
      }

      // API 키 연결 테스트 버튼
      var btnTestGeminiKey = document.getElementById('btn-test-gemini-key');
      if (btnTestGeminiKey) {
        btnTestGeminiKey.addEventListener('click', function () {
          var keyInput = document.getElementById('input-gemini-key');
          var resultBox = document.getElementById('gemini-key-test-result');
          var rawKey = keyInput ? keyInput.value : '';
          var cleanKey = String(rawKey || '').replace(/\s+/g, '');
          if (keyInput) keyInput.value = cleanKey;

          if (!cleanKey) {
            if (resultBox) {
              resultBox.className = 'text-xs px-3 py-2 rounded-lg border bg-red-50 border-red-200 text-red-700 font-bold';
              resultBox.textContent = '❌ 먼저 AIzaSy... 로 시작하는 API 키를 입력해주세요.';
              resultBox.classList.remove('hidden');
            }
            return;
          }

          btnTestGeminiKey.disabled = true;
          btnTestGeminiKey.textContent = '⏳ 확인 중...';
          if (resultBox) {
            resultBox.className = 'text-xs px-3 py-2 rounded-lg border bg-slate-50 border-slate-200 text-slate-600';
            resultBox.textContent = '구글 Gemini 서버와 통신하여 사용 가능한 AI 모델을 확인하고 있습니다...';
            resultBox.classList.remove('hidden');
          }

          resolveAvailableModels(cleanKey)
            .then(function (models) {
              var testReq = {
                contents: [{ parts: [{ text: 'OK' }] }]
              };
              return callGeminiWithModels(cleanKey, testReq, models, 0).then(function () {
                return models[0];
              });
            })
            .then(function (activeModel) {
              state.geminiApiKey = cleanKey;
              try { localStorage.setItem(STORAGE_KEYS.GEMINI_KEY, cleanKey); } catch (e) {}
              syncSharedConfigToCloud();
              updateSyncBadge(state.isCloudConnected, state.isCloudConnected ? '클라우드 연동중' : '로컬 저장됨');
              if (resultBox) {
                resultBox.className = 'text-xs px-3 py-2 rounded-lg border bg-emerald-50 border-emerald-200 text-emerald-800 font-bold';
                resultBox.textContent = '✅ 연결 성공! (' + activeModel + ' 모델 활성화됨 & 자동 저장 완료)';
              }
              showToast('✅ Gemini API 키 연결 테스트 성공!', 'info');
            })
            .catch(function (err) {
              if (resultBox) {
                resultBox.className = 'text-xs px-3 py-2 rounded-lg border bg-red-50 border-red-200 text-red-700 font-bold';
                resultBox.textContent = '❌ ' + err.message + ' (키에 오타나 공백이 없는지, AI Studio에서 발급된 키인지 확인해주세요)';
              }
            })
            .finally(function () {
              btnTestGeminiKey.disabled = false;
              btnTestGeminiKey.textContent = '🔍 키 연결 테스트';
            });
        });
      }

      // 설정 저장 버튼
      var btnSaveSettings = document.getElementById('btn-save-settings');
      if (btnSaveSettings) {
        btnSaveSettings.addEventListener('click', function () {
          var keyInput = document.getElementById('input-gemini-key');
          var wsInput = document.getElementById('input-workspace-code');
          var myCompInput = document.getElementById('input-my-company-name');
          var inputKeyVal = keyInput ? String(keyInput.value || '').replace(/\s+/g, '') : '';
          // 만약 입력칸을 건드리지 않았거나 비워둔 채 워크스페이스 코드만 바꾼 경우, 기존 저장된 API 키가 지워지지 않도록 보호!
          if (inputKeyVal) {
            state.geminiApiKey = inputKeyVal;
          }
          state.workspaceCode = (wsInput && wsInput.value.trim()) ? wsInput.value.trim() : 'default-parts-room';
          state.myCompanyName = (myCompInput && myCompInput.value.trim()) ? myCompInput.value.trim() : '하영통신';

          try {
            if (state.geminiApiKey) {
              localStorage.setItem(STORAGE_KEYS.GEMINI_KEY, state.geminiApiKey);
            }
            localStorage.setItem(STORAGE_KEYS.WORKSPACE, state.workspaceCode);
            localStorage.setItem(STORAGE_KEYS.MY_COMPANY, state.myCompanyName);
          } catch (e) {}

          closeSettingsModal();
          syncSharedConfigToCloud();
          subscribeWorkspaceCollection();
          updateSyncBadge(state.isCloudConnected, state.isCloudConnected ? '클라우드 연동중' : '로컬 저장됨');
          showToast('⚙️ 설정 및 API 키가 클라우드에 영구 저장되었습니다.');
        });
      }
    } catch (formErr) {
      console.error('Form Binding Error:', formErr);
    }

    // 3. 데이터 로드, IndexedDB 복원 및 클라우드 초기화
    try {
      loadLocalData();
      renderAllViews();
      hydrateRecordsFromIndexedDB();
      initCloudSync();
    } catch (dataErr) {
      console.error('Data Init Error:', dataErr);
    }
  });

  window.PurchaseManagerApp = {
    switchTab: switchTab,
    seedSampleData: seedSampleData,
    jumpToHistoryByVendor: jumpToHistoryByVendor
  };
})();
