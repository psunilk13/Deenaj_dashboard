frappe.pages['management'].on_page_load = function(wrapper) {
    var page = frappe.ui.make_app_page({
        parent: wrapper,
        title: 'Algae Production Dashboard',
        single_column: true
    });

    // 1. Build the HTML Layout
    let dashboard_html = `
        <style>
            .kpi-card { background: #ffffff; border-radius: 12px; padding: 24px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05), 0 2px 4px -1px rgba(0, 0, 0, 0.03); border: 1px solid #f1f5f9; transition: transform 0.2s ease, box-shadow 0.2s ease; position: relative; overflow: hidden; }
            .kpi-card:hover { transform: translateY(-4px); box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.08), 0 4px 6px -2px rgba(0, 0, 0, 0.04); }
            .kpi-title { font-size: 13px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 10px; }
            .kpi-value { font-size: 32px; font-weight: 800; color: #0f172a; margin: 0; line-height: 1.2; }
            .kpi-icon { position: absolute; top: 24px; right: 24px; font-size: 28px; opacity: 0.15; }
            .accent-blue { border-top: 4px solid #3b82f6; }
            .accent-green { border-top: 4px solid #10b981; }
            .accent-purple { border-top: 4px solid #8b5cf6; }
            .accent-blue .kpi-icon { color: #3b82f6; }
            .accent-green .kpi-icon { color: #10b981; }
            .accent-purple .kpi-icon { color: #8b5cf6; }
            
            /* Custom Table Link Style */
            .batch-link { color: #2563eb; text-decoration: none; transition: color 0.2s; }
            .batch-link:hover { color: #1d4ed8; text-decoration: underline; }
        </style>

        <div class="management-dashboard" style="padding: 15px;">
            <!-- KPI Row -->
            <div class="row custom-kpi-row" style="margin-bottom: 30px;">
                <div class="col-md-4">
                    <div class="kpi-card accent-blue">
                        <i class="fa fa-cubes kpi-icon"></i>
                        <div class="kpi-title">Active Batches</div>
                        <div class="kpi-value" id="kpi-active-batches">...</div>
                    </div>
                </div>
                <div class="col-md-4">
                    <div class="kpi-card accent-green">
                        <i class="fa fa-leaf kpi-icon"></i>
                        <div class="kpi-title">Species Tracked</div>
                        <div class="kpi-value" id="kpi-species-tracked">...</div>
                    </div>
                </div>
                <div class="col-md-4">
                    <div class="kpi-card accent-purple">
                        <i class="fa fa-bar-chart kpi-icon"></i>
                        <div class="kpi-title">Avg Units / Batch</div>
                        <div class="kpi-value" id="kpi-avg-units">...</div>
                    </div>
                </div>
            </div>
            
            <!-- 2nd Chart: Status Stacked Bar Chart -->
            <div class="row" style="margin-bottom: 15px;">
                <div class="col-md-12">
                    <div class="card" style="padding: 20px; background: #fff; border-radius: 12px; border: 1px solid #e2e8f0; box-shadow: 0 1px 3px rgba(0,0,0,0.04);">
                        <h5 class="font-weight-bold text-center mb-3" style="color: #334155;">Batch by Status</h5>
                        <div id="status-chart-container" style="width: 100%; height: 200px;"></div>
                    </div>
                </div>
            </div>

            <!-- 3rd Section: Small Line Charts (Temp & pH) -->
            <div class="row" style="margin-bottom: 30px;">
                <div class="col-md-6">
                    <div class="card" style="padding: 20px; background: #fff; border-radius: 12px; border: 1px solid #e2e8f0; box-shadow: 0 1px 3px rgba(0,0,0,0.04);">
                        <h6 class="font-weight-bold text-muted mb-2 text-center">Room Temperature Trend</h6>
                        <div id="temp-chart-container" style="width: 100%; height: 120px;"></div>
                    </div>
                </div>
                <div class="col-md-6">
                    <div class="card" style="padding: 20px; background: #fff; border-radius: 12px; border: 1px solid #e2e8f0; box-shadow: 0 1px 3px rgba(0,0,0,0.04);">
                        <h6 class="font-weight-bold text-muted mb-2 text-center">pH Trend</h6>
                        <div id="ph-chart-container" style="width: 100%; height: 120px;"></div>
                    </div>
                </div>
            </div>

            <!-- 4th Section: Culture Colour Cards -->
            <div class="row" style="margin-bottom: 30px;">
                <div class="col-md-12">
                    <div class="card" style="padding: 20px; background: #fff; border-radius: 12px; border: 1px solid #e2e8f0; box-shadow: 0 1px 3px rgba(0,0,0,0.04);">
                        <h5 class="font-weight-bold text-center mb-4" style="font-size: 15px; color: #334155;">Culture colour distribution (visual observations)</h5>
                        <div id="colour-cards-container" class="d-flex flex-row flex-wrap justify-content-center" style="gap: 15px;">
                            <!-- Cards injected here -->
                        </div>
                    </div>
                </div>
            </div>

            <!-- 5th Section: Batch Details Table -->
            <div class="row">
                <div class="col-md-12">
                    <div class="card" style="padding: 20px; background: #fff; border-radius: 12px; border: 1px solid #e2e8f0; box-shadow: 0 1px 3px rgba(0,0,0,0.04);">
                        <h5 class="font-weight-bold mb-4" style="font-size: 15px; color: #334155;">Active batches detail</h5>
                        <div class="table-responsive">
                            <table class="table table-hover" style="font-size: 13px;">
                                <thead style="background-color: #f8f9fa; border-top: 1px solid #e2e8f0;">
                                    <tr>
                                        <th style="color: #475569; font-weight: 600;">Batch</th>
                                        <th style="color: #475569; font-weight: 600;">Species</th>
                                        <th style="color: #475569; font-weight: 600;">Status</th>
                                        <th style="color: #475569; font-weight: 600;">Units</th>
                                        <th style="color: #475569; font-weight: 600;">Colour</th>
                                    </tr>
                                </thead>
                                <tbody id="batch-table-body">
                                    <!-- Rows injected here -->
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;

    $(wrapper).find('.layout-main-section').html(dashboard_html);

    // 2. Fetch Data
    load_dashboard_data();

    function load_dashboard_data() {
        // Fetch In-Progress Species Data (KPIs 1 & 2)
        frappe.call({
            method: 'deenaj_dashboard.deenaj_dashboard.page.management.management.get_in_progress_species_count',
            callback: function(r) {
                let data = r.message || [];
                let active_batches = data.reduce((sum, row) => sum + row.species_count, 0);
                let species_tracked = data.length;

                $('#kpi-active-batches').text(active_batches);
                $('#kpi-species-tracked').text(species_tracked);
            }
        });

        // Fetch Avg Units (KPI 3)
        frappe.call({
            method: 'deenaj_dashboard.deenaj_dashboard.page.management.management.get_average_units_per_batch',
            callback: function(r) {
                let avg_units = r.message !== undefined ? parseFloat(r.message) : 0;
                $('#kpi-avg-units').text(avg_units.toFixed(1));
            }
        });

        // Fetch Status Data (Stacked Bar Chart with Color Mapping)
        frappe.call({
            method: 'deenaj_dashboard.deenaj_dashboard.page.management.management.get_batch_status_count',
            callback: function(r) {
                let data = r.message || [];
                let legend_data = [];
                let series_data = data.map((row) => {
                    let status_name = row.status || 'Unknown';
                    let lowerStatus = status_name.toLowerCase();
                    legend_data.push(status_name);
                    
                    // Map colours for ECharts specific to status
                    let barColor = '#94a3b8'; // Default Slate Gray
                    if (lowerStatus === 'completed' || lowerStatus === 'harvested') {
                        barColor = '#10b981'; // Green
                    } else if (lowerStatus === 'in progress' || lowerStatus === 'in-progress') {
                        barColor = '#3b82f6'; // Blue
                    } else if (lowerStatus === 'failed') {
                        barColor = '#ef4444'; // Red
                    }

                    return {
                        name: status_name, 
                        type: 'bar', 
                        stack: 'total', 
                        barWidth: '40%', 
                        itemStyle: { color: barColor }, // Apply specific color here
                        label: { show: true, formatter: '{c}' }, 
                        data: [row.status_count] 
                    };
                });
                render_stacked_echart(legend_data, series_data);
            }
        });

        // Fetch Environmental Data (Line Charts)
        frappe.call({
            method: 'deenaj_dashboard.deenaj_dashboard.page.management.management.get_environmental_data',
            callback: function(r) {
                let data = r.message || [];
                let x_axis_data = [];
                let temp_data = [];
                let ph_data = [];

                data.forEach(row => {
                    x_axis_data.push(row.date || row.name || 'N/A'); 
                    temp_data.push(row.room_temperature || 0);
                    ph_data.push(row.ph || 0);
                });

                render_small_line_chart('temp-chart-container', x_axis_data, temp_data, '#ef4444');
                render_small_line_chart('ph-chart-container', x_axis_data, ph_data, '#3b82f6');
            }
        });

        // Fetch Colour Distribution Data
        frappe.call({
            method: 'deenaj_dashboard.deenaj_dashboard.page.management.management.get_colour_distribution',
            callback: function(r) {
                let data = r.message || [];
                let container = $('#colour-cards-container');
                container.empty();

                if (data.length === 0) {
                    container.html('<div class="w-100 text-center text-muted" style="font-size: 12px;">No colour data available.</div>');
                    return;
                }

                data.forEach(row => {
                    let colourName = row.colour || 'Unverified';
                    let totalUnits = row.total_units || 0;
                    let indicatorColor = get_color_code(colourName);
                    
                    let cardHtml = `
                        <div style="flex: 1; min-width: 150px; max-width: 250px;">
                            <div style="padding: 15px 10px; background: #fbfbfb; border-radius: 8px; border: 1px solid #e5e7eb; text-align: center; height: 100%; transition: box-shadow 0.2s ease;" onmouseover="this.style.boxShadow='0 4px 6px -1px rgba(0,0,0,0.05)'" onmouseout="this.style.boxShadow='none'">
                                <div style="width: 14px; height: 14px; border-radius: 50%; background-color: ${indicatorColor}; margin: 0 auto 8px auto; box-shadow: inset 0 2px 4px rgba(0,0,0,0.1);"></div>
                                <div style="font-size: 14px; font-weight: 700; color: #1e293b; margin-bottom: 2px;">${colourName}</div>
                                <div style="font-size: 12px; color: #64748b;">${totalUnits} units</div>
                            </div>
                        </div>
                    `;
                    container.append(cardHtml);
                });
            }
        });

        // Fetch Detailed Batch Data for the Table
        frappe.call({
            method: 'deenaj_dashboard.deenaj_dashboard.page.management.management.get_batch_details',
            callback: function(r) {
                let data = r.message || [];
                let tbody = $('#batch-table-body');
                tbody.empty();

                if (data.length === 0) {
                    tbody.html('<tr><td colspan="5" class="text-center text-muted py-4">No batch details available.</td></tr>');
                    return;
                }

                data.forEach(row => {
                    let colourName = row.colour || 'Unverified';
                    let indicatorColor = get_color_code(colourName);
                    
                    // Status styling
                    let status = row.status || '-';
                    let lowerStatus = status.toLowerCase();
                    let statusBg = '#f1f5f9'; // Default Gray Background
                    let statusColor = '#475569'; // Default Gray Text

                    if (lowerStatus === 'completed' || lowerStatus === 'harvested') {
                        statusBg = '#dcfce3'; // Light Green
                        statusColor = '#166534'; // Dark Green
                    } else if (lowerStatus === 'in progress' || lowerStatus === 'in-progress') {
                        statusBg = '#dbeafe'; // Light Blue
                        statusColor = '#1e40af'; // Dark Blue
                    } else if (lowerStatus === 'failed') {
                        statusBg = '#fee2e2'; // Light Red
                        statusColor = '#991b1b'; // Dark Red
                    }

                    // Create link to the specific record format: /app/[doctype-slug]/[docname]
                    let batchLink = row.name ? 
                        `<a href="/app/algae-production-batch/${encodeURIComponent(row.name)}" class="batch-link font-weight-bold">${row.name}</a>` : 
                        '-';

                    let tr = `
                        <tr>
                            <td>${batchLink}</td>
                            <td style="color: #475569;">${row.algae_species || '-'}</td>
                            <td>
                                <span style="background: ${statusBg}; padding: 4px 8px; border-radius: 4px; font-size: 11px; font-weight: 600; color: ${statusColor}; text-transform: uppercase;">
                                    ${status}
                                </span>
                            </td>
                            <td style="color: #475569; font-weight: 500;">${row.no_of_units || 0}</td>
                            <td style="color: #475569;">
                                <div style="display: flex; align-items: center; gap: 8px;">
                                    <span style="width: 10px; height: 10px; border-radius: 50%; background-color: ${indicatorColor}; display: inline-block;"></span>
                                    ${colourName}
                                </div>
                            </td>
                        </tr>
                    `;
                    tbody.append(tr);
                });
            }
        });
    }

    // Helper Function
    function get_color_code(colorString) {
        let lowerName = (colorString || '').toLowerCase();
        if (lowerName.includes('deep green')) return '#10b981'; 
        if (lowerName.includes('pale yellow')) return '#f59e0b'; 
        if (lowerName.includes('brownish')) return '#ef4444'; 
        if (lowerName.includes('dark brown')) return '#451a03';
        if (lowerName.includes('golden brown')) return '#a16207';
        return '#94a3b8'; // Default slate
    }

    // Render Status Stacked EChart
    function render_stacked_echart(legendData, seriesData) {
        var chartDom = document.getElementById('status-chart-container');
        if (echarts.getInstanceByDom(chartDom)) { echarts.dispose(chartDom); }
        var myChart = echarts.init(chartDom);
        
        var option = {
            tooltip: { trigger: 'item', formatter: '{a}: {c} Batches' },
            legend: { data: legendData, bottom: 0, icon: 'circle', itemWidth: 10, itemHeight: 10, textStyle: { fontSize: 12, color: '#475569' } },
            grid: { left: '2%', right: '2%', top: '10%', bottom: '25%', containLabel: true },
            xAxis: { type: 'value', show: false },
            yAxis: { type: 'category', data: ['Batches'], show: false },
            series: seriesData
        };

        myChart.setOption(option);
        window.addEventListener('resize', function() { myChart.resize(); });
    }

    // Render Small Line Charts for Environment Data
    function render_small_line_chart(elementId, xData, yData, lineColor) {
        var chartDom = document.getElementById(elementId);
        if (echarts.getInstanceByDom(chartDom)) { echarts.dispose(chartDom); }
        var myChart = echarts.init(chartDom);

        var option = {
            tooltip: { trigger: 'axis' },
            grid: { left: '8%', right: '2%', top: '10%', bottom: '15%', containLabel: true },
            xAxis: { type: 'category', data: xData, show: false },
            yAxis: { type: 'value', scale: true, splitLine: { show: false } },
            series: [{
                data: yData, type: 'line', smooth: true, showSymbol: false, label: { show: false },
                lineStyle: { color: lineColor, width: 3 }, itemStyle: { color: lineColor }
            }]
        };

        myChart.setOption(option);
        window.addEventListener('resize', function() { myChart.resize(); });
    }
};