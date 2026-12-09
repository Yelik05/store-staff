<?php
/* config.sample.php — 配置样例。正式环境请通过 install.php 生成 config.php，无需手动改名。 */
return array(
    'db' => array(
        'host' => 'localhost',
        'port' => 3306,
        'name' => 'store_staff',
        'user' => 'db_user',
        'pass' => 'db_password',
        'charset' => 'utf8mb4'
    ),
    'app' => array(
        'timezone' => 'Asia/Shanghai',
        'session_name' => 'TSSTAFFSID',
        'upload_max_mb' => 20,
        /* 站点对外访问地址；留空时按当前请求推断。填写后 CLI 计划任务生成的链接也可正确定向 */
        'public_url' => '',
        /* 计划任务密钥；install.php 会自动生成。手动部署时请填写一个足够长的随机字符串 */
        'cron_token' => '',
        /* 订单/出餐同步入口密钥；install.php 会自动生成。留空时回退 cron_token。
         * 订单同步账号密码的加密密钥单独保存在 config.order-sync.php，不在此文件。 */
        'sync_token' => '',
        /* 塔塔运营通（待办提醒 / 诊断周报）只读同步。
         * 账号密码可登录后台「运营通配置」保存（AES-256-GCM 加密存库），
         * 也可通过服务器环境变量配置（优先级更高）：
         *   OPS_GZT_ACCOUNT / OPS_GZT_PASSWORD
         * 如运营通触发图形验证码，可改设 OPS_GZT_TOKEN（会话 token，仅环境变量）。
         * 配置优先级：环境变量 > 后台页面配置 > 以下非敏感项 > 默认值。 */
        'opsSync' => array(
            'enabled' => true,
            'base_url' => 'https://gzt.tastientech.com',
            'shop_id' => '',
            'brand_id' => '105717',
            'role_type' => 'SHOP',
            'terminal_id' => 'store-staff-ops-sync',
            'interval_sec' => 900,
            'retry' => 2,
            'timeout' => 20
        )
    )
);
