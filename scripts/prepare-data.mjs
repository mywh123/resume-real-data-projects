import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const rawDir = join(root, "raw");
const outDir = join(root, "data");

const behaviorLabels = {
  1: "浏览/点击",
  2: "收藏",
  3: "加购",
  4: "购买"
};

const genderLabels = {
  1: "男",
  2: "女"
};

function pct(n, d, digits = 2) {
  return d ? Number(((n / d) * 100).toFixed(digits)) : 0;
}

function round(n, digits = 2) {
  return Number(Number(n || 0).toFixed(digits));
}

function topEntries(map, limit = 10) {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name, value]) => ({ name: String(name), value: round(value) }));
}

function pearson(xs, ys) {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i += 1) {
    const x = xs[i] - mx;
    const y = ys[i] - my;
    num += x * y;
    dx += x * x;
    dy += y * y;
  }
  return dx && dy ? num / Math.sqrt(dx * dy) : 0;
}

function auc(labels, scores) {
  const pairs = scores.map((score, i) => ({ score, label: labels[i] })).sort((a, b) => a.score - b.score);
  const positives = labels.reduce((a, b) => a + b, 0);
  const negatives = labels.length - positives;
  if (!positives || !negatives) return 0;
  let rankSum = 0;
  for (let i = 0; i < pairs.length; i += 1) {
    if (pairs[i].label) rankSum += i + 1;
  }
  return (rankSum - (positives * (positives + 1)) / 2) / (positives * negatives);
}

function bucket(value, ranges) {
  const match = ranges.find((r) => value >= r[0] && value < r[1]);
  return match ? match[2] : ranges[ranges.length - 1][2];
}

function parseCsv(csv) {
  const lines = csv.trim().split(/\r?\n/);
  const headers = lines.shift().split(",").map((h) => h.replace(/^"|"$/g, ""));
  return lines.map((line) => {
    const values = line.split(",");
    return Object.fromEntries(headers.map((h, i) => [h, Number(values[i])]));
  });
}

function groupRate(rows, keyFn, labelFn = (v) => v) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    const entry = groups.get(key) || { key, label: labelFn(key), total: 0, bad: 0 };
    entry.total += 1;
    entry.bad += row["default.payment.next.month"];
    groups.set(key, entry);
  }
  return [...groups.values()]
    .sort((a, b) => String(a.key).localeCompare(String(b.key), "zh-Hans-CN", { numeric: true }))
    .map((g) => ({ name: String(g.label), total: g.total, defaultRate: pct(g.bad, g.total), bad: g.bad }));
}

function buildTaobao() {
  const files = readdirSync(rawDir).filter((file) => /^taobao_rows.*\.json$/.test(file));
  const batches = files.map((file) => JSON.parse(readFileSync(join(rawDir, file), "utf8")));
  const rows = batches.flatMap((batch) => batch.rows.map((item) => item.row));
  const totalSourceRows = batches[0]?.num_rows_total || rows.length;

  const behaviorCounts = new Map();
  const categoryValue = new Map();
  const ageGroups = new Map();
  const genderGroups = new Map();
  const stream = [];

  for (const [index, row] of rows.entries()) {
    const history = String(row.btag_his || "")
      .split("^")
      .filter(Boolean)
      .map(Number);
    for (const code of history) {
      behaviorCounts.set(behaviorLabels[code] || `行为${code}`, (behaviorCounts.get(behaviorLabels[code] || `行为${code}`) || 0) + 1);
    }
    const current = behaviorLabels[row.btag] || `行为${row.btag}`;
    behaviorCounts.set(current, (behaviorCounts.get(current) || 0) + 1);

    const value = Number(row.price || 0) * (1 + history.filter((x) => x === 4).length);
    categoryValue.set(row.cate_id, (categoryValue.get(row.cate_id) || 0) + value);

    const ageKey = `年龄层 ${row.age_level}`;
    const age = ageGroups.get(ageKey) || { name: ageKey, impressions: 0, clicks: 0, buys: 0 };
    age.impressions += 1;
    age.clicks += Number(row.clk || 0);
    age.buys += history.filter((x) => x === 4).length;
    ageGroups.set(ageKey, age);

    const gender = genderLabels[row.final_gender_code] || "未知";
    const genderEntry = genderGroups.get(gender) || { name: gender, impressions: 0, clickRate: 0, clicks: 0 };
    genderEntry.impressions += 1;
    genderEntry.clicks += Number(row.clk || 0);
    genderGroups.set(gender, genderEntry);

    stream.push({
      id: index + 1,
      userId: row.userid,
      category: row.cate_id,
      brand: row.brand || "无品牌",
      price: round(row.price, 4),
      clicked: Boolean(row.clk),
      behavior: current,
      historyDepth: history.length,
      ageLevel: row.age_level,
      cityLevel: row.new_user_class_level,
      minute: index
    });
  }

  const clicks = rows.reduce((sum, row) => sum + Number(row.clk || 0), 0);
  const avgHistoryDepth = stream.reduce((sum, row) => sum + row.historyDepth, 0) / stream.length;
  const ageChart = [...ageGroups.values()].map((g) => ({
    ...g,
    clickRate: pct(g.clicks, g.impressions),
    buyEvents: g.buys
  }));
  const genderChart = [...genderGroups.values()].map((g) => ({
    ...g,
    clickRate: pct(g.clicks, g.impressions)
  }));

  const dashboard = {
    source: {
      name: "reczoo/TaobaoAd_x1",
      url: "https://huggingface.co/datasets/reczoo/TaobaoAd_x1",
      note: "公开淘宝广告点击与用户历史行为数据，字段已脱敏。项目使用多段 offset 的真实样本生成可运行演示。"
    },
    kpis: [
      { label: "真实样本行", value: rows.length.toLocaleString("zh-CN"), detail: `源数据集约 ${totalSourceRows.toLocaleString("zh-CN")} 行` },
      { label: "样本点击率", value: `${pct(clicks, rows.length)}%`, detail: `${clicks} 次点击 / ${rows.length} 次曝光` },
      { label: "独立用户", value: new Set(rows.map((row) => row.userid)).size.toLocaleString("zh-CN"), detail: "按脱敏 userid 统计" },
      { label: "平均历史深度", value: round(avgHistoryDepth, 1), detail: "btag_his 行为链平均长度" }
    ],
    behaviorFunnel: topEntries(behaviorCounts, 4),
    topCategories: topEntries(categoryValue, 10),
    ageChart,
    genderChart,
    stream: stream.slice(0, 80),
    rawPreview: stream.slice(0, 12)
  };

  writeFileSync(join(outDir, "taobao-dashboard.json"), JSON.stringify(dashboard, null, 2));
}

function buildCredit() {
  const rows = parseCsv(readFileSync(join(rawDir, "UCI_Credit_Card.csv"), "utf8"));
  const labels = rows.map((row) => row["default.payment.next.month"]);
  const featureNames = ["LIMIT_BAL", "AGE", "PAY_0", "PAY_2", "PAY_3", "BILL_AMT1", "BILL_AMT2", "PAY_AMT1", "PAY_AMT2"];
  const correlations = featureNames.map((name) => {
    const values = rows.map((row) => row[name]);
    return { name, correlation: pearson(values, labels) };
  });
  const weights = Object.fromEntries(correlations.map((item) => [item.name, item.correlation]));
  const means = Object.fromEntries(featureNames.map((name) => [name, rows.reduce((sum, row) => sum + row[name], 0) / rows.length]));
  const stds = Object.fromEntries(featureNames.map((name) => {
    const mean = means[name];
    return [name, Math.sqrt(rows.reduce((sum, row) => sum + (row[name] - mean) ** 2, 0) / rows.length) || 1];
  }));
  const scores = rows.map((row) => {
    const raw = featureNames.reduce((sum, name) => sum + ((row[name] - means[name]) / stds[name]) * weights[name], 0);
    return 1 / (1 + Math.exp(-raw * 4.5));
  });
  const threshold = 0.5;
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (let i = 0; i < rows.length; i += 1) {
    const predicted = scores[i] >= threshold ? 1 : 0;
    const actual = labels[i];
    if (predicted && actual) tp += 1;
    if (predicted && !actual) fp += 1;
    if (!predicted && actual) fn += 1;
  }
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  const modelAuc = auc(labels, scores);

  const defaultCount = labels.reduce((sum, value) => sum + value, 0);
  const limitRanges = [
    [0, 50000, "<5万"],
    [50000, 100000, "5-10万"],
    [100000, 200000, "10-20万"],
    [200000, 500000, "20-50万"],
    [500000, Infinity, "50万+"]
  ];
  const ageRanges = [
    [0, 26, "25岁及以下"],
    [26, 35, "26-34岁"],
    [35, 45, "35-44岁"],
    [45, 55, "45-54岁"],
    [55, Infinity, "55岁+"]
  ];

  const importances = correlations
    .map((item) => ({ name: item.name, value: round(Math.abs(item.correlation) * 100, 2), direction: item.correlation > 0 ? "正相关" : "负相关" }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  const dashboard = {
    source: {
      name: "UCI Default of Credit Card Clients",
      url: "https://archive.ics.uci.edu/dataset/350/default+of+credit+card+clients",
      mirror: "https://huggingface.co/datasets/scikit-learn/credit-card-clients",
      note: "公开真实违约数据，含 30,000 名客户的授信、账单、还款状态与下月违约标签。"
    },
    kpis: [
      { label: "样本量", value: rows.length.toLocaleString("zh-CN"), detail: "UCI 真实公开数据" },
      { label: "违约率", value: `${pct(defaultCount, rows.length)}%`, detail: `${defaultCount.toLocaleString("zh-CN")} 个违约样本` },
      { label: "基线 AUC", value: round(modelAuc, 3), detail: "基于相关系数 scorecard 的可运行基线" },
      { label: "F1-score", value: round(f1, 3), detail: `Precision ${round(precision, 3)} / Recall ${round(recall, 3)}` }
    ],
    model: {
      threshold,
      auc: round(modelAuc, 4),
      precision: round(precision, 4),
      recall: round(recall, 4),
      f1: round(f1, 4),
      means,
      stds,
      weights
    },
    defaultByLimit: groupRate(rows, (row) => bucket(row.LIMIT_BAL, limitRanges)),
    defaultByAge: groupRate(rows, (row) => bucket(row.AGE, ageRanges)),
    defaultByPayStatus: groupRate(rows, (row) => row.PAY_0, (key) => `PAY_0=${key}`),
    education: groupRate(rows, (row) => row.EDUCATION, (key) => `教育${key}`),
    importances,
    rawPreview: rows.slice(0, 12).map((row) => ({
      id: row.ID,
      limit: row.LIMIT_BAL,
      age: row.AGE,
      pay0: row.PAY_0,
      bill: row.BILL_AMT1,
      paid: row.PAY_AMT1,
      defaulted: row["default.payment.next.month"]
    }))
  };

  writeFileSync(join(outDir, "credit-dashboard.json"), JSON.stringify(dashboard, null, 2));
}

buildTaobao();
buildCredit();
console.log("Generated dashboard JSON files in data/");
