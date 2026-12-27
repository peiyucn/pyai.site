# 依赖与版本约束

> 所有依赖升级手动执行（E22）：无 `dependabot.yml`、无 security updates 自动 PR。收到 Dependabot 告警后手动升级、跑 `pnpm run verify`、提交。

## 运行时基线

- Node `>=24.9.0`（`package.json` 的 `engines.node`）；CI / 部署工作流都跑 Node 24。
- `@types/node` 固定在 Node 24 线（`^24.19.2`）：类型包必须与运行时的 Node 大版本一致，否则会用到运行时没有的 API（E8 / QG003 校验三者一致）。
- 包管理器 pnpm 11（`pnpm-workspace.yaml` 声明根目录是唯一包）；不使用 npm / yarn 安装。

## 已知安全覆盖（overrides）

均为构建期依赖，不进站点运行时的用户可见行为，升级只为告警清零：

| 包 | 版本 | 原因 |
|---|---|---|
| `source-map-js` | `^1.2.2` | 修 GHSA-68fv-2mgg-jv7q（索引节偏移导致事件循环 DoS）。多个上游（@tailwindcss/node / css-tree / postcss）各自声明旧范围，统一 override |
| `postcss-selector-parser` | `^7.1.8` | 修 GHSA-67xj-gfww-g738（选择器解析二次方复杂度导致 CPU 耗尽，advisory 的 patched 版本即 7.1.8；此前的 `^7.1.6` 修过同类风险）。@tailwindcss/typography 声明 6.x，这里跨大版本，只用于选择器解析，7.x 的 API 对解析用途兼容，由 build 验证兜底 |
| `fast-uri` | `^3.1.7` | 修 GHSA-hrr3-gc8f-f4qj（百分号编码八位组导致主机名大小写归一不一致） |
| `css-what` | `^8.1.0` | 修 GHSA-9j36-46c5-8qff / GHSA-4x64-245j-54h4 / GHSA-2xp8-p559-r942（深度嵌套选择器使 `parse()` / `stringify()` 递归爆栈、选择器分隔符未转义）。astro → svgo@4.1.0 与 css-select@6.0.0 都声明 `^7.0.0`，而 astro 最新 7.5.2 仍依赖 `svgo ^4.1.0`、svgo 最新即 4.1.0，升级上游无法清零，只能跨大版本 override。8.x 改为纯 ESM（7.x 是双格式），Node 24 下 `require()` 实测可加载，产物与 7.0.0 逐文件一致 |
| `css-select` | `^7.0.0` | 修 domutils 的 6 条告警（#51、#53–#57，patched 版本 4.1.0）。astro → svgo@4.1.0 声明 css-select `^6.0.0`，css-select@6.0.0 声明的 `domutils ^3.2.2` 锁到 3.2.2；astro 最新 7.5.3 仍依赖 `svgo ^4.1.0`、svgo 最新即 4.1.0，升级上游无法清零，只能跨大版本 override。css-select@7.0.0 依赖 `domutils ^4.0.2`，锁到 4.1.2（连带 domhandler 6、dom-serializer 3、nth-check 3）；svgo 只用 `is` / `selectAll` / `selectOne` 与自定义 adapter，7.x 接口兼容，由直接调用 svgo 与 astro `svgoOptimizer` 验证兜底 |

## 2026-11-22 告警清零

Dependabot alert #41–#44（astro / zod / fast-xml-parser）：

| 包 | 处理 | 结果 |
|---|---|---|
| `astro` | `^7.4.1` → `^7.4.13` | 修 XSS via attribute injection、@astrojs/node 图片端点越界读 |
| `zod` | 传递依赖升到 `4.6.7` | 修 oversized constrained collections 内存耗尽 |
| `fast-xml-parser` | 传递依赖升到 `5.12.1` | 修未闭合 stop-node 的二次方扫描 |

传递依赖用 `pnpm update zod fast-xml-parser --depth 100` 在各自声明范围内升级，没有新增 override。

## 2026-12-17 告警清零

Dependabot alert #47–#49（css-what），发布被安全门禁拦下两天（12-15、12-16），线上停在 12-14 的部署：

| 包 | 处理 | 结果 |
|---|---|---|
| `css-what` | 传递依赖 7.0.0 → 8.1.0（override 跨大版本） | 修两条 CWE-674 递归爆栈与一条 CWE-116 输出转义 |

仓库无 SVG 资产、`astro.config.ts` 未启用 SVG 优化，构建不经过 svgo；升级的兼容性由直接调用 `svgoOptimizer`、svgo 的 CJS 产物与 css-select 的 commonjs 产物在 Node 24 下加载验证兜底。

### semver（alert #50）

css-what 的 #47–#49 在 PR #16 合入后由 Dependabot 标记 fixed；同一时刻它对新锁文件开出 alert #50：

| 包 | 处理 | 结果 |
|---|---|---|
| `semver` | 传递依赖 7.8.5 → 7.8.6（`pnpm update semver@7.8.6 --depth 100`） | 修 GHSA-rfgr-cjwv-66j6（范围解析 ReDoS） |

`sharp@0.35.5`、`astro-eslint-parser@3.2.0`、`@typescript-eslint/typescript-estree@8.74.0`、`volar-service-typescript@0.0.71`、`typescript-auto-import-cache@0.3.6` 各自声明的范围都允许 7.8.6，未新增 override。只跑一次 `pnpm update semver --depth 100` 时 typescript-estree 仍留在 7.8.5，需显式指定版本再跑一次。

## 2026-12-27 告警清零

Dependabot alert #51–#57（postcss-selector-parser / domutils），发布被安全门禁拦下：2026-12-23 10:57（UTC）起连续 7 次 `publish` 的 `deploy` 失败，最后一次成功部署在 12-23 06:21（UTC），线上停在当时的版本：

| 包 | 处理 | 结果 |
|---|---|---|
| `postcss-selector-parser` | override `^7.1.6` → `^7.1.8`，锁文件 7.1.7 → 7.2.1 | 修 GHSA-67xj-gfww-g738（#52，medium，二次方复杂度） |
| `css-select` | 新增 override `^7.0.0`，锁文件 6.0.0 → 7.0.0；连带 domutils 3.2.2 → 4.1.2、domhandler 5.0.3 → 6.0.1、dom-serializer 2.0.0 → 3.2.0、domelementtype 2.3.0 → 3.0.0、entities 4.5.0 → 9.0.0、nth-check 2.1.1 → 3.0.1 | 修 domutils 的 6 条告警（#51、#53–#57：medium×4、high×2，patched 4.1.0） |

`domutils` 不直接 override，由 `css-select@7.0.0` 声明的 `^4.0.2` 解析到 4.1.2。仓库无 SVG 资产、`astro.config.ts` 未启用 SVG 优化，构建不经过 svgo；跨大版本兼容性由直接调用 svgo（含自定义 adapter 的选择器插件）、svgo 的 CJS 产物、astro 的 `svgoOptimizer`，以及 `postcss-selector-parser` 解析复杂选择器验证兜底。

## 构建脚本

`pnpm-workspace.yaml` 的 `allowBuilds` 只放行 `esbuild` / `sharp`（Astro 构建所需），新增需要构建脚本的依赖必须显式加白名单并说明理由。
