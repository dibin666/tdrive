# tdrive

Personal cloud storage backed by Telegram. **[中文文档](README.zh-CN.md)**

## Features

- **Web File Manager**: Material Design 3 UI (light/dark), nested column view, drag-and-drop upload, multi-select, batch rename, and touch gestures.
- **Online Preview**: Images, audio, video, PDF, Markdown, code, Office documents, ZIP archives, and media thumbnails.
- **Large File Chunking**: Automatically splits files over 1.9 GB to bypass Telegram's 2 GB limit and reassembles them on download.
- **Resumable Downloads & Direct Links**: Range requests, multi-threaded downloads, and revocable share links.
- **WebDAV**: Mount at `/dav` for Windows, macOS, Linux, Rclone, Infuse, and Alist.
- **Multi-Account Failover**: Automatically switches to standby Telegram accounts on FloodWait, with per-account proxy and daily quota.
- **Multi-User Permissions**: Directory scoping, storage quotas, and 13 granular permissions.
- **Offline Download & Local Import**: Fetch remote URLs or import mounted host directories directly on the server.
- **Channel Index Recovery**: Rebuild directory trees and metadata from the Telegram channel if local SQLite data is lost.
- **Subprocess Plugins**: Per-account isolated Go RPC plugins with SHA-256 verification ([Plugin Docs](docs/plugins.md)).

## Installation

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

Create `docker-compose.yml`:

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

Start:

```bash
echo "TDRIVE_ADMIN_PASSWORD=change-this-please" > .env
docker compose up -d
```

### Binary

Download from [Releases](https://github.com/dibin666/tdrive/releases) and run:

```bash
TDRIVE_DATA_DIR=./data ./tdrive
```

### Build from Source

Requires Go 1.26+, Node.js 22+, and pnpm.

```bash
cd ui && pnpm install && pnpm build && cd ..
go build -trimpath -o tdrive ./cmd/tdrive
```

## Setup

1. Open `http://<server-ip>:8080` and sign in (or create the admin account on first run).
2. Obtain `api_id` and `api_hash` from [my.telegram.org/apps](https://my.telegram.org/apps).
3. Link your Telegram account and select/create a private storage channel in the setup wizard (or **Settings → Storage & Transfer**).

## License

[MIT](LICENSE)
