# tdrive

以 Telegram 为存储后端的个人网盘。**[English](README.md)**

## 功能

- **Web 文件管理**：Material Design 3 界面（浅色/深色）、多栏浏览、拖拽上传、多选、批量重命名与触屏手势。
- **在线预览**：图片、音视频、PDF、Markdown、代码高亮、Office 文档、ZIP 压缩包与媒体缩略图。
- **大文件自动分片**：单文件超 1.9 GB 自动分片突破 Telegram 2 GB 限制，下载时自动重组。
- **断点续传与直链**：支持 Range 多线程下载及可撤销的分享直链。
- **WebDAV**：默认路径 `/dav`，支持 Windows、macOS、Linux、Rclone、Infuse 与 Alist。
- **多账号故障转移**：触发 FloodWait 自动切换备用账号，支持独立代理与每日配额。
- **多用户权限**：目录隔离、存储配额与 13 项细粒度权限控制。
- **离线下载与本地导入**：服务端拉取远程 URL 或直接导入宿主机挂载目录。
- **频道索引重建**：本地 SQLite 丢失时可从 Telegram 频道恢复目录与文件元数据。
- **子进程插件**：按账号隔离的 Go RPC 插件，SHA-256 校验（[插件文档](docs/plugins.md)）。

## 安装

### Docker

```bash
docker run -d \
  --name tdrive \
  -p 8080:8080 \
  -v tdrive-data:/data \
  -e TDRIVE_ADMIN_USER=admin \
  -e TDRIVE_ADMIN_PASSWORD=your-secure-password \
  ghcr.io/dibin666/tdrive:latest
```

### Docker Compose

创建 `docker-compose.yml`：

```yaml
services:
  tdrive:
    image: ghcr.io/dibin666/tdrive:latest
    container_name: tdrive
    restart: unless-stopped
    ports:
      - "8080:8080"
    volumes:
      - tdrive-data:/data
      - ${TDRIVE_LOCAL_PATH:-./vps-files}:/vps:ro
    environment:
      TDRIVE_ADMIN_USER: ${TDRIVE_ADMIN_USER:-admin}
      TDRIVE_ADMIN_PASSWORD: ${TDRIVE_ADMIN_PASSWORD:?set in .env}
      TDRIVE_BASE_URL: ${TDRIVE_BASE_URL:-}

volumes:
  tdrive-data:
```

启动：

```bash
echo "TDRIVE_ADMIN_PASSWORD=change-this-please" > .env
docker compose up -d
```

### 二进制

从 [Releases](https://github.com/dibin666/tdrive/releases) 下载对应平台二进制并运行：

```bash
TDRIVE_DATA_DIR=./data ./tdrive
```

### 源码构建

需要 Go 1.26+、Node.js 22+、pnpm。

```bash
cd ui && pnpm install && pnpm build && cd ..
go build -trimpath -o tdrive ./cmd/tdrive
```

## 初始化

1. 浏览器打开 `http://<服务器IP>:8080` 登录（或按向导创建管理员账号）。
2. 前往 [my.telegram.org/apps](https://my.telegram.org/apps) 获取 `api_id` 与 `api_hash`。
3. 在初始化向导（或 **设置 → 存储与传输**）绑定 Telegram 账号并选择/创建私有存储频道。

## 开源协议

[MIT](LICENSE)
