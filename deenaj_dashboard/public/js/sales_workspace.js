(() => {
    "use strict";

    const SALES_CONTAINER_ID = "deenaj-sales-dashboard-workspace-container";

    function isSellingWorkspace() {
        if (!window.frappe || !frappe.get_route) return false;
        const route = frappe.get_route();
        if (!route || route.length === 0) return false;

        let r0 = (route[0] || "").toLowerCase().replace(/[-_]/g, " ").trim();
        let r1 = (route[1] || "").toLowerCase().replace(/[-_]/g, " ").trim();

        return (
            r0 === "selling" ||
            ((r0 === "workspaces" || r0 === "workspace") && r1 === "selling")
        );
    }

    function findWorkspaceContainer() {
        return (
            document.querySelector(".layout-main-section-wrapper .layout-main-section") ||
            document.querySelector(".layout-main-section") ||
            document.querySelector(".page-body") ||
            document.querySelector(".page-container")
        );
    }

    function renderSalesWorkspace() {
        const workspace = findWorkspaceContainer();
        if (!workspace) return;

        let container = workspace.querySelector("#" + SALES_CONTAINER_ID);
        if (!container) {
            container = document.createElement("div");
            container.id = SALES_CONTAINER_ID;
            container.style.width = "100%";
            container.style.marginBottom = "24px";

            // On Selling workspace, hide redundant quick access shortcut button
            $(workspace).find("[shortcut_name='Sales Dashboard']").closest(".widget").hide();

            if (workspace.firstElementChild) {
                workspace.insertBefore(container, workspace.firstElementChild);
            } else {
                workspace.appendChild(container);
            }
        } else {
            // Ensure container remains at top
            if (workspace.firstElementChild !== container) {
                workspace.insertBefore(container, workspace.firstElementChild);
            }
        }

        // Initialize dashboard instance if not yet mounted or container is empty
        if (!container.dataset.mounted || container.children.length === 0) {
            container.dataset.mounted = "true";

            function initDashboard() {
                if (window.SalesDashboard) {
                    new window.SalesDashboard({ body: container });
                }
            }

            if (window.SalesDashboard && typeof echarts !== "undefined") {
                initDashboard();
            } else {
                frappe.require([
                    "/assets/deenaj_dashboard/js/echarts.min.js",
                    "/assets/deenaj_dashboard/js/sales_dashboard.js"
                ], function() {
                    initDashboard();
                });
            }
        }
    }

    function removeSalesWorkspace() {
        let el = document.getElementById(SALES_CONTAINER_ID);
        if (el) {
            el.remove();
        }
        $(".layout-main-section").find(".codex-editor, .workspace-page-header, .widget-group").show();
    }

    function scheduleRender() {
        if (!isSellingWorkspace()) {
            removeSalesWorkspace();
            return;
        }

        [50, 150, 300, 600, 1000].forEach((delay) => {
            window.setTimeout(function () {
                if (isSellingWorkspace()) {
                    renderSalesWorkspace();
                }
            }, delay);
        });
    }

    // Frappe Desk Route Observers
    if (window.frappe && frappe.router) {
        frappe.router.on("change", scheduleRender);
    }

    if (window.jQuery) {
        jQuery(document).on("page-change.sales-workspace", scheduleRender);
        jQuery(document).on("workspace-render", scheduleRender);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", scheduleRender, { once: true });
    } else {
        scheduleRender();
    }
})();
