# 网页端与管理后台（PHP + MySQL，V11）

门店人员管理系统的 Web 端，包含员工端页面与管理员后台，同时为 Android / iOS 原生端提供 JSON 接口。无前端构建步骤，纯 PHP + 原生 JavaScript/CSS，上传到任意支持 PHP 的主机即可运行。

## 本版更新（V11）

- **V11 主题**：新增 `assets/css/v11.css`，调整配色、圆角、阴影与卡片层级，页面统一接入主题变量。
- **信息架构调整**：员工端首页与工作台重新分组；管理后台按人员、事务、门店分区，新增运营、订单、宿舍、餐食、飞书等入口。
- **任务系统改造**：任务检查项、子任务关联、复查/改派、逾期与已完成视图，对应 `migrations/20261207_task_check_assignments.sql`、`20261209_task_item_link_subtask_review.sql`。
- **播报设置**：新增播报队列与播报设置页（`admin-broadcast.html`、`lib/broadcast*.php`、`migrations/20261209_broadcast_queue.sql`）。
- **新增业务模块**：运营通只读同步与飞书提醒、HR 同步、订单/出餐同步、小票打印、宿舍管理、员工餐、货损、食安巡检、客服查询等。

## 技术栈

| 项 | 说明 |
| --- | --- |
| 后端 | PHP 7.4+（推荐 8.x），PDO MySQL |
| 数据库 | MySQL 5.7+ / MariaDB 10.3+，utf8mb4 |
| 前端 | 原生 HTML/CSS/JavaScript，无框架、无打包 |
| 鉴权 | 网页 Session；原生 App 使用 `X-App-Token` |
| 部署 | Apache（含 `.htaccess`）或 Nginx + PHP-FPM |

## 目录说明

```
web/
├── api.php                 # 接口单入口：POST api.php?action=xxx
├── install.php             # 安装向导：生成 config.php、导入 schema.sql
├── config.sample.php       # 配置模板（仅占位值，不含真实口令）
├── schema.sql              # 完整表结构与演示数据
├── migrations/             # 增量 SQL（按文件名日期顺序执行）
├── lib/
│   ├── bootstrap.php       # 配置、PDO、会话、通用工具
│   ├── token_auth.php      # App Token 鉴权
│   ├── api_routes.php      # action 路由表
│   └── *_actions.php       # 各业务模块（任务、排班、考勤、薪资、效期、报销、播报、同步等）
├── assets/
│   ├── css/                # v9 / v10 / v11 主题与页面样式
│   ├── js/                 # 公共脚本、页面脚本、扫码与二维码引擎
│   └── img/                # 图标与品牌资源
├── landing/                # 产品介绍页
├── *.html                  # 员工端页面
├── admin-*.html            # 管理后台页面
└── uploads/                # 运行时上传目录（不入库，需可写）
```

## 部署

1. 环境：PHP 7.4+、MySQL 5.7+ / MariaDB 10.3+，站点根目录指向 `web/`。
2. 上传 `web/` 到目标主机，Apache 需允许 `.htaccess`；Nginx 请自行配置 PHP-FPM 与 `index.html` 默认页。
3. 创建配置文件（二选一）：
   - **推荐**：浏览器访问 `install.php`，按向导填写数据库与管理员账号，自动生成 `config.php` 并导入 `schema.sql`。
   - **手动**：复制 `config.sample.php` 为 `config.php`，至少填写：
     - `db.host` / `db.port` / `db.name` / `db.user` / `db.pass`
     - `app.public_url`（站点对外地址，CLI 计划任务需要）
     - `app.cron_token`、`app.sync_token`（随机长字符串，供定时任务与同步入口校验）
     - `app.opsSync.shop_id` 等运营通同步参数（按需）
4. 确保 `uploads/` 存在且可写（安装向导会尝试创建）。
5. 按文件名顺序执行 `migrations/` 中尚未应用的增量 SQL。
6. 安装完成后删除或限制 `install.php` 的访问。

> 真实的 `config.php`、`config.order-sync.php`、`config.hr-sync.php`、`config.customer-query.php` 均已加入 `.gitignore`，请勿提交。订单同步、HR 同步与客服查询的独立加密密钥由后台对应页面生成并保存在这些文件中。

## 接口约定

- 单入口：`POST /api.php?action=<模块.动作>`，请求体为 JSON。
- 成功：`{"ok":true,"data":...}`；失败：`{"ok":false,"error":"...","code":"..."}`。
- 原生 App：先调用 `auth.appLogin` 获取 Token（30 天），后续请求带请求头 `X-App-Token`；失效返回 HTTP 401 与 `TOKEN_INVALID` / `TOKEN_EXPIRED` / `TOKEN_REVOKED`。
- 定时/同步入口：`cron.php`、`hr-sync.php`、`ops-sync.php`、`order-sync.php`，通过 `token` 参数校验。

## 安全与仓库约定

- 仓库不包含 `config.php`、上传文件、日志、缓存、压缩包与 `node_modules`。
- 演示数据与演示账号（弱密码）仅用于本地体验，正式使用前请清空并重置密码。
- 生产环境强制 HTTPS，关闭 `display_errors`，并使用仅授权当前库的独立数据库账号。
- GitHub Pages 无法运行 PHP，本目录必须部署到 PHP 主机。
