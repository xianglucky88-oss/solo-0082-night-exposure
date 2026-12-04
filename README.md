# 夜弧叠片

摄影师载入同机位夜景帧和暗场，逐帧筛除受污染曝光，在固定像素坐标合成轨迹并标明每像素贡献来源。

## 本地启动

需要 Node.js 20 或更高版本，使用 Linux 或其他支持 Node.js 的系统。项目无第三方 npm 依赖。

```sh
npm run build
npm start
```

浏览器打开 `http://127.0.0.1:8080`。用 `PORT=8090 npm start` 修改端口。默认监听回环地址。在容器内服务时可显式设置 `BIND_HOST=0.0.0.0`。

导入同一机位、同一画幅、同一 LDR sRGB 输出的 PNG 或 JPEG。每边为 8–320 像素。最多导入 32 张曝光和 8 张暗场。曝光输入按文件列表顺序，UI 按组指定曝光时长。检查天空背景、饱和比与热点掩膜，可覆盖每帧的自动取舍。下载星轨或来源 PNG，亦可下载场次 JSON。

`npm run demo` 输出所有内置场景走过生产模块的结果。自动化测试延后。

## 双轨分层

`stack/dual-track.js` 把长曝里交叠的两条星弧拆成可分别开关的两层，再线性加回复合回原暗场校正结果。
规则与模块说明见 [`stack/DUAL_TRACK.md`](stack/DUAL_TRACK.md)，合成场验收：

```sh
npm run verify:dual
npm run demo -- dualTrack
```
