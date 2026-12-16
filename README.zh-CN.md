[简体中文](README.zh-CN.md) | [English](README.md)

<sub>LeBrew × Loched · Coffee Roast Journal & AI MCP</sub>

<h1>RoastLoch 咖啡烘焙记录本</h1>

**会呼吸的咖啡烘焙年鉴：直连 RoastSee NEXT 实时曲线、豆色回放、双炉对比、跨端 GitHub 同步，以及面向 AI 客户端的标准 MCP 服务。**

[![打开 RoastLoch 记录本](https://img.shields.io/badge/%E6%89%93%E5%BC%80%20RoastLoch%20%E8%AE%B0%E5%BD%95%E6%9C%AC-lebrew--tech.github.io-c65d2e?style=for-the-badge&logo=googlechrome&logoColor=white)](https://lebrew-tech.github.io/RoastLoch/)
[![打开 NEXT 网页上位机](https://img.shields.io/badge/%E6%89%93%E5%BC%80%20NEXT%20%E7%BD%91%E9%A1%B5%E4%B8%8A%E4%BD%8D%E6%9C%BA-lebrew--tech.github.io-6b45dd?style=for-the-badge&logo=googlechrome&logoColor=white)](https://lebrew-tech.github.io/RoastSee-NEXT-Console/)
[![开源烘焙数据示例](https://img.shields.io/badge/%E5%BC%80%E6%BA%90%E7%83%98%E7%84%99%E6%95%B0%E6%8D%AE-Loched12%2Froastlab--data-2b6f66?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Loched12/roastlab-data)

<p>
  <img alt="ZH / EN" src="https://img.shields.io/badge/UI-%E4%B8%AD%E8%8B%B1%E5%8F%8C%E8%AF%AD%20ZH%20%2F%20EN-c65d2e?style=flat-square">
  <img alt="RoastSee NEXT" src="https://img.shields.io/badge/RoastSee%20NEXT-BroadcastChannel%20Live-6b45dd?style=flat-square">
  <img alt="GitHub Sync" src="https://img.shields.io/badge/GitHub%20Sync-Desktop%20%E2%86%94%20Android-2b6f66?style=flat-square">
  <img alt="MCP Server" src="https://img.shields.io/badge/MCP-roastloch--mcp%20(7%20Tools)-181717?style=flat-square">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-green?style=flat-square">
</p>

<img src="assets/roastloch-hero.jpg" width="100%" alt="RoastLoch · LeBrew × Loched 咖啡烘焙记录本封面视觉" />

RoastLoch 是一本直接运行在浏览器里的咖啡烘焙记录本。没有电脑也能先逛自带的两锅 **RoastSee NEXT 实测档案**（埃塞俄比亚小粒花魁 · 日晒、哥伦比亚弗罗里达庄园 · 发酵水洗）；连上 **RoastSee NEXT 网页上位机**后，每炉的 Agtron、ROR、音频强度、黄点 / 一爆 / 二爆 / 下豆节点、生熟重、失重率、发展率 DTR 与杯测手记会自动成档。

顶栏 **EN** / **中文** 按钮可随时切换界面语言并记住选择；链接附带 `?lang=en` 或 `?lang=zh` 时优先按链接语言打开。豆名、风味词与冲煮笔记保留原文。

## 界面预览

| 中文记录本（Logbook） | English Logbook |
|---|---|
| ![RoastLoch 中文主界面](screenshots/roastloch-zh.png) | ![RoastLoch English UI](screenshots/roastloch-en.png) |

### 双炉叠加对比（Compare View）

![RoastLoch 双炉对比界面](screenshots/compare-zh.png)

## 与 RoastSee NEXT 网页上位机的联动关系

**NEXT 网页上位机**与 **RoastLoch** 分工明确、同浏览器无缝串联，分别负责「连硬件采实时数据」与「留档、对比、跨端同步、喂给 AI」：

```mermaid
flowchart LR
  NEXT["RoastSee NEXT\nBLE / UART0"] --> Console["NEXT 网页上位机\n实时曲线 / 节点 / 历史读取"]
  Console -->|"一键打开 & 实时推送\nBroadcastChannel / postMessage"| RoastLoch["RoastLoch 记录本\n烘焙档案 / 双炉对比 / 豆色回放"]
  RoastLoch <-->|"双向同步（可选）\nroastlab-sync/"| GH["个人 GitHub 数据仓\n电脑 ↔ Android 平板"]
  GH --> MCP["roastloch-mcp\nAI 分析 / 复盘 / 笔记写入"]
  Archive["本地静态档案\npublic/data/roasts/"] --> MCP
```

| 环节 | 负责项目 | 它为你做什么 | 一键入口 |
|---|---|---|---|
| **1. 设备采集** | [RoastSee NEXT 网页上位机](https://github.com/lebrew-tech/RoastSee-NEXT-Console) | 通过 Web Bluetooth / Web Serial 直连 NEXT，画四条实时曲线，读取校准后的 `NEXT-HISTORY-2` 历史，工具栏一键 **打开 RoastLoch** / **同步到 RoastLoch** | [打开 NEXT 网页上位机](https://lebrew-tech.github.io/RoastSee-NEXT-Console/) |
| **2. 烘焙归档** | **RoastLoch**（本仓库） | 接收上位机实时帧与收炉汇总，计算失重率 / DTR，提供 1×/4×/12× 豆色回放、双炉曲线对齐对比、杯测评分与冲煮参数记录 | [打开 RoastLoch](https://lebrew-tech.github.io/RoastLoch/) |
| **3. 跨端与 AI** | GitHub Sync + `roastloch-mcp` | 可选把烘豆数据写回你的私人或开源 GitHub 仓库（如 [Loched12/roastlab-data](https://github.com/Loched12/roastlab-data)），让桌面、Android 平板和 AI 客户端共享同一份实测记录 | 见下方 [GitHub 同步](#可选的-github-跨设备同步电脑--android-平板或手机) 与 [MCP 接入](#通过-mcp-接入-ai) |

## 同步 NEXT 网页上位机

1. 在 RoastLoch 进入 **连接与导入**，点击 **打开 NEXT 上位机**；或在上位机顶部直接点击 **打开 RoastLoch**。请在同一浏览器的同一用户配置下同时打开两个页面。
2. 在上位机连接 RoastSee NEXT 并开始烘焙。点击 RoastLoch 顶栏的实时计时即可跟随本炉曲线，采样和里程碑会在收炉时自动入库；在上位机读取单条设备历史时，通过校验的 `NEXT-HISTORY-2` 记录也会同步到 RoastLoch。
3. 中途打开页面时，可在 RoastLoch 点 **立即拉取当前炉次**，或在上位机点 **同步到 RoastLoch** 补齐已有采样。

**Android 平板使用**：使用支持 [Web Bluetooth](https://developer.chrome.com/docs/capabilities/bluetooth) 的 Chrome 或 Edge 打开 HTTPS 版上位机，授权连接 NEXT，建议分屏同时打开上位机和 RoastLoch。如果后台标签页暂停接收数据，收炉后在上位机点一次 **同步到 RoastLoch** 即可把整炉补送过来。

两个 GitHub Pages 站点同在 `https://lebrew-tech.github.io`，默认通过 `BroadcastChannel` 实时互通；本地开发跨端口调试时，在 **连接与导入** 先填入上位机地址（例如 `http://127.0.0.1:8000/next_upper_computer.html`）再点 **打开 NEXT 上位机** 建立窗口关联，即可走校验过的 `postMessage` 通道（若浏览器拦截弹窗请允许打开）。

默认情况下，炉次和手动修改只保存在当前浏览器的 IndexedDB。清除站点数据、更换浏览器或切换域名之前，请先 **导出全部备份 JSON**；页面操作不会修改仓库自带的静态档案。由 RoastLab 更名为 RoastLoch 后，底层存储名与同步目录保持向后兼容，同浏览器同源下原有记录无需迁移，已有 GitHub 数据仓库也无需改名。

## 可选的 GitHub 跨设备同步（电脑 ↔ Android 平板或手机）

> 这就是从“只存本机”升级为“电脑烘完、平板查看、甚至公开分享数据集或给 AI 读取”的桥梁：代码仓库归代码，你的个人烘焙数据存在你自己的 GitHub 仓库里。

1. 在 GitHub [新建仓库](https://github.com/new)，例如 `yourname/roastlab-data`。只想自己保存选 **Private**，想开源分享烘豆数据选 **Public**（例如作者公开仓库 [Loched12/roastlab-data](https://github.com/Loched12/roastlab-data)），并勾选添加 README 让默认分支完成首次提交。
2. 创建 [Fine-grained personal access token](https://github.com/settings/personal-access-tokens/new)。在 **Only select repositories** 里只勾选上一步的数据仓库，在 **Repository permissions** 中仅授予 [**Contents: Read and write**](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents)。
3. 在电脑和 Android 平板上打开同一 RoastLoch 网址，进入 **连接与导入 → 跨设备同步（GitHub 仓库）**，填入同一仓库名（如 `Loched12/roastlab-data`）、分支（默认 `main`）和 Token，点击 **测试连接**，再点 **保存并同步**。

开启 **保存或收炉后自动同步** 后，打开页面、网络恢复、保存或删除炉次、NEXT 收炉以及收到设备历史时会自动同步（实时采集过程中不逐帧上传）。换设备前看顶栏 **云同步** 提示成功，另一端打开或轻点 **云同步** 即可拉取最新记录。

同步文件存放在数据仓库的 `roastlab-sync/` 目录下，未改动的内置样例不会污染你的仓库。**同一炉次按整锅更新时间取舍**，时间相同时本机优先；删除同样会同步。Token 仅保存在浏览器 `localStorage`，只在可信设备上配置，JSON 备份不会导出 Token 或同步配置。点击 **断开同步（清除 Token）** 会清除本机配置并保留炉次。

## 通过 MCP 接入 AI

RoastLoch 自带零依赖标准 **MCP（Model Context Protocol）stdio 服务端**（`mcp/server.mjs` / `roastloch-mcp`），支持 **Claude Desktop、Cursor、Codex、Antigravity** 等客户端直接读取你的烘焙曲线、多炉差值、一爆密度分析，并在你授权写入时追加杯测笔记与冲煮记录。

### 1. 准备与启动命令

需要 **Node.js 22+**（无需 `npm install` 即可直接运行 `mcp/server.mjs`；若需全局 `roastloch-mcp` 命令，可在仓库目录执行一次 `npm link`）。

**模式 A：直连公开/个人 GitHub 数据仓库（推荐，无需本地同步文件）**

以下示例直连只读公开示例库 `Loched12/roastlab-data`；如需写入杯测或冲煮笔记，改用你自己的仓库并补充 `ROASTLOCH_GITHUB_TOKEN` 与 `ROASTLOCH_ALLOW_WRITE: "1"`：

```json
{
  "mcpServers": {
    "roastloch": {
      "command": "node",
      "args": ["/你的绝对路径/RoastLoch/mcp/server.mjs"],
      "env": {
        "ROASTLOCH_GITHUB_REPO": "Loched12/roastlab-data",
        "ROASTLOCH_GITHUB_BRANCH": "main"
      }
    }
  }
}
```

**模式 B：读取本地仓库档案（默认只读 `public/data/roasts/`）**

```json
{
  "mcpServers": {
    "roastloch": {
      "command": "roastloch-mcp"
    }
  }
}
```

> 网页端的 **连接与导入 → AI / MCP 接入** 也提供了一键可复制的配置说明；源码根目录运行 `npm run --silent mcp` 可直接手动调试 stdio 服务端。

### 2. 提供的 MCP 工具与资源

| 类型 | 名称 | 说明 |
| --- | --- | --- |
| **只读工具** | `list_roasts` | 按日期倒序检索炉次摘要（支持关键词 `query` 与数量上限 `limit`） |
| **只读工具** | `get_roast` | 获取单炉完整指标与里程碑；原始采样默认关闭，传 `includeSamples: true` 按需下采样返回（2–400 点，默认 80） |
| **只读工具** | `compare_roasts` | 计算两炉之间的节点、色值、DTR、失重率与杯测分数差值（B − A） |
| **只读工具** | `analyze_roast` | 分析各阶段时长、Agtron 下降率、RoR 与一爆最密集 15 秒窗口（推断结果只读展示，不改写原始记录） |
| **写入工具** | `update_roast_notes` | 追加或替换杯测总分、风味词、六维评分与手记（默认 `notesMode: "append"`） |
| **写入工具** | `add_brew_log` | 按养豆天数追加冲煮记录（冲煮方式、粉水比、水温 °C、TDS %、萃取率 EY %、笔记） |
| **写入工具** | `update_roast_profile` | 更新豆种产地、处理法、生熟重、下豆 Agtron 与里程碑秒数 |
| **只读资源** | `roastloch://roasts` | 全部炉次摘要索引 |
| **只读资源** | `roastloch://roast/{id}` | 指定炉次的 Markdown 烘焙卡片 |

- **权限保护**：本地默认只读 `public/data/roasts`，仅当显式设置 `ROASTLOCH_ALLOW_WRITE=1` 或 `--allow-write` 时才允许写入；GitHub 模式未传 `ROASTLOCH_GITHUB_TOKEN` 时仅可只读公开库，写入或读私有库需提供仅含对应数据仓 **Contents: Read and write** 权限的 Token（建议放客户端 `env` 密钥配置，避免 `--token` 留在命令行历史）。AI 写回 GitHub 后，在网页点一下 **云同步** 即可同步到界面。
- **向后兼容**：旧客户端的 `roastlab-mcp` 命令、`roastlab://` URI 以及 `ROASTLAB_*` 环境变量继续可用，优先级低于对应的 `ROASTLOCH_*` 配置。

## 核心功能

- **多轨回放图表**：以 1×、4×、12× 回放 Agtron 色值曲线、变化率 RoR 与音频爆裂脉冲，底部豆色条随 OKLab 锚点动态演变；双击节点局部放大。
- **双炉对比**：支持按「开炉时间」或「一爆时间」两种对齐方式叠加对比两锅曲线与指标差值。
- **完整咖啡档案**：记录生豆产地、庄园、豆种、处理法、生熟重、失重率、发展率 DTR、六维杯测、TDS 与萃取率 EY。
- **多格式导入导出**：导入 NEXT Live、Curve、设备历史，叠加 Artisan 温度曲线或手动录入；导出 Markdown 卡片、单炉 JSON 与整本备份 JSON。

## 本地开发与测试

需要 Node.js 22.12+ 与 npm。Windows 可直接双击 `START_ROASTLOCH.cmd` 一键安装依赖（如首次）、测试并打开页面；手动启动流程：

```sh
npm ci
npm run dev
```

另一终端可运行离线单测、生产构建与本地预览：

```sh
npm test
npm run build
npm run preview
```

GitHub Pages 部署源设为 **GitHub Actions**。每次推送到 `main` 或手动触发工作流，会自动执行 `npm test` 与 `npm run build`，并将 `dist/` 部署到 `/RoastLoch/` 子路径。

## 命令行导入工具

```sh
node tools/ingest_roast.mjs batch.roast-record.json
node tools/ingest_roast.mjs next-live.csv --packets next-packets.csv --infer --meta meta.json
node tools/ingest_roast.mjs next-curve.csv --roast 2 --artisan temperatures.csv
node tools/ingest_roast.mjs --refresh
node tools/ingest_roast.mjs --help
```

- 多炉文件默认全部导入；配对单一温度日志或通信包时，用 `--roast` 指定炉号或 ID。
- `--meta` 可传入豆名、生熟重等元数据（显式节点优先）；`--infer` 可基于测距、色值与音频估算缺失里程碑并自动写入依据说明。
- 同 ID 冲突默认拒绝覆盖，确认更新时传 `--replace`。
- `--refresh` 从 `public/data/roasts/` 重建索引与 `markdown/` 卡片；若需同步输出到外部目录，传 `--markdown-dir ./cards` 或设置环境变量 `ROASTLOCH_MARKDOWN_DIR`。

> **发布前提示**：放入 `public/data/roasts/` 与 `markdown/` 的炉次会随公开仓库与 GitHub Pages 一起发布；私人记录请走浏览器本地存储或私有 GitHub 数据仓库。

## 项目结构

| 路径 | 内容 |
| --- | --- |
| `src/` | 网页界面、双语切换、多轨图表、NEXT 实时桥接、GitHub 同步与 IndexedDB 存储 |
| `shared/` | 档案格式规范、多源导入解析、里程碑推断、GitHub 同步、i18n 字典与 MCP 核心处理器 |
| `mcp/` | 零依赖 Node stdio MCP 服务端入口（`roastloch-mcp`） |
| `public/data/roasts/` | 静态实测 JSON 档案与总索引 |
| `markdown/` | CLI 自动生成的[炉次索引](markdown/index.md)与 Markdown 卡片 |
| `assets/` | 封面插图（`roastloch-hero.jpg`） |
| `screenshots/` | 中英文记录本与双炉对比界面实测截图 |
| `tools/ingest_roast.mjs` | 命令行导入与卡片生成器 |
| `tests/` | Node.js 离线回归测试套件（93 项通过） |

## 许可

RoastLoch 基于 [MIT 许可证](LICENSE)开源。封面图、界面截图及第三方依赖与字体声明见 [NOTICE](NOTICE)。
