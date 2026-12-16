# config/ —— 安装向导的落盘目录

本目录通过 `docker-compose.yml` 的 `- ./config:/app/config` 挂载到应用容器，
v1.60.0 起的安装向导在这里写三个文件：

| 文件 | 权限 | 内容 | 生命周期 |
|---|---|---|---|
| `runtime.env` | 0600 | 向导写入的应用级配置（LLM 接入、账号、开关） | 持久；重启容器后由应用白名单加载 |
| `setup-state.json` | 0600 | 三态机记录（`configuring` / `initialized` + 完成时间 + 配置版本） | 持久；写入 `initialized` 后向导永久锁死 |
| `setup-token` | 0600 | 一次性解锁 token（只在未初始化/配置中存在） | 初始化完成后自动删除 |

## 为什么是 bind mount 而不是命名卷

换嵌入维度需要 `docker compose down -v`（会删掉 `pgdata` 命名卷）。本目录是宿主目录，
**不会**被 `down -v` 删除，重建数据卷后向导仍能读到已填配置继续，而不是从零再来一遍。

## 注意

- 目录内容**不要提交到 git**：`config/.gitignore` 已忽略除本 README 与自身以外的全部文件
  （根 `.gitignore` 是保护文件，无法在根上声明这条规则）。
- 文件由应用以 `0600` 原子写入（`.tmp` + `rename`），不需要手工创建。
- **宿主机直接 `cat config/setup-token` 会 Permission denied**：文件属容器内的运行用户，这是预期行为，
  **不要放宽到 0644**。取回 token 用 `docker exec <app容器名> cat /app/config/setup-token`
  （或 `docker compose -f deploy/docker/docker-compose.yml exec app cat /app/config/setup-token`）。
- 手工编辑 `runtime.env` 同样生效，但**必须重启 app 容器**：配置在进程启动时加载。
- 维度（`LLM_EMBED_DIMS`）与影子列开关（`EMBED_ANN_SHADOW`）不在本目录：
  它们属于 `db` 容器 initdb 的输入，只能改 `deploy/docker/.env` 并重建数据卷。
