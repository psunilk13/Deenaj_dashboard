frappe.pages['management3'].on_page_load = function(wrapper) {
    var page = frappe.ui.make_app_page({
        parent: wrapper,
        title: 'Algae Management Dashboard',
        single_column: true
    });

    // Custom CSS injection for modern, polished UI design
    $('<style>')
        .prop('type', 'text/css')
        .html(`
            .mgmt-kpi-card {
                background: var(--card-bg, #ffffff);
                border: 1px solid var(--border-color, #e2e8f0);
                border-radius: 12px;
                padding: 20px;
                display: flex;
                align-items: center;
                gap: 16px;
                box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05), 0 2px 4px -1px rgba(0, 0, 0, 0.03);
                transition: transform 0.2s ease, box-shadow 0.2s ease;
                margin-bottom: 20px;
            }
            .mgmt-kpi-card:hover {
                transform: translateY(-2px);
                box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.08), 0 4px 6px -2px rgba(0, 0, 0, 0.04);
            }
            .mgmt-kpi-icon {
                width: 52px;
                height: 52px;
                border-radius: 10px;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 22px;
                flex-shrink: 0;
            }
            .mgmt-kpi-content {
                display: flex;
                flex-direction: column;
            }
            .mgmt-kpi-title {
                font-size: 13px;
                font-weight: 600;
                color: var(--text-muted, #718096);
                text-transform: uppercase;
                letter-spacing: 0.5px;
                margin-bottom: 4px;
            }
            .mgmt-kpi-value {
                font-size: 26px;
                font-weight: 700;
                color: var(--text-color, #2d3748);
                line-height: 1.1;
            }
            .mgmt-card-container {
                background: var(--card-bg, #ffffff);
                border: 1px solid var(--border-color, #e2e8f0);
                border-radius: 12px;
                padding: 20px;
                margin-bottom: 20px;
                box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);
            }
        `)
        .appendTo('head');

    let $body = $(page.body);
    $body.html(`
        <!-- Modern KPI Cards Row -->
        <div class="row" style="margin: 15px 0 5px 0;">
            <div class="col-md-4">
                <div class="mgmt-kpi-card">
                    <div class="mgmt-kpi-icon" style="background-color: rgba(49, 130, 206, 0.1); color: #3182ce;">
                        <i class="fa fa-spinner fa-spin"></i>
                    </div>
                    <div class="mgmt-kpi-content">
                        <span class="mgmt-kpi-title">Active Batches</span>
                        <span id="kpi-active" class="mgmt-kpi-value">-</span>
                    </div>
                </div>
            </div>
            <div class="col-md-4">
                <div class="mgmt-kpi-card">
                    <div class="mgmt-kpi-icon" style="background-color: rgba(56, 161, 105, 0.1); color: #38a169;">
                        <i class="fa fa-check-circle"></i>
                    </div>
                    <div class="mgmt-kpi-content">
                        <span class="mgmt-kpi-title">Completed Batches</span>
                        <span id="kpi-completed" class="mgmt-kpi-value">-</span>
                    </div>
                </div>
            </div>
            <div class="col-md-4">
                <div class="mgmt-kpi-card">
                    <div class="mgmt-kpi-icon" style="background-color: rgba(229, 62, 62, 0.1); color: #e53e3e;">
                        <i class="fa fa-exclamation-triangle"></i>
                    </div>
                    <div class="mgmt-kpi-content">
                        <span class="mgmt-kpi-title">Failed Batches</span>
                        <span id="kpi-failed" class="mgmt-kpi-value">-</span>
                    </div>
                </div>
            </div>
        </div>

        <!-- Charts Row -->
        <div class="row" style="margin: 10px 0;">
            <div class="col-md-6">
                <div class="mgmt-card-container">
                    <h5 style="margin-bottom: 15px; font-weight: 600; color: var(--text-color);">Algae Volume Summary</h5>
                    <div id="echart-algae-summary" style="width: 100%; height: 280px;"></div>
                </div>
            </div>
            <div class="col-md-6">
                <div class="mgmt-card-container">
                    <h5 style="margin-bottom: 15px; font-weight: 600; color: var(--text-color);">Container Units Summary</h5>
                    <div id="echart-container-units" style="width: 100%; height: 280px;"></div>
                </div>
            </div>
        </div>
    `);

    // Load KPI Data and Initialize Charts
    loadKPIData();

    if (typeof echarts === 'undefined') {
        $.getScript("https://cdn.jsdelivr.net/npm/echarts@5.4.3/dist/echarts.min.js", function() {
            initCharts();
        });
    } else {
        initCharts();
    }

    function initCharts() {
        renderAlgaeSummaryChart();
        renderContainerUnitsChart();
    }

    function loadKPIData() {
        frappe.call({
            method: "deenaj_dashboard.deenaj_dashboard.page.management3.management3.get_batch_status_summary",
            callback: function(r) {
                if (r.message) {
                    let data = r.message;
                    $('#kpi-active').text(data.in_progress || 0);
                    $('#kpi-completed').text(data.completed || 0);
                    $('#kpi-failed').text(data.failed || 0);
                }
            }
        });
    }

    function renderAlgaeSummaryChart() {
        frappe.call({
            method: "deenaj_dashboard.deenaj_dashboard.page.management3.management3.get_algae_summary",
            callback: function(r) {
                if (r.message) {
                    let data = r.message;
                    let chartDom = document.getElementById('echart-algae-summary');
                    let myChart = echarts.init(chartDom);
                    
                    let option = {
                        tooltip: { trigger: 'axis' },
                        grid: { top: 30, right: 20, bottom: 30, left: 40, containLabel: true },
                        xAxis: {
                            type: 'category',
                            data: ["Initial Algae", "Current Algae", "Used Algae"]
                        },
                        yAxis: { type: 'value' },
                        series: [{
                            data: [
                                data["Initial Algae"] || 0, 
                                data["Current Algae"] || 0, 
                                data["Used Algae"] || 0
                            ],
                            type: 'bar',
                            label: {
                                show: true,
                                position: 'top',
                                fontSize: 12
                            },
                            itemStyle: { color: '#3182ce', borderRadius: [4, 4, 0, 0] }
                        }]
                    };
                    myChart.setOption(option);
                    window.addEventListener('resize', () => myChart.resize());
                }
            }
        });
    }

    function renderContainerUnitsChart() {
        frappe.call({
            method: "deenaj_dashboard.deenaj_dashboard.page.management3.management3.get_container_units_summary",
            callback: function(r) {
                if (r.message) {
                    let rows = r.message;
                    let labels = rows.map(row => row["Container Type"]);
                    let values = rows.map(row => row["Units"]);

                    let chartDom = document.getElementById('echart-container-units');
                    let myChart = echarts.init(chartDom);

                    let option = {
                        tooltip: { trigger: 'axis' },
                        grid: { top: 30, right: 20, bottom: 40, left: 40, containLabel: true },
                        xAxis: {
                            type: 'category',
                            data: labels,
                            axisLabel: { interval: 0, rotate: 15 }
                        },
                        yAxis: { type: 'value' },
                        series: [{
                            data: values,
                            type: 'bar',
                            label: {
                                show: true,
                                position: 'top',
                                fontSize: 12
                            },
                            itemStyle: { color: '#805ad5', borderRadius: [4, 4, 0, 0] }
                        }]
                    };
                    myChart.setOption(option);
                    window.addEventListener('resize', () => myChart.resize());
                }
            }
        });
    }
};