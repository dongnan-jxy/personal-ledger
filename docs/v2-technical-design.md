# 个人记账工具 V2 技术设计

## 目标与边界

在现有 React 界面基础上增加 Android 应用。网页继续连接现有 FastAPI 和电脑 SQLite；Android 使用手机本机 SQLite，离线运行，账本从空数据开始。两端不自动同步或迁移数据。本期不添加备份恢复、账号或云服务。

## 技术方案

- 使用 Capacitor 将 Vite 构建后的网页资源封装为 Android 应用，复用 React 界面。Android 最低支持版本随所选 Capacitor 版本的官方要求确定，至少覆盖 Android 8（API 26）。
- 新增 TypeScript 数据访问接口，包含交易的查询、新增、修改、删除；分类的查询、新增、重命名、删除；以及按月汇总。界面调用该接口，不直接调用 `fetch` 或原生插件。
- 网页实现通过现有 FastAPI 接口读写，保留现有网页数据库及行为。Android 实现通过自定义 Capacitor Android 插件访问原生 SQLite，不启动 Python 服务，也不访问电脑上的 API。
- Android 插件使用 `SQLiteOpenHelper` 管理应用私有数据库和版本升级。首次初始化建立交易、分类表及默认分类；后续启动保留已有数据。分类重命名与历史记录更新放在同一数据库事务中；已使用分类不可删除，交易写入时校验分类。
- 金额以整数分存储，单笔金额遵循现有上限。原生层使用 64 位整数，汇总使用不会丢失精度的整数计算；跨 JS 桥的汇总金额使用十进制整数字符串，避免 JavaScript 数字精度丢失。支出分类占比仅按所选月份支出计算，零支出不计算占比。
- 插件和网页适配器返回一致的数据类型和可读错误信息。数据库操作在后台线程执行；初始化失败时向用户展示错误和重试入口，避免将读取失败显示为空账本。

## 构建与安装

1. 准备与所选 Capacitor 版本兼容的 Node.js、Android Studio、Android SDK 和 Android Studio 自带的 JDK。
2. 安装并固定相互兼容的 Capacitor 依赖，生成 Android 工程；将 Vite 输出目录 `dist` 配置为封装资源目录。
3. 运行 `npm run build`，再运行 `npx cap sync android`；在 Android 工程中使用 Gradle 构建 debug APK。
4. 将生成的 debug APK 安装到 Android 设备或模拟器。最终交付时记录 APK 路径、安装方式、支持的 Android 版本和签名方式；不发布应用商店。

## 验证与阶段交付

- **基础工程阶段：** APK 可构建、安装并打开基础页面；此时尚不宣称已支持离线记账。
- **离线数据阶段：** 在无网络条件下验证交易增删改查、分类管理、筛选、月度统计、零支出和数据重启后保留；覆盖金额精度及分类重命名、删除保护。
- **移动端适配阶段：** 在手机尺寸下检查表单、弹窗、分类筛选和图表，确保触控操作可用。
- **最终验收：** 分别验证 Android 离线功能与现有网页功能，运行 `npm run build`，整理 APK 和安装说明。测试使用独立数据，不操作用户账本。

## 环境现状

当前工作区已有 React/Vite 前端和 FastAPI/SQLite 后端。当前终端 PATH 中未找到 `java`、`adb` 或 `gradle`，也未检测到 `ANDROID_HOME` 或 `ANDROID_SDK_ROOT`；这不代表 Android Studio 或 SDK 一定未安装。生成 APK 前需进一步确认实际安装位置和版本。

## 参考资料

- [Capacitor Android 文档](https://capacitorjs.com/docs/android)
- [Capacitor Android 原生插件指南](https://capacitorjs.com/docs/v8/plugins/android)
- [Capacitor 环境准备](https://capacitorjs.com/docs/getting-started/environment-setup)
- [Android SQLiteOpenHelper](https://developer.android.com/reference/android/database/sqlite/SQLiteOpenHelper)
