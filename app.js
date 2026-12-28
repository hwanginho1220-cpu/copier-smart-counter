// app.js - State management, calculations, and UI rendering

// --- State and Constants ---
let state = {
    customers: [],
    inspections: [],
    parts: []
};

// Storage keys
const STORAGE_KEY = 'smartcounter_data';
const FIREBASE_CONFIG_KEY = 'smartcounter_firebase_config';
const INVOICE_CONFIG_KEY = 'smartcounter_invoice_config';

const defaultInvoiceConfig = {
    regNo: '210-01-60844',
    name: '하영통신',
    ceo: '공종훈',
    stampText: '하영통신',
    address: '서울시 성북구 삼선교로16길 35',
    bizType: '도소매, 서비스',
    bizItem: '사무기기 임대, 수리',
    account: '국민은행 023-24-0270-172',
    accHolder: '공종훈(하영통신)',
    greeting: '위와 같이 계산하오니 청구하여 주시기 바랍니다.',
    theme: 'blue',
    templateHtml: '',
    customCss: ''
};

const defaultInvoiceTemplateHTML = `
<div class="receipt-container">
    <div class="receipt-title">
        {{TITLE}} <span>(공급받는자 보관용)</span>
    </div>

    <div class="info-section">
        <div class="buyer-info-table">
            <div class="buyer-date-row">
                {{ISSUE_DATE}}
            </div>
            <div class="buyer-name-row">
                <div class="buyer-name-cell">
                    {{CUSTOMER_NAME}}
                </div>
                <div class="buyer-suffix-cell">
                    귀하
                </div>
            </div>
            <div class="buyer-msg-row">
                아래와 같이 계산합니다.
            </div>
        </div>
        
        <div class="seller-info">
            <table class="receipt-table seller-table" style="border: none; border-bottom: none; width: 100%;">
                <tr>
                    <th rowspan="4" style="border-top: none; border-left: none; width: 10%;">공<br><br>급<br><br>자</th>
                    <th style="border-top: none; width: 22%;">등록번호</th>
                    <td colspan="3" style="border-top: none; border-right: none; font-weight: bold; letter-spacing: 0.5px;">{{SUPPLIER_REG_NO}}</td>
                </tr>
                <tr>
                    <th style="width: 22%;">상호</th>
                    <td style="width: 28%; text-align: left; padding-left: 8px;">{{SUPPLIER_NAME}}</td>
                    <th style="width: 15%;">성명</th>
                    <td style="text-align: center;">{{SUPPLIER_CEO}}</td>
                    <td style="border-right: none; position: relative; width: 45px; text-align: center; font-size: 0.8rem; color: #475569;">
                        (인)
                        <div class="ti-stamp" style="position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 35px; height: 35px; border: 1.5px solid #ef4444 !important; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-sizing: border-box; background: transparent; pointer-events: none;">
                            <div class="ti-stamp-inner" style="font-family: 'Gungsuh', serif; color: #ef4444 !important; font-size: 0.65rem; font-weight: bold; text-align: center; line-height: 1.1; letter-spacing: -1px;">
                                {{SUPPLIER_STAMP}}
                            </div>
                        </div>
                    </td>
                </tr>
                <tr>
                    <th>사업장<br>주소</th>
                    <td colspan="3" style="border-right: none; text-align: left; padding-left: 8px;">{{SUPPLIER_ADDRESS}}</td>
                </tr>
                <tr>
                    <th>업태</th>
                    <td style="text-align: left; padding-left: 8px; font-size: 0.8rem; line-height: 1.2;">{{SUPPLIER_BIZ_TYPE}}</td>
                    <th>종목</th>
                    <td style="border-right: none; text-align: left; padding-left: 8px; font-size: 0.8rem; line-height: 1.2;">{{SUPPLIER_BIZ_ITEM}}</td>
                </tr>
            </table>
        </div>
    </div>

    <div class="total-amount-row">
        <div class="label">합 계 금 액</div>
        <div class="korean-amount">{{TOTAL_AMOUNT_TEXT}}</div>
        <div class="currency-symbol">(₩</div>
        <div class="number-amount">{{TOTAL_AMOUNT_NUM}}</div>
        <div class="close-bracket">)</div>
    </div>

    <table class="receipt-table items-table" style="border-left: none; border-right: none; width: 100%;">
        <thead>
            <tr>
                <th style="width: 20%; border-left: none;">품 목</th>
                <th style="width: 15%;">규 격</th>
                <th style="width: 10%;">수 량</th>
                <th style="width: 15%;">단 가</th>
                <th style="width: 25%;">공 급 가 액</th>
                <th style="width: 15%; border-right: none;">VAT</th>
            </tr>
        </thead>
        <tbody>
            {{ITEMS_BODY}}
        </tbody>
    </table>

    <div class="ti-counter-area">
        {{COUNTER_AREA}}
    </div>

    <div class="footer-info">
        <div class="footer-account">&nbsp;&nbsp;입금계좌 : {{FOOTER_ACCOUNT}}</div>
        <div class="footer-holder">&nbsp;&nbsp;예금주 : {{FOOTER_ACC_HOLDER}}</div>
    </div>
</div>
`;

let invoiceConfig = {...defaultInvoiceConfig};

function getLocalDateString(date = new Date()) {
    if (!(date instanceof Date) || isNaN(date.getTime())) return 'Invalid Date';
    const offset = date.getTimezoneOffset();
    const localDate = new Date(date.getTime() - (offset * 60 * 1000));
    return localDate.toISOString().split('T')[0];
}

// Navigation & Active View
let currentView = 'dashboard';

// Chart instance reference
let usageChart = null;
let anMonthlyChart = null;
let anRatioChart = null;
let historyTrendChart = null;
let historyRatioChart = null;
let dashboardDeviceCharts = [];
let analyticsDeviceCharts = [];
let historyDeviceCharts = [];

function destroyChartList(list) {
    while (list && list.length > 0) {
        const ch = list.pop();
        try { if (ch) ch.destroy(); } catch (_) {}
    }
}

// Per-device chart color palette & view mode state
const DEVICE_CHART_PALETTE = [
    { border: '#38bdf8', bg: 'rgba(56, 189, 248, 0.78)' },
    { border: '#c084fc', bg: 'rgba(192, 132, 252, 0.78)' },
    { border: '#34d399', bg: 'rgba(52, 211, 153, 0.78)' },
    { border: '#fbbf24', bg: 'rgba(251, 191, 36, 0.78)' },
    { border: '#fb7185', bg: 'rgba(251, 113, 133, 0.78)' },
    { border: '#818cf8', bg: 'rgba(129, 140, 248, 0.78)' },
    { border: '#2dd4bf', bg: 'rgba(45, 212, 191, 0.78)' },
    { border: '#fb923c', bg: 'rgba(251, 146, 60, 0.78)' }
];
let dashboardChartMode = 'by-device'; // 'by-device' | 'bw-color'
let analyticsChartMode = 'by-device'; // 'by-device' | 'bw-color'
let analyticsSelectedDeviceKey = 'all';

// Customer Count History view state
const historyState = {
    customerId: '',
    deviceId: 'all',
    preset: '12m',
    startMonth: '',
    endMonth: '',
    chartMode: 'bar-trend',
    showContractLine: true,
    splitByDevice: true,
    activeTab: 'monthly',
    sortDesc: true
};

// Firebase State Variables
let db = null;
let isCloudMode = false;
let customersUnsubscribe = null;
let inspectionsUnsubscribe = null;
let partsUnsubscribe = null;
let settingsUnsubscribe = null;

// Local cache to prevent remote snapshots from dropping newly saved inspections during race condition sync
let lastSavedInspections = {};

// Global state for uploaded serial photo Base64
let currentSerialImageBase64 = null;
let currentInspectionParts = [];

// --- Demo Data ---
const demoData = {
    customers: [],
    inspections: [],
    parts: []
};

// --- Toast Notification ---
function showToast(message, type = 'info') {
    const existing = document.getElementById('appToast');
    if (existing) existing.remove();

    const colors = { success: '#10b981', error: '#ef4444', info: '#6366f1', warning: '#f59e0b' };
    const icons  = { success: 'fa-circle-check', error: 'fa-circle-xmark', info: 'fa-circle-info', warning: 'fa-triangle-exclamation' };

    const toast = document.createElement('div');
    toast.id = 'appToast';
    toast.style.cssText = `
        position:fixed; bottom:1.5rem; right:1.5rem; z-index:99999;
        background:#1e293b; border:1px solid ${colors[type]};
        color:#f1f5f9; padding:0.75rem 1.1rem; border-radius:10px;
        display:flex; align-items:center; gap:0.6rem;
        box-shadow:0 4px 24px rgba(0,0,0,0.35);
        font-size:0.875rem; font-weight:500;
        animation: toastIn 0.3s ease;
        max-width: 360px;
    `;
    toast.innerHTML = `<i class="fa-solid ${icons[type]}" style="color:${colors[type]};"></i> ${message}`;
    document.body.appendChild(toast);

    // Add keyframe if not already added
    if (!document.getElementById('toastKeyframe')) {
        const style = document.createElement('style');
        style.id = 'toastKeyframe';
        style.textContent = '@keyframes toastIn { from { opacity:0; transform:translateY(12px); } to { opacity:1; transform:translateY(0); } }';
        document.head.appendChild(style);
    }

    setTimeout(() => { toast.style.opacity = '0'; toast.style.transition = '0.3s'; setTimeout(() => toast.remove(), 300); }, 3000);
}

function applyCustomCss() {
    let styleTag = document.getElementById('invoiceCustomCssTag');
    if (!styleTag) {
        styleTag = document.createElement('style');
        styleTag.id = 'invoiceCustomCssTag';
        document.head.appendChild(styleTag);
    }
    styleTag.textContent = (invoiceConfig && invoiceConfig.customCss) ? invoiceConfig.customCss : '';
}

// Load Invoice Configuration from localStorage
function loadInvoiceConfig() {
    const saved = localStorage.getItem(INVOICE_CONFIG_KEY);
    if (saved) {
        try {
            const parsed = JSON.parse(saved);
            if (parsed && typeof parsed === 'object') {
                invoiceConfig = { ...defaultInvoiceConfig, ...parsed };
            } else {
                invoiceConfig = { ...defaultInvoiceConfig };
            }
        } catch (e) {
            console.error('명세서 설정 파싱 실패:', e);
            invoiceConfig = { ...defaultInvoiceConfig };
        }
    } else {
        invoiceConfig = { ...defaultInvoiceConfig };
    }
    invoiceConfig = { ...defaultInvoiceConfig, ...invoiceConfig };
    applyCustomCss();
}

// --- Initialization ---
document.addEventListener('DOMContentLoaded', () => {
    // 1. Prioritize core UI interaction listeners first
    setupEventListeners();
    try {
        initDateInputs();
    } catch (err) {
        console.error('날짜 입력 초기화 실패:', err);
    }
    try {
        loadInvoiceConfig();
    } catch (err) {
        console.error('명세서 설정 로드 실패:', err);
    }
    try {
        initFirebase();
    } catch (err) {
        console.error('Firebase 초기화 실패:', err);
    }
    switchView('dashboard');
});

// Load state from localStorage or seed demo data
function loadData() {
    const data = localStorage.getItem(STORAGE_KEY);
    if (data) {
        try {
            state = JSON.parse(data);
            // Verify structure
            if (!state.customers) state.customers = [];
            if (!state.inspections) state.inspections = [];
            if (!state.parts) state.parts = [];
        } catch (e) {
            console.error('Failed to parse localStorage data', e);
            loadDemoData();
        }
    } else {
        loadDemoData();
    }
    migrateState();
}

function migrateState() {
    let migrated = false;
    
    // Migrate customers
    state.customers.forEach(c => {
        let customerMigrated = false;

        // 1. If devices is an object (Map) instead of an array, convert it to array
        if (c.devices && typeof c.devices === 'object' && !Array.isArray(c.devices)) {
            try {
                c.devices = Object.keys(c.devices)
                    .sort((a, b) => {
                        const numA = parseInt(a, 10);
                        const numB = parseInt(b, 10);
                        if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
                        return a.localeCompare(b);
                    })
                    .map(key => c.devices[key]);
                customerMigrated = true;
            } catch (err) {
                console.error("devices Map to Array conversion failed for customer", c.name, err);
                c.devices = [];
            }
        }

        // 2. If devices is missing or empty, assign default device
        if (!c.devices || !Array.isArray(c.devices) || c.devices.length === 0) {
            c.devices = [{
                id: c.id + '-dev1',
                type: '복사기',
                name: '복사기 기본',
                model: c.copierModel || '미지정',
                serial: c.serialNumber || '',
                image: c.serialImage || '',
                price: c.contractAmount || 0,
                contractBw: c.contractBw || 0,
                contractColor: c.contractColor || 0,
                overBwPrice: c.overBwPrice || 0,
                overColorPrice: c.overColorPrice || 0
            }];
            // Cleanup old properties
            delete c.copierModel;
            delete c.serialNumber;
            delete c.serialImage;
            
            customerMigrated = true;
        }

        // 3. Migrate global billing to first device if exists
        if (c.contractAmount !== undefined || c.contractBw !== undefined || c.overBwPrice !== undefined) {
            if (c.devices && c.devices.length > 0) {
                if (c.devices[0].price === undefined || c.devices[0].price === 0) c.devices[0].price = c.contractAmount || 0;
                if (c.devices[0].contractBw === undefined) c.devices[0].contractBw = c.contractBw || 0;
                if (c.devices[0].contractColor === undefined) c.devices[0].contractColor = c.contractColor || 0;
                if (c.devices[0].overBwPrice === undefined) c.devices[0].overBwPrice = c.overBwPrice || 0;
                if (c.devices[0].overColorPrice === undefined) c.devices[0].overColorPrice = c.overColorPrice || 0;
            }
            
            delete c.contractAmount;
            delete c.contractBw;
            delete c.contractColor;
            delete c.overBwPrice;
            delete c.overColorPrice;

            customerMigrated = true;
        }

        // If this customer was migrated, save it back to Firestore and mark global migrated flag
        if (customerMigrated) {
            migrated = true;
            if (isCloudMode && db) {
                db.collection('customers').doc(c.id).set(c, {merge: true});
            }
        }
    });

    // Migrate inspections
    state.inspections.forEach(i => {
        let localMigrated = false;

        // Ensure date is a valid string
        if (!i.date) {
            i.date = getLocalDateString();
            localMigrated = true;
            migrated = true;
        } else if (typeof i.date !== 'string') {
            if (i.date.toDate && typeof i.date.toDate === 'function') {
                i.date = getLocalDateString(i.date.toDate());
            } else {
                try {
                    const parsedDate = getLocalDateString(new Date(i.date));
                    if (parsedDate === 'Invalid Date') {
                        i.date = getLocalDateString();
                    } else {
                        i.date = parsedDate;
                    }
                } catch (e) {
                    i.date = getLocalDateString();
                }
            }
            localMigrated = true;
            migrated = true;
        }

        const cust = state.customers.find(c => String(c.id) === String(i.customerId));
        if (cust && cust.devices && cust.devices.length === 1) {
            if (String(i.deviceId) !== String(cust.devices[0].id)) {
                i.deviceId = cust.devices[0].id;
                localMigrated = true;
                migrated = true;
            }
        } else if (!i.deviceId) {
            i.deviceId = i.customerId + '-dev1';
            localMigrated = true;
            migrated = true;
        }

        if (localMigrated && isCloudMode && db) {
            db.collection('inspections').doc(i.id).set(i, {merge: true});
        }
    });

    // Auto-recalculate usages for customers if zero usage detected on subsequent inspections
    const uniqueCustomerIds = [...new Set(state.inspections.map(i => String(i.customerId)))];
    uniqueCustomerIds.forEach(cId => {
        const custInsps = state.inspections.filter(i => String(i.customerId) === String(cId));
        if (custInsps.length > 1) {
            const needsRecalc = custInsps.some((i, idx) => idx > 0 && Number(i.bwCounter) > 0 && Number(i.bwUsage) === 0);
            if (needsRecalc) {
                recalculateUsageForCustomer(cId);
            }
        }
    });

    if (migrated && !isCloudMode) {
        saveToStorage();
    }
}

function loadDemoData() {
    state = JSON.parse(JSON.stringify(demoData)); // Deep clone
    if (!state.parts) state.parts = [];
    saveToStorage();
}

function saveToStorage() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// --- Navigation ---
function setupEventListeners() {
    // Sidebar view toggle
    document.querySelectorAll('.sidebar .nav-links li').forEach(li => {
        li.addEventListener('click', (e) => {
            e.preventDefault();
            const view = li.getAttribute('data-view');
            switchView(view);
        });
    });

    // Header Action Button (Contextual)
    const headerActionBtn = document.getElementById('headerActionBtn');
    headerActionBtn.addEventListener('click', () => {
        if (currentView === 'customers') {
            openCustomerModal();
        } else if (currentView === 'parts') {
            openPartModal();
        } else if (currentView === 'history') {
            openInspectionModal(null, historyState.customerId || null);
        } else {
            openInspectionModal();
        }
    });

    // Customer Form Submit
    document.getElementById('customerForm').addEventListener('submit', handleCustomerFormSubmit);

    // Inspection Form Submit
    document.getElementById('inspectionForm').addEventListener('submit', handleInspectionFormSubmit);

    // Search & Filters
    document.getElementById('customerSearchInput').addEventListener('input', renderCustomersTable);
    document.getElementById('inspectionSearchInput').addEventListener('input', renderInspectionsTable);
    document.getElementById('inspectionMonthFilter').addEventListener('change', renderInspectionsTable);
    document.getElementById('clearInspectionMonthBtn').addEventListener('click', () => {
        document.getElementById('inspectionMonthFilter').value = '';
        renderInspectionsTable();
    });

    const anDeviceFilterEl = document.getElementById('anDeviceFilter');
    if (anDeviceFilterEl) {
        anDeviceFilterEl.addEventListener('change', (e) => {
            analyticsSelectedDeviceKey = e.target.value || 'all';
            renderAnalytics();
        });
    }

    // Backup & Restore
    document.getElementById('exportDataBtn').addEventListener('click', exportData);
    document.getElementById('importDataFile').addEventListener('change', importData);
    document.getElementById('clearAllDataBtn').addEventListener('click', () => {
        const msg = isCloudMode 
            ? '클라우드와 로컬 저장소의 모든 고객 정보 및 점검 기록이 영구적으로 삭제됩니다. 계속하시겠습니까?'
            : '저장된 모든 고객 정보와 점검 기록이 영구적으로 삭제됩니다. 계속하시겠습니까?';
        if (confirm(msg)) {
            if (isCloudMode && db) {
                const batch = db.batch();
                state.customers.forEach(c => batch.delete(db.collection('customers').doc(c.id)));
                state.inspections.forEach(i => batch.delete(db.collection('inspections').doc(i.id)));
                batch.commit().then(() => {
                    state.customers = [];
                    state.inspections = [];
                    saveToStorage();
                    alert('모든 클라우드 및 로컬 데이터가 초기화되었습니다.');
                    location.reload();
                }).catch(err => {
                    console.error("클라우드 초기화 실패:", err);
                    alert("클라우드 데이터 초기화 중 오류가 발생했습니다: " + err.message);
                });
            } else {
                state.customers = [];
                state.inspections = [];
                saveToStorage();
                alert('모든 데이터가 초기화되었습니다.');
                location.reload();
            }
        }
    });

    // Customer Add button inside customer view
    document.getElementById('addCustomerBtn').addEventListener('click', () => openCustomerModal());
    document.getElementById('addInspectionBtn').addEventListener('click', () => openInspectionModal());

    // Parts Event Listeners
    const addPartBtn = document.getElementById('addPartBtn');
    if (addPartBtn) {
        addPartBtn.addEventListener('click', () => openPartModal());
    }
    const partSearchInput = document.getElementById('partSearchInput');
    if (partSearchInput) {
        partSearchInput.addEventListener('input', renderPartsTable);
    }
    const partForm = document.getElementById('partForm');
    if (partForm) {
        partForm.addEventListener('submit', handlePartFormSubmit);
    }
    
    const manualInvoiceForm = document.getElementById('manualInvoiceForm');
    if (manualInvoiceForm) {
        manualInvoiceForm.addEventListener('submit', handleManualInvoiceFormSubmit);
    }
    
    // Replaced parts in inspection modal
    const addInspectionPartBtn = document.getElementById('addInspectionPartBtn');
    if (addInspectionPartBtn) {
        addInspectionPartBtn.addEventListener('click', addInspectionPart);
    }

    // Firebase Settings Trigger
    document.getElementById('openFirebaseModalBtn').addEventListener('click', openFirebaseModal);
    const headerSettingsBtn = document.getElementById('headerSettingsBtn');
    if (headerSettingsBtn) {
        headerSettingsBtn.addEventListener('click', openFirebaseModal);
    }
    document.getElementById('firebaseConfigForm').addEventListener('submit', handleFirebaseConfigSubmit);
    document.getElementById('clearFirebaseConfigBtn').addEventListener('click', clearFirebaseConfig);

    const fbConfigFileInput = document.getElementById('fbConfigFileInput');
    if (fbConfigFileInput) {
        fbConfigFileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (evt) => {
                const text = evt.target.result;
                try {
                    const parsed = parseFirebaseConfig(text);
                    document.getElementById('fbConfigJson').value = JSON.stringify(parsed, null, 2);
                    
                    const testResult = document.getElementById('firebaseConnectionTestResult');
                    testResult.style.display = 'block';
                    testResult.className = 'success';
                    testResult.innerHTML = '<i class="fa-solid fa-circle-check"></i> 파일에서 설정을 성공적으로 읽어왔습니다. [연동 및 저장]을 클릭하여 완료해주세요.';
                } catch (err) {
                    alert('설정 파일을 분석하지 못했습니다. 형식을 확인해주세요.\n(' + err.message + ')');
                }
            };
            reader.readAsText(file);
        });
    }

    // Serial Image Upload Trigger
    const serialImageInput = document.getElementById('serialImageInput');
    if (serialImageInput) {
        serialImageInput.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;

            try {
                const previewContainer = document.getElementById('serialImagePreviewContainer');
                const previewImg = document.getElementById('serialImagePreview');

                // Set loading spinner SVG
                previewImg.src = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="%230ea5e9" d="M12,4V2A10,10,0,0,0,2,12H4A8,8,0,0,1,12,4Z"><animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="1s" repeatCount="indefinite"/></path></svg>';
                previewContainer.style.display = 'block';

                const compressedBase64 = await compressSerialImage(file);
                currentSerialImageBase64 = compressedBase64;
                previewImg.src = compressedBase64;
            } catch (err) {
                console.error("사진 압축 가공 에러:", err);
                alert("사진을 첨부하는 중 오류가 발생했습니다.");
            }
        });
    }

    const deleteSerialImageBtn = document.getElementById('deleteSerialImageBtn');
    if (deleteSerialImageBtn) {
        deleteSerialImageBtn.addEventListener('click', () => {
            currentSerialImageBase64 = null;
            const serialImageInputEl = document.getElementById('serialImageInput');
            if (serialImageInputEl) serialImageInputEl.value = '';
            const previewContainer = document.getElementById('serialImagePreviewContainer');
            if (previewContainer) previewContainer.style.display = 'none';
            const previewImg = document.getElementById('serialImagePreview');
            if (previewImg) previewImg.src = '';
        });
    }

    // Report Event Listeners
    const generateReportBtn = document.getElementById('generateReportBtn');
    if (generateReportBtn) {
        generateReportBtn.addEventListener('click', generateMonthlyReport);
    }

    // Customer Count History Event Listeners
    setupHistoryEventListeners();


    // Window resize event for report scaling
    window.addEventListener('resize', () => {
        const reportView = document.getElementById('reportView');
        if (reportView && reportView.classList.contains('active')) {
            adjustReportScale();
        }
    });
}

function initDateInputs() {
    const today = getLocalDateString();
    document.getElementById('inspectionDate').value = today;
    
    // Set default month filter to current year/month
    const currentYearMonth = today.substring(0, 7); // "YYYY-MM"
    const inspectionMonthFilter = document.getElementById('inspectionMonthFilter');
    if (inspectionMonthFilter) {
        inspectionMonthFilter.value = currentYearMonth;
    }
    
    const reportMonthFilter = document.getElementById('reportMonthFilter');
    if (reportMonthFilter) {
        reportMonthFilter.value = currentYearMonth;
    }
}

function switchView(viewName) {
    currentView = viewName;
    
    // Update active nav link
    document.querySelectorAll('.sidebar .nav-links li').forEach(li => {
        if (li.getAttribute('data-view') === viewName) {
            li.classList.add('active');
        } else {
            li.classList.remove('active');
        }
    });

    // Show/hide view sections
    document.querySelectorAll('.view-section').forEach(sec => {
        sec.classList.remove('active');
    });
    
    const activeSection = document.getElementById(`${viewName}View`);
    if (activeSection) {
        activeSection.classList.add('active');
    }

    // Update Header Context
    const viewTitle = document.getElementById('viewTitle');
    const viewSubtitle = document.getElementById('viewSubtitle');
    const headerActionBtn = document.getElementById('headerActionBtn');

    // Reset action button display by default
    headerActionBtn.style.display = 'inline-flex';

    if (viewName === 'dashboard') {
        viewTitle.textContent = '대시보드';
        viewSubtitle.textContent = '복사기 사용량 및 월간 점검 현황 요약';
        headerActionBtn.innerHTML = '<i class="fa-solid fa-file-signature"></i><span>점검 기록 등록</span>';
        renderDashboard();
    } else if (viewName === 'customers') {
        viewTitle.textContent = '고객사 관리';
        viewSubtitle.textContent = '등록된 관리 대상 고객사 목록 및 기기 현황';
        headerActionBtn.innerHTML = '<i class="fa-solid fa-user-plus"></i><span>고객 등록</span>';
        renderCustomersTable();
    } else if (viewName === 'inspections') {
        viewTitle.textContent = '점검 대장';
        viewSubtitle.textContent = '월별 전체 복사기 점검 내역 및 사용량 증감';
        headerActionBtn.innerHTML = '<i class="fa-solid fa-file-signature"></i><span>점검 기록 등록</span>';
        const inspectionMonthFilter = document.getElementById('inspectionMonthFilter');
        if (inspectionMonthFilter && !inspectionMonthFilter.value) {
            const today = getLocalDateString();
            const currentYearMonth = today.substring(0, 7);
            inspectionMonthFilter.value = currentYearMonth;
        }
        renderInspectionsTable();
    } else if (viewName === 'history') {
        viewTitle.textContent = '업체별 카운트 히스토리';
        viewSubtitle.textContent = '고객사별 월간 사용량 추이, 기간별 총 사용량, 평균 사용량 및 카운터 그래프 분석';
        headerActionBtn.innerHTML = '<i class="fa-solid fa-file-signature"></i><span>점검 기록 등록</span>';
        renderCustomerHistoryView();
    } else if (viewName === 'parts') {
        viewTitle.textContent = '부품 관리';
        viewSubtitle.textContent = '복사기 점검 시 사용하는 교체 부품의 품목 및 단가 관리';
        headerActionBtn.innerHTML = '<i class="fa-solid fa-plus"></i><span>부품 등록</span>';
        renderPartsTable();
    } else if (viewName === 'report') {
        viewTitle.textContent = '월간 리포트';
        viewSubtitle.textContent = '월별 전체 점검 및 정산 보고서 인쇄 및 PDF 내보내기';
        headerActionBtn.style.display = 'none';
        
        const reportMonthFilter = document.getElementById('reportMonthFilter');
        if (reportMonthFilter && !reportMonthFilter.value) {
            const today = getLocalDateString();
            const currentYearMonth = today.substring(0, 7); // "YYYY-MM"
            reportMonthFilter.value = currentYearMonth;
        }
        
        generateMonthlyReport();
        setTimeout(adjustReportScale, 50);
    } else if (viewName === 'analytics') {
        viewTitle.textContent = '통계 분석';
        viewSubtitle.textContent = '전체 고객사 복사기 사용량 추이, 컬러/흑백 비율 및 종합 경영 통계';
        headerActionBtn.style.display = 'none';
        renderAnalytics();
    }
}

// --- Logic: Counter Calculations & Helper Functions ---

/**
 * Recalculate usage for a specific customer.
 * Sorts all inspections for that customer chronologically and calculates the usage difference.
 */
async function recalculateUsageForCustomer(customerId) {
    const cust = state.customers.find(c => String(c.id) === String(customerId));
    // Get all inspections for this customer
    const custInspections = state.inspections.filter(i => String(i.customerId) === String(customerId));
    
    // Sort by date ascending, then by ID (order of creation) if dates match
    custInspections.sort((a, b) => {
        const parsedA = a.date ? new Date(a.date).getTime() : 0;
        const parsedB = b.date ? new Date(b.date).getTime() : 0;
        const timeA = isNaN(parsedA) ? 0 : parsedA;
        const timeB = isNaN(parsedB) ? 0 : parsedB;
        if (timeA !== timeB) return timeA - timeB;
        return (a.id || '').localeCompare(b.id || '');
    });

    // If customer only has 1 device, ensure all inspections use that device ID
    if (cust && cust.devices && cust.devices.length === 1) {
        const singleDevId = cust.devices[0].id;
        custInspections.forEach(i => {
            if (String(i.deviceId) !== String(singleDevId)) {
                i.deviceId = singleDevId;
            }
        });
    } else if (cust && cust.devices && cust.devices.length > 1) {
        const validDevIds = new Set(cust.devices.map(d => String(d.id)));
        custInspections.forEach(i => {
            if (!i.deviceId || !validDevIds.has(String(i.deviceId))) {
                i.deviceId = cust.devices[0].id;
            }
        });
    }

    const changedInspections = [];

    // Group by deviceId
    const deviceIds = [...new Set(custInspections.map(i => String(i.deviceId)))];

    deviceIds.forEach(devId => {
        const devInspections = custInspections.filter(i => String(i.deviceId) === String(devId));
        
        devInspections.forEach((insp, index) => {
            let newBwUsage = 0;
            let newColorUsage = 0;
            if (index > 0) {
                const prev = devInspections[index - 1];
                const prevBw = Number(prev.bwCounter) || 0;
                const prevColor = Number(prev.colorCounter) || 0;
                const currBw = Number(insp.bwCounter) || 0;
                const currColor = Number(insp.colorCounter) || 0;
                
                newBwUsage = Math.max(0, currBw - prevBw);
                newColorUsage = Math.max(0, currColor - prevColor);
            }
            
            newBwUsage = Number(newBwUsage) || 0;
            newColorUsage = Number(newColorUsage) || 0;

            if (insp.bwUsage !== newBwUsage || insp.colorUsage !== newColorUsage) {
                insp.bwUsage = newBwUsage;
                insp.colorUsage = newColorUsage;
                changedInspections.push(insp);
            }
        });
    });

    // Update main state array
    state.inspections = state.inspections.map(insp => {
        if (String(insp.customerId) === String(customerId)) {
            const updated = custInspections.find(ci => String(ci.id) === String(insp.id));
            return updated || insp;
        }
        return insp;
    });

    saveToStorage();

    // If cloud mode is active and there are updates, batch update Firestore
    if (isCloudMode && db && changedInspections.length > 0) {
        try {
            const batch = db.batch();
            changedInspections.forEach(insp => {
                if (insp && insp.id) {
                    const docRef = db.collection('inspections').doc(insp.id);
                    batch.set(docRef, {
                        deviceId: insp.deviceId,
                        bwUsage: insp.bwUsage || 0,
                        colorUsage: insp.colorUsage || 0
                    }, { merge: true });
                }
            });
            await batch.commit();
        } catch (err) {
            console.error("Firestore usage calculation sync failed:", err);
        }
    }
}

/**
 * Gets the latest inspection prior to a given date for a customer.
 */
function getPreviousInspection(deviceId, beforeDateStr, excludeId = null, customerId = null) {
    const beforeDate = new Date(beforeDateStr);
    
    let candidates = state.inspections.filter(i => {
        if (String(i.deviceId) !== String(deviceId)) return false;
        if (excludeId && String(i.id) === String(excludeId)) return false;
        return new Date(i.date) < beforeDate;
    });

    // Fallback if deviceId didn't match: search by customerId
    if (candidates.length === 0 && customerId) {
        candidates = state.inspections.filter(i => {
            if (String(i.customerId) !== String(customerId)) return false;
            if (excludeId && String(i.id) === String(excludeId)) return false;
            return new Date(i.date) < beforeDate;
        });
    }

    if (candidates.length === 0) return null;

    // Sort by date descending to get the closest one
    candidates.sort((a, b) => new Date(b.date) - new Date(a.date));
    return candidates[0];
}

// --- UI Rendering: Dashboard ---

function renderDashboard() {
    try {
        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth(); // 0-11
        
        const currentMonthStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
        
        // Previous month details
        let prevYear = currentYear;
        let prevMonth = currentMonth - 1;
        if (prevMonth < 0) {
            prevMonth = 11;
            prevYear -= 1;
        }
        const prevMonthStr = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}`;

        // Filter inspections for this month and previous month
        const thisMonthInsps = state.inspections.filter(i => i.date && typeof i.date === 'string' && i.date.startsWith(currentMonthStr));
        const prevMonthInsps = state.inspections.filter(i => i.date && typeof i.date === 'string' && i.date.startsWith(prevMonthStr));

        // Stat 1: Total Customers
        const totalCustomers = state.customers.length;
        document.getElementById('totalCustomersVal').textContent = totalCustomers;
        
        // Customer growth this month
        const addedThisMonth = state.customers.filter(c => c.createdAt && typeof c.createdAt === 'string' && c.createdAt.startsWith(currentMonthStr)).length;
        const customerDiffEl = document.getElementById('customersDiffVal');
        if (addedThisMonth > 0) {
            customerDiffEl.className = 'diff plus';
            customerDiffEl.innerHTML = `<i class="fa-solid fa-caret-up"></i> 이번 달 +${addedThisMonth} 신규`;
        } else {
            customerDiffEl.className = 'diff zero';
            customerDiffEl.innerHTML = '변동 없음';
        }

        // Stat 2: Total B&W Usage
        const thisMonthBwUsage = thisMonthInsps.reduce((sum, curr) => sum + (curr.bwUsage || 0), 0);
        const prevMonthBwUsage = prevMonthInsps.reduce((sum, curr) => sum + (curr.bwUsage || 0), 0);
        document.getElementById('monthlyBwVal').textContent = thisMonthBwUsage.toLocaleString();
        
        const bwDiffEl = document.getElementById('monthlyBwDiffVal');
        const bwDiffVal = thisMonthBwUsage - prevMonthBwUsage;
        if (bwDiffVal > 0) {
            bwDiffEl.className = 'diff plus';
            bwDiffEl.innerHTML = `<i class="fa-solid fa-caret-up"></i> 전월대비 +${bwDiffVal.toLocaleString()}`;
        } else if (bwDiffVal < 0) {
            bwDiffEl.className = 'diff minus';
            bwDiffEl.innerHTML = `<i class="fa-solid fa-caret-down"></i> 전월대비 ${bwDiffVal.toLocaleString()}`;
        } else {
            bwDiffEl.className = 'diff zero';
            bwDiffEl.innerHTML = '전월 대비 동일';
        }

        // Stat 3: Total Color Usage
        const thisMonthColorUsage = thisMonthInsps.reduce((sum, curr) => sum + (curr.colorUsage || 0), 0);
        const prevMonthColorUsage = prevMonthInsps.reduce((sum, curr) => sum + (curr.colorUsage || 0), 0);
        document.getElementById('monthlyColorVal').textContent = thisMonthColorUsage.toLocaleString();
        
        const colorDiffEl = document.getElementById('monthlyColorDiffVal');
        const colorDiffVal = thisMonthColorUsage - prevMonthColorUsage;
        if (colorDiffVal > 0) {
            colorDiffEl.className = 'diff plus';
            colorDiffEl.innerHTML = `<i class="fa-solid fa-caret-up"></i> 전월대비 +${colorDiffVal.toLocaleString()}`;
        } else if (colorDiffVal < 0) {
            colorDiffEl.className = 'diff minus';
            colorDiffEl.innerHTML = `<i class="fa-solid fa-caret-down"></i> 전월대비 ${colorDiffVal.toLocaleString()}`;
        } else {
            colorDiffEl.className = 'diff zero';
            colorDiffEl.innerHTML = '전월 대비 동일';
        }

        // Stat 4: Inspection Progress (Inspected TARGET Customers this month / Total TARGET Customers)
        const targetCustomers = state.customers.filter(c => c.isMonthlyInspection !== false);
        const totalTargetCount = targetCustomers.length;
        const targetCustomerIds = new Set(targetCustomers.map(c => c.id));
        
        const inspectedCustomerIds = new Set(thisMonthInsps.map(i => i.customerId));
        const inspectedTargetCount = [...inspectedCustomerIds].filter(id => targetCustomerIds.has(id)).length;
        
        const progressPercent = totalTargetCount > 0 ? Math.round((inspectedTargetCount / totalTargetCount) * 100) : 0;
        
        document.getElementById('inspectionProgressVal').textContent = `${progressPercent}%`;
        const progressDiffEl = document.getElementById('inspectionProgressDiffVal');
        progressDiffEl.className = 'diff zero';
        progressDiffEl.innerHTML = `점검 완료: ${inspectedTargetCount} / 전체 대상: ${totalTargetCount} 개소`;

        // Render Recent Inspections Table
        renderRecentInspections();

        // Render Charts
        renderUsageChart();

        // Render Top Usage Customers
        renderTopUsageCustomers(currentMonthStr);
    } catch (err) {
        console.error("대시보드 렌더링 중 오류:", err);
    }
}

function renderRecentInspections() {
    const tbody = document.getElementById('recentInspectionsTbody');
    tbody.innerHTML = '';

    // Take top 5 most recent inspections, sorting by date descending, then ID descending
    const sorted = [...state.inspections].sort((a, b) => {
        const timeA = a.date ? new Date(a.date).getTime() : 0;
        const timeB = b.date ? new Date(b.date).getTime() : 0;
        if (timeB !== timeA) return timeB - timeA;
        return (b.id || '').localeCompare(a.id || '');
    }).slice(0, 5);

    if (sorted.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align: center; color: var(--text-muted);">점검 기록이 없습니다.</td></tr>';
        return;
    }

    sorted.forEach(insp => {
        const customer = state.customers.find(c => String(c.id) === String(insp.customerId));
        const customerName = customer ? customer.name : '알 수 없는 고객';
        
        const bwCounterVal = Number(insp.bwCounter) || 0;
        const colorCounterVal = Number(insp.colorCounter) || 0;
        let bwUsageVal = Number(insp.bwUsage) || 0;
        let colorUsageVal = Number(insp.colorUsage) || 0;

        // Fallback: If usage is 0, check if there is an earlier inspection to calculate true usage
        if (bwUsageVal === 0 && insp.bwCounter) {
            const prev = getPreviousInspection(insp.deviceId, insp.date, insp.id, insp.customerId);
            if (prev && Number(prev.bwCounter) > 0) {
                const calcBw = Math.max(0, Number(insp.bwCounter) - Number(prev.bwCounter));
                const calcColor = Math.max(0, Number(insp.colorCounter) - Number(prev.colorCounter));
                if (calcBw > 0) {
                    bwUsageVal = calcBw;
                    insp.bwUsage = calcBw;
                }
                if (calcColor > 0) {
                    colorUsageVal = calcColor;
                    insp.colorUsage = calcColor;
                }
            }
        }

        let bwUsageDisplay = '';
        if (bwUsageVal > 0) {
            let overBadge = '';
            if (customer) {
                const dev = customer.devices ? customer.devices.find(d => String(d.id) === String(insp.deviceId)) : null;
                const limit = dev ? Number(dev.contractBw) : (Number(customer.contractBw) || 0);
                if (limit > 0 && bwUsageVal > limit) {
                    const over = bwUsageVal - limit;
                    overBadge = `<span class="badge badge-danger" style="margin-left:0.25rem;">초과 (+${over.toLocaleString()})</span>`;
                }
            }
            bwUsageDisplay = `<span style="font-weight:600; color:var(--success);">+${bwUsageVal.toLocaleString()}</span>${overBadge}`;
        } else if (bwUsageVal < 0) {
            bwUsageDisplay = `<span class="badge badge-danger">${bwUsageVal.toLocaleString()} (감소)</span>`;
        } else {
            bwUsageDisplay = '<span class="badge badge-info">기준</span>';
        }

        let colorUsageDisplay = '';
        if (colorUsageVal > 0) {
            let overBadge = '';
            if (customer) {
                const dev = customer.devices ? customer.devices.find(d => String(d.id) === String(insp.deviceId)) : null;
                const limit = dev ? Number(dev.contractColor) : (Number(customer.contractColor) || 0);
                if (limit > 0 && colorUsageVal > limit) {
                    const over = colorUsageVal - limit;
                    overBadge = `<span class="badge badge-danger" style="margin-left:0.25rem;">초과 (+${over.toLocaleString()})</span>`;
                }
            }
            colorUsageDisplay = `<span style="font-weight:600; color:#f472b6;">+${colorUsageVal.toLocaleString()}</span>${overBadge}`;
        } else if (colorUsageVal < 0) {
            colorUsageDisplay = `<span class="badge badge-danger">${colorUsageVal.toLocaleString()} (감소)</span>`;
        } else {
            colorUsageDisplay = '<span class="badge badge-info">기준</span>';
        }

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td data-label="점검일" style="font-weight:600;">${insp.date || '-'}</td>
            <td data-label="고객사명"><span style="font-weight: 600; cursor:pointer; color:var(--primary);" onclick="openDetailModal('${insp.customerId}')" title="클릭하여 점검 이력 보기">${customerName}</span></td>
            <td data-label="흑백 카운터">${bwCounterVal.toLocaleString()}</td>
            <td data-label="컬러 카운터" style="color:#d8b4fe;">${colorCounterVal.toLocaleString()}</td>
            <td data-label="흑백 사용량">
                <div style="display: flex; align-items: center; gap: 0.35rem; justify-content: flex-end;">
                    ${bwUsageDisplay}
                </div>
            </td>
            <td data-label="컬러 사용량">
                <div style="display: flex; align-items: center; gap: 0.35rem; justify-content: flex-end;">
                    ${colorUsageDisplay}
                </div>
            </td>
            <td data-label="특이사항">
                <span style="font-size:0.85rem; color:var(--text-secondary);">${insp.notes || '-'}</span>
                ${insp.parts && Array.isArray(insp.parts) && insp.parts.length > 0 ? `
                    <div style="margin-top: 0.35rem; display: flex; flex-wrap: wrap; gap: 0.25rem;">
                        ${insp.parts.map(p => `
                            <span class="badge badge-info" style="font-size: 0.75rem; background-color: rgba(59, 130, 246, 0.15); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.3); padding: 0.15rem 0.35rem; display: inline-flex; align-items: center; gap: 0.15rem;">
                                <i class="fa-solid fa-screwdriver-wrench" style="font-size:0.65rem;"></i>
                                ${p.name} (${p.quantity}개)
                            </span>
                        `).join('')}
                    </div>
                ` : ''}
            </td>
            <td data-label="관리">
                <div style="display:flex; gap:0.35rem;">
                    <button class="btn-icon btn-secondary" onclick="openInspectionModal('${insp.id}')" title="수정"><i class="fa-solid fa-pen-to-square" style="color: var(--warning);"></i></button>
                    <button class="btn-icon btn-danger" onclick="deleteInspection('${insp.id}', '${insp.customerId}')" title="삭제"><i class="fa-solid fa-trash"></i></button>
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

function renderTopUsageCustomers(currentMonthStr) {
    const container = document.getElementById('topUsageCustomers');
    container.innerHTML = '';

    // Filter inspections for this month
    const thisMonthInsps = state.inspections.filter(i => i.date && typeof i.date === 'string' && i.date.startsWith(currentMonthStr));

    // Calculate usage per customer
    const usageMap = {};
    thisMonthInsps.forEach(insp => {
        if (!usageMap[insp.customerId]) {
            usageMap[insp.customerId] = { bw: 0, color: 0, total: 0 };
        }
        usageMap[insp.customerId].bw += insp.bwUsage;
        usageMap[insp.customerId].color += insp.colorUsage;
        usageMap[insp.customerId].total += (insp.bwUsage + insp.colorUsage);
    });

    // Convert to list & sort
    const list = Object.keys(usageMap).map(id => {
        const customer = state.customers.find(c => String(c.id) === String(id));
        
        let modelStr = '-';
        if (customer) {
            if (customer.devices && customer.devices.length > 0) {
                modelStr = customer.devices[0].model || '미지정';
                if (customer.devices.length > 1) {
                    modelStr += ` 외 ${customer.devices.length - 1}대`;
                }
            } else if (customer.copierModel) {
                modelStr = customer.copierModel;
            }
        }

        return {
            id,
            name: customer ? customer.name : '알 수 없음',
            model: modelStr,
            bw: usageMap[id].bw,
            color: usageMap[id].color,
            total: usageMap[id].total
        };
    }).sort((a, b) => b.total - a.total).slice(0, 4);

    if (list.length === 0) {
        container.innerHTML = '<p style="color: var(--text-muted); text-align: center; margin-top: 3rem;">이번 달 사용 기록이 없습니다.</p>';
        return;
    }

    // Find max total to calculate percentages
    const maxTotal = list[0].total || 1;

    list.forEach(item => {
        const percent = Math.round((item.total / maxTotal) * 100);
        
        const card = document.createElement('div');
        card.style.display = 'flex';
        card.style.flexDirection = 'column';
        card.style.gap = '0.4rem';
        card.style.padding = '0.75rem 0';
        
        card.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.9rem; gap:0.5rem;">
                <span style="font-weight:600; cursor:pointer; color:var(--text-primary);" onclick="openCustomerHistory('${item.id}')" title="클릭하여 업체 카운트 히스토리 보기"><span style="color:var(--primary);">${item.name}</span> <span style="font-size:0.75rem; color:var(--text-muted); font-weight:normal;">(${item.model})</span></span>
                <span style="font-weight:700; color:var(--primary); white-space:nowrap;">${(Number(item.total) || 0).toLocaleString()} 매</span>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:0.75rem; color:var(--text-secondary); margin-bottom:0.2rem;">
                <span>흑백: ${(Number(item.bw) || 0).toLocaleString()}매</span>
                <span>컬러: ${(Number(item.color) || 0).toLocaleString()}매</span>
            </div>
            <div style="width:100%; height:8px; background:rgba(255,255,255,0.06); border-radius:4px; overflow:hidden;">
                <div style="width:${percent}%; height:100%; background:var(--primary-gradient); border-radius:4px;"></div>
            </div>
        `;
        container.appendChild(card);
    });
}

function getDeviceChartLabel(stat, includeCustomerName = true) {
    const model = stat.model || '미지정';
    const customName = (stat.deviceName && stat.deviceName !== '복사기 RT' && stat.deviceName !== '복사기 기본' && stat.deviceName !== model)
        ? stat.deviceName
        : '';
    let devPart = customName ? `${model} (${customName})` : model;
    if (!customName && stat.hasMultipleDevices && stat.serial) {
        const snShort = stat.serial.length > 6 ? stat.serial.slice(-4) : stat.serial;
        devPart = `${model} [${snShort}]`;
    }
    return includeCustomerName ? `${stat.customerName} · ${devPart}` : devPart;
}

function renderPerDeviceBwColorGrid(containerEl, chartList, months, labels, deviceStatsList, options = {}) {
    destroyChartList(chartList);
    if (!containerEl) return 0;
    containerEl.innerHTML = '';

    // Include every device with any activity in target months (or fallback to all devices if none have activity)
    const items = deviceStatsList.map(stat => {
        let periodBw = 0;
        let periodColor = 0;
        const bwData = [];
        const colorData = [];
        months.forEach(m => {
            const cell = stat.monthly && stat.monthly[m];
            const b = cell ? (Number(cell.bw) || 0) : 0;
            const c = cell ? (Number(cell.color) || 0) : 0;
            periodBw += b;
            periodColor += c;
            bwData.push(b);
            colorData.push(c);
        });
        return {
            stat,
            periodBw,
            periodColor,
            periodTotal: periodBw + periodColor,
            bwData,
            colorData
        };
    });

    const activeItems = items.filter(x => x.periodTotal > 0);
    const displayItems = activeItems.length > 0
        ? activeItems.sort((a, b) => b.periodTotal - a.periodTotal)
        : items.sort((a, b) => (a.stat.customerName || '').localeCompare(b.stat.customerName || '', 'ko', { sensitivity: 'base' }));

    if (displayItems.length === 0) {
        containerEl.innerHTML = '<div style="grid-column:1/-1; text-align:center; padding:2.5rem 1rem; color:var(--text-muted); font-size:0.88rem;">표시할 기기 데이터가 없습니다.</div>';
        return 0;
    }

    displayItems.forEach((item) => {
        const stat = item.stat;
        const safeCustId = escapeHistoryHtml(String(stat.customerId));
        const safeDevId = escapeHistoryHtml(String(stat.deviceId));
        const titleText = getDeviceChartLabel(stat, true);
        const subParts = [];
        if (stat.serial) subParts.push(`S/N: ${stat.serial}`);
        if (stat.contractBw > 0 || stat.contractColor > 0) {
            subParts.push(`계약 흑백 ${stat.contractBw.toLocaleString()} / 컬러 ${stat.contractColor.toLocaleString()}`);
        }

        const card = document.createElement('div');
        card.className = 'device-chart-card';
        card.innerHTML = `
            <div class="device-chart-card-header">
                <div style="min-width:0;">
                    <div class="device-chart-card-title" onclick="openCustomerHistory('${safeCustId}', '${safeDevId}')" title="클릭하여 이 기기의 상세 히스토리 보기">
                        <i class="fa-solid fa-print" style="color:var(--primary); font-size:0.78rem; margin-right:0.35rem;"></i>${escapeHistoryHtml(titleText)}
                    </div>
                    ${subParts.length > 0 ? `<div class="device-chart-card-sub">${escapeHistoryHtml(subParts.join(' · '))}</div>` : ''}
                </div>
                <div class="device-chart-card-stats">
                    <span class="device-chart-stat-bw">흑백 ${item.periodBw.toLocaleString()}</span>
                    <span class="device-chart-stat-color">컬러 ${item.periodColor.toLocaleString()}</span>
                </div>
            </div>
            <div class="device-chart-canvas-wrap">
                <canvas></canvas>
            </div>
        `;
        containerEl.appendChild(card);

        const canvas = card.querySelector('canvas');
        const ch = new Chart(canvas, {
            type: 'bar',
            data: {
                labels: labels.length > 0 ? labels : ['데이터 없음'],
                datasets: [
                    {
                        label: '흑백(BW)',
                        data: labels.length > 0 ? item.bwData : [0],
                        backgroundColor: 'rgba(59, 130, 246, 0.78)',
                        borderColor: '#60a5fa',
                        borderWidth: 1.5,
                        borderRadius: 4
                    },
                    {
                        label: '컬러(Color)',
                        data: labels.length > 0 ? item.colorData : [0],
                        backgroundColor: 'rgba(192, 132, 252, 0.78)',
                        borderColor: '#c084fc',
                        borderWidth: 1.5,
                        borderRadius: 4
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: {
                    mode: 'index',
                    intersect: false
                },
                plugins: {
                    legend: {
                        position: 'top',
                        labels: {
                            color: '#94a3b8',
                            boxWidth: 10,
                            padding: 8,
                            font: { family: 'Inter, Noto Sans KR', size: 11 }
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: function(ctx) {
                                return ` ${ctx.dataset.label}: ${(Number(ctx.raw) || 0).toLocaleString()} 매`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        stacked: false,
                        grid: { color: 'rgba(255, 255, 255, 0.04)' },
                        ticks: { color: '#94a3b8', font: { family: 'Inter, Noto Sans KR', size: 10 } }
                    },
                    y: {
                        stacked: false,
                        beginAtZero: true,
                        grid: { color: 'rgba(255, 255, 255, 0.04)' },
                        ticks: {
                            color: '#94a3b8',
                            font: { family: 'Inter, Noto Sans KR', size: 10 },
                            callback: function(val) {
                                return val >= 10000 ? (val / 10000).toLocaleString() + '만' : Number(val).toLocaleString();
                            }
                        }
                    }
                }
            }
        });
        chartList.push(ch);
    });

    return displayItems.length;
}

function setDashboardChartMode(mode) {
    dashboardChartMode = mode === 'bw-color' ? 'bw-color' : 'by-device';
    const wrap = document.getElementById('dashChartModeBtns');
    if (wrap) {
        wrap.querySelectorAll('.chart-mode-pill').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-mode') === dashboardChartMode);
        });
    }
    renderUsageChart();
}
window.setDashboardChartMode = setDashboardChartMode;

function renderUsageChart() {
    const ctx = document.getElementById('usageChart');
    const singleWrap = document.getElementById('usageChartWrap');
    const gridEl = document.getElementById('dashDeviceChartsGrid');
    if (!ctx) return;

    // Destroy previous charts
    if (usageChart) {
        usageChart.destroy();
        usageChart = null;
    }
    destroyChartList(dashboardDeviceCharts);

    // Sync pill UI
    const pillWrap = document.getElementById('dashChartModeBtns');
    if (pillWrap) {
        pillWrap.querySelectorAll('.chart-mode-pill').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-mode') === dashboardChartMode);
        });
    }

    // Get last 6 months list (chronological)
    const months = [];
    for (let i = 5; i >= 0; i--) {
        const d = new Date();
        d.setMonth(d.getMonth() - i);
        const yStr = d.getFullYear();
        const mStr = String(d.getMonth() + 1).padStart(2, '0');
        months.push(`${yStr}-${mStr}`);
    }

    const labels = months.map(m => {
        const parts = m.split('-');
        return `${parseInt(parts[1], 10)}월`;
    });

    if (dashboardChartMode === 'by-device' && gridEl) {
        if (singleWrap) singleWrap.style.display = 'none';
        gridEl.style.display = 'grid';
        const { deviceStatsList } = buildAnalyticsDataset();
        renderPerDeviceBwColorGrid(gridEl, dashboardDeviceCharts, months, labels, deviceStatsList);
        return;
    }

    // Combined overall BW/Color view
    if (gridEl) {
        gridEl.style.display = 'none';
        gridEl.innerHTML = '';
    }
    if (singleWrap) singleWrap.style.display = '';

    const bwData = [];
    const colorData = [];
    months.forEach(m => {
        const insps = state.inspections.filter(i => i.date && typeof i.date === 'string' && i.date.startsWith(m));
        const bwSum = insps.reduce((sum, curr) => sum + (Number(curr.bwUsage) || 0), 0);
        const colorSum = insps.reduce((sum, curr) => sum + (Number(curr.colorUsage) || 0), 0);
        bwData.push(bwSum);
        colorData.push(colorSum);
    });

    usageChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                {
                    label: '흑백 사용량',
                    data: bwData,
                    backgroundColor: 'rgba(59, 130, 246, 0.72)',
                    borderColor: '#60a5fa',
                    borderWidth: 1.5,
                    borderRadius: 4
                },
                {
                    label: '컬러 사용량',
                    data: colorData,
                    backgroundColor: 'rgba(168, 85, 247, 0.72)',
                    borderColor: '#c084fc',
                    borderWidth: 1.5,
                    borderRadius: 4
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
                mode: 'index',
                intersect: false
            },
            plugins: {
                legend: {
                    position: 'top',
                    labels: {
                        color: '#94a3b8',
                        font: { family: 'Inter, Noto Sans KR' }
                    }
                },
                tooltip: {
                    callbacks: {
                        label: function(context) {
                            return ` ${context.dataset.label}: ${(Number(context.raw) || 0).toLocaleString()} 매`;
                        }
                    }
                }
            },
            scales: {
                x: {
                    grid: { color: 'rgba(255, 255, 255, 0.04)' },
                    ticks: { color: '#94a3b8', font: { family: 'Inter, Noto Sans KR' } }
                },
                y: {
                    beginAtZero: true,
                    grid: { color: 'rgba(255, 255, 255, 0.04)' },
                    ticks: {
                        color: '#94a3b8',
                        font: { family: 'Inter, Noto Sans KR' },
                        callback: function(value) { return value.toLocaleString(); }
                    }
                }
            }
        }
    });
}

// --- UI Rendering: Analytics & Statistics ---
function buildAnalyticsDataset() {
    let totalBwUsage = 0;
    let totalColorUsage = 0;
    const deviceStatsMap = {};
    const customerDeviceMeta = {};
    const monthlyStats = {};
    const replacedParts = {};
    let totalDevicesCount = 0;

    // Initialize per-device stats map
    state.customers.forEach(c => {
        const cid = String(c.id);
        const devices = (c.devices && c.devices.length > 0)
            ? c.devices
            : [{
                id: cid + '-dev1',
                name: '',
                model: c.copierModel || '미지정',
                serial: '',
                contractBw: Number(c.contractBw) || 0,
                contractColor: Number(c.contractColor) || 0
            }];

        const hasMultipleDevices = devices.length > 1;
        const validDevIds = new Set();
        let fallbackDevId = '';

        devices.forEach((d, idx) => {
            const devId = (d && d.id !== undefined && d.id !== null && String(d.id).trim() !== '')
                ? String(d.id)
                : `${cid}-dev-${idx}`;
            if (idx === 0) fallbackDevId = devId;
            validDevIds.add(devId);
            totalDevicesCount += 1;

            const rawModel = d && d.model ? String(d.model).trim() : '';
            const rawName = d && d.name ? String(d.name).trim() : '';
            const rawSerial = d && d.serial ? String(d.serial).trim() : '';
            const displayModel = rawModel || rawName || '미지정';

            const key = `${cid}::${devId}`;
            deviceStatsMap[key] = {
                key,
                customerId: c.id,
                customerName: c.name || '-',
                deviceId: devId,
                deviceName: rawName,
                model: displayModel,
                serial: rawSerial,
                hasMultipleDevices,
                contractBw: Number(d && d.contractBw) || 0,
                contractColor: Number(d && d.contractColor) || 0,
                isMonthlyInspection: c.isMonthlyInspection !== false,
                contact: c.contact || '-',
                bw: 0,
                color: 0,
                total: 0,
                inspections: 0,
                latestDate: '',
                monthly: {}
            };
        });

        customerDeviceMeta[cid] = { validDevIds, fallbackDevId };
    });

    // Traverse inspections
    state.inspections.forEach(i => {
        const bw = Number(i.bwUsage) || 0;
        const col = Number(i.colorUsage) || 0;
        const tot = bw + col;

        totalBwUsage += bw;
        totalColorUsage += col;

        const d = i.date ? String(i.date) : '';
        const m = d.substring(0, 7);
        if (m && m.length === 7) {
            if (!monthlyStats[m]) {
                monthlyStats[m] = { bw: 0, color: 0, total: 0, count: 0 };
            }
            monthlyStats[m].bw += bw;
            monthlyStats[m].color += col;
            monthlyStats[m].total += tot;
            monthlyStats[m].count += 1;
        }

        const cid = String(i.customerId);
        const meta = customerDeviceMeta[cid];
        if (meta) {
            let resolvedDevId = (i.deviceId !== undefined && i.deviceId !== null && String(i.deviceId).trim() !== '')
                ? String(i.deviceId)
                : meta.fallbackDevId;
            if (!meta.validDevIds.has(resolvedDevId)) {
                resolvedDevId = meta.fallbackDevId;
            }
            const stat = deviceStatsMap[`${cid}::${resolvedDevId}`];
            if (stat) {
                stat.bw += bw;
                stat.color += col;
                stat.total += tot;
                stat.inspections += 1;
                if (!stat.latestDate || d > stat.latestDate) {
                    stat.latestDate = d;
                }
                if (m && m.length === 7) {
                    if (!stat.monthly[m]) {
                        stat.monthly[m] = { bw: 0, color: 0, total: 0 };
                    }
                    stat.monthly[m].bw += bw;
                    stat.monthly[m].color += col;
                    stat.monthly[m].total += tot;
                }
            }
        }

        // Parts
        if (i.parts && Array.isArray(i.parts)) {
            i.parts.forEach(p => {
                const pname = p.name ? String(p.name) : '부품';
                const qty = Number(p.quantity) || 1;
                replacedParts[pname] = (replacedParts[pname] || 0) + qty;
            });
        }
    });

    return {
        totalDevicesCount,
        totalBwUsage,
        totalColorUsage,
        deviceStatsList: Object.values(deviceStatsMap),
        monthlyStats,
        replacedParts
    };
}

function renderAnalytics() {
    try {
        const totalCustomers = state.customers.length;
        const targetCustomers = state.customers.filter(c => c.isMonthlyInspection !== false);

        const {
            totalDevicesCount,
            totalBwUsage,
            totalColorUsage,
            deviceStatsList,
            monthlyStats,
            replacedParts
        } = buildAnalyticsDataset();

        const totalUsage = totalBwUsage + totalColorUsage;
        const bwPct = totalUsage > 0 ? (totalBwUsage / totalUsage * 100).toFixed(1) : 0;
        const colorPct = totalUsage > 0 ? (totalColorUsage / totalUsage * 100).toFixed(1) : 0;

        // 1. Update Metrics Cards
        const anTotalCustEl = document.getElementById('anTotalCustomersVal');
        if (anTotalCustEl) anTotalCustEl.textContent = totalCustomers.toLocaleString();
        
        const anTargetDiffEl = document.getElementById('anTargetDiffVal');
        if (anTargetDiffEl) anTargetDiffEl.textContent = `정기점검 대상: ${targetCustomers.length}개소 · 총 기기 ${totalDevicesCount}대`;

        const anTotalUsageEl = document.getElementById('anTotalUsageVal');
        if (anTotalUsageEl) anTotalUsageEl.textContent = totalUsage.toLocaleString();

        const anInspDiffEl = document.getElementById('anInspectionsDiffVal');
        if (anInspDiffEl) anInspDiffEl.textContent = `총 점검 기록: ${state.inspections.length.toLocaleString()}건`;

        const anBwUsageEl = document.getElementById('anBwUsageVal');
        if (anBwUsageEl) anBwUsageEl.textContent = totalBwUsage.toLocaleString();

        const anBwPctEl = document.getElementById('anBwPctVal');
        if (anBwPctEl) anBwPctEl.textContent = `전체 비중 ${bwPct}%`;

        const anColorUsageEl = document.getElementById('anColorUsageVal');
        if (anColorUsageEl) anColorUsageEl.textContent = totalColorUsage.toLocaleString();

        const anColorPctEl = document.getElementById('anColorPctVal');
        if (anColorPctEl) anColorPctEl.textContent = `전체 비중 ${colorPct}%`;

        // 2. Populate Analytics Device Filter & Render Charts
        populateAnalyticsDeviceFilter(deviceStatsList);
        renderAnalyticsCharts(monthlyStats, totalBwUsage, totalColorUsage, deviceStatsList);

        // 3. Render Per-Device Ranking Table
        renderAnalyticsRanking(deviceStatsList);

        // 4. Render Top Parts
        renderAnalyticsParts(replacedParts);

        // 5. Render Uninspected Devices Current Month
        renderAnalyticsUninspected(deviceStatsList);

    } catch (err) {
        console.error("통계 분석 렌더링 중 오류:", err);
    }
}

function populateAnalyticsDeviceFilter(deviceStatsList) {
    const select = document.getElementById('anDeviceFilter');
    if (!select) return;

    const validKeys = new Set(deviceStatsList.map(d => d.key));
    if (analyticsSelectedDeviceKey !== 'all' && !validKeys.has(analyticsSelectedDeviceKey)) {
        analyticsSelectedDeviceKey = 'all';
    }

    select.innerHTML = '';
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = `전체 기기 (${deviceStatsList.length}대)`;
    select.appendChild(allOpt);

    const sorted = [...deviceStatsList].sort((a, b) => {
        const cmp = (a.customerName || '').localeCompare(b.customerName || '', 'ko', { sensitivity: 'base' });
        if (cmp !== 0) return cmp;
        return (a.model || '').localeCompare(b.model || '', 'ko', { sensitivity: 'base' });
    });

    sorted.forEach(item => {
        const opt = document.createElement('option');
        opt.value = item.key;
        opt.textContent = getDeviceChartLabel(item, true);
        select.appendChild(opt);
    });

    select.value = analyticsSelectedDeviceKey;
}

function setAnalyticsChartMode(mode) {
    analyticsChartMode = mode === 'bw-color' ? 'bw-color' : 'by-device';
    const wrap = document.getElementById('anChartModeBtns');
    if (wrap) {
        wrap.querySelectorAll('.chart-mode-pill').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-mode') === analyticsChartMode);
        });
    }
    renderAnalytics();
}
window.setAnalyticsChartMode = setAnalyticsChartMode;

function renderAnalyticsCharts(monthlyStats, totalBw, totalColor, deviceStatsList = []) {
    const selectedDevice = analyticsSelectedDeviceKey !== 'all'
        ? deviceStatsList.find(d => d.key === analyticsSelectedDeviceKey)
        : null;

    const modeWrap = document.getElementById('anChartModeBtns');
    if (modeWrap) {
        modeWrap.style.display = selectedDevice ? 'none' : 'inline-flex';
        modeWrap.querySelectorAll('.chart-mode-pill').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-mode') === analyticsChartMode);
        });
    }

    const monthlySubEl = document.getElementById('anMonthlySubtitle');
    const ratioSubEl = document.getElementById('anRatioSubtitle');

    // 1. Monthly Chart
    const mCtx = document.getElementById('anMonthlyChart');
    const singleWrap = document.getElementById('anMonthlyChartWrap');
    const gridEl = document.getElementById('anDeviceChartsGrid');

    if (anMonthlyChart) {
        anMonthlyChart.destroy();
        anMonthlyChart = null;
    }
    destroyChartList(analyticsDeviceCharts);

    const monthSource = selectedDevice ? (selectedDevice.monthly || {}) : monthlyStats;
    const sortedMonths = Object.keys(monthSource).sort();
    const recentMonths = sortedMonths.length > 12 ? sortedMonths.slice(-12) : sortedMonths;

    const labels = recentMonths.map(m => {
        const parts = m.split('-');
        return parts.length === 2 ? `${parts[0].slice(2)}년 ${parseInt(parts[1], 10)}월` : m;
    });

    const isPerDeviceGrid = !selectedDevice && analyticsChartMode === 'by-device' && gridEl;

    if (isPerDeviceGrid) {
        if (singleWrap) singleWrap.style.display = 'none';
        gridEl.style.display = 'grid';
        const renderedCount = renderPerDeviceBwColorGrid(gridEl, analyticsDeviceCharts, recentMonths, labels, deviceStatsList);
        if (monthlySubEl) {
            monthlySubEl.textContent = `기기별 개별 월간 출력량 · 흑백/컬러 구분 (${renderedCount}대)`;
        }
    } else if (mCtx) {
        if (gridEl) {
            gridEl.style.display = 'none';
            gridEl.innerHTML = '';
        }
        if (singleWrap) singleWrap.style.display = '';

        const bwData = recentMonths.map(m => (monthSource[m] ? monthSource[m].bw : 0));
        const colorData = recentMonths.map(m => (monthSource[m] ? monthSource[m].color : 0));
        if (monthlySubEl) {
            monthlySubEl.textContent = selectedDevice
                ? `${getDeviceChartLabel(selectedDevice, true)} · 월별 흑백/컬러`
                : '전체 합계 · 흑백 / 컬러 월별 집계';
        }

        anMonthlyChart = new Chart(mCtx, {
            type: 'bar',
            data: {
                labels: labels.length > 0 ? labels : ['데이터 없음'],
                datasets: labels.length > 0 ? [
                    {
                        label: '흑백(BW)',
                        data: bwData,
                        backgroundColor: 'rgba(59, 130, 246, 0.78)',
                        borderColor: '#60a5fa',
                        borderWidth: 1.5,
                        borderRadius: 4
                    },
                    {
                        label: '컬러(Color)',
                        data: colorData,
                        backgroundColor: 'rgba(192, 132, 252, 0.78)',
                        borderColor: '#c084fc',
                        borderWidth: 1.5,
                        borderRadius: 4
                    }
                ] : [{
                    label: '출력량',
                    data: [0],
                    backgroundColor: 'rgba(148, 163, 184, 0.25)'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: {
                    mode: 'index',
                    intersect: false
                },
                plugins: {
                    legend: {
                        position: 'top',
                        labels: {
                            color: '#94a3b8',
                            boxWidth: 12,
                            padding: 10,
                            font: { family: 'Inter, Noto Sans KR', size: 11 }
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: function(ctx) {
                                return ` ${ctx.dataset.label}: ${(Number(ctx.raw) || 0).toLocaleString()} 매`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        stacked: false,
                        grid: { color: 'rgba(255, 255, 255, 0.04)' },
                        ticks: { color: '#94a3b8', font: { family: 'Inter, Noto Sans KR', size: 11 } }
                    },
                    y: {
                        stacked: false,
                        beginAtZero: true,
                        grid: { color: 'rgba(255, 255, 255, 0.04)' },
                        ticks: {
                            color: '#94a3b8',
                            font: { family: 'Inter, Noto Sans KR' },
                            callback: function(val) { return val >= 10000 ? (val/10000).toLocaleString() + '만' : val.toLocaleString(); }
                        }
                    }
                }
            }
        });
    }

    // 2. Ratio Doughnut Chart
    const rCtx = document.getElementById('anRatioChart');
    if (rCtx) {
        if (anRatioChart) {
            anRatioChart.destroy();
        }

        const ratioBw = selectedDevice ? selectedDevice.bw : totalBw;
        const ratioColor = selectedDevice ? selectedDevice.color : totalColor;
        if (ratioSubEl) {
            ratioSubEl.textContent = selectedDevice
                ? `${selectedDevice.model} 점유율`
                : '전체 누적 점유율';
        }

        anRatioChart = new Chart(rCtx, {
            type: 'doughnut',
            data: {
                labels: ['흑백(BW)', '컬러(Color)'],
                datasets: [{
                    data: [ratioBw, ratioColor],
                    backgroundColor: [
                        'rgba(59, 130, 246, 0.8)',
                        'rgba(192, 132, 252, 0.8)'
                    ],
                    borderColor: ['#3b82f6', '#a855f7'],
                    borderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: '#94a3b8', font: { family: 'Inter, Noto Sans KR' }, padding: 16 }
                    },
                    tooltip: {
                        callbacks: {
                            label: function(ctx) {
                                const total = ratioBw + ratioColor;
                                const pct = total > 0 ? (ctx.raw / total * 100).toFixed(1) : 0;
                                return ` ${ctx.label}: ${ctx.raw.toLocaleString()} 매 (${pct}%)`;
                            }
                        }
                    }
                },
                cutout: '62%'
            }
        });
    }
}

function renderAnalyticsRanking(deviceStatsList) {
    const tbody = document.getElementById('anCustomerRankingTbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const sorted = [...deviceStatsList].sort((a, b) => {
        if (b.total !== a.total) return b.total - a.total;
        return (a.customerName || '').localeCompare(b.customerName || '', 'ko', { sensitivity: 'base' });
    });

    if (sorted.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:var(--text-muted); padding:2rem;">데이터가 없습니다.</td></tr>';
        return;
    }

    sorted.forEach((item, idx) => {
        const tr = document.createElement('tr');
        const colorRatio = item.total > 0 ? Math.round((item.color / item.total) * 100) : 0;
        
        let rankBadge = `<span style="font-weight:700; color:var(--text-secondary);">${idx + 1}</span>`;
        if (idx === 0) rankBadge = `<span class="badge" style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid rgba(245,158,11,0.4);"><i class="fa-solid fa-crown"></i> 1</span>`;
        else if (idx === 1) rankBadge = `<span class="badge" style="background:rgba(148,163,184,0.2); color:#cbd5e1; border:1px solid rgba(148,163,184,0.4);">2</span>`;
        else if (idx === 2) rankBadge = `<span class="badge" style="background:rgba(180,83,9,0.2); color:#fdba74; border:1px solid rgba(180,83,9,0.4);">3</span>`;

        const safeCustId = escapeHistoryHtml(String(item.customerId));
        const safeDevId = escapeHistoryHtml(String(item.deviceId));
        const safeCustName = escapeHistoryHtml(item.customerName || '-');
        const safeModel = escapeHistoryHtml(item.model || '미지정');
        const showSubName = item.hasMultipleDevices && item.deviceName && item.deviceName !== '복사기 RT' && item.deviceName !== '복사기 기본' && item.deviceName !== item.model;
        const subNameHtml = showSubName ? `<span class="customer-device-subname">${escapeHistoryHtml(item.deviceName)}</span>` : '';
        const serialHtml = (item.hasMultipleDevices && item.serial)
            ? `<div style="font-size:0.72rem; color:var(--text-muted); font-family:monospace; margin-top:0.15rem;">${escapeHistoryHtml(item.serial)}</div>`
            : '';

        tr.innerHTML = `
            <td data-label="순위" style="text-align:center;">${rankBadge}</td>
            <td data-label="고객사명">
                <div style="display:flex; align-items:center; gap:0.45rem;">
                    <strong style="color:var(--text-primary); cursor:pointer;" onclick="openCustomerHistory('${safeCustId}', '${safeDevId}')" title="이 기기의 카운트 히스토리 · 추이 보기">${safeCustName}</strong>
                    <button type="button" class="btn-icon btn-secondary" style="padding:0.18rem 0.38rem; font-size:0.72rem;" onclick="openCustomerHistory('${safeCustId}', '${safeDevId}')" title="이 기기의 카운트 히스토리 분석">
                        <i class="fa-solid fa-chart-line" style="color:#34d399;"></i>
                    </button>
                </div>
            </td>
            <td data-label="기종">
                <div>
                    <span style="font-size:0.85rem; color:var(--text-secondary);">${safeModel}</span>${subNameHtml}
                    ${serialHtml}
                </div>
            </td>
            <td data-label="총 출력량" style="text-align:right;"><strong style="color:var(--primary);">${item.total.toLocaleString()}</strong></td>
            <td data-label="흑백" style="text-align:right; color:#60a5fa;">${item.bw.toLocaleString()}</td>
            <td data-label="컬러" style="text-align:right; color:#c084fc;">${item.color.toLocaleString()}</td>
            <td data-label="컬러비율" style="text-align:center;">
                <span class="badge ${colorRatio > 60 ? 'badge-danger' : (colorRatio > 30 ? 'badge-info' : 'badge-secondary')}" style="font-size:0.75rem;">
                    ${colorRatio}%
                </span>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

function renderAnalyticsParts(replacedParts) {
    const container = document.getElementById('anTopPartsContainer');
    if (!container) return;
    container.innerHTML = '';

    const sortedParts = Object.entries(replacedParts).sort((a, b) => b[1] - a[1]).slice(0, 5);

    if (sortedParts.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:var(--text-muted); font-size:0.85rem; padding:1rem 0;">부품 교체 이력이 없습니다.</p>';
        return;
    }

    const maxQty = sortedParts[0][1] || 1;

    sortedParts.forEach(([name, qty]) => {
        const pct = Math.round((qty / maxQty) * 100);
        const item = document.createElement('div');
        item.style.cssText = 'display:flex; flex-direction:column; gap:0.25rem;';
        item.innerHTML = `
            <div style="display:flex; justify-content:space-between; font-size:0.85rem;">
                <span style="font-weight:500; color:var(--text-primary);">${name}</span>
                <span style="font-weight:600; color:var(--primary);">${qty}건</span>
            </div>
            <div style="width:100%; height:6px; background:rgba(255,255,255,0.06); border-radius:3px; overflow:hidden;">
                <div style="width:${pct}%; height:100%; background:linear-gradient(90deg, #3b82f6, #60a5fa); border-radius:3px;"></div>
            </div>
        `;
        container.appendChild(item);
    });
}

function renderAnalyticsUninspected(deviceStatsList) {
    const container = document.getElementById('anUninspectedMiniList');
    const badge = document.getElementById('anUninspectedBadge');
    if (!container) return;
    container.innerHTML = '';

    const currentYearMonth = getLocalDateString().substring(0, 7);

    // Filter target devices that haven't been inspected this month
    const uninspected = deviceStatsList
        .filter(item => {
            if (item.isMonthlyInspection === false) return false;
            return !item.latestDate || !item.latestDate.startsWith(currentYearMonth);
        })
        .sort((a, b) => {
            const cmp = (a.customerName || '').localeCompare(b.customerName || '', 'ko', { sensitivity: 'base' });
            if (cmp !== 0) return cmp;
            return (a.model || '').localeCompare(b.model || '', 'ko', { sensitivity: 'base' });
        });

    if (badge) {
        badge.textContent = `${uninspected.length}대`;
    }

    if (uninspected.length === 0) {
        container.innerHTML = '<div style="text-align:center; padding:1rem; color:var(--success); font-size:0.85rem;"><i class="fa-solid fa-circle-check"></i> 이번 달 모든 대상 기기의 점검이 완료되었습니다!</div>';
        return;
    }

    uninspected.slice(0, 8).forEach(item => {
        const latest = item.latestDate ? item.latestDate : '기록 없음';
        const safeCustId = escapeHistoryHtml(String(item.customerId));
        const safeCustName = escapeHistoryHtml(item.customerName || '-');
        const safeModel = escapeHistoryHtml(item.model || '미지정');
        const showSubName = item.hasMultipleDevices && item.deviceName && item.deviceName !== '복사기 RT' && item.deviceName !== '복사기 기본' && item.deviceName !== item.model;
        const devLabel = showSubName ? `${safeModel} (${escapeHistoryHtml(item.deviceName)})` : safeModel;

        const row = document.createElement('div');
        row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:0.5rem; padding:0.45rem 0.6rem; background:rgba(255,255,255,0.02); border:1px solid var(--border-color); border-radius:6px; font-size:0.82rem;';
        row.innerHTML = `
            <div style="display:flex; flex-direction:column; min-width:0;">
                <span style="font-weight:600; color:var(--text-primary); cursor:pointer;" onclick="openDetailModal('${safeCustId}')">${safeCustName}</span>
                <span style="font-size:0.72rem; color:var(--text-muted);">${devLabel}</span>
            </div>
            <span style="color:var(--text-secondary); font-size:0.75rem; white-space:nowrap;">최근: ${escapeHistoryHtml(latest)}</span>
        `;
        container.appendChild(row);
    });

    if (uninspected.length > 8) {
        const more = document.createElement('div');
        more.style.cssText = 'text-align:center; font-size:0.75rem; color:var(--text-muted); padding-top:0.3rem;';
        more.textContent = `... 외 ${uninspected.length - 8}대 미점검`;
        container.appendChild(more);
    }
}

function exportAnalyticsCsv() {
    try {
        const { deviceStatsList } = buildAnalyticsDataset();
        const sorted = [...deviceStatsList].sort((a, b) => b.total - a.total);
        let csvContent = '\uFEFF순위,고객사명,품목명,복사기모델,일련번호(S/N),계약흑백,계약컬러,총출력량,흑백사용량,컬러사용량,컬러비율(%),점검횟수,최근점검일,연락처\n';
        
        sorted.forEach((item, idx) => {
            const colorPct = item.total > 0 ? (item.color / item.total * 100).toFixed(1) : 0;
            const row = [
                idx + 1,
                `"${(item.customerName || '').replace(/"/g, '""')}"`,
                `"${(item.deviceName || '').replace(/"/g, '""')}"`,
                `"${(item.model || '').replace(/"/g, '""')}"`,
                `"${(item.serial || '-').replace(/"/g, '""')}"`,
                item.contractBw,
                item.contractColor,
                item.total,
                item.bw,
                item.color,
                colorPct,
                item.inspections,
                item.latestDate || '-',
                `"${(item.contact || '').replace(/"/g, '""')}"`
            ];
            csvContent += row.join(',') + '\n';
        });

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const todayStr = getLocalDateString();
        a.download = `스마트카운터_기기별_출력통계_${todayStr}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('엑셀(CSV) 파일이 다운로드되었습니다.', 'success');
    } catch (err) {
        console.error("CSV 내보내기 실패:", err);
        alert("CSV 파일 생성 중 오류가 발생했습니다: " + err.message);
    }
}

// --- UI Rendering: Customer Table & Management ---

function renderCustomersTable() {
    const tbody = document.getElementById('customersTbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const searchInput = document.getElementById('customerSearchInput');
    const query = searchInput ? searchInput.value.toLowerCase().trim() : '';
    
    // Filter customers
    const filtered = state.customers.filter(c => {
        const queryMatchName = (c.name || '').toLowerCase().includes(query);
        const queryMatchDevice = c.devices && c.devices.some(d => 
            (d.model && d.model.toLowerCase().includes(query)) || 
            (d.serial && d.serial.toLowerCase().includes(query)) ||
            (d.name && d.name.toLowerCase().includes(query))
        );
        return queryMatchName || queryMatchDevice;
    });

    // Sort alphabetically (가나다 순)
    filtered.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko', { sensitivity: 'base' }));

    if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="9" style="text-align: center; color: var(--text-muted); padding: 3rem 0;">등록된 고객사가 없거나 검색 결과가 없습니다.</td></tr>';
        return;
    }

    const todayStr = getLocalDateString().substring(0, 7); // "YYYY-MM"

    filtered.forEach((cust, custIdx) => {
        // Find inspections for this customer
        const custInsps = state.inspections.filter(i => String(i.customerId) === String(cust.id));
        
        // Sort to find latest
        let lastInspectionDate = '-';
        let isInspectedThisMonth = false;
        
        if (custInsps.length > 0) {
            custInsps.sort((a, b) => new Date(b.date) - new Date(a.date));
            lastInspectionDate = custInsps[0].date;
            
            // Check if there's any inspection this month
            isInspectedThisMonth = custInsps.some(i => i.date && typeof i.date === 'string' && i.date.startsWith(todayStr));
        }

        const devices = (cust.devices && cust.devices.length > 0)
            ? cust.devices
            : [{
                name: '',
                model: cust.copierModel || '-',
                serial: '-',
                contractBw: Number(cust.contractBw) || 0,
                contractColor: Number(cust.contractColor) || 0
            }];

        const deviceCount = devices.length;
        const isLastCustomer = custIdx === filtered.length - 1;
        const rowspanAttr = deviceCount > 1 ? ` rowspan="${deviceCount}"` : '';

        const statusHtml = cust.isMonthlyInspection === false
            ? '<span class="badge badge-secondary"><i class="fa-solid fa-circle-minus"></i> 제외</span>'
            : (isInspectedThisMonth 
                ? '<span class="badge badge-success"><i class="fa-solid fa-circle-check"></i> 완료</span>' 
                : '<span class="badge badge-warning"><i class="fa-solid fa-circle-minus"></i> 예정</span>');

        const safeCustId = escapeHistoryHtml(String(cust.id));
        const safeCustName = escapeHistoryHtml(cust.name || '-');
        const safeContact = escapeHistoryHtml(cust.contact || '-');
        const safeLastDate = escapeHistoryHtml(lastInspectionDate || '-');

        devices.forEach((dev, devIdx) => {
            const rawModel = dev && dev.model ? String(dev.model).trim() : '';
            const rawName = dev && dev.name ? String(dev.name).trim() : '';
            const displayModel = rawModel || rawName || '-';
            const showSubName = deviceCount > 1 && rawModel && rawName && rawName !== '복사기 RT' && rawName !== '복사기 기본' && rawName !== rawModel;
            const modelHtml = `<span style="font-weight:500;">${escapeHistoryHtml(displayModel)}</span>${showSubName ? `<span class="customer-device-subname">${escapeHistoryHtml(rawName)}</span>` : ''}`;

            const devBw = Number(dev && dev.contractBw) || 0;
            const devColor = Number(dev && dev.contractColor) || 0;
            const devSerial = (dev && dev.serial && String(dev.serial).trim()) ? String(dev.serial).trim() : '-';

            const labelSuffix = deviceCount > 1 ? ` (${devIdx + 1})` : '';
            const serialLabel = deviceCount > 1 ? `일련번호 (${devIdx + 1})` : '일련번호(S/N)';

            const deviceCellsHtml = `
                <td class="customer-device-cell" data-label="보유 기기${labelSuffix}">${modelHtml}</td>
                <td class="customer-device-cell" data-label="계약 흑백${labelSuffix}"><span style="font-weight: 500; white-space: nowrap;">${devBw.toLocaleString()} 매</span></td>
                <td class="customer-device-cell" data-label="계약 컬러${labelSuffix}"><span style="font-weight: 500; color: #c084fc; white-space: nowrap;">${devColor.toLocaleString()} 매</span></td>
                <td class="customer-device-cell" data-label="${serialLabel}"><code style="color:var(--text-secondary); font-family: monospace;">${escapeHistoryHtml(devSerial)}</code></td>
            `;

            const tr = document.createElement('tr');
            if (deviceCount === 1) {
                tr.className = 'customer-row-single';
            } else if (devIdx === 0) {
                tr.className = 'customer-group-row customer-group-first' + (isLastCustomer ? ' customer-is-last-group' : '');
            } else if (devIdx === deviceCount - 1) {
                tr.className = 'customer-group-row customer-group-sub customer-group-last';
            } else {
                tr.className = 'customer-group-row customer-group-sub';
            }

            if (devIdx === 0) {
                tr.innerHTML = `
                    <td${rowspanAttr} data-label="고객사명"><span style="font-weight: 600; font-size:1rem; cursor:pointer; color:var(--primary);" onclick="openDetailModal('${safeCustId}')">${safeCustName}</span></td>
                    ${deviceCellsHtml}
                    <td${rowspanAttr} data-label="연락처">${safeContact}</td>
                    <td${rowspanAttr} data-label="최근 점검일">${safeLastDate}</td>
                    <td${rowspanAttr} data-label="점검 여부">${statusHtml}</td>
                    <td${rowspanAttr} data-label="관리">
                        <div style="display:flex; gap:0.35rem;">
                            <button class="btn-icon btn-secondary" onclick="openCustomerHistory('${safeCustId}')" title="카운트 히스토리 · 사용량 추이"><i class="fa-solid fa-chart-line" style="color: #34d399;"></i></button>
                            <button class="btn-icon btn-secondary" onclick="openDetailModal('${safeCustId}')" title="상세 정보"><i class="fa-solid fa-eye" style="color: var(--primary);"></i></button>
                            <button class="btn-icon btn-secondary" onclick="openCustomerModal('${safeCustId}')" title="수정"><i class="fa-solid fa-pen-to-square" style="color: var(--warning);"></i></button>
                            <button class="btn-icon btn-danger" onclick="deleteCustomer('${safeCustId}')" title="삭제"><i class="fa-solid fa-trash"></i></button>
                        </div>
                    </td>
                `;
            } else {
                tr.innerHTML = deviceCellsHtml;
            }

            tbody.appendChild(tr);
        });
    });
}

let customerDevicesCount = 0;

function addCustomerDeviceForm(device = null) {
    const container = document.getElementById('customerDevicesContainer');
    const id = `dev_${Date.now()}_${customerDevicesCount++}`;
    
    const div = document.createElement('div');
    div.className = 'device-entry';
    div.style.cssText = 'background: rgba(0,0,0,0.1); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 1rem; margin-bottom: 0.75rem; position: relative;';
    
    div.innerHTML = `
        <button type="button" class="btn-icon btn-danger" style="position: absolute; top: 0.5rem; right: 0.5rem;" onclick="this.parentElement.remove()" title="기기 삭제">
            <i class="fa-solid fa-trash"></i>
        </button>
        <input type="hidden" class="dev-id" value="${device ? device.id : id}">
        
        <div class="form-row">
            <div class="form-group">
                <label>품목명 (예: 복사기 RT) <span style="color:var(--danger)">*</span></label>
                <input type="text" class="form-control dev-name" required placeholder="명세서에 출력될 이름" value="${device ? device.name : '복사기 RT'}">
            </div>
            <div class="form-group">
                <label>기기 모델</label>
                <input type="text" class="form-control dev-model" placeholder="예: Canon C3525" value="${device ? device.model : ''}">
            </div>
        </div>
        <div class="form-row">
            <div class="form-group">
                <label>일련번호 (S/N)</label>
                <input type="text" class="form-control dev-serial" placeholder="예: SN12345678" value="${device ? device.serial : ''}">
            </div>
            <div class="form-group">
                <label>기본 임대료 (원)</label>
                <input type="number" class="form-control dev-price" min="0" placeholder="예: 210000" value="${device ? device.price || 0 : 0}">
            </div>
        </div>
        <div class="form-row">
            <div class="form-group">
                <label>흑백 기본 계약 (매)</label>
                <input type="number" class="form-control dev-contract-bw" min="0" placeholder="예: 2000" value="${device ? device.contractBw || 0 : 0}">
            </div>
            <div class="form-group">
                <label>컬러 기본 계약 (매)</label>
                <input type="number" class="form-control dev-contract-color" min="0" placeholder="예: 200" value="${device ? device.contractColor || 0 : 0}">
            </div>
        </div>
        <div class="form-row">
            <div class="form-group">
                <label>흑백 초과 단가 (원)</label>
                <input type="number" class="form-control dev-over-bw" min="0" placeholder="예: 15" value="${device ? device.overBwPrice || 0 : 0}">
            </div>
            <div class="form-group">
                <label>컬러 초과 단가 (원)</label>
                <input type="number" class="form-control dev-over-color" min="0" placeholder="예: 100" value="${device ? device.overColorPrice || 0 : 0}">
            </div>
        </div>
        <div class="form-group" style="margin-top:0.5rem;">
            <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:0.4rem;">
                <label style="margin-bottom:0;">기기 / 일련번호 사진 첨부</label>
                <button type="button" class="btn btn-secondary" style="font-size:0.72rem; padding:0.25rem 0.6rem;" onclick="triggerDeviceImageUpload(this)">
                    <i class="fa-solid fa-plus"></i> 사진 추가
                </button>
            </div>
            <input type="file" accept="image/*" style="display:none;" onchange="handleDeviceImageAdd(this)" multiple>
            <div class="dev-images-grid" style="display:flex; flex-wrap:wrap; gap:0.5rem; margin-top:0.4rem;">
                ${(device && (device.images || device.image) ? (device.images || [device.image]) : []).map((img, imgIdx) => `
                    <div class="dev-image-thumb" style="position:relative; width:70px; height:70px; border-radius:6px; border:1px solid var(--border-color); overflow:hidden; flex-shrink:0;" data-img="${encodeURIComponent(img)}">
                        <img src="${img}" style="width:100%;height:100%;object-fit:cover;">
                        <button type="button" onclick="removeDeviceImageThumb(this)" style="position:absolute;top:1px;right:1px;background:rgba(239,68,68,0.85);border:none;border-radius:50%;width:18px;height:18px;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;">
                            <i class="fa-solid fa-xmark" style="color:#fff;font-size:9px;"></i>
                        </button>
                        <button type="button" onclick="extractSerialFromThumb(this)" style="position:absolute;bottom:1px;left:1px;background:rgba(16,185,129,0.88);border:none;border-radius:3px;font-size:8px;color:#fff;cursor:pointer;padding:1px 3px;font-weight:600;" title="이 사진에서 S/N 추출">
                            OCR
                        </button>
                    </div>
                `).join('')}
            </div>
        </div>
    `;
    container.appendChild(div);
}

function triggerDeviceImageUpload(btn) {
    // Find the hidden file input inside this device-entry
    const deviceEntry = btn.closest('.device-entry');
    deviceEntry.querySelector('input[type="file"]').click();
}

function handleDeviceImageAdd(input) {
    const files = Array.from(input.files);
    if (!files.length) return;

    const deviceEntry = input.closest('.device-entry');
    const grid = deviceEntry.querySelector('.dev-images-grid');
    const serialInput = deviceEntry.querySelector('.dev-serial');

    files.forEach(file => {
        const reader = new FileReader();
        reader.onload = function(e) {
            compressImage(e.target.result, 600, 0.65).then(compressed => {
                // Build thumbnail
                const thumb = document.createElement('div');
                thumb.className = 'dev-image-thumb';
                thumb.style.cssText = 'position:relative; width:70px; height:70px; border-radius:6px; border:1px solid var(--border-color); overflow:hidden; flex-shrink:0;';
                thumb.dataset.img = encodeURIComponent(compressed);
                thumb.innerHTML = `
                    <img src="${compressed}" style="width:100%;height:100%;object-fit:cover;">
                    <button type="button" onclick="removeDeviceImageThumb(this)" style="position:absolute;top:1px;right:1px;background:rgba(239,68,68,0.85);border:none;border-radius:50%;width:18px;height:18px;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;">
                        <i class="fa-solid fa-xmark" style="color:#fff;font-size:9px;"></i>
                    </button>
                    <div class="ocr-overlay" style="position:absolute;inset:0;background:rgba(0,0,0,0.55);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;">
                        <i class="fa-solid fa-spinner fa-spin" style="color:#fff;font-size:14px;"></i>
                        <span style="color:#fff;font-size:7px;font-weight:600;">S/N 추출 중</span>
                    </div>
                    <button type="button" onclick="extractSerialFromThumb(this)" class="ocr-retry-btn" style="display:none;position:absolute;bottom:1px;left:1px;background:rgba(16,185,129,0.88);border:none;border-radius:3px;font-size:8px;color:#fff;cursor:pointer;padding:1px 3px;font-weight:600;" title="S/N 다시 추출">
                        OCR
                    </button>
                `;
                grid.appendChild(thumb);

                // Auto-run OCR immediately after thumbnail is appended
                runOCR(compressed, serialInput, thumb);
            });
        };
        reader.readAsDataURL(file);
    });
    input.value = '';
}

/**
 * Shared OCR runner — used by auto-trigger and manual retry button.
 */
async function runOCR(imgSrc, serialInput, thumb) {
    const overlay = thumb.querySelector('.ocr-overlay');
    const retryBtn = thumb.querySelector('.ocr-retry-btn');

    if (overlay) overlay.style.display = 'flex';
    if (retryBtn) retryBtn.style.display = 'none';

    try {
        const result = await Tesseract.recognize(imgSrc, 'eng', {
            logger: () => {}
        });
        const rawText = result.data.text;

        const snPatterns = [
            /(?:S\/N|SN|Serial(?:\s*No\.?)?|번호)\s*[:\-]?\s*([A-Za-z0-9\-]{4,20})/i,
            /([A-Z]{1,3}[0-9]{6,15})/,
            /([A-Z0-9]{8,20})/
        ];

        let extracted = '';
        for (const pattern of snPatterns) {
            const match = rawText.match(pattern);
            if (match) { extracted = match[1].trim(); break; }
        }

        if (extracted) {
            // Only fill if empty (don't overwrite user's manual input)
            if (!serialInput.value.trim()) {
                serialInput.value = extracted;
                serialInput.style.boxShadow = '0 0 0 2px rgba(16,185,129,0.5)';
                setTimeout(() => { serialInput.style.boxShadow = ''; }, 2500);
            }
            showToast(`S/N 추출 완료: ${extracted}`, 'success');
            // Show a small green checkmark badge on the thumbnail
            if (overlay) {
                overlay.innerHTML = '<i class="fa-solid fa-circle-check" style="color:#10b981;font-size:18px;"></i>';
                overlay.style.background = 'rgba(0,0,0,0.2)';
                setTimeout(() => { if (overlay) overlay.style.display = 'none'; }, 1800);
            }
        } else {
            if (overlay) overlay.style.display = 'none';
            showToast('S/N 자동 추출 실패 — OCR 버튼으로 재시도하세요.', 'warning');
        }
    } catch (err) {
        console.error('OCR error:', err);
        if (overlay) overlay.style.display = 'none';
        showToast('OCR 처리 중 오류가 발생했습니다.', 'error');
    } finally {
        if (retryBtn) retryBtn.style.display = 'block';
    }
}

/**
 * Manual retry — called when user clicks the OCR button on a thumbnail.
 */
async function extractSerialFromThumb(ocrBtn) {
    const thumb = ocrBtn.closest('.dev-image-thumb');
    const imgSrc = thumb.querySelector('img').src;
    const deviceEntry = thumb.closest('.device-entry');
    const serialInput = deviceEntry.querySelector('.dev-serial');

    ocrBtn.disabled = true;
    ocrBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" style="font-size:8px;"></i>';

    // Temporarily clear serial so runOCR always fills it on retry
    const prev = serialInput.value;
    serialInput.value = '';

    await runOCR(imgSrc, serialInput, thumb);

    // If runOCR still couldn't extract, restore previous value and prompt
    if (!serialInput.value.trim()) {
        serialInput.value = prev;
        try {
            const result = await Tesseract.recognize(imgSrc, 'eng', { logger: () => {} });
            const cleaned = result.data.text.replace(/\s+/g, ' ').trim().substring(0, 300);
            if (cleaned) {
                const manual = prompt(`자동 추출 실패.\n인식된 텍스트:\n\n${cleaned}\n\n일련번호를 직접 입력하세요:`, prev);
                if (manual !== null) serialInput.value = manual.trim();
            }
        } catch (_) {}
    }

    ocrBtn.disabled = false;
    ocrBtn.innerHTML = 'OCR';
}

async function handleCustomerFormSubmit(e) {
    e.preventDefault();
    
    const id = document.getElementById('customerId').value;
    const name = document.getElementById('customerName').value.trim();
    const contact = document.getElementById('customerContact').value.trim();
    const vatEnabled = document.getElementById('vatEnabled').checked;
    const location = document.getElementById('customerLocation').value.trim();
    const isMonthly = document.getElementById('isMonthlyInspection').checked;

    // Parse devices
    const deviceEntries = document.querySelectorAll('.device-entry');
    const devices = [];
    deviceEntries.forEach(entry => {
        devices.push({
            id: entry.querySelector('.dev-id').value,
            name: entry.querySelector('.dev-name').value.trim(),
            model: entry.querySelector('.dev-model').value.trim(),
            serial: entry.querySelector('.dev-serial').value.trim(),
            price: parseInt(entry.querySelector('.dev-price').value, 10) || 0,
            contractBw: parseInt(entry.querySelector('.dev-contract-bw').value, 10) || 0,
            contractColor: parseInt(entry.querySelector('.dev-contract-color').value, 10) || 0,
            overBwPrice: parseInt(entry.querySelector('.dev-over-bw').value, 10) || 0,
            overColorPrice: parseInt(entry.querySelector('.dev-over-color').value, 10) || 0,
            images: Array.from(entry.querySelectorAll('.dev-image-thumb')).map(t => decodeURIComponent(t.dataset.img)).filter(Boolean)
        });
    });

    if (!name || devices.length === 0) {
        alert("고객사명과 최소 1개 이상의 기기를 등록해주세요.");
        return;
    }

    let targetId = id || 'cust-' + Date.now();
    let createdAt = getLocalDateString();

    const customerData = {
        id: targetId,
        name: name,
        devices: devices,
        contact: contact,
        vatEnabled: vatEnabled,
        location: location,
        isMonthlyInspection: isMonthly
    };

    if (id) {
        const existing = state.customers.find(c => String(c.id) === String(id));
        if (existing) {
            customerData.createdAt = existing.createdAt || createdAt;
        } else {
            customerData.createdAt = createdAt;
        }
    } else {
        customerData.createdAt = createdAt;
    }

    if (isCloudMode && db) {
        try {
            // Pre-compress any images that might exceed Firestore limits
            const safeDevices = await Promise.all(devices.map(async dev => {
                if (dev.images && dev.images.length > 0) {
                    const compressed = await Promise.all(dev.images.map(img => compressImage(img, 500, 0.55)));
                    return { ...dev, images: compressed };
                }
                return dev;
            }));
            const safeData = { ...customerData, devices: safeDevices };
            await db.collection('customers').doc(targetId).set(safeData);
        } catch (err) {
            console.error("고객사 저장 중 오류:", err);
            alert("클라우드 저장에 실패했습니다: " + err.message);
            return;
        }
    } else {
        if (id) {
            state.customers = state.customers.map(c => c.id === id ? customerData : c);
        } else {
            state.customers.push(customerData);
        }
        saveToStorage();
        renderCustomersTable();
    }

    closeCustomerModal();
}

async function deleteCustomer(id) {
    const customer = state.customers.find(c => String(c.id) === String(id));
    if (!customer) return;

    if (confirm(`고객사 "${customer.name}"을(를) 삭제하시겠습니까?\n삭제 시 해당 고객의 모든 월간 점검 기록도 영구적으로 삭제됩니다.`)) {
        if (isCloudMode && db) {
            try {
                const batch = db.batch();
                batch.delete(db.collection('customers').doc(id));
                
                const customerInspections = state.inspections.filter(i => String(i.customerId) === String(id));
                customerInspections.forEach(insp => {
                    batch.delete(db.collection('inspections').doc(insp.id));
                });
                
                await batch.commit();
            } catch (err) {
                console.error("고객사 삭제 실패:", err);
                alert("삭제 처리에 실패했습니다: " + err.message);
            }
        } else {
            state.customers = state.customers.filter(c => String(c.id) !== String(id));
            state.inspections = state.inspections.filter(i => String(i.customerId) !== String(id));

            saveToStorage();
            renderCustomersTable();
        }
    }
}

// --- UI Rendering: Inspection Table & Management ---

function renderInspectionsTable() {
    try {
        const tbody = document.getElementById('inspectionsTbody');
        tbody.innerHTML = '';

        const query = document.getElementById('inspectionSearchInput').value.toLowerCase().trim();
    const monthFilter = document.getElementById('inspectionMonthFilter').value; // "YYYY-MM"

    // Filter inspections
    const filtered = state.inspections.filter(insp => {
        const customer = state.customers.find(c => String(c.id) === String(insp.customerId));
        const customerName = customer ? customer.name.toLowerCase() : '';
        const dev = customer && customer.devices ? customer.devices.find(d => String(d.id) === String(insp.deviceId)) || customer.devices[0] : null;
        
        const modelName = dev && dev.model ? dev.model.toLowerCase() : '';
        const devName = dev && dev.name ? dev.name.toLowerCase() : '';
        
        const matchesQuery = customerName.includes(query) || modelName.includes(query) || devName.includes(query);
        const matchesMonth = (monthFilter && insp.date && typeof insp.date === 'string') ? insp.date.startsWith(monthFilter) : true;

        return matchesQuery && matchesMonth;
    });

    // Sort inspections by date descending, then ID
    filtered.sort((a, b) => {
        let timeA = a.date ? new Date(a.date).getTime() : 0;
        let timeB = b.date ? new Date(b.date).getTime() : 0;
        if (isNaN(timeA)) timeA = 0;
        if (isNaN(timeB)) timeB = 0;
        if (timeB !== timeA) return timeB - timeA;
        return (b.id || '').localeCompare(a.id || '');
    });

    if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--text-muted); padding: 3rem 0;">점검 기록이 없거나 검색 필터와 일치하는 내역이 없습니다.</td></tr>';
        return;
    }

    filtered.forEach(insp => {
        const customer = state.customers.find(c => String(c.id) === String(insp.customerId));
        const dev = customer && customer.devices ? customer.devices.find(d => String(d.id) === String(insp.deviceId)) || customer.devices[0] : null;
        const customerName = customer ? customer.name : '알 수 없음';
        const model = dev ? (dev.model || dev.name) : '-';

        const bwCounterVal = Number(insp.bwCounter) || 0;
        const colorCounterVal = Number(insp.colorCounter) || 0;
        let bwUsageVal = Number(insp.bwUsage) || 0;
        let colorUsageVal = Number(insp.colorUsage) || 0;

        // Fallback: If usage is 0, check if there is an earlier inspection to calculate true usage
        if (bwUsageVal === 0 && insp.bwCounter) {
            const prev = getPreviousInspection(insp.deviceId, insp.date, insp.id, insp.customerId);
            if (prev && Number(prev.bwCounter) > 0) {
                const calcBw = Math.max(0, Number(insp.bwCounter) - Number(prev.bwCounter));
                const calcColor = Math.max(0, Number(insp.colorCounter) - Number(prev.colorCounter));
                if (calcBw > 0) {
                    bwUsageVal = calcBw;
                    insp.bwUsage = calcBw;
                }
                if (calcColor > 0) {
                    colorUsageVal = calcColor;
                    insp.colorUsage = calcColor;
                }
            }
        }

        let bwBadge = '';
        if (bwUsageVal > 0) {
            bwBadge = `<span class="badge badge-success">+${bwUsageVal.toLocaleString()}</span>`;
            if (dev && dev.contractBw > 0 && bwUsageVal > dev.contractBw) {
                const over = bwUsageVal - dev.contractBw;
                bwBadge += `<span class="badge badge-danger" style="margin-left:0.25rem;">초과 (+${over.toLocaleString()})</span>`;
            }
        } else if (bwUsageVal < 0) {
            bwBadge = `<span class="badge badge-danger">${bwUsageVal.toLocaleString()} (감소)</span>`;
        } else {
            bwBadge = '<span class="badge badge-info">기준</span>';
        }

        let colorBadge = '';
        if (colorUsageVal > 0) {
            colorBadge = `<span class="badge badge-success" style="background:rgba(217,70,239,0.15); color:#f472b6;">+${colorUsageVal.toLocaleString()}</span>`;
            if (dev && dev.contractColor > 0 && colorUsageVal > dev.contractColor) {
                const over = colorUsageVal - dev.contractColor;
                colorBadge += `<span class="badge badge-danger" style="margin-left:0.25rem;">초과 (+${over.toLocaleString()})</span>`;
            }
        } else if (colorUsageVal < 0) {
            colorBadge = `<span class="badge badge-danger">${colorUsageVal.toLocaleString()} (감소)</span>`;
        } else {
            colorBadge = '<span class="badge badge-info">기준</span>';
        }

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td data-label="점검일" style="font-weight: 600;">${insp.date || '-'}</td>
            <td data-label="고객사명"><span style="font-weight: 600; cursor:pointer; color:var(--primary);" onclick="openDetailModal('${insp.customerId}')" title="클릭하여 점검 이력 보기">${customerName}</span></td>
            <td data-label="복사기 모델">${model}</td>
            <td data-label="흑백 카운터">
                <div style="display: flex; align-items: center; gap: 0.35rem;">
                    <span>${bwCounterVal.toLocaleString()}</span>
                    ${bwBadge}
                </div>
            </td>
            <td data-label="컬러 카운터">
                <div style="display: flex; align-items: center; gap: 0.35rem;">
                    <span>${colorCounterVal.toLocaleString()}</span>
                    ${colorBadge}
                </div>
            </td>
            <td data-label="특이사항 / 메모">
                <span style="font-size: 0.85rem; color: var(--text-secondary);">${insp.notes || '-'}</span>
                ${insp.parts && Array.isArray(insp.parts) && insp.parts.length > 0 ? `
                    <div style="margin-top: 0.35rem; display: flex; flex-wrap: wrap; gap: 0.25rem;">
                        ${insp.parts.map(p => `
                            <span class="badge badge-info" style="font-size: 0.75rem; background-color: rgba(59, 130, 246, 0.15); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.3); padding: 0.15rem 0.35rem; display: inline-flex; align-items: center; gap: 0.15rem;">
                                <i class="fa-solid fa-screwdriver-wrench" style="font-size:0.65rem;"></i>
                                ${p.name} (${p.quantity}개)
                            </span>
                        `).join('')}
                    </div>
                ` : ''}
            </td>
            <td data-label="관리">
                <div style="display:flex; gap:0.35rem;">
                    <button class="btn-icon btn-secondary" onclick="openInspectionModal('${insp.id}')" title="수정">
                        <i class="fa-solid fa-pen-to-square" style="color: var(--warning);"></i>
                    </button>
                    <button class="btn-icon btn-danger" onclick="deleteInspection('${insp.id}', '${insp.customerId}')" title="삭제">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
    } catch (error) {
        console.error("점검 대장 렌더링 중 오류 발생:", error);
        alert("점검 대장 렌더링 중 오류가 발생했습니다: " + error.message);
    }
}

async function handleInspectionFormSubmit(e) {
    e.preventDefault();

    const id = document.getElementById('inspectionId').value;
    const customerId = document.getElementById('inspectionCustomerSelect').value;
    const deviceId = document.getElementById('inspectionDeviceSelect').value;
    const date = document.getElementById('inspectionDate').value;
    const bwCounter = parseInt(document.getElementById('bwCounter').value, 10);
    const colorCounter = parseInt(document.getElementById('colorCounter').value, 10);
    const discountAmount = parseInt(document.getElementById('discountAmount').value, 10) || 0;
    const notes = document.getElementById('inspectionNotes').value.trim();

    if (!customerId || !deviceId || !date || isNaN(bwCounter) || isNaN(colorCounter)) {
        alert("모든 필수 항목을 입력해주세요.");
        return;
    }

    if (!id) {
        const duplicate = state.inspections.find(i => String(i.deviceId) === String(deviceId) && i.date === date);
        if (duplicate) {
            if (!confirm('해당 기기에 이미 등록된 같은 날짜의 점검 기록이 있습니다. 덮어쓰시겠습니까?')) {
                return;
            }
            if (isCloudMode && db) {
                try {
                    await db.collection('inspections').doc(duplicate.id).delete();
                } catch (err) {
                    console.error("기존 중복 점검 기록 삭제 실패:", err);
                }
            } else {
                state.inspections = state.inspections.filter(i => String(i.id) !== String(duplicate.id));
            }
        }
    }

    const targetId = id || 'insp-' + Date.now();
    const inspectionData = {
        id: targetId,
        customerId: customerId,
        deviceId: deviceId,
        date: date,
        bwCounter: bwCounter,
        colorCounter: colorCounter,
        bwUsage: 0,
        colorUsage: 0,
        discountAmount: discountAmount,
        notes: notes,
        parts: currentInspectionParts
    };

    if (isCloudMode && db) {
        try {
            const oldCustomerId = id ? (state.inspections.find(i => String(i.id) === String(id))?.customerId) : null;
            
            // 1. Write the full initial inspection data to Firestore FIRST to prevent race condition rollbacks
            const cleanedInitData = JSON.parse(JSON.stringify(inspectionData));
            lastSavedInspections[targetId] = {
                data: cleanedInitData,
                timestamp: Date.now()
            };
            await db.collection('inspections').doc(targetId).set(cleanedInitData);

            // Temporary local sync for recalculation
            const exists = state.inspections.find(i => String(i.id) === String(targetId));
            if (exists) {
                state.inspections = state.inspections.map(i => String(i.id) === String(targetId) ? inspectionData : i);
            } else {
                state.inspections.push(inspectionData);
            }

            // Recalculate usage (updates Firestore with bwUsage/colorUsage)
            await recalculateUsageForCustomer(customerId);
            if (oldCustomerId && oldCustomerId !== customerId) {
                await recalculateUsageForCustomer(oldCustomerId);
            }

            // Sync the final recalculated result back to Firestore
            const calculatedInsp = state.inspections.find(i => String(i.id) === String(targetId));
            if (calculatedInsp) {
                const cleanedData = JSON.parse(JSON.stringify(calculatedInsp));
                lastSavedInspections[targetId] = {
                    data: cleanedData,
                    timestamp: Date.now()
                };
                await db.collection('inspections').doc(targetId).set(cleanedData);
            }
        } catch (err) {
            console.error("점검 기록 저장 중 오류:", err);
            alert("클라우드 저장에 실패했습니다: " + err.message);
            return;
        }
    } else {
        if (id) {
            const insp = state.inspections.find(i => String(i.id) === String(id));
            if (insp) {
                const oldCustomerId = insp.customerId;
                insp.customerId = customerId;
                insp.deviceId = deviceId;
                insp.date = date;
                insp.bwCounter = bwCounter;
                insp.colorCounter = colorCounter;
                insp.discountAmount = discountAmount;
                insp.notes = notes;
                insp.parts = currentInspectionParts;

                saveToStorage();
                recalculateUsageForCustomer(oldCustomerId);
                if (oldCustomerId !== customerId) {
                    recalculateUsageForCustomer(customerId);
                }
            }
        } else {
            state.inspections.push(inspectionData);
            saveToStorage();
            recalculateUsageForCustomer(customerId);
        }
    }

    if (date) {
        const targetMonth = date.substring(0, 7); // "YYYY-MM"
        const monthFilter = document.getElementById('inspectionMonthFilter');
        if (monthFilter) {
            monthFilter.value = targetMonth;
        }
    }

    closeInspectionModal();
    refreshAllViews();
}

function refreshAllViews() {
    if (currentView === 'dashboard') {
        renderDashboard();
    } else if (currentView === 'customers') {
        renderCustomersTable();
    } else if (currentView === 'inspections') {
        renderInspectionsTable();
    } else if (currentView === 'history') {
        renderCustomerHistoryView();
    } else if (currentView === 'parts') {
        renderPartsTable();
    } else if (currentView === 'analytics') {
        renderAnalytics();
    }
}

async function deleteInspection(id, customerId) {
    if (confirm('이 점검 기록을 삭제하시겠습니까? 삭제 후 점검 대장의 사용량(증감)이 재계산됩니다.')) {
        if (isCloudMode && db) {
            try {
                await db.collection('inspections').doc(id).delete();
                state.inspections = state.inspections.filter(i => i.id !== id);
                await recalculateUsageForCustomer(customerId);
            } catch (err) {
                console.error("점검 기록 삭제 실패:", err);
                alert("삭제에 실패했습니다: " + err.message);
            }
        } else {
            state.inspections = state.inspections.filter(i => i.id !== id);
            saveToStorage();
            recalculateUsageForCustomer(customerId);
            refreshAllViews();
        }
    }
}

function editInspectionFromDetail(id, customerId) {
    closeDetailModal();
    openInspectionModal(id);
}

async function deleteInspectionFromDetail(id, customerId) {
    if (confirm('이 점검 기록을 삭제하시겠습니까? 삭제 후 사용량(증감)이 재계산됩니다.')) {
        if (isCloudMode && db) {
            try {
                await db.collection('inspections').doc(id).delete();
                state.inspections = state.inspections.filter(i => i.id !== id);
                await recalculateUsageForCustomer(customerId);
                openDetailModal(customerId); // refresh detail popup
                refreshAllViews();
            } catch (err) {
                console.error("점검 기록 삭제 실패:", err);
                alert("삭제에 실패했습니다: " + err.message);
            }
        } else {
            state.inspections = state.inspections.filter(i => i.id !== id);
            saveToStorage();
            recalculateUsageForCustomer(customerId);
            openDetailModal(customerId); // refresh detail popup
            refreshAllViews();
        }
    }
}

// --- Modals Management ---

// Customer Modal
function openCustomerModal(id = null) {
    const modal = document.getElementById('customerModalBackdrop');
    const form = document.getElementById('customerForm');
    const title = document.getElementById('customerModalTitle');
    const saveBtn = document.getElementById('saveCustomerBtn');

    form.reset();
    document.getElementById('customerId').value = '';

    document.getElementById('customerDevicesContainer').innerHTML = '';

    if (id) {
        title.textContent = '고객사 정보 수정';
        saveBtn.textContent = '수정 완료';
        const customer = state.customers.find(c => String(c.id) === String(id));
        if (customer) {
            document.getElementById('customerId').value = customer.id;
            document.getElementById('customerName').value = customer.name;
            document.getElementById('customerContact').value = customer.contact || '';
            document.getElementById('vatEnabled').checked = customer.vatEnabled !== false;
            document.getElementById('customerLocation').value = customer.location || '';
            document.getElementById('isMonthlyInspection').checked = customer.isMonthlyInspection !== false;
            
            if (customer.devices && customer.devices.length > 0) {
                customer.devices.forEach(dev => {
                    addCustomerDeviceForm(dev);
                });
            } else {
                addCustomerDeviceForm();
            }
        }
    } else {
        title.textContent = '고객사 신규 등록';
        saveBtn.textContent = '등록';
        document.getElementById('vatEnabled').checked = true;
        document.getElementById('isMonthlyInspection').checked = true;
        
        addCustomerDeviceForm();
    }

    modal.classList.add('active');
}

function closeCustomerModal() {
    document.getElementById('customerModalBackdrop').classList.remove('active');
}

// --- Parts Management Logic ---

function renderPartsTable() {
    const tbody = document.getElementById('partsTbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const query = document.getElementById('partSearchInput') ? document.getElementById('partSearchInput').value.toLowerCase().trim() : '';

    // Filter parts
    const filtered = state.parts.filter(part => {
        return part.name.toLowerCase().includes(query);
    });

    // Sort parts alphabetically
    filtered.sort((a, b) => a.name.localeCompare(b.name));

    if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" style="text-align: center; color: var(--text-muted); padding: 3rem 0;">부품 데이터가 없거나 검색 필터와 일치하는 내역이 없습니다.</td></tr>';
        return;
    }

    filtered.forEach(part => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td data-label="부품명 (품목)" style="font-weight: 600;">${part.name}</td>
            <td data-label="가격 (단가)">₩${part.price.toLocaleString()}</td>
            <td data-label="관리">
                <div style="display:flex; gap:0.35rem;">
                    <button class="btn-icon btn-secondary" onclick="openPartModal('${part.id}')" title="수정">
                        <i class="fa-solid fa-pen-to-square" style="color: var(--warning);"></i>
                    </button>
                    <button class="btn-icon btn-danger" onclick="deletePart('${part.id}')" title="삭제">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

function openPartModal(id = null) {
    const modal = document.getElementById('partModalBackdrop');
    const form = document.getElementById('partForm');
    const title = document.getElementById('partModalTitle');
    const saveBtn = document.getElementById('savePartBtn');

    form.reset();
    document.getElementById('partId').value = '';

    if (id) {
        title.textContent = '부품 수정';
        saveBtn.textContent = '수정';
        const part = state.parts.find(p => p.id === id);
        if (part) {
            document.getElementById('partId').value = part.id;
            document.getElementById('partName').value = part.name;
            document.getElementById('partPrice').value = part.price;
        }
    } else {
        title.textContent = '부품 등록';
        saveBtn.textContent = '등록';
    }

    modal.classList.add('active');
}

function closePartModal() {
    document.getElementById('partModalBackdrop').classList.remove('active');
}

async function handlePartFormSubmit(e) {
    e.preventDefault();

    const id = document.getElementById('partId').value;
    const name = document.getElementById('partName').value.trim();
    const price = parseInt(document.getElementById('partPrice').value, 10) || 0;

    if (!name) {
        alert('부품명을 입력해 주세요.');
        return;
    }

    const partData = {
        id: id || 'part-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9),
        name: name,
        price: price
    };

    if (isCloudMode && db) {
        try {
            await db.collection('parts').doc(partData.id).set(partData);
        } catch (err) {
            console.error('부품 저장 실패:', err);
            alert('클라우드에 부품을 저장하는 데 실패했습니다: ' + err.message);
            return;
        }
    } else {
        if (id) {
            // Edit
            const idx = state.parts.findIndex(p => p.id === id);
            if (idx > -1) {
                state.parts[idx] = partData;
            }
        } else {
            // Add new
            state.parts.push(partData);
        }
        saveToStorage();
        renderPartsTable();
    }

    closePartModal();
}

async function deletePart(id) {
    if (!confirm('정말로 이 부품을 삭제하시겠습니까?')) return;

    if (isCloudMode && db) {
        try {
            await db.collection('parts').doc(id).delete();
        } catch (err) {
            console.error('부품 삭제 실패:', err);
            alert('클라우드에서 부품을 삭제하는 데 실패했습니다: ' + err.message);
        }
    } else {
        state.parts = state.parts.filter(p => p.id !== id);
        saveToStorage();
        renderPartsTable();
    }
}

// --- Inspection Replaced Parts Helper Logic ---

function updateInspectionPartDropdown() {
    const select = document.getElementById('inspectionPartSelect');
    if (!select) return;
    select.innerHTML = '<option value="">-- 부품을 선택하세요 --</option>';

    // Sort parts alphabetically
    const sortedParts = [...state.parts].sort((a, b) => a.name.localeCompare(b.name));

    sortedParts.forEach(part => {
        const option = document.createElement('option');
        option.value = part.id;
        option.textContent = `${part.name} (₩${part.price.toLocaleString()})`;
        select.appendChild(option);
    });
}

function addInspectionPart() {
    const partSelect = document.getElementById('inspectionPartSelect');
    const partQtyInput = document.getElementById('inspectionPartQty');
    if (!partSelect || !partQtyInput) return;

    const partId = partSelect.value;
    const qty = parseInt(partQtyInput.value, 10) || 1;

    if (!partId) {
        alert('추가할 부품을 선택해 주세요.');
        return;
    }
    if (qty < 1) {
        alert('수량은 1개 이상이어야 합니다.');
        return;
    }

    const part = state.parts.find(p => p.id === partId);
    if (!part) return;

    // Check if already exists in current inspection parts list
    const existing = currentInspectionParts.find(p => p.id === partId);
    if (existing) {
        existing.quantity += qty;
    } else {
        currentInspectionParts.push({
            id: part.id,
            name: part.name,
            price: part.price,
            quantity: qty
        });
    }

    // Reset dropdown and qty
    partSelect.value = '';
    partQtyInput.value = 1;

    renderAddedPartsList();
}

function removeInspectionPart(partId) {
    currentInspectionParts = currentInspectionParts.filter(p => p.id !== partId);
    renderAddedPartsList();
}

function renderAddedPartsList() {
    const container = document.getElementById('addedPartsListContainer');
    if (!container) return;
    container.innerHTML = '';

    currentInspectionParts.forEach(part => {
        const div = document.createElement('div');
        div.className = 'added-part-item';
        div.innerHTML = `
            <span>${part.name} x ${part.quantity} (₩${(part.price * part.quantity).toLocaleString()})</span>
            <button type="button" class="remove-btn" onclick="removeInspectionPart('${part.id}')" title="삭제">
                <i class="fa-solid fa-trash-can"></i>
            </button>
        `;
        container.appendChild(div);
    });
}

// Inspection Modal
function openInspectionModal(id = null, customerId = null) {
    const modal = document.getElementById('inspectionModalBackdrop');
    const form = document.getElementById('inspectionForm');
    const title = document.getElementById('inspectionModalTitle');
    
    form.reset();
    document.getElementById('inspectionId').value = '';
    
    // Populated customer select dropdown
    const select = document.getElementById('inspectionCustomerSelect');
    select.innerHTML = '<option value="">-- 고객사를 선택하세요 --</option>';
    
    // Sort customers alphabetically
    const sortedCustomers = [...state.customers].sort((a, b) => a.name.localeCompare(b.name));
    
    sortedCustomers.forEach(cust => {
        const option = document.createElement('option');
        option.value = cust.id;
        option.textContent = cust.name;
        select.appendChild(option);
    });

    document.getElementById('inspectionDeviceSelectGroup').style.display = 'none';
    document.getElementById('inspectionDeviceSelect').innerHTML = '<option value="">-- 기기를 선택하세요 --</option>';

    // Populate parts select dropdown
    updateInspectionPartDropdown();

    // Reset part inputs inside modal
    const partQty = document.getElementById('inspectionPartQty');
    if (partQty) partQty.value = 1;
    const partSelect = document.getElementById('inspectionPartSelect');
    if (partSelect) partSelect.value = '';

    if (id) {
        title.textContent = '복사기 점검 기록 수정';
        const insp = state.inspections.find(i => String(i.id) === String(id));
        if (insp) {
            document.getElementById('inspectionId').value = insp.id;
            document.getElementById('inspectionCustomerSelect').value = insp.customerId;
            handleInspectionCustomerChange();
            document.getElementById('inspectionDeviceSelect').value = insp.deviceId;
            
            document.getElementById('inspectionDate').value = insp.date;
            document.getElementById('bwCounter').value = insp.bwCounter;
            document.getElementById('colorCounter').value = insp.colorCounter;
            document.getElementById('discountAmount').value = insp.discountAmount || 0;
            document.getElementById('inspectionNotes').value = insp.notes || '';
            
            // Show previous info (excluding this record)
            updatePreviousCountersInfo(insp.deviceId, insp.id);
            
            // Load existing parts
            currentInspectionParts = insp.parts ? [...insp.parts] : [];
        }
    } else {
        title.textContent = '복사기 점검 기록 등록';
        // Set default date to today
        const today = getLocalDateString();
        document.getElementById('inspectionDate').value = today;
        document.getElementById('previousCountersInfo').style.display = 'none';
        
        if (customerId) {
            document.getElementById('inspectionCustomerSelect').value = customerId;
            handleInspectionCustomerChange();
        }

        // Reset inspection parts
        currentInspectionParts = [];
    }

    renderAddedPartsList();
    modal.classList.add('active');
}

function closeInspectionModal() {
    document.getElementById('inspectionModalBackdrop').classList.remove('active');
}

function handleInspectionCustomerChange() {
    const customerId = document.getElementById('inspectionCustomerSelect').value;
    const deviceSelect = document.getElementById('inspectionDeviceSelect');
    const deviceGroup = document.getElementById('inspectionDeviceSelectGroup');
    const infoBox = document.getElementById('previousCountersInfo');
    
    deviceSelect.innerHTML = '<option value="">-- 기기를 선택하세요 --</option>';
    infoBox.style.display = 'none';
    document.getElementById('bwCounter').placeholder = '0';
    document.getElementById('colorCounter').placeholder = '0';

    if (!customerId) {
        deviceGroup.style.display = 'none';
        return;
    }

    const customer = state.customers.find(c => String(c.id) === String(customerId));
    if (customer) {
        // Safe check and conversion for devices
        let devices = customer.devices;
        if (devices && typeof devices === 'object' && !Array.isArray(devices)) {
            try {
                devices = Object.keys(devices)
                    .sort((a, b) => Number(a) - Number(b))
                    .map(key => devices[key]);
            } catch (e) {
                console.error("Failed to parse devices map in customer change", e);
                devices = [];
            }
        }
        
        if (!devices || !Array.isArray(devices) || devices.length === 0) {
            devices = [{
                id: (customer.id || customerId) + '-dev1',
                type: '복사기',
                name: '복사기 기본',
                model: '미지정',
                serial: '',
                price: 0,
                contractBw: 0,
                contractColor: 0,
                overBwPrice: 0,
                overColorPrice: 0
            }];
        }

        devices.forEach(dev => {
            if (dev) {
                const option = document.createElement('option');
                option.value = dev.id || ((customer.id || customerId) + '-dev1');
                option.textContent = `${dev.name || '복사기 기본'} (${dev.model || '미지정'})`;
                deviceSelect.appendChild(option);
            }
        });
        
        deviceGroup.style.display = 'block';
        
        // Auto-select if only 1 device
        if (devices.length === 1) {
            deviceSelect.value = devices[0].id || ((customer.id || customerId) + '-dev1');
            updatePreviousCountersInfo();
        }
    } else {
        deviceGroup.style.display = 'none';
    }
}

/**
 * Show previous month's counters in the modal when a device is selected.
 */
function updatePreviousCountersInfo(overrideDeviceId = null, excludeId = null) {
    const infoBox = document.getElementById('previousCountersInfo');
    const deviceId = overrideDeviceId || document.getElementById('inspectionDeviceSelect')?.value;
    const customerId = document.getElementById('inspectionCustomerSelect')?.value || null;
    const currentId = excludeId || document.getElementById('inspectionId')?.value || null;
    
    if (!deviceId && !customerId) {
        infoBox.style.display = 'none';
        return;
    }

    const dateVal = document.getElementById('inspectionDate')?.value;
    
    // Find the closest previous inspection
    const prev = getPreviousInspection(deviceId, dateVal || getLocalDateString(), currentId, customerId);

    if (prev) {
        infoBox.style.display = 'block';

        let notesHtml = '';
        if (prev.notes && prev.notes.trim()) {
            notesHtml = `
                <div style="margin-top: 0.4rem; padding-top: 0.35rem; border-top: 1px dashed var(--border-color); font-size: 0.82rem; line-height: 1.4;">
                    <span style="color: var(--warning); font-weight: 600;"><i class="fa-solid fa-note-sticky"></i> 직전 특이사항/메모:</span>
                    <span style="color: var(--text-primary); margin-left: 0.25rem;">${prev.notes.trim()}</span>
                </div>
            `;
        } else {
            notesHtml = `
                <div style="margin-top: 0.4rem; padding-top: 0.35rem; border-top: 1px dashed var(--border-color); font-size: 0.8rem; color: var(--text-muted);">
                    <span><i class="fa-solid fa-note-sticky" style="opacity: 0.5;"></i> 직전 특이사항/메모:</span> <span style="font-style: italic;">없음</span>
                </div>
            `;
        }

        let partsHtml = '';
        if (prev.parts && Array.isArray(prev.parts) && prev.parts.length > 0) {
            partsHtml = `
                <div style="margin-top: 0.3rem; font-size: 0.8rem; display: flex; flex-wrap: wrap; gap: 0.25rem; align-items: center;">
                    <span style="color: #60a5fa; font-weight: 500;"><i class="fa-solid fa-screwdriver-wrench"></i> 직전 교체부품:</span>
                    ${prev.parts.map(p => `
                        <span class="badge badge-info" style="font-size: 0.72rem; padding: 0.1rem 0.35rem; background: rgba(59, 130, 246, 0.15); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.3);">
                            ${p.name} (${p.quantity}개)
                        </span>
                    `).join('')}
                </div>
            `;
        }

        infoBox.innerHTML = `
            <div style="font-weight: 600; margin-bottom: 0.3rem; color: var(--primary); display: flex; justify-content: space-between; align-items: center;">
                <span><i class="fa-solid fa-clock-rotate-left"></i> 직전 점검 내역 (${prev.date})</span>
            </div>
            <div style="display: flex; gap: 1.25rem; flex-wrap: wrap; margin-bottom: 0.15rem; font-size: 0.85rem;">
                <div>흑백 카운터: <span style="font-weight:600; color:var(--text-primary);">${Number(prev.bwCounter || 0).toLocaleString()}</span></div>
                <div>컬러 카운터: <span style="font-weight:600; color:#c084fc;">${Number(prev.colorCounter || 0).toLocaleString()}</span></div>
            </div>
            ${notesHtml}
            ${partsHtml}
            <div style="font-size:0.75rem; color:var(--text-muted); margin-top: 0.35rem;">* 입력하시는 카운터 값과 비교하여 사용량을 자동 계산합니다.</div>
        `;
        // Pre-populate input fields as suggestion (so user doesn't start from 0 if they don't want to)
        document.getElementById('bwCounter').placeholder = prev.bwCounter !== undefined ? prev.bwCounter : '0';
        document.getElementById('colorCounter').placeholder = prev.colorCounter !== undefined ? prev.colorCounter : '0';
    } else {
        infoBox.style.display = 'block';
        infoBox.innerHTML = `
            <div style="color: var(--warning); font-weight: 500;">
                <i class="fa-solid fa-circle-info"></i> 첫 점검 기록입니다.
            </div>
            <div style="font-size:0.75rem; color:var(--text-muted); margin-top: 0.15rem;">* 이 카운터 값은 최초의 기준선(사용량 0)으로 설정됩니다.</div>
        `;
        document.getElementById('bwCounter').placeholder = '0';
        document.getElementById('colorCounter').placeholder = '0';
    }
}

// Customer Detail & History Modal
function openDetailModal(customerId) {
    const modal = document.getElementById('detailModalBackdrop');
    const customer = state.customers.find(c => String(c.id) === String(customerId));
    if (!customer) return;

    // Fill customer info
    document.getElementById('detailCustomerName').textContent = customer.name;
    document.getElementById('detailContact').textContent = customer.contact || '-';

    // Fill device list
    const deviceListEl = document.getElementById('detailDeviceList');
    deviceListEl.innerHTML = '';
    if (customer.devices && customer.devices.length > 0) {
        customer.devices.forEach(d => {
            const row = document.createElement('div');
            row.style.cssText = 'background:rgba(255,255,255,0.04); border:1px solid var(--border-color); border-radius:6px; padding:0.45rem 0.65rem; font-size:0.85rem;';
            row.innerHTML = `
                <div style="font-weight:600; color:var(--primary); margin-bottom:0.2rem;"><i class="fa-solid fa-print" style="font-size:0.75rem;"></i> ${d.name || d.model || '-'}</div>
                <div style="color:var(--text-secondary); font-size:0.78rem;">
                    ${d.model ? `모델: <strong>${d.model}</strong> &nbsp;` : ''}
                    ${d.serial ? `S/N: <code style="font-family:monospace; font-size:0.8rem; color:var(--text-primary);">${d.serial}</code>` : ''}
                </div>
                ${(d.contractBw || d.contractColor) ? `<div style="font-size:0.75rem; color:var(--text-muted); margin-top:0.15rem;">계약: 흑백 ${(d.contractBw||0).toLocaleString()}매 / 컬러 ${(d.contractColor||0).toLocaleString()}매</div>` : ''}
            `;
            deviceListEl.appendChild(row);
        });
    } else {
        deviceListEl.innerHTML = '<span style="color:var(--text-muted); font-size:0.85rem;">등록된 기기가 없습니다.</span>';
    }

    // Collect all images from all devices (support legacy single-image format)
    const gallery = document.getElementById('detailImageGallery');
    gallery.innerHTML = '';
    const allImages = [];
    if (customer.devices) {
        customer.devices.forEach(d => {
            const imgs = d.images && d.images.length > 0 ? d.images : (d.image ? [d.image] : []);
            imgs.forEach(img => allImages.push({ src: img, devName: d.name || d.model || '' }));
        });
    }
    // Legacy: top-level serialImage
    if (allImages.length === 0 && customer.serialImage) {
        allImages.push({ src: customer.serialImage, devName: '' });
    }

    if (allImages.length > 0) {
        allImages.forEach(({ src, devName }) => {
            const thumb = document.createElement('div');
            thumb.style.cssText = 'position:relative; width:70px; height:70px; border-radius:6px; border:1px solid var(--border-color); overflow:hidden; cursor:pointer; flex-shrink:0;';
            thumb.title = devName ? `${devName} 사진` : '기기 사진';
            thumb.innerHTML = `<img src="${src}" style="width:100%;height:100%;object-fit:cover;">
                <div style="position:absolute;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;color:#fff;font-size:0.75rem;opacity:0;transition:0.2s;" onmouseover="this.style.opacity=1" onmouseout="this.style.opacity=0">
                    <i class="fa-solid fa-magnifying-glass-plus"></i>
                </div>`;
            thumb.addEventListener('click', () => openImageViewer(src));
            gallery.appendChild(thumb);
        });
    } else {
        gallery.innerHTML = '<span style="color:var(--text-muted); font-size:0.85rem;">첨부된 사진이 없습니다.</span>';
    }

    // Billing summary
    let totalBwContract = 0;
    let totalColorContract = 0;
    let totalBaseRent = 0;
    if (customer.devices && customer.devices.length > 0) {
        customer.devices.forEach(d => {
            totalBwContract += (d.contractBw || 0);
            totalColorContract += (d.contractColor || 0);
            totalBaseRent += (d.price || 0);
        });
    }

    const bwContractText = `${totalBwContract.toLocaleString()}매`;
    const colorContractText = `${totalColorContract.toLocaleString()}매`;
    document.getElementById('detailContract').innerHTML = `총 흑백: <span style="font-weight:600; color:var(--text-primary);">${bwContractText}</span> / 총 컬러: <span style="font-weight:600; color:#c084fc;">${colorContractText}</span>`;
    
    const amtText = `${totalBaseRent.toLocaleString()}원`;
    const vatText = customer.vatEnabled !== false ? '(VAT 별도)' : '(VAT 포함/없음)';
    document.getElementById('detailBilling').innerHTML = `총 기본료: <span style="font-weight:600;">${amtText}</span> ${vatText}<br><span style="font-size:0.85em; color:var(--text-secondary);">기기별 계약 매수 및 초과 단가는 수정 화면에서 확인하세요.</span>`;
    
    document.getElementById('detailLocation').textContent = customer.location || '-';

    // Get historical inspections
    const history = state.inspections.filter(i => String(i.customerId) === String(customerId));
    // Sort descending by date, then by ID
    history.sort((a, b) => {
        const timeA = a.date ? new Date(a.date).getTime() : 0;
        const timeB = b.date ? new Date(b.date).getTime() : 0;
        if (timeB !== timeA) return timeB - timeA;
        return (b.id || '').localeCompare(a.id || '');
    });

    document.getElementById('detailHistoryCount').textContent = `${history.length}건`;

    const listContainer = document.getElementById('detailHistoryList');
    listContainer.innerHTML = '';

    if (history.length === 0) {
        listContainer.innerHTML = '<p style="color: var(--text-muted); text-align: center; margin-top: 3rem;">등록된 점검 이력이 없습니다.</p>';
    } else {
        history.forEach(insp => {
            let bwUsage = Number(insp.bwUsage || 0);
            let colorUsage = Number(insp.colorUsage || 0);
            if (bwUsage === 0 && insp.bwCounter) {
                const prev = getPreviousInspection(insp.deviceId, insp.date, insp.id, customerId);
                if (prev && Number(prev.bwCounter) > 0) {
                    bwUsage = Math.max(0, Number(insp.bwCounter) - Number(prev.bwCounter));
                    colorUsage = Math.max(0, Number(insp.colorCounter) - Number(prev.colorCounter));
                }
            }

            const dev = customer.devices ? customer.devices.find(d => String(d.id) === String(insp.deviceId)) : null;
            const devLabel = dev ? `<span style="font-size:0.75rem; color:var(--primary); margin-left:0.35rem;">(${dev.name || dev.model})</span>` : '';

            const card = document.createElement('div');
            card.className = 'inspection-mini-card';
            card.innerHTML = `
                <div class="info">
                    <span class="date">${insp.date}${devLabel}</span>
                    <span class="usage">
                        사용량: 
                        흑백 <strong style="color:var(--success)">+${bwUsage.toLocaleString()}</strong> / 
                        컬러 <strong style="color:#d8b4fe;">+${colorUsage.toLocaleString()}</strong>
                    </span>
                    ${insp.notes ? `<span style="font-size:0.75rem; color:var(--text-muted); margin-top:0.25rem;">메모: ${insp.notes}</span>` : ''}
                    ${insp.parts && Array.isArray(insp.parts) && insp.parts.length > 0 ? `
                        <div style="margin-top: 0.35rem; display: flex; flex-wrap: wrap; gap: 0.25rem;">
                            ${insp.parts.map(p => `
                                <span class="badge badge-info" style="font-size: 0.75rem; background-color: rgba(59, 130, 246, 0.15); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.3); padding: 0.15rem 0.35rem; display: inline-flex; align-items: center; gap: 0.15rem;">
                                    <i class="fa-solid fa-screwdriver-wrench" style="font-size:0.65rem;"></i>
                                    ${p.name} (${p.quantity}개)
                                </span>
                            `).join('')}
                        </div>
                    ` : ''}
                </div>
                <div style="display:flex; flex-direction:column; align-items:flex-end; gap:0.5rem;">
                    <div class="counters" style="text-align:right;">
                        <div class="bw">흑백: ${Number(insp.bwCounter || 0).toLocaleString()}</div>
                        <div class="color">컬러: ${Number(insp.colorCounter || 0).toLocaleString()}</div>
                    </div>
                    <div style="display:flex; gap:0.25rem;">
                        <button class="btn-icon btn-secondary" style="padding:0.25rem 0.4rem; font-size:0.75rem;" onclick="editInspectionFromDetail('${insp.id}', '${customerId}')" title="수정"><i class="fa-solid fa-pen-to-square" style="color: var(--warning);"></i></button>
                        <button class="btn-icon btn-danger" style="padding:0.25rem 0.4rem; font-size:0.75rem;" onclick="deleteInspectionFromDetail('${insp.id}', '${customerId}')" title="삭제"><i class="fa-solid fa-trash"></i></button>
                    </div>
                </div>
            `;
            listContainer.appendChild(card);
        });
    }

    modal.classList.add('active');

    // Bind history & edit buttons in details popup
    const historyBtn = document.getElementById('openHistoryFromDetailBtn');
    if (historyBtn) {
        historyBtn.onclick = () => {
            closeDetailModal();
            openCustomerHistory(customerId);
        };
    }

    const editBtn = document.getElementById('editCustomerFromDetailBtn');
    if (editBtn) {
        editBtn.onclick = () => {
            closeDetailModal();
            openCustomerModal(customerId);
        };
    }
}

window.openDetailModal = openDetailModal;

function closeDetailModal() {
    document.getElementById('detailModalBackdrop').classList.remove('active');
}

window.closeDetailModal = closeDetailModal;

// --- Import / Export Backups (JSON) ---

function exportData() {
    const dataStr = JSON.stringify(state, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const today = getLocalDateString().replace(/-/g, '');
    const filename = `smartcounter_backup_${today}.json`;
    
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function importData(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(evt) {
        try {
            const parsed = JSON.parse(evt.target.result);
            
            // Validation
            if (!parsed.customers || !parsed.inspections || !Array.isArray(parsed.customers) || !Array.isArray(parsed.inspections)) {
                alert('올바른 백업 파일 형식이 아닙니다. (customers 및 inspections 배열이 포함되어야 합니다)');
                return;
            }

            if (confirm('백업 파일을 가져오시겠습니까? 가져오면 현재 저장된 데이터가 모두 덮어써집니다.')) {
                if (!parsed.parts || !Array.isArray(parsed.parts)) {
                    parsed.parts = [];
                }
                state = parsed;
                saveToStorage();
                
                // Recalculate usage for all customers to ensure everything is correct
                const uniqueCustomerIds = new Set(state.inspections.map(i => i.customerId));
                uniqueCustomerIds.forEach(cid => {
                    recalculateUsageForCustomer(cid);
                });

                alert('데이터 복원이 완료되었습니다.');
                location.reload();
            }
        } catch (err) {
            alert('파일을 분석하는 데 실패했습니다. 올바른 JSON 파일인지 확인하세요.');
            console.error(err);
        }
    };
    reader.readAsText(file);
}

// --- Firebase sync and configuration management ---

window.handleSyncBadgeClick = async function() {
    const configStr = localStorage.getItem(FIREBASE_CONFIG_KEY);
    if (!configStr) {
        openFirebaseModal();
        return;
    }

    if (isCloudMode && db) {
        openFirebaseModal();
        return;
    }

    // Attempt background reconnect with saved config
    const badge = document.getElementById('syncStatusBadge');
    if (badge) {
        badge.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> 연결 중...`;
    }

    try {
        const config = JSON.parse(configStr);
        // Test connectivity
        const testAppName = 'badgeTestApp-' + Date.now();
        const testApp = firebase.initializeApp(config, testAppName);
        const testDb = testApp.firestore();
        await testDb.collection('_connection_test_').limit(1).get();
        await testApp.delete();

        // Successful!
        initFirebase();
        alert('클라우드 동기화가 성공적으로 재연결되었습니다!');
    } catch (err) {
        console.error('원클릭 재연결 실패:', err);
        alert('저장된 설정으로 연결할 수 없습니다. 설정 창에서 세부 정보를 확인해 주세요.');
        openFirebaseModal();
    }
};

window.addEventListener('online', initFirebase);

window.addEventListener('beforeprint', () => {
    const invoiceModal = document.getElementById('invoiceModalBackdrop');
    const bulkArea = document.getElementById('bulkInvoicePrintArea');
    
    if (bulkArea && bulkArea.style.display !== 'none') {
        document.body.classList.add('print-bulk-invoice');
    } else if (invoiceModal && invoiceModal.classList.contains('active')) {
        document.body.classList.add('print-invoice');
    }
});

window.addEventListener('afterprint', () => {
    document.body.classList.remove('print-report', 'print-invoice', 'print-bulk-invoice');
    const bulkArea = document.getElementById('bulkInvoicePrintArea');
    if (bulkArea) {
        bulkArea.style.display = 'none';
    }
});

function initFirebase() {
    const configStr = localStorage.getItem(FIREBASE_CONFIG_KEY);
    if (!configStr) {
        isCloudMode = false;
        loadData();
        updateSyncStatusUI();
        return;
    }

    try {
        const config = JSON.parse(configStr);
        let app;
        if (firebase.apps.length === 0) {
            app = firebase.initializeApp(config);
        } else {
            app = firebase.app();
        }
        
        db = app.firestore();
        isCloudMode = true;
        updateSyncStatusUI();
        setupFirebaseListeners();
    } catch (e) {
        console.error('Firebase 초기화 실패, 로컬 모드로 전환합니다.', e);
        isCloudMode = false;
        loadData();
        updateSyncStatusUI(e);
    }
}

function setupFirebaseListeners() {
    if (customersUnsubscribe) customersUnsubscribe();
    if (inspectionsUnsubscribe) inspectionsUnsubscribe();
    if (partsUnsubscribe) partsUnsubscribe();
    if (settingsUnsubscribe) settingsUnsubscribe();

    customersUnsubscribe = db.collection('customers').onSnapshot(snapshot => {
        const customersList = [];
        snapshot.forEach(doc => {
            const data = doc.data();
            if (data) {
                if (!data.id) data.id = doc.id;
                customersList.push(data);
            }
        });
        state.customers = customersList;
        migrateState();
        saveToStorage();
        refreshAllViews();
    }, error => {
        console.error("고객사 동기화 실패:", error);
        updateSyncStatusUI(error);
    });

    inspectionsUnsubscribe = db.collection('inspections').onSnapshot(snapshot => {
        const inspectionsList = [];
        snapshot.forEach(doc => {
            const data = doc.data();
            if (data) {
                if (!data.id) data.id = doc.id;
                inspectionsList.push(data);
            }
        });

        // Merge recently saved inspections that haven't synced to server yet to prevent race condition rollbacks
        const now = Date.now();
        const incomingIds = new Set(inspectionsList.map(i => i.id));
        
        Object.keys(lastSavedInspections).forEach(id => {
            const entry = lastSavedInspections[id];
            if (now - entry.timestamp < 5000) {
                if (!incomingIds.has(id)) {
                    inspectionsList.push(entry.data);
                } else {
                    delete lastSavedInspections[id];
                }
            } else {
                delete lastSavedInspections[id];
            }
        });

        state.inspections = inspectionsList;
        migrateState();
        saveToStorage();
        refreshAllViews();
    }, error => {
        console.error("점검기록 동기화 실패:", error);
        updateSyncStatusUI(error);
    });

    partsUnsubscribe = db.collection('parts').onSnapshot(snapshot => {
        const partsList = [];
        snapshot.forEach(doc => {
            const data = doc.data();
            if (data) {
                if (!data.id) data.id = doc.id;
                partsList.push(data);
            }
        });
        state.parts = partsList;
        saveToStorage();
        refreshAllViews();
    }, error => {
        console.error("부품 동기화 실패:", error);
        updateSyncStatusUI(error);
    });

    settingsUnsubscribe = db.collection('settings').doc('invoiceConfig').onSnapshot(doc => {
        if (doc.exists) {
            const data = doc.data();
            if (data && typeof data === 'object') {
                invoiceConfig = { ...defaultInvoiceConfig, ...data };
                localStorage.setItem(INVOICE_CONFIG_KEY, JSON.stringify(invoiceConfig));
                fillInvoiceConfigInputs();
                applyCustomCss();
                const invoiceModal = document.getElementById('invoiceModalBackdrop');
                if (invoiceModal && invoiceModal.classList.contains('active') && currentInvoiceData && !currentInvoiceData.isManual) {
                    openInvoiceModal(currentInvoiceData.cust.id, currentInvoiceData.month);
                }
            }
        }
    }, error => {
        console.error("명세서 설정 동기화 실패:", error);
    });
}

function updateSyncStatusUI(error = null) {
    const badge = document.getElementById('syncStatusBadge');
    if (!badge) return;

    badge.className = 'badge';
    
    if (error) {
        badge.classList.add('badge-cloud-error');
        badge.innerHTML = `<i class="fa-solid fa-cloud-arrow-up"></i> 연결 오류`;
        badge.title = `동기화 오류: ${error.message || error}`;
    } else if (isCloudMode) {
        badge.classList.add('badge-cloud-active');
        badge.innerHTML = `<i class="fa-solid fa-cloud"></i> 클라우드 동기화`;
        badge.title = '실시간 클라우드 동기화 모드가 활성화되었습니다.';
    } else {
        badge.classList.add('badge-info');
        badge.innerHTML = `<i class="fa-solid fa-circle-dot"></i> 로컬 모드`;
        badge.title = '로컬 브라우저 저장소(localStorage)에만 데이터가 기록됩니다.';
    }

    const clearBtn = document.getElementById('clearFirebaseConfigBtn');
    if (clearBtn) {
        const hasConfig = localStorage.getItem(FIREBASE_CONFIG_KEY) !== null;
        clearBtn.style.display = hasConfig ? 'block' : 'none';
    }
}

function fillInvoiceConfigInputs() {
    if (!invoiceConfig) {
        invoiceConfig = { ...defaultInvoiceConfig };
    }
    const regNo = document.getElementById('invConfRegNo');
    if (regNo) regNo.value = invoiceConfig.regNo || '';
    
    const name = document.getElementById('invConfName');
    if (name) name.value = invoiceConfig.name || '';
    
    const ceo = document.getElementById('invConfCeo');
    if (ceo) ceo.value = invoiceConfig.ceo || '';
    
    const stampText = document.getElementById('invConfStampText');
    if (stampText) stampText.value = invoiceConfig.stampText || '';
    
    const address = document.getElementById('invConfAddress');
    if (address) address.value = invoiceConfig.address || '';
    
    const bizType = document.getElementById('invConfBizType');
    if (bizType) bizType.value = invoiceConfig.bizType || '';
    
    const bizItem = document.getElementById('invConfBizItem');
    if (bizItem) bizItem.value = invoiceConfig.bizItem || '';
    
    const account = document.getElementById('invConfAccount');
    if (account) account.value = invoiceConfig.account || '';
    
    const accHolder = document.getElementById('invConfAccHolder');
    if (accHolder) accHolder.value = invoiceConfig.accHolder || '';
    
    const greeting = document.getElementById('invConfGreeting');
    if (greeting) greeting.value = invoiceConfig.greeting || '';

    const theme = document.getElementById('invConfTheme');
    if (theme) theme.value = invoiceConfig.theme || 'blue';

    const templateHtml = document.getElementById('invConfTemplateHtml');
    if (templateHtml) {
        templateHtml.value = (invoiceConfig.templateHtml && invoiceConfig.templateHtml.trim() !== '') ? invoiceConfig.templateHtml : defaultInvoiceTemplateHTML.trim();
    }

    const customCss = document.getElementById('invConfCustomCss');
    if (customCss) customCss.value = invoiceConfig.customCss !== undefined ? invoiceConfig.customCss : '';
}

window.handleInvoiceConfigSubmit = async function(e) {
    e.preventDefault();
    
    const getValue = (id, fallback = '') => {
        const el = document.getElementById(id);
        return el ? el.value.trim() : fallback;
    };

    const config = {
        regNo: getValue('invConfRegNo'),
        name: getValue('invConfName'),
        ceo: getValue('invConfCeo'),
        stampText: getValue('invConfStampText'),
        address: getValue('invConfAddress'),
        bizType: getValue('invConfBizType'),
        bizItem: getValue('invConfBizItem'),
        account: getValue('invConfAccount'),
        accHolder: getValue('invConfAccHolder'),
        greeting: getValue('invConfGreeting'),
        theme: document.getElementById('invConfTheme') ? document.getElementById('invConfTheme').value : 'blue',
        templateHtml: document.getElementById('invConfTemplateHtml') ? document.getElementById('invConfTemplateHtml').value : '',
        customCss: document.getElementById('invConfCustomCss') ? document.getElementById('invConfCustomCss').value : ''
    };

    invoiceConfig = { ...defaultInvoiceConfig, ...config };
    localStorage.setItem(INVOICE_CONFIG_KEY, JSON.stringify(invoiceConfig));
    applyCustomCss();

    if (isCloudMode && db) {
        try {
            await db.collection('settings').doc('invoiceConfig').set(invoiceConfig);
        } catch (err) {
            console.error("명세서 설정 클라우드 저장 실패:", err);
            alert("클라우드 저장에 실패했습니다. 로컬 브라우저에는 저장되었습니다.");
        }
    }

    alert('명세서 설정이 성공적으로 저장되었습니다!');
    closeFirebaseModal();
    
    const invoiceModal = document.getElementById('invoiceModalBackdrop');
    if (invoiceModal && invoiceModal.classList.contains('active') && currentInvoiceData && !currentInvoiceData.isManual) {
        openInvoiceModal(currentInvoiceData.cust.id, currentInvoiceData.month);
    }
};

window.resetInvoiceTemplate = function() {
    if (confirm('거래명세서 HTML 템플릿을 기본 양식으로 복원하시겠습니까? (작성 중인 내용은 삭제됩니다.)')) {
        const textarea = document.getElementById('invConfTemplateHtml');
        if (textarea) {
            textarea.value = defaultInvoiceTemplateHTML.trim();
        }
    }
};

function openFirebaseModal() {
    const modal = document.getElementById('firebaseModalBackdrop');
    const configInput = document.getElementById('fbConfigJson');
    const testResult = document.getElementById('firebaseConnectionTestResult');
    
    testResult.style.display = 'none';
    
    const existingConfig = localStorage.getItem(FIREBASE_CONFIG_KEY);
    if (existingConfig) {
        try {
            configInput.value = JSON.stringify(JSON.parse(existingConfig), null, 2);
        } catch (e) {
            configInput.value = existingConfig;
        }
    } else {
        configInput.value = '';
    }
    
    updateSyncStatusUI();
    fillInvoiceConfigInputs();
    
    // Always default to the cloud tab when opening settings modal
    if (window.switchSettingsTab) {
        window.switchSettingsTab('cloud');
    }
    
    modal.classList.add('active');
}

function closeFirebaseModal() {
    document.getElementById('firebaseModalBackdrop').classList.remove('active');
}

// Global settings modal tab switching function
window.switchSettingsTab = function(tabName) {
    const cloudBtn = document.getElementById('settingsTabCloudBtn');
    const backupBtn = document.getElementById('settingsTabBackupBtn');
    const invoiceBtn = document.getElementById('settingsTabInvoiceBtn');
    const cloudTab = document.getElementById('settingsTabCloud');
    const backupTab = document.getElementById('settingsTabBackup');
    const invoiceTab = document.getElementById('settingsTabInvoice');

    if (cloudBtn) cloudBtn.classList.toggle('active', tabName === 'cloud');
    if (backupBtn) backupBtn.classList.toggle('active', tabName === 'backup');
    if (invoiceBtn) invoiceBtn.classList.toggle('active', tabName === 'invoice');

    if (cloudTab) cloudTab.style.display = tabName === 'cloud' ? 'block' : 'none';
    if (backupTab) backupTab.style.display = tabName === 'backup' ? 'block' : 'none';
    if (invoiceTab) invoiceTab.style.display = tabName === 'invoice' ? 'block' : 'none';
};

function parseFirebaseConfig(text) {
    text = text.trim();
    
    // 1. If it's already a valid JSON, parse it
    try {
        const obj = JSON.parse(text);
        if (obj && typeof obj === 'object' && obj.apiKey) {
            return obj;
        }
    } catch (e) {
        // Fallback to regex parser
    }

    // 2. Parse via Regex to support arbitrary JS object copied directly from Firebase console
    const keys = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId', 'measurementId'];
    const config = {};
    let found = false;

    keys.forEach(key => {
        const regex = new RegExp(`['"]?${key}['"]?\\s*:\\s*['"]([^'"]+)['"]`, 'i');
        const match = text.match(regex);
        if (match && match[1]) {
            config[key] = match[1].trim();
            found = true;
        }
    });

    if (found && config.apiKey && config.projectId) {
        return config;
    }

    throw new Error("올바른 Firebase 설정 형식이 아닙니다. apiKey 및 projectId 등을 포함해야 합니다.");
}

async function handleFirebaseConfigSubmit(e) {
    e.preventDefault();
    const configInput = document.getElementById('fbConfigJson').value.trim();
    const testResult = document.getElementById('firebaseConnectionTestResult');
    const saveBtn = document.getElementById('saveFirebaseConfigBtn');

    testResult.className = '';
    testResult.style.display = 'block';
    testResult.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 연결 테스트 중...';
    saveBtn.disabled = true;

    let config;
    try {
        config = parseFirebaseConfig(configInput);
        document.getElementById('fbConfigJson').value = JSON.stringify(config, null, 2);
    } catch (err) {
        testResult.className = 'error';
        testResult.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> 올바른 Firebase 설정 형식이 아닙니다. 자바스크립트 객체 또는 JSON을 복사했는지 확인해주세요.';
        saveBtn.disabled = false;
        return;
    }

    try {
        const testAppName = 'testApp-' + Date.now();
        const testApp = firebase.initializeApp(config, testAppName);
        const testDb = testApp.firestore();
        
        await testDb.collection('_connection_test_').limit(1).get();
        await testApp.delete();

        localStorage.setItem(FIREBASE_CONFIG_KEY, JSON.stringify(config));
        
        testResult.className = 'success';
        testResult.innerHTML = '<i class="fa-solid fa-circle-check"></i> 연결 성공! 클라우드 동기화를 시작합니다.';
        
        const hasLocalData = state.customers.length > 0 || state.inspections.length > 0;
        let migrationConfirmed = false;
        if (hasLocalData) {
            migrationConfirmed = confirm(
                '연결에 성공했습니다!\n\n현재 브라우저에 저장되어 있는 데이터(고객사 및 점검기록)를 클라우드로 이전하시겠습니까?\n(클라우드에 기존 데이터가 있다면 중복될 수 있습니다.)'
            );
        }

        initFirebase();

        if (migrationConfirmed) {
            testResult.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 데이터를 클라우드로 복사하는 중...';
            await migrateLocalDataToCloud();
            testResult.className = 'success';
            testResult.innerHTML = '<i class="fa-solid fa-circle-check"></i> 데이터 마이그레이션 완료!';
        }

        setTimeout(() => {
            closeFirebaseModal();
            refreshAllViews();
        }, 1500);

    } catch (err) {
        console.error("Firebase 연결 실패:", err);
        testResult.className = 'error';
        testResult.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> 연결 실패: ${err.message || err}`;
    } finally {
        saveBtn.disabled = false;
    }
}

async function migrateLocalDataToCloud() {
    if (!db) return;
    const batchSize = 100;
    
    for (let i = 0; i < state.customers.length; i += batchSize) {
        const batch = db.batch();
        const chunk = state.customers.slice(i, i + batchSize);
        chunk.forEach(cust => {
            const docRef = db.collection('customers').doc(cust.id);
            batch.set(docRef, cust);
        });
        await batch.commit();
    }

    for (let i = 0; i < state.inspections.length; i += batchSize) {
        const batch = db.batch();
        const chunk = state.inspections.slice(i, i + batchSize);
        chunk.forEach(insp => {
            const docRef = db.collection('inspections').doc(insp.id);
            batch.set(docRef, insp);
        });
        await batch.commit();
    }

    for (let i = 0; i < state.parts.length; i += batchSize) {
        const batch = db.batch();
        const chunk = state.parts.slice(i, i + batchSize);
        chunk.forEach(part => {
            const docRef = db.collection('parts').doc(part.id);
            batch.set(docRef, part);
        });
        await batch.commit();
    }
}

function clearFirebaseConfig() {
    if (!confirm('클라우드 동기화 설정을 해제하고 로컬 모드로 전환하시겠습니까?\n(클라우드 데이터는 보존되며, 로컬 저장소의 데이터를 이어서 사용합니다.)')) {
        return;
    }

    if (customersUnsubscribe) {
        customersUnsubscribe();
        customersUnsubscribe = null;
    }
    if (inspectionsUnsubscribe) {
        inspectionsUnsubscribe();
        inspectionsUnsubscribe = null;
    }
    if (partsUnsubscribe) {
        partsUnsubscribe();
        partsUnsubscribe = null;
    }
    if (settingsUnsubscribe) {
        settingsUnsubscribe();
        settingsUnsubscribe = null;
    }

    if (firebase.apps.length > 0) {
        firebase.apps.forEach(app => {
            app.delete().catch(err => console.error("Firebase 앱 삭제 실패:", err));
        });
    }

    localStorage.removeItem(FIREBASE_CONFIG_KEY);
    db = null;
    isCloudMode = false;

    loadData();
    updateSyncStatusUI();
    refreshAllViews();
    closeFirebaseModal();
    alert('클라우드 연동이 해제되었습니다. 로컬 모드로 전환합니다.');
}

// --- Image Compression & Viewer Helpers ---

function compressSerialImage(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = function(event) {
            const img = new Image();
            img.src = event.target.result;
            img.onload = function() {
                const canvas = document.createElement('canvas');
                const MAX_WIDTH = 600;
                let width = img.width;
                let height = img.height;
                
                if (width > MAX_WIDTH) {
                    height *= MAX_WIDTH / width;
                    width = MAX_WIDTH;
                }
                
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                
                // Compress to JPEG with 60% quality
                const dataUrl = canvas.toDataURL('image/jpeg', 0.6);
                resolve(dataUrl);
            };
            img.onerror = reject;
        };
        reader.onerror = reject;
    });
}

function compressImage(base64Str, maxWidth = 600, quality = 0.6) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.src = base64Str;
        img.onload = function() {
            const canvas = document.createElement('canvas');
            let width = img.width;
            let height = img.height;
            
            if (width > maxWidth) {
                height *= maxWidth / width;
                width = maxWidth;
            }
            
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);
            
            const dataUrl = canvas.toDataURL('image/jpeg', quality);
            resolve(dataUrl);
        };
        img.onerror = function(err) {
            reject(err);
        };
    });
}

function openImageViewer(base64) {
    const backdrop = document.getElementById('imageViewerBackdrop');
    const img = document.getElementById('viewerImage');
    img.src = base64;
    backdrop.classList.add('active');
}

function closeImageViewer() {
    const backdrop = document.getElementById('imageViewerBackdrop');
    const img = document.getElementById('viewerImage');
    backdrop.classList.remove('active');
    setTimeout(() => {
        img.src = '';
    }, 300);
}

// --- Logic & Helpers for Uninspected Customers modal (Triggered by Dashboard Progress card) ---
window.openUninspectedModal = function() {
    const modal = document.getElementById('uninspectedModalBackdrop');
    const container = document.getElementById('uninspectedListContainer');
    const countSpan = document.getElementById('uninspectedCount');
    
    container.innerHTML = '';
    
    // Get current year and month
    const currentMonthStr = getLocalDateString().substring(0, 7); // "YYYY-MM"
    
    // Filter target customers (isMonthlyInspection !== false)
    const targetCustomers = state.customers.filter(c => c.isMonthlyInspection !== false);
    
    // Get inspected customer IDs this month
    const thisMonthInsps = state.inspections.filter(i => i.date && typeof i.date === 'string' && i.date.startsWith(currentMonthStr));
    const inspectedIds = new Set(thisMonthInsps.map(i => i.customerId));
    
    // Filter uninspected customers
    const uninspected = targetCustomers.filter(c => !inspectedIds.has(c.id));
    
    // Sort by last inspection date ascending (oldest/never inspected first)
    const uninspectedWithDates = uninspected.map(cust => {
        const custInsps = state.inspections.filter(i => String(i.customerId) === String(cust.id));
        let lastInspectionDateStr = '기록 없음';
        let lastInspectionTime = 0; // Default to 0 for never inspected
        
        if (custInsps.length > 0) {
            const sortedInsps = [...custInsps].sort((a, b) => {
                const parsedA = a.date ? new Date(a.date).getTime() : 0;
                const parsedB = b.date ? new Date(b.date).getTime() : 0;
                const timeA = isNaN(parsedA) ? 0 : parsedA;
                const timeB = isNaN(parsedB) ? 0 : parsedB;
                return timeB - timeA;
            });
            if (sortedInsps[0] && sortedInsps[0].date) {
                lastInspectionDateStr = sortedInsps[0].date;
                const parsedTime = new Date(sortedInsps[0].date).getTime();
                lastInspectionTime = isNaN(parsedTime) ? 0 : parsedTime;
            }
        }
        
        return {
            cust,
            lastInspectionDateStr,
            lastInspectionTime
        };
    });

    uninspectedWithDates.sort((a, b) => {
        if (a.lastInspectionTime !== b.lastInspectionTime) {
            return a.lastInspectionTime - b.lastInspectionTime;
        }
        return a.cust.name.localeCompare(b.cust.name);
    });
    
    countSpan.textContent = uninspectedWithDates.length;
    
    if (uninspectedWithDates.length === 0) {
        container.innerHTML = '<p style="color: var(--text-secondary); text-align: center; margin-top: 2rem;">이번 달 점검 대상 업체의 점검이 모두 완료되었습니다! 🎉</p>';
    } else {
        uninspectedWithDates.forEach(({ cust, lastInspectionDateStr }) => {
            let copierModelStr = '-';
            if (cust.devices && cust.devices.length > 0) {
                const firstDev = cust.devices[0];
                copierModelStr = firstDev.model || '미지정';
                if (cust.devices.length > 1) {
                    copierModelStr += ` 외 ${cust.devices.length - 1}대`;
                }
            } else if (cust.copierModel) {
                copierModelStr = cust.copierModel;
            }

            const card = document.createElement('div');
            card.style.display = 'flex';
            card.style.justifyContent = 'space-between';
            card.style.alignItems = 'center';
            card.style.padding = '0.85rem 1rem';
            card.style.background = 'rgba(255, 255, 255, 0.02)';
            card.style.border = '1px solid var(--border-color)';
            card.style.borderRadius = 'var(--radius-md)';
            card.style.gap = '1rem';
            
            card.innerHTML = `
                <div style="display:flex; flex-direction:column; gap:0.25rem;">
                    <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                        <span style="font-weight:600; font-size:0.95rem; color:var(--primary); cursor:pointer;" onclick="closeUninspectedModal(); openDetailModal('${cust.id}')" title="클릭하여 점검 이력 보기">${cust.name}</span>
                        <span style="font-size:0.7rem; color:var(--text-muted); font-weight:normal; background:rgba(255,255,255,0.06); padding:0.1rem 0.35rem; border-radius:4px; border:1px solid rgba(255,255,255,0.1);">
                            지난 점검일: ${lastInspectionDateStr}
                        </span>
                    </div>
                    <span style="font-size:0.8rem; color:var(--text-secondary);">${copierModelStr} | ${cust.location || '위치 미지정'}</span>
                    ${cust.contact ? `<span style="font-size:0.75rem; color:var(--text-muted);"><i class="fa-solid fa-phone" style="margin-right:0.25rem;"></i>${cust.contact}</span>` : ''}
                </div>
                <button type="button" class="btn btn-primary" style="padding:0.4rem 0.75rem; font-size:0.8rem; border-radius:6px; flex-shrink:0; cursor:pointer;" onclick="registerInspectionForCustomer('${cust.id}')">
                    <i class="fa-solid fa-file-signature"></i> 점검
                </button>
            `;
            container.appendChild(card);
        });
    }
    
    modal.classList.add('active');
};

window.closeUninspectedModal = function() {
    document.getElementById('uninspectedModalBackdrop').classList.remove('active');
};

window.registerInspectionForCustomer = function(customerId) {
    window.closeUninspectedModal();
    openInspectionModal(null, customerId);
};

// --- Monthly Report Generation & Export PDF ---

function adjustReportScale() {
    const container = document.querySelector('.report-paper-container');
    const paper = document.getElementById('reportPrintArea');
    if (!container || !paper) return;
    
    // Skip scaling adjustments while exporting PDF
    if (container.classList.contains('report-exporting')) return;
    
    const containerWidth = container.offsetWidth;
    const targetWidth = 820; // Original width of report-paper
    const availableWidth = containerWidth - 16; // 8px margin on each side
    
    if (availableWidth < targetWidth && availableWidth > 100) {
        const scaleVal = availableWidth / targetWidth;
        paper.style.transform = `scale(${scaleVal})`;
        
        // Scale reduces visual size but does not change layout box flow.
        // We must calculate original height and scale it to prevent giant blank space under the paper.
        const paperHeight = paper.scrollHeight;
        container.style.height = (paperHeight * scaleVal + 32) + 'px';
    } else {
        paper.style.transform = 'none';
        container.style.height = 'auto';
    }
}

function generateMonthlyReport() {
    try {
        const selectedMonth = document.getElementById('reportMonthFilter').value;
        const printArea = document.getElementById('reportPrintArea');
    
    if (!selectedMonth) {
        alert('대상 월을 선택해 주세요.');
        return;
    }

    // Filter inspections for the selected month
    const filteredInsps = state.inspections.filter(i => i.date && typeof i.date === 'string' && i.date.startsWith(selectedMonth));
    
    if (filteredInsps.length === 0) {
        printArea.innerHTML = `
            <div class="report-placeholder">
                <i class="fa-solid fa-triangle-exclamation" style="font-size: 3rem; margin-bottom: 1rem; color: var(--warning);"></i>
                <p>선택하신 월(${selectedMonth})에 등록된 점검 기록이 없습니다.</p>
            </div>
        `;
        
        // Reset scale style
        const container = document.querySelector('.report-paper-container');
        if (container) {
            container.style.height = 'auto';
            printArea.style.transform = 'none';
        }
        return;
    }

    // Sort inspections chronologically by date safely
    filteredInsps.sort((a, b) => {
        const timeA = a.date ? new Date(a.date).getTime() : 0;
        const timeB = b.date ? new Date(b.date).getTime() : 0;
        if (timeA !== timeB) return timeA - timeB;
        return (a.id || '').localeCompare(b.id || '');
    });

    // Calculate metrics
    const totalCustomers = state.customers.filter(c => c.isMonthlyInspection !== false).length;
    const inspectedCount = filteredInsps.length;
    const progressRate = totalCustomers > 0 ? Math.round((inspectedCount / totalCustomers) * 100) : 0;
    
    const totalBwUsage = filteredInsps.reduce((sum, i) => sum + i.bwUsage, 0);
    const totalColorUsage = filteredInsps.reduce((sum, i) => sum + i.colorUsage, 0);
    
    // Calculate total excesses and parts costs
    let totalBwOver = 0;
    let totalColorOver = 0;
    let totalPartCost = 0;

    filteredInsps.forEach(insp => {
        const cust = state.customers.find(c => String(c.id) === String(insp.customerId));
        if (cust && cust.devices) {
            const dev = cust.devices.find(d => String(d.id) === String(insp.deviceId)) || cust.devices[0];
            if (dev) {
                const bwOver = Math.max(0, Number(insp.bwUsage || 0) - Number(dev.contractBw || 0));
                const colorOver = Math.max(0, Number(insp.colorUsage || 0) - Number(dev.contractColor || 0));
                totalBwOver += bwOver;
                totalColorOver += colorOver;
            }
        }
        
        if (insp.parts && Array.isArray(insp.parts)) {
            insp.parts.forEach(p => {
                totalPartCost += (Number(p.price || 0) * Number(p.quantity || 0));
            });
        }
    });

    // Group inspections by customer
    const groupedInspections = {};
    filteredInsps.forEach(insp => {
        if (!groupedInspections[insp.customerId]) {
            groupedInspections[insp.customerId] = [];
        }
        groupedInspections[insp.customerId].push(insp);
    });

    // Formatting date strings
    const reportYear = selectedMonth.split('-')[0];
    const reportMonth = selectedMonth.split('-')[1];
    const today = getLocalDateString();

    // Build Report Content HTML
    let tableRowsHtml = '';
    
    // Calculate customer billing info in advance (고객사 총금액 계산)
    const customerBillingMap = {};
    const uniqueCustomerIds = [...new Set(filteredInsps.map(i => i.customerId))];
    uniqueCustomerIds.forEach(customerId => {
        const cust = state.customers.find(c => String(c.id) === String(customerId));
        const custInsps = filteredInsps.filter(i => String(i.customerId) === String(customerId));
        const vatEnabled = cust ? cust.vatEnabled !== false : true;
        
        let totalBwOver = 0;
        let totalColorOver = 0;
        let partsTotal = 0;
        let billingSubtotal = 0;
        let totalDiscount = 0;
        
        // Group inspections by device for this customer
        const deviceUsages = {};
        custInsps.forEach(insp => {
            const devId = String(insp.deviceId);
            if (!deviceUsages[devId]) {
                deviceUsages[devId] = { bw: 0, color: 0 };
            }
            deviceUsages[devId].bw += Number(insp.bwUsage || 0);
            deviceUsages[devId].color += Number(insp.colorUsage || 0);
            
            if (insp.parts && Array.isArray(insp.parts)) {
                partsTotal += insp.parts.reduce((sum, p) => sum + (Number(p.price || 0) * Number(p.quantity || 0)), 0);
            }
            totalDiscount += Number(insp.discountAmount || 0);
        });
        
        if (cust && cust.devices && cust.devices.length > 0) {
            cust.devices.forEach(dev => {
                // 1. Base rent
                const price = Number(dev.price || 0);
                if (price > 0) {
                    billingSubtotal += price;
                }
                
                // 2. Overages
                const usage = deviceUsages[String(dev.id)] || { bw: 0, color: 0 };
                const bwOver = Math.max(0, usage.bw - Number(dev.contractBw || 0));
                const colorOver = Math.max(0, usage.color - Number(dev.contractColor || 0));
                const overBwPrice = Number(dev.overBwPrice || 0);
                const overColorPrice = Number(dev.overColorPrice || 0);
                
                totalBwOver += bwOver;
                totalColorOver += colorOver;
                
                if (bwOver > 0 && overBwPrice > 0) {
                    billingSubtotal += bwOver * overBwPrice;
                }
                if (colorOver > 0 && overColorPrice > 0) {
                    billingSubtotal += colorOver * overColorPrice;
                }
            });
        }
        
        billingSubtotal += partsTotal;
        billingSubtotal = Math.max(0, billingSubtotal - totalDiscount);
        const billingVat = vatEnabled ? Math.floor(billingSubtotal * 0.1) : 0;
        let billingTotal = billingSubtotal + billingVat;
        billingTotal = Math.floor(billingTotal / 100) * 100;
        
        customerBillingMap[customerId] = {
            totalBwOver,
            totalColorOver,
            billingTotal,
            vatEnabled,
            totalDiscount
        };
    });

    let grandTotalBilling = 0;
    Object.values(customerBillingMap).forEach(info => {
        grandTotalBilling += Number(info.billingTotal || 0);
    });

    let totalDiscountSum = 0;
    filteredInsps.forEach(insp => {
        totalDiscountSum += Number(insp.discountAmount || 0);
    });

    // Render each inspection as an independent row sorted by date
    filteredInsps.forEach((insp, idx) => {
        const customerId = insp.customerId;
        const cust = state.customers.find(c => String(c.id) === String(customerId));
        const customerName = cust ? cust.name : '알 수 없음';
        const billingInfo = customerBillingMap[customerId] || { billingTotal: 0, vatEnabled: true, totalBwOver: 0, totalColorOver: 0, totalDiscount: 0 };
        const custInsps = filteredInsps.filter(i => String(i.customerId) === String(customerId));
        
        const dev = cust && cust.devices ? cust.devices.find(d => String(d.id) === String(insp.deviceId)) : null;
        const model = dev ? `${dev.name} (${dev.model})` : '-';
        
        let partsText = '-';
        if (insp.parts && Array.isArray(insp.parts) && insp.parts.length > 0) {
            partsText = insp.parts.map(p => `${p.name} x${p.quantity}<br>(₩${(Number(p.price || 0) * Number(p.quantity || 0)).toLocaleString()})`).join('<br>');
        }
        
        const bwCounterVal = Number(insp.bwCounter) || 0;
        const bwUsageVal = Number(insp.bwUsage) || 0;
        const colorCounterVal = Number(insp.colorCounter) || 0;
        const colorUsageVal = Number(insp.colorUsage) || 0;
        
        const bwOverBadge = billingInfo.totalBwOver > 0 ? `<div style="margin-top:0.25rem;"><span class="paper-badge paper-badge-danger">+${billingInfo.totalBwOver.toLocaleString()}(흑백)</span></div>` : '';
        const colorOverBadge = billingInfo.totalColorOver > 0 ? `<div style="margin-top:0.25rem;"><span class="paper-badge paper-badge-danger">+${billingInfo.totalColorOver.toLocaleString()}(컬러)</span></div>` : '';
        const discountVal = Number(insp.discountAmount) || 0;
        const discountBadge = discountVal > 0 ? `<div style="margin-top:0.25rem;"><span class="paper-badge" style="background:#fee2e2; color:#ef4444; border:1px solid #fca5a5; font-size:0.6rem; padding: 0.1rem 0.25rem; font-weight:600; border-radius:3px; display:inline-block;">D/C -₩${discountVal.toLocaleString()}</span></div>` : '';

        tableRowsHtml += `
            <tr>
                <td class="center">${idx + 1}</td>
                <td class="center" style="font-size:0.68rem; letter-spacing:-0.5px;">${insp.date || '-'}</td>
                <td style="font-weight:600; font-size:0.75rem; word-break:break-all;">${customerName}</td>
                <td class="center" style="font-size:0.68rem; color:#475569;">${model}</td>
                <td class="right" style="line-height:1.25;">
                    <div style="font-weight:600;">${bwCounterVal.toLocaleString()}</div>
                    <div style="font-size:0.65rem; color:#22c55e; display:flex; align-items:center; justify-content:flex-end; gap:0.15rem; margin-top:0.1rem;">
                        <span>+${bwUsageVal.toLocaleString()}</span>
                    </div>
                </td>
                <td class="right" style="line-height:1.25;">
                    <div style="font-weight:600;">${colorCounterVal.toLocaleString()}</div>
                    <div style="font-size:0.65rem; color:#a855f7; display:flex; align-items:center; justify-content:flex-end; gap:0.15rem; margin-top:0.1rem;">
                        <span>+${colorUsageVal.toLocaleString()}</span>
                    </div>
                </td>
                <td style="font-size:0.65rem; line-height:1.2; word-break:break-all;">${partsText}</td>
                <td class="right">
                    <div style="font-weight:600; color:#0f172a;">₩${billingInfo.billingTotal.toLocaleString()}</div>
                    <div style="font-size:0.65rem; color:var(--text-secondary); margin-top:0.1rem;">${billingInfo.vatEnabled ? '(VAT포함)' : '(VAT면세)'}${custInsps.length > 1 ? ' (고객사합산)' : ''}</div>
                    ${bwOverBadge}
                    ${colorOverBadge}
                    ${discountBadge}
                </td>
                <td class="center">
                    <button class="btn-icon btn-secondary" onclick="openInvoiceModal('${customerId}', '${selectedMonth}')" title="거래명세서 발급" style="padding: 0.3rem 0.5rem; font-size: 0.75rem; border-radius: 4px; border: 1px solid #cbd5e1; background: #fff; color: #334155; font-weight:600;">
                        <i class="fa-solid fa-file-invoice-dollar" style="color:#10b981;"></i> 발급
                    </button>
                </td>
            </tr>
        `;
    });

    const reportHtml = `
        <div class="report-header-section">
            <h1>복사기 정기점검 및 사용량 보고서</h1>
            <div style="font-size: 1.15rem; font-weight: 600; color: #1e293b; margin-top: 0.5rem;">
                - ${reportYear}년 ${reportMonth}월분 전체 사용 결과 보고 -
            </div>
            <div class="report-meta-info">
                <span>보고서 생성일: ${today}</span>
                <span style="font-weight: 600;">점검 책임 업체: SmartCounter 관리부</span>
            </div>
        </div>

        <div class="report-section-title">
            <span><i class="fa-solid fa-chart-column"></i> 월간 점검 요약 지표</span>
        </div>
        <div class="report-summary-grid">
            <div class="report-summary-card">
                <h4>점검 진행 현황</h4>
                <div class="value">${inspectedCount} / ${totalCustomers} 개소</div>
                <div class="sub-value">정기점검 진행률 ${progressRate}%</div>
            </div>
            <div class="report-summary-card">
                <h4>총 복사 사용량</h4>
                <div class="value" style="font-size:1.05rem; line-height:1.3;">
                    흑백: ${totalBwUsage.toLocaleString()}매<br>
                    컬러: ${totalColorUsage.toLocaleString()}매
                </div>
            </div>
            <div class="report-summary-card">
                <h4>계약 초과 사용량</h4>
                <div class="value" style="font-size:1.05rem; line-height:1.3; color:#ef4444;">
                    흑백: +${totalBwOver.toLocaleString()}매<br>
                    컬러: +${totalColorOver.toLocaleString()}매
                </div>
            </div>
            <div class="report-summary-card">
                <h4>월간 청구 금액</h4>
                <div class="value" style="color:#2563eb; font-size:1.1rem;">₩${grandTotalBilling.toLocaleString()}</div>
                <div class="sub-value">당월 청구 금액 합계</div>
            </div>
        </div>

        <div class="report-section-title">
            <span><i class="fa-solid fa-list-check"></i> 고객사별 점검 및 복사기 사용 상세 내역</span>
            <span style="font-size:0.75rem; color:#64748b; font-weight:normal;">* 사용량은 직전 점검 카운터 기준 차이값입니다.</span>
        </div>
        <div class="report-table-wrapper">
            <table class="report-table">
                <thead>
                    <tr>
                        <th style="width: 30px;">순번</th>
                        <th style="width: 75px;">점검일</th>
                        <th style="width: 125px;">고객사명</th>
                        <th style="width: 70px;">기기 모델</th>
                        <th style="width: 120px;">흑백 카운터 / 사용량</th>
                        <th style="width: 120px;">컬러 카운터 / 사용량</th>
                        <th style="width: 130px;">교체 부품</th>
                        <th style="width: 95px;">고객사 총금액</th>
                        <th style="width: 80px;">명세서</th>
                    </tr>
                </thead>
                <tbody>
                    ${tableRowsHtml}
                </tbody>
                <tfoot>
                    <tr style="background: #f8fafc; font-weight: bold; border-top: 2px solid #cbd5e1;">
                        <td colspan="4" style="text-align: center;">합계</td>
                        <td class="right" style="color: #22c55e;">+${totalBwUsage.toLocaleString()} 매</td>
                        <td class="right" style="color: #a855f7;">+${totalColorUsage.toLocaleString()} 매</td>
                        <td class="right" style="color: #ef4444; font-size: 0.7rem; font-weight: bold; vertical-align: middle;">
                            ${totalDiscountSum > 0 ? `총 D/C: -₩${totalDiscountSum.toLocaleString()}` : ''}
                        </td>
                        <td class="right" style="color: #0f172a; font-size: 0.85rem; line-height: 1.3;">
                            <div>₩${grandTotalBilling.toLocaleString()}</div>
                            <div style="font-size:0.65rem; color:#64748b; font-weight:normal; margin-top:0.15rem;">(D/C 및 VAT 반영)</div>
                        </td>
                        <td></td>
                    </tr>
                </tfoot>
            </table>
        </div>

        <div class="report-signature-section">
            <div style="font-weight: 700; font-size: 0.85rem; color:#0f172a; margin-bottom: 0.5rem; line-height:1.4;">
                위와 같이 ${reportYear}년 ${reportMonth}월 정기 점검 사용 카운터 및 소모 부품 내역을 보고하며, 해당 내용을 상호 확인합니다.
            </div>
            <table class="report-signature-table">
                <tr>
                    <td>
                        <div style="font-weight:700; margin-bottom:0.75rem;">보고자 (점검 수탁인)</div>
                        <div class="signature-box">SmartCounter 점검원 (서명/인)</div>
                    </td>
                    <td>
                        <div style="font-weight:700; margin-bottom:0.75rem;">확인자 (관리 위탁인)</div>
                        <div class="signature-box">고객사 관리 담당자 (서명/인)</div>
                    </td>
                </tr>
            </table>
        </div>
    `;

    printArea.innerHTML = reportHtml;
    
    // Recalculate scaling for current screen width
    setTimeout(adjustReportScale, 20);
    } catch (error) {
        console.error("월간 리포트 생성 중 오류 발생:", error);
        alert("월간 리포트 생성 중 오류가 발생했습니다: " + error.message);
    }
}

function isMobileDevice() {
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) 
        || (navigator.maxTouchPoints && navigator.maxTouchPoints > 2) 
        || window.innerWidth <= 768;
}

function isInAppBrowser() {
    const ua = navigator.userAgent.toLowerCase();
    return ua.indexOf('kakaotalk') > -1 || ua.indexOf('line') > -1 || ua.indexOf('instagram') > -1 || ua.indexOf('fb') > -1;
}



// ==========================================
// INVOICE LOGIC
// ==========================================

let currentInvoiceData = null;

function numToKoreanStr(num) {
    const hanA = ["", "일", "이", "삼", "사", "오", "육", "칠", "팔", "구"];
    const danA = ["", "십", "백", "천"];
    let result = "";
    const str = String(Math.floor(num));
    let groupStr = "";
    
    for (let i = 0; i < str.length; i++) {
        const digit = parseInt(str[i], 10);
        const dan = (str.length - 1 - i) % 4;
        
        if (digit !== 0) {
            groupStr += hanA[digit] + danA[dan];
        }
        
        if (dan === 0) {
            if (groupStr !== "") {
                const unit = ["", "만", "억", "조", "경"][Math.floor((str.length - 1 - i) / 4)];
                result += groupStr + unit;
            }
            groupStr = "";
        }
    }
    return result || "영";
}

function openInvoiceModal(customerId, month, deviceId = null) {
    const cust = state.customers.find(c => String(c.id) === String(customerId));
    if (!cust) return;

    // Default to today if month isn't fully given or is just for current context
    const insps = state.inspections.filter(i => {
        const matchesCustomer = String(i.customerId) === String(customerId);
        const matchesMonth = i.date && typeof i.date === 'string' && i.date.startsWith(month);
        const matchesDevice = deviceId ? String(i.deviceId) === String(deviceId) : true;
        return matchesCustomer && matchesMonth && matchesDevice;
    });
    if (insps.length === 0) return;

    currentInvoiceData = { insps, cust, month, deviceId };

    const issueDateStr = getLocalDateString();
    const issueDateArr = issueDateStr.split('-');
    const issueDateFormatted = `${issueDateArr[0]}년 ${issueDateArr[1]}월 ${issueDateArr[2]}일`;

    const vatEnabled = cust.vatEnabled !== false;

    let html = '';
    let subTotal = 0;

    // Group inspections by device
    const deviceUsages = {};
    insps.forEach(insp => {
        if (!deviceUsages[insp.deviceId]) {
            deviceUsages[insp.deviceId] = { bw: 0, color: 0, parts: [] };
        }
        deviceUsages[insp.deviceId].bw += insp.bwUsage;
        deviceUsages[insp.deviceId].color += insp.colorUsage;
        if (insp.parts && Array.isArray(insp.parts)) {
            deviceUsages[insp.deviceId].parts.push(...insp.parts);
        }
    });

    if (cust.devices && cust.devices.length > 0) {
        cust.devices.forEach(dev => {
            // 특정 기기만 청구할 때 다른 기기는 스킵
            if (deviceId && String(dev.id) !== String(deviceId)) return;
            // 1. Base rent
            const price = dev.price || 0;
            if (price > 0) {
                const vatAmt = vatEnabled ? Math.floor(price * 0.1) : 0;
                html += `
                    <tr>
                        <td class="text-left">${dev.name} 임대료</td>
                        <td>식</td>
                        <td>1</td>
                        <td class="text-right">${price.toLocaleString()}</td>
                        <td class="text-right">${price.toLocaleString()}</td>
                        <td class="text-right">${vatAmt.toLocaleString()}</td>
                    </tr>
                `;
                subTotal += price;
            }

            // 2. Overages
            const usage = deviceUsages[dev.id] || { bw: 0, color: 0 };
            const bwOver = Math.max(0, usage.bw - (dev.contractBw || 0));
            const colorOver = Math.max(0, usage.color - (dev.contractColor || 0));
            const overBwPrice = dev.overBwPrice || 0;
            const overColorPrice = dev.overColorPrice || 0;

            if (bwOver > 0 && overBwPrice > 0) {
                const amt = bwOver * overBwPrice;
                const vatAmt = vatEnabled ? Math.floor(amt * 0.1) : 0;
                html += `
                    <tr>
                        <td class="text-left">${dev.name} 흑백 초과</td>
                        <td>매</td>
                        <td>${bwOver.toLocaleString()}</td>
                        <td class="text-right">${overBwPrice.toLocaleString()}</td>
                        <td class="text-right">${amt.toLocaleString()}</td>
                        <td class="text-right">${vatAmt.toLocaleString()}</td>
                    </tr>
                `;
                subTotal += amt;
            }

            if (colorOver > 0 && overColorPrice > 0) {
                const amt = colorOver * overColorPrice;
                const vatAmt = vatEnabled ? Math.floor(amt * 0.1) : 0;
                html += `
                    <tr>
                        <td class="text-left">${dev.name} 컬러 초과</td>
                        <td>매</td>
                        <td>${colorOver.toLocaleString()}</td>
                        <td class="text-right">${overColorPrice.toLocaleString()}</td>
                        <td class="text-right">${amt.toLocaleString()}</td>
                        <td class="text-right">${vatAmt.toLocaleString()}</td>
                    </tr>
                `;
                subTotal += amt;
            }
        });
    }

    // 3. Parts
    insps.forEach(insp => {
        if (insp.parts && Array.isArray(insp.parts) && insp.parts.length > 0) {
            insp.parts.forEach(p => {
                const amt = p.price * p.quantity;
                const vatAmt = vatEnabled ? Math.floor(amt * 0.1) : 0;
                html += `
                    <tr>
                        <td class="text-left">${p.name}</td>
                        <td>개</td>
                        <td>${p.quantity.toLocaleString()}</td>
                        <td class="text-right">${p.price.toLocaleString()}</td>
                        <td class="text-right">${amt.toLocaleString()}</td>
                        <td class="text-right">${vatAmt.toLocaleString()}</td>
                    </tr>
                `;
                subTotal += amt;
            });
        }
    });

    // 4. Discount (D/C)
    let totalDiscount = 0;
    insps.forEach(insp => {
        const disc = Number(insp.discountAmount || 0);
        if (disc > 0) {
            const vatAmt = vatEnabled ? Math.floor(disc * 0.1) : 0;
            html += `
                <tr style="color: #dc2626; font-weight: 500;">
                    <td class="text-left">[할인] 추가요금 D/C</td>
                    <td>식</td>
                    <td>1</td>
                    <td class="text-right">-${disc.toLocaleString()}</td>
                    <td class="text-right">-${disc.toLocaleString()}</td>
                    <td class="text-right">-${vatAmt.toLocaleString()}</td>
                </tr>
            `;
            totalDiscount += disc;
        }
    });
    subTotal = Math.max(0, subTotal - totalDiscount);

    // Fill empty rows to make it look like a standard receipt (8 rows)
    const rowCount = (html.match(/<tr/g) || []).length;
    for (let i = rowCount; i < 8; i++) {
        html += `<tr><td></td><td></td><td></td><td></td><td></td><td></td></tr>`;
    }

    const vat = vatEnabled ? Math.floor(subTotal * 0.1) : 0;
    let total = subTotal + vat;
    total = Math.floor(total / 100) * 100;

    // Counter table at the bottom
    let counterHtml = `
        <div class="ti-counter-title"><i class="fa-solid fa-list-ol"></i> 당월 기기 카운터 내역</div>
        <table class="ti-counter-table">
            <tr>
                <th>기기명</th>
                <th>점검일</th>
                <th>흑백 카운터</th>
                <th>흑백 사용량</th>
                <th>컬러 카운터</th>
                <th>컬러 사용량</th>
            </tr>
    `;
    insps.forEach(insp => {
        const dev = cust.devices ? cust.devices.find(d => String(d.id) === String(insp.deviceId)) : null;
        const devName = dev ? dev.name : '-';
        counterHtml += `
            <tr>
                <td>${devName}</td>
                <td>${insp.date}</td>
                <td>${insp.bwCounter.toLocaleString()}</td>
                <td>+${insp.bwUsage.toLocaleString()}</td>
                <td>${insp.colorCounter.toLocaleString()}</td>
                <td>+${insp.colorUsage.toLocaleString()}</td>
            </tr>
        `;
    });
    counterHtml += `</table>`;
    
    const data = {
        issueDate: issueDateFormatted,
        customerName: cust.name,
        itemsBody: html,
        totalAmountText: `${numToKoreanStr(total)}원`,
        totalAmountNum: `${total.toLocaleString()}`,
        counterArea: counterHtml
    };
    renderInvoiceTemplate(document.getElementById('invoicePrintArea'), data);

    // Setup events
    document.getElementById('invPrintBtn').onclick = () => {
        if (isInAppBrowser()) {
            alert('카카오톡/네이버 등 모바일 인앱 브라우저에서는 PDF 인쇄 기능이 제한될 수 있습니다.\n외부 브라우저(Safari, Chrome 등)를 통해 접속하시거나 "이미지 다운로드" 기능을 이용해 주세요.');
        }
        document.body.classList.add('print-invoice');
        const cleanupPrint = () => {
            document.body.classList.remove('print-invoice');
            window.removeEventListener('afterprint', cleanupPrint);
        };
        window.addEventListener('afterprint', cleanupPrint);
        setTimeout(() => {
            window.print();
            setTimeout(cleanupPrint, 3000); // afterprint 미발생 브라우저 백업
        }, 50);
    };

    document.getElementById('invImageBtn').onclick = () => {
        downloadInvoiceImage();
    };

    document.getElementById('invEmailBtn').onclick = () => {
        downloadInvoiceImage();
        setTimeout(() => {
            sendInvoiceEmail(cust.name, month, total);
        }, 800);
    };

    document.getElementById('invoiceModalBackdrop').classList.add('active');
}

function closeInvoiceModal() {
    document.getElementById('invoiceModalBackdrop').classList.remove('active');
}

// 모바일 기기 판단 유틸
function isMobileDevice() {
    return /Mobi|Android|iPhone|iPad|iPod|Windows Phone/i.test(navigator.userAgent);
}

// 인앱 브라우저 판단 유틸
function isInAppBrowser() {
    const ua = navigator.userAgent.toLowerCase();
    return (ua.indexOf('kakao') > -1 || ua.indexOf('naver') > -1 || ua.indexOf('line') > -1 || ua.indexOf('fb') > -1 || ua.indexOf('instagram') > -1);
}

window.closeMobileImageModal = function() {
    const modal = document.getElementById('mobileImageModalBackdrop');
    if (modal) modal.classList.remove('active');
};

function downloadInvoiceImage() {
    const element = document.getElementById('invoicePrintArea');
    if (!element) return;

    // 모바일 렌더링 시 너비를 800px로 일치시켜 html2canvas가 찌그러진 뷰포트 크기로 렌더링하는 것을 방지
    const opt = {
        scale: 2,
        useCORS: true,
        letterRendering: true,
        backgroundColor: '#ffffff',
        width: 800,
        windowWidth: 800
    };

    // Show loading overlay
    const overlay = document.getElementById('imageLoadingOverlay');
    if (overlay) overlay.style.display = 'flex';

    if (typeof html2canvas === 'undefined') {
        const script = document.createElement('script');
        script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
        script.onload = () => execDownloadInvoice(element, opt, overlay);
        document.head.appendChild(script);
    } else {
        execDownloadInvoice(element, opt, overlay);
    }
}

function execDownloadInvoice(element, opt, overlay) {
    html2canvas(element, opt).then(canvas => {
        if (overlay) overlay.style.display = 'none';

        const custName = currentInvoiceData ? currentInvoiceData.cust.name : '고객사';
        let monthStr = '00';
        if (currentInvoiceData) {
            if (currentInvoiceData.month) {
                const parts = currentInvoiceData.month.split('-');
                monthStr = parts[1] || parts[0];
            } else if (currentInvoiceData.insp && currentInvoiceData.insp.date) {
                const parts = currentInvoiceData.insp.date.split('-');
                monthStr = parts[1] || '00';
            }
        }

        let deviceSuffix = '';
        if (currentInvoiceData && currentInvoiceData.deviceId) {
            const dev = currentInvoiceData.cust.devices ? currentInvoiceData.cust.devices.find(d => String(d.id) === String(currentInvoiceData.deviceId)) : null;
            if (dev) {
                deviceSuffix = `_${dev.name}`;
            }
        }

        const dataUrl = canvas.toDataURL('image/jpeg', 0.95);

        // 모바일 기기이거나 인앱 브라우저인 경우 다운로드(a tag click) 대신 저장 안내 모달 띄우기
        if (isMobileDevice() || isInAppBrowser()) {
            const mobileModal = document.getElementById('mobileImageModalBackdrop');
            const mobileImg = document.getElementById('mobileInvoiceImg');
            if (mobileModal && mobileImg) {
                mobileImg.src = dataUrl;
                mobileModal.classList.add('active');
            } else {
                // 모달이 없을 경우 새 창으로 대체
                const newWindow = window.open();
                if (newWindow) {
                    newWindow.document.write(`<img src="${dataUrl}" style="width:100%; height:auto;" alt="거래명세서 이미지"><p style="text-align:center; font-size:1.2rem; font-weight:bold; margin-top:20px;">이미지를 길게 누르면 기기에 저장하실 수 있습니다.</p>`);
                } else {
                    alert('새 창 차단을 해제해 주시거나 PC 환경에서 다운로드 해주세요.');
                }
            }
        } else {
            const link = document.createElement('a');
            link.download = `거래명세서_${custName}${deviceSuffix}_${monthStr}월.jpg`;
            link.href = dataUrl;
            link.click();
        }
    }).catch(err => {
        console.error("명세서 이미지 다운로드 에러:", err);
        alert("이미지 생성을 실패했습니다. 인쇄 기능을 사용해주세요.");
        if (overlay) overlay.style.display = 'none';
    });
}

function sendInvoiceEmail(customerName, month, totalAmt) {
    // month가 YYYY-MM 형태일 수도 있으므로 split 가드
    let monthVal = month || '00';
    if (monthVal && typeof monthVal === 'string' && monthVal.includes('-')) {
        monthVal = monthVal.split('-')[1];
    }
    
    if (isInAppBrowser()) {
        alert('카카오톡/네이버 등 모바일 인앱 브라우저에서는 이메일 연동이 보안상 차단될 수 있습니다.\n화면 우측 상단의 메뉴를 눌러 "다른 브라우저(Chrome, Safari 등)로 열기"를 하신 후 재시도하시거나, 이미지를 저장하여 직접 전송해주세요.');
    }

    let deviceSuffix = '';
    if (currentInvoiceData && currentInvoiceData.deviceId) {
        const dev = currentInvoiceData.cust.devices ? currentInvoiceData.cust.devices.find(d => String(d.id) === String(currentInvoiceData.deviceId)) : null;
        if (dev) {
            deviceSuffix = ` (${dev.name})`;
        }
    }

    const subject = encodeURIComponent(`[SmartCounter] ${customerName}${deviceSuffix} ${monthVal}월분 복사기 유지보수 및 청구 내역`);
    const body = encodeURIComponent(`안녕하세요, ${customerName} 담당자님.\n\n${monthVal}월분 복사기 정기점검 및 유지보수 청구 내역(거래명세서)을 안내해 드립니다.\n청구 금액: ${totalAmt.toLocaleString()}원\n\n상세 내역은 첨부해 드린 거래명세서 파일을 참고해 주시기 바랍니다.\n\n감사합니다.\nSmartCounter 관리부 드림.`);
    
    // Gmail 웹 작성 페이지 열기 (새 탭)
    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&su=${subject}&body=${body}`;
    window.open(gmailUrl, '_blank');
    
    alert('구글 Gmail 작성 창이 새 탭(창)으로 열립니다.\n\n[파일 첨부 안내]\n보안 정책상 메일에 파일이 자동으로 첨부되지는 않으므로, 방금 자동 다운로드(저장)된 거래명세서 이미지 파일을 새로 열린 Gmail 창에 마우스로 끌어다 놓거나(드래그) 첨부 버튼을 눌러 직접 첨부해 주세요!');
}

// --- Manual Invoice Logic ---

window.calculateManualRowAmount = function(rowId) {
    const row = document.getElementById(rowId);
    if (!row) return;
    const qtyInput = row.querySelector('.item-qty');
    const priceInput = row.querySelector('.item-price');
    const amountInput = row.querySelector('.item-amount');
    if (qtyInput && priceInput && amountInput) {
        const qty = parseInt(qtyInput.value, 10) || 0;
        const price = parseInt(priceInput.value, 10) || 0;
        amountInput.value = (qty * price).toLocaleString();
    }
};

window.addManualInvoiceItemRow = function(date = '', name = '', unit = '개', qty = 1, price = 0, note = '') {
    const tbody = document.getElementById('manualInvoiceItemsTbody');
    if (!tbody) return;

    const rowId = 'manual-row-' + Date.now() + Math.random().toString(36).substring(2, 7);
    const tr = document.createElement('tr');
    tr.id = rowId;
    tr.innerHTML = `
        <td style="padding: 0.4rem 0.2rem;"><input type="number" class="form-control item-date" min="1" max="31" value="${date}" placeholder="일" required style="padding: 0.35rem 0.5rem; text-align:center;"></td>
        <td style="padding: 0.4rem 0.2rem;"><input type="text" class="form-control item-name" value="${name}" placeholder="예: 잉크 납품, A4 용지 등" required style="padding: 0.35rem 0.5rem;"></td>
        <td style="padding: 0.4rem 0.2rem;"><input type="text" class="form-control item-unit" value="${unit}" placeholder="규격" style="padding: 0.35rem 0.5rem; text-align:center;"></td>
        <td style="padding: 0.4rem 0.2rem;"><input type="number" class="form-control item-qty" min="1" value="${qty}" required oninput="calculateManualRowAmount('${rowId}')" style="padding: 0.35rem 0.5rem; text-align:right;"></td>
        <td style="padding: 0.4rem 0.2rem;"><input type="number" class="form-control item-price" min="0" value="${price}" required oninput="calculateManualRowAmount('${rowId}')" style="padding: 0.35rem 0.5rem; text-align:right;"></td>
        <td style="padding: 0.4rem 0.2rem;"><input type="text" class="form-control item-amount" readonly style="padding: 0.35rem 0.5rem; text-align:right; background: rgba(255,255,255,0.05); border:none;" value="${(qty * price).toLocaleString()}"></td>
        <td style="padding: 0.4rem 0.2rem;"><input type="text" class="form-control item-note" value="${note}" placeholder="비고" style="padding: 0.35rem 0.5rem;"></td>
        <td style="padding: 0.4rem 0.2rem; text-align:center;">
            <button type="button" class="btn-icon btn-danger" onclick="removeManualInvoiceItemRow('${rowId}')" style="width:28px; height:28px; display:inline-flex; align-items:center; justify-content:center;">
                <i class="fa-solid fa-trash-can" style="font-size:0.75rem;"></i>
            </button>
        </td>
    `;
    tbody.appendChild(tr);
};

window.removeManualInvoiceItemRow = function(rowId) {
    const row = document.getElementById(rowId);
    if (row) row.remove();
};

window.openManualInvoiceModal = function() {
    const modal = document.getElementById('manualInvoiceModalBackdrop');
    if (!modal) return;
    
    // Reset form
    document.getElementById('manualInvoiceForm').reset();
    
    // Fill customer select
    const select = document.getElementById('manualInvoiceCustomerSelect');
    select.innerHTML = '<option value="">-- 고객사를 선택하세요 --</option>';
    const sorted = [...state.customers].sort((a,b) => a.name.localeCompare(b.name));
    sorted.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.name;
        select.appendChild(opt);
    });
    
    // Default month to current month
    const todayStr = getLocalDateString();
    document.getElementById('manualInvoiceDate').value = todayStr.substring(0, 7);
    
    // Clear item table body & add one empty row
    const tbody = document.getElementById('manualInvoiceItemsTbody');
    tbody.innerHTML = '';
    addManualInvoiceItemRow('', '', '개', 1, 0, '');
    
    modal.classList.add('active');
};

window.closeManualInvoiceModal = function() {
    const modal = document.getElementById('manualInvoiceModalBackdrop');
    if (modal) modal.classList.remove('active');
};

window.handleManualInvoiceCustomerChange = function() {
    const custId = document.getElementById('manualInvoiceCustomerSelect').value;
    const cust = state.customers.find(c => String(c.id) === String(custId));
    const vatCheckbox = document.getElementById('manualInvoiceVatEnabled');
    if (cust && vatCheckbox) {
        vatCheckbox.checked = cust.vatEnabled !== false;
    }
};

async function handleManualInvoiceFormSubmit(e) {
    e.preventDefault();
    
    const custId = document.getElementById('manualInvoiceCustomerSelect').value;
    const month = document.getElementById('manualInvoiceDate').value; // YYYY-MM
    const vatEnabled = document.getElementById('manualInvoiceVatEnabled').checked;
    
    const cust = state.customers.find(c => String(c.id) === String(custId));
    if (!cust) return;
    
    const tbody = document.getElementById('manualInvoiceItemsTbody');
    const rows = tbody.querySelectorAll('tr');
    
    const items = [];
    rows.forEach(row => {
        const dateDay = parseInt(row.querySelector('.item-date').value, 10) || 1;
        const name = row.querySelector('.item-name').value.trim();
        const unit = row.querySelector('.item-unit').value.trim() || '개';
        const qty = parseInt(row.querySelector('.item-qty').value, 10) || 1;
        const price = parseInt(row.querySelector('.item-price').value, 10) || 0;
        const note = row.querySelector('.item-note').value.trim();
        
        // Format date as month split + day (e.g. "06/15")
        const formattedDate = `${month.split('-')[1]}/${String(dateDay).padStart(2, '0')}`;
        
        items.push({
            date: formattedDate,
            name,
            unit,
            quantity: qty,
            price,
            note
        });
    });
    
    if (items.length === 0) {
        alert('최소 1개 이상의 품목을 작성해 주세요.');
        return;
    }
    
    closeManualInvoiceModal();
    openManualInvoice(custId, month, vatEnabled, items);
}

function renderInvoiceTemplate(container, data) {
    if (!container) return;
    
    let template = invoiceConfig.templateHtml || defaultInvoiceTemplateHTML;
    
    const stampText = invoiceConfig.stampText || '하영통신';
    let stampHtml = '';
    if (stampText.length === 4) {
        stampHtml = `${stampText.substring(0, 2)}<br>${stampText.substring(2, 4)}<br>인`;
    } else {
        stampHtml = stampText.split('').join('<br>');
    }
    
    let html = template
        .replace(/{{TITLE}}/g, invoiceConfig.title || '거 래 명 세 표')
        .replace(/{{ISSUE_DATE}}/g, data.issueDate || '')
        .replace(/{{CUSTOMER_NAME}}/g, data.customerName || '')
        .replace(/{{ITEMS_BODY}}/g, data.itemsBody || '')
        .replace(/{{TOTAL_AMOUNT_TEXT}}/g, data.totalAmountText || '영원')
        .replace(/{{TOTAL_AMOUNT_NUM}}/g, data.totalAmountNum || '0')
        .replace(/{{COUNTER_AREA}}/g, data.counterArea || '')
        .replace(/{{SUPPLIER_REG_NO}}/g, invoiceConfig.regNo || '')
        .replace(/{{SUPPLIER_NAME}}/g, invoiceConfig.name || '')
        .replace(/{{SUPPLIER_CEO}}/g, invoiceConfig.ceo || '')
        .replace(/{{SUPPLIER_STAMP}}/g, stampHtml)
        .replace(/{{SUPPLIER_ADDRESS}}/g, invoiceConfig.address || '')
        .replace(/{{SUPPLIER_BIZ_TYPE}}/g, invoiceConfig.bizType || '')
        .replace(/{{SUPPLIER_BIZ_ITEM}}/g, invoiceConfig.bizItem || '')
        .replace(/{{FOOTER_GREETING}}/g, invoiceConfig.greeting || '')
        .replace(/{{FOOTER_ACCOUNT}}/g, invoiceConfig.account || '')
        .replace(/{{FOOTER_ACC_HOLDER}}/g, invoiceConfig.accHolder || '');
        
    container.innerHTML = html;
    
    // Apply color theme class
    container.classList.remove('theme-blue', 'theme-slate', 'theme-green');
    const theme = invoiceConfig.theme || 'blue';
    container.classList.add('theme-' + theme);
}

function renderInvoiceTemplateToString(data) {
    let template = invoiceConfig.templateHtml || defaultInvoiceTemplateHTML;
    
    const stampText = invoiceConfig.stampText || '하영통신';
    let stampHtml = '';
    if (stampText.length === 4) {
        stampHtml = `${stampText.substring(0, 2)}<br>${stampText.substring(2, 4)}<br>인`;
    } else {
        stampHtml = stampText.split('').join('<br>');
    }
    
    let html = template
        .replace(/{{TITLE}}/g, invoiceConfig.title || '거 래 명 세 표')
        .replace(/{{ISSUE_DATE}}/g, data.issueDate || '')
        .replace(/{{CUSTOMER_NAME}}/g, data.customerName || '')
        .replace(/{{ITEMS_BODY}}/g, data.itemsBody || '')
        .replace(/{{TOTAL_AMOUNT_TEXT}}/g, data.totalAmountText || '영원')
        .replace(/{{TOTAL_AMOUNT_NUM}}/g, data.totalAmountNum || '0')
        .replace(/{{COUNTER_AREA}}/g, data.counterArea || '')
        .replace(/{{SUPPLIER_REG_NO}}/g, invoiceConfig.regNo || '')
        .replace(/{{SUPPLIER_NAME}}/g, invoiceConfig.name || '')
        .replace(/{{SUPPLIER_CEO}}/g, invoiceConfig.ceo || '')
        .replace(/{{SUPPLIER_STAMP}}/g, stampHtml)
        .replace(/{{SUPPLIER_ADDRESS}}/g, invoiceConfig.address || '')
        .replace(/{{SUPPLIER_BIZ_TYPE}}/g, invoiceConfig.bizType || '')
        .replace(/{{SUPPLIER_BIZ_ITEM}}/g, invoiceConfig.bizItem || '')
        .replace(/{{FOOTER_GREETING}}/g, invoiceConfig.greeting || '')
        .replace(/{{FOOTER_ACCOUNT}}/g, invoiceConfig.account || '')
        .replace(/{{FOOTER_ACC_HOLDER}}/g, invoiceConfig.accHolder || '');
        
    const theme = invoiceConfig.theme || 'blue';
    return `
        <div class="bulk-invoice-page traditional-invoice theme-${theme}">
            ${html}
        </div>
    `;
}

function openManualInvoice(customerId, month, vatEnabled, items) {
    const cust = state.customers.find(c => String(c.id) === String(customerId));
    if (!cust) return;

    const issueDateStr = getLocalDateString();
    const issueDateArr = issueDateStr.split('-');
    const issueDateFormatted = `${issueDateArr[0]}년 ${issueDateArr[1]}월 ${issueDateArr[2]}일`;

    let html = '';
    let subTotal = 0;

    items.forEach(item => {
        const amt = item.price * item.quantity;
        const vatAmt = vatEnabled ? Math.floor(amt * 0.1) : 0;
        html += `
            <tr>
                <td class="text-left">${item.name}</td>
                <td>${item.unit}</td>
                <td>${item.quantity.toLocaleString()}</td>
                <td class="text-right">${item.price.toLocaleString()}</td>
                <td class="text-right">${amt.toLocaleString()}</td>
                <td class="text-right">${vatAmt.toLocaleString()}</td>
            </tr>
        `;
        subTotal += amt;
    });

    // Fill empty rows to make it look like a standard receipt (8 rows)
    const rowCount = items.length;
    for (let i = rowCount; i < 8; i++) {
        html += `<tr><td></td><td></td><td></td><td></td><td></td><td></td></tr>`;
    }

    const vat = vatEnabled ? Math.floor(subTotal * 0.1) : 0;
    const total = subTotal + vat;

    const data = {
        issueDate: issueDateFormatted,
        customerName: cust.name,
        itemsBody: html,
        totalAmountText: `${numToKoreanStr(total)}원`,
        totalAmountNum: `${total.toLocaleString()}`,
        counterArea: ''
    };
    renderInvoiceTemplate(document.getElementById('invoicePrintArea'), data);

    // Set currentInvoiceData mock so that download / email sends can read name and month
    currentInvoiceData = {
        isManual: true,
        cust: cust,
        month: month,
        total: total,
        date: issueDateStr,
        insp: { date: month + '-01' } // fallback for download filename
    };

    // Bind event handlers for manual invoice print/download/email buttons
    document.getElementById('invPrintBtn').onclick = () => {
        if (isInAppBrowser()) {
            alert('카카오톡/네이버 등 모바일 인앱 브라우저에서는 PDF 인쇄 기능이 제한될 수 있습니다.\n외부 브라우저(Safari, Chrome 등)를 통해 접속하시거나 "이미지 다운로드" 기능을 이용해 주세요.');
        }
        document.body.classList.add('print-invoice');
        const cleanupPrint = () => {
            document.body.classList.remove('print-invoice');
            window.removeEventListener('afterprint', cleanupPrint);
        };
        window.addEventListener('afterprint', cleanupPrint);
        setTimeout(() => {
            window.print();
            setTimeout(cleanupPrint, 3000); // afterprint 미발생 브라우저 백업
        }, 50);
    };

    document.getElementById('invImageBtn').onclick = () => {
        downloadInvoiceImage();
    };

    document.getElementById('invEmailBtn').onclick = () => {
        downloadInvoiceImage();
        setTimeout(() => {
            sendInvoiceEmail(cust.name, month, total);
        }, 800);
    };

    document.getElementById('invoiceModalBackdrop').classList.add('active');
}

// Helper to generate Invoice HTML for Bulk Print
function generateInvoiceHtmlForCustomer(cust, month, deviceId = null) {
    const insps = state.inspections.filter(i => {
        const matchesCustomer = i.customerId === cust.id;
        const matchesMonth = i.date && typeof i.date === 'string' && i.date.startsWith(month);
        const matchesDevice = deviceId ? String(i.deviceId) === String(deviceId) : true;
        return matchesCustomer && matchesMonth && matchesDevice;
    });
    if (insps.length === 0) return '';

    const issueDateStr = getLocalDateString();
    const issueDateArr = issueDateStr.split('-');
    const issueDateFormatted = `${issueDateArr[0]}년 ${issueDateArr[1]}월 ${issueDateArr[2]}일`;

    const vatEnabled = cust.vatEnabled !== false;
    let htmlItems = '';
    let subTotal = 0;

    // Group inspections by device
    const deviceUsages = {};
    insps.forEach(insp => {
        if (!deviceUsages[insp.deviceId]) {
            deviceUsages[insp.deviceId] = { bw: 0, color: 0, parts: [] };
        }
        deviceUsages[insp.deviceId].bw += insp.bwUsage;
        deviceUsages[insp.deviceId].color += insp.colorUsage;
        if (insp.parts && Array.isArray(insp.parts)) {
            deviceUsages[insp.deviceId].parts.push(...insp.parts);
        }
    });

    if (cust.devices && cust.devices.length > 0) {
        cust.devices.forEach(dev => {
            // 특정 기기만 청구할 때 다른 기기는 스킵
            if (deviceId && String(dev.id) !== String(deviceId)) return;
            // 1. Base rent
            const price = dev.price || 0;
            if (price > 0) {
                const vatAmt = vatEnabled ? Math.floor(price * 0.1) : 0;
                htmlItems += `
                    <tr>
                        <td class="text-left">${dev.name} 임대료</td>
                        <td>식</td>
                        <td>1</td>
                        <td class="text-right">${price.toLocaleString()}</td>
                        <td class="text-right">${price.toLocaleString()}</td>
                        <td class="text-right">${vatAmt.toLocaleString()}</td>
                    </tr>
                `;
                subTotal += price;
            }

            // 2. Overages
            const usage = deviceUsages[dev.id] || { bw: 0, color: 0 };
            const bwOver = Math.max(0, usage.bw - (dev.contractBw || 0));
            const colorOver = Math.max(0, usage.color - (dev.contractColor || 0));
            const overBwPrice = dev.overBwPrice || 0;
            const overColorPrice = dev.overColorPrice || 0;

            if (bwOver > 0 && overBwPrice > 0) {
                const amt = bwOver * overBwPrice;
                const vatAmt = vatEnabled ? Math.floor(amt * 0.1) : 0;
                htmlItems += `
                    <tr>
                        <td class="text-left">${dev.name} 흑백 초과</td>
                        <td>매</td>
                        <td>${bwOver.toLocaleString()}</td>
                        <td class="text-right">${overBwPrice.toLocaleString()}</td>
                        <td class="text-right">${amt.toLocaleString()}</td>
                        <td class="text-right">${vatAmt.toLocaleString()}</td>
                    </tr>
                `;
                subTotal += amt;
            }

            if (colorOver > 0 && overColorPrice > 0) {
                const amt = colorOver * overColorPrice;
                const vatAmt = vatEnabled ? Math.floor(amt * 0.1) : 0;
                htmlItems += `
                    <tr>
                        <td class="text-left">${dev.name} 컬러 초과</td>
                        <td>매</td>
                        <td>${colorOver.toLocaleString()}</td>
                        <td class="text-right">${overColorPrice.toLocaleString()}</td>
                        <td class="text-right">${amt.toLocaleString()}</td>
                        <td class="text-right">${vatAmt.toLocaleString()}</td>
                    </tr>
                `;
                subTotal += amt;
            }
        });
    }

    // 3. Parts
    insps.forEach(insp => {
        if (insp.parts && Array.isArray(insp.parts) && insp.parts.length > 0) {
            insp.parts.forEach(p => {
                const amt = p.price * p.quantity;
                const vatAmt = vatEnabled ? Math.floor(amt * 0.1) : 0;
                htmlItems += `
                    <tr>
                        <td class="text-left">${p.name}</td>
                        <td>개</td>
                        <td>${p.quantity.toLocaleString()}</td>
                        <td class="text-right">${p.price.toLocaleString()}</td>
                        <td class="text-right">${amt.toLocaleString()}</td>
                        <td class="text-right">${vatAmt.toLocaleString()}</td>
                    </tr>
                `;
                subTotal += amt;
            });
        }
    });

    // 4. Discount (D/C)
    let totalDiscount = 0;
    insps.forEach(insp => {
        const disc = Number(insp.discountAmount || 0);
        if (disc > 0) {
            const vatAmt = vatEnabled ? Math.floor(disc * 0.1) : 0;
            htmlItems += `
                <tr style="color: #dc2626; font-weight: 500;">
                    <td class="text-left">[할인] 추가요금 D/C</td>
                    <td>식</td>
                    <td>1</td>
                    <td class="text-right">-${disc.toLocaleString()}</td>
                    <td class="text-right">-${disc.toLocaleString()}</td>
                    <td class="text-right">-${vatAmt.toLocaleString()}</td>
                </tr>
            `;
            totalDiscount += disc;
        }
    });
    subTotal = Math.max(0, subTotal - totalDiscount);

    // Fill empty rows to make it look like a standard receipt (8 rows)
    const rowCount = (htmlItems.match(/<tr/g) || []).length;
    for (let i = rowCount; i < 8; i++) {
        htmlItems += `<tr><td></td><td></td><td></td><td></td><td></td><td></td></tr>`;
    }

    const vat = vatEnabled ? Math.floor(subTotal * 0.1) : 0;
    let total = subTotal + vat;
    total = Math.floor(total / 100) * 100;

    const totalAmountNum = `${total.toLocaleString()}`;
    const totalAmountText = `${numToKoreanStr(total)}원`;

    // Counter table
    let counterHtml = `
        <div class="ti-counter-title"><i class="fa-solid fa-list-ol"></i> 당월 기기 카운터 내역</div>
        <table class="ti-counter-table">
            <tr>
                <th>기기명</th>
                <th>점검일</th>
                <th>흑백 카운터</th>
                <th>흑백 사용량</th>
                <th>컬러 카운터</th>
                <th>컬러 사용량</th>
            </tr>
    `;
    insps.forEach(insp => {
        const dev = cust.devices ? cust.devices.find(d => String(d.id) === String(insp.deviceId)) : null;
        const devName = dev ? dev.name : '-';
        counterHtml += `
            <tr>
                <td>${devName}</td>
                <td>${insp.date}</td>
                <td>${insp.bwCounter.toLocaleString()}</td>
                <td>+${insp.bwUsage.toLocaleString()}</td>
                <td>${insp.colorCounter.toLocaleString()}</td>
                <td>+${insp.colorUsage.toLocaleString()}</td>
            </tr>
        `;
    });
    counterHtml += `</table>`;

    const data = {
        issueDate: issueDateFormatted,
        customerName: cust.name,
        itemsBody: htmlItems,
        totalAmountText: totalAmountText,
        totalAmountNum: totalAmountNum,
        counterArea: counterHtml
    };

    return renderInvoiceTemplateToString(data);
}

// Print All Invoices
window.printAllInvoices = function() {
    const selectedMonth = document.getElementById('reportMonthFilter').value;
    if (!selectedMonth) {
        alert("리포트 조회 월이 지정되지 않았습니다.");
        return;
    }

    const filteredInsps = state.inspections.filter(i => i.date && typeof i.date === 'string' && i.date.startsWith(selectedMonth));
    if (filteredInsps.length === 0) {
        alert("선택하신 월에 등록된 점검 기록이 없어 일괄 명세서를 발행할 수 없습니다.");
        return;
    }

    const customerIds = [...new Set(filteredInsps.map(i => i.customerId))];
    const activeCustomers = state.customers.filter(c => customerIds.includes(c.id));
    activeCustomers.sort((a, b) => a.name.localeCompare(b.name));

    let bulkHtml = '';
    activeCustomers.forEach(cust => {
        bulkHtml += generateInvoiceHtmlForCustomer(cust, selectedMonth);
    });

    const bulkPrintArea = document.getElementById('bulkInvoicePrintArea');
    if (bulkPrintArea) {
        bulkPrintArea.innerHTML = bulkHtml;
        bulkPrintArea.style.display = 'block';
        document.body.classList.add('print-bulk-invoice');
        setTimeout(() => {
            window.print();
        }, 50);
    }
};

// ==========================================
// CUSTOMER COUNT HISTORY & ANALYTICS MODULE
// ==========================================

function escapeHistoryHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function shiftYearMonth(ym, deltaMonths) {
    if (!ym || ym.length < 7) return '';
    const parts = ym.split('-');
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    if (isNaN(year) || isNaN(month)) return '';
    const d = new Date(year, month + deltaMonths, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatYearMonthShort(ym) {
    if (!ym || ym.length < 7) return ym || '-';
    const parts = ym.split('-');
    return `${parts[0].slice(2)}년 ${parseInt(parts[1], 10)}월`;
}

function formatYearMonthFull(ym) {
    if (!ym || ym.length < 7) return ym || '-';
    const parts = ym.split('-');
    return `${parts[0]}년 ${parseInt(parts[1], 10)}월`;
}

function setupHistoryEventListeners() {
    const searchInput = document.getElementById('historyCustomerSearch');
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            populateHistoryCustomerSelect(true);
        });
    }

    const custSelect = document.getElementById('historyCustomerSelect');
    if (custSelect) {
        custSelect.addEventListener('change', (e) => {
            historyState.customerId = e.target.value || '';
            historyState.deviceId = 'all';
            renderCustomerHistoryContent();
        });
    }

    const devSelect = document.getElementById('historyDeviceFilter');
    if (devSelect) {
        devSelect.addEventListener('change', (e) => {
            historyState.deviceId = e.target.value || 'all';
            renderCustomerHistoryContent();
        });
    }

    const presetContainer = document.getElementById('historyPeriodPresets');
    if (presetContainer) {
        presetContainer.querySelectorAll('.history-preset-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const preset = btn.getAttribute('data-preset') || '12m';
                historyState.preset = preset;
                applyHistoryPresetDates(preset);
                updateHistoryPresetButtonsUI();
                renderCustomerHistoryContent();
            });
        });
    }

    const startInput = document.getElementById('historyStartMonth');
    const endInput = document.getElementById('historyEndMonth');
    const onCustomMonthChange = () => {
        historyState.preset = 'custom';
        historyState.startMonth = startInput ? startInput.value : '';
        historyState.endMonth = endInput ? endInput.value : '';
        if (historyState.startMonth && historyState.endMonth && historyState.startMonth > historyState.endMonth) {
            const tmp = historyState.startMonth;
            historyState.startMonth = historyState.endMonth;
            historyState.endMonth = tmp;
            if (startInput) startInput.value = historyState.startMonth;
            if (endInput) endInput.value = historyState.endMonth;
        }
        updateHistoryPresetButtonsUI();
        renderCustomerHistoryContent();
    };
    if (startInput) startInput.addEventListener('change', onCustomMonthChange);
    if (endInput) endInput.addEventListener('change', onCustomMonthChange);

    const chartModeContainer = document.getElementById('histChartModeBtns');
    if (chartModeContainer) {
        chartModeContainer.querySelectorAll('.hist-mode-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                historyState.chartMode = btn.getAttribute('data-mode') || 'bar-trend';
                chartModeContainer.querySelectorAll('.hist-mode-btn').forEach(b => {
                    b.classList.toggle('active', b === btn);
                });
                renderCustomerHistoryContent();
            });
        });
    }

    const contractLineToggle = document.getElementById('histShowContractLine');
    if (contractLineToggle) {
        contractLineToggle.addEventListener('change', (e) => {
            historyState.showContractLine = !!e.target.checked;
            renderCustomerHistoryContent();
        });
    }

    const splitDeviceToggle = document.getElementById('histSplitByDevice');
    if (splitDeviceToggle) {
        splitDeviceToggle.addEventListener('change', (e) => {
            historyState.splitByDevice = !!e.target.checked;
            renderCustomerHistoryContent();
        });
    }

    const tableTabs = document.getElementById('historyTableTabs');
    if (tableTabs) {
        tableTabs.querySelectorAll('.hist-tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                historyState.activeTab = btn.getAttribute('data-tab') || 'monthly';
                updateHistoryTableTabsUI();
            });
        });
    }
}

function applyHistoryPresetDates(preset) {
    const todayYm = getLocalDateString().substring(0, 7);
    const currentYear = todayYm.substring(0, 4);
    const startEl = document.getElementById('historyStartMonth');
    const endEl = document.getElementById('historyEndMonth');

    if (preset === '3m') {
        historyState.startMonth = shiftYearMonth(todayYm, -2);
        historyState.endMonth = todayYm;
    } else if (preset === '6m') {
        historyState.startMonth = shiftYearMonth(todayYm, -5);
        historyState.endMonth = todayYm;
    } else if (preset === '12m') {
        historyState.startMonth = shiftYearMonth(todayYm, -11);
        historyState.endMonth = todayYm;
    } else if (preset === 'thisYear') {
        historyState.startMonth = `${currentYear}-01`;
        historyState.endMonth = `${currentYear}-12`;
    } else if (preset === 'all') {
        historyState.startMonth = '';
        historyState.endMonth = '';
    }

    if (startEl) startEl.value = historyState.startMonth || '';
    if (endEl) endEl.value = historyState.endMonth || '';
}

function updateHistoryPresetButtonsUI() {
    const presetContainer = document.getElementById('historyPeriodPresets');
    if (!presetContainer) return;
    presetContainer.querySelectorAll('.history-preset-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-preset') === historyState.preset);
    });
}

function updateHistoryTableTabsUI() {
    const tableTabs = document.getElementById('historyTableTabs');
    if (tableTabs) {
        tableTabs.querySelectorAll('.hist-tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-tab') === historyState.activeTab);
        });
    }
    const monthlyPanel = document.getElementById('histMonthlyTablePanel');
    const recordsPanel = document.getElementById('histRecordsTablePanel');
    if (monthlyPanel) monthlyPanel.style.display = historyState.activeTab === 'monthly' ? 'block' : 'none';
    if (recordsPanel) recordsPanel.style.display = historyState.activeTab === 'records' ? 'block' : 'none';
}

function openCustomerHistory(customerId, deviceId = 'all') {
    if (customerId !== undefined && customerId !== null) {
        historyState.customerId = String(customerId);
        historyState.deviceId = (deviceId !== undefined && deviceId !== null && deviceId !== '') ? String(deviceId) : 'all';
    }
    const searchInput = document.getElementById('historyCustomerSearch');
    if (searchInput) searchInput.value = '';
    switchView('history');
}
window.openCustomerHistory = openCustomerHistory;

function openInspectionForHistoryCustomer() {
    openInspectionModal(null, historyState.customerId || null);
}
window.openInspectionForHistoryCustomer = openInspectionForHistoryCustomer;

function setHistoryPresetAll() {
    historyState.preset = 'all';
    applyHistoryPresetDates('all');
    updateHistoryPresetButtonsUI();
    renderCustomerHistoryContent();
}
window.setHistoryPresetAll = setHistoryPresetAll;

function toggleHistorySortOrder() {
    historyState.sortDesc = !historyState.sortDesc;
    const btn = document.getElementById('histSortOrderBtn');
    if (btn) {
        btn.innerHTML = historyState.sortDesc
            ? '<i class="fa-solid fa-arrow-down-wide-short"></i> 최신순'
            : '<i class="fa-solid fa-arrow-up-short-wide"></i> 과거순';
    }
    renderCustomerHistoryContent();
}
window.toggleHistorySortOrder = toggleHistorySortOrder;

function editInspectionFromHistory(id) {
    openInspectionModal(id);
}
window.editInspectionFromHistory = editInspectionFromHistory;

async function deleteInspectionFromHistory(id, customerId) {
    if (!confirm('이 점검 기록을 삭제하시겠습니까? 삭제 후 사용량(증감)이 자동으로 재계산됩니다.')) return;
    if (isCloudMode && db) {
        try {
            await db.collection('inspections').doc(id).delete();
            state.inspections = state.inspections.filter(i => String(i.id) !== String(id));
            await recalculateUsageForCustomer(customerId);
            refreshAllViews();
            showToast('점검 기록이 삭제되었습니다.', 'success');
        } catch (err) {
            console.error('점검 기록 삭제 실패:', err);
            alert('삭제에 실패했습니다: ' + err.message);
        }
    } else {
        state.inspections = state.inspections.filter(i => String(i.id) !== String(id));
        saveToStorage();
        await recalculateUsageForCustomer(customerId);
        refreshAllViews();
        showToast('점검 기록이 삭제되었습니다.', 'success');
    }
}
window.deleteInspectionFromHistory = deleteInspectionFromHistory;

function populateHistoryCustomerSelect(autoSelectIfFiltered = false) {
    const select = document.getElementById('historyCustomerSelect');
    if (!select) return;

    const searchEl = document.getElementById('historyCustomerSearch');
    const query = searchEl ? searchEl.value.toLowerCase().trim() : '';

    // Count inspections per customer for display
    const inspCountMap = {};
    state.inspections.forEach(i => {
        const cid = String(i.customerId);
        inspCountMap[cid] = (inspCountMap[cid] || 0) + 1;
    });

    const filteredCustomers = [...state.customers].filter(c => {
        if (!query) return true;
        const matchName = (c.name || '').toLowerCase().includes(query);
        const matchDev = c.devices && c.devices.some(d =>
            (d.model && d.model.toLowerCase().includes(query)) ||
            (d.name && d.name.toLowerCase().includes(query)) ||
            (d.serial && d.serial.toLowerCase().includes(query))
        );
        return matchName || matchDev;
    }).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko', { sensitivity: 'base' }));

    select.innerHTML = '';

    if (filteredCustomers.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = query ? '검색된 고객사가 없습니다' : '등록된 고객사가 없습니다';
        select.appendChild(opt);
        if (autoSelectIfFiltered) {
            renderCustomerHistoryContent();
        }
        return;
    }

    filteredCustomers.forEach(cust => {
        const opt = document.createElement('option');
        opt.value = String(cust.id);
        const devCount = (cust.devices && cust.devices.length) ? cust.devices.length : 1;
        const recCount = inspCountMap[String(cust.id)] || 0;
        opt.textContent = `${cust.name} (${devCount}대 · 기록 ${recCount}건)`;
        select.appendChild(opt);
    });

    // Preserve currently selected customer if still in filtered list; otherwise pick best default
    const hasCurrent = filteredCustomers.some(c => String(c.id) === String(historyState.customerId));
    if (hasCurrent) {
        select.value = String(historyState.customerId);
    } else if (!query || autoSelectIfFiltered) {
        // Pick customer with most inspection records when nothing is selected yet, else first filtered match
        let defaultCust = filteredCustomers[0];
        if (!query) {
            const withRecords = [...filteredCustomers].sort((a, b) => (inspCountMap[String(b.id)] || 0) - (inspCountMap[String(a.id)] || 0));
            if (withRecords.length > 0 && (inspCountMap[String(withRecords[0].id)] || 0) > 0) {
                defaultCust = withRecords[0];
            }
        }
        historyState.customerId = String(defaultCust.id);
        historyState.deviceId = 'all';
        select.value = historyState.customerId;
    }

    if (autoSelectIfFiltered) {
        renderCustomerHistoryContent();
    }
}

function renderCustomerHistoryView() {
    try {
        if (!historyState.startMonth && !historyState.endMonth && historyState.preset !== 'all') {
            applyHistoryPresetDates(historyState.preset || '12m');
        }
        updateHistoryPresetButtonsUI();
        updateHistoryTableTabsUI();
        populateHistoryCustomerSelect(false);
        renderCustomerHistoryContent();
    } catch (err) {
        console.error('업체별 카운트 히스토리 뷰 렌더링 오류:', err);
    }
}

/**
 * Chronologically enriches all inspection records for a customer across all devices
 * so every record has accurate per-device usage and baseline flags prior to period filtering.
 */
function computeCustomerEnrichedRecords(customer) {
    const custId = String(customer.id);
    const devices = (customer.devices && customer.devices.length > 0)
        ? customer.devices
        : [{ id: custId + '-dev1', name: '복사기 기본', model: customer.copierModel || '미지정', serial: '', contractBw: 0, contractColor: 0, price: 0 }];

    const deviceMap = {};
    devices.forEach(d => {
        deviceMap[String(d.id)] = d;
    });
    const fallbackDevId = String(devices[0].id);

    const rawInsps = state.inspections
        .filter(i => String(i.customerId) === custId)
        .map(i => {
            let devId = i.deviceId ? String(i.deviceId) : fallbackDevId;
            if (devices.length === 1 || !deviceMap[devId]) {
                devId = fallbackDevId;
            }
            const dateStr = (i.date && typeof i.date === 'string') ? i.date : getLocalDateString();
            return {
                ...i,
                resolvedDeviceId: devId,
                dateStr: dateStr,
                month: dateStr.substring(0, 7)
            };
        });

    rawInsps.sort((a, b) => {
        const ta = a.dateStr ? new Date(a.dateStr).getTime() : 0;
        const tb = b.dateStr ? new Date(b.dateStr).getTime() : 0;
        if (ta !== tb) return ta - tb;
        return String(a.id || '').localeCompare(String(b.id || ''));
    });

    const groupedByDevice = {};
    rawInsps.forEach(rec => {
        if (!groupedByDevice[rec.resolvedDeviceId]) {
            groupedByDevice[rec.resolvedDeviceId] = [];
        }
        groupedByDevice[rec.resolvedDeviceId].push(rec);
    });

    const enriched = [];
    Object.keys(groupedByDevice).forEach(devId => {
        const dev = deviceMap[devId] || devices[0];
        const list = groupedByDevice[devId];
        list.forEach((rec, idx) => {
            const currBw = Number(rec.bwCounter) || 0;
            const currColor = Number(rec.colorCounter) || 0;
            let bwUsage = Number(rec.bwUsage) || 0;
            let colorUsage = Number(rec.colorUsage) || 0;
            let prevBwCounter = null;
            let prevColorCounter = null;
            let isBaseline = false;

            if (idx === 0) {
                isBaseline = (bwUsage === 0 && colorUsage === 0);
            } else {
                const prev = list[idx - 1];
                prevBwCounter = Number(prev.bwCounter) || 0;
                prevColorCounter = Number(prev.colorCounter) || 0;
                const calcBw = Math.max(0, currBw - prevBwCounter);
                const calcColor = Math.max(0, currColor - prevColorCounter);
                if (bwUsage === 0 && calcBw > 0) bwUsage = calcBw;
                if (colorUsage === 0 && calcColor > 0) colorUsage = calcColor;
            }

            enriched.push({
                ...rec,
                bwCounterNum: currBw,
                colorCounterNum: currColor,
                prevBwCounter,
                prevColorCounter,
                bwUsageNum: bwUsage,
                colorUsageNum: colorUsage,
                totalUsageNum: bwUsage + colorUsage,
                isBaseline,
                deviceName: dev ? (dev.name || dev.model || '복사기') : '복사기',
                deviceModel: dev ? (dev.model || '') : '',
                deviceSerial: dev ? (dev.serial || '') : ''
            });
        });
    });

    enriched.sort((a, b) => {
        const ta = a.dateStr ? new Date(a.dateStr).getTime() : 0;
        const tb = b.dateStr ? new Date(b.dateStr).getTime() : 0;
        if (ta !== tb) return ta - tb;
        return String(a.id || '').localeCompare(String(b.id || ''));
    });

    return { devices, deviceMap, allRecords: enriched };
}

function buildCustomerHistoryDataset(customer) {
    const { devices, deviceMap, allRecords } = computeCustomerEnrichedRecords(customer);

    // Filter by selected device
    const selectedDevId = historyState.deviceId || 'all';
    const deviceRecords = selectedDevId === 'all'
        ? allRecords
        : allRecords.filter(r => String(r.resolvedDeviceId) === String(selectedDevId));

    // Filter by selected period (startMonth ~ endMonth)
    const startM = historyState.startMonth || '';
    const endM = historyState.endMonth || '';
    const filteredRecords = deviceRecords.filter(r => {
        if (!r.month || r.month.length < 7) return false;
        if (startM && r.month < startM) return false;
        if (endM && r.month > endM) return false;
        return true;
    });

    // Determine active devices scope for contract & cumulative counter sum
    const targetDevices = selectedDevId === 'all'
        ? devices
        : devices.filter(d => String(d.id) === String(selectedDevId));

    let contractBw = 0;
    let contractColor = 0;
    let totalBaseRent = 0;
    targetDevices.forEach(d => {
        contractBw += Number(d.contractBw) || 0;
        contractColor += Number(d.contractColor) || 0;
        totalBaseRent += Number(d.price) || 0;
    });
    const contractTotal = contractBw + contractColor;

    // Aggregate filtered records by month (YYYY-MM)
    const monthMap = {};
    filteredRecords.forEach(r => {
        if (!monthMap[r.month]) {
            monthMap[r.month] = {
                month: r.month,
                bwUsage: 0,
                colorUsage: 0,
                totalUsage: 0,
                latestDate: r.dateStr,
                records: [],
                notes: [],
                parts: [],
                isBaselineOnly: true
            };
        }
        const m = monthMap[r.month];
        m.bwUsage += r.bwUsageNum;
        m.colorUsage += r.colorUsageNum;
        m.totalUsage += r.totalUsageNum;
        if (r.dateStr > m.latestDate) m.latestDate = r.dateStr;
        if (!r.isBaseline || r.totalUsageNum > 0) m.isBaselineOnly = false;
        m.records.push(r);
        if (r.notes && String(r.notes).trim()) {
            m.notes.push(String(r.notes).trim());
        }
        if (r.parts && Array.isArray(r.parts)) {
            r.parts.forEach(p => {
                m.parts.push({ name: p.name || '부품', quantity: Number(p.quantity) || 1 });
            });
        }
    });

    const sortedMonths = Object.keys(monthMap).sort();

    // Compute cumulative counters & per-device monthly breakdown
    const monthlySeries = sortedMonths.map((ym, idx) => {
        const entry = monthMap[ym];
        let cumBwCounter = 0;
        let cumColorCounter = 0;
        const byDevice = {};
        targetDevices.forEach(dev => {
            const devIdStr = String(dev.id);
            const monthRecs = entry.records.filter(r => String(r.resolvedDeviceId) === devIdStr);
            let devBwUsage = 0;
            let devColorUsage = 0;
            monthRecs.forEach(r => {
                devBwUsage += r.bwUsageNum;
                devColorUsage += r.colorUsageNum;
            });

            const upToMonth = deviceRecords.filter(r => String(r.resolvedDeviceId) === devIdStr && r.month <= ym);
            let devBwCounter = null;
            let devColorCounter = null;
            if (upToMonth.length > 0) {
                const latest = upToMonth[upToMonth.length - 1];
                devBwCounter = latest.bwCounterNum;
                devColorCounter = latest.colorCounterNum;
                cumBwCounter += latest.bwCounterNum;
                cumColorCounter += latest.colorCounterNum;
            }

            byDevice[devIdStr] = {
                bwUsage: devBwUsage,
                colorUsage: devColorUsage,
                totalUsage: devBwUsage + devColorUsage,
                bwCounter: devBwCounter,
                colorCounter: devColorCounter,
                totalCounter: (devBwCounter !== null || devColorCounter !== null)
                    ? ((devBwCounter || 0) + (devColorCounter || 0))
                    : null
            };
        });

        let momDiff = null;
        let momPct = null;
        if (idx > 0) {
            const prevEntry = monthMap[sortedMonths[idx - 1]];
            if (prevEntry && !prevEntry.isBaselineOnly) {
                momDiff = entry.totalUsage - prevEntry.totalUsage;
                momPct = prevEntry.totalUsage > 0 ? (momDiff / prevEntry.totalUsage) * 100 : null;
            }
        }

        const isBwOver = contractBw > 0 && entry.bwUsage > contractBw;
        const isColorOver = contractColor > 0 && entry.colorUsage > contractColor;

        return {
            ...entry,
            bwCounter: cumBwCounter,
            colorCounter: cumColorCounter,
            byDevice,
            momDiff,
            momPct,
            isBwOver,
            isColorOver,
            isOverContract: isBwOver || isColorOver
        };
    });

    // Summary KPIs
    let totalBw = 0;
    let totalColor = 0;
    let totalPartsQty = 0;
    monthlySeries.forEach(m => {
        totalBw += m.bwUsage;
        totalColor += m.colorUsage;
        m.parts.forEach(p => { totalPartsQty += (Number(p.quantity) || 1); });
    });
    const totalUsage = totalBw + totalColor;

    // Exclude initial-baseline-only 0-usage months from average & peak/min if active months exist
    const nonBaselineMonths = monthlySeries.filter(m => !m.isBaselineOnly);
    const activeMonths = nonBaselineMonths.length > 0 ? nonBaselineMonths : monthlySeries;
    const avgMonthCount = activeMonths.length;

    const avgBw = avgMonthCount > 0 ? Math.round(totalBw / avgMonthCount) : 0;
    const avgColor = avgMonthCount > 0 ? Math.round(totalColor / avgMonthCount) : 0;
    const avgTotal = avgMonthCount > 0 ? Math.round(totalUsage / avgMonthCount) : 0;

    let peakMonth = null;
    let minMonth = null;
    activeMonths.forEach(m => {
        if (!peakMonth || m.totalUsage > peakMonth.totalUsage) peakMonth = m;
        if (!minMonth || m.totalUsage < minMonth.totalUsage) minMonth = m;
    });

    // Latest cumulative counters across target devices (all-time latest or period latest)
    let latestCounterBw = 0;
    let latestCounterColor = 0;
    let latestCounterDate = '';
    targetDevices.forEach(dev => {
        const devIdStr = String(dev.id);
        const recs = filteredRecords.filter(r => String(r.resolvedDeviceId) === devIdStr);
        const pool = recs.length > 0 ? recs : deviceRecords.filter(r => String(r.resolvedDeviceId) === devIdStr);
        if (pool.length > 0) {
            const last = pool[pool.length - 1];
            latestCounterBw += last.bwCounterNum;
            latestCounterColor += last.colorCounterNum;
            if (!latestCounterDate || last.dateStr > latestCounterDate) latestCounterDate = last.dateStr;
        }
    });

    // Recent trend (latest active month vs previous active month)
    let latestMoM = null;
    if (activeMonths.length >= 2) {
        const lastM = activeMonths[activeMonths.length - 1];
        const prevM = activeMonths[activeMonths.length - 2];
        const diff = lastM.totalUsage - prevM.totalUsage;
        const pct = prevM.totalUsage > 0 ? (diff / prevM.totalUsage) * 100 : null;
        latestMoM = { lastMonth: lastM.month, prevMonth: prevM.month, diff, pct, lastTotal: lastM.totalUsage };
    } else if (activeMonths.length === 1) {
        latestMoM = { lastMonth: activeMonths[0].month, prevMonth: null, diff: null, pct: null, lastTotal: activeMonths[0].totalUsage };
    }

    // Overrun month count
    const overrunMonths = activeMonths.filter(m => m.isOverContract).length;

    // Device-level breakdown in period
    const deviceBreakdown = devices.map(dev => {
        const devIdStr = String(dev.id);
        const recs = filteredRecords.filter(r => String(r.resolvedDeviceId) === devIdStr);
        let dBw = 0;
        let dColor = 0;
        recs.forEach(r => {
            dBw += r.bwUsageNum;
            dColor += r.colorUsageNum;
        });
        return {
            id: devIdStr,
            name: dev.name || dev.model || '복사기',
            model: dev.model || '',
            serial: dev.serial || '',
            bw: dBw,
            color: dColor,
            total: dBw + dColor,
            records: recs.length
        };
    }).sort((a, b) => b.total - a.total);

    return {
        customer,
        devices,
        targetDevices,
        deviceMap,
        allDeviceRecordCount: deviceRecords.length,
        filteredRecords,
        monthlySeries,
        activeMonths,
        avgMonthCount,
        excludedBaselineCount: monthlySeries.length - nonBaselineMonths.length,
        totalBw,
        totalColor,
        totalUsage,
        avgBw,
        avgColor,
        avgTotal,
        peakMonth,
        minMonth,
        latestMoM,
        latestCounterBw,
        latestCounterColor,
        latestCounterDate,
        totalPartsQty,
        contractBw,
        contractColor,
        contractTotal,
        totalBaseRent,
        overrunMonths,
        deviceBreakdown
    };
}

function renderCustomerHistoryContent() {
    const emptyState = document.getElementById('historyEmptyState');
    const emptyTitle = document.getElementById('historyEmptyTitle');
    const emptyDesc = document.getElementById('historyEmptyDesc');
    const contentEl = document.getElementById('historyContentContainer');
    const devSelect = document.getElementById('historyDeviceFilter');

    const customer = state.customers.find(c => String(c.id) === String(historyState.customerId));

    if (!customer) {
        if (devSelect) devSelect.style.display = 'none';
        if (contentEl) contentEl.style.display = 'none';
        if (emptyState) emptyState.style.display = 'flex';
        if (emptyTitle) emptyTitle.textContent = state.customers.length === 0 ? '등록된 고객사가 없습니다' : '조회할 고객사를 선택해 주세요';
        if (emptyDesc) emptyDesc.textContent = state.customers.length === 0
            ? '먼저 [고객사 관리]에서 고객사를 등록하고 매월 카운터를 입력하면 사용량 추이와 그래프가 자동으로 생성됩니다.'
            : '상단 드롭다운에서 고객사를 선택하면 월별 카운터 추이, 기간별 총 사용량, 평균 사용량을 확인할 수 있습니다.';
        destroyHistoryCharts();
        return;
    }

    // Populate device filter if customer has multiple devices
    const devices = (customer.devices && customer.devices.length > 0) ? customer.devices : [];
    if (devSelect) {
        if (devices.length > 1) {
            devSelect.style.display = 'block';
            devSelect.innerHTML = '';
            const allOpt = document.createElement('option');
            allOpt.value = 'all';
            allOpt.textContent = `전체 기기 합산 (${devices.length}대)`;
            devSelect.appendChild(allOpt);
            devices.forEach(d => {
                const opt = document.createElement('option');
                opt.value = String(d.id);
                const label = d.model ? `${d.name || '복사기'} (${d.model})` : (d.name || '복사기');
                opt.textContent = label;
                devSelect.appendChild(opt);
            });
            const validDev = historyState.deviceId === 'all' || devices.some(d => String(d.id) === String(historyState.deviceId));
            if (!validDev) historyState.deviceId = 'all';
            devSelect.value = historyState.deviceId;
        } else {
            devSelect.style.display = 'none';
            historyState.deviceId = 'all';
        }
    }

    if (emptyState) emptyState.style.display = 'none';
    if (contentEl) contentEl.style.display = 'block';

    const data = buildCustomerHistoryDataset(customer);

    renderHistoryBanner(data);
    renderHistoryKpis(data);
    renderHistoryTrendChart(data);
    renderHistoryRatioChart(data);
    renderHistoryBreakdowns(data);
    renderHistoryMonthlyTable(data);
    renderHistoryRecordsTable(data);
}

function getPeriodBadgeLabel() {
    const presetLabels = {
        '3m': '최근 3개월',
        '6m': '최근 6개월',
        '12m': '최근 1년',
        'thisYear': `${getLocalDateString().substring(0, 4)}년 올해`,
        'all': '전체 기간'
    };
    if (historyState.preset === 'all') return '전체 기간';
    const rangeStr = (historyState.startMonth || historyState.endMonth)
        ? `${historyState.startMonth || '시작'} ~ ${historyState.endMonth || '현재'}`
        : '전체 기간';
    return presetLabels[historyState.preset]
        ? `${presetLabels[historyState.preset]} (${rangeStr})`
        : `기간 지정 (${rangeStr})`;
}

function renderHistoryBanner(data) {
    const { customer, targetDevices, contractBw, contractColor, totalBaseRent } = data;
    const nameEl = document.getElementById('histCustName');
    const periodBadge = document.getElementById('histPeriodBadge');
    const devBadge = document.getElementById('histDeviceCountBadge');
    const metaEl = document.getElementById('histCustMeta');
    const detailBtn = document.getElementById('histOpenDetailBtn');

    if (nameEl) nameEl.textContent = customer.name || '-';
    if (periodBadge) periodBadge.textContent = getPeriodBadgeLabel();
    if (devBadge) {
        devBadge.textContent = historyState.deviceId === 'all'
            ? `기기 ${targetDevices.length}대`
            : (targetDevices[0] ? (targetDevices[0].name || '단일 기기') : '1대');
    }

    const modelsSummary = targetDevices.map(d => d.model || d.name || '미지정').join(', ');
    const metaParts = [];
    metaParts.push(`<span><i class="fa-solid fa-print" style="color:var(--primary);"></i> ${escapeHistoryHtml(modelsSummary || '-')}</span>`);
    if (contractBw > 0 || contractColor > 0) {
        metaParts.push(`<span><i class="fa-solid fa-file-contract" style="color:#c084fc;"></i> 월 계약: 흑백 ${contractBw.toLocaleString()}매 / 컬러 ${contractColor.toLocaleString()}매</span>`);
    }
    if (totalBaseRent > 0) {
        metaParts.push(`<span><i class="fa-solid fa-won-sign" style="color:#34d399;"></i> 기본료 ${totalBaseRent.toLocaleString()}원</span>`);
    }
    if (customer.contact) {
        metaParts.push(`<span><i class="fa-solid fa-phone" style="color:var(--text-muted);"></i> ${escapeHistoryHtml(customer.contact)}</span>`);
    }
    if (customer.location) {
        metaParts.push(`<span><i class="fa-solid fa-location-dot" style="color:var(--text-muted);"></i> ${escapeHistoryHtml(customer.location)}</span>`);
    }
    if (metaEl) metaEl.innerHTML = metaParts.join('');

    if (detailBtn) {
        detailBtn.onclick = () => openDetailModal(customer.id);
    }
}

function renderHistoryKpis(data) {
    const bwPct = data.totalUsage > 0 ? ((data.totalBw / data.totalUsage) * 100).toFixed(1) : '0.0';
    const colorPct = data.totalUsage > 0 ? ((data.totalColor / data.totalUsage) * 100).toFixed(1) : '0.0';

    // 1. Period Total Usage
    const totalEl = document.getElementById('histTotalUsageVal');
    const totalSubEl = document.getElementById('histTotalUsageSub');
    if (totalEl) totalEl.textContent = `${data.totalUsage.toLocaleString()} 매`;
    if (totalSubEl) {
        totalSubEl.innerHTML = `<span style="color:#60a5fa;">흑백 ${data.totalBw.toLocaleString()} (${bwPct}%)</span> · <span style="color:#c084fc;">컬러 ${data.totalColor.toLocaleString()} (${colorPct}%)</span>`;
    }

    // 2. Monthly Average Usage
    const avgEl = document.getElementById('histAvgUsageVal');
    const avgSubEl = document.getElementById('histAvgUsageSub');
    if (avgEl) avgEl.textContent = data.avgMonthCount > 0 ? `${data.avgTotal.toLocaleString()} 매` : '-';
    if (avgSubEl) {
        if (data.avgMonthCount > 0) {
            const baseNote = data.excludedBaselineCount > 0 ? `기준월 제외 ${data.avgMonthCount}개월` : `${data.avgMonthCount}개월 평균`;
            avgSubEl.innerHTML = `${baseNote} · 흑백 ${data.avgBw.toLocaleString()} / 컬러 ${data.avgColor.toLocaleString()}`;
        } else {
            avgSubEl.textContent = '기간 내 사용 기록 없음';
        }
    }

    // 3. Recent Month Trend (MoM)
    const trendEl = document.getElementById('histTrendVal');
    const trendSubEl = document.getElementById('histTrendSub');
    if (trendEl && trendSubEl) {
        if (data.latestMoM && data.latestMoM.diff !== null) {
            const sign = data.latestMoM.diff > 0 ? '+' : '';
            const pctStr = data.latestMoM.pct !== null ? `${sign}${data.latestMoM.pct.toFixed(1)}%` : `${sign}${data.latestMoM.diff.toLocaleString()}매`;
            trendEl.textContent = pctStr;
            trendEl.style.color = data.latestMoM.diff > 0 ? '#fbbf24' : (data.latestMoM.diff < 0 ? '#34d399' : 'var(--text-primary)');
            trendSubEl.textContent = `${formatYearMonthShort(data.latestMoM.lastMonth)} (${sign}${data.latestMoM.diff.toLocaleString()}매 vs 전월)`;
        } else if (data.latestMoM) {
            trendEl.textContent = `${data.latestMoM.lastTotal.toLocaleString()} 매`;
            trendEl.style.color = 'var(--text-primary)';
            trendSubEl.textContent = `${formatYearMonthShort(data.latestMoM.lastMonth)} 단일 기록`;
        } else {
            trendEl.textContent = '-';
            trendEl.style.color = 'var(--text-primary)';
            trendSubEl.textContent = '비교 가능한 전월 기록 없음';
        }
    }

    // 4. Contract Utilization Rate
    const rateEl = document.getElementById('histContractRateVal');
    const rateSubEl = document.getElementById('histContractRateSub');
    if (rateEl && rateSubEl) {
        if (data.contractTotal > 0 && data.avgMonthCount > 0) {
            const rate = (data.avgTotal / data.contractTotal) * 100;
            rateEl.textContent = `${rate.toFixed(1)}%`;
            rateEl.style.color = rate > 100 ? '#f87171' : (rate >= 80 ? '#fbbf24' : '#34d399');
            rateSubEl.textContent = `계약 ${data.contractTotal.toLocaleString()}매/월 · 초과 ${data.overrunMonths}/${data.avgMonthCount}개월`;
        } else if (data.contractTotal === 0) {
            rateEl.textContent = '미설정';
            rateEl.style.color = 'var(--text-secondary)';
            rateSubEl.textContent = '고객 정보에 기본 계약 매수 없음';
        } else {
            rateEl.textContent = '-';
            rateEl.style.color = 'var(--text-primary)';
            rateSubEl.textContent = `월 계약 ${data.contractTotal.toLocaleString()}매`;
        }
    }

    // Secondary Insights Strip
    const peakEl = document.getElementById('histPeakMonthVal');
    const minEl = document.getElementById('histMinMonthVal');
    const latestCounterEl = document.getElementById('histLatestCounterVal');
    const partsEl = document.getElementById('histPartsCountVal');

    if (peakEl) {
        peakEl.textContent = data.peakMonth
            ? `${formatYearMonthShort(data.peakMonth.month)} · ${data.peakMonth.totalUsage.toLocaleString()}매`
            : '-';
    }
    if (minEl) {
        minEl.textContent = data.minMonth
            ? `${formatYearMonthShort(data.minMonth.month)} · ${data.minMonth.totalUsage.toLocaleString()}매`
            : '-';
    }
    if (latestCounterEl) {
        if (data.latestCounterDate) {
            latestCounterEl.innerHTML = `흑백 ${data.latestCounterBw.toLocaleString()} / 컬러 ${data.latestCounterColor.toLocaleString()} <span style="font-size:0.74rem; color:var(--text-muted); font-weight:400;">(${data.latestCounterDate})</span>`;
        } else {
            latestCounterEl.textContent = '기록 없음';
        }
    }
    if (partsEl) {
        partsEl.textContent = `${data.totalPartsQty.toLocaleString()}개 (점검 ${data.filteredRecords.length}회)`;
    }
}

function destroyHistoryCharts() {
    if (historyTrendChart) {
        historyTrendChart.destroy();
        historyTrendChart = null;
    }
    if (historyRatioChart) {
        historyRatioChart.destroy();
        historyRatioChart = null;
    }
    destroyChartList(historyDeviceCharts);
}

function getHistoryDeviceDisplayLabels(targetDevices) {
    const baseLabels = targetDevices.map(dev => {
        const mName = dev.model ? String(dev.model).trim() : '';
        const dName = dev.name ? String(dev.name).trim() : '';
        const isCustom = dName && dName !== '복사기 RT' && dName !== '복사기 기본' && dName !== mName;
        if (isCustom && mName) return `${dName} (${mName})`;
        return mName || dName || '복사기';
    });
    const labelCounts = {};
    baseLabels.forEach(l => { labelCounts[l] = (labelCounts[l] || 0) + 1; });

    return targetDevices.map((dev, idx) => {
        const base = baseLabels[idx];
        if (labelCounts[base] > 1) {
            const sn = dev.serial ? String(dev.serial).trim() : '';
            return sn ? `${base} [${sn.length > 6 ? sn.slice(-4) : sn}]` : `${base} #${idx + 1}`;
        }
        return base;
    });
}

function renderHistoryTrendChart(data) {
    const canvas = document.getElementById('historyTrendChart');
    const mainWrap = document.getElementById('historyMainChartWrap');
    const gridEl = document.getElementById('historyDeviceChartsGrid');
    if (!canvas) return;

    if (historyTrendChart) {
        historyTrendChart.destroy();
        historyTrendChart = null;
    }
    destroyChartList(historyDeviceCharts);

    const subtitleEl = document.getElementById('histChartSubtitle');
    const contractToggleWrap = document.getElementById('histContractLineToggleWrap');
    const splitToggleWrap = document.getElementById('histSplitDeviceToggleWrap');
    const splitToggleEl = document.getElementById('histSplitByDevice');

    const series = data.monthlySeries;
    const labels = series.map(m => formatYearMonthShort(m.month));
    const bwValues = series.map(m => m.bwUsage);
    const colorValues = series.map(m => m.colorUsage);
    const totalValues = series.map(m => m.totalUsage);
    const avgLineValues = series.map(() => data.avgTotal);
    const contractLineValues = series.map(() => data.contractTotal);

    const mode = historyState.chartMode || 'bar-trend';
    const hasMultiTarget = data.targetDevices && data.targetDevices.length > 1;
    const isSplitDevice = hasMultiTarget && historyState.splitByDevice !== false;

    if (splitToggleWrap) {
        splitToggleWrap.style.display = hasMultiTarget ? 'inline-flex' : 'none';
    }
    if (splitToggleEl) {
        splitToggleEl.checked = historyState.splitByDevice !== false;
    }
    if (contractToggleWrap) {
        const hasAnyContract = isSplitDevice
            ? data.targetDevices.some(d => (Number(d.contractBw) || 0) > 0 || (Number(d.contractColor) || 0) > 0)
            : data.contractTotal > 0;
        contractToggleWrap.style.display = (mode !== 'counter' && hasAnyContract) ? 'inline-flex' : 'none';
    }

    // Per-device individual BW/Color chart cards when multi-device & splitByDevice is ON
    if (isSplitDevice && gridEl) {
        if (mainWrap) mainWrap.style.display = 'none';
        gridEl.style.display = 'grid';
        gridEl.innerHTML = '';

        if (subtitleEl) {
            if (mode === 'bar-trend') {
                subtitleEl.textContent = '보유 기기별 개별 월간 사용량 · 흑백 / 컬러 분리 표시';
            } else if (mode === 'line') {
                subtitleEl.textContent = '보유 기기별 월간 흑백 / 컬러 추이 곡선';
            } else {
                subtitleEl.textContent = '보유 기기별 계량기 흑백 / 컬러 누적 카운터 추이';
            }
        }

        const devLabels = getHistoryDeviceDisplayLabels(data.targetDevices);

        data.targetDevices.forEach((dev, idx) => {
            const devIdStr = String(dev.id);
            const devBwData = series.map(m => (m.byDevice && m.byDevice[devIdStr]) ? m.byDevice[devIdStr].bwUsage : 0);
            const devColorData = series.map(m => (m.byDevice && m.byDevice[devIdStr]) ? m.byDevice[devIdStr].colorUsage : 0);
            const devBwCounterData = series.map(m => (m.byDevice && m.byDevice[devIdStr]) ? m.byDevice[devIdStr].bwCounter : null);
            const devColorCounterData = series.map(m => (m.byDevice && m.byDevice[devIdStr]) ? m.byDevice[devIdStr].colorCounter : null);

            const sumBw = devBwData.reduce((a, b) => a + b, 0);
            const sumColor = devColorData.reduce((a, b) => a + b, 0);
            const devContractBw = Number(dev.contractBw) || 0;
            const devContractColor = Number(dev.contractColor) || 0;

            const subParts = [];
            if (dev.serial) subParts.push(`S/N: ${dev.serial}`);
            if (devContractBw > 0 || devContractColor > 0) {
                subParts.push(`계약 흑백 ${devContractBw.toLocaleString()}매 / 컬러 ${devContractColor.toLocaleString()}매`);
            }

            const card = document.createElement('div');
            card.className = 'device-chart-card';
            card.innerHTML = `
                <div class="device-chart-card-header">
                    <div style="min-width:0;">
                        <div class="device-chart-card-title" style="cursor:default;">
                            <i class="fa-solid fa-print" style="color:var(--primary); font-size:0.8rem; margin-right:0.35rem;"></i>${escapeHistoryHtml(devLabels[idx])}
                        </div>
                        ${subParts.length > 0 ? `<div class="device-chart-card-sub">${escapeHistoryHtml(subParts.join(' · '))}</div>` : ''}
                    </div>
                    <div class="device-chart-card-stats">
                        <span class="device-chart-stat-bw">흑백 ${sumBw.toLocaleString()}매</span>
                        <span class="device-chart-stat-color">컬러 ${sumColor.toLocaleString()}매</span>
                    </div>
                </div>
                <div class="history-device-chart-canvas-wrap">
                    <canvas></canvas>
                </div>
            `;
            gridEl.appendChild(card);

            let devChartType = 'bar';
            let devDatasets = [];

            if (mode === 'bar-trend') {
                devChartType = 'bar';
                devDatasets = [
                    {
                        type: 'bar',
                        label: '흑백 사용량',
                        data: devBwData,
                        backgroundColor: 'rgba(59, 130, 246, 0.78)',
                        borderColor: '#60a5fa',
                        borderWidth: 1.5,
                        borderRadius: 4,
                        order: 3
                    },
                    {
                        type: 'bar',
                        label: '컬러 사용량',
                        data: devColorData,
                        backgroundColor: 'rgba(192, 132, 252, 0.8)',
                        borderColor: '#c084fc',
                        borderWidth: 1.5,
                        borderRadius: 4,
                        order: 2
                    }
                ];
                if (historyState.showContractLine && series.length > 0) {
                    if (devContractBw > 0) {
                        devDatasets.push({
                            type: 'line',
                            label: `계약 흑백 (${devContractBw.toLocaleString()})`,
                            data: series.map(() => devContractBw),
                            borderColor: '#38bdf8',
                            backgroundColor: 'transparent',
                            borderWidth: 1.8,
                            borderDash: [5, 4],
                            pointRadius: 0,
                            tension: 0,
                            order: 1
                        });
                    }
                    if (devContractColor > 0) {
                        devDatasets.push({
                            type: 'line',
                            label: `계약 컬러 (${devContractColor.toLocaleString()})`,
                            data: series.map(() => devContractColor),
                            borderColor: '#f59e0b',
                            backgroundColor: 'transparent',
                            borderWidth: 1.8,
                            borderDash: [4, 4],
                            pointRadius: 0,
                            tension: 0,
                            order: 0
                        });
                    }
                }
            } else if (mode === 'line') {
                devChartType = 'line';
                devDatasets = [
                    {
                        label: '흑백 사용량',
                        data: devBwData,
                        borderColor: '#60a5fa',
                        backgroundColor: 'rgba(59, 130, 246, 0.12)',
                        fill: true,
                        borderWidth: 2.3,
                        tension: 0.3,
                        pointRadius: 3.5,
                        pointHoverRadius: 5.5
                    },
                    {
                        label: '컬러 사용량',
                        data: devColorData,
                        borderColor: '#c084fc',
                        backgroundColor: 'rgba(192, 132, 252, 0.12)',
                        fill: true,
                        borderWidth: 2.3,
                        tension: 0.3,
                        pointRadius: 3.5,
                        pointHoverRadius: 5.5
                    }
                ];
                if (historyState.showContractLine && series.length > 0) {
                    if (devContractBw > 0) {
                        devDatasets.push({
                            label: `계약 흑백 (${devContractBw.toLocaleString()})`,
                            data: series.map(() => devContractBw),
                            borderColor: '#38bdf8',
                            backgroundColor: 'transparent',
                            borderWidth: 1.6,
                            borderDash: [5, 4],
                            pointRadius: 0,
                            tension: 0
                        });
                    }
                    if (devContractColor > 0) {
                        devDatasets.push({
                            label: `계약 컬러 (${devContractColor.toLocaleString()})`,
                            data: series.map(() => devContractColor),
                            borderColor: '#f59e0b',
                            backgroundColor: 'transparent',
                            borderWidth: 1.6,
                            borderDash: [4, 4],
                            pointRadius: 0,
                            tension: 0
                        });
                    }
                }
            } else {
                devChartType = 'line';
                devDatasets = [
                    {
                        label: '흑백 누적 카운터',
                        data: devBwCounterData,
                        borderColor: '#60a5fa',
                        backgroundColor: 'rgba(59, 130, 246, 0.12)',
                        fill: true,
                        borderWidth: 2.3,
                        tension: 0.25,
                        spanGaps: true,
                        pointRadius: 3.5,
                        pointHoverRadius: 5.5
                    },
                    {
                        label: '컬러 누적 카운터',
                        data: devColorCounterData,
                        borderColor: '#c084fc',
                        backgroundColor: 'rgba(192, 132, 252, 0.12)',
                        fill: true,
                        borderWidth: 2.3,
                        tension: 0.25,
                        spanGaps: true,
                        pointRadius: 3.5,
                        pointHoverRadius: 5.5
                    }
                ];
            }

            const devCanvas = card.querySelector('canvas');
            const ch = new Chart(devCanvas, {
                type: devChartType,
                data: {
                    labels: labels.length > 0 ? labels : ['데이터 없음'],
                    datasets: labels.length > 0 ? devDatasets : [{
                        label: '사용량',
                        data: [0],
                        backgroundColor: 'rgba(148, 163, 184, 0.25)'
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: {
                        mode: 'index',
                        intersect: false
                    },
                    plugins: {
                        legend: {
                            position: 'top',
                            labels: {
                                color: '#cbd5e1',
                                usePointStyle: true,
                                padding: 10,
                                font: { family: 'Inter, Noto Sans KR', size: 11 }
                            }
                        },
                        tooltip: {
                            backgroundColor: 'rgba(15, 23, 42, 0.95)',
                            titleColor: '#f8fafc',
                            bodyColor: '#e2e8f0',
                            borderColor: 'rgba(14, 165, 233, 0.4)',
                            borderWidth: 1,
                            padding: 10,
                            callbacks: {
                                label: function(ctx) {
                                    if (ctx.raw === null || ctx.raw === undefined) return null;
                                    return ` ${ctx.dataset.label}: ${(Number(ctx.raw) || 0).toLocaleString()} 매`;
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            stacked: false,
                            grid: { color: 'rgba(255, 255, 255, 0.04)' },
                            ticks: { color: '#94a3b8', font: { family: 'Inter, Noto Sans KR', size: 11 } }
                        },
                        y: {
                            stacked: false,
                            beginAtZero: mode !== 'counter',
                            grid: { color: 'rgba(255, 255, 255, 0.05)' },
                            ticks: {
                                color: '#94a3b8',
                                font: { family: 'Inter, Noto Sans KR', size: 11 },
                                callback: function(val) {
                                    if (val >= 10000) return (val / 10000).toLocaleString() + '만';
                                    return Number(val).toLocaleString();
                                }
                            }
                        }
                    }
                }
            });
            historyDeviceCharts.push(ch);
        });
        return;
    }

    // Single chart view (single device selected, single-device customer, or split toggle OFF)
    if (gridEl) {
        gridEl.style.display = 'none';
        gridEl.innerHTML = '';
    }
    if (mainWrap) mainWrap.style.display = '';

    let chartType = 'bar';
    let datasets = [];
    let stackedAxes = false;

    if (mode === 'bar-trend') {
        if (subtitleEl) subtitleEl.textContent = '월별 흑백·컬러 사용량 막대 + 월 평균선 및 계약 기준선';
        chartType = 'bar';
        stackedAxes = false;
        datasets = [
            {
                type: 'bar',
                label: '흑백 사용량',
                data: bwValues,
                backgroundColor: 'rgba(59, 130, 246, 0.78)',
                borderColor: '#60a5fa',
                borderWidth: 1.5,
                borderRadius: 4,
                order: 3
            },
            {
                type: 'bar',
                label: '컬러 사용량',
                data: colorValues,
                backgroundColor: 'rgba(192, 132, 252, 0.8)',
                borderColor: '#c084fc',
                borderWidth: 1.5,
                borderRadius: 4,
                order: 2
            }
        ];
        if (series.length > 0 && data.avgTotal > 0) {
            datasets.push({
                type: 'line',
                label: `월 평균 (${data.avgTotal.toLocaleString()}매)`,
                data: avgLineValues,
                borderColor: '#34d399',
                backgroundColor: 'transparent',
                borderWidth: 2,
                borderDash: [6, 4],
                pointRadius: 0,
                pointHoverRadius: 4,
                tension: 0,
                order: 1
            });
        }
        if (historyState.showContractLine && data.contractTotal > 0 && series.length > 0) {
            datasets.push({
                type: 'line',
                label: `계약 기준 (${data.contractTotal.toLocaleString()}매)`,
                data: contractLineValues,
                borderColor: '#f59e0b',
                backgroundColor: 'transparent',
                borderWidth: 2,
                borderDash: [4, 4],
                pointRadius: 0,
                pointHoverRadius: 4,
                tension: 0,
                order: 0
            });
        }
    } else if (mode === 'line') {
        if (subtitleEl) subtitleEl.textContent = '월별 총 사용량·흑백·컬러 추이 곡선';
        chartType = 'line';
        datasets = [
            {
                label: '총 사용량',
                data: totalValues,
                borderColor: '#38bdf8',
                backgroundColor: 'rgba(14, 165, 233, 0.14)',
                fill: true,
                borderWidth: 2.5,
                tension: 0.3,
                pointRadius: 4,
                pointHoverRadius: 6,
                pointBackgroundColor: '#38bdf8'
            },
            {
                label: '흑백 사용량',
                data: bwValues,
                borderColor: '#60a5fa',
                backgroundColor: 'transparent',
                borderWidth: 2,
                tension: 0.3,
                pointRadius: 3,
                pointHoverRadius: 5
            },
            {
                label: '컬러 사용량',
                data: colorValues,
                borderColor: '#c084fc',
                backgroundColor: 'transparent',
                borderWidth: 2,
                tension: 0.3,
                pointRadius: 3,
                pointHoverRadius: 5
            }
        ];
        if (historyState.showContractLine && data.contractTotal > 0 && series.length > 0) {
            datasets.push({
                label: `계약 기준 (${data.contractTotal.toLocaleString()}매)`,
                data: contractLineValues,
                borderColor: '#f59e0b',
                backgroundColor: 'transparent',
                borderWidth: 2,
                borderDash: [5, 5],
                pointRadius: 0,
                tension: 0
            });
        }
    } else {
        if (subtitleEl) subtitleEl.textContent = '기기 계량기 기준 누적 카운터 추이 (검침 이력 확인용)';
        chartType = 'line';
        datasets = [
            {
                label: '흑백 누적 카운터',
                data: series.map(m => m.bwCounter),
                borderColor: '#60a5fa',
                backgroundColor: 'rgba(59, 130, 246, 0.14)',
                fill: true,
                borderWidth: 2.5,
                tension: 0.25,
                pointRadius: 4,
                pointHoverRadius: 6
            },
            {
                label: '컬러 누적 카운터',
                data: series.map(m => m.colorCounter),
                borderColor: '#c084fc',
                backgroundColor: 'rgba(192, 132, 252, 0.12)',
                fill: true,
                borderWidth: 2.5,
                tension: 0.25,
                pointRadius: 4,
                pointHoverRadius: 6
            }
        ];
    }

    historyTrendChart = new Chart(canvas, {
        type: chartType,
        data: {
            labels: labels.length > 0 ? labels : ['데이터 없음'],
            datasets: labels.length > 0 ? datasets : [{
                label: '사용량',
                data: [0],
                backgroundColor: 'rgba(148, 163, 184, 0.25)'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
                mode: 'index',
                intersect: false
            },
            plugins: {
                legend: {
                    position: 'top',
                    labels: {
                        color: '#cbd5e1',
                        usePointStyle: true,
                        padding: 14,
                        font: { family: 'Inter, Noto Sans KR', size: 12 }
                    }
                },
                tooltip: {
                    backgroundColor: 'rgba(15, 23, 42, 0.95)',
                    titleColor: '#f8fafc',
                    bodyColor: '#e2e8f0',
                    borderColor: 'rgba(14, 165, 233, 0.4)',
                    borderWidth: 1,
                    padding: 12,
                    callbacks: {
                        label: function(ctx) {
                            if (ctx.raw === null || ctx.raw === undefined) return null;
                            const val = Number(ctx.raw) || 0;
                            return ` ${ctx.dataset.label}: ${val.toLocaleString()} 매`;
                        },
                        afterBody: function(items) {
                            if (!items || items.length === 0 || series.length === 0) return '';
                            const idx = items[0].dataIndex;
                            const m = series[idx];
                            if (!m) return '';
                            const lines = [];
                            if (mode !== 'counter') {
                                lines.push(` ──────────`);
                                lines.push(` 월 총 사용량: ${m.totalUsage.toLocaleString()} 매`);
                                if (m.momDiff !== null) {
                                    const s = m.momDiff > 0 ? '+' : '';
                                    const p = m.momPct !== null ? ` (${s}${m.momPct.toFixed(1)}%)` : '';
                                    lines.push(` 전월 대비: ${s}${m.momDiff.toLocaleString()} 매${p}`);
                                }
                                if (m.isBaselineOnly) {
                                    lines.push(` * 최초 기준 카운터 등록월`);
                                }
                            } else {
                                lines.push(` ──────────`);
                                lines.push(` 해당 월 사용량: 흑백 +${m.bwUsage.toLocaleString()} / 컬러 +${m.colorUsage.toLocaleString()}`);
                            }
                            return lines;
                        }
                    }
                }
            },
            scales: {
                x: {
                    stacked: stackedAxes,
                    grid: { color: 'rgba(255, 255, 255, 0.04)' },
                    ticks: {
                        color: '#94a3b8',
                        font: { family: 'Inter, Noto Sans KR', size: 11 }
                    }
                },
                y: {
                    stacked: stackedAxes,
                    beginAtZero: mode !== 'counter',
                    grid: { color: 'rgba(255, 255, 255, 0.05)' },
                    ticks: {
                        color: '#94a3b8',
                        font: { family: 'Inter, Noto Sans KR', size: 11 },
                        callback: function(val) {
                            if (val >= 10000) return (val / 10000).toLocaleString() + '만';
                            return Number(val).toLocaleString();
                        }
                    }
                }
            }
        }
    });
}

function renderHistoryRatioChart(data) {
    const canvas = document.getElementById('historyRatioChart');
    if (!canvas) return;

    if (historyRatioChart) {
        historyRatioChart.destroy();
        historyRatioChart = null;
    }

    const totalLabel = document.getElementById('histRatioTotalLabel');
    if (totalLabel) {
        totalLabel.textContent = `총 ${data.totalUsage.toLocaleString()}매`;
    }

    const hasUsage = data.totalUsage > 0;

    historyRatioChart = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels: hasUsage ? ['흑백(BW)', '컬러(Color)'] : ['사용 데이터 없음'],
            datasets: [{
                data: hasUsage ? [data.totalBw, data.totalColor] : [1],
                backgroundColor: hasUsage
                    ? ['rgba(59, 130, 246, 0.85)', 'rgba(192, 132, 252, 0.85)']
                    : ['rgba(148, 163, 184, 0.2)'],
                borderColor: hasUsage ? ['#3b82f6', '#a855f7'] : ['rgba(148, 163, 184, 0.3)'],
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '62%',
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        color: '#cbd5e1',
                        padding: 14,
                        font: { family: 'Inter, Noto Sans KR', size: 12 }
                    }
                },
                tooltip: {
                    enabled: hasUsage,
                    callbacks: {
                        label: function(ctx) {
                            const val = Number(ctx.raw) || 0;
                            const pct = data.totalUsage > 0 ? ((val / data.totalUsage) * 100).toFixed(1) : '0.0';
                            return ` ${ctx.label}: ${val.toLocaleString()} 매 (${pct}%)`;
                        }
                    }
                }
            }
        }
    });
}

function renderHistoryBreakdowns(data) {
    const contractEl = document.getElementById('histContractBreakdown');
    const devWrap = document.getElementById('histDeviceBreakdownWrap');
    const devEl = document.getElementById('histDeviceBreakdown');

    if (contractEl) {
        if (data.contractBw === 0 && data.contractColor === 0) {
            contractEl.innerHTML = `
                <div style="text-align:center; padding: 1.5rem 0.5rem; color: var(--text-muted); font-size: 0.86rem;">
                    <i class="fa-solid fa-circle-info" style="color: var(--primary); margin-bottom: 0.4rem; font-size: 1.2rem; display:block;"></i>
                    등록된 기본 계약 매수가 없습니다.<br>
                    <span style="font-size:0.78rem;">고객사 정보에서 흑백·컬러 계약 매수를 입력하면 초과율 분석이 표시됩니다.</span>
                </div>
            `;
        } else {
            const makeBarHtml = (label, avgVal, contractVal, colorGrad, accentHex) => {
                const pct = contractVal > 0 ? (avgVal / contractVal) * 100 : (avgVal > 0 ? 100 : 0);
                const widthPct = Math.min(100, Math.round(pct));
                const diff = avgVal - contractVal;
                const isOver = contractVal > 0 && diff > 0;
                const statusBadge = contractVal > 0
                    ? (isOver
                        ? `<span class="hist-over-badge">평균 +${diff.toLocaleString()}매 초과</span>`
                        : `<span style="font-size:0.74rem; color:#34d399; margin-left:0.35rem;">여유 ${Math.abs(diff).toLocaleString()}매</span>`)
                    : `<span style="font-size:0.74rem; color:var(--text-muted); margin-left:0.35rem;">계약 없음</span>`;

                return `
                    <div class="history-bar-item">
                        <div class="history-bar-top">
                            <span style="font-weight:600; color:var(--text-primary);">${label}${statusBadge}</span>
                            <span style="font-weight:700; color:${isOver ? '#f87171' : accentHex};">${contractVal > 0 ? pct.toFixed(1) + '%' : '-'}</span>
                        </div>
                        <div class="history-bar-track">
                            <div class="history-bar-fill" style="width:${widthPct}%; background:${isOver ? 'linear-gradient(90deg, #f59e0b, #ef4444)' : colorGrad};"></div>
                        </div>
                        <div class="history-bar-sub">
                            <span>월 평균: <strong>${avgVal.toLocaleString()}매</strong></span>
                            <span>기본 계약: ${contractVal.toLocaleString()}매/월</span>
                        </div>
                    </div>
                `;
            };

            contractEl.innerHTML = [
                makeBarHtml('흑백(BW)', data.avgBw, data.contractBw, 'linear-gradient(90deg, #2563eb, #60a5fa)', '#60a5fa'),
                makeBarHtml('컬러(Color)', data.avgColor, data.contractColor, 'linear-gradient(90deg, #9333ea, #c084fc)', '#c084fc'),
                makeBarHtml('전체 합계', data.avgTotal, data.contractTotal, 'linear-gradient(90deg, #059669, #34d399)', '#34d399')
            ].join('');
        }
    }

    // Device breakdown when customer has multiple devices and viewing 'all'
    if (devWrap && devEl) {
        if (data.devices.length > 1 && historyState.deviceId === 'all') {
            devWrap.style.display = 'block';
            const sumAll = data.totalUsage || 1;
            devEl.innerHTML = data.deviceBreakdown.map(d => {
                const pct = data.totalUsage > 0 ? ((d.total / sumAll) * 100).toFixed(1) : '0.0';
                const label = d.model ? `${d.name} (${d.model})` : d.name;
                return `
                    <div class="history-bar-item">
                        <div class="history-bar-top">
                            <span style="font-weight:500; color:var(--text-primary);">${escapeHistoryHtml(label)}</span>
                            <span style="font-weight:600; color:var(--primary);">${d.total.toLocaleString()}매 (${pct}%)</span>
                        </div>
                        <div class="history-bar-track" style="height:6px;">
                            <div class="history-bar-fill" style="width:${pct}%; background:var(--primary-gradient);"></div>
                        </div>
                        <div class="history-bar-sub">
                            <span>흑백 ${d.bw.toLocaleString()}매 · 컬러 ${d.color.toLocaleString()}매</span>
                            <span>기록 ${d.records}건</span>
                        </div>
                    </div>
                `;
            }).join('');
        } else {
            devWrap.style.display = 'none';
        }
    }
}

function renderHistoryMonthlyTable(data) {
    const tbody = document.getElementById('histMonthlyTbody');
    const tfoot = document.getElementById('histMonthlyTfoot');
    if (!tbody || !tfoot) return;

    tbody.innerHTML = '';
    tfoot.innerHTML = '';

    if (data.monthlySeries.length === 0) {
        const hasOtherRecords = data.allDeviceRecordCount > 0;
        tbody.innerHTML = `
            <tr>
                <td colspan="9" style="text-align:center; padding: 2.5rem 1rem; color: var(--text-muted);">
                    <div style="margin-bottom: 0.75rem;">
                        ${hasOtherRecords
                            ? `선택한 기간 내에 등록된 점검 카운터가 없습니다. (전체 기간 기록: ${data.allDeviceRecordCount}건)`
                            : '이 업체에 등록된 점검 카운터 기록이 아직 없습니다.'}
                    </div>
                    ${hasOtherRecords
                        ? `<button type="button" class="btn btn-secondary" onclick="setHistoryPresetAll()" style="padding:0.45rem 0.9rem; font-size:0.84rem;"><i class="fa-solid fa-calendar"></i> 전체 기간으로 보기</button>`
                        : `<button type="button" class="btn btn-primary" onclick="openInspectionForHistoryCustomer()" style="padding:0.45rem 0.9rem; font-size:0.84rem;"><i class="fa-solid fa-plus"></i> 첫 점검 카운터 등록</button>`}
                </td>
            </tr>
        `;
        return;
    }

    const isSplitDevice = data.targetDevices && data.targetDevices.length > 1 && historyState.splitByDevice !== false;
    const displayRows = historyState.sortDesc ? [...data.monthlySeries].reverse() : [...data.monthlySeries];

    if (isSplitDevice) {
        const devLabels = getHistoryDeviceDisplayLabels(data.targetDevices);
        const devLabelMap = {};
        const devObjMap = {};
        data.targetDevices.forEach((dev, idx) => {
            devLabelMap[String(dev.id)] = devLabels[idx];
            devObjMap[String(dev.id)] = dev;
        });

        // Compute per-device chronological MoM map & max usage for bar scale
        const devMomMap = {};
        let maxDevMonthTotal = 1;
        data.targetDevices.forEach(dev => {
            const devIdStr = String(dev.id);
            let prevTotal = null;
            let prevBaseline = true;
            data.monthlySeries.forEach(m => {
                const monthRecs = m.records.filter(r => String(r.resolvedDeviceId) === devIdStr);
                if (monthRecs.length === 0) return;
                const dInfo = m.byDevice && m.byDevice[devIdStr] ? m.byDevice[devIdStr] : { totalUsage: 0 };
                if (dInfo.totalUsage > maxDevMonthTotal) maxDevMonthTotal = dInfo.totalUsage;
                const isBaseOnly = monthRecs.every(r => r.isBaseline && r.totalUsageNum === 0);
                let momDiff = null;
                let momPct = null;
                if (prevTotal !== null && !prevBaseline) {
                    momDiff = dInfo.totalUsage - prevTotal;
                    momPct = prevTotal > 0 ? (momDiff / prevTotal) * 100 : null;
                }
                devMomMap[`${m.month}::${devIdStr}`] = { momDiff, momPct, isBaseOnly };
                prevTotal = dInfo.totalUsage;
                prevBaseline = isBaseOnly;
            });
        });

        displayRows.forEach(m => {
            // Find devices that have records in this month
            const activeDevIds = data.targetDevices
                .map(d => String(d.id))
                .filter(devIdStr => m.records.some(r => String(r.resolvedDeviceId) === devIdStr));

            activeDevIds.forEach((devIdStr, dIdx) => {
                const dev = devObjMap[devIdStr];
                const dLabel = devLabelMap[devIdStr] || '복사기';
                const monthRecs = m.records.filter(r => String(r.resolvedDeviceId) === devIdStr);
                const latestRec = monthRecs[monthRecs.length - 1];
                const dInfo = (m.byDevice && m.byDevice[devIdStr])
                    ? m.byDevice[devIdStr]
                    : { bwUsage: 0, colorUsage: 0, totalUsage: 0, bwCounter: 0, colorCounter: 0 };

                const momInfo = devMomMap[`${m.month}::${devIdStr}`] || { momDiff: null, momPct: null, isBaseOnly: false };
                const barPct = Math.round((dInfo.totalUsage / maxDevMonthTotal) * 100);

                let momHtml = '<span class="hist-mom-badge hist-mom-flat">-</span>';
                if (momInfo.momDiff !== null) {
                    if (momInfo.momDiff > 0) {
                        const pctText = momInfo.momPct !== null ? `+${momInfo.momPct.toFixed(1)}%` : `+${momInfo.momDiff.toLocaleString()}`;
                        momHtml = `<span class="hist-mom-badge hist-mom-up" title="+${momInfo.momDiff.toLocaleString()}매"><i class="fa-solid fa-caret-up"></i> ${pctText}</span>`;
                    } else if (momInfo.momDiff < 0) {
                        const pctText = momInfo.momPct !== null ? `${momInfo.momPct.toFixed(1)}%` : `${momInfo.momDiff.toLocaleString()}`;
                        momHtml = `<span class="hist-mom-badge hist-mom-down" title="${momInfo.momDiff.toLocaleString()}매"><i class="fa-solid fa-caret-down"></i> ${pctText}</span>`;
                    } else {
                        momHtml = '<span class="hist-mom-badge hist-mom-flat">0.0%</span>';
                    }
                }

                const devContractBw = Number(dev && dev.contractBw) || 0;
                const devContractColor = Number(dev && dev.contractColor) || 0;
                const isBwOver = devContractBw > 0 && dInfo.bwUsage > devContractBw;
                const isColorOver = devContractColor > 0 && dInfo.colorUsage > devContractColor;

                const devNotes = monthRecs.map(r => r.notes ? String(r.notes).trim() : '').filter(Boolean);
                const devParts = [];
                monthRecs.forEach(r => {
                    if (r.parts && Array.isArray(r.parts)) {
                        r.parts.forEach(p => devParts.push({ name: p.name || '부품', quantity: Number(p.quantity) || 1 }));
                    }
                });
                const notesHtml = devNotes.length > 0
                    ? `<div style="font-size:0.78rem; color:var(--text-secondary);">${escapeHistoryHtml(devNotes.join(' / '))}</div>`
                    : '';
                const partsHtml = devParts.length > 0
                    ? `<div style="display:flex; flex-wrap:wrap; gap:0.25rem; margin-top:${notesHtml ? '0.25rem' : '0'};">${devParts.map(p => `<span class="badge badge-info" style="font-size:0.7rem; padding:0.12rem 0.35rem;"><i class="fa-solid fa-wrench" style="font-size:0.62rem;"></i> ${escapeHistoryHtml(p.name)}×${p.quantity}</span>`).join('')}</div>`
                    : '';

                const tr = document.createElement('tr');
                const monthCellHtml = dIdx === 0
                    ? `<td${activeDevIds.length > 1 ? ` rowspan="${activeDevIds.length}"` : ''} data-label="연월"><strong>${formatYearMonthFull(m.month)}</strong></td>`
                    : '';

                tr.innerHTML = `
                    ${monthCellHtml}
                    <td data-label="기기 / 점검일">
                        <div><span class="hist-device-pill">${escapeHistoryHtml(dLabel)}</span>${momInfo.isBaseOnly ? ' <span class="hist-baseline-badge">초기 기준</span>' : ''}</div>
                        <span style="font-size:0.78rem; color:var(--text-secondary);">${escapeHistoryHtml(latestRec ? latestRec.dateStr : m.latestDate)}</span>
                        ${monthRecs.length > 1 ? `<span class="badge badge-secondary" style="font-size:0.68rem; margin-left:0.25rem;">${monthRecs.length}건</span>` : ''}
                    </td>
                    <td data-label="흑백 카운터" style="text-align:right; font-family:monospace; color:var(--text-secondary);">${(Number(dInfo.bwCounter) || 0).toLocaleString()}</td>
                    <td data-label="흑백 사용량" style="text-align:right; font-weight:600; color:#60a5fa;">
                        +${dInfo.bwUsage.toLocaleString()}
                        ${isBwOver ? '<span class="hist-over-badge">초과</span>' : ''}
                    </td>
                    <td data-label="컬러 카운터" style="text-align:right; font-family:monospace; color:var(--text-secondary);">${(Number(dInfo.colorCounter) || 0).toLocaleString()}</td>
                    <td data-label="컬러 사용량" style="text-align:right; font-weight:600; color:#c084fc;">
                        +${dInfo.colorUsage.toLocaleString()}
                        ${isColorOver ? '<span class="hist-over-badge">초과</span>' : ''}
                    </td>
                    <td data-label="월 총 사용량" style="text-align:right;">
                        <div class="hist-mini-bar-cell">
                            <strong style="color:var(--text-primary);">${dInfo.totalUsage.toLocaleString()} 매</strong>
                            <div class="hist-mini-bar-track"><div class="hist-mini-bar-fill" style="width:${barPct}%;"></div></div>
                        </div>
                    </td>
                    <td data-label="전월 대비" style="text-align:center;">${momHtml}</td>
                    <td data-label="메모 / 교체 부품">${notesHtml}${partsHtml || (notesHtml ? '' : '<span style="color:var(--text-muted);">-</span>')}</td>
                `;
                tbody.appendChild(tr);
            });
        });
    } else {
        const maxMonthTotal = Math.max(...data.monthlySeries.map(m => m.totalUsage), 1);

        displayRows.forEach(m => {
            const barPct = Math.round((m.totalUsage / maxMonthTotal) * 100);
            let momHtml = '<span class="hist-mom-badge hist-mom-flat">-</span>';
            if (m.momDiff !== null) {
                if (m.momDiff > 0) {
                    const pctText = m.momPct !== null ? `+${m.momPct.toFixed(1)}%` : `+${m.momDiff.toLocaleString()}`;
                    momHtml = `<span class="hist-mom-badge hist-mom-up" title="+${m.momDiff.toLocaleString()}매"><i class="fa-solid fa-caret-up"></i> ${pctText}</span>`;
                } else if (m.momDiff < 0) {
                    const pctText = m.momPct !== null ? `${m.momPct.toFixed(1)}%` : `${m.momDiff.toLocaleString()}`;
                    momHtml = `<span class="hist-mom-badge hist-mom-down" title="${m.momDiff.toLocaleString()}매"><i class="fa-solid fa-caret-down"></i> ${pctText}</span>`;
                } else {
                    momHtml = '<span class="hist-mom-badge hist-mom-flat">0.0%</span>';
                }
            }

            const partsHtml = m.parts.length > 0
                ? `<div style="display:flex; flex-wrap:wrap; gap:0.25rem; margin-top:${m.notes.length > 0 ? '0.25rem' : '0'};">${m.parts.map(p => `<span class="badge badge-info" style="font-size:0.7rem; padding:0.12rem 0.35rem;"><i class="fa-solid fa-wrench" style="font-size:0.62rem;"></i> ${escapeHistoryHtml(p.name)}×${p.quantity}</span>`).join('')}</div>`
                : '';
            const notesHtml = m.notes.length > 0
                ? `<div style="font-size:0.78rem; color:var(--text-secondary);">${escapeHistoryHtml(m.notes.join(' / '))}</div>`
                : '';

            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td data-label="연월">
                    <strong>${formatYearMonthFull(m.month)}</strong>
                    ${m.isBaselineOnly ? '<span class="hist-baseline-badge">초기 기준</span>' : ''}
                </td>
                <td data-label="점검일">
                    <span style="font-size:0.84rem; color:var(--text-secondary);">${escapeHistoryHtml(m.latestDate)}</span>
                    ${m.records.length > 1 ? `<span class="badge badge-secondary" style="font-size:0.68rem; margin-left:0.25rem;">${m.records.length}건</span>` : ''}
                </td>
                <td data-label="흑백 카운터" style="text-align:right; font-family:monospace; color:var(--text-secondary);">${m.bwCounter.toLocaleString()}</td>
                <td data-label="흑백 사용량" style="text-align:right; font-weight:600; color:#60a5fa;">
                    +${m.bwUsage.toLocaleString()}
                    ${m.isBwOver ? '<span class="hist-over-badge">초과</span>' : ''}
                </td>
                <td data-label="컬러 카운터" style="text-align:right; font-family:monospace; color:var(--text-secondary);">${m.colorCounter.toLocaleString()}</td>
                <td data-label="컬러 사용량" style="text-align:right; font-weight:600; color:#c084fc;">
                    +${m.colorUsage.toLocaleString()}
                    ${m.isColorOver ? '<span class="hist-over-badge">초과</span>' : ''}
                </td>
                <td data-label="월 총 사용량" style="text-align:right;">
                    <div class="hist-mini-bar-cell">
                        <strong style="color:var(--text-primary);">${m.totalUsage.toLocaleString()} 매</strong>
                        <div class="hist-mini-bar-track"><div class="hist-mini-bar-fill" style="width:${barPct}%;"></div></div>
                    </div>
                </td>
                <td data-label="전월 대비" style="text-align:center;">${momHtml}</td>
                <td data-label="메모 / 교체 부품">${notesHtml}${partsHtml || (notesHtml ? '' : '<span style="color:var(--text-muted);">-</span>')}</td>
            `;
            tbody.appendChild(tr);
        });
    }

    // Footer: Period Total & Monthly Average
    const avgLabelSuffix = data.excludedBaselineCount > 0 ? ` (기준월 제외 ${data.avgMonthCount}개월)` : ` (${data.avgMonthCount}개월)`;
    tfoot.innerHTML = `
        <tr>
            <td colspan="3">기간 합계 (${data.monthlySeries.length}개월 기록)</td>
            <td style="text-align:right; color:#60a5fa;">${data.totalBw.toLocaleString()} 매</td>
            <td></td>
            <td style="text-align:right; color:#c084fc;">${data.totalColor.toLocaleString()} 매</td>
            <td style="text-align:right; color:var(--primary); font-size:0.98rem;">${data.totalUsage.toLocaleString()} 매</td>
            <td colspan="2" style="font-size:0.8rem; color:var(--text-secondary); font-weight:500;">점검 총 ${data.filteredRecords.length}회 · 교체부품 ${data.totalPartsQty}개</td>
        </tr>
        <tr class="avg-row">
            <td colspan="3">월 평균 사용량${avgLabelSuffix}</td>
            <td style="text-align:right; color:#60a5fa;">${data.avgBw.toLocaleString()} 매/월</td>
            <td></td>
            <td style="text-align:right; color:#c084fc;">${data.avgColor.toLocaleString()} 매/월</td>
            <td style="text-align:right; color:#34d399; font-size:0.98rem;">${data.avgTotal.toLocaleString()} 매/월</td>
            <td colspan="2" style="font-size:0.8rem; color:var(--text-secondary); font-weight:500;">
                ${data.contractTotal > 0 ? `기본 계약 ${data.contractTotal.toLocaleString()}매 대비 ${(data.avgTotal / data.contractTotal * 100).toFixed(1)}%` : '기본 계약 매수 미설정'}
            </td>
        </tr>
    `;
}

function renderHistoryRecordsTable(data) {
    const tbody = document.getElementById('histRecordsTbody');
    const countBadge = document.getElementById('histRecordCountBadge');
    if (countBadge) countBadge.textContent = String(data.filteredRecords.length);
    if (!tbody) return;

    tbody.innerHTML = '';

    if (data.filteredRecords.length === 0) {
        tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:2rem; color:var(--text-muted);">선택한 기간에 해당하는 점검 기록이 없습니다.</td></tr>';
        return;
    }

    const displayRecords = historyState.sortDesc ? [...data.filteredRecords].reverse() : [...data.filteredRecords];

    displayRecords.forEach(rec => {
        const devLabel = rec.deviceModel ? `${rec.deviceName} (${rec.deviceModel})` : rec.deviceName;
        const partsHtml = (rec.parts && Array.isArray(rec.parts) && rec.parts.length > 0)
            ? `<div style="display:flex; flex-wrap:wrap; gap:0.25rem; margin-top:${rec.notes ? '0.25rem' : '0'};">${rec.parts.map(p => `<span class="badge badge-info" style="font-size:0.7rem; padding:0.12rem 0.35rem;"><i class="fa-solid fa-wrench" style="font-size:0.62rem;"></i> ${escapeHistoryHtml(p.name)}×${p.quantity || 1}</span>`).join('')}</div>`
            : '';
        const notesHtml = rec.notes ? `<div style="font-size:0.78rem; color:var(--text-secondary);">${escapeHistoryHtml(rec.notes)}</div>` : '';

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td data-label="점검일">
                <strong>${escapeHistoryHtml(rec.dateStr)}</strong>
                ${rec.isBaseline ? '<span class="hist-baseline-badge">초기 기준</span>' : ''}
            </td>
            <td data-label="기기명" style="font-size:0.84rem; color:var(--text-secondary);">${escapeHistoryHtml(devLabel)}</td>
            <td data-label="흑백 카운터" style="text-align:right; font-family:monospace;">${rec.bwCounterNum.toLocaleString()}</td>
            <td data-label="흑백 사용량" style="text-align:right; font-weight:600; color:#60a5fa;">+${rec.bwUsageNum.toLocaleString()}</td>
            <td data-label="컬러 카운터" style="text-align:right; font-family:monospace;">${rec.colorCounterNum.toLocaleString()}</td>
            <td data-label="컬러 사용량" style="text-align:right; font-weight:600; color:#c084fc;">+${rec.colorUsageNum.toLocaleString()}</td>
            <td data-label="합계 사용량" style="text-align:right; font-weight:700; color:var(--text-primary);">${rec.totalUsageNum.toLocaleString()} 매</td>
            <td data-label="메모 / 교체 부품">${notesHtml}${partsHtml || (notesHtml ? '' : '<span style="color:var(--text-muted);">-</span>')}</td>
            <td data-label="관리" style="text-align:center;">
                <div style="display:flex; gap:0.25rem; justify-content:center;">
                    <button type="button" class="btn-icon btn-secondary" style="padding:0.28rem 0.45rem; font-size:0.75rem;" onclick="editInspectionFromHistory('${rec.id}')" title="수정"><i class="fa-solid fa-pen-to-square" style="color:var(--warning);"></i></button>
                    <button type="button" class="btn-icon btn-danger" style="padding:0.28rem 0.45rem; font-size:0.75rem;" onclick="deleteInspectionFromHistory('${rec.id}', '${rec.customerId}')" title="삭제"><i class="fa-solid fa-trash"></i></button>
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

function exportCustomerHistoryCsv() {
    try {
        const customer = state.customers.find(c => String(c.id) === String(historyState.customerId));
        if (!customer) {
            showToast('내보낼 고객사를 먼저 선택해 주세요.', 'warning');
            return;
        }
        const data = buildCustomerHistoryDataset(customer);
        if (data.monthlySeries.length === 0) {
            showToast('선택한 기간에 내보낼 카운트 기록이 없습니다.', 'warning');
            return;
        }

        const safeCsvCell = (val) => `"${String(val === null || val === undefined ? '' : val).replace(/"/g, '""')}"`;

        let csv = '\uFEFF';
        csv += `고객사명,${safeCsvCell(customer.name)}\n`;
        csv += `조회기간,${safeCsvCell(getPeriodBadgeLabel())}\n`;
        csv += `기간 총 사용량,${data.totalUsage},흑백,${data.totalBw},컬러,${data.totalColor}\n`;
        csv += `월 평균 사용량 (${data.avgMonthCount}개월),${data.avgTotal},흑백 평균,${data.avgBw},컬러 평균,${data.avgColor}\n\n`;
        csv += '연월,최근점검일,흑백카운터,흑백사용량,컬러카운터,컬러사용량,월총사용량,전월대비증감,전월대비증감률(%),교체부품,메모\n';

        data.monthlySeries.forEach(m => {
            const partsStr = m.parts.map(p => `${p.name}x${p.quantity}`).join('; ');
            const notesStr = m.notes.join(' / ');
            const row = [
                m.month,
                m.latestDate,
                m.bwCounter,
                m.bwUsage,
                m.colorCounter,
                m.colorUsage,
                m.totalUsage,
                m.momDiff !== null ? m.momDiff : '',
                m.momPct !== null ? m.momPct.toFixed(1) : '',
                safeCsvCell(partsStr),
                safeCsvCell(notesStr)
            ];
            csv += row.join(',') + '\n';
        });

        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const safeName = (customer.name || '고객사').replace(/[\\/:*?"<>|]/g, '_');
        a.download = `카운트히스토리_${safeName}_${getLocalDateString()}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast(`${customer.name} 카운트 히스토리 CSV가 저장되었습니다.`, 'success');
    } catch (err) {
        console.error('히스토리 CSV 저장 실패:', err);
        alert('CSV 파일 생성 중 오류가 발생했습니다: ' + err.message);
    }
}
window.exportCustomerHistoryCsv = exportCustomerHistoryCsv;
