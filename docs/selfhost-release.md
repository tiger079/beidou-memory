# 自部署发布流程（单分支 + tag）

托管版与客户机自部署版**同源码、同分支**：托管先更，本地按里程碑跟。发布不设 release 分支，用 tag 标记「已验证可交付的自部署版本」。

门禁脚本单一事实源：`scripts/selfhost/e2e-smoke.sh`（提交 `fcd39f3e` 起）。**它是门禁，不是参考实现**——不要为了跑通改写它，改它等于改门槛。

## 1. Tag 规范

| 项 | 约定 |
|---|---|
| 名称 | `selfhost/vX.Y.Z`，与应用版本号一一对应（如 `selfhost/v1.57.5`） |
| 类型 | annotated（`git tag -a`），消息里写该版本一句话结论 + 门禁结论 |
| 打点位置 | **只从门禁全绿的 commit 打**；该 commit 必须已在 `sprint/default` 上（不另拉分支） |
| 打点人 | 应用所有者（唯一有 docker 环境执行门禁的人） |
| 禁止 | 从「本地手改未提交」的工作树打；从 FAIL 未清干净的一次运行打；用 tag 名承载「试验版」语义（试验版不打包不发布） |

```
# 前提：门禁在本地跑绿（见第 2 节）
git tag -a selfhost/v1.57.5 -m "自部署 v1.57.5：影子索引首启不死锁；门禁 7 步全 PASS"
git push origin selfhost/v1.57.5
```

## 2. 门禁清单（`e2e-smoke.sh` 七步）

一条命令跑完，产物在 `$HOME/hst-e2e/report.md`。

```
SRC=<仓库根> EMBED_DIMS=4096 PORT=18099 \
LLM_BASE_URL=... LLM_API_KEY=... LLM_CHAT_MODEL=... LLM_EMBED_MODEL=... \
./scripts/selfhost/e2e-smoke.sh
# 可选：SKIP_BUILD=1 IMAGE=<已建镜像>（复用镜像）/ KEEP=1（失败保留容器）/ EMBED_DIMS=1024（小维度回归）
```

| # | 步骤 | PASS 判据 |
|---|---|---|
| 1 | 出包 | 导出包文件齐全、lock 零私有源（`grep` 无私有源域名） |
| 2 | 建镜像 | `Dockerfile.local` 构建成功，`check-portability` 在镜像内通过 |
| 3 | 空卷起栈 | 全新建卷 + `docker compose up`，无重启循环 |
| 4 | initdb 断言 | 渲染无报错、影子列片段回放成功、计划参数固化 `{random_page_cost=1.1, effective_cache_size=4GB}` |
| 5 | 启动自检 | app 容器 `healthy`；日志出现 `[ann-shadow] enabled`（或维度 ≤2000 时的等价行） |
| 6 | 业务冒烟 | 登录 → 建库 → retain → `embedding=1` → `ann=1`（影子列写入有效）→ recall `vector` 命中 ≥1；影子列一致性 0 不一致 |
| 7 | 报告 | `report.md` 落盘，无 `FAIL` 行 |

补充规则：

- **FAIL 视为未完成**，不允许「先发再修」；`KEEP=1` 保留现场排查后再跑。
- 维度两种都要覆盖：主力维度（4096，走影子列）+ `EMBED_DIMS=1024`（小维度回归，验证不走影子列时也健康）。
- 沙箱（AI 开发环境）无 docker，改 `deploy/db` 时至少跑 `node scripts/selfhost/check-db-render.mjs`（渲染断言，无 docker），并在版本说明里如实写「e2e 门禁未在本机验证」。

## 3. 出包记录

每次发布在下方表格追加一行（同一 tag 只能有一行；重跑门禁更新「门禁报告」列）。

| tag | commit sha | 版本说明 | 门禁报告 | 已知限制 |
|---|---|---|---|---|
| selfhost/v1.57.5 | 待回填 | `client/src/version-notes/2026-12-09-v1.57.5.md` | 待所有者跑 `e2e-smoke.sh` 后回填 | 维度 >2000 时原列 HNSW 不建，向量通道走影子列或顺序扫描 |
| selfhost/v1.57.4 | 1c78a9ee | `client/src/version-notes/2026-12-09-v1.57.4.md` | 未跑（仅召回分派收口，未触交付路径） | 同上 |

记录要求：**commit sha 必须是 tag 指向的那一个**（`git rev-list -n1 selfhost/vX.Y.Z`），不是分支 HEAD——分支会继续走。

## 4. 回滚方式

| 场景 | 动作 |
|---|---|
| 应用代码问题（镜像可启，行为不对） | `git checkout selfhost/v<上一个版本>` → 重新出包 → 用上一版镜像 `docker compose up -d`；数据不回滚 |
| 镜像起不来 / initdb 失败 | 回上一 tag 出包重建；**已有卷不要 `down -v`**（库里是客户真实数据），先保留卷用上一版镜像启动 |
| 建库 SQL 变更失败 | initdb 只在**空卷**跑一次；已有卷只能前向补丁（在 `deploy/db/local/*.sql` 加幂等语句并在版本说明记录），不可回滚 DDL |
| 换嵌入维度 | 不可回滚：必须 `down -v` 重建 + 全量重新 retain（维度变了向量不可复用），回滚等于回上一 tag 的维度并重灌 |

回滚也要出包记录：在表格追加一行（tag 形如 `selfhost/v1.57.5-rollback1`，commit = 被回滚到的版本）并注明原因。

## 5. 托管与本地的关系

- **托管先更**：平台发布走应用内发布流程，版本说明同一份（`client/src/version-notes/`）。
- **本地按里程碑跟**：不是每个托管版本都要出自部署 tag；但每个自部署 tag 必须对应一个已发布的托管版本（同 commit），避免两形态代码分叉。
- 形态归属标注（`hosted` / `local` / `shared`）见 docs/dev-handbook.md；只动 `hosted` 的版本可以不出自部署 tag，动 `deploy/db`、`deploy/docker`、`scripts/selfhost`、`shared` 的版本**必须**跑门禁。
