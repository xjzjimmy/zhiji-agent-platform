# 智己 REA 的 APK 包信息读取

在原有智己 REA 会话中使用 `rea__inspect_android_package`。智己先调用已登记的 MCP 工具，保留平台的身份校验。只有工具明确返回 JADX JAR 未配置且不可重试时，已配置的 REA 账号才会转到内部读取服务。其他智能体的目录授权和工具配置不变。

读取服务只接受专用样本目录下的单个 APK 文件名。它返回包名、版本、最低与目标 SDK、声明权限数量等静态信息，不运行 APK，也不验证签名。服务仅通过本机 Unix 套接字与 Agent 后端通信。

同一账号在同一 REA 对话中并发发送相同的纯文本 APK 请求时，后到的请求会直接提示已有任务。判断仅针对含 `.apk` 的文本，忽略首尾空白。不同会话、附件消息和原任务结束后的重试互不影响。此功能使用 `rea_requests` Linux 数据卷上的文件锁，锁文件不写入用户输入。请保持所有实例共享该卷。

## 会话操作

组件未就绪时，智己会给出 30 分钟内有效的一次性确认码。在原对话单独发送以下指令之一，替换其中的确认码。

- `同意安装 <确认码>` 优先校验本地安装包。缺少时由智己后端从固定发布源下载并校验。
- `使用离线包 <确认码>` 仅使用已放入离线目录的文件。缺包或校验失败时，智己会给出下载地址、文件名、目录和新的确认码。
- `取消安装 <确认码>` 使申请失效。

申请绑定到租户、账号、应用、智能体、版本、会话、安装清单和 APK 的 SHA-256。安装完成后重新核对样本，只重试一次包信息读取。文件或版本已变化时请重新发起请求。普通工具输出、历史消息和附件不能批准安装。

## 部署

此配置适用于 Linux ARM64 的 REA 6.10.1 和使用 Python 3.13 的智己 Agent 镜像。先启用智己工作区审批队列，设置允许使用该功能的租户和平台账号。以仓库根目录为工作目录构建，使用现有 REA 和 Agent 镜像作为基础。

```sh
set -eu
ops=ops/rea-dependencies
docker build --pull=false -t "$ZHIJI_READER_IMAGE" "$ops"
context=$(mktemp -d)
cp "$ops/releases.json" "$context/"
(
  cd dify-main/dify-agent
  tar cf - src/dify_agent/runtime/context.py src/dify_agent/runtime/workspace_access.py \
    src/dify_agent/runtime/rea_dependencies.py src/dify_agent/layers/dify_core_tools/layer.py \
    src/dify_agent/layers/shell/layer.py src/dify_agent/server/settings.py
) | tar xf - -C "$context"
docker build --pull=false --network=none --build-arg AGENT_IMAGE="$AGENT_IMAGE" \
  -t "$ZHIJI_APPROVAL_AGENT_IMAGE" -f "$ops/Dockerfile.agent" "$context"
```

读取镜像需要 Debian 的 `procps`。联网构建会用系统的签名软件源安装。离线构建时，将 Debian Bookworm ARM64 的 `libncursesw6` 6.4-4、`libproc2-0` 和 `procps` 2:4.0.2-3 按 `bookworm-arm64.sha256` 中的文件名放入读取镜像构建目录，并加上 `--network=none`。构建会先检查这三个文件的摘要。运行期间读取服务无需网络。

将本目录的 `compose.yaml` 作为现有智己 Compose 项目最后一个覆盖文件。项目参数需同时包含上面的两个新镜像名和以下变量。

| 变量 | 用途 |
| --- | --- |
| `ZHIJI_REA_AGENT_ID` | 已登记的 REA 智能体 ID，运行时 MCP 标识为 `rea` |
| `ZHIJI_REA_SAMPLES` | 现有 `rea-bridge/workspace` 的绝对路径，作为只读目录挂载 |
| `ZHIJI_REA_PACKAGES` | 工作区外的离线包目录，放入 `releases.json` 中列出的两个文件 |

先启动 `rea_metadata` 以初始化两个专用卷，确认健康后再更新 `agent_backend`。读取服务的 `/health` 返回 `pending` 表示等待安装，`ready` 表示已校验运行组件。服务不开放 TCP 端口。安装内容保存在 `rea_runtime` 卷，审批记录仅由智己后端管理。修改依赖版本时应同步更新两个镜像和清单，并重新校验运行卷。回退时用原有覆盖文件恢复 Agent 镜像，保留命名卷。
