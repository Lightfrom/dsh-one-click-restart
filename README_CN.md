# DeepSeek Harness 重启按钮

[![CI](https://github.com/Lightfrom/dsh-one-click-restart/actions/workflows/ci.yml/badge.svg)](https://github.com/Lightfrom/dsh-one-click-restart/actions/workflows/ci.yml)

侧栏底部、**设置** 旁边的「重启」按钮。安装、更新或卸载插件后一般要重启才能生效；
点一下，DeepSeek Harness 退出并重新启动，新实例就绪后页面自动刷新。

[English documentation](README.md)

## 项目概述

DeepSeek Harness 界面里没有重启自身的能力，而装卸或更新插件恰恰总要重启才能生效：
关掉窗口再打开应用是唯一的内置办法。本插件把这一整套动作收进一个按钮，并让浏览器页面
全程参与，因此重启的体验接近刷新页面，而不是丢失当前会话。

插件是一个普通的 DSH 插件包（bundle）。它随时可以在 **设置 → 插件** 里关掉；关掉后
按钮、路由和样式一起卸载，不需要重启应用。

## 核心功能

- **一键触发，无需确认。** 点击后立即开始重启。
- **页面不丢。** 按钮显示「重启中」，等待新实例上线后自动刷新到新进程。
- **两种启动方式都正确。** 桌面端重新拉起的是应用本身（而不是第二个无窗口 Host）；
  命令行 `dsh web` 启动则重放原命令行。两种方式都会先等旧监听器释放端口，再启动新
  实例，避免 `EADDRINUSE`。
- **端点有防护。** `/__local-restart` 下的两条路由都声明了框架的 `auth: 'required'`
  策略，由组合层自带的 `connection` 服务在插件 handler 之前完成 Host/Origin 校验
  与浏览器会话校验；本机其他进程无法探测或重启你的 Harness。
- **即时开关。** 配置项只有 `enabled`，切换后挂载或卸载插件行，无需重启。
- **双语。** 按钮、插件卡片和文案字典均提供简体中文与英文。

## 界面截图

重启按钮位于侧边栏底部，工作区列表之下、账号信息之上：

![侧边栏底部的重启按钮](assets/restart-button-sidebar.png)

## 系统架构

按"每一部分被允许做什么"拆成三块：

```
 浏览器页面                   Host 进程                    脱离的 helper
 ────────────                ────────────                 ─────────────────
 点击
   │ POST /__local-restart/restart
   ├────────────────────────▶ 围栏校验
   │                          拉起 helper ───────────────▶ 等待端口释放
   │ 202 Accepted                                           │
   │                         退出                            │ 关闭应用
   │ 轮询 GET /__local-restart/ping                        │ 重新启动
   │                          (已消失)                      ▼
   └──────────── 刷新 ◀──────────── 新实例开始监听 ─────────┘
```

- `index.js`（Host 半）：注册路由，并以"替换实例必须使用的启动方式"拉起 helper。
- `restart-helper.mjs`：以 `stdio: 'ignore'` 脱离父进程，因此能比被替换的进程活得更久。
  它关闭应用、等待端口、启动替换实例，并把每一步写进日志。
- `client.js`（Client 半）：注册侧栏按钮，执行"等待新实例 → 刷新页面"的循环。
- `restart-utils.mjs`：Host 半用到的无依赖小工具——单次重启守卫（重启进行中返回
  `409`）、以独占方式创建日志文件、只对已授权请求做限时读取请求体。

## 项目目录结构

```
dsh-one-click-restart/
├── .github/workflows/ci.yml   推送时执行语法检查、打包门禁与测试
├── assets/
│   ├── icon-180.png           商店卡片图标（位图）
│   ├── restart-button-sidebar-en.png  英文界面截图（README.md 使用）
│   └── restart-button-sidebar.png     中文界面截图（本文件使用）
├── client.js                  Client 半：侧栏按钮与刷新循环
├── cordis.patch.yml           插入插件行的 bundle patch
├── docs/verification.md       1.0.x 实际执行过的检查及结果
├── icon.svg                   插件卡片图标
├── index.js                   Host 半：带防护的重启端点与 helper 拉起
├── locale/
│   ├── en.json                插件卡片标题与描述（英文）
│   └── zh.json                插件卡片标题与描述（中文）
├── package.json               清单：exports、dsh.bundle、dsh.client
├── restart-helper.mjs         真正执行重启的脱离进程 helper
├── restart-utils.mjs          守卫、独占日志文件与限时请求体读取
├── scripts/verify-package.mjs `prepack` 使用的打包门禁
├── test/plugin.test.mjs       结构、i18n、依赖与敏感信息测试
├── CHANGELOG.md
├── CONTRIBUTING.md
├── LICENSE
├── README.md                  英文 README
├── README_CN.md               本文件
└── SECURITY.md
```

## 环境要求

- DeepSeek Harness 桌面端，或独立安装的 `dsh` 命令行。开发与实际联调在 Windows 上完成；
  helper 中的 POSIX 分支已实现，但尚未实际运行验证。随桌面端打包的 `dsh.cmd`
  会导出 `ELECTRON_RUN_AS_NODE=1`，因此通过它启动的实例会被判定为桌面 Host，
  重启时会重新拉起桌面应用，而不是重放该命令行。
- Node.js 20 及以上，用于开发与测试。插件本身运行在 Harness 内，只使用 `node:`
  内置模块和 `@deepseek-ai/schemastery`；后者由 Harness 自带，声明为 peer
  依赖而不是打进包里。

## 安装方法

插件尚未发布到 npm，请从打包产物或本仓库安装。以下每种方式最后都需要重启一次
Harness：bundle patch 在启动时组合。

**从打包好的 tarball 安装**（推荐；`pnpm add` 支持本地文件）。
从 [v1.1.2 Release](https://github.com/Lightfrom/dsh-one-click-restart/releases/tag/v1.1.2)
下载，同一个 Release 里还有 `SHA256SUMS.txt` 和源码 zip：

```bash
dsh plugin --profile desktop add ./dsh-one-click-restart-1.1.2.tgz
```

**从本仓库克隆后安装：**

```bash
git clone https://github.com/Lightfrom/dsh-one-click-restart.git
dsh plugin --profile desktop add ./dsh-one-click-restart
```

**发布到 npm 之后：**

```bash
dsh plugin --profile desktop add dsh-one-click-restart
```

把 `desktop` 换成你实际使用的 profile 名称（`dsh --profile <name>`）。

随后退出并重新启动 Harness，**设置** 旁边会出现按钮。如果你还装着本插件更早的开发版
（包名不同），请先卸载它，保证只注册一个重启按钮。

卸载：

```bash
dsh plugin --profile desktop remove dsh-one-click-restart
```

## 配置说明

插件行只有一个配置项：

| 配置项 | 默认值 | 含义 |
| --- | --- | --- |
| `enabled` | `true` | 注册按钮与重启路由；为 `false` 时不留任何残留。 |

**设置 → 插件 → 重启按钮** 开关的就是这一项，改动即时生效。也可以在 patch 文件里设置：

```yaml
- id: dsh-one-click-restart
  config:
    enabled: false
```

## 快速开始

1. 按上面的方法安装 bundle，然后重新启动 Harness。
2. 在侧栏底部找到 **重启**（英文界面为 **Restart**）。
3. 点击。文字变成「重启中」，窗口关闭，新实例开始监听后页面自动刷新。

重启需要数秒：应用要先完全退出，替换实例才会启动。helper 日志会记录每一步耗时。

## 使用方法

- **重启桌面应用**是主要场景：helper 通过应用自身的关闭路径退出应用，等待 Host 端口
  释放，再以正常窗口方式重新启动应用可执行文件。
- **从终端重启 `dsh web`** 时，重放原命令行与工作目录；启动它的终端无需处理。
- **演示前临时关闭**：**设置 → 插件 → 重启按钮 → 关**。

## API 说明

两条路由，均位于 `/__local-restart` 前缀下。它们只供页面内部使用，不构成公共 API。

| 方法 | 路径 | 响应 |
| --- | --- | --- |
| `GET` | `/__local-restart/ping` | 实例存活且调用方已授权时返回 `200 {"ok":true,"port":51885}` |
| `POST` | `/__local-restart/restart` | 已安排重启时返回 `202`，内容为 `{ok, port, helperPid, log}` |
| `POST` | `/__local-restart/restart` | 调用方没有会话凭证时 `401`；已有重启进行中时 `409`；方法不是 POST 时 `405` |
| 任意 | 该前缀下的其他路径 | `404` |

两条路由都声明了 `auth: 'required'`，由组合层的 `connection` 服务在
`webserver/authorize` 阶段完成 Host/Origin 与浏览器会话校验，校验通过后才会进入本插件
的 handler，因此插件不再自己调用 connection 服务。响应先于进程退出发出，所以页面把
"请求没有返回"视为成功，转而轮询 `/ping`；如果请求收到了非 2xx 响应，说明 Host 拒绝
或没能安排重启，按钮会立即显示「重启失败」，不再白等轮询窗口。

## 使用示例

两条路由都需要本应用的会话凭证。直接用 `curl` 不带凭证会被拒绝（这是预期行为，不是缺陷）：

```bash
curl -i http://127.0.0.1:51885/__local-restart/ping
# HTTP/1.1 401 Unauthorized

curl -i -X POST http://127.0.0.1:51885/__local-restart/restart
# HTTP/1.1 401 Unauthorized
```

在 profile 的 patch 文件里关闭该行，然后重新启动：

```bash
# ~/.dsh/profiles/desktop/cordis.patch.yml
- id: dsh-one-click-restart
  config:
    enabled: false
```

## 测试方法

测试只依赖 `node:` 内置模块，无需安装依赖：

```bash
node --test                       # 14 项结构/契约测试
node scripts/verify-package.mjs   # 打包门禁（prepack 也会执行）
node --check index.js client.js restart-helper.mjs restart-utils.mjs
```

`scripts/verify-package.mjs` 是 `npm pack` / `pnpm pack` 前的门禁：发布文件缺失、
patch 指向了别的包、locale 目录不完整、发布文件中出现凭证或用户目录路径，都会让它失败。

测试不会启动 Harness。已针对运行中的实例验证了什么、哪些没有验证，记录在
[docs/verification.md](docs/verification.md)。

## 发布流程

1. 修改 `version`、更新 CHANGELOG、跑完[测试方法](#测试方法)里的检查，然后 `npm pack`。
2. 在 GitHub 建 Release，把压缩包以 `dsh-one-click-restart-<version>.tgz` 的名字上传
   （源码 zip 和 `SHA256SUMS.txt` 属于可选项）。
3. [Stable release asset](.github/workflows/stable-asset.yml) 工作流会把该压缩包复制成
   `dsh-one-click-restart.tgz`，也就是插件市场条目使用的地址，因此
   `releases/latest/download/dsh-one-click-restart.tgz` 永远指向最新版本。

## 常见问题

**按钮没有出现。** 确认 bundle 已安装（`dsh plugin --profile desktop list`）、插件页
里该行没有被关闭、侧栏处于展开状态；按钮注册在 `sidebar.footer.action`。

**点击后 Harness 没有回来。** 每一步都会追加到
`%TEMP%\dsh-restart-<时间戳>.log`（macOS/Linux 为 `$TMPDIR`）。日志会指出停在哪一步：
关闭应用、等待端口，还是启动替换实例。

**替换实例以 `EADDRINUSE` 退出。** 还有另一个 Harness 实例占着端口。先退出旧实例，再
点一次。

**页面一直停在「重启中」。** 替换实例在 3 分钟窗口内没有响应，按钮会变成「重启失败」。
手动启动 Harness，然后查看 helper 日志。

**Linux Wayland 下窗口重现可能更慢。** helper 以脱离方式启动可执行文件，不等待窗口
出现；页面刷新才是后端就绪的信号。

## 开发计划

- 可选的确认步骤（配置开关），避免误触。
- 同一动作的键盘快捷键。
- 明确覆盖 `dsh tui` 启动方式。

以上均为计划，尚未实现；1.0.x 不包含这些功能。

## 贡献指南

欢迎提交 Issue 和 Pull Request。动手前请先读 [CONTRIBUTING.md](CONTRIBUTING.md)：里面
列了改动必须通过的检查，以及本插件永不放宽的规则（重启端点必须留在框架的 required 鉴权围栏之后）。

## 安全说明

端点只允许拥有本应用会话的页面调用，helper 只重放本地启动命令。信任模型、日志文件内容
和漏洞报告方式见 [SECURITY.md](SECURITY.md)。

## 开源协议

[MIT](LICENSE) © 2026 Lightfrom。

## 致谢

本项目是 DeepSeek Harness 的插件。侧栏布局、主题变量与 slot API 均来自 Harness 客户端。
