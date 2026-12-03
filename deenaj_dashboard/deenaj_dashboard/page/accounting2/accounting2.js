frappe.pages['accounting2'].on_page_load = function(wrapper) {
    var page = frappe.ui.make_app_page({
        parent: wrapper,
        title: 'Profit & Loss Summary',
        single_column: true
    });

    page.set_secondary_action(__('Refresh'), () => load_all(), 'refresh');

    let $main = $(page.main);

    // 1. KPI Container
    let $kpi_container = $('<div class="kpi-container" style="margin: 10px 15px;"></div>').appendTo($main);
    $kpi_container.html('<div class="text-muted" style="font-size: 12px;">Loading KPIs...</div>');

    // 2. Charts Row (Responsive side-by-side)
    let $charts_wrapper = $('<div style="display: flex; flex-wrap: wrap; gap: 15px; margin: 10px 15px;"></div>').appendTo($main);

    // Revenue Chart (Left Side)
    $(`
        <div style="flex: 1 1 380px; min-width: 0; padding: 12px 14px; background-color: #fff; border: 1px solid #E2E8F0; border-radius: 6px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 8px;">
                <div id="revenue-chart-title" style="font-size: 13px; font-weight: 600; color: #002D3A;">Monthly Revenue (Rs Cr)</div>
                <select id="fy-filter" class="form-control form-control-sm" style="width: 130px; font-size: 11px; height: 26px;">
                    <option value="">Loading...</option>
                </select>
            </div>
            <div id="revenue-chart" style="width: 100%; height: 240px;"></div>
        </div>
    `).appendTo($charts_wrapper);

    // Expense Chart (Right Side)
    $(`
        <div style="flex: 1 1 380px; min-width: 0; padding: 12px 14px; background-color: #fff; border: 1px solid #E2E8F0; border-radius: 6px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 8px;">
                <div style="font-size: 13px; font-weight: 600; color: #002D3A;">Top Expenses (% of Rev)</div>
                <select id="expense-fy-filter" class="form-control form-control-sm" style="width: 130px; font-size: 11px; height: 26px;">
                    <option value="">Loading...</option>
                </select>
            </div>
            <div id="expense-chart" style="width: 100%; height: 240px;"></div>
        </div>
    `).appendTo($charts_wrapper);

    // 3. Dynamic P&L Table Container
    $(`
        <div style="margin: 10px 15px 20px; padding: 12px 14px; background-color: #fff; border: 1px solid #E2E8F0; border-radius: 6px;">
            <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px;">
                <div style="font-size: 13px; font-weight: 600; color: #002D3A;">Profit & Loss Summary</div>
                <div style="display: flex; gap: 8px; align-items: center;">
                    <select id="pnl-from-fy" class="form-control form-control-sm" style="width: 115px; font-size: 11px; height: 26px;"></select>
                    <span style="font-size: 11px; color: #64748B;">to</span>
                    <select id="pnl-to-fy" class="form-control form-control-sm" style="width: 115px; font-size: 11px; height: 26px;"></select>
                </div>
            </div>
            <div id="pnl-table-wrapper" style="max-height: 380px; overflow-y: auto; overflow-x: auto; border: 1px solid #E2E8F0; border-radius: 4px;">
                <div class="text-muted" style="font-size: 12px; padding: 12px;">Loading table...</div>
            </div>
        </div>
    `).appendTo($main);

    // Single namespaced resize listener so filter changes never accumulate listeners
    $(window).off('resize.accounting2').on('resize.accounting2', () => {
        if (typeof echarts === 'undefined') return;
        ['revenue-chart', 'expense-chart'].forEach(id => {
            let dom = document.getElementById(id);
            if (dom) {
                let inst = echarts.getInstanceByDom(dom);
                if (inst) inst.resize();
            }
        });
    });

    wrapper._accounting2_reload = load_all;
    load_all();

    function ensure_echarts(callback) {
        if (typeof echarts !== 'undefined') {
            callback();
            return;
        }
        frappe.require('/assets/deenaj_dashboard/js/echarts.min.js', callback);
    }

    function load_all() {
        load_kpis();
        load_fiscal_years_and_init_components();
    }

    function load_kpis() {
        frappe.call({
            method: "deenaj_dashboard.deenaj_dashboard.page.accounting2.accounting2.get_ytd_kpis",
            callback: function(r) {
                if (r.message && !r.message.error) {
                    render_kpi_dashboard($kpi_container, r.message);
                } else {
                    let msg = (r.message && r.message.error) || __('Failed to load KPIs.');
                    $kpi_container.html(`<div class="text-danger" style="font-size: 12px; padding: 8px;">${frappe.utils.escape_html(msg)}</div>`);
                }
            },
            error: function() {
                $kpi_container.html(`<div class="text-danger" style="font-size: 12px; padding: 8px;">${__('Failed to load KPIs.')}</div>`);
            }
        });
    }

    function load_fiscal_years_and_init_components() {
        frappe.call({
            method: "deenaj_dashboard.deenaj_dashboard.page.accounting2.accounting2.get_fiscal_years",
            callback: function(r) {
                let all_fys = r.message || [];
                if (all_fys.length > 0) {
                    let options = all_fys.map(fy => `<option value="${frappe.utils.escape_html(fy)}">${frappe.utils.escape_html(fy)}</option>`).join('');

                    let prevRevFy = $('#fy-filter').val();
                    let prevExpFy = $('#expense-fy-filter').val();
                    let prevFromFy = $('#pnl-from-fy').val();
                    let prevToFy = $('#pnl-to-fy').val();

                    $('#fy-filter').html(options).off('change').on('change', function() {
                        fetch_revenue_chart_data($(this).val(), false);
                    });

                    $('#expense-fy-filter').html(options).off('change').on('change', function() {
                        fetch_expense_data($(this).val());
                    });

                    $('#pnl-from-fy').html(options);
                    $('#pnl-to-fy').html(options);

                    let newest = all_fys[0];
                    let oldest_default = all_fys[Math.min(2, all_fys.length - 1)];

                    let fromVal = (prevFromFy && all_fys.includes(prevFromFy)) ? prevFromFy : oldest_default;
                    let toVal = (prevToFy && all_fys.includes(prevToFy)) ? prevToFy : newest;

                    $('#pnl-from-fy').val(fromVal);
                    $('#pnl-to-fy').val(toVal);

                    $('#pnl-from-fy, #pnl-to-fy').off('change').on('change', function() {
                        fetch_pnl_table_data($('#pnl-from-fy').val(), $('#pnl-to-fy').val());
                    });

                    let revTarget = (prevRevFy && all_fys.includes(prevRevFy)) ? prevRevFy : null;
                    fetch_revenue_chart_data(revTarget, !revTarget);

                    let expTarget = (prevExpFy && all_fys.includes(prevExpFy)) ? prevExpFy : null;
                    fetch_expense_data(expTarget, !expTarget);

                    fetch_pnl_table_data(fromVal, toVal);
                } else {
                    render_chart_empty('revenue-chart', __('No Fiscal Years configured.'));
                    render_chart_empty('expense-chart', __('No Fiscal Years configured.'));
                    $('#pnl-table-wrapper').html(`<div class="text-muted" style="font-size: 12px; padding: 12px;">${__('No Fiscal Years found.')}</div>`);
                }
            },
            error: function() {
                render_chart_empty('revenue-chart', __('Failed to load Fiscal Years.'));
                render_chart_empty('expense-chart', __('Failed to load Fiscal Years.'));
                $('#pnl-table-wrapper').html(`<div class="text-danger" style="font-size: 12px; padding: 12px;">${__('Failed to load Fiscal Years.')}</div>`);
            }
        });
    }

    function fetch_revenue_chart_data(fiscal_year, syncDropdown) {
        show_loading('revenue-chart');
        frappe.call({
            method: "deenaj_dashboard.deenaj_dashboard.page.accounting2.accounting2.get_monthly_revenue_chart",
            args: { fiscal_year: fiscal_year },
            callback: function(r) {
                hide_loading('revenue-chart');
                if (r.message && !r.message.error) {
                    if (syncDropdown && r.message.active_fy) {
                        $('#fy-filter').val(r.message.active_fy);
                    }
                    ensure_echarts(() => render_revenue_chart(r.message));
                } else {
                    let msg = (r.message && r.message.error) || __('Failed to load revenue chart.');
                    render_chart_empty('revenue-chart', msg, true);
                }
            },
            error: function() {
                hide_loading('revenue-chart');
                render_chart_empty('revenue-chart', __('Failed to load revenue chart.'), true);
            }
        });
    }

    function fetch_expense_data(fiscal_year, syncDropdown) {
        show_loading('expense-chart');
        frappe.call({
            method: "deenaj_dashboard.deenaj_dashboard.page.accounting2.accounting2.get_expense_breakdown",
            args: { fiscal_year: fiscal_year },
            callback: function(r) {
                hide_loading('expense-chart');
                if (r.message && !r.message.error) {
                    if (syncDropdown) {
                        let revFy = $('#fy-filter').val();
                        if (revFy) $('#expense-fy-filter').val(revFy);
                    }
                    ensure_echarts(() => render_expense_chart(r.message));
                } else {
                    let msg = (r.message && r.message.error) || __('Failed to load expense breakdown.');
                    render_chart_empty('expense-chart', msg, true);
                }
            },
            error: function() {
                hide_loading('expense-chart');
                render_chart_empty('expense-chart', __('Failed to load expense breakdown.'), true);
            }
        });
    }

    function fetch_pnl_table_data(from_year, to_year) {
        $('#pnl-table-wrapper').html('<div class="text-muted" style="font-size:12px; padding:12px;">Loading table...</div>');
        frappe.call({
            method: "deenaj_dashboard.deenaj_dashboard.page.accounting2.accounting2.get_multi_year_pnl",
            args: { from_year: from_year, to_year: to_year },
            callback: function(r) {
                if (r.message && !r.message.error) {
                    $('#pnl-from-fy').val(r.message.from_year);
                    $('#pnl-to-fy').val(r.message.to_year);
                    render_pnl_table(r.message);
                } else {
                    let msg = (r.message && r.message.error) || __('Failed to load Profit & Loss data.');
                    $('#pnl-table-wrapper').html(`<div class="text-danger" style="font-size:12px; padding:12px;">${frappe.utils.escape_html(msg)}</div>`);
                }
            },
            error: function() {
                $('#pnl-table-wrapper').html(`<div class="text-danger" style="font-size:12px; padding:12px;">${__('Failed to load Profit & Loss data.')}</div>`);
            }
        });
    }

    // Helper: format compact INR value cleanly
    function format_compact_inr(val) {
        let num = parseFloat(val) || 0;
        let abs = Math.abs(num);
        let sign = num < 0 ? '-' : '';
        if (abs >= 10000000) {
            return `${sign}Rs ${(abs / 10000000).toFixed(2)} Cr`;
        } else if (abs >= 100000) {
            return `${sign}Rs ${(abs / 100000).toFixed(2)} L`;
        }
        return `${sign}Rs ${abs.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }

    // 6. Render Layouts & Charts
    function render_kpi_dashboard($container, data) {
        let fmtPct = (v) => (parseFloat(v) || 0).toFixed(1);
        let fyTag = data.fiscal_year ? `FY ${frappe.utils.escape_html(data.fiscal_year)}` : 'YTD';

        let revCompact = format_compact_inr(data.revenue);
        let ebitdaCompact = format_compact_inr(data.ebitda);
        let npCompact = format_compact_inr(data.np);

        let html = `<div style="display: flex; flex-wrap: wrap; background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; overflow: hidden;">
            ${kpi_card('REVENUE YTD', '', revCompact, `(${fyTag})`, data.revenue < 0)}
            ${kpi_card('GROSS MARGIN', '', fmtPct(data.gm_pct), '%', data.gm_pct < 0)}
            ${kpi_card('EBITDA', '', ebitdaCompact, `/ ${fmtPct(data.ebitda_pct)}%`, data.ebitda < 0)}
            ${kpi_card('NET PROFIT', '', npCompact, `/ ${fmtPct(data.np_pct)}%`, data.np < 0)}
        </div>`;
        $container.html(html);
    }

    function kpi_card(title, prefix, value, suffix, isNegative) {
        let valueColor = isNegative ? '#DC2626' : '#002D3A';
        return `<div style="flex: 1 1 160px; min-width: 150px; padding: 12px 15px; border-left: 3px solid #002D3A;">
            <div style="font-size: 10px; font-weight: 600; letter-spacing: 0.5px; color: #64748B; margin-bottom: 4px;">${frappe.utils.escape_html(title)}</div>
            <div style="display: flex; align-items: baseline; gap: 4px; flex-wrap: wrap;">
                <span style="font-size: 18px; font-weight: 800; color: ${valueColor}; letter-spacing: -0.5px;">${prefix ? prefix + ' ' : ''}${frappe.utils.escape_html(String(value))}</span>
                <span style="font-size: 11px; font-weight: 500; color: #64748B;">${frappe.utils.escape_html(String(suffix || ''))}</span>
            </div>
        </div>`;
    }

    function render_chart_empty(elementId, message, isError) {
        let dom = document.getElementById(elementId);
        if (!dom) return;
        if (typeof echarts !== 'undefined') {
            let inst = echarts.getInstanceByDom(dom);
            if (inst) inst.dispose();
        }
        let colorClass = isError ? 'text-danger' : 'text-muted';
        $(dom).html(`<div class="${colorClass} text-center" style="padding-top: 95px; font-size: 12px;">${frappe.utils.escape_html(message)}</div>`);
    }

    function render_revenue_chart(data) {
        let chartDom = document.getElementById('revenue-chart');
        if (!chartDom) return;

        let labels = data.chart_labels || [];
        let rawValues = data.chart_values || [];
        let hasAnyValue = rawValues.some(v => v !== null && v !== undefined && Math.abs(parseFloat(v) || 0) > 0);

        if (labels.length === 0 || !hasAnyValue) {
            $('#revenue-chart-title').text('Monthly Revenue');
            render_chart_empty('revenue-chart', __('No revenue recorded for selected fiscal year.'));
            return;
        }

        let numericValues = rawValues.map(v => (v === null || v === undefined ? null : parseFloat(v) || 0));
        let maxVal = Math.max(...numericValues.filter(v => v !== null), 0);
        let useCroreScale = maxVal >= 10000000;
        $('#revenue-chart-title').text(useCroreScale ? 'Monthly Revenue (Rs Cr)' : 'Monthly Revenue (Rs Lakhs)');

        let existing = echarts.getInstanceByDom(chartDom);
        if (existing) existing.dispose();
        let myChart = echarts.init(chartDom);

        myChart.setOption({
            tooltip: {
                trigger: 'axis',
                axisPointer: {
                    type: 'line',
                    lineStyle: { color: '#94A3B8', width: 1, type: 'dashed' }
                },
                backgroundColor: '#ffffff',
                borderColor: '#CBD5E1',
                borderWidth: 1,
                padding: [8, 12],
                textStyle: { color: '#1E293B', fontSize: 12 },
                formatter: function(params) {
                    let p = Array.isArray(params) ? params[0] : params;
                    if (!p) return '';
                    if (p.value === null || p.value === undefined) {
                        return `<div style="font-weight: 700; color: #0F172A; margin-bottom: 2px;">${frappe.utils.escape_html(p.name)}</div>
                                <div style="color: #64748B; font-size: 11px;">Upcoming month (no data yet)</div>`;
                    }
                    let val = parseFloat(p.value) || 0;
                    let exactRs = '₹ ' + val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                    return `
                        <div style="font-weight: 700; color: #0F172A; margin-bottom: 4px;">${frappe.utils.escape_html(p.name)}</div>
                        <div style="color: #002D3A; font-weight: 700;">${format_compact_inr(val)}</div>
                        <div style="color: #64748B; font-size: 11px;">${exactRs}</div>
                    `;
                }
            },
            grid: { left: '3%', right: '4%', bottom: '6%', top: '10%', containLabel: true },
            xAxis: {
                type: 'category',
                boundaryGap: true,
                data: labels,
                axisLine: { lineStyle: { color: '#CBD5E1' } },
                axisLabel: { color: '#64748B', fontSize: 10, interval: 0 }
            },
            yAxis: {
                type: 'value',
                axisLine: { show: false },
                splitLine: { lineStyle: { color: '#F1F5F9', type: 'dashed' } },
                axisLabel: {
                    color: '#64748B',
                    fontSize: 10,
                    formatter: function(val) {
                        if (val === 0) return '0';
                        if (useCroreScale) return (val / 10000000).toFixed(2) + ' Cr';
                        if (Math.abs(val) >= 100000) return (val / 100000).toFixed(1) + ' L';
                        return val.toLocaleString('en-IN');
                    }
                }
            },
            series: [{
                name: 'Revenue',
                type: 'line',
                smooth: false,
                symbol: 'circle',
                symbolSize: 6,
                showSymbol: true,
                lineStyle: { color: '#002D3A', width: 2.5 },
                itemStyle: { color: '#002D3A', borderColor: '#ffffff', borderWidth: 1.5 },
                data: numericValues
            }]
        }, true);
    }

    function render_expense_chart(data) {
        let chartDom = document.getElementById('expense-chart');
        if (!chartDom) return;
        if (!data || data.length === 0) {
            render_chart_empty('expense-chart', __('No expenses recorded for selected fiscal year.'));
            return;
        }

        let reversedData = [...data].reverse();
        let categories = reversedData.map(d => d.category_name);
        let amounts = reversedData.map(d => parseFloat(((d.amount || 0) / 100000).toFixed(2)));
        let rawAmounts = reversedData.map(d => parseFloat(d.amount || 0));
        let percentages = reversedData.map(d => parseFloat(d.percentage_of_revenue || 0));

        let existing = echarts.getInstanceByDom(chartDom);
        if (existing) existing.dispose();
        let myChart = echarts.init(chartDom);

        myChart.setOption({
            tooltip: {
                trigger: 'axis',
                textStyle: { fontSize: 11 },
                axisPointer: { type: 'shadow' },
                formatter: function(p) {
                    let item = Array.isArray(p) ? p[0] : p;
                    let idx = item.dataIndex;
                    let exactRs = '₹ ' + (rawAmounts[idx] || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                    return `<b>${frappe.utils.escape_html(categories[idx] || '')}</b><br/>
                            ${item.marker} Rs ${amounts[idx]} Lakhs (${exactRs})<br/>
                            % of Rev: <b>${percentages[idx]}%</b>`;
                }
            },
            grid: { left: '2%', right: '12%', bottom: '2%', top: '2%', containLabel: true },
            xAxis: {
                type: 'value',
                splitLine: { lineStyle: { color: '#F1F5F9', type: 'dashed' } },
                axisLabel: { color: '#64748B', fontSize: 10, formatter: '{value} L' }
            },
            yAxis: {
                type: 'category',
                data: categories,
                axisLabel: { color: '#475569', fontSize: 10, width: 115, overflow: 'truncate' },
                axisLine: { lineStyle: { color: '#CBD5E1' } }
            },
            series: [{
                name: 'Amount (Lakhs)',
                type: 'bar',
                barWidth: '60%',
                itemStyle: { color: '#DB2777', borderRadius: 0 },
                label: {
                    show: true,
                    position: 'right',
                    formatter: function(p) {
                        return percentages[p.dataIndex] > 0 ? `${percentages[p.dataIndex]}%` : '';
                    },
                    color: '#64748B',
                    fontSize: 10
                },
                data: amounts
            }]
        }, true);
    }

    // 7. Render Dynamic P&L Table
    function render_pnl_table(res) {
        let cols = res.columns || [];
        let data = res.data || [];

        if (data.length === 0) {
            $('#pnl-table-wrapper').html(`<div class="text-muted text-center" style="font-size: 12px; padding: 20px;">${__('No Profit & Loss entries found for the selected period.')}</div>`);
            return;
        }

        let html = `<table class="table table-bordered table-hover table-sm" style="font-size: 11px; margin-bottom: 0; white-space: nowrap;">`;
        html += `<thead style="background-color: #F8FAFC; color: #475569; position: sticky; top: 0; z-index: 2;"><tr>`;
        cols.forEach(c => {
            let align = (c === 'Account Type' || c === 'Account Name') ? 'left' : 'right';
            html += `<th style="text-align: ${align}; border-bottom: 1px solid #CBD5E1; padding: 7px 8px; background: #F8FAFC;">${frappe.utils.escape_html(c)}</th>`;
        });
        html += `</tr></thead><tbody>`;

        data.forEach(row => {
            let is_summary = row['Account Type'] === 'Summary';
            let is_income = row['Account Type'] === 'Income';
            let row_style = is_summary
                ? 'background-color: #F1F5F9; font-weight: 700; color: #002D3A; border-top: 2px solid #CBD5E1;'
                : '';

            html += `<tr style="${row_style}">`;
            cols.forEach(c => {
                let val = row[c];
                if (c === 'Account Type') {
                    let badgeStyle = is_summary
                        ? 'background: #E2E8F0; color: #0F172A;'
                        : (is_income ? 'background: #DCFCE7; color: #15803D;' : 'background: #FEE2E2; color: #B91C1C;');
                    html += `<td style="padding: 6px 8px;"><span style="${badgeStyle} padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 600;">${frappe.utils.escape_html(String(val || ''))}</span></td>`;
                } else if (c === 'Account Name') {
                    html += `<td style="padding: 6px 8px;">${frappe.utils.escape_html(String(val || ''))}</td>`;
                } else {
                    let num = parseFloat(val) || 0;
                    let numColor = '';
                    if (is_summary) {
                        numColor = num >= 0 ? 'color: #15803D;' : 'color: #DC2626;';
                    } else if (num < 0) {
                        numColor = 'color: #DC2626;';
                    }
                    let boldTotal = (c === 'Total' && !is_summary) ? 'font-weight: 600;' : '';
                    html += `<td style="text-align: right; padding: 6px 8px; ${boldTotal} ${numColor}">${format_currency(num)}</td>`;
                }
            });
            html += `</tr>`;
        });
        html += `</tbody></table>`;
        $('#pnl-table-wrapper').html(html);
    }

    function format_currency(val) {
        let num = parseFloat(val) || 0;
        return num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function show_loading(element_id) {
        let el = document.getElementById(element_id);
        if (el && typeof echarts !== 'undefined') {
            let chart = echarts.getInstanceByDom(el);
            if (chart) chart.showLoading({ text: 'Loading...', color: '#002D3A', fontSize: 12 });
        }
    }

    function hide_loading(element_id) {
        let el = document.getElementById(element_id);
        if (el && typeof echarts !== 'undefined') {
            let chart = echarts.getInstanceByDom(el);
            if (chart) chart.hideLoading();
        }
    }
};

frappe.pages['accounting2'].on_page_show = function(wrapper) {
    if (wrapper && wrapper._accounting2_reload && !wrapper._accounting2_first_show_done) {
        wrapper._accounting2_first_show_done = true;
        return;
    }
    if (wrapper && wrapper._accounting2_reload) {
        wrapper._accounting2_reload();
    }
};
