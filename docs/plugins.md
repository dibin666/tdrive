# tdrive 插件

## 功能

- **独立子进程**：基于 `hashicorp/go-plugin` 本地 RPC 运行，预编译二进制免宿主机编译环境。
- **按账号隔离**：每个账号拥有独立二进制（`<data>/plugins/<userId>/<pluginId>`）、数据目录（`<data>/plugin-data/<userId>/<pluginId>`）、子进程及 KV 命名空间。
- **扩展能力**：支持 Host API、Before/After Hooks、事件订阅与 `/plugins/{id}/...` HTTP/UI 路由。
- **完整性校验**：安装核对清单与产物 SHA-256，启动前通过 `SecureConfig` 二次校验。
- **安全边界**：插件为全信任进程（继承宿主权限），`plugins` 权限默认仅授予管理员。

## 安装插件

1. 确认账号拥有 `plugins` 权限（默认仅管理员）。
2. 在 WebUI 打开 **设置 → 插件管理**，从插件商店或输入 `tdrive.plugin.json` 的 HTTPS 地址安装。
3. 声明 `ui: true` 路由的插件会直接出现在左侧边栏「插件」入口（`/plugin/{id}`）。

### 相关环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `TDRIVE_PLUGIN_DIR` | `<data>/plugins` | 插件二进制目录 |
| `TDRIVE_PLUGIN_STORE_URL` | 官方索引 | 插件商店 `index.json` 地址（设空关闭） |
| `TDRIVE_PLUGIN_MAX_BINARY_BYTES` | `256MiB` | 单个插件体积上限 |
| `TDRIVE_PLUGIN_MAX_PER_USER` | `4` | 单账号插件数量上限（`<=0` 不限） |
| `TDRIVE_PLUGIN_MAX_PROCESSES` | `32` | 实例总插件子进程上限（`<=0` 不限） |

## 开发与构建

最小可运行示例见 [`examples/plugin-hello`](../examples/plugin-hello)。

### 接口

| 接口 | 方法 | 必选 |
|---|---|---|
| `plugin.Plugin` | `Manifest()`, `Initialize(ctx, host)` | 是 |
| `plugin.BeforeHook` / `AfterHook` | `Before(ctx, op)` / `After(ctx, op)` | 否 |
| `plugin.EventHook` | `OnEvent(ctx, ev)` | 否 |
| `plugin.HTTPHook` | `HandleHTTP(ctx, req)` | 否 |
| `plugin.ShutdownHook` | `Shutdown(ctx)` | 否 |

### Host API

- **文件（`Host.Call`）**：`files.list`、`files.stat`、`files.mkdir`、`files.rename`、`files.move`、`files.delete`、`files.beginUpload`、`files.completeUpload`、`files.abortUpload`、`files.readChunk`（单次上限 16 MiB）
- **流式（`Host.OpenStream`）**：`files.putSegment`（`index` 从 1 开始，上限 2 GiB，需 `Close()` 提交）、`files.read`（上限 64 MiB）
- **下载**：`downloads.stage`、`downloads.cancel`
- **系统与存储**：`users.list`、`settings.get`、`settings.update`、`telegram.status`、`events.publish`、`data.get`、`data.set`、`data.delete`

### Hooks 与事件

- **Hooks**：`files.{list,stat,open,mkdir,rename,move,delete,deleteByID,beginUpload,putSegment,completeUpload,abortUpload}`、`downloads.{stage,stagedFile,cancel}`、`http.request`
- **事件**：`tree`、`upload`、`download`（按 `userId` 定向）、`telegram`、`index`（广播）

### 约束

- 代码 `Manifest()` 必须留空 `Artifacts`，仅在发布的 `tdrive.plugin.json` 中填写 `artifacts[goos/goarch]`。
- `users.list` 仅返回插件所有者自身；`settings.*` 仅管理员所有者可调用且字段为大驼峰（`config.RuntimeSettings`）。
- `data.get` 键不存在时返回含 `not found` 的错误；持久化目录由环境变量 `TDRIVE_PLUGIN_DATA_DIR` 注入。
- HTTP 路由强制校验所有者（他人访问返回 404），Body 上限 8 MiB，调用超时 30s。

### 编译发布

```bash
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -buildvcs=false -o my-plugin-linux-amd64 ./cmd/my-plugin
CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -buildvcs=false -o my-plugin-linux-arm64 ./cmd/my-plugin
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -buildvcs=false -o my-plugin-windows-amd64.exe ./cmd/my-plugin
sha256sum my-plugin-*
```

将产物 SHA-256 填入 `tdrive.plugin.json` 并随 GitHub Release 发布（Windows 产物必须以 `.exe` 结尾）。
