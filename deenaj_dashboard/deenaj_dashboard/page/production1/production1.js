frappe.pages['production1'].on_page_load = function (wrapper) {
	var page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __('Sales & Customers'),
		single_column: true
	});

	wrapper.production1_dashboard = new ProductionSalesDashboard(page);
};

frappe.pages['production1'].on_page_show = function (wrapper) {
	if (wrapper && wrapper.production1_dashboard) {
		if (!wrapper.production1_dashboard._firstShowSkipped) {
			wrapper.production1_dashboard._firstShowSkipped = true;
			return;
		}
		wrapper.production1_dashboard.load_data();
	}
};

class ProductionSalesDashboard {
	constructor(page) {
		this.page = page;
		this.$root = $(page.main);
		this.charts = {};
		this.data = null;
		this.selectedCycle = null;
		this.districtMode = null;
		this.reportTab = 'buckets';
		this.bucketFilter = null;
		this.searchQuery = '';
		this._firstShowSkipped = false;

		this.page.set_secondary_action(__('Refresh'), () => this.load_data(), 'refresh');

		this.setup_layout();
		this.bind_events();
		this.setup_resize_listener();
		this.load_data();
	}

	setup_layout() {
		this.$root.html(`
			<div class="p1-wrap">
				<style>
					.p1-wrap {
						padding: 18px 22px 30px;
					}
					.p1-head {
						display: flex;
						flex-wrap: wrap;
						align-items: flex-end;
						justify-content: space-between;
						gap: 12px;
						margin-bottom: 18px;
					}
					.p1-title {
						font-size: 22px;
						font-weight: 700;
						color: var(--text-color, #0f172a);
						margin: 0;
						line-height: 1.25;
					}
					.p1-sub {
						font-size: 13px;
						color: var(--text-muted, #64748b);
						margin: 4px 0 0;
						max-width: 78ch;
					}
					.p1-filter-box {
						display: flex;
						align-items: center;
						gap: 8px;
					}
					.p1-filter-label {
						font-size: 11px;
						font-weight: 700;
						text-transform: uppercase;
						letter-spacing: 0.4px;
						color: var(--text-muted, #64748b);
						white-space: nowrap;
					}
					.p1-kpi-grid {
						display: grid;
						grid-template-columns: repeat(4, minmax(0, 1fr));
						gap: 14px;
					}
					@media (max-width: 1150px) {
						.p1-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
					}
					@media (max-width: 640px) {
						.p1-kpi-grid { grid-template-columns: 1fr; }
					}
					.p1-kpi-card {
						background: var(--card-bg, #ffffff);
						border: 1px solid var(--border-color, #e2e8f0);
						border-top: 3px solid var(--p1-accent, #0d9488);
						border-radius: 10px;
						padding: 14px 16px;
						box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
						transition: box-shadow 0.15s ease, transform 0.15s ease;
					}
					.p1-kpi-card:hover {
						box-shadow: 0 6px 16px rgba(15, 23, 42, 0.07);
						transform: translateY(-1px);
					}
					.p1-kpi-label {
						font-size: 11px;
						font-weight: 700;
						text-transform: uppercase;
						letter-spacing: 0.6px;
						color: var(--text-muted, #64748b);
						margin-bottom: 8px;
					}
					.p1-kpi-main {
						display: flex;
						align-items: baseline;
						flex-wrap: wrap;
						gap: 5px;
						margin-bottom: 6px;
					}
					.p1-kpi-value {
						font-size: 26px;
						font-weight: 700;
						line-height: 1.1;
						color: var(--text-color, #0f172a);
					}
					.p1-kpi-unit {
						font-size: 12.5px;
						font-weight: 500;
						color: var(--text-muted, #64748b);
					}
					.p1-kpi-delta {
						font-size: 11.5px;
						font-weight: 500;
						color: var(--text-muted, #64748b);
						white-space: nowrap;
						overflow: hidden;
						text-overflow: ellipsis;
					}
					.p1-kpi-delta.up { color: #15803d; }
					.p1-kpi-delta.down { color: #dc2626; }
					.p1-kpi-delta.warn { color: #b45309; }
					.p1-charts-grid {
						display: grid;
						grid-template-columns: repeat(2, minmax(0, 1fr));
						gap: 14px;
						margin-top: 16px;
					}
					@media (max-width: 960px) {
						.p1-charts-grid { grid-template-columns: 1fr; }
					}
					.p1-panel {
						background: var(--card-bg, #ffffff);
						border: 1px solid var(--border-color, #e2e8f0);
						border-radius: 10px;
						padding: 16px 18px;
						box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
					}
					.p1-alerts-row {
						display: grid;
						grid-template-columns: repeat(3, minmax(0, 1fr));
						gap: 10px;
						margin-top: 14px;
						margin-bottom: 14px;
					}
					@media (max-width: 960px) {
						.p1-alerts-row { grid-template-columns: 1fr; }
					}
					.p1-alert-card {
						display: flex;
						align-items: flex-start;
						gap: 8px;
						padding: 10px 12px;
						border-radius: 8px;
						border: 1px solid #e2e8f0;
						font-size: 12px;
						line-height: 1.4;
						background: #ffffff;
					}
					.p1-alert-card.bad { background: #fef2f2; border-color: #fecaca; color: #991b1b; }
					.p1-alert-card.warn { background: #fffbeb; border-color: #fde68a; color: #92400e; }
					.p1-alert-card.ok { background: #f0fdf4; border-color: #bbf7d0; color: #166534; }
					.p1-alert-card.info { background: #f0f9ff; border-color: #bae6fd; color: #075985; }
					.p1-panel-head {
						display: flex;
						flex-wrap: wrap;
						align-items: center;
						justify-content: space-between;
						gap: 8px;
						margin-bottom: 12px;
					}
					.p1-panel-title {
						font-size: 13.5px;
						font-weight: 700;
						color: var(--text-color, #0f172a);
					}
					.p1-panel-sub {
						font-size: 11.5px;
						color: var(--text-muted, #64748b);
						margin-left: 6px;
					}
					.p1-badge {
						display: inline-block;
						padding: 3px 9px;
						border-radius: 6px;
						font-size: 11px;
						font-weight: 600;
						background: #eff6ff;
						color: #1d4ed8;
					}
					.p1-toolbar {
						display: flex;
						flex-wrap: wrap;
						align-items: center;
						gap: 8px;
					}
					.p1-toggle-group {
						display: inline-flex;
						background: #f1f5f9;
						border: 1px solid #e2e8f0;
						border-radius: 7px;
						padding: 2px;
					}
					.p1-toggle-btn {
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
					.p1-toggle-btn.active {
						background: #ffffff;
						color: #0f172a;
						box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
					}
					.p1-table-wrap {
						max-height: 440px;
						overflow-y: auto;
						overflow-x: auto;
						border: 1px solid var(--border-color, #e2e8f0);
						border-radius: 8px;
					}
					.p1-table {
						width: 100%;
						border-collapse: separate;
						border-spacing: 0;
						font-size: 12.5px;
					}
					.p1-table thead th {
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
					.p1-table tbody td {
						padding: 9px 12px;
						border-bottom: 1px solid #f1f5f9;
						color: #1e293b;
						vertical-align: middle;
					}
					.p1-table tbody tr:hover {
						background: #f8fafc;
					}
					.p1-table tbody tr.p1-clickable {
						cursor: pointer;
					}
					.p1-table tfoot td {
						position: sticky;
						bottom: 0;
						z-index: 2;
						background: #f8fafc;
						padding: 9px 12px;
						font-weight: 700;
						border-top: 2px solid #cbd5e1;
						color: #0f172a;
					}
					.p1-status-pill {
						display: inline-block;
						padding: 2px 9px;
						border-radius: 999px;
						font-size: 11px;
						font-weight: 600;
						white-space: nowrap;
					}
					.p1-chip-clear {
						display: inline-flex;
						align-items: center;
						gap: 4px;
						padding: 3px 9px;
						border-radius: 6px;
						border: 1px solid #cbd5e1;
						background: #ffffff;
						color: #334155;
						font-size: 11px;
						font-weight: 600;
						cursor: pointer;
					}
				</style>

				<div class="p1-head">
					<div>
						<h2 class="p1-title">${__('Sales & Customers')}</h2>
						<p class="p1-sub">${__('Bookings against ready PL9+ tank stock, advance & dispatch collections, and receivable ageing to guide which farmer loads next.')}</p>
					</div>
					<div class="p1-filter-box">
						<span class="p1-filter-label">${__('Shrimp Cycle')}:</span>
						<select id="p1-cycle-filter" class="form-control form-control-sm" style="width: 215px; height: 30px; font-size: 12px;">
							<option value="">${__('Loading...')}</option>
						</select>
					</div>
				</div>

				<div id="p1-kpi-section" class="p1-kpi-grid">
					<div class="p1-kpi-card" style="grid-column: 1 / -1;">
						<div class="text-muted" style="font-size: 12px;">${__('Loading Sales & Customers KPIs...')}</div>
					</div>
				</div>

				<div class="p1-charts-grid">
					<div class="p1-panel">
						<div class="p1-panel-head">
							<div>
								<span class="p1-panel-title">${__('Bookings by District (M PL)')}</span>
								<span class="p1-panel-sub" id="p1-dist-sub">${__('Mapped revenue districts')}</span>
							</div>
							<div class="p1-toolbar">
								<span class="p1-badge" id="p1-dist-badge">—</span>
								<div class="p1-toggle-group" id="p1-dist-toggle">
									<button type="button" class="p1-toggle-btn active" data-mode="so">${__('Bookings (SO)')}</button>
									<button type="button" class="p1-toggle-btn" data-mode="si">${__('Billed (SI)')}</button>
								</div>
							</div>
						</div>
						<div id="p1-dist-chart" style="width: 100%; height: 325px;"></div>
					</div>

					<div class="p1-panel">
						<div class="p1-panel-head">
							<div>
								<span class="p1-panel-title">${__('Booked & Billed Volume — Cycles (M PL)')}</span>
								<span class="p1-panel-sub">${__('Sales Orders vs Billed Invoices per cycle')}</span>
							</div>
							<div class="p1-toolbar">
								<span class="p1-badge" id="p1-cycle-badge">—</span>
							</div>
						</div>
						<div id="p1-cycle-chart" style="width: 100%; height: 325px;"></div>
					</div>
				</div>

				<div id="p1-alerts-row" class="p1-alerts-row" style="display: none;"></div>

				<div class="p1-panel" id="p1-report-panel">
					<div class="p1-panel-head">
						<div>
							<span class="p1-panel-title">${__('Receivable Ageing & Dispatch Control')}</span>
							<span class="p1-panel-sub" id="p1-report-sub">${__('Click any ageing bucket to drill into farmer balances')}</span>
						</div>
						<div class="p1-toolbar">
							<button type="button" id="p1-clear-bucket-btn" class="p1-chip-clear" style="display: none;"></button>
							<span class="p1-badge" id="p1-ar-badge">—</span>
							<div class="p1-toggle-group" id="p1-report-tabs">
								<button type="button" class="p1-toggle-btn active" data-tab="buckets">${__('Ageing Buckets')}</button>
								<button type="button" class="p1-toggle-btn" data-tab="farmers">${__('Farmer Overdue')}</button>
								<button type="button" class="p1-toggle-btn" data-tab="orders">${__('Open Orders')}</button>
							</div>
							<input type="text" id="p1-search-input" class="form-control form-control-sm"
								placeholder="${__('Filter farmer, district or SO...')}"
								style="width: 205px; height: 28px; font-size: 12px; display: none;">
						</div>
					</div>
					<div class="p1-table-wrap">
						<table class="p1-table">
							<thead id="p1-table-thead"></thead>
							<tbody id="p1-table-tbody">
								<tr><td colspan="7" class="text-muted text-center" style="padding: 22px;">${__('Loading receivable ageing...')}</td></tr>
							</tbody>
							<tfoot id="p1-table-tfoot" style="display: none;"></tfoot>
						</table>
					</div>
				</div>
			</div>
		`);
	}

	bind_events() {
		let me = this;

		this.$root.on('change', '#p1-cycle-filter', function () {
			me.selectedCycle = $(this).val();
			me.districtMode = null;
			me.load_data();
		});

		this.$root.on('click', '#p1-dist-toggle .p1-toggle-btn', function () {
			let mode = $(this).data('mode');
			if (!mode || mode === me.districtMode) return;
			me.districtMode = mode;
			me.$root.find('#p1-dist-toggle .p1-toggle-btn').removeClass('active');
			$(this).addClass('active');
			if (me.data) me.render_district_chart(me.data.districts || {});
		});

		this.$root.on('click', '#p1-report-tabs .p1-toggle-btn', function () {
			let tab = $(this).data('tab');
			if (!tab || tab === me.reportTab) return;
			me.reportTab = tab;
			if (tab !== 'farmers') me.bucketFilter = null;
			me.sync_report_controls();
			if (me.data) me.render_report_table();
		});

		this.$root.on('click', '#p1-clear-bucket-btn', function () {
			me.bucketFilter = null;
			me.sync_report_controls();
			if (me.data) me.render_report_table();
		});

		this.$root.on('click', 'tr[data-bucket-key]', function () {
			let key = $(this).data('bucket-key');
			let farmers = parseInt($(this).data('farmers') || 0, 10);
			if (!key || farmers <= 0) return;
			me.bucketFilter = key;
			me.reportTab = 'farmers';
			me.sync_report_controls();
			if (me.data) me.render_report_table();
		});

		this.$root.on('input', '#p1-search-input', function () {
			me.searchQuery = ($(this).val() || '').trim().toLowerCase();
			if (me.data) me.render_report_table();
		});
	}

	sync_report_controls() {
		this.$root.find('#p1-report-tabs .p1-toggle-btn').removeClass('active');
		this.$root.find(`#p1-report-tabs .p1-toggle-btn[data-tab="${this.reportTab}"]`).addClass('active');
		if (this.reportTab === 'buckets') {
			this.$root.find('#p1-search-input').hide();
		} else {
			this.$root.find('#p1-search-input').show();
		}
		if (this.bucketFilter && this.reportTab === 'farmers') {
			let labelMap = {
				'0_30': '0–30 days',
				'31_60': '31–60 days',
				'61_90': '61–90 days',
				'90_plus': 'Over 90 days'
			};
			this.$root.find('#p1-clear-bucket-btn').text(`${labelMap[this.bucketFilter] || this.bucketFilter} ✕`).show();
		} else {
			this.$root.find('#p1-clear-bucket-btn').hide();
		}
	}

	setup_resize_listener() {
		let me = this;
		this._resizeHandler = function () {
			Object.keys(me.charts).forEach(k => {
				if (me.charts[k]) me.charts[k].resize();
			});
		};
		window.addEventListener('resize', this._resizeHandler);
	}

	load_data() {
		let me = this;
		frappe.call({
			method: 'deenaj_dashboard.deenaj_dashboard.page.production1.production1.get_production_sales_data',
			args: { cycle: this.selectedCycle || '' },
			callback: function (r) {
				if (r && r.message && r.message.success) {
					me.data = r.message;
					me.sync_cycle_options(r.message.cycle_options || [], r.message.cycle || {});

					if (!me.districtMode) {
						me.districtMode = (r.message.districts && r.message.districts.default_mode) || 'so';
					}
					me.$root.find('#p1-dist-toggle .p1-toggle-btn').removeClass('active');
					me.$root.find(`#p1-dist-toggle .p1-toggle-btn[data-mode="${me.districtMode}"]`).addClass('active');

					let k = r.message.kpis || {};
					let age = r.message.ageing || {};
					let openOrdCnt = (age.open_orders || []).length;
					let farmerCnt = (age.farmers || []).length;
					me.$root.find('#p1-report-tabs .p1-toggle-btn[data-tab="farmers"]').text(`${__('Farmer Overdue')} (${farmerCnt})`);
					me.$root.find('#p1-report-tabs .p1-toggle-btn[data-tab="orders"]').text(`${__('Open Orders')} (${openOrdCnt})`);

					me.render_kpis(k, r.message.cycle || {});
					me.render_alerts(r.message.alerts || []);
					me.sync_report_controls();
					me.render_report_table();

					frappe.require('/assets/deenaj_dashboard/js/echarts.min.js', function () {
						me.render_district_chart(r.message.districts || {});
						me.render_cycle_chart(r.message.cycle_series || [], r.message.cycle || {});
					});
				} else {
					let err = (r && r.message && r.message.error) || __('Failed to load Sales & Customers dashboard.');
					me.render_error(err);
				}
			},
			error: function () {
				me.render_error(__('Unable to fetch data from server.'));
			}
		});
	}

	sync_cycle_options(options, selected) {
		if (!options.length) return;
		let html = options.map(opt =>
			`<option value="${frappe.utils.escape_html(opt.value)}">${frappe.utils.escape_html(opt.label)}</option>`
		).join('');
		let $sel = this.$root.find('#p1-cycle-filter');
		$sel.html(html);
		if (selected && selected.value) {
			$sel.val(selected.value);
			this.selectedCycle = selected.value;
		}
	}

	render_error(msg) {
		let safe = frappe.utils.escape_html(msg);
		this.$root.find('#p1-kpi-section').html(
			`<div class="p1-kpi-card" style="grid-column: 1 / -1;"><div class="text-danger" style="font-size: 12px;">${safe}</div></div>`
		);
		this.$root.find('#p1-dist-chart').html(`<div class="text-danger text-center" style="padding-top: 140px; font-size: 12px;">${safe}</div>`);
		this.$root.find('#p1-cycle-chart').html(`<div class="text-danger text-center" style="padding-top: 140px; font-size: 12px;">${safe}</div>`);
		this.$root.find('#p1-table-tbody').html(`<tr><td colspan="7" class="text-danger text-center" style="padding: 20px;">${safe}</td></tr>`);
		this.$root.find('#p1-table-tfoot').hide();
	}

	render_kpis(k, cycle) {
		let esc = frappe.utils.escape_html;
		let cTag = (cycle && cycle.short_label) || 'Cycle';

		let stockedPct = parseFloat(k.booked_pct_of_stocked || 0);
		let bookedDelta = k.booked_so_m > 0
			? `${stockedPct.toFixed(1)}% ${__('of')} ${(k.stocked_m || 0).toFixed(1)} M ${__('stocked')} · ${(k.billed_m || 0).toFixed(2)} M ${__('billed')}`
			: `${__('Billed')} ${(k.billed_m || 0).toFixed(2)} M (${__('pre-SO cycle')}) · ${(k.stocked_m || 0).toFixed(1)} M ${__('stocked')}`;

		let unbookedM = parseFloat(k.unbooked_ready_m || 0);
		let advPct = parseFloat(k.adv_spot_pct || 0);
		let policyPct = parseFloat(k.policy_adv_pct || 50);
		let ovdFarmers = parseInt(k.overdue_farmers_gt30 || 0, 10);

		let cards = [
			{
				label: `${__('BOOKED')} (${cTag.toUpperCase()})`,
				value: `${Number(k.booked_qty_m || 0).toFixed(2)}`,
				unit: __('M PL'),
				accent: '#2563eb',
				delta: bookedDelta,
				deltaClass: stockedPct >= 50 ? 'up' : '',
				tooltip: `${__('Source')}: ${k.booked_source} · ${__('SOs')}: ${k.so_count} (${(k.booked_so_m || 0).toFixed(2)} M / ${this.format_exact_inr(k.so_amount)}) · ${__('Enquiries')}: ${k.oe_count} (${(k.enquired_m || 0).toFixed(2)} M) · ${__('Billed')}: ${k.si_count} (${(k.billed_m || 0).toFixed(2)} M)`
			},
			{
				label: __('UNBOOKED STOCK (PL9+)'),
				value: `${unbookedM.toFixed(2)}`,
				unit: __('M PL'),
				accent: '#0d9488',
				delta: `${__('Ready')} ${(k.ready_pl9_plus_m || 0).toFixed(2)} M (${k.ready_pl9_plus_tanks || 0}t) − ${(k.pending_delivery_m || 0).toFixed(2)} M ${__('pending SO')}`,
				deltaClass: unbookedM > 10 ? 'warn' : 'up',
				tooltip: `${__('PL9+ Tanks')}: ${(k.ready_pl9_plus_m || 0).toFixed(2)} M (${k.ready_pl9_plus_tanks} ${__('active tanks')}) · ${__('Pipeline M2–PL8')}: ${(k.pipeline_m || 0).toFixed(2)} M · ${__('Total Live Tanks')}: ${(k.total_live_tank_m || 0).toFixed(2)} M · ${__('Pending Delivery SOs')}: ${k.pending_delivery_orders} (${(k.pending_delivery_m || 0).toFixed(2)} M)`
			},
			{
				label: __('ADVANCE & SPOT COLLECTED'),
				value: `${advPct.toFixed(1)}%`,
				unit: __('on/pre-dispatch'),
				accent: advPct >= policyPct ? '#10b981' : '#f59e0b',
				delta: `${__('Policy')} ${policyPct.toFixed(0)}% · ${__('Total collected')} ${Number(k.total_collected_pct || 0).toFixed(1)}% (${this.format_compact_inr(k.total_collected_amount)})`,
				deltaClass: advPct >= policyPct ? 'up' : 'warn',
				tooltip: `${__('Payments received on/before Invoice Date')}: ${this.format_exact_inr(k.adv_spot_amount)} · ${__('Total Collected vs Billed')}: ${this.format_exact_inr(k.total_collected_amount)} / ${this.format_exact_inr(k.billed_amount)} (${__('ERPNext SO.advance_paid = ₹0')})`
			},
			{
				label: __('OVERDUE RECEIVABLE (>30D)'),
				value: `${ovdFarmers}`,
				unit: __('farmers > 30 days'),
				accent: ovdFarmers > 0 ? '#dc2626' : '#10b981',
				delta: `${this.format_compact_inr(k.overdue_gt30_amount)} ${__('overdue')} · ${this.format_compact_inr(k.total_ar_amount)} ${__('total AR')} (${k.total_ar_farmers || 0} ${__('farmers')})`,
				deltaClass: ovdFarmers > 0 ? 'down' : 'up',
				tooltip: `${__('Open Invoices')}: ${k.open_ar_invoices} · ${__('Total AR')}: ${this.format_exact_inr(k.total_ar_amount)} · ${__('>30d Overdue')}: ${this.format_exact_inr(k.overdue_gt30_amount)}`
			}
		];

		let html = cards.map(c => `
			<div class="p1-kpi-card" style="--p1-accent: ${c.accent};" title="${esc(c.tooltip)}">
				<div class="p1-kpi-label">${esc(c.label)}</div>
				<div class="p1-kpi-main">
					<span class="p1-kpi-value">${esc(c.value)}</span>
					${c.unit ? `<span class="p1-kpi-unit">${esc(c.unit)}</span>` : ''}
				</div>
				<div class="p1-kpi-delta ${c.deltaClass}">${esc(c.delta)}</div>
			</div>
		`).join('');

		this.$root.find('#p1-kpi-section').html(html);
	}

	render_alerts(alerts) {
		let $row = this.$root.find('#p1-alerts-row');
		if (!alerts || !alerts.length) {
			$row.hide();
			return;
		}
		let esc = frappe.utils.escape_html;
		let html = alerts.map(a => `
			<div class="p1-alert-card ${esc(a.level || 'info')}">
				<span>${esc(a.text || '')}</span>
			</div>
		`).join('');
		$row.html(html).show();
	}

	render_district_chart(distData) {
		let dom = document.getElementById('p1-dist-chart');
		if (!dom) return;

		if (this.charts.dist) {
			this.charts.dist.dispose();
			this.charts.dist = null;
		}

		let mode = this.districtMode || 'so';
		let rows = (mode === 'si' ? distData.si : distData.so) || [];
		let totalM = rows.reduce((s, r) => s + (r.qty_m || 0), 0);
		let top = rows[0] ? rows[0].district : '—';

		this.$root.find('#p1-dist-sub').text(
			mode === 'so' ? __('Booked Sales Order PL across revenue districts') : __('Billed Sales Invoice PL across revenue districts')
		);
		this.$root.find('#p1-dist-badge').text(`${__('Top')}: ${top} · ${totalM.toFixed(2)} M`);

		if (!rows.length) {
			$(dom).html(`<div class="text-muted text-center" style="padding-top: 140px; font-size: 12px;">${__('No Sales Order bookings for this cycle — switch to Billed (SI).')}</div>`);
			return;
		}

		let me = this;
		let chart = echarts.init(dom);
		this.charts.dist = chart;

		let shown = [...rows].slice(0, 10).reverse();
		let labels = shown.map(r => r.district);
		let barColor = mode === 'so' ? '#2563eb' : '#0d9488';

		let barData = shown.map(r => ({
			value: r.qty_m || 0,
			raw: r,
			itemStyle: { color: barColor, borderRadius: 0 }
		}));

		let maxV = Math.max(...shown.map(r => r.qty_m || 0), 1);

		chart.setOption({
			tooltip: {
				trigger: 'axis',
				axisPointer: { type: 'shadow' },
				backgroundColor: '#ffffff',
				borderColor: '#cbd5e1',
				borderWidth: 1,
				padding: [10, 14],
				textStyle: { color: '#1e293b', fontSize: 12 },
				formatter: function (params) {
					let p = Array.isArray(params) ? params[0] : params;
					let item = p && p.data && p.data.raw ? p.data.raw : {};
					let esc = frappe.utils.escape_html;
					return `
						<div style="font-weight: 700; color: #0f172a; margin-bottom: 6px; padding-bottom: 4px; border-bottom: 1px solid #f1f5f9;">
							${esc(item.district || '')}
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Volume')}:</span>
							<span style="font-weight: 700; color: ${barColor};">${(item.qty_m || 0).toFixed(2)} M PL (${(item.share_pct || 0).toFixed(1)}%)</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Value')}:</span>
							<span style="font-weight: 600;">${esc(me.format_compact_inr(item.amount || 0))}</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px;">
							<span style="color: #64748b; font-size: 11px;">${__('Farmers / Docs')}:</span>
							<span style="font-weight: 600;">${item.customers || 0} ${__('farmers')} · ${item.orders || 0} ${mode.toUpperCase()}</span>
						</div>
					`;
				}
			},
			grid: { left: '3%', right: '11%', top: '6%', bottom: '8%', containLabel: true },
			xAxis: {
				type: 'value',
				max: Math.ceil(maxV * 1.18),
				axisLabel: { color: '#64748b', fontSize: 11, formatter: '{value} M' },
				splitLine: { lineStyle: { color: '#f1f5f9' } }
			},
			yAxis: {
				type: 'category',
				data: labels,
				axisLine: { lineStyle: { color: '#cbd5e1' } },
				axisTick: { show: false },
				axisLabel: { color: '#1e293b', fontSize: 11.5, fontWeight: 600 }
			},
			series: [
				{
					name: mode === 'so' ? __('Booked (M PL)') : __('Billed (M PL)'),
					type: 'bar',
					barMaxWidth: 22,
					data: barData,
					label: {
						show: true,
						position: 'right',
						distance: 6,
						fontSize: 11,
						fontWeight: 600,
						color: '#0f172a',
						formatter: p => `${Number(p.value || 0).toFixed(1)} M`
					}
				}
			]
		});
	}

	render_cycle_chart(series, activeCycle) {
		let dom = document.getElementById('p1-cycle-chart');
		if (!dom) return;

		if (this.charts.cycle) {
			this.charts.cycle.dispose();
			this.charts.cycle = null;
		}

		let totSO = series.reduce((s, r) => s + (r.booked_so_m || 0), 0);
		let totSI = series.reduce((s, r) => s + (r.billed_si_m || 0), 0);
		this.$root.find('#p1-cycle-badge').text(`${__('Total SO')}: ${totSO.toFixed(1)} M · ${__('SI')}: ${totSI.toFixed(1)} M`);

		if (!series.length) {
			$(dom).html(`<div class="text-muted text-center" style="padding-top: 140px; font-size: 12px;">${__('No Shrimp Batch cycle history found.')}</div>`);
			return;
		}

		let me = this;
		let chart = echarts.init(dom);
		this.charts.cycle = chart;

		let labels = series.map(r => r.cycle);
		let soVals = series.map(r => ({
			value: r.booked_so_m || 0,
			raw: r,
			itemStyle: {
				color: r.status === 'Running' ? '#2563eb' : '#60a5fa',
				borderRadius: 0
			}
		}));
		let siVals = series.map(r => ({
			value: r.billed_si_m || 0,
			raw: r,
			itemStyle: { color: '#0d9488', borderRadius: 0 }
		}));

		chart.setOption({
			tooltip: {
				trigger: 'axis',
				axisPointer: { type: 'shadow' },
				backgroundColor: '#ffffff',
				borderColor: '#cbd5e1',
				borderWidth: 1,
				padding: [10, 14],
				textStyle: { color: '#1e293b', fontSize: 12 },
				formatter: function (params) {
					let p = Array.isArray(params) ? params[0] : params;
					let r = (p && series[p.dataIndex]) || {};
					let esc = frappe.utils.escape_html;
					return `
						<div style="font-weight: 700; color: #0f172a; margin-bottom: 6px; padding-bottom: 4px; border-bottom: 1px solid #f1f5f9;">
							${esc(r.cycle || '')} (${esc(r.status || '')})
						</div>
						<div style="font-size: 11px; color: #64748b; margin-bottom: 5px;">${esc(r.window || '')}</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Booked (SO)')}:</span>
							<span style="font-weight: 700; color: #2563eb;">${(r.booked_so_m || 0).toFixed(2)} M (${r.so_cnt || 0} SOs · ${esc(me.format_compact_inr(r.booked_so_amt || 0))})</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; margin-bottom: 3px;">
							<span style="color: #64748b; font-size: 11px;">${__('Billed (SI)')}:</span>
							<span style="font-weight: 700; color: #0d9488;">${(r.billed_si_m || 0).toFixed(2)} M (${r.si_cnt || 0} SIs · ${esc(me.format_compact_inr(r.billed_si_amt || 0))})</span>
						</div>
						<div style="display: flex; justify-content: space-between; gap: 16px; padding-top: 4px; border-top: 1px solid #f1f5f9;">
							<span style="color: #64748b; font-size: 11px;">${__('Tank Stocked')}:</span>
							<span style="font-weight: 600;">${(r.stocked_m || 0).toFixed(2)} M</span>
						</div>
					`;
				}
			},
			legend: {
				top: 0,
				right: 6,
				itemWidth: 12,
				itemHeight: 8,
				textStyle: { fontSize: 11, color: '#475569' },
				data: [__('Booked (SO M PL)'), __('Billed (SI M PL)')]
			},
			grid: { left: '3%', right: '4%', top: '34px', bottom: '6%', containLabel: true },
			xAxis: {
				type: 'category',
				data: labels,
				axisLine: { lineStyle: { color: '#cbd5e1' } },
				axisTick: { show: false },
				axisLabel: { color: '#475569', fontSize: 11, fontWeight: 600 }
			},
			yAxis: {
				type: 'value',
				axisLabel: { color: '#64748b', fontSize: 11, formatter: '{value} M' },
				splitLine: { lineStyle: { color: '#f1f5f9' } }
			},
			series: [
				{
					name: __('Booked (SO M PL)'),
					type: 'bar',
					barMaxWidth: 22,
					data: soVals,
					label: {
						show: true,
						position: 'top',
						fontSize: 10,
						color: '#1e3a8a',
						formatter: p => (p.value > 0 ? `${Number(p.value).toFixed(1)}` : '')
					}
				},
				{
					name: __('Billed (SI M PL)'),
					type: 'bar',
					barMaxWidth: 22,
					data: siVals,
					label: {
						show: true,
						position: 'top',
						fontSize: 10,
						color: '#0f766e',
						formatter: p => (p.value > 0 ? `${Number(p.value).toFixed(1)}` : '')
					}
				}
			]
		});
	}

	render_report_table() {
		let esc = frappe.utils.escape_html;
		let ageData = (this.data && this.data.ageing) || {};
		let $thead = this.$root.find('#p1-table-thead');
		let $tbody = this.$root.find('#p1-table-tbody');
		let $tfoot = this.$root.find('#p1-table-tfoot');

		this.$root.find('#p1-ar-badge').text(
			`${__('Open AR')}: ${this.format_compact_inr(ageData.total_ar || 0)} · ${ageData.total_farmers || 0} ${__('farmers')}`
		);

		let pillStyleMap = {
			ok: 'background: #dcfce7; color: #15803d;',
			info: 'background: #e0f2fe; color: #0369a1;',
			warn: 'background: #fef3c7; color: #b45309;',
			bad: 'background: #fee2e2; color: #b91c1c;'
		};

		if (this.reportTab === 'buckets') {
			this.$root.find('#p1-report-sub').text(__('Click any non-empty bucket row to inspect farmer balances'));
			$thead.html(`
				<tr>
					<th>${__('Bucket')}</th>
					<th style="text-align: right;">${__('Farmers')}</th>
					<th style="text-align: right;">${__('Invoices')}</th>
					<th style="text-align: right;">${__('PL Volume')}</th>
					<th style="text-align: right;">${__('Receivable (₹)')}</th>
					<th style="text-align: right;">${__('Share')}</th>
					<th style="text-align: center;">${__('Action')}</th>
				</tr>
			`);

			let buckets = ageData.buckets || [];
			$tbody.html(buckets.map(b => {
				let pill = pillStyleMap[b.level] || pillStyleMap.info;
				let clickable = b.farmers > 0 ? 'p1-clickable' : '';
				return `
					<tr class="${clickable}" data-bucket-key="${esc(b.key)}" data-farmers="${b.farmers}">
						<td style="font-weight: 700; color: #0f172a;">${esc(b.label)}</td>
						<td style="text-align: right; font-weight: 600;">${b.farmers}</td>
						<td style="text-align: right;">${b.invoices}</td>
						<td style="text-align: right; font-weight: 600;">${(b.pl_m || 0).toFixed(2)} M</td>
						<td style="text-align: right; font-weight: 700; white-space: nowrap;">${esc(this.format_exact_inr(b.amount || 0))}</td>
						<td style="text-align: right;">${(b.share_pct || 0).toFixed(1)}%</td>
						<td style="text-align: center;"><span class="p1-status-pill" style="${pill}">${esc(b.action)}</span></td>
					</tr>
				`;
			}).join(''));

			$tfoot.html(`
				<tr>
					<td>${__('Total Receivable Book')}</td>
					<td style="text-align: right;">${ageData.total_farmers || 0}</td>
					<td style="text-align: right;">${buckets.reduce((s, x) => s + (x.invoices || 0), 0)}</td>
					<td style="text-align: right;">${(ageData.total_pl_m || 0).toFixed(2)} M</td>
					<td style="text-align: right; white-space: nowrap;">${esc(this.format_exact_inr(ageData.total_ar || 0))}</td>
					<td style="text-align: right;">100.0%</td>
					<td></td>
				</tr>
			`).show();
			return;
		}

		if (this.reportTab === 'farmers') {
			this.$root.find('#p1-report-sub').text(__('All customers with unpaid Sales Invoices, overdue age, and open dispatch exposure'));
			$thead.html(`
				<tr>
					<th>${__('Farmer / District')}</th>
					<th style="text-align: right;">${__('Invoices')}</th>
					<th style="text-align: right;">${__('Max Age')}</th>
					<th>${__('Oldest Invoice')}</th>
					<th>${__('Last Paid')}</th>
					<th style="text-align: right;">${__('Pending SO')}</th>
					<th style="text-align: right;">${__('Outstanding (₹)')}</th>
					<th style="text-align: center;">${__('Action')}</th>
				</tr>
			`);

			let bucketKey = this.bucketFilter;
			let rows = (ageData.farmers || []).filter(r => {
				if (bucketKey) {
					let hasBucket = Array.isArray(r.bucket_keys) ? r.bucket_keys.includes(bucketKey) : r.bucket_key === bucketKey;
					if (!hasBucket) return false;
				}
				if (this.searchQuery) {
					let hay = `${r.customer_name || ''} ${r.district || ''} ${r.action || ''}`.toLowerCase();
					if (!hay.includes(this.searchQuery)) return false;
				}
				return true;
			});

			if (bucketKey) {
				rows = rows.slice().sort((a, b) => {
					let ba = (a.bucket_details && a.bucket_details[bucketKey]) || a;
					let bb = (b.bucket_details && b.bucket_details[bucketKey]) || b;
					let ageDiff = (bb.max_days || 0) - (ba.max_days || 0);
					if (ageDiff !== 0) return ageDiff;
					return (bb.amount != null ? bb.amount : bb.outstanding || 0) - (ba.amount != null ? ba.amount : ba.outstanding || 0);
				});
			}

			if (!rows.length) {
				$tbody.html(`<tr><td colspan="8" class="text-muted text-center" style="padding: 22px;">${__('No matching farmers found.')}</td></tr>`);
				$tfoot.hide();
				return;
			}

			let totOut = 0;
			$tbody.html(rows.map(r => {
				let bd = (bucketKey && r.bucket_details && r.bucket_details[bucketKey]) || null;
				let dispInv = bd ? bd.invoices : r.invoices;
				let dispAge = bd ? bd.max_days : r.max_days;
				let dispOldest = bd ? bd.oldest_date : r.oldest_date;
				let dispAmt = bd ? bd.amount : (r.outstanding || 0);
				let hasMultiBucket = bd && Math.abs((r.outstanding || 0) - dispAmt) > 0.01;
				totOut += (dispAmt || 0);
				let pill = pillStyleMap[r.level] || pillStyleMap.info;
				let custUrl = `/app/customer/${encodeURIComponent(r.customer)}`;
				let pendingBadge = r.to_deliver_m > 0
					? `<span style="color: #b45309; font-weight: 700;">${r.to_deliver_m.toFixed(2)} M</span>`
					: `<span style="color: #94a3b8;">—</span>`;
				let invHtml = hasMultiBucket
					? `${dispInv}<span style="font-size: 11px; color: #64748b;">/${r.invoices}</span>`
					: `${dispInv}`;
				let amtHtml = hasMultiBucket
					? `${esc(this.format_exact_inr(dispAmt))}<div style="font-size: 11px; font-weight: 500; color: #64748b;">${__('Total AR')}: ${esc(this.format_exact_inr(r.outstanding))}</div>`
					: `${esc(this.format_exact_inr(dispAmt))}`;
				return `
					<tr>
						<td>
							<a href="${custUrl}" target="_blank" style="font-weight: 700;">${esc(r.customer_name)}</a>
							<div style="font-size: 11px; color: #64748b;">${esc(r.district || 'Unspecified')}</div>
						</td>
						<td style="text-align: right;">${invHtml}</td>
						<td style="text-align: right; font-weight: 700;">${dispAge} d</td>
						<td style="white-space: nowrap; color: #475569;">${esc(dispOldest)}</td>
						<td style="white-space: nowrap; color: #475569;">${esc(r.last_paid_date)}</td>
						<td style="text-align: right; white-space: nowrap;">${pendingBadge}</td>
						<td style="text-align: right; font-weight: 700; white-space: nowrap;">${amtHtml}</td>
						<td style="text-align: center;"><span class="p1-status-pill" style="${pill}">${esc(r.action)}</span></td>
					</tr>
				`;
			}).join(''));

			$tfoot.html(`
				<tr>
					<td colspan="6">${__('Filtered Farmers')}: ${rows.length}</td>
					<td style="text-align: right; white-space: nowrap;">${esc(this.format_exact_inr(totOut))}</td>
					<td></td>
				</tr>
			`).show();
			return;
		}

		// Open Orders tab
		this.$root.find('#p1-report-sub').text(__('Pending Sales Orders ("To Deliver and Bill" & "To Bill") checked against customer AR'));
		$thead.html(`
			<tr>
				<th>${__('Sales Order')}</th>
				<th>${__('Farmer / District')}</th>
				<th>${__('Delivery Date')}</th>
				<th style="text-align: right;">${__('Order Qty')}</th>
				<th style="text-align: right;">${__('Pending Deliv')}</th>
				<th style="text-align: right;">${__('Order Value')}</th>
				<th style="text-align: center;">${__('Credit Check')}</th>
				<th style="text-align: center;">${__('SO Status')}</th>
			</tr>
		`);

		let orders = (ageData.open_orders || []).filter(o => {
			if (!this.searchQuery) return true;
			let hay = `${o.so_name || ''} ${o.customer_name || ''} ${o.district || ''} ${o.status || ''} ${o.credit_flag || ''}`.toLowerCase();
			return hay.includes(this.searchQuery);
		});

		if (!orders.length) {
			$tbody.html(`<tr><td colspan="8" class="text-muted text-center" style="padding: 22px;">${__('No matching open Sales Orders.')}</td></tr>`);
			$tfoot.hide();
			return;
		}

		let totOrderVal = 0;
		let totPendQty = 0;
		$tbody.html(orders.map(o => {
			totOrderVal += (o.amount || 0);
			let pendQty = o.pending_deliv_qty != null ? Number(o.pending_deliv_qty) : Math.round((o.pending_deliv_m || 0) * 1e6);
			totPendQty += pendQty;
			let pendLabel = '—';
			let pendTitle = '';
			if (o.pending_deliv_m > 0) {
				pendLabel = `${o.pending_deliv_m.toFixed(2)} M`;
			} else if (pendQty > 0) {
				pendLabel = '&lt;0.01 M';
				pendTitle = `title="${pendQty.toLocaleString('en-IN')} PL remaining"`;
			}
			let soUrl = `/app/sales-order/${encodeURIComponent(o.so_name)}`;
			let credPill = pillStyleMap[o.credit_level] || pillStyleMap.ok;
			let statPill = o.status === 'To Deliver and Bill' ? pillStyleMap.warn : pillStyleMap.info;
			return `
				<tr>
					<td style="white-space: nowrap;"><a href="${soUrl}" target="_blank" style="font-weight: 700;">${esc(o.so_name)}</a></td>
					<td>
						<div style="font-weight: 600;">${esc(o.customer_name)}</div>
						<div style="font-size: 11px; color: #64748b;">${esc(o.district || 'Unspecified')}</div>
					</td>
					<td style="white-space: nowrap; color: #475569;">${esc(o.delivery_date)}</td>
					<td style="text-align: right; font-weight: 600;">${(o.total_qty_m || 0).toFixed(2)} M</td>
					<td style="text-align: right; font-weight: 700; color: ${pendQty > 0 ? '#b45309' : '#64748b'};" ${pendTitle}>${pendLabel}</td>
					<td style="text-align: right; font-weight: 700; white-space: nowrap;">${esc(this.format_exact_inr(o.amount || 0))}</td>
					<td style="text-align: center;"><span class="p1-status-pill" style="${credPill}">${esc(o.credit_flag)}</span></td>
					<td style="text-align: center;"><span class="p1-status-pill" style="${statPill}">${esc(o.status)}</span></td>
				</tr>
			`;
		}).join(''));

		$tfoot.html(`
			<tr>
				<td colspan="4">${__('Open Orders')}: ${orders.length}</td>
				<td style="text-align: right;">${(totPendQty / 1e6).toFixed(2)} M</td>
				<td style="text-align: right; white-space: nowrap;">${esc(this.format_exact_inr(totOrderVal))}</td>
				<td colspan="2"></td>
			</tr>
		`).show();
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
