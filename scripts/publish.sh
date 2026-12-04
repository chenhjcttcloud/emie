#!/usr/bin/env bash
# 标准发布编排：将本地业务提交映射推送到 Gitee master 和 GitHub main，再按需调用生产原子发布脚本。
set -Eeuo pipefail

cd "$(dirname "$0")/.."
ROOT="$(pwd -P)"
SECONDS=0
branch="$(git branch --show-current)"
[[ "$branch" == "master" ]] || { echo '必须在 master 分支发布。' >&2; exit 1; }
[[ -z "$(git status --porcelain)" ]] || { echo '工作区有未提交改动，请先提交后再发布。' >&2; exit 1; }

publish_production() {
  # 固定验收入口和私有日志，避免每次发布后临时编写验证脚本。
  local release_log
  mkdir -p "$ROOT/.codex-build/release-logs"
  release_log="$(mktemp "$ROOT/.codex-build/release-logs/release.XXXXXX")"
  "$ROOT/scripts/release-production.sh" | tee "$release_log"
  if grep -q '^release_status=success$' "$release_log"; then
    python3 "$ROOT/scripts/verify-production.py" --release-log "$release_log"
  fi
  printf 'publish_log=%s\n' "$release_log"
}

target="${1:---repository}"
case "$target" in
  --repository)
    git push emie "$branch:master"
    git push github "$branch:main"
    printf 'repository_pushed=%s gitee=master github=main\n' "$(git rev-parse HEAD)"
    ;;
  --production)
    publish_production
    ;;
  --all)
    git push emie "$branch:master"
    git push github "$branch:main"
    publish_production
    ;;
  *) echo '用法：./scripts/publish.sh [--repository|--production|--all]' >&2; exit 2 ;;
esac
printf 'publish_elapsed_seconds=%s\n' "$SECONDS"
