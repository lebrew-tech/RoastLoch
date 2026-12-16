# RoastLab

[Open RoastLab](https://lebrew-tech.github.io/RoastLab/) · [简体中文](README.zh-CN.md)

RoastLab is a coffee roasting journal that runs in the browser. Follow a RoastSee NEXT batch as it happens, replay its color changes, then add cupping notes and brew recipes. The two included roasts are real examples you can explore without a device.

## Follow a live roast

1. In **连接与导入** (Connect & Import), choose **打开 NEXT 上位机** to open the [RoastSee NEXT web console](https://lebrew-tech.github.io/RoastSee-NEXT-Console/). Keep both pages open in the same browser profile.
2. Use the console to connect to the device and start a roast. Click the live timer in RoastLab’s header to follow the active batch. Samples and milestones are saved automatically. Reading a history record in the console also sends the verified `NEXT-HISTORY-2` record to RoastLab.
3. To catch up mid-roast, choose **立即拉取当前炉次** in RoastLab or **同步到 RoastLab** in the console.

On an **Android tablet**, open the HTTPS console in a version of Chrome or Edge that supports [Web Bluetooth](https://developer.chrome.com/docs/capabilities/bluetooth). Turn on Bluetooth and allow the console to connect to NEXT. Keep the console and RoastLab visible in split screen if possible. If a background tab pauses, tap **同步到 RoastLab** in the console once the roast ends.

The two GitHub Pages sites share an origin and communicate through `BroadcastChannel`. For different local ports, enter the console URL, for example `http://127.0.0.1:8000/next_upper_computer.html`, **before** using the open button. This links the windows for `postMessage`. Allow the pop-up if prompted. The console must already be served at that address.

By default, RoastLab stores batches and edits only in this browser’s IndexedDB. Choose **导出全部备份 JSON** before clearing site data, switching browsers or moving between origins. Browser edits leave the bundled archive intact.

## Optional GitHub sync (computer ↔ Android tablet or phone)

1. [Create a GitHub repository](https://github.com/new) for your data, such as `yourname/roastlab-data`. Choose **Private** to keep logs private or **Public** to share your roast logs openly, and add a README to initialize the default branch.
2. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new). Under **Only select repositories**, select just the data repository. Grant only [**Contents: Read and write**](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents) under repository permissions.
3. On each device, open the same RoastLab URL and go to **连接与导入 → 跨设备同步（GitHub 仓库）**. Enter the same repository, an existing branch (default `main`) and a token for that repository. Choose **测试连接** (Test connection), then **保存并同步** (Save and sync).

Enable **保存或收炉后自动同步** to sync when the page opens, the network reconnects, you save or delete a batch, a NEXT roast ends or a device history record arrives. Live samples stay local during capture. Before switching devices, tap **云同步** in the header and wait for success. If the other device already has RoastLab open, tap **云同步** there to fetch updates.

Curves, notes, cupping scores and brews sync under `roastlab-sync/`. Untouched examples stay out of the data repository. **The latest edit wins for the entire batch**, with local edits winning ties. Deletions propagate too. A later edit with the same ID can restore a deleted batch. Avoid editing one batch on two devices at once.

The browser stores the token in `localStorage`, which scripts on the same origin can read. Use trusted devices and sites only. JSON backups exclude sync settings and deletion markers. **断开同步（清除 Token）** removes the local configuration and keeps your batches. To revoke the token, use GitHub.

## Explore the archive

- Replay Agtron color, rate of change and crack activity at 1×, 4× or 12×. Compare two batches from the start or align them at first crack.
- Track bean origin, green and roasted weights, development time ratio, cupping scores, TDS and extraction yield.
- Import NEXT Live, Curve or history files, overlay Artisan temperatures, or enter a batch manually. Export a Markdown card, a full JSON record or a backup of the collection.

## Develop locally

Use Node.js 22.12+ and npm. Run the following from the repository root.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. To run the offline tests and preview the production build, use a second terminal.

```sh
npm test
npm run build
npm run preview
```

The Pages workflow tests and builds on pushes to `main` or a manual run. Choose **GitHub Actions** as the Pages source. The workflow deploys `dist/` under `/RoastLab/`.

## Import with the CLI

Replace the example filenames with your exports. Run only the commands that match the files you have.

```sh
node tools/ingest_roast.mjs batch.roast-record.json
node tools/ingest_roast.mjs next-live.csv --packets next-packets.csv --infer --meta meta.json
node tools/ingest_roast.mjs next-curve.csv --roast 2 --artisan temperatures.csv
node tools/ingest_roast.mjs --refresh
node tools/ingest_roast.mjs --help
```

- A multi-batch file imports all batches by default. Select one with `--roast` when pairing it with a temperature file or packet log.
- `--meta` accepts a JSON object such as `{"id":"batch-42","bean":{"name":"Guji"},"roast":{"greenWeight":250}}`. Explicit milestones take precedence. `--infer` can estimate missing milestones from distance, color and audio and records the reasoning in the notes.
- An existing ID stops the import. Add `--replace` only to update that same batch.
- `--refresh` rebuilds the JSON index, Markdown cards and both Markdown indexes from the static records. For an extra copy, set `ROASTLAB_MARKDOWN_DIR` or pass `--markdown-dir ./cards`. Use a dedicated directory. Refreshes replace generated cards and remove cards for deleted records.

**Check before publishing.** Files imported into `public/data/roasts/` are included in the website. Anyone with repository access can also read the generated cards in `markdown/`.

## Project structure

| Path | Contents |
| --- | --- |
| `src/` | Browser UI, charts, NEXT connection and IndexedDB storage |
| `shared/` | Record schema, import, inference and synchronization logic |
| `public/data/roasts/` | Static JSON records and index |
| `markdown/` | Generated [batch index](markdown/index.md) and cards |
| `tools/ingest_roast.mjs` | Command-line importer |
| `tests/` | Offline Node.js tests |

## License

RoastLab is released under the [MIT License](LICENSE). See [NOTICE](NOTICE) for third-party software and font credits.
