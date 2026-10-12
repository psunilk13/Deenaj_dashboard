frappe.pages['accounting2'].on_page_load = function(wrapper) {
    var page = frappe.ui.make_app_page({
        parent: wrapper,
        title: 'Profit & Loss Summary',
        single_column: true
    });

    // 1. KPI Container (Reduced margins)
    let $kpi_container =$('<div class="kpi-container" style="margin: 10px 15px;"></div>').appendTo(page.main);
    $kpi_container.html('<div class="text-muted" style="font-size: 12px;">Loading KPIs...</div>');

    // 2. Wrap Charts in a Flexbox to put them Side-by-Side
    let $charts_wrapper =$('<div style="display: flex; gap: 15px; margin: 10px 15px;"></div>').appendTo(page.main);

    // Revenue Chart (Left Side) - Height reduced to 220px
    let $chart_container =$(`
        <div style="flex: 1; min-width: 0; padding: 12px; background-color: #fff; border: 1px solid #E2E8F0; border-radius: 6px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                <div style="font-size: 13px; font-weight: 600; color: #002D3A;">Monthly Revenue (Rs Cr)</div>
                <select id="fy-filter" class="form-control form-control-sm" style="width: 130px; font-size: 11px; height: 26px;">
                    <option value="">Loading...</option>
                </select>
            </div>
            <div id="revenue-chart" style="width: 100%; height: 220px;"></div>
        </div>
    `).appendTo($charts_wrapper);

    // Expense Chart (Right Side) - Height reduced to 220px
    let $expense_container =$(`
        <div style="flex: 1; min-width: 0; padding: 12px; background-color: #fff; border: 1px solid #E2E8F0; border-radius: 6px;">
            <div style="font-size: 13px; font-weight: 600; color: #002D3A; margin-bottom: 8px;">Top Expenses (% of Rev)</div>
            <div id="expense-chart" style="width: 100%; height: 220px;"></div>
        </div>
    `).appendTo($charts_wrapper);

    // 3. Dynamic Table Container (Reduced padding, added internal scrolling)
    let $pnl_container =$(`
        <div style="margin: 10px 15px; padding: 12px; background-color: #fff; border: 1px solid #E2E8F0; border-radius: 6px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                <div style="font-size: 13px; font-weight: 600; color: #002D3A;">Profit & Loss Summary</div>
                <div style="display: flex; gap: 8px;">
                    <select id="pnl-from-fy" class="form-control form-control-sm" style="width: 110px; font-size: 11px; height: 26px;"></select>
                    <span style="align-self: center; font-size: 11px; color: #64748B;">to</span>
                    <select id="pnl-to-fy" class="form-control form-control-sm" style="width: 110px; font-size: 11px; height: 26px;"></select>
                </div>
            </div>
            <!-- Internal scrolling restricted to 200px max height -->
            <div id="pnl-table-wrapper" style="max-height: 200px; overflow-y: auto; overflow-x: auto; border: 1px solid #E2E8F0;">
                <div class="text-muted" style="font-size: 12px; padding: 10px;">Loading table...</div>
            </div>
        </div>
    `).appendTo(page.main);

    // 4. Load Initial Data
    load_kpis();
    load_fiscal_years_and_init_components();
    fetch_expense_data();

    // 5. API Calls & Logic
    function load_kpis() {
        frappe.call({
            method: "deenaj_dashboard.deenaj_dashboard.page.accounting2.accounting2.get_ytd_kpis",
            callback: function(r) {
                if (r.message && !r.message.error) render_kpi_dashboard($kpi_container, r.message);
            }
        });
    }

    function load_fiscal_years_and_init_components() {
        frappe.call({
            method: "deenaj_dashboard.deenaj_dashboard.page.accounting2.accounting2.get_fiscal_years",
            callback: function(r) {
                if (r.message && r.message.length > 0) {
                    let all_fys = r.message;
                    let options = all_fys.map(fy => `<option value="${fy}">${fy}</option>`).join('');
                    
                    $('#fy-filter').html(options);
                    $('#fy-filter').on('change', function() { fetch_revenue_chart_data($(this).val()); });

                    $('#pnl-from-fy').html(options);
                    $('#pnl-to-fy').html(options);

                    let newest = all_fys[0];
                    let oldest_default = all_fys[Math.min(2, all_fys.length - 1)];
                    
                    $('#pnl-to-fy').val(newest);
                    $('#pnl-from-fy').val(oldest_default);

                    $('#pnl-from-fy, #pnl-to-fy').on('change', function() {
                        fetch_pnl_table_data($('#pnl-from-fy').val(), $('#pnl-to-fy').val());
                    });

                    fetch_revenue_chart_data(null);
                    fetch_pnl_table_data(oldest_default, newest);
                }
            }
        });
    }

    function fetch_revenue_chart_data(fiscal_year) {
        show_loading('revenue-chart');
        frappe.call({
            method: "deenaj_dashboard.deenaj_dashboard.page.accounting2.accounting2.get_monthly_revenue_chart",
            args: { fiscal_year: fiscal_year },
            callback: function(r) {
                hide_loading('revenue-chart');
                if (r.message && !r.message.error) {
                    if (r.message.active_fy && !$('#fy-filter').val()) $('#fy-filter').val(r.message.active_fy);
                    render_revenue_chart(r.message);
                }
            }
        });
    }

    function fetch_expense_data() {
        show_loading('expense-chart');
        frappe.call({
            method: "deenaj_dashboard.deenaj_dashboard.page.accounting2.accounting2.get_expense_breakdown",
            callback: function(r) {
                hide_loading('expense-chart');
                if (r.message && !r.message.error) render_expense_chart(r.message);
            }
        });
    }

    function fetch_pnl_table_data(from_year, to_year) {
        $('#pnl-table-wrapper').html('<div class="text-muted" style="font-size:12px; padding:10px;">Loading table...</div>');
        frappe.call({
            method: "deenaj_dashboard.deenaj_dashboard.page.accounting2.accounting2.get_multi_year_pnl",
            args: { from_year: from_year, to_year: to_year },
            callback: function(r) {
                if (r.message && !r.message.error) {
                    $('#pnl-from-fy').val(r.message.from_year);
                    $('#pnl-to-fy').val(r.message.to_year);
                    render_pnl_table(r.message);
                }
            }
        });
    }

    // 6. Render Layouts & Charts (Shrunk text & padding)
    function render_kpi_dashboard($container, data) {
        let fmtPct = (v) => (v || 0).toFixed(1);
        let toCr = (v) => ((v || 0) / 10000000).toFixed(2); 
        let html = `<div style="display: flex; background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; overflow-x: auto;">
            ${kpi_card('REVENUE YTD', 'Rs', toCr(data.revenue), 'Cr')}
            ${kpi_card('GROSS MARGIN', '', fmtPct(data.gm_pct), '%')}
            ${kpi_card('EBITDA', 'Rs', toCr(data.ebitda), 'Cr / ' + fmtPct(data.ebitda_pct) + '%')}
            ${kpi_card('NET PROFIT', 'Rs', toCr(data.np), 'Cr / ' + fmtPct(data.np_pct) + '%')}
        </div>`;
        $container.html(html);
    }

    function kpi_card(title, prefix, value, suffix) {
        return `<div style="flex: 1; min-width: 150px; padding: 12px 15px; border-left: 3px solid #002D3A;">
            <div style="font-size: 10px; font-weight: 600; letter-spacing: 0.5px; color: #64748B; margin-bottom: 4px;">${title}</div>
            <div style="display: flex; align-items: baseline; gap: 4px;">
                <span style="font-size: 18px; font-weight: 800; color: #002D3A; letter-spacing: -0.5px;">${prefix ? prefix + ' ' : ''}${value}</span>
                <span style="font-size: 11px; font-weight: 500; color: #64748B;">${suffix}</span>
            </div>
        </div>`;
    }

    function render_revenue_chart(data) {
        let chartDom = document.getElementById('revenue-chart');
        if (!data.chart_labels || data.chart_labels.length === 0) return;
        let formattedChartValues = data.chart_values.map(val => ((val || 0) / 10000000).toFixed(2));
        let myChart = echarts.getInstanceByDom(chartDom) || echarts.init(chartDom);
        myChart.setOption({
            tooltip: { trigger: 'axis', textStyle: { fontSize: 11 }, formatter: (p) => `${p[0].name}<br/>${p[0].marker} <b>Rs ${p[0].value} Cr</b>` },
            grid: { left: '3%', right: '4%', bottom: '5%', top: '8%', containLabel: true },
            xAxis: { type: 'category', boundaryGap: false, data: data.chart_labels, axisLine: { lineStyle: { color: '#E2E8F0' } }, axisLabel: { fontSize: 10 } },
            yAxis: { type: 'value', splitLine: { lineStyle: { color: '#F1F5F9', type: 'dashed' } }, axisLabel: { fontSize: 10 } },
            series: [{
                name: 'Revenue', type: 'line', smooth: true, symbolSize: 6, itemStyle: { color: '#002D3A' },
                areaStyle: { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [ { offset: 0, color: 'rgba(0, 45, 58, 0.4)' }, { offset: 1, color: 'rgba(0, 45, 58, 0.0)' } ]) },
                data: formattedChartValues
            }]
        }, true);
        $(window).on('resize', () => { if (myChart) myChart.resize(); });
    }

    function render_expense_chart(data) {
        let chartDom = document.getElementById('expense-chart');
        if (!data || data.length === 0) return;
        let reversedData = [...data].reverse(); 
        let categories = reversedData.map(d => d.category_name);
        let amounts = reversedData.map(d => ((d.amount || 0) / 100000).toFixed(2)); 
        let percentages = reversedData.map(d => d.percentage_of_revenue || 0);
        let myChart = echarts.getInstanceByDom(chartDom) || echarts.init(chartDom);
        myChart.setOption({
            tooltip: { trigger: 'axis', textStyle: { fontSize: 11 }, axisPointer: { type: 'shadow' }, formatter: function (p) { let idx = p[0].dataIndex; return `<b>${categories[idx]}</b><br/>${p[0].marker} Rs ${amounts[idx]} Lakhs<br/>% of Rev: <b>${percentages[idx]}%</b>`; } },
            grid: { left: '2%', right: '10%', bottom: '2%', top: '2%', containLabel: true },
            xAxis: { type: 'value', splitLine: { lineStyle: { color: '#F1F5F9', type: 'dashed' } }, axisLabel: { fontSize: 10, formatter: '{value} L' } },
            yAxis: { type: 'category', data: categories, axisLabel: { fontSize: 10, width: 100, overflow: 'truncate' }, axisLine: { lineStyle: { color: '#E2E8F0' } } },
            series: [{
                name: 'Amount (Lakhs)', type: 'bar', barWidth: '60%', itemStyle: { color: '#DB2777', borderRadius: [0, 2, 2, 0] },
                label: { show: true, position: 'right', formatter: function(p) { return percentages[p.dataIndex] > 0 ? `${percentages[p.dataIndex]}%` : ''; }, color: '#64748B', fontSize: 10 },
                data: amounts
            }]
        }, true);
        $(window).on('resize', () => { if (myChart) myChart.resize(); });
    }

    // 7. Render Dynamic P&L Table (Shrunk font & padding)
    function render_pnl_table(res) {
        let cols = res.columns;
        let data = res.data;
        // Added .table-sm class for tighter rows, reduced font size to 11px
        let html = `<table class="table table-bordered table-hover table-sm" style="font-size: 11px; margin-bottom: 0; white-space: nowrap;">`;
        html += `<thead style="background-color: #F8FAFC; color: #64748B; position: sticky; top: 0; z-index: 1;"><tr>`;
        cols.forEach(c => {
            let align = (c === 'Account Type' || c === 'Account Name') ? 'left' : 'right';
            html += `<th style="text-align: ${align}; border-bottom-width: 1px; padding: 6px;">${c}</th>`;
        });
        html += `</tr></thead><tbody>`;
        
        data.forEach(row => {
            let is_summary = row['Account Type'] === 'Summary';
            let bg_color = is_summary ? 'background-color: #F1F5F9;' : '';
            let text_weight = is_summary ? 'font-weight: 700; color: #002D3A;' : '';
            
            html += `<tr style="${bg_color} ${text_weight}">`;
            cols.forEach(c => {
                let val = row[c];
                if (c === 'Account Type' || c === 'Account Name') {
                    html += `<td style="padding: 6px;">${val}</td>`;
                } else {
                    html += `<td style="text-align: right; padding: 6px;">${format_currency(val)}</td>`;
                }
            });
            html += `</tr>`;
        });
        html += `</tbody></table>`;
        $('#pnl-table-wrapper').html(html);
    }

    function format_currency(val) {
        if (!val) return '0.00';
        return parseFloat(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    // Utilities
    function show_loading(element_id) { let el = document.getElementById(element_id); if (el && typeof echarts !== 'undefined') { let chart = echarts.getInstanceByDom(el); if (chart) chart.showLoading({ text: 'Loading...', color: '#002D3A', fontSize: 12 }); } }
    function hide_loading(element_id) { let el = document.getElementById(element_id); if (el && typeof echarts !== 'undefined') { let chart = echarts.getInstanceByDom(el); if (chart) chart.hideLoading(); } }
}