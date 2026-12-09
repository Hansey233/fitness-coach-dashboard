# 云端自动同步与托管部署指南（零成本 · 电脑关机也会自动更新）

本方案采用 **Google Apps Script（安全只读接口） + GitHub Actions（每天北京时间 09:00 / 12:30 / 21:30 自动拉取并加密） + GitHub Pages（静态托管）**，国内微信点开即可直接浏览，教练端无需翻墙、无需登录 Google。

---

## 第一步：给 Google 表格部署只读同步脚本（约 2 分钟）

1. 打开你的 Google 表格 **《每日减脂饮食与卡路里记录表》**。
2. 点击顶部菜单：**扩展程序（Extensions）→ Apps Script**。
3. 清空默认代码，将项目中的 [apps_script.gs](deploy/apps_script.gs) 全部内容复制粘贴进去，点击保存。
4. 点击左侧齿轮图标 **项目设置（Project Settings）** → 滑到底部 **脚本属性（Script Properties）** → 点击 **添加脚本属性**：
   - 属性名：`SYNC_TOKEN`
   - 属性值：自己设置一串随机密钥（例如 `fit2026_coach_secret_9a8b`），记下来。
5. 点击右上角 **部署（Deploy）→ 新建部署（New deployment）**：
   - 选择类型：**Web 应用（Web app）**
   - 执行身份（Execute as）：**我（Me）**
   - 谁有权限访问（Who has access）：**任何人（Anyone）**（不用担心，脚本会严格校验上面的 `SYNC_TOKEN`）
6. 完成授权后，复制生成的 **Web 应用 URL**（以 `https://script.google.com/macros/s/.../exec` 结尾）。

---

## 第二步：上传到 GitHub 并开启每天 9 点自动同步（约 3 分钟）

1. 登录你的 [GitHub](https://github.com) 账号，新建一个仓库（例如 `fitness-coach-dashboard`，**设为 Public 或 Private 均可**——注意：如果用免费版 GitHub Pages，仓库通常需要设为 Public；**不用担心隐私**，因为所有健康数据都经过 `ChaCha20 + HMAC-SHA256` 加密存储在 `data.enc.json` 中，没有口令无法解密，且已配置 `noindex` 防搜索引擎收录）。
2. 将本项目文件夹中的所有文件上传到该仓库根目录（保持 `.github/workflows/sync-and-deploy.yml` 路径完整）。
3. 进入仓库的 **Settings → Secrets and variables → Actions → New repository secret**，添加以下 **3 个 Secret**：
   - `APPS_SCRIPT_URL`：第一步复制的 Web 应用 URL
   - `APPS_SCRIPT_TOKEN`：第一步设置的 `SYNC_TOKEN`
   - `SITE_PASSCODE`：你设定的访问口令（默认是 `2026`，建议改为你自己的 4–8 位字母或数字）
4. 进入仓库 **Settings → Pages**：
   - Source 选择 **GitHub Actions**。
5. 进入仓库 **Actions** 页面 → 选择 **Sync Google Sheet & Deploy Dashboard** → 点击右侧 **Run workflow** 手动触发第一次同步与发布。

---

## 第三步：获取链接并分享给教练

1. 约 30 秒部署完成后，Actions 页面会显示你的专属网址，例如：
   `https://<你的GitHub用户名>.github.io/fitness-coach-dashboard/`
2. 在你自己的手机或电脑打开该网址，输入 `SITE_PASSCODE` 解锁。
3. 点击页面右上角的 **「复制教练免密链接」**（链接末尾自带 `#key=...`，在前端本地解密，不会上传到服务器），直接发到微信给教练即可点开即看！
4. 之后每天 **北京时间 09:00**（以及 **12:30**、**21:30** 补刷兜底），云端会自动读取 Google 表格最新数据并更新网页；如果某天你想立刻手动刷新，去 GitHub 仓库的 **Actions → Run workflow** 点一下即可。
