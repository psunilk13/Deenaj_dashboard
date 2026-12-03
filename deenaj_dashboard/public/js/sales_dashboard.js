frappe.provide("frappe.pages");
frappe.pages['sales_dashboard'] = frappe.pages['sales_dashboard'] || {};
frappe.pages['sales_dashboard'].on_page_load = function(wrapper) {
    var page = frappe.ui.make_app_page({
        parent: wrapper,
        title: __('Sales Dashboard'),
        single_column: true
    });

    // Initialize Dashboard Manager
    wrapper.sales_dashboard = new SalesDashboard(page);
};

frappe.pages['sales_dashboard'].on_page_show = function(wrapper) {
    if (wrapper && wrapper.sales_dashboard) {
        wrapper.sales_dashboard.load_dashboard_data();
    }
};

class SalesDashboard {
    constructor(page) {
        this.page = page;
        this.currency = 'INR';
        this.charts = {};
        this.rawData = null;
        this.searchQuery = '';
        this.statusFilter = 'unpaid';
        
        this.init();
    }

    init() {
        this.setup_layout();
        this.bind_events();
        this.load_meta_and_data();
        this.setup_resize_listener();
    }

    setup_layout() {
        let todayStr = frappe.datetime.get_today();
        let monthStartStr = frappe.datetime.month_start();

        let html = `
        <div class="sales-dashboard-container" style="padding: 12px 18px 30px; background-color: var(--bg-color, #f8fafc); min-height: 100vh;">
            
            <!-- STYLES -->
            <style>
                .sales-dashboard-container {
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                    color: var(--text-color, #1e293b);
                }
                .sd-card {
                    background: var(--card-bg, #ffffff);
                    border: 1px solid var(--border-color, #e2e8f0);
                    border-radius: 10px;
                    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
                    transition: transform 0.15s ease, box-shadow 0.15s ease;
                }
                .sd-card:hover {
                    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.07);
                }
                .sd-filter-bar {
                    background: var(--card-bg, #ffffff);
                    border: 1px solid var(--border-color, #e2e8f0);
                    border-radius: 10px;
                    padding: 12px 16px;
                    margin-bottom: 18px;
                    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.03);
                }
                .sd-kpi-grid {
                    display: grid;
                    grid-template-columns: repeat(5, 1fr);
                    gap: 14px;
                    margin-bottom: 20px;
                }
                @media (max-width: 1200px) {
                    .sd-kpi-grid { grid-template-columns: repeat(3, 1fr); }
                }
                @media (max-width: 768px) {
                    .sd-kpi-grid { grid-template-columns: 1fr; }
                }
                .sd-kpi-card {
                    padding: 16px;
                    position: relative;
                    overflow: hidden;
                    border-top: 3px solid transparent;
                }
                .sd-kpi-card.accent-red    { border-top-color: #ef4444; }
                .sd-kpi-card.accent-green  { border-top-color: #10b981; }
                .sd-kpi-card.accent-blue   { border-top-color: #3b82f6; }
                .sd-kpi-card.accent-indigo { border-top-color: #6366f1; }
                .sd-kpi-card.accent-amber  { border-top-color: #f59e0b; }
                
                .sd-kpi-label {
                    font-size: 11px;
                    font-weight: 700;
                    text-transform: uppercase;
                    letter-spacing: 0.5px;
                    color: var(--text-muted, #64748b);
                    margin-bottom: 6px;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                }
                .sd-kpi-value {
                    font-size: 20px;
                    font-weight: 800;
                    color: var(--text-color, #0f172a);
                    line-height: 1.2;
                    margin-bottom: 4px;
                }
                .sd-kpi-subtext {
                    font-size: 11px;
                    color: var(--text-muted, #64748b);
                    line-height: 1.3;
                }
                .sd-quick-btn {
                    padding: 3px 10px;
                    font-size: 11px;
                    border-radius: 6px;
                    border: 1px solid var(--border-color, #cbd5e1);
                    background: var(--control-bg, #ffffff);
                    color: var(--text-color, #334155);
                    cursor: pointer;
                    transition: all 0.15s ease;
                }
                .sd-quick-btn:hover, .sd-quick-btn.active {
                    background: var(--primary-color, #002D3A);
                    border-color: var(--primary-color, #002D3A);
                    color: #ffffff;
                }
                .sd-table {
                    width: 100%;
                    border-collapse: separate;
                    border-spacing: 0;
                    font-size: 12px;
                }
                .sd-table-scroll {
                    width: 100%;
                    max-height: 440px;
                    overflow-y: auto;
                    overflow-x: auto;
                    border: 1px solid var(--border-color, #e2e8f0);
                    border-radius: 8px;
                }
                .sd-table-scroll thead th {
                    position: sticky;
                    top: 0;
                    z-index: 3;
                    background: var(--table-header-bg, #f8fafc) !important;
                    box-shadow: inset 0 -1px 0 var(--border-color, #e2e8f0);
                }
                .sd-table-scroll tfoot td {
                    position: sticky;
                    bottom: 0;
                    z-index: 3;
                    background: var(--table-header-bg, #f8fafc) !important;
                    box-shadow: inset 0 1px 0 var(--border-color, #cbd5e1);
                }
                .sd-table th {
                    background: var(--table-header-bg, #f8fafc);
                    color: var(--text-muted, #475569);
                    font-weight: 600;
                    padding: 8px 10px;
                    border-bottom: 1px solid var(--border-color, #e2e8f0);
                    text-align: left;
                    font-size: 11px;
                    text-transform: uppercase;
                    letter-spacing: 0.3px;
                }
                .sd-table td {
                    padding: 8px 10px;
                    border-bottom: 1px solid var(--border-color, #f1f5f9);
                    color: var(--text-color, #1e293b);
                    vertical-align: middle;
                }
                .sd-table tbody tr:hover {
                    background-color: rgba(0, 45, 58, 0.03);
                }
                .sd-table tfoot td {
                    background: var(--table-header-bg, #f8fafc);
                    font-weight: 700;
                    border-top: 2px solid var(--border-color, #cbd5e1);
                    padding: 10px;
                }
                .sd-badge {
                    display: inline-block;
                    padding: 2px 6px;
                    border-radius: 4px;
                    font-size: 10px;
                    font-weight: 600;
                }
                .sd-badge-success { background: #dcfce7; color: #15803d; }
                .sd-badge-danger  { background: #fee2e2; color: #b91c1c; }
                .sd-badge-warning { background: #fef3c7; color: #b45309; }
                .sd-badge-info    { background: #e0f2fe; color: #0369a1; }
                
                .sd-tab-btn {
                    padding: 6px 14px;
                    font-size: 12px;
                    font-weight: 600;
                    border: none;
                    background: transparent;
                    color: var(--text-muted, #64748b);
                    border-bottom: 2px solid transparent;
                    cursor: pointer;
                }
                .sd-tab-btn.active {
                    color: var(--primary-color, #002D3A);
                    border-bottom-color: var(--primary-color, #002D3A);
                }
            </style>

            <!-- 1. DYNAMIC FILTER BAR -->
            <div class="sd-filter-bar">
                <div style="display: flex; flex-wrap: wrap; gap: 12px; justify-content: space-between; align-items: center;">
                    
                    <!-- Date Pickers & Quick Presets -->
                    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px;">
                        <span style="font-size: 12px; font-weight: 700; color: #475569; display: flex; align-items: center; gap: 4px;">
                            <i class="fa fa-calendar" style="color: #64748b;"></i> Date Filter:
                        </span>
                        
                        <div style="display: flex; align-items: center; gap: 4px;">
                            <input type="date" id="sd-from-date" class="form-control form-control-sm" style="width: 130px; height: 30px; font-size: 11px;" value="${monthStartStr}">
                            <span style="font-size: 11px; color: #94a3b8;">to</span>
                            <input type="date" id="sd-to-date" class="form-control form-control-sm" style="width: 130px; height: 30px; font-size: 11px;" value="${todayStr}">
                        </div>

                        <!-- Quick Presets -->
                        <div style="display: flex; gap: 4px; flex-wrap: wrap; margin-left: 6px;">
                            <button class="sd-quick-btn" data-preset="today">Today</button>
                            <button class="sd-quick-btn" data-preset="yesterday">Yesterday</button>
                            <button class="sd-quick-btn active" data-preset="this_month">This Month</button>
                            <button class="sd-quick-btn" data-preset="last_month">Last Month</button>
                            <button class="sd-quick-btn" data-preset="this_fy">This FY</button>
                            <button class="sd-quick-btn" data-preset="all_time">All Time</button>
                        </div>
                    </div>

                    <!-- Customer & Action Buttons -->
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <select id="sd-customer-filter" class="form-control form-control-sm" style="width: 180px; height: 30px; font-size: 11px;">
                            <option value="">All Customers</option>
                        </select>

                        <button id="sd-btn-apply" class="btn btn-primary btn-sm" style="height: 30px; padding: 4px 12px; font-size: 11px; display: flex; align-items: center; gap: 5px;">
                            <i class="fa fa-filter"></i> Apply
                        </button>
                        <button id="sd-btn-refresh" class="btn btn-default btn-sm" style="height: 30px; padding: 4px 10px; font-size: 11px;" title="Refresh Data">
                            <i class="fa fa-refresh"></i>
                        </button>
                    </div>

                </div>
            </div>

            <!-- 2. KPI SUMMARY CARDS (Top 5 Requirements) -->
            <div class="sd-kpi-grid">
                
                <!-- 1. Today Sales Amount -->
                <div class="sd-card sd-kpi-card accent-blue" id="card-sales-today" style="cursor: pointer;">
                    <div class="sd-kpi-label">
                        <span>Today's Sales</span>
                        <div style="display: flex; align-items: center; gap: 4px;">
                            <i class="fa fa-expand" style="font-size: 9px; opacity: 0.6;"></i>
                            <i class="fa fa-file-text-o text-primary"></i>
                        </div>
                    </div>
                    <div class="sd-kpi-value text-primary" id="kpi-today-sales">₹0.00</div>
                    <div class="sd-kpi-subtext" id="kpi-period-sales-sub">Loading...</div>
                </div>

                <!-- 2. Monthly Sales Amount -->
                <div class="sd-card sd-kpi-card accent-indigo" id="card-monthly-sales" style="cursor: pointer;">
                    <div class="sd-kpi-label">
                        <span>Monthly Sales</span>
                        <div style="display: flex; align-items: center; gap: 4px;">
                            <i class="fa fa-expand" style="font-size: 9px; opacity: 0.6;"></i>
                            <i class="fa fa-calendar-check-o text-info"></i>
                        </div>
                    </div>
                    <div class="sd-kpi-value" style="color: #4f46e5;" id="kpi-monthly-sales">₹0.00</div>
                    <div class="sd-kpi-subtext" id="kpi-monthly-sales-sub">Loading...</div>
                </div>

                <!-- 3. Outstanding Amount -->
                <div class="sd-card sd-kpi-card accent-red" id="card-outstanding" style="cursor: pointer;">
                    <div class="sd-kpi-label">
                        <span>Outstanding Amount</span>
                        <div style="display: flex; align-items: center; gap: 4px;">
                            <i class="fa fa-expand" style="font-size: 9px; opacity: 0.6;"></i>
                            <i class="fa fa-exclamation-circle text-danger"></i>
                        </div>
                    </div>
                    <div class="sd-kpi-value text-danger" id="kpi-outstanding-amount">₹0.00</div>
                    <div class="sd-kpi-subtext" id="kpi-outstanding-sub">Loading...</div>
                </div>

                <!-- 4. Quantity Sold & Active Customers -->
                <div class="sd-card sd-kpi-card accent-amber" id="card-period-qty" style="cursor: pointer;">
                    <div class="sd-kpi-label">
                        <span>Period Qty Sold</span>
                        <div style="display: flex; align-items: center; gap: 4px;">
                            <i class="fa fa-expand" style="font-size: 9px; opacity: 0.6;"></i>
                            <i class="fa fa-cubes text-warning"></i>
                        </div>
                    </div>
                    <div class="sd-kpi-value" style="color: #d97706;" id="kpi-period-qty">0</div>
                    <div class="sd-kpi-subtext" id="kpi-active-customers-sub">Loading...</div>
                </div>

                <!-- 5. Payment Today Received -->
                <div class="sd-card sd-kpi-card accent-green" id="card-payment-today" style="cursor: pointer;">
                    <div class="sd-kpi-label">
                        <span>Today's Collections</span>
                        <div style="display: flex; align-items: center; gap: 4px;">
                            <i class="fa fa-expand" style="font-size: 9px; opacity: 0.6;"></i>
                            <i class="fa fa-check-circle text-success"></i>
                        </div>
                    </div>
                    <div class="sd-kpi-value text-success" id="kpi-today-payment">₹0.00</div>
                    <div class="sd-kpi-subtext" id="kpi-period-payment-sub">Loading...</div>
                </div>

            </div>

            <!-- 3. VISUAL CHARTS ROW (Side-by-Side: Trend & Shrimp Batch) -->
            <div class="row" style="margin-left: -7px; margin-right: -7px; margin-bottom: 20px;">
                
                <!-- Left: Sales Trend Line Chart -->
                <div class="col-md-6" style="padding-left: 7px; padding-right: 7px; margin-bottom: 14px;">
                    <div class="sd-card" style="padding: 16px; height: 350px; display: flex; flex-direction: column;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                            <div>
                                <span style="font-size: 13px; font-weight: 700; color: #1e293b;" id="trend-chart-title">Sales Trend</span>
                                <span style="font-size: 11px; color: #64748b; margin-left: 6px;" id="trend-chart-subtitle">(Filtered Period)</span>
                            </div>
                            <span class="sd-badge sd-badge-info" id="trend-total-badge">...</span>
                        </div>
                        <div id="sd-sales-trend-chart" style="flex: 1; width: 100%; min-height: 270px;"></div>
                    </div>
                </div>

                <!-- Right: Shrimp Batch Sales Qty Bar Chart -->
                <div class="col-md-6" style="padding-left: 7px; padding-right: 7px; margin-bottom: 14px;">
                    <div class="sd-card" style="padding: 16px; height: 350px; display: flex; flex-direction: column;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                            <div>
                                <span style="font-size: 13px; font-weight: 700; color: #1e293b;">Shrimp Batch Sales Qty</span>
                                <span style="font-size: 11px; color: #64748b; margin-left: 6px;">(Cycle to Cycle)</span>
                            </div>
                            <div style="display: flex; align-items: center; gap: 6px;">
                                <span class="sd-badge sd-badge-info" id="shrimp-batch-count-badge">...</span>
                            </div>
                        </div>
                        <div id="sd-shrimp-batch-chart" style="flex: 1; width: 100%; min-height: 270px;"></div>
                    </div>
                </div>

            </div>

            <!-- 4. SALES INVOICES REPORT -->
            <div class="sd-card" style="padding: 16px; margin-bottom: 20px;">
                <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px;">
                    <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                        <span style="font-size: 14px; font-weight: 700; color: #0f172a;">Sales Invoices Report</span>
                        <span style="font-size: 11px; color: #64748b;" id="report-period-caption"></span>

                        <!-- Status Filter Tabs: Default to Unpaid Only -->
                        <div style="display: inline-flex; background: #f1f5f9; padding: 2px; border-radius: 6px; margin-left: 8px;">
                            <button id="sd-filter-unpaid-only" class="btn btn-xs" style="font-size: 11px; padding: 2px 10px; border-radius: 4px; font-weight: 700; background: #ffffff; color: #dc2626; box-shadow: 0 1px 2px rgba(0,0,0,0.06); border: none;">
                                <i class="fa fa-exclamation-circle"></i> Unpaid Only
                            </button>
                            <button id="sd-filter-all-status" class="btn btn-xs" style="font-size: 11px; padding: 2px 10px; border-radius: 4px; font-weight: 500; background: transparent; color: #64748b; border: none;">
                                All Invoices
                            </button>
                        </div>
                    </div>

                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <!-- In-table search -->
                        <div style="position: relative; width: 240px;">
                            <i class="fa fa-search" style="position: absolute; left: 10px; top: 8px; font-size: 11px; color: #94a3b8;"></i>
                            <input type="text" id="sd-table-search" class="form-control form-control-sm" placeholder="Search invoice or customer..." style="padding-left: 28px; height: 28px; font-size: 11px; border-radius: 6px;">
                        </div>

                        <!-- Export CSV Button -->
                        <button id="sd-btn-export-csv" class="btn btn-default btn-xs" style="height: 28px; font-size: 11px; display: flex; align-items: center; gap: 4px; padding: 2px 10px;">
                            <i class="fa fa-download"></i> Export CSV
                        </button>
                    </div>
                </div>

                <!-- Table Container with vertical scrolling & sticky headers -->
                <div class="sd-table-scroll">
                    <table class="sd-table" id="customer-item-table">
                        <thead>
                            <tr>
                                <th style="width: 45px; text-align: center;">#</th>
                                <th>Invoice #</th>
                                <th>Posting Date</th>
                                <th>Customer Name</th>
                                <th style="text-align: right;">Total Qty</th>
                                <th style="text-align: right;">Total Sales (₹)</th>
                                <th style="text-align: right;">Outstanding (₹)</th>
                                <th style="text-align: center;">Status</th>
                            </tr>
                        </thead>
                        <tbody id="customer-item-tbody">
                            <tr><td colspan="8" class="text-center text-muted" style="padding: 24px;">Loading report data...</td></tr>
                        </tbody>
                        <tfoot id="customer-item-tfoot" style="display: none;">
                            <tr>
                                <td colspan="4" style="text-align: right; font-weight: 700;">Grand Total:</td>
                                <td style="text-align: right; font-weight: 700;" id="tfoot-total-qty">0</td>
                                <td style="text-align: right; font-weight: 700;" id="tfoot-total-amount">₹0.00</td>
                                <td style="text-align: right; font-weight: 700; color: #b91c1c;" id="tfoot-total-outstanding">₹0.00</td>
                                <td></td>
                            </tr>
                        </tfoot>
                    </table>
                </div>

                <!-- Record Count Info (Scroll indication) -->
                <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 10px; font-size: 11px; color: #64748b;">
                    <span id="sd-record-count">Showing 0 records</span>
                    <span style="color: #94a3b8;"><i class="fa fa-arrows-v"></i> Scroll to view all records</span>
                </div>
            </div>

        </div>
        `;

        $(this.page.body).html(html);
    }

    bind_events() {
        let me = this;

        // Apply Button
        $('#sd-btn-apply').on('click', function() {
            $('.sd-quick-btn').removeClass('active');
            me.load_dashboard_data();
        });

        // Auto reload on date / customer input change
        $('#sd-from-date, #sd-to-date').on('change', function() {
            $('.sd-quick-btn').removeClass('active');
            me.load_dashboard_data();
        });

        $('#sd-customer-filter').on('change', function() {
            me.load_dashboard_data();
        });

        // Refresh Button
        $('#sd-btn-refresh').on('click', function() {
            me.load_dashboard_data();
        });

        // Quick Date Presets
        $('.sd-quick-btn').on('click', function() {
            $('.sd-quick-btn').removeClass('active');
            $(this).addClass('active');

            let preset = $(this).data('preset');
            me.apply_date_preset(preset);
        });

        // Status Filter Buttons (Unpaid Only vs All)
        $('#sd-filter-unpaid-only').on('click', function() {
            me.statusFilter = 'unpaid';
            $('#sd-filter-unpaid-only').css({background: '#ffffff', color: '#dc2626', fontWeight: '700', boxShadow: '0 1px 2px rgba(0,0,0,0.06)'});
            $('#sd-filter-all-status').css({background: 'transparent', color: '#64748b', fontWeight: '500', boxShadow: 'none'});
            me.render_report_table();
        });

        $('#sd-filter-all-status').on('click', function() {
            me.statusFilter = 'all';
            $('#sd-filter-all-status').css({background: '#ffffff', color: '#0f172a', fontWeight: '700', boxShadow: '0 1px 2px rgba(0,0,0,0.06)'});
            $('#sd-filter-unpaid-only').css({background: 'transparent', color: '#64748b', fontWeight: '500', boxShadow: 'none'});
            me.render_report_table();
        });

        // In-table search input
        $('#sd-table-search').on('input', function() {
            me.searchQuery = $(this).val().toLowerCase().trim();
            me.render_report_table();
        });

        // CSV Export
        $('#sd-btn-export-csv').on('click', function() {
            me.export_report_to_csv();
        });

        // Card Drill-down clicks (Modal popup instead of route to list)
        $('#card-sales-today').on('click', function() {
            me.open_kpi_drilldown('today_sales');
        });

        $('#card-monthly-sales').on('click', function() {
            me.open_kpi_drilldown('monthly_sales');
        });

        $('#card-outstanding').on('click', function() {
            me.open_kpi_drilldown('outstanding');
        });

        $('#card-period-qty').on('click', function() {
            me.open_kpi_drilldown('qty_sold');
        });

        $('#card-payment-today').on('click', function() {
            me.open_kpi_drilldown('today_payment');
        });
    }

    apply_date_preset(preset) {
        let today = frappe.datetime.get_today();
        let fromDate = today;
        let toDate = today;

        if (preset === 'today') {
            fromDate = today;
            toDate = today;
        } else if (preset === 'yesterday') {
            fromDate = frappe.datetime.add_days(today, -1);
            toDate = fromDate;
        } else if (preset === 'this_month') {
            fromDate = frappe.datetime.month_start();
            toDate = today;
        } else if (preset === 'last_month') {
            let firstDayThisMonth = frappe.datetime.month_start();
            let lastDayLastMonth = frappe.datetime.add_days(firstDayThisMonth, -1);
            fromDate = frappe.datetime.month_start(lastDayLastMonth);
            toDate = lastDayLastMonth;
        } else if (preset === 'this_fy') {
            // Standard Indian Financial Year: April 1 to March 31
            let d = frappe.datetime.str_to_obj(today);
            let year = d.getFullYear();
            let startYear = (d.getMonth() >= 3) ? year : year - 1;
            fromDate = `${startYear}-04-01`;
            toDate = today;
        } else if (preset === 'all_time') {
            fromDate = '2025-01-01';
            toDate = today;
        }

        $('#sd-from-date').val(fromDate);
        $('#sd-to-date').val(toDate);
        this.load_dashboard_data();
    }

    load_meta_and_data() {
        let me = this;
        frappe.call({
            method: 'deenaj_dashboard.deenaj_dashboard.page.sales_dashboard.sales_dashboard.get_filter_meta',
            callback: function(r) {
                if (r.message) {
                    let meta = r.message;
                    if (meta.customers && meta.customers.length > 0) {
                        let opts = '<option value="">All Customers</option>';
                        meta.customers.forEach(c => {
                            opts += `<option value="${c.name}">${c.customer_name || c.name}</option>`;
                        });
                        $('#sd-customer-filter').html(opts);
                    }
                }
                me.load_dashboard_data();
            }
        });
    }

    load_dashboard_data() {
        let me = this;
        let root = $(this.page.body);
        let fromDate = root.find('#sd-from-date').val() || $('#sd-from-date').val() || frappe.datetime.month_start();
        let toDate = root.find('#sd-to-date').val() || $('#sd-to-date').val() || frappe.datetime.get_today();
        let customer = root.find('#sd-customer-filter').val() || $('#sd-customer-filter').val();

        // Show spinner / loading feedback
        root.find('#sd-btn-refresh i').addClass('fa-spin');
        $('#sd-btn-refresh i').addClass('fa-spin');
        root.find('#customer-item-tbody').html('<tr><td colspan="8" class="text-center text-muted" style="padding: 24px;"><i class="fa fa-spinner fa-spin"></i> Fetching dashboard data...</td></tr>');
        $('#customer-item-tbody').html('<tr><td colspan="8" class="text-center text-muted" style="padding: 24px;"><i class="fa fa-spinner fa-spin"></i> Fetching dashboard data...</td></tr>');

        frappe.call({
            method: 'deenaj_dashboard.deenaj_dashboard.page.sales_dashboard.sales_dashboard.get_sales_dashboard_data',
            args: {
                filters: {
                    from_date: fromDate,
                    to_date: toDate,
                    customer: customer
                }
            },
            callback: function(r) {
                root.find('#sd-btn-refresh i').removeClass('fa-spin');
                $('#sd-btn-refresh i').removeClass('fa-spin');
                if (r.message && r.message.success) {
                    me.rawData = r.message;
                    me.currency = r.message.currency || 'INR';
                    me.render_all();
                } else {
                    let errMsg = r.message && r.message.error ? r.message.error : 'Failed to fetch sales dashboard data.';
                    frappe.msgprint({
                        title: __('Error'),
                        indicator: 'red',
                        message: errMsg
                    });
                }
            }
        });
    }

    render_all() {
        this.render_kpis();
        this.render_charts();
        this.render_report_table();
    }

    render_kpis() {
        let kpis = this.rawData.kpis;
        let cur = this.currency;

        // 1. Outstanding Amount
        $('#kpi-outstanding-amount').text(this.format_currency(kpis.total_outstanding, cur));
        $('#kpi-outstanding-sub').html(`<strong>${kpis.unpaid_invoices_count}</strong> unpaid invoices (Period: ${this.format_currency(kpis.period_outstanding, cur)})`);

        // 2. Today's Payment Received
        $('#kpi-today-payment').text(this.format_currency(kpis.today_payment, cur));
        $('#kpi-period-payment-sub').html(`Period Collections: <strong>${this.format_currency(kpis.period_payment, cur)}</strong> (${kpis.period_payment_count} entries)`);

        // 3. Today's Sales Amount
        $('#kpi-today-sales').text(this.format_currency(kpis.today_sales, cur));
        $('#kpi-period-sales-sub').html(`Period Invoiced: <strong>${this.format_currency(kpis.period_sales, cur)}</strong> (${kpis.period_sales_count} invoices)`);

        // 4. Monthly Sales Amount
        $('#kpi-monthly-sales').text(this.format_currency(kpis.monthly_sales, cur));
        $('#kpi-monthly-sales-sub').html(`${this.rawData.filters.month_name}: <strong>${kpis.monthly_sales_count}</strong> invoices`);

        // 5. Quantity Sold & Active Customers
        let formattedQty = (kpis.report_total_qty || 0).toLocaleString('en-IN');
        $('#kpi-period-qty').text(formattedQty);
        $('#kpi-active-customers-sub').html(`<strong>${kpis.active_customers_count}</strong> active buyers | <strong>${kpis.items_count}</strong> item(s)`);

        $('#report-period-caption').text(`(${this.rawData.filters.from_date} to ${this.rawData.filters.to_date})`);
    }

    render_charts() {
        let me = this;
        if (typeof echarts === 'undefined') {
            frappe.require('/assets/deenaj_dashboard/js/echarts.min.js', function() {
                me.render_trend_chart();
                me.render_shrimp_batch_chart();
            });
            return;
        }
        this.render_trend_chart();
        this.render_shrimp_batch_chart();
    }

    render_shrimp_batch_chart() {
        let dom = document.getElementById('sd-shrimp-batch-chart');
        if (!dom) return;

        if (this.charts.shrimp_batch) {
            this.charts.shrimp_batch.dispose();
        }

        let batches = this.rawData.shrimp_batches || [];
        if (!batches || batches.length === 0) {
            $(dom).html('<div class="text-muted text-center" style="padding-top: 100px;">No Shrimp Batches found</div>');
            $('#shrimp-batch-count-badge').text('0 Batches');
            return;
        }

        let chart = echarts.init(dom);
        this.charts.shrimp_batch = chart;

        let runningBatch = batches.find(b => b.status === 'Running' || b.is_current);
        let badgeText = `${batches.length} Cycles`;
        if (runningBatch) {
            badgeText += ` (${runningBatch.id} Running)`;
        }
        $('#shrimp-batch-count-badge').text(badgeText);

        let labels = batches.map(b => b.id);
        let seriesData = batches.map(b => {
            let isRunning = (b.status === 'Running' || b.is_current);
            return {
                value: b.total_qty || 0,
                batch: b,
                itemStyle: {
                    borderRadius: [4, 4, 0, 0],
                    color: isRunning 
                        ? new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                            { offset: 0, color: '#10b981' },
                            { offset: 1, color: '#059669' }
                          ])
                        : new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                            { offset: 0, color: '#38bdf8' },
                            { offset: 1, color: '#0284c7' }
                          ])
                }
            };
        });

        let option = {
            tooltip: {
                show: true,
                trigger: 'axis',
                axisPointer: {
                    type: 'shadow',
                    shadowStyle: {
                        color: 'rgba(0, 45, 58, 0.05)'
                    }
                },
                backgroundColor: '#ffffff',
                borderColor: '#cbd5e1',
                borderWidth: 1,
                padding: [10, 14],
                textStyle: { color: '#1e293b', fontSize: 12 },
                formatter: function(params) {
                    let p = Array.isArray(params) ? params[0] : params;
                    let b = (p && p.data && p.data.batch) ? p.data.batch : (batches[p.dataIndex] || {});
                    let isRunning = (b.status === 'Running' || b.is_current);
                    let statusBadge = isRunning 
                        ? '<span style="background: #dcfce7; color: #15803d; border: 1px solid #bbf7d0; font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 4px; margin-left: 6px;">Running</span>'
                        : '<span style="background: #f1f5f9; color: #475569; border: 1px solid #e2e8f0; font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 4px; margin-left: 6px;">Completed</span>';
                    
                    let dateRange = `${b.start_date || 'N/A'} <span style="color: #94a3b8;">to</span> ${b.end_date || 'Present'}`;
                    let qtyStr = (b.total_qty || 0).toLocaleString('en-IN') + ' Nos';
                    let amountStr = '₹ ' + (b.total_amount || 0).toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2});

                    return `
                        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; padding-bottom: 6px; border-bottom: 1px solid #f1f5f9;">
                            <span style="font-weight: 800; font-size: 13px; color: #0f172a;">${b.id || ''}</span>
                            ${statusBadge}
                        </div>
                        <div style="font-size: 11px; color: #64748b; margin-bottom: 6px;">
                            <i class="fa fa-calendar" style="margin-right: 4px; color: #94a3b8;"></i> Cycle: <b>${dateRange}</b>
                        </div>
                        <div style="display: flex; justify-content: space-between; gap: 14px; margin-bottom: 3px;">
                            <span style="color: #64748b;">Sales Qty:</span>
                            <span style="font-weight: 700; color: #0284c7;">${qtyStr}</span>
                        </div>
                        <div style="display: flex; justify-content: space-between; gap: 14px;">
                            <span style="color: #64748b;">Sales Value:</span>
                            <span style="font-weight: 700; color: #059669;">${amountStr}</span>
                        </div>
                    `;
                }
            },
            grid: {
                left: '2%',
                right: '3%',
                bottom: '4%',
                top: '10%',
                containLabel: true
            },
            xAxis: {
                type: 'category',
                data: labels,
                axisLine: { lineStyle: { color: '#cbd5e1' } },
                axisLabel: { 
                    color: '#64748b', 
                    fontSize: 11,
                    interval: 0,
                    rotate: labels.length > 5 ? 25 : 0
                }
            },
            yAxis: {
                type: 'value',
                axisLine: { show: false },
                axisLabel: {
                    color: '#64748b',
                    fontSize: 11,
                    formatter: function(val) {
                        if (val >= 10000000) return (val / 10000000).toFixed(1) + ' Cr';
                        if (val >= 100000) return (val / 100000).toFixed(1) + ' L';
                        if (val >= 1000) return (val / 1000).toFixed(0) + 'k';
                        return val.toLocaleString('en-IN');
                    }
                },
                splitLine: { lineStyle: { color: '#f1f5f9' } }
            },
            series: [{
                name: 'Sales Quantity',
                type: 'bar',
                barMaxWidth: 44,
                data: seriesData
            }]
        };

        chart.setOption(option);
    }

    render_trend_chart() {
        let dom = document.getElementById('sd-sales-trend-chart');
        if (!dom) return;

        if (this.charts.trend) {
            this.charts.trend.dispose();
        }

        let trend = this.rawData.trend;
        if (!trend || !trend.labels || trend.labels.length === 0) {
            $(dom).html('<div class="text-muted text-center" style="padding-top: 100px;">No sales recorded for this period</div>');
            return;
        }

        let chart = echarts.init(dom);
        this.charts.trend = chart;

        // Set dynamic titles
        $('#trend-chart-title').text(trend.title || 'Sales Trend');
        $('#trend-chart-subtitle').text(trend.subtitle || '(Filtered Period)');

        let totalTrendSales = trend.values.reduce((a, b) => a + b, 0);
        $('#trend-total-badge').text('Total: ' + this.format_compact_currency(totalTrendSales));

        let option = {
            tooltip: {
                show: true,
                trigger: 'axis',
                axisPointer: {
                    type: 'line',
                    lineStyle: {
                        color: '#94a3b8',
                        width: 1.5,
                        type: 'dashed'
                    }
                },
                backgroundColor: '#ffffff',
                borderColor: '#cbd5e1',
                borderWidth: 1,
                padding: [10, 14],
                textStyle: { color: '#1e293b', fontSize: 12 },
                formatter: function(params) {
                    let p = Array.isArray(params) ? params[0] : params;
                    let idx = p.dataIndex;
                    let val = p.value || 0;
                    let count = (trend.counts && trend.counts[idx]) || 0;
                    let valStr = '₹ ' + val.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
                    let invLabel = count === 1 ? '1 invoice' : `${count} invoices`;

                    return `
                        <div style="font-weight: 800; font-size: 13px; color: #0f172a; margin-bottom: 6px; padding-bottom: 4px; border-bottom: 1px solid #f1f5f9; display: flex; align-items: center; justify-content: space-between;">
                            <span>${p.name}</span>
                            <span style="font-size: 11px; font-weight: 600; color: #64748b; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 4px; padding: 1px 6px;">${invLabel}</span>
                        </div>
                        <div style="display: flex; justify-content: space-between; align-items: center; gap: 16px;">
                            <span style="color: #64748b; font-size: 11px;">Sales Amount:</span>
                            <span style="color: #2563eb; font-weight: 700; font-size: 13px;">${valStr}</span>
                        </div>
                    `;
                }
            },
            grid: {
                left: '3%',
                right: '4%',
                bottom: '6%',
                top: '12%',
                containLabel: true
            },
            xAxis: {
                type: 'category',
                data: trend.labels,
                boundaryGap: true,
                axisLine: { lineStyle: { color: '#cbd5e1' } },
                axisLabel: { 
                    color: '#64748b', 
                    fontSize: 11,
                    interval: 0,
                    rotate: trend.labels.length > 8 ? 30 : 0
                }
            },
            yAxis: {
                type: 'value',
                axisLine: { show: false },
                axisLabel: {
                    color: '#64748b',
                    fontSize: 11,
                    formatter: function(val) {
                        if (val >= 10000000) return '₹ ' + (val / 10000000).toFixed(1) + ' Cr';
                        if (val >= 100000) return '₹ ' + (val / 100000).toFixed(1) + ' L';
                        return '₹ ' + val.toLocaleString('en-IN');
                    }
                },
                splitLine: { 
                    show: true,
                    lineStyle: { 
                        color: '#f1f5f9', 
                        type: 'dashed' 
                    } 
                }
            },
            series: [{
                name: 'Sales',
                type: 'line',
                smooth: false,
                symbol: 'circle',
                symbolSize: 6,
                showSymbol: true,
                lineStyle: {
                    width: 2.5,
                    color: '#2563eb'
                },
                itemStyle: {
                    color: '#2563eb',
                    borderColor: '#ffffff',
                    borderWidth: 2
                },
                data: trend.values
            }]
        };

        chart.setOption(option);
    }

    get_filtered_report_data() {
        let all = this.rawData.customer_item_report || [];
        
        let records = all;
        if (this.statusFilter === 'unpaid') {
            records = all.filter(r => (r.outstanding_amount || 0) > 0.01 || r.status === 'Overdue' || r.status === 'Unpaid');
        }

        if (!this.searchQuery) return records;

        let q = this.searchQuery.toLowerCase();
        return records.filter(r => {
            let cust = (r.customer_name || r.customer || '').toLowerCase();
            let inv = (r.invoice_no || '').toLowerCase();
            return cust.includes(q) || inv.includes(q);
        });
    }

    render_report_table() {
        let filtered = this.get_filtered_report_data();
        let tbody = $('#customer-item-tbody');
        let tfoot = $('#customer-item-tfoot');

        if (filtered.length === 0) {
            let emptyMsg = (this.statusFilter === 'unpaid') ? 'No unpaid invoices found for this period.' : 'No sales records found for this period.';
            tbody.html(`<tr><td colspan="8" class="text-center text-muted" style="padding: 24px;">${emptyMsg}</td></tr>`);
            tfoot.hide();
            $('#sd-record-count').text('Showing 0 records');
            return;
        }

        // Calculate Totals for filtered records
        let totalQty = 0;
        let totalAmt = 0;
        let totalOut = 0;
        filtered.forEach(r => {
            totalQty += (r.total_qty || 0);
            totalAmt += (r.total_amount || 0);
            totalOut += (r.outstanding_amount || 0);
        });

        $('#tfoot-total-qty').text(totalQty.toLocaleString('en-IN'));
        $('#tfoot-total-amount').text(this.format_currency(totalAmt, this.currency));
        $('#tfoot-total-outstanding').text(this.format_currency(totalOut, this.currency));
        tfoot.show();

        let rowsHtml = '';
        filtered.forEach((row, i) => {
            let rowIdx = i + 1;
            let formattedQty = (row.total_qty || 0).toLocaleString('en-IN');
            let formattedAmt = this.format_currency(row.total_amount, this.currency);
            let formattedOut = this.format_currency(row.outstanding_amount || 0, this.currency);

            let status = row.status || 'Unpaid';
            let statusBadge = '';
            if (status === 'Overdue') {
                statusBadge = `<span class="sd-badge sd-badge-danger" style="background: #fee2e2; color: #dc2626; border: 1px solid #fecaca; font-weight: 700; padding: 2px 8px; border-radius: 6px; font-size: 11px;">Overdue</span>`;
            } else if (status === 'Unpaid') {
                statusBadge = `<span class="sd-badge sd-badge-warning" style="background: #fef3c7; color: #d97706; border: 1px solid #fde68a; font-weight: 700; padding: 2px 8px; border-radius: 6px; font-size: 11px;">Unpaid</span>`;
            } else {
                statusBadge = `<span class="sd-badge sd-badge-success" style="background: #dcfce7; color: #16a34a; border: 1px solid #bbf7d0; font-weight: 700; padding: 2px 8px; border-radius: 6px; font-size: 11px;">Paid</span>`;
            }

            let outStyle = (row.outstanding_amount > 0.01) ? 'color: #dc2626; font-weight: 700;' : 'color: #16a34a; font-weight: 500;';

            rowsHtml += `
            <tr>
                <td style="text-align: center; color: #94a3b8; font-size: 11px;">${rowIdx}</td>
                <td>
                    <a href="/app/sales-invoice/${encodeURIComponent(row.invoice_no)}" target="_blank" style="font-weight: 700; color: #0284c7; text-decoration: none;">
                        <i class="fa fa-file-text-o" style="font-size: 10px; margin-right: 3px;"></i>${frappe.utils.escape_html(row.invoice_no)}
                    </a>
                </td>
                <td style="color: #64748b; font-size: 11px;">${frappe.utils.escape_html(row.posting_date || '')}</td>
                <td>
                    <a href="/app/customer/${encodeURIComponent(row.customer)}" target="_blank" style="font-weight: 600; color: #1e293b; text-decoration: none;">
                        ${frappe.utils.escape_html(row.customer_name)}
                    </a>
                </td>
                <td style="text-align: right; font-weight: 600;">${formattedQty} <span style="font-size: 10px; color: #94a3b8;">${frappe.utils.escape_html(row.uom || 'Nos')}</span></td>
                <td style="text-align: right; font-weight: 700; color: #0f172a;">${formattedAmt}</td>
                <td style="text-align: right; ${outStyle}">${formattedOut}</td>
                <td style="text-align: center;">${statusBadge}</td>
            </tr>
            `;
        });

        tbody.html(rowsHtml);
        let filterLabel = (this.statusFilter === 'unpaid') ? 'unpaid invoices' : 'invoices';
        $('#sd-record-count').text(`Showing ${filtered.length} ${filterLabel}`);
    }

    export_report_to_csv() {
        let filtered = this.get_filtered_report_data();
        if (filtered.length === 0) {
            frappe.msgprint(__('No data to export.'));
            return;
        }

        let headers = ['#', 'Invoice #', 'Posting Date', 'Due Date', 'Customer Name', 'Total Qty', 'UOM', 'Total Amount', 'Outstanding Amount', 'Status'];
        let rows = [headers];

        filtered.forEach((r, idx) => {
            rows.push([
                idx + 1,
                `"${(r.invoice_no || '').replace(/"/g, '""')}"`,
                `"${(r.posting_date || '').replace(/"/g, '""')}"`,
                `"${(r.due_date || '').replace(/"/g, '""')}"`,
                `"${(r.customer_name || '').replace(/"/g, '""')}"`,
                r.total_qty || 0,
                `"${(r.uom || 'Nos').replace(/"/g, '""')}"`,
                r.total_amount || 0,
                r.outstanding_amount || 0,
                `"${(r.status || 'Unpaid').replace(/"/g, '""')}"`
            ]);
        });

        let csvContent = 'data:text/csv;charset=utf-8,' + rows.map(e => e.join(',')).join('\n');
        let encodedUri = encodeURI(csvContent);
        let link = document.createElement('a');
        link.setAttribute('href', encodedUri);
        link.setAttribute('download', `sales_invoices_report_${frappe.datetime.get_today()}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    setup_resize_listener() {
        let me = this;
        $(window).on('resize', function() {
            if (me.charts.trend) me.charts.trend.resize();
            if (me.charts.shrimp_batch) me.charts.shrimp_batch.resize();
        });
    }

    // ==================== KPI DRILL-DOWN POPUPS ====================

    open_kpi_drilldown(kpi_type, sub_type, dialog) {
        let me = this;
        let titles = {
            'today_sales': __('Today\'s Sales - Drilldown'),
            'monthly_sales': __('Monthly Sales - Drilldown'),
            'outstanding': __('Outstanding Receivables - Drilldown'),
            'qty_sold': __('Quantity Sold Breakdown - Drilldown'),
            'today_payment': __('Collections Received - Drilldown')
        };

        let d = dialog;
        if (!d) {
            d = new frappe.ui.Dialog({
                title: titles[kpi_type] || __('Drilldown Details'),
                size: 'large'
            });
            d.show();
        }

        // Apply dedicated wide modal styling for maximum tabular readability
        if (d.$wrapper) {
            d.$wrapper.find('.modal-dialog').addClass('modal-xl').css({
                'max-width': '1150px',
                'width': '96%',
                'margin': '1.75rem auto'
            });
            d.$wrapper.find('.modal-body').css({
                'padding': '16px 20px',
                'max-height': '82vh',
                'overflow-y': 'auto'
            });
        }

        let loadingHtml = `
            <div style="padding: 50px; text-align: center; color: #64748b;">
                <i class="fa fa-spinner fa-spin fa-2x" style="color: #2563eb;"></i>
                <div style="margin-top: 14px; font-weight: 600; font-size: 13px;">Loading drilldown details...</div>
            </div>
        `;
        $(d.body).html(loadingHtml);

        let fromDate = $('#sd-from-date').val();
        let toDate = $('#sd-to-date').val();
        let customer = $('#sd-customer-filter').val();

        // Default sub_type: for today_sales and today_payment use 'default' (auto-detects if today is 0), for outstanding use 'all', for qty_sold use 'period'
        let targetSubType = sub_type || (kpi_type === 'outstanding' ? 'all' : (kpi_type === 'qty_sold' ? 'period' : 'default'));

        frappe.call({
            method: 'deenaj_dashboard.deenaj_dashboard.page.sales_dashboard.sales_dashboard.get_kpi_drilldown',
            args: {
                kpi_type: kpi_type,
                from_date: fromDate,
                to_date: toDate,
                customer: customer,
                sub_type: targetSubType
            },
            callback: function(r) {
                if (r.message && r.message.success) {
                    me.render_drilldown_modal(d, r.message, kpi_type, targetSubType);
                } else {
                    let err = r.message && r.message.error ? r.message.error : 'Failed to load drilldown data.';
                    $(d.body).html(`
                        <div class="alert alert-danger" style="margin: 15px;">
                            <i class="fa fa-exclamation-triangle"></i> ${frappe.utils.escape_html(err)}
                        </div>
                    `);
                }
            }
        });
    }

    render_drilldown_modal(d, res, kpi_type, sub_type) {
        let me = this;
        let summary = res.summary || {};
        let records = res.records || [];
        let cur = me.currency || 'INR';
        let currentSubType = summary.sub_type || sub_type || 'default';

        // Set Dialog title
        if (d.set_title) {
            d.set_title(summary.title || __('Drilldown Details'));
        }

        // Toggle buttons HTML (if applicable)
        let toggleHtml = '';
        if (kpi_type === 'today_sales') {
            let todayCnt = summary.today_count !== undefined ? summary.today_count : 0;
            let periodCnt = summary.period_count !== undefined ? summary.period_count : records.length;
            toggleHtml = `
                <div class="btn-group btn-group-sm" style="margin-right: 8px;">
                    <button class="btn btn-default sd-dlg-toggle ${currentSubType === 'period' ? 'active btn-primary' : ''}" data-subtype="period" style="font-size: 11px;">
                        <i class="fa fa-calendar"></i> Filtered Period (${periodCnt})
                    </button>
                    <button class="btn btn-default sd-dlg-toggle ${currentSubType === 'today' ? 'active btn-primary' : ''}" data-subtype="today" style="font-size: 11px;">
                        <i class="fa fa-clock-o"></i> Today (${todayCnt})
                    </button>
                </div>
            `;
        } else if (kpi_type === 'today_payment') {
            let todayCnt = summary.today_count !== undefined ? summary.today_count : 0;
            let periodCnt = summary.period_count !== undefined ? summary.period_count : records.length;
            toggleHtml = `
                <div class="btn-group btn-group-sm" style="margin-right: 8px;">
                    <button class="btn btn-default sd-dlg-toggle ${currentSubType === 'period' ? 'active btn-primary' : ''}" data-subtype="period" style="font-size: 11px;">
                        <i class="fa fa-calendar"></i> Filtered Period Collections (${periodCnt})
                    </button>
                    <button class="btn btn-default sd-dlg-toggle ${currentSubType === 'today' ? 'active btn-primary' : ''}" data-subtype="today" style="font-size: 11px;">
                        <i class="fa fa-clock-o"></i> Today (${todayCnt})
                    </button>
                </div>
            `;
        } else if (kpi_type === 'outstanding') {
            let allCnt = summary.all_count !== undefined ? summary.all_count : records.length;
            let periodCnt = summary.period_count !== undefined ? summary.period_count : 0;
            toggleHtml = `
                <div class="btn-group btn-group-sm" style="margin-right: 8px;">
                    <button class="btn btn-default sd-dlg-toggle ${currentSubType !== 'period' ? 'active btn-primary' : ''}" data-subtype="all" style="font-size: 11px;">
                        <i class="fa fa-list"></i> All Unpaid (${allCnt})
                    </button>
                    <button class="btn btn-default sd-dlg-toggle ${currentSubType === 'period' ? 'active btn-primary' : ''}" data-subtype="period" style="font-size: 11px;">
                        <i class="fa fa-calendar"></i> Period Unpaid (${periodCnt})
                    </button>
                </div>
            `;
        }

        // Summary Metric Display
        let metricBadge = '';
        if (kpi_type === 'qty_sold') {
            metricBadge = `
                <span class="badge badge-info" style="font-size: 12px; padding: 6px 12px; font-weight: 600;">
                    Total Qty: <strong>${(summary.total_qty || 0).toLocaleString('en-IN')}</strong> | Total Amount: <strong>${me.format_currency(summary.total_amount, cur)}</strong>
                </span>
            `;
        } else {
            metricBadge = `
                <span class="badge badge-primary" style="font-size: 12px; padding: 6px 12px; font-weight: 600; background-color: #002D3A;">
                    ${frappe.utils.escape_html(summary.label || 'Total')}: <strong>${me.format_currency(summary.total_amount, cur)}</strong> (${records.length} records)
                </span>
            `;
        }

        let containerHtml = `
            <div class="sd-drilldown-wrapper" style="font-size: 12px;">
                <style>
                    .sd-drilldown-table th {
                        background: #f1f5f9 !important;
                        color: #334155 !important;
                        font-weight: 700 !important;
                        font-size: 11px !important;
                        padding: 9px 12px !important;
                        border-bottom: 2px solid #cbd5e1 !important;
                        text-transform: uppercase;
                        letter-spacing: 0.4px;
                        white-space: nowrap;
                    }
                    .sd-drilldown-table td {
                        padding: 8px 12px !important;
                        border-bottom: 1px solid #e2e8f0 !important;
                        vertical-align: middle !important;
                    }
                    .sd-drilldown-table tbody tr:hover {
                        background-color: rgba(37, 99, 235, 0.04) !important;
                    }
                    .sd-drilldown-table tfoot td {
                        background: #f8fafc !important;
                        font-weight: 700 !important;
                        border-top: 2px solid #cbd5e1 !important;
                        padding: 10px 12px !important;
                    }
                </style>
                
                <!-- TOP CONTROLS BAR -->
                <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid #e2e8f0;">
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        ${toggleHtml}
                        ${metricBadge}
                    </div>

                    <div style="display: flex; align-items: center; gap: 8px;">
                        <!-- Search Box -->
                        <div style="position: relative; width: 230px;">
                            <i class="fa fa-search" style="position: absolute; left: 10px; top: 9px; font-size: 11px; color: #94a3b8;"></i>
                            <input type="text" id="sd-dlg-search" class="form-control form-control-sm" placeholder="Search in records..." style="padding-left: 28px; height: 32px; font-size: 12px; border-radius: 6px;">
                        </div>

                        <!-- Export CSV Button -->
                        <button id="sd-dlg-export-csv" class="btn btn-default btn-sm" style="height: 32px; font-size: 11px; display: flex; align-items: center; gap: 5px;">
                            <i class="fa fa-download"></i> Export CSV
                        </button>
                    </div>
                </div>

                <!-- SCROLLABLE TABLE -->
                <div class="sd-dlg-table-scroll" style="max-height: 440px; overflow-y: auto; overflow-x: auto; border: 1px solid #e2e8f0; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.03);">
                    <table class="sd-table sd-drilldown-table" id="sd-dlg-table" style="width: 100%; border-collapse: separate; border-spacing: 0; font-size: 12px; margin-bottom: 0;">
                        <thead style="position: sticky; top: 0; z-index: 3; background: #f1f5f9;">
                            ${me.get_drilldown_table_headers(kpi_type)}
                        </thead>
                        <tbody id="sd-dlg-tbody">
                        </tbody>
                        <tfoot id="sd-dlg-tfoot" style="position: sticky; bottom: 0; z-index: 3; background: #f8fafc; font-weight: 700; border-top: 2px solid #cbd5e1;">
                        </tfoot>
                    </table>
                </div>

                <!-- FOOTER COUNTER -->
                <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 10px; font-size: 11px; color: #64748b;">
                    <span id="sd-dlg-record-count">Showing ${records.length} records</span>
                    <span style="color: #94a3b8;"><i class="fa fa-arrows-v"></i> Scroll to view all records</span>
                </div>

            </div>
        `;

        $(d.body).html(containerHtml);

        // Bind subtype toggles
        $(d.body).find('.sd-dlg-toggle').on('click', function() {
            let newSubType = $(this).data('subtype');
            me.open_kpi_drilldown(kpi_type, newSubType, d);
        });

        // Current filtered records cache
        let activeRecords = records.slice();

        function renderRows(filteredRecords) {
            let tbody = $(d.body).find('#sd-dlg-tbody');
            let tfoot = $(d.body).find('#sd-dlg-tfoot');
            if (!filteredRecords || filteredRecords.length === 0) {
                tbody.html('<tr><td colspan="8" class="text-center text-muted" style="padding: 30px; font-size: 13px;">No matching records found.</td></tr>');
                tfoot.html('');
                $(d.body).find('#sd-dlg-record-count').text('Showing 0 records');
                return;
            }

            let rowsHtml = '';
            let sumGrandTotal = 0;
            let sumOutstanding = 0;
            let sumQty = 0;
            let sumAmount = 0;

            filteredRecords.forEach((row, idx) => {
                let rIdx = idx + 1;
                if (kpi_type === 'today_sales' || kpi_type === 'monthly_sales') {
                    sumGrandTotal += (row.grand_total || 0);
                    sumOutstanding += (row.outstanding_amount || 0);
                    let statusBadge = row.status === 'Paid' ? 'sd-badge-success' : (row.status === 'Overdue' ? 'sd-badge-danger' : 'sd-badge-warning');

                    rowsHtml += `
                    <tr>
                        <td style="text-align: center; color: #94a3b8; font-size: 11px; width: 40px;">${rIdx}</td>
                        <td style="font-weight: 600; white-space: nowrap;">
                            <a href="/app/sales-invoice/${encodeURIComponent(row.name)}" target="_blank" style="color: #0284c7; text-decoration: none;">
                                ${frappe.utils.escape_html(row.name)} <i class="fa fa-external-link" style="font-size: 9px; opacity: 0.6;"></i>
                            </a>
                        </td>
                        <td style="color: #64748b; font-size: 11px; white-space: nowrap;">${row.posting_date}</td>
                        <td style="font-weight: 500;">${frappe.utils.escape_html(row.customer_name)}</td>
                        <td style="text-align: right; font-weight: 600; white-space: nowrap;">${me.format_currency(row.grand_total, cur)}</td>
                        <td style="text-align: right; color: ${row.outstanding_amount > 0 ? '#b91c1c' : '#15803d'}; font-weight: 600; white-space: nowrap;">
                            ${me.format_currency(row.outstanding_amount, cur)}
                        </td>
                        <td style="text-align: center; white-space: nowrap;"><span class="sd-badge ${statusBadge}">${row.status || 'Submitted'}</span></td>
                    </tr>
                    `;
                } else if (kpi_type === 'outstanding') {
                    sumGrandTotal += (row.grand_total || 0);
                    sumOutstanding += (row.outstanding_amount || 0);
                    let overdueDays = row.overdue_days || 0;
                    let overdueClass = overdueDays > 30 ? 'sd-badge-danger' : (overdueDays > 0 ? 'sd-badge-warning' : 'sd-badge-info');

                    rowsHtml += `
                    <tr>
                        <td style="text-align: center; color: #94a3b8; font-size: 11px; width: 40px;">${rIdx}</td>
                        <td style="font-weight: 600; white-space: nowrap;">
                            <a href="/app/sales-invoice/${encodeURIComponent(row.name)}" target="_blank" style="color: #0284c7; text-decoration: none;">
                                ${frappe.utils.escape_html(row.name)} <i class="fa fa-external-link" style="font-size: 9px; opacity: 0.6;"></i>
                            </a>
                        </td>
                        <td style="color: #64748b; font-size: 11px; white-space: nowrap;">${row.posting_date}</td>
                        <td style="font-weight: 500;">${frappe.utils.escape_html(row.customer_name)}</td>
                        <td style="text-align: right; color: #64748b; white-space: nowrap;">${me.format_currency(row.grand_total, cur)}</td>
                        <td style="text-align: right; font-weight: 700; color: #b91c1c; white-space: nowrap;">${me.format_currency(row.outstanding_amount, cur)}</td>
                        <td style="text-align: center; white-space: nowrap;">
                            <span class="sd-badge ${overdueClass}">${overdueDays > 0 ? overdueDays + ' days' : 'Due Today'}</span>
                        </td>
                        <td style="text-align: center; white-space: nowrap;"><span class="sd-badge sd-badge-danger">${row.status || 'Unpaid'}</span></td>
                    </tr>
                    `;
                } else if (kpi_type === 'qty_sold') {
                    sumQty += (row.qty || 0);
                    sumAmount += (row.amount || 0);

                    rowsHtml += `
                    <tr>
                        <td style="text-align: center; color: #94a3b8; font-size: 11px; width: 40px;">${rIdx}</td>
                        <td style="font-weight: 600; white-space: nowrap;">
                            <a href="/app/sales-invoice/${encodeURIComponent(row.invoice)}" target="_blank" style="color: #0284c7; text-decoration: none;">
                                ${frappe.utils.escape_html(row.invoice)} <i class="fa fa-external-link" style="font-size: 9px; opacity: 0.6;"></i>
                            </a>
                        </td>
                        <td style="color: #64748b; font-size: 11px; white-space: nowrap;">${row.posting_date}</td>
                        <td style="font-weight: 500;">${frappe.utils.escape_html(row.customer_name)}</td>
                        <td>
                            <div style="font-weight: 600;">${frappe.utils.escape_html(row.item_name)}</div>
                            <div style="font-size: 10px; color: #94a3b8;">${frappe.utils.escape_html(row.item_code)}</div>
                        </td>
                        <td style="text-align: right; font-weight: 700; white-space: nowrap;">${(row.qty || 0).toLocaleString('en-IN')} <span style="font-size: 10px; color: #94a3b8;">${frappe.utils.escape_html(row.uom || 'Nos')}</span></td>
                        <td style="text-align: right; color: #64748b; white-space: nowrap;">${me.format_currency(row.rate, cur)}</td>
                        <td style="text-align: right; font-weight: 700; color: #0f172a; white-space: nowrap;">${me.format_currency(row.amount, cur)}</td>
                    </tr>
                    `;
                } else if (kpi_type === 'today_payment') {
                    sumAmount += (row.paid_amount || 0);

                    rowsHtml += `
                    <tr>
                        <td style="text-align: center; color: #94a3b8; font-size: 11px; width: 40px;">${rIdx}</td>
                        <td style="font-weight: 600; white-space: nowrap;">
                            <a href="/app/payment-entry/${encodeURIComponent(row.name)}" target="_blank" style="color: #059669; text-decoration: none;">
                                ${frappe.utils.escape_html(row.name)} <i class="fa fa-external-link" style="font-size: 9px; opacity: 0.6;"></i>
                            </a>
                        </td>
                        <td style="color: #64748b; font-size: 11px; white-space: nowrap;">${row.posting_date}</td>
                        <td style="font-weight: 500;">${frappe.utils.escape_html(row.customer_name)}</td>
                        <td><span class="sd-badge sd-badge-info">${frappe.utils.escape_html(row.mode_of_payment || 'Bank')}</span></td>
                        <td style="color: #64748b; font-size: 11px; white-space: nowrap;">${frappe.utils.escape_html(row.reference_no || '-')}</td>
                        <td style="text-align: right; font-weight: 700; color: #15803d; white-space: nowrap;">${me.format_currency(row.paid_amount, cur)}</td>
                    </tr>
                    `;
                }
            });

            tbody.html(rowsHtml);

            // Render Footer Totals
            let footHtml = '';
            if (kpi_type === 'today_sales' || kpi_type === 'monthly_sales') {
                footHtml = `
                    <tr>
                        <td colspan="4" style="text-align: right; font-weight: 700;">Grand Total:</td>
                        <td style="text-align: right; font-weight: 700;">${me.format_currency(sumGrandTotal, cur)}</td>
                        <td style="text-align: right; color: #b91c1c; font-weight: 700;">${me.format_currency(sumOutstanding, cur)}</td>
                        <td></td>
                    </tr>
                `;
            } else if (kpi_type === 'outstanding') {
                footHtml = `
                    <tr>
                        <td colspan="4" style="text-align: right; font-weight: 700;">Grand Total:</td>
                        <td style="text-align: right; font-weight: 700;">${me.format_currency(sumGrandTotal, cur)}</td>
                        <td style="text-align: right; color: #b91c1c; font-weight: 700;">${me.format_currency(sumOutstanding, cur)}</td>
                        <td colspan="2"></td>
                    </tr>
                `;
            } else if (kpi_type === 'qty_sold') {
                footHtml = `
                    <tr>
                        <td colspan="5" style="text-align: right; font-weight: 700;">Grand Total:</td>
                        <td style="text-align: right; font-weight: 700;">${sumQty.toLocaleString('en-IN')}</td>
                        <td></td>
                        <td style="text-align: right; font-weight: 700;">${me.format_currency(sumAmount, cur)}</td>
                    </tr>
                `;
            } else if (kpi_type === 'today_payment') {
                footHtml = `
                    <tr>
                        <td colspan="6" style="text-align: right; font-weight: 700;">Total Collections:</td>
                        <td style="text-align: right; color: #15803d; font-weight: 700;">${me.format_currency(sumAmount, cur)}</td>
                    </tr>
                `;
            }
            tfoot.html(footHtml);

            $(d.body).find('#sd-dlg-record-count').text(`Showing ${filteredRecords.length} of ${records.length} records`);
        }

        renderRows(records);

        // Bind Live Search Filter
        $(d.body).find('#sd-dlg-search').on('input', function() {
            let q = $(this).val().toLowerCase().trim();
            if (!q) {
                activeRecords = records.slice();
            } else {
                activeRecords = records.filter(r => {
                    let text = '';
                    if (kpi_type === 'qty_sold') {
                        text = `${r.invoice || ''} ${r.customer_name || ''} ${r.item_name || ''} ${r.item_code || ''}`;
                    } else if (kpi_type === 'today_payment') {
                        text = `${r.name || ''} ${r.customer_name || ''} ${r.mode_of_payment || ''} ${r.reference_no || ''}`;
                    } else {
                        text = `${r.name || ''} ${r.customer_name || ''} ${r.status || ''}`;
                    }
                    return text.toLowerCase().includes(q);
                });
            }
            renderRows(activeRecords);
        });

        // Bind Export CSV
        $(d.body).find('#sd-dlg-export-csv').on('click', function() {
            me.export_drilldown_to_csv(kpi_type, activeRecords);
        });
    }

    get_drilldown_table_headers(kpi_type) {
        if (kpi_type === 'today_sales' || kpi_type === 'monthly_sales') {
            return `
                <tr>
                    <th style="width: 40px; text-align: center;">#</th>
                    <th>Invoice #</th>
                    <th>Posting Date</th>
                    <th>Customer Name</th>
                    <th style="text-align: right;">Grand Total</th>
                    <th style="text-align: right;">Outstanding</th>
                    <th style="text-align: center;">Status</th>
                </tr>
            `;
        } else if (kpi_type === 'outstanding') {
            return `
                <tr>
                    <th style="width: 40px; text-align: center;">#</th>
                    <th>Invoice #</th>
                    <th>Posting Date</th>
                    <th>Customer Name</th>
                    <th style="text-align: right;">Grand Total</th>
                    <th style="text-align: right;">Outstanding</th>
                    <th style="text-align: center;">Overdue</th>
                    <th style="text-align: center;">Status</th>
                </tr>
            `;
        } else if (kpi_type === 'qty_sold') {
            return `
                <tr>
                    <th style="width: 40px; text-align: center;">#</th>
                    <th>Invoice #</th>
                    <th>Posting Date</th>
                    <th>Customer Name</th>
                    <th>Item Details</th>
                    <th style="text-align: right;">Qty Sold</th>
                    <th style="text-align: right;">Rate</th>
                    <th style="text-align: right;">Amount</th>
                </tr>
            `;
        } else if (kpi_type === 'today_payment') {
            return `
                <tr>
                    <th style="width: 40px; text-align: center;">#</th>
                    <th>Payment Entry #</th>
                    <th>Posting Date</th>
                    <th>Customer / Party</th>
                    <th>Mode of Payment</th>
                    <th>Reference #</th>
                    <th style="text-align: right;">Amount Received</th>
                </tr>
            `;
        }
        return '';
    }

    export_drilldown_to_csv(kpi_type, records) {
        let me = this;
        if (!records || records.length === 0) {
            frappe.msgprint(__('No data to export.'));
            return;
        }

        let headers = [];
        let rows = [];

        if (kpi_type === 'today_sales' || kpi_type === 'monthly_sales') {
            headers = ['#', 'Invoice Number', 'Posting Date', 'Customer', 'Grand Total', 'Outstanding Amount', 'Status'];
            rows.push(headers);
            records.forEach((r, i) => {
                rows.push([
                    i + 1,
                    `"${(r.name || '').replace(/"/g, '""')}"`,
                    r.posting_date || '',
                    `"${(r.customer_name || '').replace(/"/g, '""')}"`,
                    r.grand_total || 0,
                    r.outstanding_amount || 0,
                    r.status || ''
                ]);
            });
        } else if (kpi_type === 'outstanding') {
            headers = ['#', 'Invoice Number', 'Posting Date', 'Customer', 'Grand Total', 'Outstanding Amount', 'Overdue Days', 'Status'];
            rows.push(headers);
            records.forEach((r, i) => {
                rows.push([
                    i + 1,
                    `"${(r.name || '').replace(/"/g, '""')}"`,
                    r.posting_date || '',
                    `"${(r.customer_name || '').replace(/"/g, '""')}"`,
                    r.grand_total || 0,
                    r.outstanding_amount || 0,
                    r.overdue_days || 0,
                    r.status || ''
                ]);
            });
        } else if (kpi_type === 'qty_sold') {
            headers = ['#', 'Invoice Number', 'Posting Date', 'Customer', 'Item Code', 'Item Name', 'Qty', 'UOM', 'Rate', 'Amount'];
            rows.push(headers);
            records.forEach((r, i) => {
                rows.push([
                    i + 1,
                    `"${(r.invoice || '').replace(/"/g, '""')}"`,
                    r.posting_date || '',
                    `"${(r.customer_name || '').replace(/"/g, '""')}"`,
                    `"${(r.item_code || '').replace(/"/g, '""')}"`,
                    `"${(r.item_name || '').replace(/"/g, '""')}"`,
                    r.qty || 0,
                    r.uom || 'Nos',
                    r.rate || 0,
                    r.amount || 0
                ]);
            });
        } else if (kpi_type === 'today_payment') {
            headers = ['#', 'Payment Entry Number', 'Posting Date', 'Customer / Party', 'Mode of Payment', 'Reference Number', 'Amount Received'];
            rows.push(headers);
            records.forEach((r, i) => {
                rows.push([
                    i + 1,
                    `"${(r.name || '').replace(/"/g, '""')}"`,
                    r.posting_date || '',
                    `"${(r.customer_name || '').replace(/"/g, '""')}"`,
                    `"${(r.mode_of_payment || '').replace(/"/g, '""')}"`,
                    `"${(r.reference_no || '').replace(/"/g, '""')}"`,
                    r.paid_amount || 0
                ]);
            });
        }

        let csvContent = 'data:text/csv;charset=utf-8,' + rows.map(e => e.join(',')).join('\n');
        let encodedUri = encodeURI(csvContent);
        let link = document.createElement('a');
        link.setAttribute('href', encodedUri);
        link.setAttribute('download', `${kpi_type}_drilldown_${frappe.datetime.get_today()}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    format_currency(val, currency) {
        val = parseFloat(val) || 0;
        let formatted = val.toLocaleString('en-IN', {
            maximumFractionDigits: 2,
            minimumFractionDigits: 2
        });
        return (currency === 'INR' ? '₹ ' : currency + ' ') + formatted;
    }

    format_compact_currency(val) {
        val = parseFloat(val) || 0;
        if (val >= 10000000) {
            return '₹ ' + (val / 10000000).toFixed(2) + ' Cr';
        } else if (val >= 100000) {
            return '₹ ' + (val / 100000).toFixed(2) + ' Lakhs';
        }
        return '₹ ' + val.toLocaleString('en-IN', { maximumFractionDigits: 2 });
    }
}

window.SalesDashboard = SalesDashboard;
