frappe.pages['sales_dashboard2'].on_page_load = function (wrapper) {
	var page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __('Realisation & Sales Analytics'),
		single_column: true
	});

	wrapper.sales_dashboard2 = new SalesDashboard2(page);
};

frappe.pages['sales_dashboard2'].on_page_show = function (wrapper) {
	if (wrapper && wrapper.sales_dashboard2) {
		if (!wrapper.sales_dashboard2._firstShowSkipped) {
			wrapper.sales_dashboard2._firstShowSkipped = true;
			return;
		}
		wrapper.sales_dashboard2.load_data();
	}
};

class SalesDashboard2 {
	constructor(page) {
		this.page = page;
		this.$root = $(page.main);
		this.charts = {};
		this.data = null;
		this.selectedPeriod = 'ALL';
		this.slabMode = 'by_customer';
		this._firstShowSkipped = false;

		this.page.set_secondary_action(__('Refresh'), () => this.load_data(), 'refresh');
		this.setup_layout();
		this.bind_events();
		this.setup_resize_listener();
		this.load_data();
	}

	setup_layout() {
		this.$root.html(`
			<div class="sd2-wrap">
				<style>
					.sd2-wrap {
						padding: 18px 22px 30px;
					}
					.sd2-head {
						display: flex;
						flex-wrap: wrap;
						align-items: flex-end;
						justify-content: space-between;
						gap: 12px;
						margin-bottom: 18px;
					}
					.sd2-title {
						font-size: 22px;
						font-weight: 700;
						color: var(--text-color, #0f172a);
						margin: 0;
						line-height: 1.25;
					}
					.sd2-sub {
						font-size: 13px;
						color: var(--text-muted, #64748b);
						margin: 4px 0 0;
						max-width: 72ch;
					}
					.sd2-filter-box {
						display: flex;
						align-items: center;
						gap: 8px;
					}
					.sd2-filter-label {
						font-size: 11px;
						font-weight: 700;
						text-transform: uppercase;
						letter-spacing: 0.4px;
						color: var(--text-muted, #64748b);
						white-space: nowrap;
					}
					.sd2-kpi-grid {
						display: grid;
						grid-template-columns: repeat(4, minmax(0, 1fr));
						gap: 14px;
					}
					@media (max-width: 1100px) {
						.sd2-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
					}
					@media (max-width: 600px) {
						.sd2-kpi-grid { grid-template-columns: 1fr; }
					}
					.sd2-kpi-card {
						background: var(--card-bg, #ffffff);
						border: 1px solid var(--border-color, #e2e8f0);
						border-top: 3px solid var(--sd2-accent, #3b82f6);
						border-radius: 10px;
						padding: 14px 16px;
						box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
						transition: box-shadow 0.15s ease, transform 0.15s ease;
					}
					.sd2-kpi-card:hover {
						box-shadow: 0 6px 16px rgba(15, 23, 42, 0.07);
						transform: translateY(-1px);
					}
					.sd2-kpi-label {
						font-size: 11px;
						font-weight: 700;
						text-transform: uppercase;
						letter-spacing: 0.6px;
						color: var(--text-muted, #64748b);
						margin-bottom: 8px;
					}
					.sd2-kpi-main {
						display: flex;
						align-items: baseline;
						flex-wrap: wrap;
						gap: 5px;
						margin-bottom: 6px;
					}
					.sd2-kpi-value {
						font-size: 26px;
						font-weight: 700;
						line-height: 1.1;
						color: var(--text-color, #0f172a);
					}
					.sd2-kpi-unit {
						font-size: 12.5px;
						font-weight: 500;
						color: var(--text-muted, #64748b);
					}
					.sd2-kpi-delta {
						font-size: 11.5px;
						font-weight: 500;
						color: var(--text-muted, #64748b);
						white-space: nowrap;
						overflow: hidden;
						text-overflow: ellipsis;
					}
					.sd2-kpi-delta.up { color: #15803d; }
					.sd2-kpi-delta.down { color: #dc2626; }
					.sd2-kpi-delta.warn { color: #b45309; }
					.sd2-charts-grid {
						display: grid;
						grid-template-columns: repeat(2, minmax(0, 1fr));
						gap: 14px;
						margin-top: 16px;
					}
					@media (max-width: 960px) {
						.sd2-charts-grid { grid-template-columns: 1fr; }
					}
					.sd2-panel {
						background: var(--card-bg, #ffffff);
						border: 1px solid var(--border-color, #e2e8f0);
						border-radius: 10px;
						padding: 16px 18px;
						box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
					}
					.sd2-charts-grid + .sd2-panel,
					.sd2-panel + .sd2-panel {
						margin-top: 16px;
					}
					.sd2-panel-head {
						display: flex;
						flex-wrap: wrap;
						align-items: center;
						justify-content: space-between;
						gap: 10px;
						margin-bottom: 12px;
					}
					.sd2-panel-title {
						font-size: 14px;
						font-weight: 700;
						color: var(--text-color, #0f172a);
					}
					.sd2-panel-sub {
						font-size: 11.5px;
						color: var(--text-muted, #64748b);
						margin-left: 6px;
					}
					.sd2-badge {
						display: inline-block;
						padding: 3px 9px;
						border-radius: 6px;
						font-size: 11px;
						font-weight: 600;
						background: #eff6ff;
						color: #1d4ed8;
					}
					.sd2-toggle-group {
						display: inline-flex;
						background: #f1f5f9;
						border: 1px solid #e2e8f0;
						border-radius: 7px;
						padding: 2px;
					}
					.sd2-toggle-btn {
						appearance: none;
						border: 0;
						background: transparent;
						padding: 4px 11px;
						font-size: 11.5px;
						font-weight: 600;
						color: #64748b;
						border-radius: 5px;
						cursor: pointer;
					}
					.sd2-toggle-btn.active {
						background: #ffffff;
						color: #0f172a;
						box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
					}
					.sd2-table-wrap {
						overflow-x: auto;
						border: 1px solid var(--border-color, #e2e8f0);
						border-radius: 8px;
					}
					.sd2-table {
						width: 100%;
						border-collapse: separate;
						border-spacing: 0;
						font-size: 12.5px;
					}
					.sd2-table thead th {
						background: #f8fafc;
						color: #475569;
						font-size: 11px;
						font-weight: 700;
						text-transform: uppercase;
						letter-spacing: 0.4px;
						padding: 10px 12px;
						border-bottom: 1px solid #e2e8f0;
						white-space: nowrap;
					}
					.sd2-table tbody tr {
						cursor: pointer;
						transition: background 0.12s ease;
					}
					.sd2-table tbody tr:hover {
						background: #f8fafc;
					}
					.sd2-table tbody td {
						padding: 10px 12px;
						border-bottom: 1px solid #f1f5f9;
						color: #1e293b;
						vertical-align: middle;
					}
					.sd2-table tfoot td {
						background: #f8fafc;
						padding: 10px 12px;
						font-weight: 700;
						border-top: 2px solid #cbd5e1;
						color: #0f172a;
					}
					.sd2-slab-sub {
						display: inline-block;
						margin-left: 6px;
						padding: 1px 6px;
						border-radius: 4px;
						background: #f1f5f9;
						color: #475569;
						font-size: 10.5px;
						font-weight: 600;
					}
					.sd2-share-bar {
						display: inline-block;
						width: 58px;
						height: 6px;
						background: #e2e8f0;
						vertical-align: middle;
						margin-right: 6px;
					}
					.sd2-share-fill {
						display: block;
						height: 100%;
						background: #3b82f6;
					}
					.sd2-note {
						margin-top: 8px;
						font-size: 11px;
						color: #64748b;
					}
				</style>

				<div class="sd2-head">
					<div>
						<h2 class="sd2-title">${__('Realisation & Sales Analytics')}</h2>
						<p class="sd2-sub">${__('Unit realisation, operational contribution margin, break-even volume, discount leakage, district sales, and buyer value brackets.')}</p>
					</div>
					<div class="sd2-filter-box">
						<span class="sd2-filter-label">${__('Period')}:</span>
						<select id="sd2-period-filter" class="form-control form-control-sm" style="width: 195px; height: 30px; font-size: 12px;">
							<option value="ALL">${__('All Time (All Cycles)')}</option>
						</select>
					</div>
				</div>

				<div id="sd2-kpi-section" class="sd2-kpi-grid">
					<div class="sd2-kpi-card" style="grid-column: 1 / -1;">
						<div class="text-muted" style="font-size: 12px;">${__('Loading sales metrics...')}</div>
					</div>
				</div>
				<div class="sd2-note" id="sd2-cost-note" style="margin-top: 8px;"></div>

				<div class="sd2-charts-grid">
					<div class="sd2-panel">
						<div class="sd2-panel-head">
							<div>
								<span class="sd2-panel-title">${__('Qty Sold by Shrimp Batch')}</span>
								<span class="sd2-panel-sub">${__('(Posting Date → Batch Window)')}</span>
							</div>
							<span class="sd2-badge" id="sd2-bar-badge">--</span>
						</div>
						<div id="sd2-batch-bar-chart" style="width: 100%; height: 380px;">
							<div class="text-muted text-center" style="padding-top: 160px; font-size: 12.5px;">
								<i class="fa fa-spinner fa-spin"></i> ${__('Loading Shrimp Batch sales...')}
							</div>
						</div>
					</div>

					<div class="sd2-panel">
						<div class="sd2-panel-head">
							<div>
								<span class="sd2-panel-title">${__('Total Sale Amount by District')}</span>
								<span class="sd2-panel-sub">${__('(INR Lakhs · Revenue Districts)')}</span>
							</div>
							<span class="sd2-badge" id="sd2-district-badge">--</span>
						</div>
						<div id="sd2-district-chart" style="width: 100%; height: 380px;">
							<div class="text-muted text-center" style="padding-top: 160px; font-size: 12.5px;">
								<i class="fa fa-spinner fa-spin"></i> ${__('Loading district chart...')}
							</div>
						</div>
					</div>
				</div>

				<div class="sd2-panel">
					<div class="sd2-panel-head">
						<div>
							<span class="sd2-panel-title">${__('Sales Amount Slab Report')}</span>
							<span class="sd2-panel-sub" id="sd2-slab-subtitle">${__('(Click a slab row to inspect buyers)')}</span>
						</div>
						<div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
							<div class="sd2-toggle-group">
								<button type="button" class="sd2-toggle-btn active" data-mode="by_customer">${__('By Customer Spend')}</button>
								<button type="button" class="sd2-toggle-btn" data-mode="by_invoice">${__('By Invoice Value')}</button>
							</div>
							<span class="sd2-badge" id="sd2-slab-badge" style="background: #ecfdf5; color: #047857;">--</span>
						</div>
					</div>

					<div class="sd2-table-wrap">
						<table class="sd2-table">
							<thead>
								<tr>
									<th>${__('Sales Amount Slab')}</th>
									<th style="text-align: right;">${__('Customer Count')}</th>
									<th style="text-align: right;">${__('Invoices')}</th>
									<th style="text-align: right;">${__('Qty Sold')}</th>
									<th style="text-align: right;">${__('Sales Amount')}</th>
									<th style="text-align: right;">${__('Avg Rate (per 1,000)')}</th>
									<th style="text-align: right;">${__('Revenue Share')}</th>
								</tr>
							</thead>
							<tbody id="sd2-slab-tbody">
								<tr><td colspan="7" class="text-muted text-center" style="padding: 20px;">${__('Loading slab breakdown...')}</td></tr>
							</tbody>
							<tfoot id="sd2-slab-tfoot" style="display: none;">
								<tr>
									<td>${__('Total')}</td>
									<td style="text-align: right;" id="sd2-ft-cust">0</td>
									<td style="text-align: right;" id="sd2-ft-inv">0</td>
									<td style="text-align: right;" id="sd2-ft-qty">0</td>
									<td style="text-align: right;" id="sd2-ft-amt">₹0.00</td>
									<td style="text-align: right;" id="sd2-ft-rate">₹0.00</td>
									<td style="text-align: right;">100.0%</td>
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

		this.$root.on('change', '#sd2-period-filter', function () {
			me.selectedPeriod = $(this).val() || 'ALL';
			me.load_data();
		});

		this.$root.on('click', '.sd2-toggle-btn', function () {
			let mode = $(this).data('mode');
			if (!mode || mode === me.slabMode) return;
			me.slabMode = mode;
			me.$root.find('.sd2-toggle-btn').removeClass('active');
			$(this).addClass('active');
			if (me.data) {
				me.render_slab_table(me.data.slabs);
			}
		});

		this.$root.on('click', '#sd2-slab-tbody tr[data-slab-idx]', function () {
			let idx = parseInt($(this).attr('data-slab-idx'), 10);
			if (isNaN(idx) || !me.data || !me.data.slabs) return;
			let rows = me.data.slabs[me.slabMode] || [];
			if (rows[idx]) {
				me.open_slab_drilldown(rows[idx]);
			}
		});
	}

	setup_resize_listener() {
		let me = this;
		$(window).off('resize.sales_dashboard2').on('resize.sales_dashboard2', function () {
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
		frappe.call({
			method: 'deenaj_dashboard.deenaj_dashboard.page.sales_dashboard2.sales_dashboard2.get_sales_dashboard2_data',
			args: { period: me.selectedPeriod },
			callback: function (r) {
				if (r.message && r.message.success) {
					me.data = r.message;
					me.sync_period_options(r.message.period_options || [], r.message.period);
					me.render_kpis(r.message.kpis || {}, r.message.period || {});
					me.ensure_echarts(() => {
						me.render_batch_chart(r.message.cycles || []);
						me.render_district_chart(r.message.districts || {});
					});
					me.render_slab_table(r.message.slabs || {});
				} else {
					let err = (r.message && r.message.error) || __('Failed to load sales analytics data.');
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
		let $sel = this.$root.find('#sd2-period-filter');
		$sel.html(html);
		if (selected && selected.value) {
			$sel.val(selected.value);
			this.selectedPeriod = selected.value;
		}
	}

	render_error(msg) {
		let safe = frappe.utils.escape_html(msg);
		this.$root.find('#sd2-kpi-section').html(
			`<div class="sd2-kpi-card" style="grid-column: 1 / -1;"><div class="text-danger" style="font-size: 12px;">${safe}</div></div>`
		);
		this.$root.find('#sd2-batch-bar-chart').html(
			`<div class="text-danger text-center" style="padding-top: 160px; font-size: 12.5px;">${safe}</div>`
		);
		this.$root.find('#sd2-district-chart').html(
			`<div class="text-danger text-center" style="padding-top: 160px; font-size: 12.5px;">${safe}</div>`
		);
		this.$root.find('#sd2-slab-tbody').html(
			`<tr><td colspan="7" class="text-danger text-center" style="padding: 20px;">${safe}</td></tr>`
		);
		this.$root.find('#sd2-slab-tfoot').hide();
	}

	render_kpis(k, period) {
		let esc = frappe.utils.escape_html;
		let avgReal = parseFloat(k.avg_realisation_per_1k || 0);
		let listRate = parseFloat(k.list_rate_per_1k || 0);
		let realPl = parseFloat(k.avg_realisation_per_pl || 0);
		let contrib1k = parseFloat(k.contribution_per_1k || 0);
		let contribPct = parseFloat(k.contribution_pct || 0);
		let var1k = parseFloat(k.var_cost_per_1k || 0);
		let bepM = k.breakeven_volume_millions;
		let soldM = parseFloat(k.total_qty_millions || 0);
		let cov = k.breakeven_coverage;
		let discPct = parseFloat(k.discount_leakage_pct || 0);
		let discAmt = parseFloat(k.discount_leakage_amount || 0);

		let cards = [
			{
				label: __('AVERAGE REALISATION'),
				value: `₹${avgReal.toFixed(2)}`,
				unit: __('per 1,000'),
				accent: '#3b82f6',
				delta: `${__('List')} ₹${listRate.toFixed(2)} · ₹${realPl.toFixed(3)} / PL`,
				deltaClass: avgReal + 0.01 < listRate ? 'warn' : 'up',
				tooltip: `${__('Sales')}: ${this.format_exact_inr(k.total_sales_amount)} · ${soldM.toFixed(2)} M PL (${k.invoice_count || 0} ${__('invoices')})`
			},
			{
				label: __('CONTRIBUTION'),
				value: `₹${contrib1k.toFixed(2)}`,
				unit: `${__('per 1,000')} / ${contribPct.toFixed(1)}%`,
				accent: '#10b981',
				delta: `${__('Var. cost')} ₹${var1k.toFixed(2)} / 1k · ${__('Total')} ${this.format_compact_inr(k.total_contribution)}`,
				deltaClass: contrib1k > 0 ? 'up' : 'down',
				tooltip: `${__('Net Sales')} ${this.format_compact_inr(k.total_sales_amount)} − ${__('Variable Inputs')} ${this.format_compact_inr(k.variable_cost)}`
			},
			{
				label: __('BREAK-EVEN VOLUME'),
				value: bepM !== null && bepM !== undefined ? `${bepM.toFixed(2)}` : 'N/A',
				unit: bepM !== null && bepM !== undefined ? __('M PL') : '',
				accent: '#f59e0b',
				delta: cov
					? `${__('Sold')} ${soldM.toFixed(2)} M (${cov.toFixed(2)}x) · ${__('Fixed')} ${this.format_compact_inr(k.fixed_cost)}`
					: `${__('Sold')} ${soldM.toFixed(2)} M · ${__('Fixed')} ${this.format_compact_inr(k.fixed_cost)}`,
				deltaClass: (bepM !== null && soldM >= bepM) ? 'up' : 'down',
				tooltip: `${__('Fixed Pool')}: ${this.format_exact_inr(k.fixed_cost)} (${__('Lease')} ${this.format_compact_inr(k.lease_cost)} + ${__('Indirect Ops')})`
			},
			{
				label: __('DISCOUNT LEAKAGE'),
				value: `${discPct.toFixed(2)}`,
				unit: __('% of list'),
				accent: '#ef4444',
				delta: `${this.format_compact_inr(discAmt)} ${__('across')} ${k.discounted_invoices_count || 0} ${__('invoices')}`,
				deltaClass: discPct > 2.0 ? 'down' : (discPct > 0 ? 'warn' : 'up'),
				tooltip: `${__('List Value')}: ${this.format_exact_inr(k.total_list_value)} vs ${__('Realised')}: ${this.format_exact_inr(k.total_sales_amount)}`
			}
		];

		let html = cards.map(c => `
			<div class="sd2-kpi-card" style="--sd2-accent: ${c.accent};" title="${esc(c.tooltip)}">
				<div class="sd2-kpi-label">${esc(c.label)}</div>
				<div class="sd2-kpi-main">
					<span class="sd2-kpi-value">${esc(c.value)}</span>
					${c.unit ? `<span class="sd2-kpi-unit">${esc(c.unit)}</span>` : ''}
				</div>
				<div class="sd2-kpi-delta ${c.deltaClass}">${esc(c.delta)}</div>
			</div>
		`).join('');

		this.$root.find('#sd2-kpi-section').html(html);

		this.$root.find('#sd2-cost-note').text(
			`${__('Cost basis')}: ${__('Operational inputs (Purchase direct inputs ex-Lease + Direct GL)')} = ${this.format_compact_inr(k.variable_cost)} (₹${var1k.toFixed(2)}/1k); ${__('Fixed overheads (Hatchery Lease + Salaries/Indirect)')} = ${this.format_compact_inr(k.fixed_cost)} · ${period.label || ''}`
		);
	}

	render_batch_chart(cycles) {
		let dom = document.getElementById('sd2-batch-bar-chart');
		if (!dom) return;

		if (this.charts.batch) {
			this.charts.batch.dispose();
			this.charts.batch = null;
		}

		let running = cycles.find(c => c.status === 'Running' || c.is_latest);
		this.$root.find('#sd2-bar-badge').text(
			running ? `${cycles.length} Cycles · ${running.id} Running` : `${cycles.length} Cycles`
		);

		if (!cycles.length) {
			$(dom).html(`<div class="text-muted text-center" style="padding-top: 160px; font-size: 12px;">${__('No Shrimp Batch data found.')}</div>`);
			return;
		}

		let me = this;
		let chart = echarts.init(dom);
		this.charts.batch = chart;

		let labels = cycles.map(c => c.id);
		let seriesData = cycles.map(c => {
			let isRunning = c.status === 'Running' || c.is_latest;
			return {
				value: c.total_qty || 0,
				cycle: c,
				itemStyle: {
					color: isRunning ? '#3b82f6' : '#10b981',
					borderRadius: 0
				}
			};
		});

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
					let c = (p && p.data && p.data.cycle) || {};
					let esc = frappe.utils.escape_html;
					let isRunning = c.status === 'Running' || c.is_latest;
					let statusBadge = isRunning
						? '<span style="background: #dbeafe; color: #1d4ed8; font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px;">Running</span>'
						: '<span style="background: #dcfce7; color: #15803d; font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px;">Completed</span>';

					let cycleWin = `${esc(c.start_date || '')} → ${esc(c.is_latest ? 'Present' : (c.end_date || ''))}`;
					let postingWin = c.first_sale_date
						? `${esc(c.first_sale_date)} → ${esc(c.last_sale_date)} (Day ${c.min_day_from_start}–${c.max_day_from_start})`
						: __('No invoices in cycle');

					return `
						<div style="display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-bottom: 6px; padding-bottom: 5px; border-bottom: 1px solid #f1f5f9;">
							<span style="font-weight: 700; font-size: 13px; color: #0f172a;">${esc(c.id || '')}</span>
							${statusBadge}
						</div>
						<div style="font-size: 11px; color: #64748b; margin-bottom: 3px;">
							${__('Cycle')}: <b>${cycleWin}</b>
						</div>
						<div style="font-size: 11px; color: #64748b; margin-bottom: 7px;">
							${__('Sales Posting')}: <b>${postingWin}</b>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Qty Sold')}:</span>
							<span style="font-weight: 700; color: #2563eb;">${(c.total_qty || 0).toLocaleString('en-IN')} ${esc(c.uom || 'Nos')}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Sales Amount')}:</span>
							<span style="font-weight: 700; color: #059669;">${esc(me.format_exact_inr(c.sales_amount || 0))}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px;">
							<span style="color: #64748b; font-size: 11px;">${__('Invoices / Customers')}:</span>
							<span style="font-weight: 600;">${c.invoice_count || 0} / ${c.customer_count || 0}</span>
						</div>
					`;
				}
			},
			grid: {
				left: '3%',
				right: '3%',
				top: '12%',
				bottom: '8%',
				containLabel: true
			},
			xAxis: {
				type: 'category',
				data: labels,
				axisLine: { lineStyle: { color: '#cbd5e1' } },
				axisTick: { show: false },
				axisLabel: { color: '#334155', fontSize: 11.5, fontWeight: 600 }
			},
			yAxis: {
				type: 'value',
				min: 0,
				axisLine: { show: false },
				splitLine: { lineStyle: { color: '#f1f5f9', type: 'dashed' } },
				axisLabel: {
					color: '#64748b',
					fontSize: 11,
					formatter: function (val) {
						if (val === 0) return '0';
						if (val >= 10000000) return (val / 10000000).toFixed(1) + ' Cr';
						if (val >= 100000) return (val / 100000).toFixed(0) + ' L';
						return val.toLocaleString('en-IN');
					}
				}
			},
			series: [{
				name: __('Qty Sold'),
				type: 'bar',
				barMaxWidth: 46,
				label: {
					show: true,
					position: 'top',
					color: '#334155',
					fontSize: 10.5,
					fontWeight: 600,
					formatter: function (p) {
						let v = parseFloat(p.value || 0);
						if (v === 0) return '0';
						if (v >= 10000000) return (v / 10000000).toFixed(2) + ' Cr';
						if (v >= 100000) return (v / 100000).toFixed(1) + ' L';
						return v.toLocaleString('en-IN');
					}
				},
				data: seriesData
			}]
		}, true);
	}

	render_district_chart(districts) {
		let dom = document.getElementById('sd2-district-chart');
		if (!dom) return;

		if (this.charts.district) {
			this.charts.district.dispose();
			this.charts.district = null;
		}

		let rows = (districts && districts.rows) || [];
		let total = (districts && districts.total_sales_amount) || 0;
		let distCount = (districts && districts.district_count) || 0;

		this.$root.find('#sd2-district-badge').text(
			`${distCount} ${__('Districts')} · ${this.format_compact_inr(total)}`
		);

		if (!rows.length || total <= 0) {
			$(dom).html(`<div class="text-muted text-center" style="padding-top: 160px; font-size: 12px;">${__('No district sales found for the selected period.')}</div>`);
			return;
		}

		let me = this;
		let chart = echarts.init(dom);
		this.charts.district = chart;

		let labels = rows.map(r => r.district);
		let seriesData = rows.map(r => ({
			value: r.sales_lakhs || 0,
			row: r,
			itemStyle: {
				color: r.color || '#3b82f6',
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
					let d = (p && p.data && p.data.row) || {};
					let esc = frappe.utils.escape_html;
					let townsHtml = (d.towns && d.towns.length)
						? `<div style="margin-top: 6px; padding-top: 5px; border-top: 1px solid #f1f5f9; font-size: 10.5px; color: #64748b; max-width: 260px; white-space: normal;">
							${__('Locations')}: <b>${esc(d.towns.join(', '))}</b>
						   </div>`
						: '';

					return `
						<div style="font-weight: 700; color: #0f172a; margin-bottom: 6px; padding-bottom: 4px; border-bottom: 1px solid #f1f5f9;">
							${esc(d.district || '')}
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Total Sales')}:</span>
							<span style="font-weight: 700; color: #2563eb;">${esc(me.format_exact_inr(d.sales_amount || 0))}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Share of Sales')}:</span>
							<span style="font-weight: 600;">${(d.share_pct || 0).toFixed(1)}%</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Qty Sold')}:</span>
							<span style="font-weight: 600;">${(d.qty_millions || 0).toFixed(2)} M PL</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Avg Rate')}:</span>
							<span style="font-weight: 600;">₹${(d.avg_rate_per_1k || 0).toFixed(2)} / 1,000</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px;">
							<span style="color: #64748b; font-size: 11px;">${__('Customers / Invoices')}:</span>
							<span style="font-weight: 600;">${d.customer_count || 0} / ${d.invoice_count || 0}</span>
						</div>
						${townsHtml}
					`;
				}
			},
			grid: {
				left: '2%',
				right: '20%',
				top: '4%',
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
					fontSize: 12,
					fontWeight: 600,
					width: 150,
					overflow: 'truncate'
				}
			},
			series: [{
				name: __('Sales Amount (₹ L)'),
				type: 'bar',
				barMaxWidth: 24,
				showBackground: true,
				backgroundStyle: { color: '#f8fafc' },
				label: {
					show: true,
					position: 'right',
					color: '#334155',
					fontSize: 11,
					fontWeight: 600,
					formatter: function (p) {
						let d = (p.data && p.data.row) || {};
						return `₹${(d.sales_lakhs || 0).toFixed(2)} L (${(d.share_pct || 0).toFixed(1)}%)`;
					}
				},
				data: seriesData
			}]
		}, true);
	}

	render_slab_table(slabs) {
		let esc = frappe.utils.escape_html;
		let rows = (slabs && slabs[this.slabMode]) || [];
		let $tbody = this.$root.find('#sd2-slab-tbody');
		let $tfoot = this.$root.find('#sd2-slab-tfoot');

		let isCustomerMode = this.slabMode === 'by_customer';
		this.$root.find('#sd2-slab-subtitle').text(
			isCustomerMode
				? __('(Grouped by Customer Total Sales · Click any slab to inspect customers)')
				: __('(Grouped by Individual Sales Invoice Value · Click any slab to inspect invoices)')
		);

		this.$root.find('#sd2-slab-badge').text(
			`${slabs.total_customers || 0} ${__('Customers')} · ${slabs.total_invoices || 0} ${__('Invoices')}`
		);

		if (!rows.length) {
			$tbody.html(`<tr><td colspan="7" class="text-muted text-center" style="padding: 20px;">${__('No sales records found.')}</td></tr>`);
			$tfoot.hide();
			return;
		}

		let html = rows.map((r, idx) => {
			let qtyM = ((r.total_qty || 0) / 1000000).toFixed(2);
			let custDisplay = isCustomerMode
				? `<b>${r.customer_count || 0}</b> <span style="font-size: 11px; color: #64748b;">(${(r.customer_share_pct || 0).toFixed(1)}%)</span>`
				: `<b>${r.customer_count || 0}</b>`;
			return `
				<tr data-slab-idx="${idx}" title="${__('Click to view breakdown for')} ${esc(r.label)}">
					<td>
						<span style="font-weight: 700; color: #0f172a;">${esc(r.label)}</span>
						<span class="sd2-slab-sub">${esc(r.sub_label)}</span>
					</td>
					<td style="text-align: right;">${custDisplay}</td>
					<td style="text-align: right; color: #475569;">${r.invoice_count || 0}</td>
					<td style="text-align: right; font-weight: 600;">${qtyM} M <span style="font-size: 10.5px; color: #64748b;">(${(r.total_qty || 0).toLocaleString('en-IN')})</span></td>
					<td style="text-align: right; font-weight: 700; color: #059669;">${esc(this.format_exact_inr(r.sales_amount || 0))}</td>
					<td style="text-align: right;">
						<span style="font-weight: 700; color: #2563eb;">₹${(r.rate_per_1000 || 0).toFixed(2)}</span>
						<span style="font-size: 10.5px; color: #64748b; display: block;">₹${(r.rate_per_pl || 0).toFixed(4)} / PL</span>
					</td>
					<td style="text-align: right; white-space: nowrap;">
						<span class="sd2-share-bar"><span class="sd2-share-fill" style="width: ${Math.min(100, r.sales_share_pct || 0)}%;"></span></span>
						<span style="font-weight: 600;">${(r.sales_share_pct || 0).toFixed(1)}%</span>
					</td>
				</tr>
			`;
		}).join('');

		$tbody.html(html);

		let totQtyM = ((slabs.total_qty || 0) / 1000000).toFixed(2);
		this.$root.find('#sd2-ft-cust').text(`${slabs.total_customers || 0} ${__('unique')}`);
		this.$root.find('#sd2-ft-inv').text(`${slabs.total_invoices || 0}`);
		this.$root.find('#sd2-ft-qty').text(`${totQtyM} M PL`);
		this.$root.find('#sd2-ft-amt').text(this.format_exact_inr(slabs.total_sales_amount || 0));
		this.$root.find('#sd2-ft-rate').text(`₹${(slabs.overall_rate_per_1k || 0).toFixed(2)} / 1k`);
		$tfoot.show();
	}

	open_slab_drilldown(slab) {
		let esc = frappe.utils.escape_html;
		let details = slab.details || [];
		let isCustomerMode = this.slabMode === 'by_customer';
		let title = isCustomerMode
			? `${__('Customers in Slab')}: ${slab.label} (${slab.sub_label})`
			: `${__('Invoices in Slab')}: ${slab.label} (${slab.sub_label})`;

		let rowsHtml = details.map((d, i) => {
			if (isCustomerMode) {
				let custUrl = `/app/customer/${encodeURIComponent(d.customer)}`;
				return `
					<tr>
						<td style="text-align: center; color: #64748b;">${i + 1}</td>
						<td><a href="${custUrl}" target="_blank" style="font-weight: 600;">${esc(d.customer_name || d.customer)}</a></td>
						<td>${esc(d.district || '—')}</td>
						<td style="text-align: right;">${d.invoice_count || 0}</td>
						<td style="text-align: right;">${(d.total_qty || 0).toLocaleString('en-IN')}</td>
						<td style="text-align: right; font-weight: 700;">${esc(this.format_exact_inr(d.sales_amount || 0))}</td>
						<td style="text-align: right;">₹${(d.rate_per_1000 || 0).toFixed(2)}</td>
					</tr>
				`;
			}
			let invUrl = `/app/sales-invoice/${encodeURIComponent(d.id)}`;
			return `
				<tr>
					<td style="text-align: center; color: #64748b;">${i + 1}</td>
					<td><a href="${invUrl}" target="_blank" style="font-weight: 600;">${esc(d.id)}</a></td>
					<td>${esc(d.posting_date || '')}</td>
					<td>${esc(d.customer_name || d.customer)}</td>
					<td>${esc(d.district || '—')}</td>
					<td style="text-align: right;">${(d.total_qty || 0).toLocaleString('en-IN')}</td>
					<td style="text-align: right; font-weight: 700;">${esc(this.format_exact_inr(d.sales_amount || 0))}</td>
					<td style="text-align: right;">₹${(d.rate_per_1000 || 0).toFixed(2)}</td>
				</tr>
			`;
		}).join('');

		let headHtml = isCustomerMode
			? `<tr><th style="text-align:center;">#</th><th>${__('Customer')}</th><th>${__('District')}</th><th style="text-align:right;">${__('Invoices')}</th><th style="text-align:right;">${__('Qty')}</th><th style="text-align:right;">${__('Sales Amount')}</th><th style="text-align:right;">${__('Rate / 1k')}</th></tr>`
			: `<tr><th style="text-align:center;">#</th><th>${__('Invoice')}</th><th>${__('Date')}</th><th>${__('Customer')}</th><th>${__('District')}</th><th style="text-align:right;">${__('Qty')}</th><th style="text-align:right;">${__('Sales Amount')}</th><th style="text-align:right;">${__('Rate / 1k')}</th></tr>`;

		let bodyHtml = details.length
			? `<div style="max-height: 440px; overflow: auto; border: 1px solid #e2e8f0; border-radius: 8px;">
				<table class="sd2-table" style="margin: 0;">
					<thead>${headHtml}</thead>
					<tbody>${rowsHtml}</tbody>
				</table>
			   </div>`
			: `<div class="text-muted text-center" style="padding: 24px;">${__('No records in this slab.')}</div>`;

		let dlg = new frappe.ui.Dialog({
			title: title,
			size: 'large',
			fields: [{ fieldtype: 'HTML', fieldname: 'content', options: bodyHtml }],
			primary_action_label: __('Close'),
			primary_action: () => dlg.hide()
		});
		dlg.show();
	}

	format_compact_inr(val) {
		let num = parseFloat(val) || 0;
		let abs = Math.abs(num);
		let sign = num < 0 ? '-' : '';
		if (abs >= 10000000) {
			return `${sign}₹${(abs / 10000000).toFixed(2)} Cr`;
		} else if (abs >= 100000) {
			return `${sign}₹${(abs / 100000).toFixed(2)} L`;
		}
		return `${sign}₹${abs.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
	}

	format_exact_inr(val) {
		let num = parseFloat(val) || 0;
		let abs = Math.abs(num);
		let sign = num < 0 ? '-' : '';
		return `${sign}₹ ${abs.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
	}
}
