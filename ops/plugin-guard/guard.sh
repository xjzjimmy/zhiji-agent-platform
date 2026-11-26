#!/bin/zsh
# 守护 Dify OpenAI 插件，保证两类修复在“重装/升级插件”后自动恢复：
#   1) 去掉强加的 /v1（让 Base URL 原样使用）
#   2) 任意自定义模型名可用（schema 回退 + token 兜底）
set -euo pipefail

DOCKER=/usr/local/bin/docker
CONTAINER=docker-plugin_daemon-1
GPT_PATTERN='base_url if base_url.endswith'
SCHEMA_PATTERN='self.predefined_models()}.get('
SCRIPT_DIR="$HOME/.dify-plugin-guard"

changed=0
dirs=$($DOCKER exec "$CONTAINER" sh -c "ls -d /app/storage/cwd/langgenius/openai-* 2>/dev/null" 2>/dev/null || true)

# 1) /v1 patch
for d in ${(f)dirs}; do
  f="$d/models/common_openai.py"
  if $DOCKER exec "$CONTAINER" sh -c "test -f '$f' && grep -q '$GPT_PATTERN' '$f'" 2>/dev/null; then
    $DOCKER exec "$CONTAINER" sh -c "sed -i 's@^\( *\)base_url if base_url.endswith.*\$@\1base_url@' '$f'"
    echo "$(date '+%F %T') patched(/v1) $f"
    changed=1
  fi
done

# 2) custom-model schema/token patch
unpatched=$($DOCKER exec "$CONTAINER" sh -c "grep -l \"$SCHEMA_PATTERN\" /app/storage/cwd/langgenius/openai-*/models/llm/llm.py 2>/dev/null | head -1" 2>/dev/null || true)
if [ -n "$unpatched" ]; then
  $DOCKER cp "$SCRIPT_DIR/patch_openai_schema.py" "$CONTAINER:/tmp/patch_openai_schema.py" >/dev/null 2>&1 || true
  pybin=$($DOCKER exec "$CONTAINER" sh -c 'd=$(ls -d /app/storage/cwd/langgenius/openai-* 2>/dev/null | head -1); echo "$d/.venv/bin/python"')
  if [ -n "$pybin" ]; then
    $DOCKER exec "$CONTAINER" "$pybin" /tmp/patch_openai_schema.py >/dev/null 2>&1 || true
    echo "$(date '+%F %T') patched(schema)"
    changed=1
  fi
fi

if [ "$changed" -eq 1 ]; then
  $DOCKER restart "$CONTAINER" >/dev/null 2>&1 || true
  echo "$(date '+%F %T') restarted $CONTAINER"
fi
