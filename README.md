# 智家遥控

局域网 Web 遥控器，通过 TinyTuya 学习和发送红外指令。

## 首次部署

在运行服务的电脑安装 Node.js 24、npm 和 Python 3（本机验证版本为 3.12）。在项目根目录打开 PowerShell，执行

```powershell
npm ci
python -m pip install --target .python-deps -r requirements.txt
if (!(Test-Path server/config/tuya.local.ts)) {
  Copy-Item server/config/tuya.example.ts server/config/tuya.local.ts
}
```

编辑 `server/config/tuya.local.ts`，每台设备一项。填写设备 ID `deviceId`、局域网 IPv4 地址 `ip`、16 字节本地密钥 `localKey` 和数字协议版本 `version`（3.3、3.4 或 3.5）。内部 `id` 唯一且保持不变。默认自动检测红外控制类型。检测失败或希望减少每次连接的耗时，可指定 `controlType: 1`（DPS 201/202）或 `controlType: 2`（DPS 1–13）。配置文件已被 Git 忽略。

取消示例设备的注释并填写配置，每次修改后重启服务。留空数组或缺少本地配置时，服务会显示 0 台设备，无法学习。系统只读取 `tuya.local.ts`，请勿将密钥写入模板或前端。SQLite 数据库默认为 `data/tuya.db`，首次启动为空库。迁移时请另行保留私有配置和数据库，在部署机器上安装 Python 依赖。

## 启动

```powershell
npm start
```

启动时 Node.js 会调用 `server/providers/tuya_ir.py --check`。出现 `TinyTuya IR ready` 表示 Python 和红外模块加载成功。自检不连接设备。若找不到 python，请检查服务账户的 PATH，也可用 `TUYA_PYTHON` 指定解释器绝对路径。

每次学习或发送时，Node.js 使用 `child_process.spawn` 为每台参与设备创建一个 Python 子进程。标准输入传递 JSON 指令和设备参数，标准输出返回学习到的 Base64 红外码或发送结果。取消学习时 Node.js 关闭输入管道，Python 退出学习并释放连接。子进程在任务完成后退出，无需单独运行 Python 服务或开放额外端口。

`npm run start` 每次都会先执行 `npm run build`，构建成功后再启动生产服务。构建需要安装开发依赖。已有最新构建产物时，可直接运行 `node server/index.ts` 跳过构建。

Windows 计划任务可将程序设为 `C:\Windows\System32\cmd.exe`，参数填 `/d /c npm run start`，起始目录填 `C:\D\Electron\Device`。运行账户需要能从 PATH 找到 Node.js、npm 和 Python。

本机打开 `http://localhost:3000`。手机连到同一局域网后，访问运行电脑的局域网 IPv4 地址和端口 3000。若防火墙拦截，只对可信专用网络允许访问。

生产服务默认监听所有网卡，无需登录。能访问该端口的人可以操作和删除遥控器。请勿向公网转发。可通过环境变量 `HOST` 绑定指定地址，用 `PORT` 修改端口。

开发时执行 `npm run dev`，默认仅监听本机 `http://127.0.0.1:3001`，可用 `PORT` 修改端口。Node 只监听 `server/` 下的变更并自动重启，前端热更新由 Vite 处理。与生产服务同时运行时，请为开发服务指定独立数据库，例如在 PowerShell 中先执行 `$env:DB_PATH = 'data/dev.db'`。运行 `npm test` 验证学习并发、路由及数据库持久化。

## 页面与服务端渲染

React Router 7 使用框架模式和 SSR。首页 `/`、红外设备 `/devices`、遥控器管理 `/remotes/:remoteId`、按键学习和定时任务 `/schedules` 均支持直接访问和刷新。路由 loader 在服务端读取数据，浏览器接管后处理按键和实时学习。删除操作会先进入独立确认页。界面采用原生 HTML、CSS 和 Lucide SVG 图标，无 UI 组件框架。

Node.js 内置 HTTP 服务在同一端口处理页面和接口。React Router 的资源路由负责 `/api/*`，包括红外学习事件流。页面和接口共用 SQLite 连接与定时调度器。开发时 Vite 以中间件模式运行，无需接口代理。生产时静态资源来自 `dist/client`，运行时还需要 `dist/server`、服务端源码和生产依赖。

`npm run typecheck` 生成路由类型并检查 TypeScript。`npm test` 会先构建应用，再通过本地 HTTP 请求验证生产 SSR 和接口。重新构建后需重启生产服务。

## 使用

- 首页和「红外设备」页显示已配置设备数量，不进行实时在线检测。点击遥控器按键后，卡片内会显示发送结果。指令下发成功只表示本地写入未报告错误，无法确认电器状态。
- 点击「添加遥控器」，输入名称、选择设备类型，再点「保存并添加按键」。已有遥控器可从卡片右上角的「管理」进入按键列表，点击「添加按键」。
- 输入按键名称，开始学习。所有已配置的红外设备同时参与，请对准设备按下实体遥控器。第一个有效结果生效，其余监听取消。全局同时只允许一个学习任务，超时为 30 秒。
- 学习完成后可测试发送，再点「保存并继续」或「保存并完成」。未保存的结果在 10 分钟后过期。重新学习后点击保存才会替换旧绑定。
- 在「管理遥控器」页面点击按键可改名和重新学习。按键的保存和删除独立生效，页面上方的「保存」用于遥控器名称和设备类型。

## 定时任务

首页点击「定时任务」查看和管理所有任务，也可以在「管理遥控器」页面中点「添加定时任务」。选择一个已学习按键、执行时间和重复方式。支持指定日期单次执行、每天、工作日（周一至周五）和自选星期。保存前可关闭「启用任务」。

- 以运行 Node.js 的电脑本地时间为准，精确到分钟。浏览器可关闭，电脑需保持唤醒且服务运行。
- 每次执行会读取按键最新绑定，只向该红外设备发送。使用电源切换键时，定时发送无法保证电器一定开机或关机。
- 任务列表显示下次执行时间和最近一次结果。错过执行分钟不会补发。设备离线或正在学习会记为失败，不自动重试。单次任务结束后可点「重新安排」设置新时间。
- 任务保存在同一 SQLite 数据库，重启后保留。删除按键或整个遥控器时会一并删除相关任务。

运行 `python -m unittest discover -s tests -p test_tuya.py` 可离线验证两类设备的学习、发送、取消和传输错误处理。
