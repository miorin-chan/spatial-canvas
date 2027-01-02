# @miorin/spatial-canvas

可平移、可缩放的 React 画布引擎：相机几何、手势、点阵背景，以及画在单张屏幕坐标 `<canvas>` 上的连线。
它不带视觉设计，卡片、工具条与类名都由使用方提供。

边界与不变量见 [DESIGN.md](DESIGN.md)，示例代码见 [README.md](README.md)。

## 使用

`useSpatialCamera` 持有相机。
把它的 `viewportRef`、`gridRef`、`worldRef` 交给三个元素；缩放时需要保持屏幕大小的元素，通过 `zoomRegistry` 登记。
`world` 元素需要 `position: absolute; transform-origin: 0 0`。

滚轮平移，Ctrl 或 ⌘ 加滚轮以指针为中心缩放；`keepsWheel` 让卡片内的可滚动元素保留滚轮事件。

浏览器默认会用手指滚动、缩放页面和选字，所以触屏操作先要设置样式。
视口元素及其内部的每个滚动容器都需要 `touch-action: none`，因为浏览器会在滚动容器里重新接管手指。
视口还需要 `user-select: none` 及其 `-webkit-` 前缀写法，否则手指停留时 Safari 会选中文字；需要能选中的正文，
再用这两种写法设回 `text`。

然后在手指的每次 `pointerdown` 时调用 `startPan`，使用方自己要拖动的元素除外。
手指移动几个像素后才开始平移，因此轻点仍是单击，长按仍能选字。
`startPan` 的第二个参数指定一个元素：开始拖动时，如果其中溢出的内容还能沿手指方向滚动，手指就滚动内容而不平移画布。
双指落在视口内任何位置都会自行捏合缩放，第二根手指的按下事件不会传给使用方，因此不会另起一次拖动。
`onPinchStart` 在捏合开始时调用，使用方在这里放弃第一根手指的拖动。

## 导出

- `@miorin/spatial-canvas`：`Box`、`Camera`，以及坐标换算、缩放、适应、聚焦和三次曲线连线的纯函数，不依赖 DOM 与 React。
- `@miorin/spatial-canvas/react`：`useSpatialCamera`、`EdgesLayer`，
  以及反向缩放工具 `ZoomRegistryContext` 与 `useCounterScaleRef`（在登记的元素上设置 `--canvas-zoom`）。
  `PanStart` 是 `startPan` 所接收的按下事件的类型。
  另有三项供使用方自己的拖动使用：`TOUCH_SLOP` 是手指开始拖动前允许移动的像素数，
  `isOnCanvas` 区分画布与从画布上打开、盖住页面的对话框，`isOnSelectionHandle` 判断手指是否落在选区两端。
  Safari 会自己移动选区的这一端，同时仍向页面报告这根手指，因此这时不应再拖动其他东西。

## 校验

```sh
pnpm run check
```
