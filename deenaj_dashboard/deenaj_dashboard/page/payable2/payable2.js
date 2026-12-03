frappe.pages['payable2'].on_page_load = function(wrapper) {
	var page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __('Payables & Procurement'),
		single_column: true
	});

	wrapper.payable2 = new Payable2Dashboard(page);
};

frappe.pages['payable2'].on_page_show = function(wrapper) {
	if (wrapper && wrapper.payable2) {
		if (!wrapper.payable2._firstShowSkipped) {
			wrapper.payable2._firstShowSkipped = true;
			return;
		}
		wrapper.payable2.load_kpis();
	}
};

class Payable2Dashboard {
	constructor(page) {
		this.page = page;
		this.$root = $(page.main);
		this.charts = {};
		this.poRows = [];
		this.poSearch = '';
		this._firstShowSkipped = false;

		this.page.set_secondary_action(__('Refresh'), () => this.load_kpis(), 'refresh');
		this.setup_layout();
		this.bind_events();
		this.setup_resize_listener();
		this.load_kpis();
	}

	setup_layout() {
		this.$root.html(`
			<div class="p2-wrap">
				<style>
					.p2-wrap {
						padding: 18px 22px 28px;
					}
					.p2-head {
						margin-bottom: 18px;
					}
					.p2-title {
						font-size: 22px;
						font-weight: 700;
						color: var(--text-color, #0f172a);
						margin: 0;
						line-height: 1.25;
					}
					.p2-sub {
						font-size: 13px;
						color: var(--text-muted, #64748b);
						margin: 4px 0 0;
						max-width: 68ch;
					}
					.p2-kpi-grid {
						display: grid;
						grid-template-columns: repeat(4, minmax(0, 1fr));
						gap: 14px;
					}
					@media (max-width: 1100px) {
						.p2-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
					}
					@media (max-width: 600px) {
						.p2-kpi-grid { grid-template-columns: 1fr; }
					}
					.p2-kpi-card {
						background: var(--card-bg, #ffffff);
						border: 1px solid var(--border-color, #e2e8f0);
						border-top: 3px solid var(--p2-accent, #3b82f6);
						border-radius: 10px;
						padding: 14px 16px;
						box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
						transition: box-shadow 0.15s ease, transform 0.15s ease;
					}
					.p2-kpi-card:hover {
						box-shadow: 0 6px 16px rgba(15, 23, 42, 0.07);
						transform: translateY(-1px);
					}
					.p2-kpi-label {
						font-size: 11px;
						font-weight: 700;
						text-transform: uppercase;
						letter-spacing: 0.6px;
						color: var(--text-muted, #64748b);
						margin-bottom: 8px;
					}
					.p2-kpi-main {
						display: flex;
						align-items: baseline;
						flex-wrap: wrap;
						gap: 4px;
						margin-bottom: 6px;
					}
					.p2-kpi-value {
						font-size: 26px;
						font-weight: 700;
						line-height: 1.1;
						color: var(--text-color, #0f172a);
					}
					.p2-kpi-unit {
						font-size: 12.5px;
						font-weight: 500;
						color: var(--text-muted, #64748b);
					}
					.p2-kpi-delta {
						font-size: 11.5px;
						font-weight: 500;
						color: var(--text-muted, #64748b);
						white-space: nowrap;
						overflow: hidden;
						text-overflow: ellipsis;
					}
					.p2-kpi-delta.up {
						color: #15803d;
					}
					.p2-kpi-delta.down {
						color: #dc2626;
					}
					.p2-kpi-delta.warn {
						color: #b45309;
					}
					.p2-charts-grid {
						display: grid;
						grid-template-columns: repeat(2, minmax(0, 1fr));
						gap: 14px;
						margin-top: 16px;
					}
					@media (max-width: 960px) {
						.p2-charts-grid { grid-template-columns: 1fr; }
					}
					.p2-panel {
						background: var(--card-bg, #ffffff);
						border: 1px solid var(--border-color, #e2e8f0);
						border-radius: 10px;
						padding: 16px 18px;
						box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
					}
					.p2-panel-head {
						display: flex;
						flex-wrap: wrap;
						align-items: center;
						justify-content: space-between;
						gap: 8px;
						margin-bottom: 12px;
					}
					.p2-panel-title {
						font-size: 13.5px;
						font-weight: 700;
						color: var(--text-color, #0f172a);
					}
					.p2-panel-sub {
						font-size: 11.5px;
						color: var(--text-muted, #64748b);
						margin-left: 6px;
					}
					.p2-badge {
						display: inline-block;
						padding: 3px 9px;
						border-radius: 6px;
						font-size: 11px;
						font-weight: 600;
						background: #eff6ff;
						color: #1d4ed8;
					}
					.p2-table-wrap {
						max-height: 400px;
						overflow-y: auto;
						overflow-x: auto;
						border: 1px solid var(--border-color, #e2e8f0);
						border-radius: 8px;
					}
					.p2-table {
						width: 100%;
						border-collapse: separate;
						border-spacing: 0;
						font-size: 12.5px;
					}
					.p2-table thead th {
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
					.p2-table tbody td {
						padding: 9px 12px;
						border-bottom: 1px solid #f1f5f9;
						color: #1e293b;
						vertical-align: middle;
					}
					.p2-table tbody tr:hover {
						background: #f8fafc;
					}
					.p2-table tfoot td {
						position: sticky;
						bottom: 0;
						z-index: 2;
						background: #f8fafc;
						padding: 9px 12px;
						font-weight: 700;
						border-top: 2px solid #cbd5e1;
						color: #0f172a;
					}
					.p2-status-pill {
						display: inline-block;
						padding: 2px 8px;
						border-radius: 999px;
						font-size: 11px;
						font-weight: 600;
						white-space: nowrap;
					}
				</style>

				<div class="p2-head">
					<h2 class="p2-title">${__('Payables & Procurement')}</h2>
					<p class="p2-sub">${__('Supplier balances, overdue payables past 30 days, days payable outstanding, and top vendor concentration.')}</p>
				</div>

				<div id="p2-kpi-section" class="p2-kpi-grid">
					<div class="p2-kpi-card" style="grid-column: 1 / -1;">
						<div class="text-muted" style="font-size: 12px;">${__('Loading payables KPIs...')}</div>
					</div>
				</div>

				<div class="p2-charts-grid">
					<div class="p2-panel">
						<div class="p2-panel-head">
							<div>
								<span class="p2-panel-title">${__('Payable by Supplier (₹ L)')}</span>
								<span class="p2-panel-sub">${__('(Top Suppliers & Others)')}</span>
							</div>
							<span class="p2-badge" id="p2-supplier-total-badge">--</span>
						</div>
						<div id="p2-supplier-chart" style="width: 100%; height: 340px;"></div>
					</div>

					<div class="p2-panel">
						<div class="p2-panel-head">
							<div>
								<span class="p2-panel-title">${__('Purchase Spend by Month (₹ L)')}</span>
								<span class="p2-panel-sub">${__('(FY Elapsed Months)')}</span>
							</div>
							<span class="p2-badge" id="p2-spend-total-badge" style="background: #ecfdf5; color: #047857;">--</span>
						</div>
						<div id="p2-spend-chart" style="width: 100%; height: 340px;"></div>
					</div>
				</div>

				<div class="p2-panel" style="margin-top: 16px;">
					<div class="p2-panel-head">
						<div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
							<span class="p2-panel-title">${__('Purchase Orders Open')}</span>
							<span class="p2-badge" id="p2-po-count-badge" style="background: #eff6ff; color: #1d4ed8;">--</span>
						</div>
						<input type="text" id="p2-po-search" class="form-control form-control-sm" style="width: 220px; height: 28px; font-size: 11.5px;" placeholder="${__('Search PO, supplier, or item...')}">
					</div>

					<div class="p2-table-wrap">
						<table class="p2-table">
							<thead>
								<tr>
									<th>${__('PO')}</th>
									<th>${__('Supplier')}</th>
									<th>${__('Item')}</th>
									<th style="text-align: right;">${__('Value')}</th>
									<th style="text-align: right;">${__('Promised')}</th>
									<th style="text-align: center;">${__('Status')}</th>
								</tr>
							</thead>
							<tbody id="p2-po-tbody">
								<tr><td colspan="6" class="text-muted text-center" style="padding: 20px;">${__('Loading open purchase orders...')}</td></tr>
							</tbody>
							<tfoot id="p2-po-tfoot" style="display: none;">
								<tr>
									<td colspan="3" id="p2-po-total-label">${__('Total Open PO Value')}</td>
									<td style="text-align: right;" id="p2-po-total-val">₹0.00</td>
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
		this.$root.on('input', '#p2-po-search', function () {
			me.poSearch = ($(this).val() || '').toLowerCase().trim();
			me.render_open_pos_table();
		});
	}

	setup_resize_listener() {
		let me = this;
		$(window).off('resize.payable2').on('resize.payable2', function () {
			if (me.charts.supplier) {
				me.charts.supplier.resize();
			}
			if (me.charts.spend) {
				me.charts.spend.resize();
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
		this.$root.find('#p2-kpi-section').html(
			`<div class="p2-kpi-card" style="grid-column: 1 / -1;"><div class="text-muted" style="font-size: 12px;"><i class="fa fa-spinner fa-spin"></i> ${__('Loading live payables KPIs...')}</div></div>`
		);

		frappe.call({
			method: 'deenaj_dashboard.deenaj_dashboard.page.payable2.payable2.get_payables_kpis',
			callback: function (r) {
				if (r.message && r.message.success) {
					me.poRows = r.message.open_purchase_orders || [];
					me.render_kpis(r.message);
					me.render_open_pos_table();
					me.ensure_echarts(() => {
						me.render_supplier_chart(r.message.payable_by_supplier);
						me.render_spend_chart(r.message.purchase_spend);
					});
				} else {
					let err = (r.message && r.message.error) || __('Failed to load payables KPIs.');
					me.render_error(err);
				}
			},
			error: function () {
				me.render_error(__('Unable to fetch payables data from server.'));
			}
		});
	}

	render_error(msg) {
		this.$root.find('#p2-kpi-section').html(
			`<div class="p2-kpi-card" style="grid-column: 1 / -1; --p2-accent: #ef4444; background: #fef2f2;">
				<div class="text-danger" style="font-size: 12.5px; font-weight: 600;">
					<i class="fa fa-exclamation-triangle"></i> ${frappe.utils.escape_html(msg)}
				</div>
			</div>`
		);
		this.$root.find('#p2-supplier-chart').html(
			`<div class="text-danger text-center" style="padding-top: 130px; font-size: 12px;">${frappe.utils.escape_html(msg)}</div>`
		);
		this.$root.find('#p2-spend-chart').html(
			`<div class="text-danger text-center" style="padding-top: 130px; font-size: 12px;">${frappe.utils.escape_html(msg)}</div>`
		);
		this.$root.find('#p2-po-tbody').html(
			`<tr><td colspan="6" class="text-danger text-center" style="padding: 20px;">${frappe.utils.escape_html(msg)}</td></tr>`
		);
		this.$root.find('#p2-po-tfoot').hide();
	}

	render_kpis(payload) {
		let k = payload.kpis || {};
		let esc = frappe.utils.escape_html;

		let payParts = this.split_compact_inr(k.total_payable);
		let ovdParts = this.split_compact_inr(k.overdue_amount);
		let overduePct = (k.overdue_pct || 0).toFixed(1);
		let dpoYtd = Math.round(k.dpo_ytd || 0);
		let avgAge = Math.round(k.weighted_avg_age || 0);
		let topPct = (k.top_supplier_pct || 0).toFixed(1);

		let cards = [
			{
				label: __('TOTAL PAYABLE'),
				value: payParts.num,
				unit: payParts.unit,
				accent: '#3b82f6',
				delta: `${k.suppliers_count || 0} ${__('suppliers')}`,
				deltaClass: '',
				tooltip: `${__('Net Payable')}: ${this.format_exact_inr(k.total_payable)} · ${k.open_invoices_count || 0} ${__('open invoices')} · ${__('Advances')}: ${this.format_compact_inr(k.total_advances)}`
			},
			{
				label: __('OVERDUE'),
				value: ovdParts.num,
				unit: `${ovdParts.unit ? ovdParts.unit + ' ' : ''}/ ${overduePct}%`,
				accent: '#f59e0b',
				delta: `${k.overdue_suppliers_count || 0} ${__('suppliers past 30 days')}`,
				deltaClass: (k.overdue_suppliers_count || 0) > 0 ? 'down' : 'up',
				tooltip: `${__('Past 30 Days')}: ${this.format_exact_inr(k.overdue_amount)} (${overduePct}% ${__('of net payable')})`
			},
			{
				label: __('DAYS PAYABLE'),
				value: String(dpoYtd),
				unit: __('days'),
				accent: '#10b981',
				delta: k.avg_terms_days ? `${__('terms')} ${k.avg_terms_days}d · ${__('avg age')} ${avgAge}d` : `${__('avg age')} ${avgAge}d`,
				deltaClass: (k.avg_terms_days && dpoYtd > k.avg_terms_days) ? 'warn' : 'up',
				tooltip: `${__('FY YTD DPO')}: ${(k.dpo_ytd || 0).toFixed(1)}d (${payload.ytd_days || 0}d) · ${__('90d DPO')}: ${(k.dpo_90d || 0).toFixed(1)}d · ${__('YTD Billed')}: ${this.format_compact_inr(k.ytd_billed)}`
			},
			{
				label: __('SUPPLIER CONCENTRATION'),
				value: topPct,
				unit: `% ${__('top supplier')}`,
				accent: '#ef4444',
				delta: k.top_supplier_name || '—',
				deltaClass: (k.top_supplier_pct || 0) >= 25 ? 'down' : '',
				tooltip: `${k.top_supplier_name || ''}: ${this.format_exact_inr(k.top_supplier_amount)} ${__('of')} ${this.format_exact_inr(k.positive_payable)}`
			}
		];

		let html = cards.map(c => `
			<div class="p2-kpi-card" style="--p2-accent: ${c.accent};" title="${esc(c.tooltip)}">
				<div class="p2-kpi-label">${esc(c.label)}</div>
				<div class="p2-kpi-main">
					<span class="p2-kpi-value">${esc(c.value)}</span>
					${c.unit ? `<span class="p2-kpi-unit">${esc(c.unit)}</span>` : ''}
				</div>
				<div class="p2-kpi-delta ${c.deltaClass}">${esc(c.delta)}</div>
			</div>
		`).join('');

		this.$root.find('#p2-kpi-section').html(html);
	}

	render_supplier_chart(breakdown) {
		let dom = document.getElementById('p2-supplier-chart');
		if (!dom) return;

		if (this.charts.supplier) {
			this.charts.supplier.dispose();
			this.charts.supplier = null;
		}

		let bars = (breakdown && breakdown.bars) || [];
		let total = (breakdown && breakdown.total) || 0;
		let count = (breakdown && breakdown.suppliers_count) || 0;
		this.$root.find('#p2-supplier-total-badge').text(
			`${count} ${__('suppliers')} · ${this.format_compact_inr(total)}`
		);

		if (bars.length === 0 || total <= 0) {
			$(dom).html(`<div class="text-muted text-center" style="padding-top: 130px; font-size: 12px;">${__('No open payables found.')}</div>`);
			return;
		}

		let me = this;
		let chart = echarts.init(dom);
		this.charts.supplier = chart;

		let labels = bars.map(b => b.label);
		let seriesData = bars.map(b => ({
			value: b.amount_lakhs || 0,
			item: b,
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
					let b = (p && p.data && p.data.item) || {};
					let esc = frappe.utils.escape_html;
					let advRow = (b.advance || 0) > 0.01
						? `<div style="display: flex; justify-content: space-between; gap: 16px; margin-top: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Advances Adjusted')}:</span>
							<span style="font-weight: 600; color: #059669;">${esc(me.format_exact_inr(b.advance))}</span>
						   </div>`
						: '';
					return `
						<div style="font-weight: 700; color: #0f172a; margin-bottom: 6px; padding-bottom: 4px; border-bottom: 1px solid #f1f5f9;">
							${esc(b.label || '')}
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Net Payable')}:</span>
							<span style="font-weight: 700; color: ${b.color || '#0f172a'};">${esc(me.format_exact_inr(b.amount || 0))}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Share of Total')}:</span>
							<span style="font-weight: 600;">${(b.share_pct || 0).toFixed(1)}%</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Overdue (> 30d)')}:</span>
							<span style="font-weight: 600; color: #dc2626;">${esc(me.format_exact_inr(b.overdue || 0))}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px;">
							<span style="color: #64748b; font-size: 11px;">${__('Current (0–30d)')}:</span>
							<span style="font-weight: 600;">${esc(me.format_exact_inr(b.current || 0))}</span>
						</div>
						${advRow}
					`;
				}
			},
			grid: {
				left: '2%',
				right: '24%',
				top: '5%',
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
						return val === 0 ? '₹0' : `₹${val} L`;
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
					fontSize: 11,
					fontWeight: 600,
					width: 145,
					overflow: 'truncate'
				}
			},
			series: [{
				name: __('Payable (₹ L)'),
				type: 'bar',
				barMaxWidth: 22,
				showBackground: true,
				backgroundStyle: { color: '#f8fafc' },
				label: {
					show: true,
					position: 'right',
					color: '#334155',
					fontSize: 11,
					fontWeight: 600,
					formatter: function (p) {
						let b = (p.data && p.data.item) || {};
						return `₹${(b.amount_lakhs || 0).toFixed(2)} L (${(b.share_pct || 0).toFixed(1)}%)`;
					}
				},
				data: seriesData
			}]
		}, true);

		chart.off('click');
		chart.on('click', function (params) {
			let b = params && params.data && params.data.item;
			if (b && !b.is_others && b.supplier) {
				window.open(`/app/supplier/${encodeURIComponent(b.supplier)}`, '_blank');
			}
		});
	}

	render_spend_chart(spend) {
		let dom = document.getElementById('p2-spend-chart');
		if (!dom) return;

		if (this.charts.spend) {
			this.charts.spend.dispose();
			this.charts.spend = null;
		}

		let points = (spend && spend.points) || [];
		let total = (spend && spend.total) || 0;
		let avgLakhs = (spend && spend.avg_lakhs) || 0;

		this.$root.find('#p2-spend-total-badge').text(
			`${__('YTD')}: ${this.format_compact_inr(total)}`
		);

		if (points.length === 0) {
			$(dom).html(`<div class="text-muted text-center" style="padding-top: 130px; font-size: 12px;">${__('No purchase spend recorded in active FY.')}</div>`);
			return;
		}

		let me = this;
		let chart = echarts.init(dom);
		this.charts.spend = chart;

		let labels = points.map(pt => pt.label);
		let values = points.map(pt => pt.amount_lakhs || 0);
		let maxVal = Math.max(...values, 10);
		let yMax = Math.ceil(maxVal / 20) * 20;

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
					return `
						<div style="font-weight: 700; color: #0f172a; margin-bottom: 6px; padding-bottom: 4px; border-bottom: 1px solid #f1f5f9;">
							${esc(pt.month_full || pt.label || '')}
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Purchase Spend')}:</span>
							<span style="font-weight: 700; color: #0f766e;">${esc(me.format_exact_inr(pt.amount || 0))}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('In Lakhs')}:</span>
							<span style="font-weight: 600;">₹${(pt.amount_lakhs || 0).toFixed(2)} L</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px;">
							<span style="color: #64748b; font-size: 11px;">${__('Bills / Suppliers')}:</span>
							<span style="font-weight: 600;">${pt.invoice_count || 0} / ${pt.supplier_count || 0}</span>
						</div>
					`;
				}
			},
			grid: {
				left: '3%',
				right: '5%',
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
					formatter: function (val) {
						return val === 0 ? '₹0' : `₹${val} L`;
					}
				}
			},
			series: [{
				name: __('Purchase Spend (₹ L)'),
				type: 'line',
				smooth: false,
				symbol: 'circle',
				symbolSize: 7,
				showSymbol: true,
				lineStyle: {
					color: '#0f766e',
					width: 2.5
				},
				itemStyle: {
					color: '#0f766e',
					borderColor: '#ffffff',
					borderWidth: 2
				},
				label: {
					show: true,
					position: 'top',
					color: '#334155',
					fontSize: 10.5,
					fontWeight: 600,
					formatter: function (p) {
						let v = parseFloat(p.value || 0);
						return v > 0 ? `${v.toFixed(1)}L` : '0';
					}
				},
				markLine: {
					silent: true,
					symbol: 'none',
					lineStyle: {
						color: '#64748b',
						type: 'dashed',
						width: 1.5
					},
					label: {
						show: true,
						position: 'insideEndTop',
						formatter: `${__('Avg')} ₹${avgLakhs.toFixed(1)} L`,
						color: '#475569',
						fontSize: 10.5,
						fontWeight: 600
					},
					data: [{ yAxis: avgLakhs }]
				},
				data: values
			}]
		}, true);
	}

	render_open_pos_table() {
		let tbody = this.$root.find('#p2-po-tbody');
		let tfoot = this.$root.find('#p2-po-tfoot');
		let badge = this.$root.find('#p2-po-count-badge');
		let esc = frappe.utils.escape_html;

		let rows = this.poRows || [];
		if (this.poSearch) {
			let q = this.poSearch;
			rows = rows.filter(r =>
				(r.name || '').toLowerCase().includes(q) ||
				(r.supplier_name || '').toLowerCase().includes(q) ||
				(r.supplier || '').toLowerCase().includes(q) ||
				(r.item || '').toLowerCase().includes(q)
			);
		}

		badge.text(`${rows.length} ${rows.length === 1 ? __('order') : __('orders')}`);

		if (rows.length === 0) {
			tbody.html(`<tr><td colspan="6" class="text-muted text-center" style="padding: 24px;">${__('No open purchase orders found.')}</td></tr>`);
			tfoot.hide();
			return;
		}

		let totalVal = 0;
		let html = rows.map(r => {
			totalVal += parseFloat(r.value || 0);
			let promisedStr = r.promised_date ? esc(frappe.datetime.str_to_user(r.promised_date)) : '—';

			let statusHtml = '';
			if (r.is_overdue && r.overdue_days > 0) {
				let dayLabel = r.overdue_days === 1 ? __('day') : __('days');
				statusHtml = `<span class="p2-status-pill" style="background: #fee2e2; color: #b91c1c;" title="${esc(r.po_status || '')}">${__('Overdue')} ${r.overdue_days} ${dayLabel}</span>`;
			} else {
				statusHtml = `<span class="p2-status-pill" style="background: #dcfce7; color: #15803d;" title="${esc(r.po_status || '')}">${__('On time')}</span>`;
			}

			return `
				<tr>
					<td>
						<a href="/app/purchase-order/${encodeURIComponent(r.name)}" target="_blank" style="font-weight: 600; color: #0284c7; text-decoration: none;">
							${esc(r.name)}
						</a>
					</td>
					<td>
						<a href="/app/supplier/${encodeURIComponent(r.supplier)}" target="_blank" style="font-weight: 600; color: #0f172a; text-decoration: none;">
							${esc(r.supplier_name || r.supplier)}
						</a>
					</td>
					<td style="color: #475569; max-width: 320px;">${esc(r.item || '—')}</td>
					<td style="text-align: right; font-weight: 700; color: #0f172a;">${esc(this.format_exact_inr(r.value || 0))}</td>
					<td style="text-align: right; color: #475569; white-space: nowrap;">${promisedStr}</td>
					<td style="text-align: center;">${statusHtml}</td>
				</tr>
			`;
		}).join('');

		tbody.html(html);
		this.$root.find('#p2-po-total-label').text(`${__('Total Open PO Value')} (${rows.length})`);
		this.$root.find('#p2-po-total-val').text(this.format_exact_inr(totalVal));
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