frappe.pages['management2'].on_page_load = function(wrapper) {
    var page = frappe.ui.make_app_page({
        parent: wrapper,
        title: 'Reservoir Management Dashboard',
        single_column: true
    });

    let $container = $(wrapper).find('.layout-main-section');
    $container.empty();

    $container.append(`
        <style>
            .dashboard-grid {
                display: grid;
                grid-template-columns: repeat(2, 1fr);
                gap: 20px;
                margin-bottom: 30px;
            }
            .dashboard-full-width {
                grid-column: span 2;
            }
            @media (max-width: 992px) {
                .dashboard-grid {
                    grid-template-columns: 1fr;
                }
                .dashboard-full-width {
                    grid-column: span 1;
                }
            }
        </style>

        <div class="dashboard-grid">
            <!-- Chart 1 -->
            <div class="card" style="padding: 20px; border-radius: 8px; background-color: var(--card-bg); box-shadow: var(--card-shadow); margin-bottom: 0;">
                <h4 style="margin-top: 0; margin-bottom: 20px; font-weight: 600; color: var(--text-color);">Reservoir Level Overview</h4>
                <div id="reservoir-chart" style="width: 100%; height: 400px;"></div>
            </div>

            <!-- Chart 2 -->
            <div class="card" style="padding: 20px; border-radius: 8px; background-color: var(--card-bg); box-shadow: var(--card-shadow); margin-bottom: 0;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
                    <h4 style="margin: 0; font-weight: 600; color: var(--text-color);">Hatchery Tank Population Overview</h4>
                    <div id="custom-shed-dropdown" style="position: relative; width: 220px;">
                        <button id="shed-dropdown-btn" class="btn btn-default btn-sm" style="width: 100%; text-align: left; background: var(--control-bg); border: 1px solid var(--border-color); color: var(--text-color); display: flex; justify-content: space-between; align-items: center; padding: 6px 12px; border-radius: 4px;">
                            <span id="shed-dropdown-label">Filter Sheds...</span>
                            <span class="caret"></span>
                        </button>
                        <div id="shed-dropdown-menu" style="display: none; position: absolute; top: 100%; right: 0; width: 100%; max-height: 220px; overflow-y: auto; background: var(--card-bg); border: 1px solid var(--border-color); border-radius: 4px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); z-index: 1000; padding: 10px;">
                            <div style="padding-bottom: 8px; border-bottom: 1px solid var(--border-color); margin-bottom: 8px; display: flex; justify-content: space-between; font-size: 12px;">
                                <a href="#" id="select-all-sheds" style="color: var(--primary-color);">Select All</a>
                                <a href="#" id="clear-all-sheds" style="color: var(--text-muted);">Clear All</a>
                            </div>
                            <div id="shed-checkboxes-container"></div>
                        </div>
                    </div>
                </div>
                <div id="hatchery-chart" style="width: 100%; height: 400px;"></div>
            </div>

            <!-- Chart 3 -->
            <div class="card" style="padding: 20px; border-radius: 8px; background-color: var(--card-bg); box-shadow: var(--card-shadow); margin-bottom: 0;">
                <h4 style="margin-top: 0; margin-bottom: 20px; font-weight: 600; color: var(--text-color);">Reservoir Treatment Overview</h4>
                <div id="available-water-chart" style="width: 100%; height: 400px;"></div>
            </div>

            <!-- Chart 4 -->
            <div class="card" style="padding: 20px; border-radius: 8px; background-color: var(--card-bg); box-shadow: var(--card-shadow); margin-bottom: 0;">
                <h4 style="margin-top: 0; margin-bottom: 20px; font-weight: 600; color: var(--text-color);">Water Request Summary Overview</h4>
                <div id="water-request-summary-chart" style="width: 100%; height: 400px;"></div>
            </div>

            <!-- Chart 5 (Large Full-Width Row) -->
            <div class="card dashboard-full-width" style="padding: 20px; border-radius: 8px; background-color: var(--card-bg); box-shadow: var(--card-shadow); margin-bottom: 0;">
                <h4 style="margin-top: 0; margin-bottom: 20px; font-weight: 600; color: var(--text-color);">Water Request vs Available Overview</h4>
                <div id="water-request-vs-available-chart" style="width: 100%; height: 450px;"></div>
            </div>
        </div>
    `);

    let allHatcheryData = [];

    $('#shed-dropdown-btn').on('click', function(e) {
        e.stopPropagation();
        $('#shed-dropdown-menu').toggle();
    });

    $(document).on('click', function(e) {
        if (!$(e.target).closest('#custom-shed-dropdown').length) {
            $('#shed-dropdown-menu').hide();
        }
    });

    $('#shed-dropdown-menu').on('click', function(e) {
        e.stopPropagation();
    });

    // 1. Load Reservoir Level Overview
    frappe.call({
        method: "deenaj_dashboard.deenaj_dashboard.page.management2.management2.get_reservoirs",
        callback: function(response) {
            if (response && response.message) {
                renderReservoirChart(response.message);
            }
        }
    });

    // 2. Load Hatchery Tanks and initialize filter
    frappe.call({
        method: "deenaj_dashboard.deenaj_dashboard.page.management2.management2.get_hatchery_tanks",
        callback: function(response) {
            if (response && response.message) {
                allHatcheryData = response.message;
                populateShedCheckboxes(allHatcheryData);
                renderHatcheryChart(allHatcheryData);
            }
        }
    });

    // 3. Load Reservoir Treatment Overview (Pie Chart)
    frappe.call({
        method: "deenaj_dashboard.deenaj_dashboard.page.management2.management2.get_available_water_summary",
        callback: function(response) {
            if (response && response.message) {
                renderAvailableWaterPieChart(response.message);
            }
        }
    });

    // 4. Load Water Request Summary
    frappe.call({
        method: "deenaj_dashboard.deenaj_dashboard.page.management2.management2.get_water_request_summary",
        callback: function(response) {
            if (response && response.message) {
                renderWaterRequestSummaryChart(response.message);
            }
        }
    });

    // 5. Load Water Request vs Available Overview Chart
    frappe.call({
        method: "deenaj_dashboard.deenaj_dashboard.page.management2.management2.get_water_request_vs_available",
        callback: function(response) {
            if (response && response.message) {
                renderWaterRequestVsAvailableChart(response.message);
            }
        }
    });

    function populateShedCheckboxes(data) {
        let shedsSet = new Set();
        data.forEach(d => {
            let shedVal = d['Shed'] || d['shed'];
            if (shedVal) shedsSet.add(String(shedVal).trim());
        });

        let $container = $('#shed-checkboxes-container');
        $container.empty();

        if (shedsSet.size === 0) {
            $container.append('<div style="color: var(--text-muted); font-size: 12px; padding: 4px;">No Sheds Found</div>');
            return;
        }

        Array.from(shedsSet).sort().forEach(shed => {
            $container.append(`
                <div style="padding: 4px 0;">
                    <label style="font-weight: normal; cursor: pointer; display: flex; align-items: center; margin: 0; color: var(--text-color);">
                        <input type="checkbox" class="shed-checkbox" value="${shed}" style="margin-right: 8px; cursor: pointer;" />
                        ${shed}
                    </label>
                </div>
            `);
        });

        $('.shed-checkbox').on('change', function() {
            updateDropdownLabel();
            applyHatcheryFilter();
        });

        $('#select-all-sheds').on('click', function(e) {
            e.preventDefault();
            $('.shed-checkbox').prop('checked', true);
            updateDropdownLabel();
            applyHatcheryFilter();
        });

        $('#clear-all-sheds').on('click', function(e) {
            e.preventDefault();
            $('.shed-checkbox').prop('checked', false);
            updateDropdownLabel();
            applyHatcheryFilter();
        });
    }

    function updateDropdownLabel() {
        let selected = $('.shed-checkbox:checked').map(function() {
            return $(this).val();
        }).get();

        let labelText = 'Filter Sheds...';
        if (selected.length === 1) {
            labelText = selected[0];
        } else if (selected.length > 1) {
            labelText = `${selected.length} Sheds Selected`;
        }
        $('#shed-dropdown-label').text(labelText);
    }

    function applyHatcheryFilter() {
        let selectedSheds = $('.shed-checkbox:checked').map(function() {
            return $(this).val();
        }).get();

        let filteredData = selectedSheds.length === 0 ? allHatcheryData : allHatcheryData.filter(d => {
            let s = d['Shed'] || d['shed'];
            return selectedSheds.includes(s);
        });

        renderHatcheryChart(filteredData);
    }

    function renderReservoirChart(data) {
        let chartDom = document.getElementById('reservoir-chart');
        if (!chartDom) return;
        let myChart = echarts.init(chartDom);

        let reservoirs = data.map(d => d['Reservoir']);
        let currentVolumes = data.map(d => d['Current Volume']);

        function getReservoirColor(name) {
            let upperName = name.trim().toUpperCase();
            if (['CR1', 'CR2'].includes(upperName)) return '#3b82f6';
            if (['R1', 'R2', 'R3'].includes(upperName)) return '#10b981';
            if (['R4', 'R5'].includes(upperName)) return '#8b5cf6';
            if (['R6', 'R7', 'R8', 'R9'].includes(upperName)) return '#f59e0b';
            return '#ec4899';
        }

        let option = {
            tooltip: {
                trigger: 'axis',
                axisPointer: { type: 'shadow' },
                formatter: function(params) {
                    let currentParam = params[0];
                    if (!currentParam) return '';
                    let item = data[currentParam.dataIndex];
                    return `
                        <strong>${item['Reservoir']}</strong><br/>
                        Current Volume: <b>${item['Current Volume']}</b>
                    `;
                }
            },
            grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
            xAxis: {
                type: 'category',
                data: reservoirs,
                axisTick: { alignWithLabel: true },
                axisLabel: { rotate: 25, interval: 0 }
            },
            yAxis: { type: 'value' },
            series: [
                {
                    name: 'Current Volume',
                    type: 'bar',
                    label: {
                        show: true,
                        position: 'top',
                        formatter: '{c}'
                    },
                    data: reservoirs.map((resName, idx) => ({
                        value: currentVolumes[idx],
                        itemStyle: { color: getReservoirColor(resName) }
                    }))
                }
            ]
        };

        myChart.setOption(option);
        window.addEventListener('resize', () => myChart.resize());
    }

    function renderHatcheryChart(data) {
        let chartDom = document.getElementById('hatchery-chart');
        if (!chartDom) return;
        let myChart = echarts.init(chartDom);

        let tankNos = data.map(d => {
            let key = Object.keys(d).find(k => k.startsWith('Tank No'));
            return key ? d[key] : d['tank_no'];
        });

        let populations = data.map(d => {
            let key = Object.keys(d).find(k => k.startsWith('Current Population'));
            return Number(key ? d[key] : d['current_population']);
        });

        let option = {
            tooltip: {
                trigger: 'axis',
                axisPointer: { type: 'shadow' },
                formatter: function(params) {
                    let param = params[0];
                    if (!param) return '';
                    let idx = param.dataIndex;
                    return `
                        <strong>Tank: ${tankNos[idx]}</strong><br/>
                        Current Population: <b>${populations[idx]} Lakhs</b>
                    `;
                }
            },
            grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
            xAxis: {
                type: 'category',
                data: tankNos,
                axisTick: { alignWithLabel: true },
                axisLabel: { rotate: 35, interval: 0 }
            },
            yAxis: { type: 'value' },
            series: [
                {
                    name: 'Current Population',
                    type: 'bar',
                    label: {
                        show: true,
                        position: 'top',
                        formatter: '{c}'
                    },
                    data: populations.map(val => ({
                        value: val,
                        itemStyle: { color: '#06b6d4' }
                    }))
                }
            ]
        };

        myChart.setOption(option, true);
        window.addEventListener('resize', () => myChart.resize());
    }

    function renderAvailableWaterPieChart(data) {
        let chartDom = document.getElementById('available-water-chart');
        if (!chartDom) return;
        let myChart = echarts.init(chartDom);

        let chartData = data.map(d => ({
            name: d['Tank Type'] || '',
            value: Number(d['Total Available Volume'] || 0)
        }));

        let option = {
            tooltip: {
                trigger: 'item',
                formatter: '{b}: <b>{c}</b> ({d}%)'
            },
            legend: {
                orient: 'vertical',
                left: 'left',
                textStyle: {
                    color: 'var(--text-color)'
                }
            },
            series: [
                {
                    name: 'Total Available Volume',
                    type: 'pie',
                    radius: '50%',
                    label: {
                        show: true,
                        formatter: '{b}: {c} ({d}%)'
                    },
                    data: chartData,
                    emphasis: {
                        itemStyle: {
                            shadowBlur: 10,
                            shadowOffsetX: 0,
                            shadowColor: 'rgba(0, 0, 0, 0.5)'
                        }
                    }
                }
            ]
        };

        myChart.setOption(option, true);
        window.addEventListener('resize', () => myChart.resize());
    }

    function renderWaterRequestSummaryChart(data) {
        let chartDom = document.getElementById('water-request-summary-chart');
        if (!chartDom) return;
        let myChart = echarts.init(chartDom);

        if (!data || data.length === 0) return;

        let cleanedData = data.map(row => {
            let newRow = {};
            for (let key in row) {
                let cleanKey = key.split(':')[0].trim();
                newRow[cleanKey] = row[key];
            }
            return newRow;
        });

        let days = cleanedData.map(d => d['Day'] || d['day']);

        let seriesKeys = Object.keys(cleanedData[0] || {}).filter(k => {
            let lowerK = k.toLowerCase();
            return lowerK !== 'day' && lowerK !== 'day_name';
        });

        let colors = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4'];

        let series = seriesKeys.map((key, index) => {
            return {
                name: key,
                type: 'bar',
                stack: 'total-water',
                label: {
                    show: true,
                    position: 'inside',
                    formatter: function(params) {
                        return params.value > 0 ? params.value : '';
                    }
                },
                data: cleanedData.map(d => Number(d[key] || 0)),
                itemStyle: { color: colors[index % colors.length] },
                emphasis: {
                    focus: 'series'
                }
            };
        });

        let option = {
            tooltip: {
                trigger: 'axis',
                axisPointer: { type: 'shadow' }
            },
            legend: {
                data: seriesKeys,
                bottom: 0,
                left: 'center',
                textStyle: { color: 'var(--text-color)' }
            },
            grid: { left: '3%', right: '4%', bottom: '15%', containLabel: true },
            xAxis: {
                type: 'category',
                data: days,
                axisTick: { alignWithLabel: true },
                axisLabel: { interval: 0 }
            },
            yAxis: { 
                type: 'value'
            },
            series: series
        };

        myChart.setOption(option, true);
        window.addEventListener('resize', () => myChart.resize());
    }

    function renderWaterRequestVsAvailableChart(data) {
        let chartDom = document.getElementById('water-request-vs-available-chart');
        if (!chartDom) return;
        let myChart = echarts.init(chartDom);

        if (!data || data.length === 0) return;

        let days = data.map(d => d['day']);
        let requiredSeaWater = data.map(d => Number(d['required_sea_water'] || 0));
        let requiredFreshWater = data.map(d => Number(d['required_fresh_water'] || 0));
        let totalRequired = data.map(d => Number(d['total_required'] || 0));
        let availableWater = data.map(d => Number(d['available_water'] || 0));
        let surplusDeficit = data.map(d => Number(d['surplus_deficit'] || 0));

        let option = {
            tooltip: {
                trigger: 'axis',
                axisPointer: { type: 'shadow' },
                formatter: function(params) {
                    let idx = params[0].dataIndex;
                    let row = data[idx];
                    return `
                        <strong>${row['day']}</strong><br/>
                        Required Sea Water: <b>${row['required_sea_water']}</b><br/>
                        Required Fresh Water: <b>${row['required_fresh_water']}</b><br/>
                        Total Required Water: <b>${row['total_required']}</b><br/>
                        Available Water: <b>${row['available_water']}</b><br/>
                        Surplus / Deficit: <b>${row['surplus_deficit']}</b><br/>
                        Status: <b style="color: ${row['status'] === 'SUFFICIENT' ? '#10b981' : '#ef4444'};">${row['status']}</b>
                    `;
                }
            },
            legend: {
                data: ['Required Sea Water', 'Required Fresh Water', 'Total Required', 'Available Water', 'Surplus / Deficit'],
                bottom: 0,
                left: 'center',
                textStyle: { color: 'var(--text-color)' }
            },
            grid: { left: '3%', right: '4%', bottom: '15%', containLabel: true },
            xAxis: {
                type: 'category',
                data: days,
                axisTick: { alignWithLabel: true },
                axisLabel: { interval: 0 }
            },
            yAxis: {
                type: 'value'
            },
            series: [
                {
                    name: 'Required Sea Water',
                    type: 'bar',
                    stack: 'requirement',
                    label: {
                        show: true,
                        position: 'inside',
                        formatter: function(params) { return params.value > 0 ? params.value : ''; }
                    },
                    data: requiredSeaWater,
                    itemStyle: { color: '#3b82f6' }
                },
                {
                    name: 'Required Fresh Water',
                    type: 'bar',
                    stack: 'requirement',
                    label: {
                        show: true,
                        position: 'inside',
                        formatter: function(params) { return params.value > 0 ? params.value : ''; }
                    },
                    data: requiredFreshWater,
                    itemStyle: { color: '#06b6d4' }
                },
                {
                    name: 'Total Required',
                    type: 'bar',
                    label: { show: true, position: 'top', formatter: '{c}' },
                    data: totalRequired,
                    itemStyle: { color: '#8b5cf6' }
                },
                {
                    name: 'Available Water',
                    type: 'bar',
                    label: { show: true, position: 'top', formatter: '{c}' },
                    data: availableWater,
                    itemStyle: { color: '#10b981' }
                },
                {
                    name: 'Surplus / Deficit',
                    type: 'bar',
                    label: { show: true, position: 'top', formatter: '{c}' },
                    data: surplusDeficit,
                    itemStyle: { color: '#f59e0b' }
                }
            ]
        };

        myChart.setOption(option, true);
        window.addEventListener('resize', () => myChart.resize());
    }
};