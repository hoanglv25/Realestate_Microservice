#!/usr/bin/env bash
# Sinh cây mã nguồn tối thiểu để deploy (nội dung của nhánh `main`) từ một bản checkout `develop`.
# Danh sách GIỮ là whitelist: file mới thêm vào develop mặc định KHÔNG lên main, trừ khi thêm vào đây.
#
#   bash scripts/release/build-release-tree.sh <thư mục nguồn> <thư mục đích>
#
# Workflow `.github/workflows/release-main.yml` gọi script này rồi commit kết quả lên `main`.
set -euo pipefail

SRC="$(cd "${1:?thiếu thư mục nguồn}" && pwd)"
OUT="${2:?thiếu thư mục đích}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"

# Service được deploy. Không có _template-nest (chỉ là khuôn để copy).
SERVICES=(api-gateway identity listing rental payment notification)

# File/thư mục ở gốc repo. Đường dẫn không tồn tại thì bỏ qua.
ROOT_PATHS=(
  package.json
  pnpm-lock.yaml
  pnpm-workspace.yaml
  tsconfig.base.json
  .nvmrc
  .gitignore
  .gitattributes
  .env.example
  infra/compose/docker-compose.yml
  infra/compose/docker-compose.prod.yml
  infra/caddy
  infra/compose/postgres
  infra/rabbitmq
  scripts/generate-jwt-keys.mjs
)

# Trong mỗi service chỉ lấy những thứ Dockerfile và lệnh chạy cần.
SERVICE_PATHS=(
  src
  scripts
  package.json
  Dockerfile
  Dockerfile.dockerignore
  nest-cli.json
  tsconfig.json
  tsconfig.build.json
  .env.example
)

copy() { # copy <đường dẫn tương đối>
  local rel="$1"
  [[ -e "$SRC/$rel" ]] || return 0
  mkdir -p "$OUT/$(dirname "$rel")"
  cp -a "$SRC/$rel" "$OUT/$rel"
}

for p in "${ROOT_PATHS[@]}"; do copy "$p"; done

for s in "${SERVICES[@]}"; do
  [[ -d "$SRC/services/$s" ]] || { echo "Thiếu services/$s" >&2; exit 1; }
  for p in "${SERVICE_PATHS[@]}"; do copy "services/$s/$p"; done
done

# Workflow chạy trên main: chỉ lấy file tên deploy*.yml (deploy.yml: deploy VPS, deploy-check.yml: job `ci`).
shopt -s nullglob
for wf in "$SRC"/.github/workflows/deploy*.yml; do
  copy ".github/workflows/$(basename "$wf")"
done
shopt -u nullglob

# Bỏ test đơn vị nằm cạnh mã nguồn.
find "$OUT/services" -name '*.spec.ts' -delete

# pnpm-workspace liệt kê rõ service (không dùng services/* để khỏi phụ thuộc thư mục bị lọc).
{
  echo 'packages:'
  for s in "${SERVICES[@]}"; do echo "  - 'services/$s'"; done
} > "$OUT/pnpm-workspace.yaml"

cat > "$OUT/README.md" <<'MD'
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
MD

echo "Đã sinh cây release tại $OUT ($(find "$OUT" -type f | wc -l) file)"
