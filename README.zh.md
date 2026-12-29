# @miorin/spatial-canvas

可平移、可缩放的 React 画布引擎：相机几何、手势、点阵背景，以及画在单张屏幕坐标 `<canvas>` 上的连线。
它不带视觉设计，卡片、工具条与类名都由使用方提供。

边界与不变量见 [DESIGN.md](DESIGN.md)，示例代码见 [README.md](README.md)。

## 使用

`useSpatialCamera` 持有相机。
把它的 `viewportRef`、`gridRef`、`worldRef` 交给三个元素；缩放时需要保持屏幕大小的元素，通过 `zoomRegistry` 登记。
`world` 元素需要 `position: absolute; transform-origin: 0 0`。

滚轮平移，Ctrl 或 ⌘ 加滚轮以指针为中心缩放；`keepsWheel` 让卡片内的可滚动元素保留滚轮事件。

## 导出

- `@miorin/spatial-canvas`：`Box`、`Camera`，以及坐标换算、缩放、适应、聚焦和三次曲线连线的纯函数，不依赖 DOM 与 React。
- `@miorin/spatial-canvas/react`：`useSpatialCamera`、`EdgesLayer`，
  以及反向缩放工具 `ZoomRegistryContext` 与 `useCounterScaleRef`（在登记的元素上设置 `--canvas-zoom`）。

## 校验

```sh
npm run check
```
