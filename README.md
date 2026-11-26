# 智己智能体管理平台

基于 [Dify](https://github.com/langgenius/dify) 改造的智能体管理平台，用统一入口管理两类资产：

- **工具（Tool）**：REA（逆向分析，MCP tools）
- **智能体（Agent）**：Shannon（自动化渗透测试，以异步 task 形式暴露）

平台即 MCP Server：外部 Harness（Claude Code、DeepSeek Harness 等）凭 API Key 接入，网关统一做鉴权、配额与审计。

## 目录结构

```
dify-main/        Dify 1.20.0 源码（含本项目的品牌、导航、页面、console proxy 改动）
sec-gateway/      平台网关：按资产暴露 MCP、API Key、配额、审计
shannon-adapter/  Shannon 异步任务适配器（提交/轮询/产物/取消）
ops/              本地部署运维件（launchd、启动脚本、插件 patch 守卫、dev 前端脚本）
docs/             方案与会议材料
```

关键前端改动（`dify-main/web`）：

- `app/components/main-nav/`：品牌、导航分组、Workspace 菜单
- `app/(commonLayout)/platform/`：开放接入（资产端点 + API Key）
- `app/(commonLayout)/task-center/`：任务中心（智能体任务 + 调用审计）
- `app/components/integrations/`：工具集（MCP Provider 列表，隐藏 Shannon）
- `utils/document-title.ts`、`public/logo/logo.svg`：品牌

后端改动（`dify-main/api`）：

- `controllers/console/platform/gateway.py`：Console 到网关管理端的代理
- `controllers/console/__init__.py`：注册上述资源

## 组件与端口

| 组件 | 端口 | 说明 |
|---|---|---|
| Dify nginx | 80 | 统一入口（web + api + files 反代） |
| Dify web | 3000 | 前端容器（生产镜像） |
| Dify api | 5001 | Console/Service API |
| sec-gateway | 18100 | 资产网关（MCP / REST / admin） |
| REA bridge | 18090 | REA MCP 桥（263 上游工具，白名单对外 96） |
| shannon-adapter | 18200 | Shannon 任务适配器 |
| Shannon Temporal | 7233 | 工作流引擎（Docker） |

网关端点约定：

- 工具资产：`POST /tools/rea/mcp`（SSE：`GET /tools/rea/sse`）
- 智能体资产：`POST /agents/shannon/mcp`（暴露 `shannon_*` 任务工具）
- REST：`/v1/tools`、`/v1/agents/shannon/tasks`
- 管理：`/admin/status|tools|keys|audit|tasks/...`（需 `x-admin-token`）

## 本地启动

### 1. Dify

```bash
cd dify-main/docker
cp .env.example .env   # 按需填 SECRET_KEY / 密码 / PLATFORM_GATEWAY_* 
docker compose up -d
```

### 2. 网关与适配器

```bash
cd sec-gateway && npm install && npm run build
cd ../shannon-adapter && npm install && npm run build
```

按 `ops/launchd/*.plist.example` 建 launchd 服务，或直接：

```bash
node sec-gateway/dist/index.js
node shannon-adapter/dist/index.js
```

### 3. Shannon 模型配置

`ops/models.json.example` 复制到 `~/.shannon-adapter/models.json`，填 `baseUrl` 与 `apiKey`。
启动脚本 `ops/run-shannon-real.sh` 通过 `ARK_API_KEY` 环境变量注入密钥，不提交真实 Key。

## 密钥与配置（不入库）

- `dify-main/docker/.env`：Dify 与网关管理 token
- `~/.shannon-adapter/models.json`：模型 Key
- `sec-gateway/data/store.json`：API Key 哈希与审计
- 统一用 `*.example` 或环境变量代替，切勿提交真实密钥

## 开发说明

- 前端生产模式：修改 `dify-main/web` 后需重建镜像（约 15–20 分钟）：
  ```bash
  docker build -f dify-main/web/Dockerfile -t langgenius/dify-web:1.20.0 dify-main
  cd dify-main/docker && docker compose up -d web
  ```
- 前端 dev 模式（快速改文案）：参考 `ops/dev-web.sh.example`，宿主机 `next dev` + nginx 反代到宿主机端口。
- 网关/适配器改动：`npm run build` 后重启对应 launchd 服务，无需重建镜像。

## 已知问题

- Shannon 报告阶段对大上下文模型敏感：使用小上下文模型时，`report`/`authz-exploit` 可能因请求过大失败（无产物）。建议报告阶段使用长上下文模型，并加 `--keep-container` 保留交付物以便排查。
