frappe.pages['receivables2'].on_page_load = function (wrapper) {
	var page = frappe.ui.make_app_page({
		parent: wrapper,
		single_column: true
	});

	wrapper.receivables2 = new Receivables2Dashboard(page);
};

frappe.pages['receivables2'].on_page_show = function (wrapper) {
	if (wrapper && wrapper.receivables2) {
		if (!wrapper.receivables2._firstShowSkipped) {
			wrapper.receivables2._firstShowSkipped = true;
			return;
		}
		wrapper.receivables2.load_kpis();
	}
};

class Receivables2Dashboard {
	constructor(page) {
		this.page = page;
		this.$root = $(page.main);
		this.charts = {};
		this.overdueRows = [];
		this.tableFilter = 'overdue';
		this.tableSearch = '';
		this._firstShowSkipped = false;

		this.page.set_secondary_action(__('Refresh'), () => this.load_kpis(), 'refresh');
		this.setup_layout();
		this.bind_events();
		this.setup_resize_listener();
		this.load_kpis();
	}

	setup_layout() {
		this.$root.html(`
			<div class="r2-wrap">
				<style>
					.r2-wrap {
						padding: 18px 22px 28px;
					}
					.r2-head {
						margin-bottom: 18px;
					}
					.r2-title {
						font-size: 22px;
						font-weight: 700;
						color: var(--text-color, #0f172a);
						margin: 0;
						line-height: 1.25;
					}
					.r2-sub {
						font-size: 13px;
						color: var(--text-muted, #64748b);
						margin: 4px 0 0;
						max-width: 68ch;
					}
					.r2-kpi-grid {
						display: grid;
						grid-template-columns: repeat(4, minmax(0, 1fr));
						gap: 14px;
					}
					@media (max-width: 1100px) {
						.r2-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
					}
					@media (max-width: 600px) {
						.r2-kpi-grid { grid-template-columns: 1fr; }
					}
					.r2-kpi-card {
						background: var(--card-bg, #ffffff);
						border: 1px solid var(--border-color, #e2e8f0);
						border-top: 3px solid var(--r2-accent, #3b82f6);
						border-radius: 10px;
						padding: 14px 16px;
						box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
						transition: box-shadow 0.15s ease, transform 0.15s ease;
					}
					.r2-kpi-card:hover {
						box-shadow: 0 6px 16px rgba(15, 23, 42, 0.07);
						transform: translateY(-1px);
					}
					.r2-kpi-label {
						font-size: 11px;
						font-weight: 700;
						text-transform: uppercase;
						letter-spacing: 0.6px;
						color: var(--text-muted, #64748b);
						margin-bottom: 8px;
					}
					.r2-kpi-main {
						display: flex;
						align-items: baseline;
						flex-wrap: wrap;
						gap: 4px;
						margin-bottom: 6px;
					}
					.r2-kpi-value {
						font-size: 26px;
						font-weight: 700;
						line-height: 1.1;
						color: var(--text-color, #0f172a);
					}
					.r2-kpi-unit {
						font-size: 12.5px;
						font-weight: 500;
						color: var(--text-muted, #64748b);
					}
					.r2-kpi-delta {
						font-size: 11.5px;
						font-weight: 500;
						color: var(--text-muted, #64748b);
					}
					.r2-kpi-delta.up {
						color: #15803d;
					}
					.r2-kpi-delta.down {
						color: #dc2626;
					}
					.r2-kpi-delta.warn {
						color: #b45309;
					}
					.r2-charts-grid {
						display: grid;
						grid-template-columns: repeat(2, minmax(0, 1fr));
						gap: 14px;
						margin-top: 16px;
					}
					@media (max-width: 960px) {
						.r2-charts-grid { grid-template-columns: 1fr; }
					}
					.r2-panel {
						background: var(--card-bg, #ffffff);
						border: 1px solid var(--border-color, #e2e8f0);
						border-radius: 10px;
						padding: 16px 18px;
						box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
					}
					.r2-panel-head {
						display: flex;
						flex-wrap: wrap;
						align-items: center;
						justify-content: space-between;
						gap: 8px;
						margin-bottom: 12px;
					}
					.r2-panel-title {
						font-size: 13.5px;
						font-weight: 700;
						color: var(--text-color, #0f172a);
					}
					.r2-panel-sub {
						font-size: 11.5px;
						color: var(--text-muted, #64748b);
						margin-left: 6px;
					}
					.r2-badge {
						display: inline-block;
						padding: 3px 9px;
						border-radius: 6px;
						font-size: 11px;
						font-weight: 600;
						background: #eff6ff;
						color: #1d4ed8;
					}
					.r2-table-toolbar {
						display: flex;
						flex-wrap: wrap;
						align-items: center;
						gap: 8px;
					}
					.r2-toggle-group {
						display: inline-flex;
						background: #f1f5f9;
						border: 1px solid #e2e8f0;
						border-radius: 7px;
						padding: 2px;
					}
					.r2-toggle-btn {
						appearance: none;
						border: 0;
						background: transparent;
						padding: 4px 10px;
						font-size: 11px;
						font-weight: 600;
						color: #64748b;
						border-radius: 5px;
						cursor: pointer;
					}
					.r2-toggle-btn.active {
						background: #ffffff;
						color: #0f172a;
						box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
					}
					.r2-table-wrap {
						max-height: 420px;
						overflow-y: auto;
						overflow-x: auto;
						border: 1px solid var(--border-color, #e2e8f0);
						border-radius: 8px;
					}
					.r2-table {
						width: 100%;
						border-collapse: separate;
						border-spacing: 0;
						font-size: 12.5px;
					}
					.r2-table thead th {
						position: sticky;
						top: 0;
						z-index: 2;
						background: #f8fafc;
						color: #475569;
						font-size: 11px;
						font-weight: 700;
						text-transform: uppercase;
						letter-spacing: 0.4px;
						padding: 9px 12px;
						border-bottom: 1px solid #e2e8f0;
						white-space: nowrap;
					}
					.r2-table tbody td {
						padding: 9px 12px;
						border-bottom: 1px solid #f1f5f9;
						color: #1e293b;
						vertical-align: middle;
					}
					.r2-table tbody tr:hover {
						background: #f8fafc;
					}
					.r2-table tfoot td {
						position: sticky;
						bottom: 0;
						z-index: 2;
						background: #f8fafc;
						padding: 9px 12px;
						font-weight: 700;
						border-top: 2px solid #cbd5e1;
						color: #0f172a;
					}
					.r2-days-pill {
						display: inline-block;
						padding: 2px 8px;
						border-radius: 999px;
						font-size: 11px;
						font-weight: 600;
					}
				</style>

				<div class="r2-head">
					<h2 class="r2-title">${__('Receivables & Collections')}</h2>
					<p class="r2-sub">${__('Live outstanding balances, overdue exposure past 30 days, days sales outstanding, and FY collection efficiency.')}</p>
				</div>

				<div id="r2-kpi-section" class="r2-kpi-grid">
					<div class="r2-kpi-card" style="grid-column: 1 / -1;">
						<div class="text-muted" style="font-size: 12px;">${__('Loading receivables KPIs...')}</div>
					</div>
				</div>

				<div class="r2-charts-grid">
					<div class="r2-panel">
						<div class="r2-panel-head">
							<div>
								<span class="r2-panel-title">${__('Receivables Ageing')}</span>
								<span class="r2-panel-sub">${__('(INR Lakhs · Due Date Buckets)')}</span>
							</div>
							<span class="r2-badge" id="r2-ageing-total-badge">--</span>
						</div>
						<div id="r2-ageing-chart" style="width: 100%; height: 260px;"></div>
					</div>

					<div class="r2-panel">
						<div class="r2-panel-head">
							<div>
								<span class="r2-panel-title">${__('Days Sales Outstanding — 6 Months')}</span>
								<span class="r2-panel-sub">${__('(Days · Target 25d)')}</span>
							</div>
							<span class="r2-badge" id="r2-dso-badge" style="background: #fffbeb; color: #b45309;">--</span>
						</div>
						<div id="r2-dso-chart" style="width: 100%; height: 260px;"></div>
					</div>
				</div>

				<div class="r2-panel" style="margin-top: 16px;">
					<div class="r2-panel-head">
						<div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
							<span class="r2-panel-title">${__('Largest Overdue Balances')}</span>
							<span class="r2-badge" id="r2-overdue-count-badge" style="background: #fef2f2; color: #b91c1c;">--</span>
						</div>
						<div class="r2-table-toolbar">
							<div class="r2-toggle-group">
								<button type="button" class="r2-toggle-btn active" data-filter="overdue">${__('Overdue (> 30d)')}</button>
								<button type="button" class="r2-toggle-btn" data-filter="all">${__('All Unpaid')}</button>
							</div>
							<input type="text" id="r2-overdue-search" class="form-control form-control-sm" style="width: 210px; height: 28px; font-size: 11.5px;" placeholder="${__('Search customer or district...')}">
						</div>
					</div>

					<div class="r2-table-wrap">
						<table class="r2-table">
							<thead>
								<tr>
									<th>${__('Customer')}</th>
									<th>${__('District')}</th>
									<th style="text-align: right;">${__('Balance')}</th>
									<th style="text-align: right;">${__('Days')}</th>
									<th style="text-align: right;">${__('Last Paid')}</th>
								</tr>
							</thead>
							<tbody id="r2-overdue-tbody">
								<tr><td colspan="5" class="text-muted text-center" style="padding: 20px;">${__('Loading overdue balances...')}</td></tr>
							</tbody>
							<tfoot id="r2-overdue-tfoot" style="display: none;">
								<tr>
									<td colspan="2" id="r2-overdue-total-label">${__('Total')}</td>
									<td style="text-align: right;" id="r2-overdue-total-bal">₹0.00</td>
									<td colspan="2"></td>
								</tr>
							</tfoot>
						</table>
					</div>
				</div>
			</div>
		`);
	}

	bind_events() {
		let me = this;
		this.$root.on('click', '.r2-toggle-btn', function () {
			me.$root.find('.r2-toggle-btn').removeClass('active');
			$(this).addClass('active');
			me.tableFilter = $(this).data('filter') || 'overdue';
			me.render_overdue_table();
		});

		this.$root.on('input', '#r2-overdue-search', function () {
			me.tableSearch = ($(this).val() || '').toLowerCase().trim();
			me.render_overdue_table();
		});
	}

	setup_resize_listener() {
		let me = this;
		$(window).off('resize.receivables2').on('resize.receivables2', function () {
			if (me.charts.ageing) {
				me.charts.ageing.resize();
			}
			if (me.charts.dso) {
				me.charts.dso.resize();
			}
		});
	}

	ensure_echarts(callback) {
		if (typeof echarts !== 'undefined') {
			callback();
			return;
		}
		frappe.require('/assets/deenaj_dashboard/js/echarts.min.js', callback);
	}

	load_kpis() {
		let me = this;
		this.$root.find('#r2-kpi-section').html(
			`<div class="r2-kpi-card" style="grid-column: 1 / -1;"><div class="text-muted" style="font-size: 12px;"><i class="fa fa-spinner fa-spin"></i> ${__('Loading live receivables KPIs...')}</div></div>`
		);

		frappe.call({
			method: 'deenaj_dashboard.deenaj_dashboard.page.receivables2.receivables2.get_receivables_kpis',
			callback: function (r) {
				if (r.message && r.message.success) {
					me.overdueRows = r.message.overdue_balances || [];
					me.render_kpis(r.message);
					me.render_overdue_table();
					me.ensure_echarts(() => {
						me.render_ageing_chart(r.message.ageing);
						me.render_dso_chart(r.message.dso_trend);
					});
				} else {
					let err = (r.message && r.message.error) || __('Failed to load receivables KPIs.');
					me.render_error(err);
				}
			},
			error: function () {
				me.render_error(__('Unable to fetch receivables data from server.'));
			}
		});
	}

	render_error(msg) {
		this.$root.find('#r2-kpi-section').html(
			`<div class="r2-kpi-card" style="grid-column: 1 / -1; --r2-accent: #ef4444; background: #fef2f2;">
				<div class="text-danger" style="font-size: 12.5px; font-weight: 600;">
					<i class="fa fa-exclamation-triangle"></i> ${frappe.utils.escape_html(msg)}
				</div>
			</div>`
		);
		this.$root.find('#r2-ageing-chart').html(
			`<div class="text-danger text-center" style="padding-top: 100px; font-size: 12px;">${frappe.utils.escape_html(msg)}</div>`
		);
		this.$root.find('#r2-dso-chart').html(
			`<div class="text-danger text-center" style="padding-top: 100px; font-size: 12px;">${frappe.utils.escape_html(msg)}</div>`
		);
		this.$root.find('#r2-overdue-tbody').html(
			`<tr><td colspan="5" class="text-danger text-center" style="padding: 20px;">${frappe.utils.escape_html(msg)}</td></tr>`
		);
		this.$root.find('#r2-overdue-tfoot').hide();
	}

	render_kpis(payload) {
		let k = payload.kpis || {};
		let esc = frappe.utils.escape_html;

		let recParts = this.split_compact_inr(k.total_receivable);
		let ovdParts = this.split_compact_inr(k.overdue_amount);
		let overduePct = (k.overdue_pct || 0).toFixed(1);
		let dsoYtd = (k.dso_ytd || 0).toFixed(1);
		let dsoTarget = 25;
		let dsoDeltaClass = (k.dso_ytd || 0) > dsoTarget ? 'warn' : 'up';
		let effPct = (k.collection_efficiency_ytd || 0).toFixed(1);

		let cards = [
			{
				label: __('TOTAL RECEIVABLE'),
				value: recParts.num,
				unit: recParts.unit,
				accent: '#3b82f6',
				delta: `${k.open_customers_count || 0} ${__('customers')}`,
				deltaClass: '',
				tooltip: `${__('Exact')}: ${this.format_exact_inr(k.total_receivable)} (${k.open_invoices_count || 0} ${__('invoices')})`
			},
			{
				label: __('OVERDUE'),
				value: ovdParts.num,
				unit: `${ovdParts.unit ? ovdParts.unit + ' ' : ''}/ ${overduePct}%`,
				accent: '#ef4444',
				delta: `${k.overdue_customers_count || 0} ${__('customers past 30 days')}`,
				deltaClass: (k.overdue_customers_count || 0) > 0 ? 'down' : 'up',
				tooltip: `${__('Exact')}: ${this.format_exact_inr(k.overdue_amount)} (${k.overdue_invoices_count || 0} ${__('invoices')})`
			},
			{
				label: __('DAYS SALES OUTSTANDING'),
				value: dsoYtd,
				unit: __('days'),
				accent: '#f59e0b',
				delta: `${__('target')} ${dsoTarget}`,
				deltaClass: dsoDeltaClass,
				tooltip: `${__('FY YTD')} (${payload.ytd_days || 0}d) · ${__('90d DSO')}: ${(k.dso_90d || 0).toFixed(1)}d · ${__('Avg Age')}: ${(k.weighted_avg_age || 0).toFixed(1)}d`
			},
			{
				label: __('COLLECTION EFFICIENCY'),
				value: effPct,
				unit: '%',
				accent: '#10b981',
				delta: `${this.format_compact_inr(k.ytd_collected)} / ${this.format_compact_inr(k.ytd_billed)} ${__('billed')}`,
				deltaClass: (k.collection_efficiency_ytd || 0) >= 85 ? 'up' : 'warn',
				tooltip: `${payload.fiscal_year || ''} · ${k.ytd_payment_count || 0} ${__('payments')} · ${__('Last 30d')}: ${(k.collection_efficiency_30d || 0).toFixed(1)}%`
			}
		];

		let html = cards.map(c => `
			<div class="r2-kpi-card" style="--r2-accent: ${c.accent};" title="${esc(c.tooltip)}">
				<div class="r2-kpi-label">${esc(c.label)}</div>
				<div class="r2-kpi-main">
					<span class="r2-kpi-value">${esc(c.value)}</span>
					${c.unit ? `<span class="r2-kpi-unit">${esc(c.unit)}</span>` : ''}
				</div>
				<div class="r2-kpi-delta ${c.deltaClass}">${esc(c.delta)}</div>
			</div>
		`).join('');

		this.$root.find('#r2-kpi-section').html(html);
	}

	render_ageing_chart(ageing) {
		let dom = document.getElementById('r2-ageing-chart');
		if (!dom) return;

		if (this.charts.ageing) {
			this.charts.ageing.dispose();
			this.charts.ageing = null;
		}

		let buckets = (ageing && ageing.buckets) || [];
		let total = (ageing && ageing.total) || 0;
		this.$root.find('#r2-ageing-total-badge').text(`${__('Total')}: ${this.format_compact_inr(total)}`);

		if (buckets.length === 0 || total <= 0) {
			$(dom).html(`<div class="text-muted text-center" style="padding-top: 100px; font-size: 12px;">${__('No open receivables found.')}</div>`);
			return;
		}

		let me = this;
		let chart = echarts.init(dom);
		this.charts.ageing = chart;

		let labels = buckets.map(b => b.label);
		let seriesData = buckets.map(b => ({
			value: b.amount || 0,
			bucket: b,
			itemStyle: {
				color: b.color || '#3b82f6',
				borderRadius: 0
			}
		}));

		chart.setOption({
			tooltip: {
				trigger: 'axis',
				axisPointer: {
					type: 'shadow',
					shadowStyle: { color: 'rgba(15, 23, 42, 0.04)' }
				},
				backgroundColor: '#ffffff',
				borderColor: '#cbd5e1',
				borderWidth: 1,
				padding: [10, 14],
				textStyle: { color: '#1e293b', fontSize: 12 },
				formatter: function (params) {
					let p = Array.isArray(params) ? params[0] : params;
					let b = (p && p.data && p.data.bucket) || {};
					let esc = frappe.utils.escape_html;
					return `
						<div style="font-weight: 700; color: #0f172a; margin-bottom: 6px; padding-bottom: 4px; border-bottom: 1px solid #f1f5f9;">
							${esc(b.label || '')}
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Outstanding')}:</span>
							<span style="font-weight: 700; color: ${b.color || '#0f172a'};">${esc(me.format_exact_inr(b.amount || 0))}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Share of Total')}:</span>
							<span style="font-weight: 600;">${(b.share_pct || 0).toFixed(1)}%</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px;">
							<span style="color: #64748b; font-size: 11px;">${__('Customers / Invoices')}:</span>
							<span style="font-weight: 600;">${b.customer_count || 0} / ${b.invoice_count || 0}</span>
						</div>
					`;
				}
			},
			grid: {
				left: '2%',
				right: '24%',
				top: '6%',
				bottom: '6%',
				containLabel: true
			},
			xAxis: {
				type: 'value',
				axisLine: { show: false },
				splitLine: { lineStyle: { color: '#f1f5f9', type: 'dashed' } },
				axisLabel: {
					color: '#64748b',
					fontSize: 11,
					formatter: function (val) {
						if (val === 0) return '₹0';
						if (val >= 10000000) return '₹' + (val / 10000000).toFixed(1) + ' Cr';
						if (val >= 100000) return '₹' + (val / 100000).toFixed(0) + ' L';
						if (val >= 1000) return '₹' + (val / 1000).toFixed(0) + 'k';
						return '₹' + val;
					}
				}
			},
			yAxis: {
				type: 'category',
				data: labels,
				inverse: true,
				axisLine: { lineStyle: { color: '#cbd5e1' } },
				axisTick: { show: false },
				axisLabel: {
					color: '#334155',
					fontSize: 12,
					fontWeight: 600
				}
			},
			series: [{
				name: __('Outstanding Amount'),
				type: 'bar',
				barMaxWidth: 26,
				showBackground: true,
				backgroundStyle: { color: '#f8fafc' },
				label: {
					show: true,
					position: 'right',
					color: '#334155',
					fontSize: 11,
					fontWeight: 600,
					formatter: function (p) {
						let b = (p.data && p.data.bucket) || {};
						if (!b.amount || b.amount <= 0) return '₹0';
						return `${me.format_compact_inr(b.amount)} (${(b.share_pct || 0).toFixed(1)}%)`;
					}
				},
				data: seriesData
			}]
		}, true);
	}

	render_dso_chart(dsoTrend) {
		let dom = document.getElementById('r2-dso-chart');
		if (!dom) return;

		if (this.charts.dso) {
			this.charts.dso.dispose();
			this.charts.dso = null;
		}

		let points = (dsoTrend && dsoTrend.points) || [];
		let targetDays = (dsoTrend && dsoTrend.target_days) || 25;

		if (points.length === 0) {
			this.$root.find('#r2-dso-badge').text('--');
			$(dom).html(`<div class="text-muted text-center" style="padding-top: 100px; font-size: 12px;">${__('No DSO trend data available.')}</div>`);
			return;
		}

		let latest = points[points.length - 1];
		let latestDso = parseFloat(latest.dso || 0);
		let isAboveTarget = latestDso > targetDays;
		this.$root.find('#r2-dso-badge')
			.text(`${__('Latest')}: ${latestDso.toFixed(1)}d`)
			.css({
				background: isAboveTarget ? '#fef2f2' : '#ecfdf5',
				color: isAboveTarget ? '#b91c1c' : '#15803d'
			});

		let me = this;
		let chart = echarts.init(dom);
		this.charts.dso = chart;

		let labels = points.map(pt => pt.label);
		let values = points.map(pt => pt.dso || 0);
		let maxVal = Math.max(targetDays + 5, ...values, 10);
		let yMax = Math.ceil(maxVal / 5) * 5 + 5;

		chart.setOption({
			tooltip: {
				trigger: 'axis',
				axisPointer: {
					type: 'line',
					lineStyle: { color: '#94a3b8', width: 1, type: 'dashed' }
				},
				backgroundColor: '#ffffff',
				borderColor: '#cbd5e1',
				borderWidth: 1,
				padding: [10, 14],
				textStyle: { color: '#1e293b', fontSize: 12 },
				formatter: function (params) {
					let p = Array.isArray(params) ? params[0] : params;
					let pt = (p && points[p.dataIndex]) || {};
					let esc = frappe.utils.escape_html;
					let dsoVal = parseFloat(pt.dso || 0);
					let dsoColor = dsoVal > targetDays ? '#dc2626' : '#15803d';
					return `
						<div style="font-weight: 700; color: #0f172a; margin-bottom: 6px; padding-bottom: 4px; border-bottom: 1px solid #f1f5f9;">
							${esc(pt.month_full || pt.label || '')}
							<span style="font-size: 10.5px; font-weight: 500; color: #64748b; margin-left: 6px;">(${esc(pt.as_of || '')})</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('DSO (FY YTD)')}:</span>
							<span style="font-weight: 700; color: ${dsoColor};">${dsoVal.toFixed(1)} ${__('days')}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Closing Receivable')}:</span>
							<span style="font-weight: 600;">${esc(me.format_compact_inr(pt.ar_balance || 0))}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('FY YTD Billed')} (${pt.ytd_days || 0}d):</span>
							<span style="font-weight: 600;">${esc(me.format_compact_inr(pt.ytd_sales || 0))}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px;">
							<span style="color: #64748b; font-size: 11px;">${__('Rolling 90d DSO')}:</span>
							<span style="font-weight: 600;">${(pt.dso_90d || 0).toFixed(1)} ${__('days')}</span>
						</div>
					`;
				}
			},
			grid: {
				left: '3%',
				right: '6%',
				top: '14%',
				bottom: '8%',
				containLabel: true
			},
			xAxis: {
				type: 'category',
				boundaryGap: true,
				data: labels,
				axisLine: { lineStyle: { color: '#cbd5e1' } },
				axisTick: { show: false },
				axisLabel: { color: '#475569', fontSize: 11, fontWeight: 500 }
			},
			yAxis: {
				type: 'value',
				min: 0,
				max: yMax,
				axisLine: { show: false },
				splitLine: { lineStyle: { color: '#f1f5f9', type: 'dashed' } },
				axisLabel: {
					color: '#64748b',
					fontSize: 11,
					formatter: '{value} d'
				}
			},
			series: [{
				name: __('DSO (Days)'),
				type: 'line',
				smooth: false,
				symbol: 'circle',
				symbolSize: 7,
				showSymbol: true,
				lineStyle: {
					color: '#d97706',
					width: 2.5
				},
				itemStyle: {
					color: '#d97706',
					borderColor: '#ffffff',
					borderWidth: 2
				},
				label: {
					show: true,
					position: 'top',
					color: '#334155',
					fontSize: 11,
					fontWeight: 600,
					formatter: function (p) {
						return `${parseFloat(p.value || 0).toFixed(1)}d`;
					}
				},
				markLine: {
					silent: true,
					symbol: 'none',
					lineStyle: {
						color: '#10b981',
						type: 'dashed',
						width: 1.5
					},
					label: {
						show: true,
						position: 'insideEndTop',
						formatter: `${__('Target')} ${targetDays}d`,
						color: '#059669',
						fontSize: 10.5,
						fontWeight: 600
					},
					data: [{ yAxis: targetDays }]
				},
				data: values
			}]
		}, true);
	}

	render_overdue_table() {
		let tbody = this.$root.find('#r2-overdue-tbody');
		let tfoot = this.$root.find('#r2-overdue-tfoot');
		let badge = this.$root.find('#r2-overdue-count-badge');
		let esc = frappe.utils.escape_html;
		let isOverdueOnly = this.tableFilter === 'overdue';

		let rows = (this.overdueRows || [])
			.filter(r => isOverdueOnly ? (r.overdue_balance || 0) > 0.01 : (r.total_balance || 0) > 0.01)
			.map(r => ({
				customer: r.customer,
				customer_name: r.customer_name || r.customer,
				district: r.district || '—',
				balance: isOverdueOnly ? (r.overdue_balance || 0) : (r.total_balance || 0),
				days: isOverdueOnly ? (r.overdue_days || 0) : (r.max_age_days || 0),
				last_paid: r.last_paid
			}))
			.sort((a, b) => b.balance - a.balance || b.days - a.days);

		if (this.tableSearch) {
			let q = this.tableSearch;
			rows = rows.filter(r =>
				(r.customer_name || '').toLowerCase().includes(q) ||
				(r.customer || '').toLowerCase().includes(q) ||
				(r.district || '').toLowerCase().includes(q)
			);
		}

		badge.text(`${rows.length} ${rows.length === 1 ? __('customer') : __('customers')}`).css({
			background: isOverdueOnly ? '#fef2f2' : '#eff6ff',
			color: isOverdueOnly ? '#b91c1c' : '#1d4ed8'
		});

		if (rows.length === 0) {
			tbody.html(`<tr><td colspan="5" class="text-muted text-center" style="padding: 24px;">${__('No matching balances found.')}</td></tr>`);
			tfoot.hide();
			return;
		}

		let totalBalance = 0;
		let html = rows.map(r => {
			totalBalance += r.balance;

			let daysStyle = 'background: #eff6ff; color: #1d4ed8;';
			if (r.days > 90) {
				daysStyle = 'background: #fee2e2; color: #b91c1c;';
			} else if (r.days > 60) {
				daysStyle = 'background: #ffedd5; color: #c2410c;';
			} else if (r.days > 30) {
				daysStyle = 'background: #fef3c7; color: #b45309;';
			}

			let lastPaidHtml = r.last_paid
				? esc(frappe.datetime.str_to_user(r.last_paid))
				: `<span class="text-muted">${__('Never')}</span>`;

			return `
				<tr>
					<td>
						<a href="/app/customer/${encodeURIComponent(r.customer)}" target="_blank" style="font-weight: 600; color: #0f172a; text-decoration: none;">
							${esc(r.customer_name)}
						</a>
					</td>
					<td style="color: #475569;">${esc(r.district)}</td>
					<td style="text-align: right; font-weight: 700; color: #0f172a;">${esc(this.format_exact_inr(r.balance))}</td>
					<td style="text-align: right;">
						<span class="r2-days-pill" style="${daysStyle}">${r.days} ${__('d')}</span>
					</td>
					<td style="text-align: right; color: #475569;">${lastPaidHtml}</td>
				</tr>
			`;
		}).join('');

		tbody.html(html);
		this.$root.find('#r2-overdue-total-label').text(
			isOverdueOnly ? `${__('Total Overdue (> 30d)')} (${rows.length})` : `${__('Total Open Receivable')} (${rows.length})`
		);
		this.$root.find('#r2-overdue-total-bal').text(this.format_exact_inr(totalBalance));
		tfoot.show();
	}

	split_compact_inr(val) {
		let num = parseFloat(val) || 0;
		let abs = Math.abs(num);
		let sign = num < 0 ? '-' : '';
		if (abs >= 10000000) {
			return { num: `${sign}₹${(abs / 10000000).toFixed(2)}`, unit: 'Cr' };
		}
		if (abs >= 100000) {
			return { num: `${sign}₹${(abs / 100000).toFixed(2)}`, unit: 'L' };
		}
		return { num: `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`, unit: '' };
	}

	format_compact_inr(val) {
		let p = this.split_compact_inr(val);
		return p.unit ? `${p.num} ${p.unit}` : p.num;
	}

	format_exact_inr(val) {
		let num = parseFloat(val) || 0;
		let abs = Math.abs(num);
		let sign = num < 0 ? '-' : '';
		return `${sign}₹${abs.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
	}
}
