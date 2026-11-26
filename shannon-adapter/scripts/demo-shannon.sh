#!/bin/zsh
# 演示用 Shannon 命令：模拟一次渗透任务（真实子进程执行，用于验证适配器链路）。
# 真实接入时把 SHANNON_CMD 换成真正的 shannon CLI 即可。
: "${OUTPUT_DIR:?OUTPUT_DIR required}"
echo "[shannon-demo] target=${TARGET:-?} roe=${ROE_FILE:-none}"
echo "phase: recon"; sleep 2
echo "phase: exploit"; sleep 2
echo "phase: report"; sleep 1
mkdir -p "$OUTPUT_DIR"
cat > "$OUTPUT_DIR/report.md" <<MD
# Penetration Test Report (demo)

- Target: ${TARGET:-unknown}
- Model: ${MODEL:-default}

## Findings
- demo finding (no real PoC)
MD
cat > "$OUTPUT_DIR/results.sarif" <<'SARIF'
{"version":"2.1.0","runs":[]}
SARIF
echo "[shannon-demo] complete"
