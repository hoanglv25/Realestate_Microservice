# Realestate Microservice — nhánh release

Nhánh `main` chỉ chứa mã nguồn để deploy, được **sinh tự động** từ `develop` bởi workflow
`release-main.yml` (script `scripts/release/build-release-tree.sh` trên develop): workflow mở PR
`release/main` → `main`, merge PR đó thì `deploy.yml` deploy lên VPS.
**Không commit hay merge `develop` trực tiếp vào `main`.** Tài liệu, test, contracts, cấu hình Claude nằm ở `develop`.

Chạy trên VPS (cần `.env` và `secrets/jwt-*.pem` có sẵn trên VPS, không nằm trong repo):

```bash
docker compose --env-file .env -f infra/compose/docker-compose.yml -f infra/compose/docker-compose.prod.yml \
  --profile dev --profile apps up -d --build
```

| Service | Cổng |
| --- | --- |
| api-gateway | 8080 |
| identity | 3001 |
| listing | 3002 |
| rental | 3003 |
| payment | 3004 |
| notification | 3005 |

Build một service: `docker build -f services/<tên>/Dockerfile .`
