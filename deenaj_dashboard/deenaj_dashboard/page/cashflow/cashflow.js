frappe.pages['cashflow'].on_page_load = function (wrapper) {
	var page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __('Cash Flow & Position'),
		single_column: true
	});

	wrapper.cashflow_dashboard = new CashFlowDashboard(page);
};

frappe.pages['cashflow'].on_page_show = function (wrapper) {
	if (wrapper && wrapper.cashflow_dashboard) {
		if (!wrapper.cashflow_dashboard._firstShowSkipped) {
			wrapper.cashflow_dashboard._firstShowSkipped = true;
			return;
		}
		wrapper.cashflow_dashboard.load_data();
	}
};

class CashFlowDashboard {
	constructor(page) {
		this.page = page;
		this.$root = $(page.main);
		this.charts = {};
		this.data = null;
		this.selectedPeriod = null;
		this.balanceMode = 'bank';
		this.outflowMode = 'billed';
		this.committedFilter = 'all';
		this.committedSearch = '';
		this._firstShowSkipped = false;

		this.page.set_secondary_action(__('Refresh'), () => this.load_data(), 'refresh');
		this.setup_layout();
		this.bind_events();
		this.setup_resize_listener();
		this.load_data();
	}

	setup_layout() {
		this.$root.html(`
			<div class="cf-wrap">
				<style>
					.cf-wrap {
						padding: 18px 22px 30px;
					}
					.cf-head {
						display: flex;
						flex-wrap: wrap;
						align-items: flex-end;
						justify-content: space-between;
						gap: 12px;
						margin-bottom: 18px;
					}
					.cf-title {
						font-size: 22px;
						font-weight: 700;
						color: var(--text-color, #0f172a);
						margin: 0;
						line-height: 1.25;
					}
					.cf-sub {
						font-size: 13px;
						color: var(--text-muted, #64748b);
						margin: 4px 0 0;
						max-width: 72ch;
					}
					.cf-filter-box {
						display: flex;
						align-items: center;
						gap: 8px;
					}
					.cf-filter-label {
						font-size: 11px;
						font-weight: 700;
						text-transform: uppercase;
						letter-spacing: 0.4px;
						color: var(--text-muted, #64748b);
						white-space: nowrap;
					}
					.cf-kpi-grid {
						display: grid;
						grid-template-columns: repeat(3, minmax(0, 1fr));
						gap: 14px;
					}
					@media (max-width: 900px) {
						.cf-kpi-grid { grid-template-columns: 1fr; }
					}
					.cf-kpi-card {
						background: var(--card-bg, #ffffff);
						border: 1px solid var(--border-color, #e2e8f0);
						border-top: 3px solid var(--cf-accent, #0d9488);
						border-radius: 10px;
						padding: 14px 16px;
						box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
						transition: box-shadow 0.15s ease, transform 0.15s ease;
					}
					.cf-kpi-card:hover {
						box-shadow: 0 6px 16px rgba(15, 23, 42, 0.07);
						transform: translateY(-1px);
					}
					.cf-kpi-label {
						font-size: 11px;
						font-weight: 700;
						text-transform: uppercase;
						letter-spacing: 0.6px;
						color: var(--text-muted, #64748b);
						margin-bottom: 8px;
					}
					.cf-kpi-main {
						display: flex;
						align-items: baseline;
						flex-wrap: wrap;
						gap: 5px;
						margin-bottom: 6px;
					}
					.cf-kpi-value {
						font-size: 26px;
						font-weight: 700;
						line-height: 1.1;
						color: var(--text-color, #0f172a);
					}
					.cf-kpi-unit {
						font-size: 12.5px;
						font-weight: 500;
						color: var(--text-muted, #64748b);
					}
					.cf-kpi-delta {
						font-size: 11.5px;
						font-weight: 500;
						color: var(--text-muted, #64748b);
						white-space: nowrap;
						overflow: hidden;
						text-overflow: ellipsis;
					}
					.cf-kpi-delta.up { color: #15803d; }
					.cf-kpi-delta.down { color: #dc2626; }
					.cf-kpi-delta.warn { color: #b45309; }
					.cf-charts-grid {
						display: grid;
						grid-template-columns: repeat(2, minmax(0, 1fr));
						gap: 14px;
						margin-top: 16px;
					}
					@media (max-width: 960px) {
						.cf-charts-grid { grid-template-columns: 1fr; }
					}
					.cf-panel {
						background: var(--card-bg, #ffffff);
						border: 1px solid var(--border-color, #e2e8f0);
						border-radius: 10px;
						padding: 16px 18px;
						box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
					}
					.cf-charts-grid + .cf-panel {
						margin-top: 16px;
					}
					.cf-panel-head {
						display: flex;
						flex-wrap: wrap;
						align-items: center;
						justify-content: space-between;
						gap: 8px;
						margin-bottom: 12px;
					}
					.cf-panel-title {
						font-size: 13.5px;
						font-weight: 700;
						color: var(--text-color, #0f172a);
					}
					.cf-panel-sub {
						font-size: 11.5px;
						color: var(--text-muted, #64748b);
						margin-left: 6px;
					}
					.cf-badge {
						display: inline-block;
						padding: 3px 9px;
						border-radius: 6px;
						font-size: 11px;
						font-weight: 600;
						background: #eff6ff;
						color: #1d4ed8;
					}
					.cf-toolbar {
						display: flex;
						flex-wrap: wrap;
						align-items: center;
						gap: 8px;
					}
					.cf-toggle-group {
						display: inline-flex;
						background: #f1f5f9;
						border: 1px solid #e2e8f0;
						border-radius: 7px;
						padding: 2px;
					}
					.cf-toggle-btn {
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
					.cf-toggle-btn.active {
						background: #ffffff;
						color: #0f172a;
						box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
					}
					.cf-table-wrap {
						max-height: 420px;
						overflow-y: auto;
						overflow-x: auto;
						border: 1px solid var(--border-color, #e2e8f0);
						border-radius: 8px;
					}
					.cf-table {
						width: 100%;
						border-collapse: separate;
						border-spacing: 0;
						font-size: 12.5px;
					}
					.cf-table thead th {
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
					.cf-table tbody td {
						padding: 9px 12px;
						border-bottom: 1px solid #f1f5f9;
						color: #1e293b;
						vertical-align: middle;
					}
					.cf-table tbody tr:hover {
						background: #f8fafc;
					}
					.cf-table tfoot td {
						position: sticky;
						bottom: 0;
						z-index: 2;
						background: #f8fafc;
						padding: 9px 12px;
						font-weight: 700;
						border-top: 2px solid #cbd5e1;
						color: #0f172a;
					}
					.cf-status-pill {
						display: inline-block;
						padding: 2px 8px;
						border-radius: 999px;
						font-size: 11px;
						font-weight: 600;
						white-space: nowrap;
					}
				</style>

				<div class="cf-head">
					<div>
						<h2 class="cf-title">${__('Cash Flow & Position')}</h2>
						<p class="cf-sub">${__('Live bank & cash closing balances, MTD collections vs operational outflows, 14-day balance trend, and upcoming committed payables.')}</p>
					</div>
					<div class="cf-filter-box">
						<span class="cf-filter-label">${__('Period')}:</span>
						<select id="cf-period-filter" class="form-control form-control-sm" style="width: 210px; height: 30px; font-size: 12px;">
							<option value="">${__('Loading...')}</option>
						</select>
					</div>
				</div>

				<div id="cf-kpi-section" class="cf-kpi-grid">
					<div class="cf-kpi-card" style="grid-column: 1 / -1;">
						<div class="text-muted" style="font-size: 12px;">${__('Loading cash flow KPIs...')}</div>
					</div>
				</div>

				<div class="cf-charts-grid">
					<div class="cf-panel">
						<div class="cf-panel-head">
							<div>
								<span class="cf-panel-title">${__('Bank Balance — Last 14 Days')}</span>
								<span class="cf-panel-sub">${__('(INR Lakhs · Daily Closing)')}</span>
							</div>
							<div class="cf-toolbar">
								<div class="cf-toggle-group">
									<button type="button" class="cf-toggle-btn active" data-bal-mode="bank">${__('Bank')}</button>
									<button type="button" class="cf-toggle-btn" data-bal-mode="total">${__('Bank + Cash')}</button>
								</div>
								<span class="cf-badge" id="cf-balance-badge" style="background: #f0fdfa; color: #0f766e;">--</span>
							</div>
						</div>
						<div id="cf-balance-chart" style="width: 100%; height: 340px;">
							<div class="text-muted text-center" style="padding-top: 140px; font-size: 12px;">
								<i class="fa fa-spinner fa-spin"></i> ${__('Loading 14-day balance chart...')}
							</div>
						</div>
					</div>

					<div class="cf-panel">
						<div class="cf-panel-head">
							<div>
								<span class="cf-panel-title" id="cf-outflow-title">${__('Outflow by Head — This Month')}</span>
								<span class="cf-panel-sub" id="cf-outflow-sub">${__('(INR Lakhs)')}</span>
							</div>
							<div class="cf-toolbar">
								<div class="cf-toggle-group">
									<button type="button" class="cf-toggle-btn active" data-out-mode="billed">${__('Billed Spend')}</button>
									<button type="button" class="cf-toggle-btn" data-out-mode="cash">${__('Cash Payouts')}</button>
								</div>
								<span class="cf-badge" id="cf-outflow-badge" style="background: #fffbeb; color: #b45309;">--</span>
							</div>
						</div>
						<div id="cf-outflow-chart" style="width: 100%; height: 340px;">
							<div class="text-muted text-center" style="padding-top: 140px; font-size: 12px;">
								<i class="fa fa-spinner fa-spin"></i> ${__('Loading outflow breakdown...')}
							</div>
						</div>
					</div>
				</div>

				<div class="cf-panel">
					<div class="cf-panel-head">
						<div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
							<span class="cf-panel-title">${__('Committed Outflows — Next 14 Days')}</span>
							<span class="cf-badge" id="cf-committed-badge" style="background: #fef2f2; color: #b91c1c;">--</span>
						</div>
						<div class="cf-toolbar">
							<div class="cf-toggle-group">
								<button type="button" class="cf-toggle-btn active" data-comm-filter="all">${__('Next 14d + Due Now')}</button>
								<button type="button" class="cf-toggle-btn" data-comm-filter="upcoming">${__('Next 14d Only')}</button>
							</div>
							<input type="text" id="cf-committed-search" class="form-control form-control-sm" style="width: 220px; height: 28px; font-size: 11.5px;" placeholder="${__('Search payee, voucher, or head...')}">
						</div>
					</div>

					<div class="cf-table-wrap">
						<table class="cf-table">
							<thead>
								<tr>
									<th>${__('Due Date')}</th>
									<th>${__('Document')}</th>
									<th>${__('Payee')}</th>
									<th>${__('Head')}</th>
									<th style="text-align: right;">${__('Amount')}</th>
									<th style="text-align: center;">${__('Status')}</th>
								</tr>
							</thead>
							<tbody id="cf-committed-tbody">
								<tr><td colspan="6" class="text-muted text-center" style="padding: 20px;">${__('Loading committed outflows...')}</td></tr>
							</tbody>
							<tfoot id="cf-committed-tfoot" style="display: none;">
								<tr>
									<td colspan="4" id="cf-committed-total-label">${__('Total Committed Outflows')}</td>
									<td style="text-align: right;" id="cf-committed-total-val">₹0.00</td>
									<td></td>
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

		this.$root.on('change', '#cf-period-filter', function () {
			me.selectedPeriod = $(this).val();
			me.load_data();
		});

		this.$root.on('click', '[data-bal-mode]', function () {
			let mode = $(this).data('bal-mode');
			if (!mode || mode === me.balanceMode) return;
			me.balanceMode = mode;
			me.$root.find('[data-bal-mode]').removeClass('active');
			$(this).addClass('active');
			if (me.data) {
				me.ensure_echarts(() => me.render_balance_chart(me.data.balance_14d || {}));
			}
		});

		this.$root.on('click', '[data-out-mode]', function () {
			let mode = $(this).data('out-mode');
			if (!mode || mode === me.outflowMode) return;
			me.outflowMode = mode;
			me.$root.find('[data-out-mode]').removeClass('active');
			$(this).addClass('active');
			if (me.data) {
				me.ensure_echarts(() => me.render_outflow_chart(me.data.outflow_by_head || {}, me.data.period || {}));
			}
		});

		this.$root.on('click', '[data-comm-filter]', function () {
			let fltVal = $(this).data('comm-filter');
			if (!fltVal || fltVal === me.committedFilter) return;
			me.committedFilter = fltVal;
			me.$root.find('[data-comm-filter]').removeClass('active');
			$(this).addClass('active');
			if (me.data) {
				me.render_committed_table(me.data.committed_outflows || {});
			}
		});

		this.$root.on('input', '#cf-committed-search', function () {
			me.committedSearch = ($(this).val() || '').trim().toLowerCase();
			if (me.data) {
				me.render_committed_table(me.data.committed_outflows || {});
			}
		});
	}

	setup_resize_listener() {
		let me = this;
		$(window).off('resize.cashflow').on('resize.cashflow', function () {
			Object.keys(me.charts).forEach(k => {
				if (me.charts[k]) {
					me.charts[k].resize();
				}
			});
		});
	}

	ensure_echarts(callback) {
		if (typeof echarts !== 'undefined') {
			callback();
			return;
		}
		frappe.require('/assets/deenaj_dashboard/js/echarts.min.js', callback);
	}

	load_data() {
		let me = this;
		let args = me.selectedPeriod ? { period: me.selectedPeriod } : {};
		frappe.call({
			method: 'deenaj_dashboard.deenaj_dashboard.page.cashflow.cashflow.get_cashflow_dashboard_data',
			args: args,
			callback: function (r) {
				if (r.message && r.message.success) {
					me.data = r.message;
					me.sync_period_options(r.message.period_options || [], r.message.period || {});
					if (r.message.outflow_by_head && r.message.outflow_by_head.default_mode) {
						me.outflowMode = r.message.outflow_by_head.default_mode;
						me.$root.find('[data-out-mode]').removeClass('active');
						me.$root.find(`[data-out-mode="${me.outflowMode}"]`).addClass('active');
					}
					me.render_kpis(r.message.kpis || {}, r.message.period || {});
					me.ensure_echarts(() => {
						me.render_balance_chart(r.message.balance_14d || {});
						me.render_outflow_chart(r.message.outflow_by_head || {}, r.message.period || {});
					});
					me.render_committed_table(r.message.committed_outflows || {});
				} else {
					let err = (r.message && r.message.error) || __('Failed to load cash flow data.');
					me.render_error(err);
				}
			},
			error: function () {
				me.render_error(__('Unable to fetch data from server.'));
			}
		});
	}

	sync_period_options(options, selected) {
		if (!options.length) return;
		let html = options.map(opt =>
			`<option value="${frappe.utils.escape_html(opt.value)}">${frappe.utils.escape_html(opt.label)}</option>`
		).join('');
		let $sel = this.$root.find('#cf-period-filter');
		$sel.html(html);
		if (selected && selected.value) {
			$sel.val(selected.value);
			this.selectedPeriod = selected.value;
		}
	}

	render_error(msg) {
		let safe = frappe.utils.escape_html(msg);
		this.$root.find('#cf-kpi-section').html(
			`<div class="cf-kpi-card" style="grid-column: 1 / -1;"><div class="text-danger" style="font-size: 12px;">${safe}</div></div>`
		);
		this.$root.find('#cf-balance-chart').html(`<div class="text-danger text-center" style="padding-top: 140px; font-size: 12px;">${safe}</div>`);
		this.$root.find('#cf-outflow-chart').html(`<div class="text-danger text-center" style="padding-top: 140px; font-size: 12px;">${safe}</div>`);
		this.$root.find('#cf-committed-tbody').html(`<tr><td colspan="6" class="text-danger text-center" style="padding: 20px;">${safe}</td></tr>`);
		this.$root.find('#cf-committed-tfoot').hide();
	}

	render_kpis(k, period) {
		let esc = frappe.utils.escape_html;
		let periodTag = (period && period.short_label) || 'MTD';

		let closeParts = this.split_compact_inr(k.closing_balance);
		let collParts = this.split_compact_inr(k.collection_mtd);

		// Operational Payment MTD: show actual Cash Paid if > 0, else Billed Supplier/Payroll Spend if > 0
		let payCash = parseFloat(k.payment_cash_mtd || 0);
		let payBilled = parseFloat(k.payment_billed_mtd || 0);
		let useCashPay = payCash > 0.01 || payBilled <= 0.01;
		let payVal = useCashPay ? payCash : payBilled;
		let payParts = this.split_compact_inr(payVal);
		let payDelta = useCashPay
			? `${k.payment_cash_count || 0} ${__('payouts')} · ${__('Billed')}: ${this.format_compact_inr(payBilled)}`
			: `${k.payment_billed_count || 0} ${__('bills')} (${__('Billed')}) · ${__('Cash Paid')}: ₹0 · ${__('FY Paid')}: ${this.format_compact_inr(k.payment_cash_ytd)}`;

		let cards = [
			{
				label: __('CLOSING BALANCE'),
				value: closeParts.num,
				unit: closeParts.unit,
				accent: '#0d9488',
				delta: `${__('Bank')} ${this.format_compact_inr(k.bank_balance)} · ${__('Cash')} ${this.format_compact_inr(k.cash_balance)} (${k.account_count || 0} ${__('accounts')})`,
				deltaClass: (k.closing_balance || 0) > 0 ? 'up' : 'down',
				tooltip: `${__('Exact')}: ${this.format_exact_inr(k.closing_balance)} (${__('Bank')}: ${this.format_exact_inr(k.bank_balance)}, ${__('Cash')}: ${this.format_exact_inr(k.cash_balance)})`
			},
			{
				label: `${__('COLLECTION MTD')} (${periodTag.toUpperCase()})`,
				value: collParts.num,
				unit: collParts.unit,
				accent: '#10b981',
				delta: `${k.collection_count || 0} ${__('receipts')} · ${__('Bank')} ${this.format_compact_inr(k.collection_bank)} · ${__('Cash')} ${this.format_compact_inr(k.collection_cash)}`,
				deltaClass: (k.collection_mtd || 0) > 0 ? 'up' : '',
				tooltip: `${__('Period Exact')}: ${this.format_exact_inr(k.collection_mtd)} · ${__('FY YTD Collections')}: ${this.format_exact_inr(k.collection_ytd)}`
			},
			{
				label: `${__('PAYMENT MTD')} (${periodTag.toUpperCase()})`,
				value: payParts.num,
				unit: payParts.unit,
				accent: '#f59e0b',
				delta: payDelta,
				deltaClass: payCash > 0 ? 'warn' : '',
				tooltip: `${__('Cash/Bank Payouts')}: ${this.format_exact_inr(payCash)} · ${__('Purchase Bills Posted')}: ${this.format_exact_inr(payBilled)} · ${__('FY YTD Cash Payouts')}: ${this.format_exact_inr(k.payment_cash_ytd)}`
			}
		];

		let html = cards.map(c => `
			<div class="cf-kpi-card" style="--cf-accent: ${c.accent};" title="${esc(c.tooltip)}">
				<div class="cf-kpi-label">${esc(c.label)}</div>
				<div class="cf-kpi-main">
					<span class="cf-kpi-value">${esc(c.value)}</span>
					${c.unit ? `<span class="cf-kpi-unit">${esc(c.unit)}</span>` : ''}
				</div>
				<div class="cf-kpi-delta ${c.deltaClass}">${esc(c.delta)}</div>
			</div>
		`).join('');

		this.$root.find('#cf-kpi-section').html(html);
	}

	render_balance_chart(balData) {
		let dom = document.getElementById('cf-balance-chart');
		if (!dom) return;

		if (this.charts.balance) {
			this.charts.balance.dispose();
			this.charts.balance = null;
		}

		let points = (balData && balData.points) || [];
		let isTotal = this.balanceMode === 'total';
		let closingVal = isTotal ? (balData.closing_total || 0) : (balData.closing_bank || 0);

		this.$root.find('#cf-balance-badge').text(
			`${isTotal ? __('Total') : __('Bank')}: ${this.format_compact_inr(closingVal)}`
		);

		if (!points.length) {
			$(dom).html(`<div class="text-muted text-center" style="padding-top: 140px; font-size: 12px;">${__('No bank/cash balance history found.')}</div>`);
			return;
		}

		let me = this;
		let chart = echarts.init(dom);
		this.charts.balance = chart;

		let labels = points.map(pt => pt.label);
		let values = points.map(pt => isTotal ? (pt.total_lakhs || 0) : (pt.bank_lakhs || 0));
		let lineColor = isTotal ? '#059669' : '#0d9488';

		let minVal = Math.min(...values);
		let maxVal = Math.max(...values);
		let pad = Math.max(5, (maxVal - minVal) * 0.25);
		let yMin = Math.max(0, Math.floor((minVal - pad) / 5) * 5);
		let yMax = Math.ceil((maxVal + pad) / 5) * 5;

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
							${esc(pt.date || pt.label || '')}
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Bank Balance')}:</span>
							<span style="font-weight: 700; color: #0d9488;">${esc(me.format_exact_inr(pt.bank_balance || 0))}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Cash in Hand')}:</span>
							<span style="font-weight: 600;">${esc(me.format_exact_inr(pt.cash_balance || 0))}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 4px;">
							<span style="color: #64748b; font-size: 11px;">${__('Total Closing')}:</span>
							<span style="font-weight: 700; color: #0f172a;">${esc(me.format_exact_inr(pt.total_balance || 0))}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; padding-top: 4px; border-top: 1px solid #f1f5f9;">
							<span style="color: #64748b; font-size: 11px;">${__('Day In / Out')}:</span>
							<span style="font-weight: 600;">+${esc(me.format_compact_inr(pt.inflow || 0))} / -${esc(me.format_compact_inr(pt.outflow || 0))}</span>
						</div>
					`;
				}
			},
			grid: {
				left: '3%',
				right: '4%',
				top: '10%',
				bottom: '8%',
				containLabel: true
			},
			xAxis: {
				type: 'category',
				boundaryGap: false,
				data: labels,
				axisLine: { lineStyle: { color: '#cbd5e1' } },
				axisTick: { show: false },
				axisLabel: { color: '#475569', fontSize: 11, fontWeight: 500 }
			},
			yAxis: {
				type: 'value',
				min: yMin,
				max: yMax,
				axisLine: { show: false },
				splitLine: { lineStyle: { color: '#f1f5f9', type: 'dashed' } },
				axisLabel: {
					color: '#64748b',
					fontSize: 11,
					formatter: function (val) {
						return `₹${val} L`;
					}
				}
			},
			series: [{
				name: isTotal ? __('Total Cash & Bank (₹ L)') : __('Bank Balance (₹ L)'),
				type: 'line',
				smooth: false,
				symbol: 'circle',
				symbolSize: 6,
				itemStyle: { color: lineColor },
				lineStyle: { width: 2.5, color: lineColor },
				areaStyle: {
					color: {
						type: 'linear',
						x: 0, y: 0, x2: 0, y2: 1,
						colorStops: [
							{ offset: 0, color: 'rgba(13, 148, 136, 0.16)' },
							{ offset: 1, color: 'rgba(13, 148, 136, 0.01)' }
						]
					}
				},
				data: values
			}]
		}, true);
	}

	render_outflow_chart(outflowData, period) {
		let dom = document.getElementById('cf-outflow-chart');
		if (!dom) return;

		if (this.charts.outflow) {
			this.charts.outflow.dispose();
			this.charts.outflow = null;
		}

		let isCash = this.outflowMode === 'cash';
		let heads = isCash ? (outflowData.cash_heads || []) : (outflowData.billed_heads || []);
		let total = isCash ? (outflowData.cash_total || 0) : (outflowData.billed_total || 0);
		let pLabel = (period && period.short_label) || 'This Month';

		this.$root.find('#cf-outflow-title').text(`${__('Outflow by Head')} (${pLabel})`);
		this.$root.find('#cf-outflow-sub').text(
			isCash ? __('(Bank & Cash Payouts · ₹ L)') : __('(Billed & Accrued Spend · ₹ L)')
		);
		this.$root.find('#cf-outflow-badge').text(
			`${heads.length} ${__('Heads')} · ${this.format_compact_inr(total)}`
		);

		if (!heads.length || total <= 0) {
			let emptyMsg = isCash
				? `${__('No cash/bank payouts posted in')} ${pLabel}. ${__('Switch to "Billed Spend" or select Apr 2026 / FY YTD.')}`
				: `${__('No outflows recorded in')} ${pLabel}.`;
			$(dom).html(`<div class="text-muted text-center" style="padding: 135px 20px 0; font-size: 12px;">${frappe.utils.escape_html(emptyMsg)}</div>`);
			return;
		}

		let me = this;
		let chart = echarts.init(dom);
		this.charts.outflow = chart;

		let labels = heads.map(h => h.head);
		let barColor = isCash ? '#f59e0b' : '#3b82f6';
		let seriesData = heads.map(h => ({
			value: h.amount_lakhs || 0,
			item: h,
			itemStyle: {
				color: barColor,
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
					let h = (p && p.data && p.data.item) || {};
					let esc = frappe.utils.escape_html;
					return `
						<div style="font-weight: 700; color: #0f172a; margin-bottom: 6px; padding-bottom: 4px; border-bottom: 1px solid #f1f5f9;">
							${esc(h.head || '')}
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${isCash ? __('Cash Payout') : __('Billed Spend')}:</span>
							<span style="font-weight: 700; color: ${barColor};">${esc(me.format_exact_inr(h.amount || 0))}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Share of Total')}:</span>
							<span style="font-weight: 600;">${(h.share_pct || 0).toFixed(1)}%</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px;">
							<span style="color: #64748b; font-size: 11px;">${isCash ? __('Suppliers Paid') : __('Bills')}:</span>
							<span style="font-weight: 600;">${h.count || 0}</span>
						</div>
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
				min: 0,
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
				name: __('Outflow (₹ L)'),
				type: 'bar',
				barMaxWidth: 22,
				showBackground: true,
				backgroundStyle: { color: '#f8fafc' },
				label: {
					show: true,
					position: 'right',
					color: '#334155',
					fontSize: 10.5,
					fontWeight: 600,
					formatter: function (p) {
						let h = (p.data && p.data.item) || {};
						return `₹${(h.amount_lakhs || 0).toFixed(2)} L (${(h.share_pct || 0).toFixed(1)}%)`;
					}
				},
				data: seriesData
			}]
		}, true);
	}

	render_committed_table(committedData) {
		let esc = frappe.utils.escape_html;
		let allRows = (committedData && committedData.rows) || [];
		let $tbody = this.$root.find('#cf-committed-tbody');
		let $tfoot = this.$root.find('#cf-committed-tfoot');

		let upTot = committedData.next_14d_total || 0;
		let ovdTot = committedData.overdue_total || 0;
		this.$root.find('#cf-committed-badge').text(
			`${__('Next 14d')}: ${this.format_compact_inr(upTot)} · ${__('Due Now / Overdue')}: ${this.format_compact_inr(ovdTot)}`
		);

		let filtered = allRows.filter(r => {
			if (this.committedFilter === 'upcoming' && !r.is_upcoming_14d) {
				return false;
			}
			if (this.committedSearch) {
				let hay = `${r.payee || ''} ${r.voucher_no || ''} ${r.head || ''} ${r.due_date || ''}`.toLowerCase();
				if (!hay.includes(this.committedSearch)) return false;
			}
			return true;
		});

		if (!filtered.length) {
			let msg = this.committedFilter === 'upcoming'
				? `${__('No bills with future due dates in the next 14 days')} (up to ${committedData.horizon_date || ''}). ${__('All')} ${committedData.overdue_count || 0} ${__('unpaid items')} (${this.format_compact_inr(ovdTot)}) ${__('are already due — switch to "Next 14d + Due Now".')}`
				: __('No matching committed outflows found.');
			$tbody.html(`<tr><td colspan="6" class="text-muted text-center" style="padding: 24px;">${esc(msg)}</td></tr>`);
			$tfoot.hide();
			return;
		}

		let routeMap = {
			'Purchase Invoice': 'purchase-invoice',
			'Journal Entry': 'journal-entry',
			'Purchase Order': 'purchase-order'
		};

		let totalAmt = 0;
		let html = filtered.map(r => {
			totalAmt += (parseFloat(r.amount) || 0);
			let slug = routeMap[r.doctype];
			let docHtml = slug
				? `<a href="/app/${slug}/${encodeURIComponent(r.voucher_no)}" target="_blank" style="font-weight: 600;">${esc(r.voucher_no)}</a>`
				: `<span style="font-weight: 600;">${esc(r.voucher_no)}</span>`;

			let pillStyle = 'background: #fef3c7; color: #b45309;';
			if (r.status_level === 'bad') {
				pillStyle = 'background: #fee2e2; color: #b91c1c;';
			} else if (r.status_level === 'info') {
				pillStyle = 'background: #e0f2fe; color: #0369a1;';
			}

			return `
				<tr>
					<td style="white-space: nowrap; color: #475569;">${esc(r.due_date || '—')}</td>
					<td style="white-space: nowrap;">${docHtml}</td>
					<td style="font-weight: 600;">${esc(r.payee || '—')}</td>
					<td><span style="color: #475569;">${esc(r.head || '—')}</span></td>
					<td style="text-align: right; font-weight: 700; white-space: nowrap;">${esc(this.format_exact_inr(r.amount || 0))}</td>
					<td style="text-align: center;"><span class="cf-status-pill" style="${pillStyle}">${esc(r.status_text || '')}</span></td>
				</tr>
			`;
		}).join('');

		$tbody.html(html);
		this.$root.find('#cf-committed-total-label').text(
			`${__('Total Committed Outflows')} (${filtered.length} ${__('items')})`
		);
		this.$root.find('#cf-committed-total-val').text(this.format_exact_inr(totalAmt));
		$tfoot.show();
	}

	split_compact_inr(val) {
		let num = parseFloat(val) || 0;
		let abs = Math.abs(num);
		let sign = num < 0 ? '-' : '';
		if (abs >= 10000000) {
			return { num: `${sign}₹${(abs / 10000000).toFixed(2)}`, unit: 'Cr' };
		} else if (abs >= 100000) {
			return { num: `${sign}₹${(abs / 100000).toFixed(2)}`, unit: 'L' };
		}
		return {
			num: `${sign}₹${abs.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
			unit: ''
		};
	}

	format_compact_inr(val) {
		let p = this.split_compact_inr(val);
		return p.unit ? `${p.num} ${p.unit}` : p.num;
	}

	format_exact_inr(val) {
		let num = parseFloat(val) || 0;
		let abs = Math.abs(num);
		let sign = num < 0 ? '-' : '';
		return `${sign}₹ ${abs.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
	}
}
