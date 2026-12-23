# NodeSeek Lite

> ⚡ **Vibe Coding 产物** — 本项目由 [@yuyuko-o](https://github.com/yuyuko-o) 全程通过 **Vibe Coding**（AI 协作编程 + 真实网页实测调优）开发与迭代。不追求花哨架构，主打需求直出、极致轻量、用着顺手；如有 Bug 或改进建议，欢迎随时提 Issue 或 PR。

专为 **NodeSeek** 打造的轻量级单文件油猴增强脚本（支持 Tampermonkey / Violentmonkey），零外部框架依赖，针对老旧设备与低配机器做了专门的性能克制，保证高刷顺滑滚动。

## ✨ 核心特性

- **极致轻量，首屏无闪烁**：`document-start` 注入样式，全程零 `:has()` 选择器、零常驻轮询；配置变更按需局部生效，不重排整页。
- **外观与阅读优化**：深色 / 浅色 / 跟随系统主题、三档阅读字号（14 / 16 / 18px）、隐藏侧栏广告与签名栏、侧栏热榜（实时 / 日榜 / 周榜）。
- **轻量楼中楼与全帖合并**：直接复用原站节点缩进排版，不重建 Vue 实例；10 页以内自动限流双并发合并全帖，超长帖按需加载；跨页评论补齐轻量「回复 / 引用 / 原页跳转」操作栏。
- **回复与阅读增强**：底部悬浮回复框（自动聚焦、提交后自动收起）、滚动自动翻页、长回复自动折叠。
- **实用工具**：外链直达（跳过 `/jump` 中转）与清理 AFF 推广参数（支持自定义白名单）、自动签到（固定 / 随机）、用户等级与注册天数徽章（本地缓存防抖写入）、自定义用户备注标签、私信页草稿/预览/表情增强。
- **原生设置面板**：基于 `<dialog>` 实现，无 iframe，支持跨标签页配置同步。

## 📦 安装与使用

1. 安装浏览器扩展 [Tampermonkey](https://www.tampermonkey.net/) 或 [Violentmonkey](https://violentmonkey.github.io/)。
2. 👉 **[点击此处一键安装 `nodeseek-lite.user.js`](https://raw.githubusercontent.com/yuyuko-o/NodeSeek-Lite/main/nodeseek-lite.user.js)**（或手动复制仓库内 `nodeseek-lite.user.js` 新建脚本）。
3. 打开 [NodeSeek](https://www.nodeseek.com/)，点击油猴扩展菜单中的 **「⚙️ 打开 NodeSeek Lite 设置」** 即可按需开关各项功能。

## ⚠️ 关于 Vibe Coding 与说明

- 本脚本由作者通过 **Vibe Coding** 驱动 AI 编写，并在真实 NodeSeek 登录态页面下完成了 DOM 结构核对与滚动流畅度实测。
- 脚本仅在本地浏览器运行，不收集任何个人隐私或账号凭据；如遇到站点改版导致样式或功能异常，欢迎在 [Issues](https://github.com/yuyuko-o/NodeSeek-Lite/issues) 中反馈。
- **致谢与数据源说明**：部分视觉卡片与等级徽章排版风格参考了 `NodeSeek Flow`；侧栏热榜数据拉取自第三方公开只读接口 `api.222556.xyz`（可在设置中随时关闭）。

## 📄 License

[MIT](./LICENSE) © [yuyuko-o](https://github.com/yuyuko-o)
