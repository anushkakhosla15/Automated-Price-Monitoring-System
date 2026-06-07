// ═══════════════════════════════════════════════════
//  CONFIG & STATE
// ═══════════════════════════════════════════════════
const BASE_URL = "http://127.0.0.1:8000";

let productsCache = [];
let logsCache     = [];
let alertsCache   = [];          // built from log events
let currentPage   = "dashboard";
let productsFilter = "all";

// ═══════════════════════════════════════════════════
//  DOM REFERENCES
// ═══════════════════════════════════════════════════
const $ = id => document.getElementById(id);

// Forms
const addProductForm    = $("add-product-form");
const productUrlInput   = $("product-url");
const targetPriceInput  = $("target-price");
const cssSelectorInput  = $("css-selector");
const btnAddProduct     = $("btn-add-product");
const drawerTrigger     = $("drawer-trigger");
const drawerContent     = $("drawer-content");

// UI elements
const consoleBox         = $("console-box");
const btnClearLogs       = $("btn-clear-logs");
const btnScanAll         = $("btn-scan-all");
const toast              = $("toast");
const toastMessage       = $("toast-message");

// Modals
const modalOverlay         = $("modal-overlay");
const modalClose           = $("modal-close");

// Stat elements (dashboard)
const statTotal     = $("stat-total");
const statTargetMet = $("stat-target-met");
const statDrops     = $("stat-drops");
const statSaving    = $("stat-saving");

// ═══════════════════════════════════════════════════
//  INIT
// ═══════════════════════════════════════════════════
document.addEventListener("DOMContentLoaded", () => {
    setupNav();
    setupEventListeners();
    fetchProducts();
    fetchLogs();
    setInterval(fetchLogs, 4000);
    setInterval(fetchProductsSilent, 8000);
});

// ═══════════════════════════════════════════════════
//  SPA NAVIGATION
// ═══════════════════════════════════════════════════
function setupNav() {
    document.querySelectorAll(".nav-item[data-page]").forEach(link => {
        link.addEventListener("click", e => {
            e.preventDefault();
            navigateTo(link.dataset.page);
        });
    });
}

function navigateTo(page) {
    if (page === currentPage) return;
    currentPage = page;

    // Update active nav
    document.querySelectorAll(".nav-item[data-page]").forEach(l => {
        l.classList.toggle("active", l.dataset.page === page);
    });

    // Show/hide pages
    document.querySelectorAll(".page").forEach(el => {
        const isTarget = el.id === `page-${page}`;
        el.classList.toggle("hidden", !isTarget);
        if (isTarget) {
            // Re-trigger animation
            el.style.animation = "none";
            el.offsetHeight; // reflow
            el.style.animation = "";
        }
    });

    // Refresh relevant page data
    if (page === "products")  renderProductsTable(productsCache);
    if (page === "alerts")    renderAlerts();
    if (page === "analytics") renderAnalytics();
    if (page === "dashboard") renderDashboard(productsCache);
}

// ═══════════════════════════════════════════════════
//  EVENT LISTENERS
// ═══════════════════════════════════════════════════
function setupEventListeners() {

    // ── Add product modal ──
    [$("btn-add-product-open"), $("btn-add-product-open-2"), $("btn-add-product-open-3")]
        .filter(Boolean)
        .forEach(btn => btn.addEventListener("click", () => openModal(modalOverlay)));

    modalClose.addEventListener("click", () => closeModal(modalOverlay));
    modalOverlay.addEventListener("click", e => { if (e.target === modalOverlay) closeModal(modalOverlay); });

    // ── Drawer ──
    drawerTrigger.addEventListener("click", () => {
        drawerTrigger.classList.toggle("active");
        drawerContent.classList.toggle("hidden");
    });

    // ── Add product form ──
    addProductForm.addEventListener("submit", async e => {
        e.preventDefault();
        const url         = productUrlInput.value.trim();
        const targetPrice = parseFloat(targetPriceInput.value);
        const selector    = cssSelectorInput.value.trim() || null;

        setButtonLoading(btnAddProduct, true, "Scraping…");
        try {
            const res  = await fetch(`${BASE_URL}/api/products`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ url, target_price: targetPrice, selector })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.detail || "Failed to add");
            showToast(`Added "${data.details.title}"`);
            addProductForm.reset();
            closeModal(modalOverlay);
            await fetchProducts();
            fetchLogs();
        } catch (err) {
            showToast(`Error: ${err.message}`);
        } finally {
            setButtonLoading(btnAddProduct, false, "Start Monitoring");
        }
    });

    // ── Save settings ──
    $("settings-form")?.addEventListener("submit", async e => {
        e.preventDefault();
        showToast("Webhook settings removed.");
    });

    // ── Scan All ──
    btnScanAll.addEventListener("click", async () => {
        setButtonLoading(btnScanAll, true, "Scanning…");
        try {
            const res = await fetch(`${BASE_URL}/api/scan-all`, { method: "POST" });
            if (!res.ok) throw new Error("Scan failed");
            showToast("Scan started — watch the event stream!");
            fetchLogs();
        } catch (err) {
            showToast(`Error: ${err.message}`);
        } finally {
            setTimeout(() => setButtonLoading(btnScanAll, false, "⚡ Scan All Now"), 1500);
        }
    });

    // ── Clear logs ──
    btnClearLogs.addEventListener("click", () => {
        consoleBox.innerHTML = '<div class="console-line system-line">[SYSTEM] Console cleared.</div>';
        showToast("Logs cleared");
    });

    // ── Clear alerts ──
    $("btn-clear-alerts")?.addEventListener("click", () => {
        alertsCache = [];
        renderAlerts();
        updateAlertBadge();
        showToast("Alerts cleared");
    });

    // ── Search (dashboard + products) ──
    $("search-input")?.addEventListener("input", e => {
        const q = e.target.value.toLowerCase();
        const filtered = productsCache.filter(
            p => p.title?.toLowerCase().includes(q) || p.url?.toLowerCase().includes(q)
        );
        if (currentPage === "dashboard") renderDashboard(filtered);
        if (currentPage === "products")  renderProductsTable(filtered);
    });

    // ── Products page filter tabs ──
    $("products-filter")?.addEventListener("click", e => {
        const tab = e.target.closest(".filter-tab");
        if (!tab) return;
        document.querySelectorAll(".filter-tab").forEach(t => t.classList.remove("active"));
        tab.classList.add("active");
        productsFilter = tab.dataset.filter;
        renderProductsTable(productsCache);
    });
}

// ═══════════════════════════════════════════════════
//  MODAL HELPERS
// ═══════════════════════════════════════════════════
function openModal(overlay) {
    overlay.classList.remove("hidden");
    document.body.style.overflow = "hidden";
}
function closeModal(overlay) {
    overlay.classList.add("hidden");
    document.body.style.overflow = "";
}

// ═══════════════════════════════════════════════════
//  API
// ═══════════════════════════════════════════════════
async function fetchProducts() {
    try {
        const res = await fetch(`${BASE_URL}/api/products`);
        if (!res.ok) throw new Error("Fetch failed");
        const products = await res.json();
        productsCache = products;
        refreshAllViews(products);
    } catch (err) {
        showToast(`Error loading products: ${err.message}`);
    }
}

async function fetchProductsSilent() {
    try {
        const res = await fetch(`${BASE_URL}/api/products`);
        if (!res.ok) return;
        const products = await res.json();
        if (JSON.stringify(products) !== JSON.stringify(productsCache)) {
            productsCache = products;
            refreshAllViews(products);
        }
    } catch (_) {}
}

async function fetchLogs() {
    try {
        const res = await fetch(`${BASE_URL}/api/logs`);
        if (!res.ok) return;
        const data = await res.json();
        renderLogs(data.logs);
        parseLogs(data.logs);   // extract alerts
    } catch (_) {}
}

async function scanProduct(productId, btnEl) {
    const orig = btnEl.innerHTML;
    btnEl.disabled = true; btnEl.innerHTML = "⏳";
    try {
        const res  = await fetch(`${BASE_URL}/api/products/${productId}/check`, { method: "POST" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Scan failed");
        if (data.price_dropped && data.target_met) {
            showToast("🚨 Price drop — target met!");
        } else {
            showToast(`Current price: ₹${data.new_price.toFixed(2)}`);
        }
        fetchProducts(); fetchLogs();
    } catch (err) {
        showToast(`Scan Error: ${err.message}`);
    } finally {
        btnEl.disabled = false; btnEl.innerHTML = orig;
    }
}

async function deleteProduct(productId) {
    if (!confirm("Stop monitoring this product?")) return;
    try {
        const res = await fetch(`${BASE_URL}/api/products/${productId}`, { method: "DELETE" });
        if (!res.ok) throw new Error("Delete failed");
        showToast("Product removed");
        fetchProducts(); fetchLogs();
    } catch (err) {
        showToast(`Error: ${err.message}`);
    }
}

// ═══════════════════════════════════════════════════
//  RENDER ROUTING — update whichever view is active
// ═══════════════════════════════════════════════════
function refreshAllViews(products) {
    updateCounts(products);
    if (currentPage === "dashboard")  renderDashboard(products);
    if (currentPage === "products")   renderProductsTable(products);
    if (currentPage === "analytics")  renderAnalytics();
}

function updateCounts(products) {
    const count      = products.length;
    const targetMets = products.filter(p => p.current_price > 0 && p.current_price <= p.target_price).length;
    let drops = 0, saving = 0;
    products.forEach(p => {
        const h = p.history || [];
        if (h.length >= 2 && h[h.length-1].price < h[h.length-2].price) drops++;
        if (p.current_price > 0 && p.current_price < p.target_price) saving += p.target_price - p.current_price;
    });

    if ($("nav-product-count")) $("nav-product-count").textContent = count;
    if ($("product-count"))     $("product-count").textContent     = count;
    if (statTotal)     animateCount(statTotal,     count);
    if (statTargetMet) animateCount(statTargetMet, targetMets);
    if (statDrops)     animateCount(statDrops,     drops);
    if (statSaving)    statSaving.textContent = `₹${saving.toFixed(0)}`;
}

// ═══════════════════════════════════════════════════
//  PAGE: DASHBOARD
// ═══════════════════════════════════════════════════
function renderDashboard(products) {
    const grid = $("products-grid-dash");
    const empty = $("empty-state-dash");
    if (!grid) return;

    if (products.length === 0) {
        grid.innerHTML = ""; grid.appendChild(empty);
        empty.classList.remove("hidden"); return;
    }
    empty.classList.add("hidden");
    grid.innerHTML = "";

    products.forEach((p, i) => {
        const row = buildProductRow(p, i);
        grid.appendChild(row);
    });
}

// ═══════════════════════════════════════════════════
//  PAGE: PRODUCTS (table view)
// ═══════════════════════════════════════════════════
function renderProductsTable(products) {
    const body  = $("products-table-body");
    const empty = $("empty-state-products");
    if (!body) return;

    let filtered = products;
    if (productsFilter === "target-met") filtered = products.filter(p => p.current_price > 0 && p.current_price <= p.target_price);
    if (productsFilter === "monitoring") filtered = products.filter(p => !(p.current_price > 0 && p.current_price <= p.target_price));

    if (filtered.length === 0) {
        body.innerHTML = ""; body.appendChild(empty);
        empty.classList.remove("hidden"); return;
    }
    empty.classList.add("hidden");
    body.innerHTML = "";

    filtered.forEach((p, i) => {
        const targetMet = p.current_price > 0 && p.current_price <= p.target_price;
        const history   = p.history || [];
        const sparkSVG  = generateSparklineSVG(history, p.target_price, 80, 36);

        let trendHTML = "<span class='trend-pill stable'>—</span>";
        if (history.length >= 2) {
            const last = history[history.length-1].price;
            const prev = history[history.length-2].price;
            if      (last < prev) trendHTML = `<span class="trend-pill down">▼ ${((prev-last)/prev*100).toFixed(1)}%</span>`;
            else if (last > prev) trendHTML = `<span class="trend-pill up">▲ Up</span>`;
        }

        const row = document.createElement("div");
        row.className = "product-row";
        row.style.animationDelay = `${i * 0.04}s`;
        row.innerHTML = `
            <div class="product-row-name">
                <div class="product-row-thumb">
                    ${p.image_url
                        ? `<img src="${p.image_url}" alt="" onerror="this.parentElement.innerHTML='📦'">`
                        : "📦"}
                </div>
                <div style="min-width:0">
                    <div class="product-row-title"><a href="${p.url}" target="_blank">${p.title || "Unknown"}</a></div>
                    <div class="product-row-url">${p.url}</div>
                </div>
            </div>
            <div class="cell-price-current">${p.current_price ? `₹${p.current_price.toFixed(2)}` : "—"}</div>
            <div class="cell-price-target">₹${p.target_price.toFixed(2)}</div>
            <div>${sparkSVG}</div>
            <div>${targetMet
                ? `<span class="badge-pill target-met">🎯 Target Met</span>`
                : `<span class="badge-pill active">● Monitoring</span>`}
                ${trendHTML}
            </div>
            <div class="cell-actions">
                <button class="action-btn btn-check" title="Scan now" data-id="${p.id}">🔄</button>
                <button class="action-btn danger btn-delete" title="Remove" data-id="${p.id}">🗑</button>
            </div>
        `;

        row.querySelector(".btn-check").addEventListener("click", e => scanProduct(p.id, e.currentTarget));
        row.querySelector(".btn-delete").addEventListener("click", () => deleteProduct(p.id));
        body.appendChild(row);
    });
}

// ═══════════════════════════════════════════════════
//  PAGE: ALERTS
// ═══════════════════════════════════════════════════
function parseLogs(logs) {
    // Extract meaningful events from logs and deduplicate
    const newAlerts = [];
    logs.forEach(log => {
        if (!log) return;
        let type = "info", icon = "ℹ️", iconClass = "blue", cls = "alert--info";
        let title = "", msg = log;

        if (log.includes("🚨 ALERT")) {
            type = "drop"; icon = "🚨"; iconClass = "green"; cls = "alert--drop";
            title = "Price Drop Alert";
        } else if (log.includes("Error") || log.includes("failed") || log.includes("Failed")) {
            type = "error"; icon = "❌"; iconClass = "red"; cls = "alert--error";
            title = "Scrape Error";
        } else if (log.includes("Added product")) {
            type = "info"; icon = "✅"; iconClass = "blue"; cls = "alert--info";
            title = "Product Added";
        } else if (log.includes("Warning")) {
            type = "warn"; icon = "⚠️"; iconClass = "amber"; cls = "alert--warn";
            title = "Warning";
        } else if (log.includes("Scraped")) {
            type = "info"; icon = "🔍"; iconClass = "blue"; cls = "alert--info";
            title = "Price Scraped";
        } else {
            return; // skip generic system lines
        }

        newAlerts.push({ type, icon, iconClass, cls, title, msg, ts: Date.now() });
    });

    // Merge: keep only new unique alerts (by message)
    const existingMsgs = new Set(alertsCache.map(a => a.msg));
    const added = newAlerts.filter(a => !existingMsgs.has(a.msg));
    if (added.length > 0) {
        alertsCache = [...added, ...alertsCache].slice(0, 100); // cap at 100
        updateAlertBadge();
        if (currentPage === "alerts") renderAlerts();
    }
}

function renderAlerts() {
    const list  = $("alerts-list");
    const empty = $("empty-state-alerts");
    if (!list) return;

    if (alertsCache.length === 0) {
        list.innerHTML = ""; list.appendChild(empty);
        empty.classList.remove("hidden"); return;
    }
    empty.classList.add("hidden");
    list.innerHTML = "";

    alertsCache.forEach((a, i) => {
        const card = document.createElement("div");
        card.className = `alert-card ${a.cls}`;
        card.style.animationDelay = `${i * 0.04}s`;

        const timeAgo = formatTimeAgo(a.ts);
        card.innerHTML = `
            <div class="alert-icon ${a.iconClass}">${a.icon}</div>
            <div class="alert-body">
                <div class="alert-title">${a.title}</div>
                <div class="alert-msg">${a.msg}</div>
            </div>
            <div class="alert-time">${timeAgo}</div>
        `;
        list.appendChild(card);
    });
}

function updateAlertBadge() {
    const badge = $("nav-alerts-count");
    if (!badge) return;
    const alertCount = alertsCache.filter(a => a.type === "drop").length;
    badge.textContent = alertCount;
    badge.classList.toggle("hidden", alertCount === 0);
}

// ═══════════════════════════════════════════════════
//  PAGE: ANALYTICS
// ═══════════════════════════════════════════════════
function renderAnalytics() {
    const body = $("analytics-body");
    if (!body) return;

    // Stats
    const withPrice = productsCache.filter(p => p.current_price > 0).length;
    let alertCount = 0, dropPcts = [];
    productsCache.forEach(p => {
        const h = p.history || [];
        if (h.length >= 2) {
            const last = h[h.length-1].price, prev = h[h.length-2].price;
            if (last < prev) { dropPcts.push((prev-last)/prev*100); alertCount++; }
        }
    });
    const avgDrop = dropPcts.length ? (dropPcts.reduce((a,b)=>a+b,0)/dropPcts.length).toFixed(1) : 0;

    if ($("ana-total"))      $("ana-total").textContent      = productsCache.length;
    if ($("ana-with-price")) $("ana-with-price").textContent = withPrice;
    if ($("ana-alerts"))     $("ana-alerts").textContent     = alertsCache.filter(a=>a.type==="drop").length;
    if ($("ana-avg-drop"))   $("ana-avg-drop").textContent   = `${avgDrop}%`;

    if (productsCache.length === 0) {
        body.innerHTML = `<div class="empty-state" style="grid-column:1/-1">
            <div class="empty-icon">📊</div><h3>No data yet</h3>
            <p>Add products and run scans to see history here.</p></div>`;
        return;
    }

    body.innerHTML = "";
    productsCache.forEach((p, i) => {
        const h = p.history || [];
        const card = document.createElement("div");
        card.className = "analytics-card";
        card.style.animationDelay = `${i * 0.05}s`;

        const sparkSVG = h.length > 0
            ? generateSparklineSVG(h, p.target_price, 220, 52)
            : `<div style="height:52px;display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:.8rem">No history yet</div>`;

        const priceMin = h.length ? Math.min(...h.map(x=>x.price)).toFixed(2) : "—";
        const priceMax = h.length ? Math.max(...h.map(x=>x.price)).toFixed(2) : "—";

        card.innerHTML = `
            <div class="analytics-card-title">${p.title || "Unknown Product"}</div>
            <div class="analytics-sparkline">${sparkSVG}</div>
            <div class="analytics-prices">
                <div class="analytics-price-item">
                    <span class="analytics-price-label">Current</span>
                    <span class="analytics-price-val">${p.current_price ? `₹${p.current_price.toFixed(2)}` : "—"}</span>
                </div>
                <div class="analytics-price-item" style="text-align:center">
                    <span class="analytics-price-label">Min</span>
                    <span class="analytics-price-val" style="color:var(--accent)">₹${priceMin}</span>
                </div>
                <div class="analytics-price-item" style="text-align:right">
                    <span class="analytics-price-label">Target</span>
                    <span class="analytics-price-val" style="color:var(--accent-blue)">₹${p.target_price.toFixed(2)}</span>
                </div>
            </div>
        `;
        body.appendChild(card);
    });
}

// ═══════════════════════════════════════════════════
//  SHARED PRODUCT ROW (dashboard compact view)
// ═══════════════════════════════════════════════════
function buildProductRow(p, idx) {
    const row = document.createElement("div");
    row.className = "product-card";
    row.style.animationDelay = `${idx * 0.05}s`;

    const targetMet = p.current_price > 0 && p.current_price <= p.target_price;
    const history   = p.history || [];
    const sparkSVG  = generateSparklineSVG(history, p.target_price);

    let trendHTML = "";
    if (history.length >= 2) {
        const last = history[history.length-1].price, prev = history[history.length-2].price;
        if      (last < prev) trendHTML = `<span class="trend-pill down">▼ ${((prev-last)/prev*100).toFixed(1)}%</span>`;
        else if (last > prev) trendHTML = `<span class="trend-pill up">▲ Up</span>`;
        else                  trendHTML = `<span class="trend-pill stable">— Stable</span>`;
    }

    const thumbHTML = p.image_url
        ? `<img src="${p.image_url}" alt="" onerror="this.parentElement.innerHTML='<span class=\\'thumb-placeholder\\'>📦</span>'">`
        : `<span class="thumb-placeholder">📦</span>`;

    row.innerHTML = `
        <div class="product-thumb">${thumbHTML}</div>
        <div class="product-body">
            <div class="product-name">
                <a href="${p.url}" target="_blank">${p.title || "Unknown Product"}</a>
            </div>
            <div class="product-meta">
                <span class="price-current">${p.current_price ? `₹${p.current_price.toFixed(2)}` : "—"}</span>
                <span class="price-divider"></span>
                <span class="price-target">Target ₹${p.target_price.toFixed(2)}</span>
                ${trendHTML}
                ${targetMet
                    ? `<span class="badge-pill target-met">🎯 Met</span>`
                    : `<span class="badge-pill active">● Live</span>`}
            </div>
        </div>
        <div class="product-actions-col">
            <div class="sparkline-wrap">${sparkSVG}</div>
            <button class="action-btn btn-check" title="Scan now" data-id="${p.id}">🔄</button>
            <button class="action-btn danger btn-delete" title="Remove" data-id="${p.id}">🗑</button>
        </div>
    `;

    row.querySelector(".btn-check").addEventListener("click", e => scanProduct(p.id, e.currentTarget));
    row.querySelector(".btn-delete").addEventListener("click", () => deleteProduct(p.id));
    return row;
}

// ═══════════════════════════════════════════════════
//  SPARKLINE SVG
// ═══════════════════════════════════════════════════
function generateSparklineSVG(history, targetPrice, W = 60, H = 28) {
    if (!history || history.length === 0) return "";
    const P = 3;
    const prices = history.map(h => h.price);
    const min   = Math.min(...prices, targetPrice) * 0.95;
    const max   = Math.max(...prices, targetPrice) * 1.05;
    const range = max - min || 1;

    const pts = prices.map((price, i) => ({
        x: P + (i / Math.max(prices.length - 1, 1)) * (W - P * 2),
        y: H - P - ((price - min) / range) * (H - P * 2)
    }));

    const pathD = pts.length === 1
        ? `M ${P} ${H/2} L ${W-P} ${H/2}`
        : `M ${pts[0].x} ${pts[0].y} ` + pts.slice(1).map(p => `L ${p.x} ${p.y}`).join(" ");

    const isGood = targetPrice >= prices[prices.length - 1];
    const color  = isGood ? "var(--accent)" : "var(--accent-blue)";
    const gid    = `g${Math.random().toString(36).slice(2,8)}`;

    const areaD = `${pathD} L ${pts[pts.length-1].x} ${H} L ${pts[0].x} ${H} Z`;

    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="overflow:visible">
        <defs>
            <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="${color}" stop-opacity=".25"/>
                <stop offset="100%" stop-color="${color}" stop-opacity="0"/>
            </linearGradient>
        </defs>
        <path d="${areaD}" fill="url(#${gid})"/>
        <path d="${pathD}" stroke="${color}" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="${pts[pts.length-1].x}" cy="${pts[pts.length-1].y}" r="2.5" fill="${color}"/>
    </svg>`;
}

// ═══════════════════════════════════════════════════
//  RENDER LOGS (event stream)
// ═══════════════════════════════════════════════════
function renderLogs(logs) {
    if (JSON.stringify(logs) === JSON.stringify(logsCache)) return;
    logsCache = logs;
    consoleBox.innerHTML = "";

    if (logs.length === 0) {
        consoleBox.innerHTML = '<div class="console-line system-line">[SYSTEM] Waiting for events…</div>';
        return;
    }

    logs.forEach(log => {
        const line = document.createElement("div");
        line.className = "console-line";
        line.textContent = log;

        if      (log.includes("🚨 ALERT"))                                               line.classList.add("alert-line");
        else if (log.includes("Error") || log.includes("failed"))                         line.classList.add("error-line");
        else if (log.includes("Added") || log.includes("success") || log.includes("saved")) line.classList.add("success-line");
        else if (log.includes("Warning"))                                                 line.classList.add("warning-line");
        else if (log.includes("Scraped"))                                                 line.classList.add("info-line");
        else                                                                              line.classList.add("system-line");

        consoleBox.appendChild(line);
    });
    consoleBox.scrollTop = consoleBox.scrollHeight;
}

// ═══════════════════════════════════════════════════
//  UTILITIES
// ═══════════════════════════════════════════════════
function animateCount(el, target) {
    if (!el) return;
    const start = parseInt(el.textContent) || 0;
    if (start === target) return;
    const step  = target > start ? 1 : -1;
    const delay = Math.max(16, Math.round(250 / Math.abs(target - start)));
    let cur = start;
    const t = setInterval(() => {
        cur += step;
        el.textContent = cur;
        if (cur === target) clearInterval(t);
    }, delay);
}

function formatTimeAgo(ts) {
    const diff = Math.floor((Date.now() - ts) / 1000);
    if (diff < 60)   return "just now";
    if (diff < 3600) return `${Math.floor(diff/60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff/3600)}h ago`;
    return `${Math.floor(diff/86400)}d ago`;
}

function showToast(message) {
    toastMessage.textContent = message;
    toast.classList.remove("hidden");
    if (window._toastTimer) clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => toast.classList.add("hidden"), 3500);
}

function setButtonLoading(btn, isLoading, text) {
    if (!btn) return;
    if (isLoading) {
        btn.disabled = true;
        btn.dataset.orig = btn.innerHTML;
        btn.innerHTML = `<span style="opacity:.65">${text}</span>`;
    } else {
        btn.disabled = false;
        btn.innerHTML = btn.dataset.orig || text;
    }
}
