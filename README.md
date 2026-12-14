# ZJUMAA · 浙江大学艺术与考古博物馆

向下滚动或点击「走进历史」，可在正门左侧看到馆情、展览与账号入口。继续入馆，可沿门厅和长廊欣赏十件青铜器、碑刻与书画，拖动旋转器物，并参与馆中问答。[公开展馆](https://sjyinzju.github.io/ZJUMAA/)

工作台支持游客注册和账号管理。三类账号共用登录页，可输入用户名、姓名或六位 UID。同名时使用 UID。志愿者可以报名导览和坐班，查阅个人记录和团队知识库，并维护自己的文档。管理员可以审核账号、维护成员档案和团队知识库、发布排班及登记出勤。[注册](https://sjyinzju.github.io/ZJUMAA/register) · [登录](https://sjyinzju.github.io/ZJUMAA/login)

## 展厅考核

- 考核双方自行约定时间。结束后，管理员在[考核管理](https://sjyinzju.github.io/ZJUMAA/team?view=assessments)点击「录入考核」，按姓名或 UID 选择被考核者，填写展厅和实际考核时间。系统记录当前管理员为考核者，管理员本人由其他管理员评定。
- 发音、逻辑、仪容、手势、内容各评 1–10 分。点击滑杆下的评语可展开评分标准。五项取平均，低于 6 分未通过，6 分至不足 7 分通过并选择「需扩充」或「需熟练」，7 分起通过。考核者确认保存后，可修改本人录入的记录。
- 「考核记录」可筛选人员、展厅和结论。「展厅资格」按成员列出四个展厅，点击未取得资格的格子可直接为该成员评分。导出的 Excel 包含两张表。志愿者可在[我的考核](https://sjyinzju.github.io/ZJUMAA/guides?view=assessments)查看本人记录。

## 志愿者排班

- 管理员到[团队管理 → 活动管理](https://sjyinzju.github.io/ZJUMAA/team?view=activities)，选择学期中（周五至周日）或寒暑假（周二至周日），点击「发布下周排班」。周日可直接点击「导出下周报名表」下载 Excel。
- 在队成员在[考核与导览](https://sjyinzju.github.io/ZJUMAA/guides)点击单元格报名或取消。导览有一至四展厅，每天 10:30–11:30、15:00–16:00 两场。通过某厅考核后才能报名该厅后续导览，管理员和代报名同样适用。坐班分上午和下午，无需考核。同一时段可兼报一个展厅和坐班，同一岗位可多人报名。
- 北京时间前一周周日结束时截止自助报名和取消。管理员仍可点击班次，按姓名或 UID 添加成员、移除报名或登记出勤。空班次可关闭和重新开放。切换周次可查看和导出对应周表。

## 本地运行

使用 Node.js 24 或更新版本和 PostgreSQL 17。从仓库根目录运行。

```sh
npm ci
npm run dev
```

运行完整工作台时，先在 `.env.local` 配置下列环境变量，再开一个终端运行 `npm run serve`。API 启动时应用迁移，Vite 将 `/api` 转发到本机的 8080 端口。

```dotenv
DATABASE_URL=postgresql://zjumaa:填写本机密码@127.0.0.1:55432/zjumaa
SESSION_SECRET=填写至少32位的随机密钥
PUBLIC_URL=http://localhost:5173
DEV_ORIGIN=http://localhost:5173
```

`npm run build` 执行前后端类型检查并构建站点。`npm run preview` 用于预览静态产物。馆情页面可通过 `/about?section=architecture` 直达章节。

## 名单、账号与文档

- 名单支持 `.xlsx`。按姓名、部门和批次匹配，保存正式／实习状态及管理员标记。原 UID 例如 1 对应 `100001`。重复导入保留已有档案，冲突记录可在团队管理中处理。
- 本机运行 `npm run data -- import "名单文件绝对路径"`。已获授权的部署也可通过管理页面导入。
- 团队注册从 PostgreSQL 的公开选项表读取滚轮选项。运行 `npm run data -- registration-options <JSON 路径>` 可按字段添加选项，例如 `{"department":["示例部门"],"cohort":["2030春季入队"]}`。
- 在「团队管理 → 成员档案」勾选人员，打开「批量操作 → 导出未注册成员志愿码」。Excel 只包含本次新生成的码。有效码保留，补发时从该成员的操作菜单选择「重新生成志愿码」，将新码私下交给本人。志愿码为四组共 16 位，默认有效 30 天，一次使用后即失效。停用或移出成员也会撤销其志愿码。服务端只保存哈希和有效期。
- 已绑定的在队志愿者和管理员忘记密码时，私信管理员核实身份。管理员在「团队管理 → 成员档案」选择「找回密码志愿码」，私发一次性码。本人在登录页点击「找回密码」，凭姓名和志愿码重设，成功后自动填入登录账号。码有效期 30 分钟，补发即替换，重设后所有旧会话失效。
- 在队且未绑定的志愿者或管理员，凭匹配的姓名、部门、批次、身份及志愿码绑定原 UID。管理员资格在成员档案中预先授予。名单外申请可留空志愿码，志愿者通过人工审核后建立实习档案、分配 UID 并开通个人文件夹。名册已有同名档案时先核对身份，确属不同成员可建档后发码。待审核者使用原账号等待审核结果。
- 团队管理可逐人编辑档案，也可勾选成员批量调整部门或批次、转正、晋升管理员和移出志愿者。移出后账号停用，历史活动和文档仍关联原档案。注册申请可通过、拒绝或删除。迁移 `005_volunteer_codes.sql` 会撤销旧的邀请链接，已有账号继续使用原 UID 和密码。
- 文件夹、正文、修订号和附件元数据存于 PostgreSQL。个人文件夹、文档及附件仅供所有者访问，团队知识库由在队成员阅读、管理员编辑。下载由 API 校验会话与文件归属。

## 项目结构

| 路径 | 用途 |
| --- | --- |
| `src/portal/`、`src/main.ts` | 门户菜单、会话与站内路由 |
| `src/exhibition/`、`src/documents/` | 三维路线、粒子效果、馆中问答和文档布局 |
| `src/workbench/`、`shared/` | 账号、个人中心、活动、团队、云文档及接口类型 |
| `server/`、`database/migrations/` | Fastify API、权限校验、数据服务和 PostgreSQL 迁移 |
| `public/`、`tools/` | 网站资产和制作脚本 |
| `compose.yml`、`deploy/` | VPS 服务、HTTPS 和备份 |

## 发布与备份

GitHub Actions 从 `main` 将展馆、登录、注册和工作台发布到 GitHub Pages 的 `/ZJUMAA/`。各栏目可直接访问和刷新，VPS 的旧页面地址会跳转到对应的 Pages 地址。浏览器在后台调用 VPS 的 HTTPS API，构建目录只包含静态代码和展馆资源。更换 API 域名时，更新 GitHub 仓库变量 `ZJUMAA_WORKBENCH_URL` 和服务器的 `ZJUMAA_HOST`。

VPS 通过 `ssh myvps` 使用密钥管理。项目位于 `/srv/zjumaa`，`docker compose up -d --build` 更新服务。Caddy 处理 HTTPS，Fastify 与 PostgreSQL 位于容器内网。API 允许 Pages 的指定来源访问，登录使用分区 HttpOnly Cookie，需要支持分区 Cookie 的浏览器。数据库密码与会话密钥保存在服务端私有 `.env` 中，名单原件保存在本机。

`deploy/backup.sh` 每天北京时间 03:20 运行，短暂停止 API，将 PostgreSQL 数据和附件归档为 `backups/latest.tar.gz`。恢复时将 `database.dump` 交给 `pg_restore` 恢复到空数据库，再恢复同一归档的 `uploads.tar` 并启动 API。恢复后重新登录。
