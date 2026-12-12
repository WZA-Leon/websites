# 问卷上传（纯前端直连 Reori）

问卷页 `inquiry.html` 的「提交档案」按钮用浏览器 JS 直接向 Reori 分享数据库追加一条 JSON，**不需要数据库令牌，也不需要 Cloudflare 中转或人机验证**。访客看不到任何输入框：分享码写在 `js/reori-config.js` 里，由站长填一次。

## 需要你做的三步

### 1. 在 Reori 设置分享权限

打开该分享的权限设置（`.acl.json`），让**未登录用户（visitor）只能追加、不能读取**，并把追加限制在 `profiles/` 目录：

```json
{
  "version": 3,
  "roles": [
    { "id": "visitor", "name": "未登录用户", "level": "none", "append": true },
    { "id": "admin", "name": "管理员", "level": "rw", "append": true }
  ],
  "rules": [
    { "path": "profiles", "visitor": "r+a" }
  ]
}
```

要点：

- `level: "none"` 保证访客**读不到**别人的档案；`append: true` 才允许提交。
- 规则里的 `r+a` 表示「可读 + 可追加」。若只想提交、不想让访客读取，改用只含追加的写法（如 `a`），或把读级别留给管理员组。
- 你自己用站长/管理员账号登录 Reori，即可浏览 `profiles/` 下的所有 JSON。
- **务必确认线上实际生效**：权限改完后，用未登录浏览器打开 `https://reori.cn/f/<分享码>/.db/list?path=profiles`，应当被拒绝（403）；否则说明访客能读别人的联系方式，此时不要开放上传。

### 2. 填入分享码

编辑 `js/reori-config.js`，二选一：

```js
// 方式 A：明文
window.REORI_UPLOAD = { share: '你的分享码' };

// 方式 B：base64（避免一眼看到，不是加密）
// 控制台执行 btoa('你的分享码')，把结果填进 shareB64
window.REORI_UPLOAD = { shareB64: '你的base64' };
```

分享码来自分享链接 `https://reori.cn/f/<分享码>/` 中间那一段。填好后部署即可，访客无需任何配置。

### 3. 验证

1. 打开线上 `https://wza-leon.top/inquiry`，填完必填项，点「提交档案」。
2. 成功会提示「档案已提交」，并以 `profiles/inquiry-<日期>-<随机ID>.json` 落盘。
3. 用站长身份在 Reori 后台的 `profiles/` 里确认能看到这份 JSON。
4. 再用**未登录**浏览器尝试读取该目录，确认被拒绝。

## 常见报错

| 现象 | 原因 |
| --- | --- |
| 「云存档拒绝了这次提交…追加权限」 | 分享没有给 visitor 开放 append，或规则路径不匹配 |
| 「找不到对应的分享」 | 分享码错误，或分享已删除/过期 |
| 「无法连接到 Reori 云存档」 | 网络问题，或分享禁止跨域（CORS）访问 |
| 「档案内容过大」 | 单份 JSON 超过 60KB，需要精简 |
| 按钮一直禁用并提示未配置 | `js/reori-config.js` 里的分享码没填或格式不对 |

## 关于“隐藏”的限度

纯前端方案里分享码一定存在于浏览器可下载的 JS 中，base64 只是避免被一眼看到，**任何人仍可解出并直接向你的分享追加数据**。因此：

- 真正的防线是第 1 步的权限设置（visitor 只追加、不可读），而不是隐藏分享码。
- 无法防止恶意者批量提交垃圾数据。若将来需要限制频率、过滤垃圾或彻底隐藏分享码，才需要引入服务端中转（Cloudflare Pages Function 等）；当前按你的要求不做。
- 问卷包含姓名、电话、学校等个人资料，页面已明确提示会提交给站长。
