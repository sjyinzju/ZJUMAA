# ZJUMAA · 浙江大学艺术与考古博物馆

面向游客、志愿者和志愿队管理者的艺博馆综合网站。从首屏向下滚动或点击「走进历史」，即可近看正门，并在第一次驻足时看到馆情文档和各角色的栏目入口。继续滚动或点击「进入博物馆」，沿门厅和长廊鉴赏十件青铜器、碑刻与书画，拖动旋转器物，或放大纵览立轴。路线末尾设有馆中问答。

「关于博物馆」介绍馆史、建筑、馆藏和参观方式。展览信息、登录、注册、志愿者和团队服务已预留页面，业务内容将在后续阶段接入。

## 本地运行

```sh
npm ci
npm run dev
npm run build
```

开发服务首页支持通过 `?role=visitor`、`?role=volunteer` 或 `?role=admin` 预览相应菜单。静态站默认以匿名身份访问，正式登录后将由服务端会话提供角色。文档和栏目使用 `#/` 路由，可直接访问或刷新，例如 `#/about/architecture`。

## 项目结构

| 路径 | 用途 |
| --- | --- |
| `src/main.ts`、`src/portal/` | 页面路由、角色菜单与网站样式 |
| `src/documents/` | 通用文档布局、目录及馆情正文 |
| `src/exhibition/` | Three.js 三维参观、展签粒子、首页消散和馆中问答 |
| `public/` | 模型、画心、馆情照片等网站素材 |
| `database/migrations/` | 服务器侧 PostgreSQL 迁移 |
| `tools/` | 模型、贴图和字体的制作脚本 |

网站使用 Vite、TypeScript 和 Three.js，建筑及器物由 Blender 制作。静态构建产物为 `dist/`，GitHub Pages 使用仓库子路径。[在线展览](https://sjyinzju.github.io/ZJUMAA/)

## 数据库

初始迁移创建 `users` 和 `documents` 两张空表。用户表保存邮箱、显示名与角色，文档表保存标题、正文、唯一地址名称及作者关系。待服务器上的空数据库配置好后，从仓库根目录运行以下命令（PowerShell）。连接信息保存在服务器环境中，后续由业务服务读写并更新文档修改时间。

```powershell
psql --dbname "$env:DATABASE_URL" --set=ON_ERROR_STOP=1 --file=database/migrations/001_initial.sql
```
