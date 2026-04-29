# 简历项目真实数据运行版

这个目录把简历中的两个项目做成了本地可运行的 Web 看板：

- 基于淘宝数据的大数据分析：真实淘宝广告/行为样本、行为漏斗、用户分层、实时窗口模拟、样本预览。
- 违约贷款的预测与分析：UCI 真实违约数据、EDA 分层、相关性特征重要性、基线风险评分和交互试算器。

## 运行

```bash
npm start
```

打开终端输出的地址，默认是：

```text
http://localhost:4173
```

## 数据

- `raw/taobao_rows*.json`：来自 Hugging Face `reczoo/TaobaoAd_x1` 的多段公开样本。
- `raw/UCI_Credit_Card.csv`：来自 UCI Default of Credit Card Clients 数据集的 CSV 镜像。
- `data/*.json`：由 `scripts/prepare-data.mjs` 从原始数据生成的前端看板数据。

重新生成聚合数据：

```bash
npm run prepare:data
```

## 数据来源

- TaobaoAd_x1: https://huggingface.co/datasets/reczoo/TaobaoAd_x1
- UCI Default of Credit Card Clients: https://archive.ics.uci.edu/dataset/350/default+of+credit+card+clients
- Hugging Face CSV mirror: https://huggingface.co/datasets/scikit-learn/credit-card-clients
