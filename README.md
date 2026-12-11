# ZJUMAA · 浙江大学艺术与考古博物馆

向下滚动或点击「走进历史」，可在正门左侧看到馆情、展览与账号入口。继续入馆，可沿门厅和长廊欣赏十件青铜器、碑刻与书画，拖动旋转器物，并参与馆中问答。[公开展馆](https://sjyinzju.github.io/ZJUMAA/)

工作台支持游客注册和账号管理。三类账号共用登录页，可输入用户名、姓名或六位 UID。同名时使用 UID。志愿者可以报名考核、导览及坐班，查阅个人记录和全队云文档，并维护自己的文件。管理员可以审核账号、维护成员档案和团队知识库、发布活动及登记结果。[注册](https://sjyinzju.github.io/ZJUMAA/register) · [登录](https://sjyinzju.github.io/ZJUMAA/login)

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
- 姓名、部门、批次和身份唯一匹配到在队且尚未绑定的成员档案时，注册成功后可直接登录。未完全匹配的申请由管理员审核，已有的完整匹配申请在使用原密码登录时自动激活。档案重名且其他字段也相同时，可从团队管理或用 `npm run data -- invite <六位UID>` 签发个人邀请链接，私下交给本人确认对应档案。
- 团队管理可逐人编辑档案，也可勾选成员批量调整部门或批次、转正、晋升管理员和移出志愿者。移出后账号停用，历史活动和文档仍关联原档案。注册申请可通过、拒绝或删除。
- 文件夹、正文、修订号和附件元数据存于 PostgreSQL。Quill 在打开云文档时加载。附件存于私有目录，下载由 API 校验会话。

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

GitHub Actions 从 `main` 构建 `/ZJUMAA/` 下的静态前端，为每个栏目生成可直接访问和刷新的入口。旧的 `#/` 链接会切换到新地址。Pages 通过 `VITE_API_URL` 将表单、会话和文件请求直接提交给 VPS 的 HTTPS API，地址栏保持在 Pages。

VPS 通过 `ZJUMAA_PAGES_URL` 指定允许的 Pages 来源。Pages 会话使用分区 HttpOnly Cookie，独立工作台沿用同源会话。浏览器阻止分区会话时，登录页提供独立工作台入口。

VPS 通过 `ssh myvps` 管理。项目位于 `/srv/zjumaa`，`docker compose up -d --build` 更新服务。部署环境变量参照 `.env.example`，数据库密码与会话密钥保存在服务端私有 `.env` 中。经授权的成员档案、注册账号、登录会话和公开选项分别写入容器内网的 PostgreSQL。名单原件保存在本机。

`deploy/backup.sh` 每天北京时间 03:20 运行，短暂停止 API，将 PostgreSQL 自定义格式导出和附件归档为 `backups/latest.tar.gz`。恢复时将 `database.dump` 交给 `pg_restore` 恢复到空数据库，再恢复 `uploads.tar` 中的私有附件并启动 API。
