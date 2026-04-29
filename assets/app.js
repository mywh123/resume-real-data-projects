const palette = ["#2364aa", "#2e7d57", "#b7791f", "#b94343", "#247c8c", "#6f5aa7"];

const state = {
  view: "overview",
  taobao: null,
  credit: null,
  streamIndex: 0,
  streamTimer: null
};

const fmt = new Intl.NumberFormat("zh-CN");

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Failed to load ${path}`);
  return response.json();
}

function qs(selector, root = document) {
  return root.querySelector(selector);
}

function qsa(selector, root = document) {
  return [...root.querySelectorAll(selector)];
}

function setView(view) {
  state.view = view;
  qsa(".view").forEach((item) => item.classList.toggle("active", item.id === view));
  qsa(".nav-button").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  const titles = {
    overview: "项目总览",
    taobao: "淘宝双十一大数据分析",
    credit: "违约贷款预测与分析"
  };
  qs("#viewTitle").textContent = titles[view];
  if (view === "taobao") startStream();
}

function kpis(root, data) {
  qs(root).innerHTML = data
    .map(
      (item) => `
        <article class="kpi">
          <span>${item.label}</span>
          <strong>${item.value}</strong>
          <p>${item.detail}</p>
        </article>
      `
    )
    .join("");
}

function barList(root, rows, options = {}) {
  const max = Math.max(...rows.map((row) => row.value || row.defaultRate || 0), 1);
  qs(root).innerHTML = rows
    .map((row, index) => {
      const value = row.value ?? row.defaultRate;
      const label = options.suffix ? `${value}${options.suffix}` : fmt.format(value);
      const width = Math.max(4, (value / max) * 100);
      return `
        <div class="bar-row">
          <span title="${row.name}">${row.name}</span>
          <div class="bar-track"><div class="bar-fill" style="--w:${width}%;--c:${palette[index % palette.length]}"></div></div>
          <strong>${label}</strong>
        </div>
      `;
    })
    .join("");
}

function columnChart(root, rows, keys) {
  const allValues = rows.flatMap((row) => keys.map((key) => row[key.field] || 0));
  const max = Math.max(...allValues, 1);
  qs(root).innerHTML = `
    <div class="column-chart">
      ${rows
        .map(
          (row) => `
            <div class="column">
              <div class="column-bars">
                ${keys
                  .map((key, index) => {
                    const height = Math.max(3, ((row[key.field] || 0) / max) * 100);
                    const klass = index === 1 ? "alt" : index === 2 ? "third" : "";
                    return `<div class="column-bar ${klass}" style="height:${height}%" title="${key.label}: ${row[key.field] || 0}"></div>`;
                  })
                  .join("")}
              </div>
              <div class="column-label" title="${row.name}">${row.name}</div>
            </div>
          `
        )
        .join("")}
    </div>
  `;
}

function table(root, rows, columns) {
  qs(root).innerHTML = `
    <table>
      <thead>
        <tr>${columns.map((col) => `<th>${col.label}</th>`).join("")}</tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (row) => `
              <tr>
                ${columns.map((col) => `<td>${col.format ? col.format(row[col.key], row) : row[col.key]}</td>`).join("")}
              </tr>
            `
          )
          .join("")}
      </tbody>
    </table>
  `;
}

function startStream() {
  if (state.streamTimer || !state.taobao) return;
  const rows = state.taobao.stream;
  const metric = qs("#streamMetric");
  const list = qs("#streamRows");

  const tick = () => {
    const windowRows = [];
    for (let i = 0; i < 8; i += 1) {
      windowRows.push(rows[(state.streamIndex + i) % rows.length]);
    }
    const clicks = windowRows.filter((row) => row.clicked).length;
    const buys = windowRows.filter((row) => row.behavior === "购买").length;
    metric.textContent = `窗口点击 ${clicks} · 购买事件 ${buys}`;
    list.innerHTML = windowRows
      .slice(0, 5)
      .map(
        (row) => `
          <div class="stream-row">
            <strong>#${row.id}</strong>
            <span>用户 ${row.userId} · 类目 ${row.category}</span>
            <span>${row.clicked ? "点击" : row.behavior}</span>
          </div>
        `
      )
      .join("");
    state.streamIndex = (state.streamIndex + 3) % rows.length;
  };

  tick();
  state.streamTimer = setInterval(tick, 1600);
}

function riskProbability(input, model) {
  const values = {
    LIMIT_BAL: input.limit,
    AGE: input.age,
    PAY_0: input.pay0,
    PAY_2: input.pay2,
    PAY_3: input.pay3,
    BILL_AMT1: input.bill1,
    BILL_AMT2: input.bill2,
    PAY_AMT1: input.payAmt1,
    PAY_AMT2: input.payAmt2
  };
  let raw = 0;
  for (const [name, value] of Object.entries(values)) {
    raw += ((value - model.means[name]) / model.stds[name]) * model.weights[name];
  }
  return 1 / (1 + Math.exp(-raw * 4.5));
}

function renderRiskTool() {
  const model = state.credit.model;
  const host = qs("#riskTool");
  host.innerHTML = `
    <div class="risk-score">
      <div class="gauge" id="riskGauge" style="--risk:0%;--risk-color:${palette[1]}"><span id="riskPct">0%</span></div>
      <div class="risk-copy">
        <strong id="riskLevel">低风险</strong>
        <p id="riskDetail">调整参数查看违约概率。</p>
      </div>
    </div>
    <div class="control-grid">
      <label class="field">授信额度 <input id="limit" type="number" value="120000" min="10000" step="10000" /></label>
      <label class="field">年龄 <input id="age" type="number" value="32" min="18" max="80" /></label>
      <label class="field">最近还款状态 PAY_0 <select id="pay0">${[-2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8].map((v) => `<option value="${v}" ${v === 0 ? "selected" : ""}>${v}</option>`)}</select></label>
      <label class="field">前期还款状态 PAY_2 <select id="pay2">${[-2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8].map((v) => `<option value="${v}" ${v === 0 ? "selected" : ""}>${v}</option>`)}</select></label>
      <label class="field">BILL_AMT1 <input id="bill1" type="number" value="32000" step="1000" /></label>
      <label class="field">PAY_AMT1 <input id="payAmt1" type="number" value="2200" step="100" /></label>
    </div>
  `;

  const update = () => {
    const input = {
      limit: Number(qs("#limit").value),
      age: Number(qs("#age").value),
      pay0: Number(qs("#pay0").value),
      pay2: Number(qs("#pay2").value),
      pay3: Number(qs("#pay2").value),
      bill1: Number(qs("#bill1").value),
      bill2: Number(qs("#bill1").value) * 0.92,
      payAmt1: Number(qs("#payAmt1").value),
      payAmt2: Number(qs("#payAmt1").value) * 0.86
    };
    const prob = riskProbability(input, model);
    const pct = Math.round(prob * 100);
    const level = pct >= 55 ? "高风险" : pct >= 28 ? "中风险" : "低风险";
    const color = pct >= 55 ? "#b94343" : pct >= 28 ? "#b7791f" : "#2e7d57";
    qs("#riskGauge").style.setProperty("--risk", `${pct}%`);
    qs("#riskGauge").style.setProperty("--risk-color", color);
    qs("#riskPct").textContent = `${pct}%`;
    qs("#riskLevel").textContent = level;
    qs("#riskDetail").textContent = `阈值 ${model.threshold}，基线 AUC ${model.auc}。PAY 状态越高，历史逾期风险越强。`;
  };

  qsa("input, select", host).forEach((item) => item.addEventListener("input", update));
  update();
}

function renderTaobao() {
  const data = state.taobao;
  qs("#taobaoSource").href = data.source.url;
  kpis("#taobaoKpis", data.kpis);
  barList("#behaviorFunnel", data.behaviorFunnel);
  columnChart("#ageChart", data.ageChart, [
    { field: "impressions", label: "曝光" },
    { field: "clicks", label: "点击" },
    { field: "buyEvents", label: "购买" }
  ]);
  barList("#categoryChart", data.topCategories);
  table("#taobaoTable", data.rawPreview, [
    { key: "id", label: "序号" },
    { key: "userId", label: "用户" },
    { key: "category", label: "类目" },
    { key: "brand", label: "品牌" },
    { key: "price", label: "价格指数" },
    { key: "clicked", label: "点击", format: (value) => (value ? "是" : "否") },
    { key: "historyDepth", label: "行为链长度" }
  ]);
}

function renderCredit() {
  const data = state.credit;
  qs("#creditSource").href = data.source.url;
  kpis("#creditKpis", data.kpis);
  columnChart("#limitChart", data.defaultByLimit, [{ field: "defaultRate", label: "违约率" }]);
  barList("#payChart", data.defaultByPayStatus.slice(0, 11), { suffix: "%" });
  barList("#importanceChart", data.importances);
  renderRiskTool();
  table("#creditTable", data.rawPreview, [
    { key: "id", label: "ID" },
    { key: "limit", label: "授信额度", format: (v) => fmt.format(v) },
    { key: "age", label: "年龄" },
    { key: "pay0", label: "PAY_0" },
    { key: "bill", label: "账单金额", format: (v) => fmt.format(v) },
    { key: "paid", label: "还款金额", format: (v) => fmt.format(v) },
    { key: "defaulted", label: "是否违约", format: (v) => (v ? "违约" : "正常") }
  ]);
}

async function init() {
  try {
    const [taobao, credit] = await Promise.all([loadJson("./data/taobao-dashboard.json"), loadJson("./data/credit-dashboard.json")]);
    state.taobao = taobao;
    state.credit = credit;
    renderTaobao();
    renderCredit();
    qs("#statusText").textContent = "数据已加载";
  } catch (error) {
    qs("#statusText").textContent = "加载失败";
    console.error(error);
  }

  qsa(".nav-button").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
  qsa("[data-jump]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.jump)));
}

init();
