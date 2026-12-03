(() => {
    "use strict";

    const HUB_WORKSPACE_KEY = "all dashboards";
    const HUB_ROOT_ID = "dd-hub-root";
    const STORAGE_TAB_KEY = "dd_hub_active_tab";
    const STORAGE_INTERVAL_KEY = "dd_hub_refresh_ms";

    const DASHBOARD_TABS = [
        {
            id: "production1",
            label: "Sales & Customers",
            group: "prod",
            page: "production1",
            reload: (w) => w && w.production1_dashboard && w.production1_dashboard.load_data()
        },
        {
            id: "sales_dashboard2",
            label: "Margin & Realisation",
            group: "fin",
            page: "sales_dashboard2",
            reload: (w) => w && w.sales_dashboard2 && w.sales_dashboard2.load_data()
        },
        {
            id: "cashflow",
            label: "Cash Flow",
            group: "fin",
            page: "cashflow",
            reload: (w) => w && w.cashflow_dashboard && w.cashflow_dashboard.load_data()
        },
        {
            id: "receivables2",
            label: "Receivables",
            group: "fin",
            page: "receivables2",
            reload: (w) => w && w.receivables2 && w.receivables2.load_kpis()
        },
        {
            id: "payable2",
            label: "Payables",
            group: "fin",
            page: "payable2",
            reload: (w) => w && w.payable2 && w.payable2.load_kpis()
        },
        {
            id: "accounting2",
            label: "Profit & Loss",
            group: "fin",
            page: "accounting2",
            reload: (w) => w && typeof w._accounting2_reload === "function" && w._accounting2_reload()
        }
    ];

    const PAGE_HANDLERS = {};
    let origEchartsInit = null;
    let state = {
        activeTabId: loadStoredTab(),
        refreshMs: loadStoredInterval(),
        activeWrapper: null,
        activeTabCfg: null,
        customActions: [],
        refreshTimer: null,
        resizeObserver: null,
        wsMutationObserver: null,
        hostMutationObserver: null,
        observedHostEl: null,
        mountSeq: 0,
        wasVisible: false,
        echartsReady: false
    };

    function loadStoredTab() {
        try {
            let val = window.sessionStorage.getItem(STORAGE_TAB_KEY);
            if (val && DASHBOARD_TABS.some((t) => t.id === val)) {
                return val;
            }
        } catch (e) {}
        return DASHBOARD_TABS[0].id;
    }

    function saveStoredTab(tabId) {
        try {
            window.sessionStorage.setItem(STORAGE_TAB_KEY, tabId);
        } catch (e) {}
    }

    function loadStoredInterval() {
        try {
            let raw = window.localStorage.getItem(STORAGE_INTERVAL_KEY);
            if (raw !== null && !isNaN(Number(raw))) {
                return Math.max(0, Number(raw));
            }
        } catch (e) {}
        return 30000; // Default 30s live auto-refresh
    }

    function saveStoredInterval(ms) {
        try {
            window.localStorage.setItem(STORAGE_INTERVAL_KEY, String(ms));
        } catch (e) {}
    }

    function normalizeToken(val) {
        return String(val || "")
            .toLowerCase()
            .replace(/[-_]+/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    }

    function isAllDashboardsRoute() {
        if (!window.frappe || typeof frappe.get_route !== "function") return false;
        const route = frappe.get_route();
        if (!route || !route.length) return false;
        const r0 = normalizeToken(route[0]);
        const r1 = normalizeToken(route[1]);
        return (
            r0 === HUB_WORKSPACE_KEY ||
            ((r0 === "workspaces" || r0 === "workspace") && r1 === HUB_WORKSPACE_KEY)
        );
    }

    function getWorkspaceSectionEl() {
        const wsPage = document.getElementById("page-Workspaces");
        if (!wsPage) return null;
        return (
            wsPage.querySelector(".layout-main-section-wrapper .layout-main-section") ||
            wsPage.querySelector(".layout-main-section")
        );
    }

    function isSectionVisible(el) {
        if (!el || !el.isConnected) return false;
        const wsPage = document.getElementById("page-Workspaces");
        if (!wsPage) return false;
        const wsStyle = window.getComputedStyle(wsPage);
        if (wsStyle.display === "none" || wsStyle.visibility === "hidden") return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 40;
    }

    function disposeStageCharts(stageEl) {
        if (!stageEl || typeof window.echarts === "undefined") return;
        const nodes = stageEl.querySelectorAll("div");
        nodes.forEach((el) => {
            try {
                const inst = window.echarts.getInstanceByDom(el);
                if (inst) {
                    // Prevent orphaned window resize callbacks in legacy pages from logging after disposal
                    inst.resize = function () {};
                    if (typeof inst.isDisposed !== "function" || !inst.isDisposed()) {
                        inst.dispose();
                    }
                }
            } catch (e) {}
        });
    }

    function resizeStageCharts() {
        const stage = document.getElementById("dd-hub-stage-body");
        if (!stage || !isSectionVisible(stage) || typeof window.echarts === "undefined") return;
        const nodes = stage.querySelectorAll("div");
        nodes.forEach((el) => {
            try {
                const inst = window.echarts.getInstanceByDom(el);
                if (inst && (typeof inst.isDisposed !== "function" || !inst.isDisposed())) {
                    if (el.offsetWidth > 0 && el.offsetHeight > 0) {
                        inst.resize();
                    }
                }
            } catch (e) {}
        });
    }

    function patchEchartsForHub() {
        if (typeof window.echarts === "undefined" || origEchartsInit) return;
        origEchartsInit = window.echarts.init;
        window.echarts.init = function (dom, theme, opts) {
            if (!dom || !dom.isConnected) {
                return {
                    setOption: () => {},
                    resize: () => {},
                    dispose: () => {},
                    on: () => {},
                    off: () => {},
                    clear: () => {}
                };
            }
            try {
                const existing = window.echarts.getInstanceByDom(dom);
                if (existing && (typeof existing.isDisposed !== "function" || !existing.isDisposed())) {
                    existing.resize = function () {};
                    existing.dispose();
                }
            } catch (e) {}
            return origEchartsInit.call(window.echarts, dom, theme, opts);
        };
    }

    function restoreEchartsAfterHub() {
        if (origEchartsInit && typeof window.echarts !== "undefined") {
            window.echarts.init = origEchartsInit;
            origEchartsInit = null;
        }
    }

    function ensureECharts(cb) {
        if (typeof window.echarts !== "undefined") {
            state.echartsReady = true;
            patchEchartsForHub();
            cb();
            return;
        }
        frappe.require("/assets/deenaj_dashboard/js/echarts.min.js", () => {
            state.echartsReady = true;
            patchEchartsForHub();
            cb();
        });
    }

    function loadPageHandler(pageName, cb) {
        if (PAGE_HANDLERS[pageName] && typeof PAGE_HANDLERS[pageName].on_page_load === "function") {
            cb(null, PAGE_HANDLERS[pageName]);
            return;
        }

        // If standalone page was already opened in this session, reuse its handlers directly
        if (frappe.pages[pageName] && typeof frappe.pages[pageName].on_page_load === "function") {
            PAGE_HANDLERS[pageName] = {
                on_page_load: frappe.pages[pageName].on_page_load,
                on_page_show: frappe.pages[pageName].on_page_show
            };
            cb(null, PAGE_HANDLERS[pageName]);
            return;
        }

        const runWithPageDoc = () => {
            const pdoc = locals.Page && locals.Page[pageName];
            const script = pdoc && (pdoc.__script || pdoc.script);
            if (!script) {
                cb(new Error(`Unable to load page script for "${pageName}".`));
                return;
            }

            // Capture on_page_load without leaving non-DOM object inside frappe.pages[pageName]
            const hadDomPage = Boolean(document.getElementById("page-" + pageName));
            const prevEntry = frappe.pages[pageName];
            if (!hadDomPage) {
                frappe.pages[pageName] = {};
            }

            try {
                frappe.dom.eval(script);
                if (pdoc.style) {
                    frappe.dom.set_style(pdoc.style);
                }
                const entry = frappe.pages[pageName];
                if (!entry || typeof entry.on_page_load !== "function") {
                    cb(new Error(`Page "${pageName}" did not register an on_page_load handler.`));
                    return;
                }
                PAGE_HANDLERS[pageName] = {
                    on_page_load: entry.on_page_load,
                    on_page_show: entry.on_page_show
                };
                cb(null, PAGE_HANDLERS[pageName]);
            } catch (err) {
                cb(err);
            } finally {
                if (!hadDomPage) {
                    if (prevEntry === undefined) {
                        delete frappe.pages[pageName];
                    } else {
                        frappe.pages[pageName] = prevEntry;
                    }
                }
            }
        };

        frappe.model.with_doctype("Page", () => {
            if (locals.Page && locals.Page[pageName] && (locals.Page[pageName].__script || locals.Page[pageName].script)) {
                runWithPageDoc();
            } else {
                frappe.call({
                    method: "frappe.desk.desk_page.getpage",
                    args: { name: pageName },
                    callback: () => runWithPageDoc(),
                    error: () => cb(new Error(`Failed to fetch page "${pageName}" from server.`))
                });
            }
        });
    }

    function updateTimestampBadge() {
        const el = document.getElementById("dd-hub-live-text");
        if (!el) return;
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, "0");
        const mm = String(now.getMinutes()).padStart(2, "0");
        const ss = String(now.getSeconds()).padStart(2, "0");
        const modeTxt = state.refreshMs > 0 ? `Live ${Math.round(state.refreshMs / 1000)}s` : "Manual";
        el.textContent = `${modeTxt} · ${hh}:${mm}:${ss}`;

        const pill = document.getElementById("dd-hub-live-pill");
        if (pill) {
            pill.classList.toggle("paused", state.refreshMs <= 0);
        }
    }

    function renderCustomActionButtons() {
        const host = document.getElementById("dd-hub-extra-actions");
        if (!host) return;
        host.innerHTML = "";
        state.customActions.forEach((act) => {
            if (!act || !act.label || typeof act.fn !== "function") return;
            // Refresh is already built into the Hub bar cleanly
            if (act.label.toLowerCase() === "refresh") return;
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = act.isPrimary ? "dd-hub-btn primary" : "dd-hub-btn";
            btn.textContent = act.label;
            btn.addEventListener("click", (e) => {
                e.preventDefault();
                act.fn();
            });
            host.appendChild(btn);
        });
    }

    function createStageHostAdapter(stageBodyEl) {
        stageBodyEl.innerHTML = "";

        const fakeWrapper = document.createElement("div");
        fakeWrapper.className = "dd-hub-hosted-wrapper";
        fakeWrapper.style.width = "100%";

        const fakeMainSection = document.createElement("div");
        fakeMainSection.className = "layout-main-section";
        fakeMainSection.style.width = "100%";
        fakeWrapper.appendChild(fakeMainSection);
        stageBodyEl.appendChild(fakeWrapper);

        const $target = $(fakeMainSection);
        state.customActions = [];

        const mockPage = {
            main: fakeMainSection,
            body: fakeMainSection,
            wrapper: fakeWrapper,
            $main: $target,
            $body: $target,
            $title_area: $("<div>"),
            set_title: () => {},
            set_title_sub: () => {},
            set_indicator: () => {},
            clear_indicator: () => {},
            set_primary_action: (label, click) => {
                state.customActions.push({ label, fn: click, isPrimary: true });
                renderCustomActionButtons();
            },
            set_secondary_action: (label, click) => {
                state.customActions.push({ label, fn: click, isPrimary: false });
                renderCustomActionButtons();
            },
            clear_primary_action: () => {
                state.customActions = state.customActions.filter((a) => !a.isPrimary);
                renderCustomActionButtons();
            },
            clear_secondary_action: () => {
                state.customActions = state.customActions.filter((a) => a.isPrimary);
                renderCustomActionButtons();
            },
            add_inner_button: (label, click) => {
                state.customActions.push({ label, fn: click, isPrimary: false });
                renderCustomActionButtons();
            },
            clear_inner_toolbar: () => {
                state.customActions = [];
                renderCustomActionButtons();
            },
            add_field: () => ({ $wrapper: $("<div>") })
        };

        return { fakeWrapper, mockPage };
    }

    function mountActiveTab(forceReinit = false) {
        const tab = DASHBOARD_TABS.find((t) => t.id === state.activeTabId) || DASHBOARD_TABS[0];
        const stageBody = document.getElementById("dd-hub-stage-body");
        if (!stageBody || !isSectionVisible(stageBody)) return;

        // Update active pill & standalone link
        document.querySelectorAll("#dd-hub-tabs .dd-hub-tab").forEach((btn) => {
            btn.classList.toggle("active", btn.dataset.tabId === tab.id);
        });
        const popLink = document.getElementById("dd-hub-popout-link");
        if (popLink) {
            popLink.href = "/app/" + encodeURIComponent(tab.page);
        }

        // If same tab is already mounted and supports smooth in-place refresh, use that!
        if (
            !forceReinit &&
            state.activeTabCfg &&
            state.activeTabCfg.id === tab.id &&
            state.activeWrapper &&
            state.activeWrapper.isConnected &&
            typeof tab.reload === "function"
        ) {
            tab.reload(state.activeWrapper);
            updateTimestampBadge();
            window.setTimeout(resizeStageCharts, 180);
            return;
        }

        const seq = ++state.mountSeq;
        disposeStageCharts(stageBody);
        stageBody.innerHTML = `<div class="dd-hub-stage-loading"><i class="fa fa-spinner fa-spin"></i> Loading ${frappe.utils.escape_html(tab.label)}...</div>`;

        ensureECharts(() => {
            loadPageHandler(tab.page, (err, handler) => {
                if (seq !== state.mountSeq) return;
                const currentStage = document.getElementById("dd-hub-stage-body");
                if (!currentStage || !isSectionVisible(currentStage)) return;

                if (err) {
                    currentStage.innerHTML = `<div class="dd-hub-stage-error">${frappe.utils.escape_html(err.message || String(err))}</div>`;
                    return;
                }

                const { fakeWrapper, mockPage } = createStageHostAdapter(currentStage);
                const origMakeAppPage = frappe.ui.make_app_page;

                try {
                    frappe.ui.make_app_page = function () {
                        return mockPage;
                    };
                    handler.on_page_load(fakeWrapper);
                    state.activeWrapper = fakeWrapper;
                    state.activeTabCfg = tab;
                    updateTimestampBadge();
                } catch (mountErr) {
                    currentStage.innerHTML = `<div class="dd-hub-stage-error">Failed to render ${frappe.utils.escape_html(tab.label)}: ${frappe.utils.escape_html(mountErr.message || String(mountErr))}</div>`;
                } finally {
                    frappe.ui.make_app_page = origMakeAppPage;
                }

                // Trigger follow-up resizes once async charts paint
                [120, 400, 900].forEach((ms) => {
                    window.setTimeout(() => {
                        if (seq === state.mountSeq) resizeStageCharts();
                    }, ms);
                });
            });
        });
    }

    function refreshActiveTab(isAuto = false) {
        if (!isAllDashboardsRoute()) return;
        const stageBody = document.getElementById("dd-hub-stage-body");
        if (!stageBody || !isSectionVisible(stageBody)) return;

        const tab = state.activeTabCfg || DASHBOARD_TABS.find((t) => t.id === state.activeTabId);
        if (!tab) return;

        if (state.activeWrapper && state.activeWrapper.isConnected && typeof tab.reload === "function") {
            tab.reload(state.activeWrapper);
            updateTimestampBadge();
            window.setTimeout(resizeStageCharts, 200);
        } else if (!isAuto || !state.activeWrapper || !state.activeWrapper.isConnected) {
            mountActiveTab(true);
        } else {
            // Re-mount cleanly for pages without an in-place reload handler on timer
            mountActiveTab(true);
        }
    }

    function restartAutoRefreshTimer() {
        if (state.refreshTimer) {
            window.clearInterval(state.refreshTimer);
            state.refreshTimer = null;
        }
        updateTimestampBadge();
        if (state.refreshMs > 0) {
            state.refreshTimer = window.setInterval(() => {
                if (document.hidden) return;
                if (!isAllDashboardsRoute()) return;
                refreshActiveTab(true);
            }, state.refreshMs);
        }
    }

    function buildHubDom(hostSection) {
        // Hide Frappe's workspace editor blocks strictly inside #page-Workspaces
        $(hostSection)
            .addClass("dd-hub-active-host")
            .children()
            .not("#" + HUB_ROOT_ID)
            .hide();

        let root = document.getElementById(HUB_ROOT_ID);
        if (root) {
            if (root.parentElement !== hostSection || hostSection.firstElementChild !== root) {
                hostSection.insertBefore(root, hostSection.firstElementChild);
            }
            return root;
        }

        root = document.createElement("div");
        root.id = HUB_ROOT_ID;

        const tabsHtml = DASHBOARD_TABS.map((t) => {
            const activeCls = t.id === state.activeTabId ? "active" : "";
            return `
                <button type="button" class="dd-hub-tab ${activeCls}" data-tab-id="${frappe.utils.escape_html(t.id)}">
                    <span class="dd-hub-tab-dot ${t.group}"></span>
                    <span>${frappe.utils.escape_html(t.label)}</span>
                </button>
            `;
        }).join("");

        root.innerHTML = `
            <div class="dd-hub-header">
                <div class="dd-hub-top-row">
                    <div class="dd-hub-brand">
                        <h2 class="dd-hub-title">Deenaj Analytics Hub</h2>
                        <span id="dd-hub-live-pill" class="dd-hub-live-pill">
                            <span class="dd-hub-live-dot"></span>
                            <span id="dd-hub-live-text">Live</span>
                        </span>
                    </div>
                    <div class="dd-hub-controls">
                        <div id="dd-hub-extra-actions" style="display:inline-flex; gap:6px;"></div>
                        <select id="dd-hub-interval-select" class="dd-hub-interval-select" title="Continuous auto-refresh interval">
                            <option value="15000">Auto: 15s</option>
                            <option value="30000">Auto: 30s</option>
                            <option value="60000">Auto: 60s</option>
                            <option value="0">Auto: Off</option>
                        </select>
                        <button type="button" id="dd-hub-refresh-btn" class="dd-hub-btn">
                            <i class="fa fa-refresh"></i>
                            <span>Refresh</span>
                        </button>
                        <a id="dd-hub-popout-link" href="/app/${encodeURIComponent(state.activeTabId)}" class="dd-hub-btn" title="Open active dashboard full-page">
                            <span>Open Full Page ↗</span>
                        </a>
                    </div>
                </div>
                <div id="dd-hub-tabs" class="dd-hub-tabs">${tabsHtml}</div>
            </div>
            <div class="dd-hub-stage-wrap">
                <div id="dd-hub-stage-body" class="dd-hub-stage-body"></div>
            </div>
        `;

        hostSection.insertBefore(root, hostSection.firstElementChild);

        const sel = document.getElementById("dd-hub-interval-select");
        if (sel) {
            sel.value = String(state.refreshMs);
            sel.addEventListener("change", () => {
                state.refreshMs = Math.max(0, Number(sel.value) || 0);
                saveStoredInterval(state.refreshMs);
                restartAutoRefreshTimer();
            });
        }

        const refBtn = document.getElementById("dd-hub-refresh-btn");
        if (refBtn) {
            refBtn.addEventListener("click", () => refreshActiveTab(false));
        }

        const tabsBar = document.getElementById("dd-hub-tabs");
        if (tabsBar) {
            tabsBar.addEventListener("click", (e) => {
                const btn = e.target.closest(".dd-hub-tab");
                if (!btn) return;
                const tabId = btn.dataset.tabId;
                if (!tabId || tabId === state.activeTabId) return;
                state.activeTabId = tabId;
                saveStoredTab(tabId);
                state.activeWrapper = null;
                state.activeTabCfg = null;
                mountActiveTab(true);
            });
        }

        // Observe stage resizes so returning from hidden DocType views never leaves 0x0 ECharts canvases
        const stageBody = document.getElementById("dd-hub-stage-body");
        if (stageBody && typeof window.ResizeObserver !== "undefined") {
            if (state.resizeObserver) state.resizeObserver.disconnect();
            state.resizeObserver = new window.ResizeObserver(() => {
                resizeStageCharts();
            });
            state.resizeObserver.observe(stageBody);
        }

        restartAutoRefreshTimer();
        return root;
    }

    function teardownHubDom() {
        const wsSection = getWorkspaceSectionEl();
        const root = document.getElementById(HUB_ROOT_ID);
        if (root) {
            const stageBody = document.getElementById("dd-hub-stage-body");
            if (stageBody) disposeStageCharts(stageBody);
            root.remove();
        }
        if (wsSection) {
            $(wsSection).removeClass("dd-hub-active-host");
            // Only un-hide Frappe's default Workspace blocks if we are on another workspace
            $(wsSection).find(".codex-editor, .workspace-page-header, .widget-group").show();
            $(wsSection).children().show();
        }
        restoreEchartsAfterHub();
        if (state.resizeObserver) {
            state.resizeObserver.disconnect();
            state.resizeObserver = null;
        }
        if (state.refreshTimer) {
            window.clearInterval(state.refreshTimer);
            state.refreshTimer = null;
        }
        state.activeWrapper = null;
        state.activeTabCfg = null;
        state.wasVisible = false;
    }

    function ensureWorkspaceObservers() {
        const wsPage = document.getElementById("page-Workspaces");
        if (wsPage && !state.wsMutationObserver) {
            state.wsMutationObserver = new window.MutationObserver(() => {
                if (isAllDashboardsRoute()) {
                    syncHubState();
                }
            });
            state.wsMutationObserver.observe(wsPage, {
                attributes: true,
                attributeFilter: ["style", "class"]
            });
        }

        const wsSection = getWorkspaceSectionEl();
        if (wsSection && state.observedHostEl !== wsSection) {
            if (state.hostMutationObserver) {
                state.hostMutationObserver.disconnect();
            }
            state.observedHostEl = wsSection;
            state.hostMutationObserver = new window.MutationObserver(() => {
                if (!isAllDashboardsRoute()) return;
                if (!document.getElementById(HUB_ROOT_ID)) {
                    syncHubState();
                } else {
                    $(wsSection).children().not("#" + HUB_ROOT_ID).hide();
                }
            });
            state.hostMutationObserver.observe(wsSection, { childList: true });
        }
    }

    function syncHubState() {
        if (!isAllDashboardsRoute()) {
            teardownHubDom();
            return;
        }

        ensureWorkspaceObservers();

        const wsSection = getWorkspaceSectionEl();
        if (!wsSection || !isSectionVisible(wsSection)) {
            state.wasVisible = false;
            return;
        }

        const returningFromHidden = !state.wasVisible;
        state.wasVisible = true;

        const existingRoot = document.getElementById(HUB_ROOT_ID);
        buildHubDom(wsSection);

        if (!existingRoot || !state.activeWrapper || !state.activeWrapper.isConnected) {
            mountActiveTab(true);
        } else if (returningFromHidden) {
            // Returned cleanly from a DocType Form/List: keep live UI non-blank, resize charts, and refresh data!
            resizeStageCharts();
            refreshActiveTab(false);
        }
    }

    function scheduleSync() {
        if (!isAllDashboardsRoute()) {
            teardownHubDom();
            return;
        }
        [0, 60, 200, 500].forEach((delay) => {
            window.setTimeout(syncHubState, delay);
        });
    }

    // Hook every Frappe Desk SPA transition + Browser history/visibility events
    if (window.frappe && frappe.router) {
        frappe.router.on("change", scheduleSync);
    }

    if (window.jQuery) {
        jQuery(document).on("page-change.dd-hub workspace-render.dd-hub", scheduleSync);
        jQuery(document).on("show.dd-hub", "#page-Workspaces", scheduleSync);
    }

    window.addEventListener("popstate", scheduleSync);
    window.addEventListener("pageshow", scheduleSync);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden && isAllDashboardsRoute()) {
            scheduleSync();
        }
    });

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", scheduleSync, { once: true });
    } else {
        scheduleSync();
    }
})();
