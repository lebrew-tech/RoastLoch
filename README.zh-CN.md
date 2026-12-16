# RoastLab 烘焙年鉴

[在线打开 RoastLab](https://lebrew-tech.github.io/RoastLab/) · [English](README.md)

RoastLab 是一本保存在浏览器里的咖啡烘焙年鉴。烘焙时可以跟踪 RoastSee NEXT 的实时曲线，烘焙后可以回放豆色变化、对比炉次，再补上杯测和冲煮记录。没有设备时，可以直接浏览内置的两锅实测样例。

## 同步 NEXT 网页上位机

1. 进入 **连接与导入**，点击 **打开 NEXT 上位机**。在同一个浏览器的同一份用户配置中，同时保持 RoastLab 和 [RoastSee NEXT 网页上位机](https://lebrew-tech.github.io/RoastSee-NEXT-Console/) 打开。
2. 在上位机中连接设备并开始烘焙。点击 RoastLab 顶部的实时计时即可查看本炉曲线，采样和里程碑会自动保存。在上位机中读取单条设备历史时，通过校验的 `NEXT-HISTORY-2` 记录也会同步过来。
3. 如果中途打开页面，可以在 RoastLab 点击 **立即拉取当前炉次**，或在上位机点击 **同步到 RoastLab**，补齐已有采样。

**Android 平板**上可用支持 [Web Bluetooth](https://developer.chrome.com/docs/capabilities/bluetooth) 的 Chrome 或 Edge 打开 HTTPS 版上位机，开启蓝牙并授权连接 NEXT。建议分屏显示上位机和 RoastLab。如果后台页暂停接收数据，收炉后在上位机点一次 **同步到 RoastLab**。

两个 GitHub Pages 页面同源，可通过 `BroadcastChannel` 通信。本地调试时若两个页面端口不同，请先启动上位机网页服务，在 RoastLab 填入实际地址，例如 `http://127.0.0.1:8000/next_upper_computer.html`，再通过 **打开 NEXT 上位机** 建立窗口关联，供 `postMessage` 跨端口通信。如果浏览器拦截弹窗，请允许打开。

默认只在当前浏览器的 IndexedDB 中保存炉次和手动修改。清除站点数据、更换浏览器或切换网站地址前，请先 **导出全部备份 JSON**。网页操作不会改动内置静态档案。

## 可选的 GitHub 跨设备同步（电脑 ↔ Android 平板或手机）

1. 在 GitHub [新建仓库](https://github.com/new)，例如 `yourname/roastlab-data`。想自己保存选 **Private**，想公开分享烘豆数据选 **Public**，勾选添加 README，让默认分支有一次初始提交。
2. 创建 [Fine-grained personal access token](https://github.com/settings/personal-access-tokens/new)。在 **Only select repositories** 中只选上一步的数据仓库，仓库权限仅添加 [**Contents: Read and write**](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents)。
3. 在每台设备打开同一 RoastLab 网址，进入 **连接与导入 → 跨设备同步（GitHub 仓库）**。填写同一仓库名、已有分支（默认 `main`）和有权访问该仓库的 Token，点击 **测试连接**，再点 **保存并同步**。

勾选 **保存或收炉后自动同步** 后，打开页面、恢复联网、保存或删除炉次、NEXT 收炉或接收设备历史时都会同步。实时采样不会逐帧上传。换设备前可点击顶栏 **云同步**，等同步成功后再在另一端打开记录本。若另一端已打开，点 **云同步** 即可获取更新。

同步内容包括曲线、手记、杯测和冲煮记录，存放在数据仓库的 `roastlab-sync/` 下。未修改的内置样例不会上传。**同一炉次按整锅更新时间取舍**，时间相同时本机优先。删除也会同步，删除后更新的同 ID 记录可以恢复。请避免两端同时编辑同一锅。

Token 保存在当前浏览器的 `localStorage`，同源网页脚本可读取。只在可信设备和站点上配置。同步配置与删除标记均不进入 JSON 备份。**断开同步（清除 Token）** 会清除本机配置并保留炉次，若要撤销 Token，请到 GitHub 操作。

## 功能

- 以 1×、4×、12× 回放 Agtron 色值、变化率和爆裂活动。双炉对比可按开炉时间或一爆时间对齐。
- 记录豆种、产地、生熟重、发展率、杯测评分、冲煮 TDS 和萃取率。
- 支持导入 NEXT Live、Curve、设备历史，叠加 Artisan 温度曲线，也可手动录入。支持导出 Markdown 卡片、单炉 JSON 和全部炉次备份。

## 本地开发与测试

准备 Node.js 22.12 或更高版本及 npm，在仓库根目录执行以下命令。

```sh
npm ci
npm run dev
```

打开 Vite 在终端显示的地址。另开一个终端即可运行离线测试、构建并预览生产版本。

```sh
npm test
npm run build
npm run preview
```

将仓库的 Pages 发布源设为 **GitHub Actions**。推送至 `main` 或手动触发工作流后，流程会测试、构建并将 `dist/` 部署到 `/RoastLab/` 子路径。

## 命令行导入

按手头文件选择命令，将示例文件名改为实际路径。

```sh
node tools/ingest_roast.mjs batch.roast-record.json
node tools/ingest_roast.mjs next-live.csv --packets next-packets.csv --infer --meta meta.json
node tools/ingest_roast.mjs next-curve.csv --roast 2 --artisan temperatures.csv
node tools/ingest_roast.mjs --refresh
node tools/ingest_roast.mjs --help
```

- 多炉文件默认全部导入。配套温度文件或通信日志只对应一炉时，使用 `--roast` 选定炉号或 ID。
- `--meta` 接收 JSON 对象，例如 `{"id":"batch-42","bean":{"name":"古吉"},"roast":{"greenWeight":250}}`。显式填写的节点优先。`--infer` 可根据测距、色值和音频估算缺失节点，并在备注中注明推断依据。
- 同 ID 默认拒绝写入。确认要更新同一炉时才添加 `--replace`。
- `--refresh` 从静态档案重建 JSON 索引、Markdown 卡片和两份 Markdown 索引。需要额外镜像时，显式传入 `--markdown-dir ./cards` 或设置环境变量 `ROASTLAB_MARKDOWN_DIR`。请使用专用目录，刷新时会覆盖生成的卡片，并移除已删除炉次的旧卡片。

**发布前请检查数据。** `public/data/roasts/` 内的炉次会随网站一起发布，仓库读者也能看到 `markdown/` 内的卡片。

## 项目结构

| 路径 | 内容 |
| --- | --- |
| `src/` | 网页界面、图表、NEXT 连接与 IndexedDB 存储 |
| `shared/` | 档案格式、文件解析、节点推断与同步逻辑 |
| `public/data/roasts/` | 静态 JSON 档案和索引 |
| `markdown/` | 自动生成的[炉次索引](markdown/index.md)和卡片 |
| `tools/ingest_roast.mjs` | 命令行导入工具 |
| `tests/` | Node.js 离线测试 |

## 许可

RoastLab 采用 [MIT 许可证](LICENSE)。第三方库及字体的授权说明见 [NOTICE](NOTICE)。
