# 个人记账工具

一款支持网页和 Android 的个人记账应用，帮助你记录日常收支，并通过月度、年度统计了解支出构成。

## 功能

- 添加、编辑和删除收入与支出记录，支持备注和日期。
- 自定义收入、支出分类，并按月份和分类筛选明细。
- 查看月度、年度收支汇总，通过饼状图查看各支出分类的金额及占比。分类统计仅包含支出。
- Android 使用设备本地 SQLite 数据库，支持离线记账；网页版本使用本地 FastAPI 服务和 SQLite 数据库。

Android 版本已在真实手机上验证：断网操作和 App 重启正常，重启后账目与分类仍然保留。项目目前不提供账户、云同步或自动备份，请自行备份重要数据。

## 技术栈

React、TypeScript、Vite、Python、FastAPI、SQLite、Capacitor 和 Android。

## 网页版运行

需要 Node.js、npm 和 Python。以下命令适用于 Windows PowerShell，在项目根目录执行：

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -i https://pypi.tuna.tsinghua.edu.cn/simple -r backend/requirements.txt
uvicorn app.main:app --app-dir backend --reload --port 8000
```

另外打开一个终端，运行前端：

```powershell
npm install
npm run dev
```

访问终端显示的地址，默认是 `http://localhost:5173`。后端默认在 `http://localhost:8000` 运行，首次启动会创建 `backend/data/ledger.sqlite3`。

## 构建 Android 调试包

需要 JDK 21、Android SDK 和 Node.js。配置好 Android 开发环境后，在项目根目录执行：

```powershell
npm install
npm run android:sync
Set-Location android
.\gradlew.bat assembleDebug
```

如果工具安装在项目内的 `.android-tools`，可以在同步前运行 `. .\scripts\android-env.ps1` 来设置环境变量。调试包位于 `android/app/build/outputs/apk/debug/app-debug.apk`。

## 数据与隐私

账目保存在本机或手机本地，不会自动同步到其他设备。数据库、环境变量文件、Android 签名密钥和构建产物已加入忽略规则，请勿手动强制提交。仓库不包含实际账目。

## 项目文档

- [第二版需求](docs/v2-requirements.md)
- [第二版技术设计](docs/v2-technical-design.md)
