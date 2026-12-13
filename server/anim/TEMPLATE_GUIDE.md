# 代码动画模板撰写指南

给「写一个新动画模板」的人或 AI 看。照着这份写，模板第一次就能过引擎质检。

一个模板 = **一个自包含的 TSX 文件**（声明式 React 组件，raea 渲染成 MP4）。
渲染前服务端会把「套件」内联到源码顶部（`index.mjs` 的 `buildEdit`），所以模板里**只写 `import … from "raea"` / `"react"`**，其余一律从套件拿。

## 1. 最小骨架

```tsx
// 要点卡：一句标题 + 最多四条要点逐条入场。
// props: title 标题（可空）| items 要点（数组或换行分隔，最多 4 条）| note 出处（可空）
import { AbsoluteFill, Animate, Composition, registerRoot, slide } from "raea";

function MyCard(raw) {
  const props = raw || {};
  const u = kitU();                    // 设计稿按 KIT_W×KIT_H 排版，实际尺寸不同时整体等比缩放
  const px = (n) => Math.round(n * u); // 所有尺寸都过一遍 px()

  const items = kitList(props.items, 4, 60);
  const head = kitHeadFit(props.title, props.note, KIT_INNER, 68, 40);

  return (
    <AbsoluteFill style={{ backgroundColor: KIT.paper, fontFamily: KIT_FACE, color: KIT.pine }}>
      <style>{KIT_CSS}</style>        {/* 内联的中文字体（Noto Sans SC），必须带上 */}
      <KitDrift u={u}>                {/* 内容一律包在 KitDrift 里：标准留白 + 持续微动 */}
        <KitHead title={head.title} note={head.note} px={px} />
        {items.map((t, i) => {
          const row = kitFit(t, KIT_INNER - 40, 1, 56, 36);
          return (
            <Animate key={i} enter={slide({ from: "left", distance: 40 })} at={10 + i * 7}
              style={{ display: "flex", gap: px(22) }}>
              <div style={{ width: px(14), borderRadius: px(4), backgroundColor: i === 0 ? KIT.crimson : KIT.gold }} />
              <div style={{ fontSize: px(row.size), fontWeight: 700, lineHeight: 1.2 }}>
                <KitLines fit={row} />
              </div>
            </Animate>
          );
        })}
      </KitDrift>
    </AbsoluteFill>
  );
}

registerRoot(() => (
  <Composition id="raibbit" component={MyCard} width={KIT_W} height={KIT_H} fps={KIT_FPS} durationInFrames={90}
    defaultProps={{ title: "标题", items: ["第一条", "第二条"], note: "" }}
    calculateMetadata={kitMetadata} />
));
```

- `Composition` 的 `id` 固定 `"raibbit"`；`width/height/durationInFrames` 只是给作者单独预览用的，实际由 `calculateMetadata={kitMetadata}` 按 props 覆盖。
- `defaultProps` 只在单独预览时生效。产品里服务端会把清单里的**每个字段都传进来**（没填的文字是 `""`、数字是 `null`），所以模板必须把 `""` / `null` 当「不显示」处理，不要用 `props.x || "示例文案"` 这种兜底。

## 2. 套件（已内联在顶部，不要重复定义这些名字）

| 名字 | 用途 |
|---|---|
| `KIT` | 配色：`paper` `paperHi` `paperEdge` `pine` `pineMid` `gold` `goldLight` `crimson` `metaText` `hairline`（与视频工坊的纸墨配色一致） |
| `KIT_CSS` | `@font-face` 声明，放进 `<style>{KIT_CSS}</style>` |
| `KIT_FACE` | 字体族名 `'Raibbit Sans'` |
| `KIT_W` `KIT_H` `KIT_FPS` | 设计稿尺寸 1080×666、30 fps |
| `KIT_PAD_X` `KIT_PAD_Y` `KIT_INNER` | 标准留白（64 / 88）和内容宽度（952） |
| `kitU()` | 缩放系数：实际出片尺寸 ÷ 设计稿尺寸 |
| `KitDrift` | 内容包装：标准留白 + 纵向 flex + 整段片子 1 → 1.03 极缓推近 |
| `kitStr(v, max)` | 清洗文字（去控制字符、压空白、限长） |
| `kitList(v, max, maxLen)` | 数组或「换行 / 分号分隔的字符串」→ 字符串数组 |
| `kitNum(v, fb)` | 数字参数：`""` / `null` 取兜底值 `fb`（`Number("")` 是 0，不能直接转） |
| `kitFit(text, width, maxLines, max, min)` | 在 `width` 宽、最多 `maxLines` 行内放下一段字：字号从 `max` 退到 `min`，仍放不下就截短加省略号。返回 `{ lines, size }` |
| `kitHeadFit(title, note, width, titleMax, titleMin)` | 标题和出处同占一行：出处最多占四成宽。返回 `{ title, note }`（都是 `kitFit` 的结果） |
| `KitHead` | 顶部一行：标题在左（rise 入场），出处小字靠右（fade 入场）。空的不出 |
| `KitLines` | 把 `kitFit` 的结果逐行渲染（每行不折行） |
| `kitMetadata` | 时长 / 尺寸跟随 props |
| `kitWidth` `kitAtoms` `kitWrap` | `kitFit` 的底层：按字宽折行（CJK 一个字一个单位，拉丁 / 数字串不断开） |

## 3. 硬规则（引擎质检会拦，违反就渲不出来）

在 1080×666 下量出来的：

1. **安全区**：文字离上下各留 74 px、左右各留 34 px。用 `KitDrift` + `px()` 排版自然满足；别把文字贴到 `AbsoluteFill` 边上。
2. **最小字号 40 px**（按 1080 宽算）。`kitFit` 的 `min` 不要低于 40。
3. **对比度 ≥ 3:1**。`KIT.gold` 在纸色底上只有 2.8:1：**金色只做色块不做字**，字用 `pine` / `crimson` / `metaText`。
4. **画面不能静止 ≥ 3 秒**（判 error）。`KitDrift` 的缓慢推近已经解决，所以内容必须包在它里面；不要再套一层 `overflow: hidden` 把这个推近抵消掉。
5. **文字不能被裁切**（判 error）。长文案一律走 `kitFit` + `KitLines`，不要手写 `whiteSpace: "nowrap"` 放任意长的用户文字。
6. **`tick` 数字必须放在 `display: "flex"` 的容器里**。引擎会把数字的字号记成默认 16，不放 flex 容器里会误报「字号低于下限」。
7. **`animate={{…}}` 只对 `<Animate>` 生效**；写在普通 `div` 上会被忽略。
8. **`fill({ to, frames })` 会把宽度撑到父容器的 100%**：要「一条线铺到 x%」，外面套一层底轨当整行（见内置 `bullet-list.tsx`）。
9. **`track({ 0: 1, [N]: 1.03 }, "linear")`**：曲线是第二个参数，不是选项对象。
10. **`at` 从最近的 `<Sequence>` 起算**；没用 `Sequence` 就从 0 起算。帧数 = 秒 × 30。

## 4. props 约定

- `seconds` `width` `height` 是保留字段，由产品按「本幕时长 × 轮播视窗比例」传入，不要在清单里声明它们。
- 文字：`""` = 不显示。数字：`null` = 不显示（用 `kitNum(v, 兜底值)` 读）。
- 模板要容忍「整栏留空」：任何一栏为空都不该崩，也不该露出示例文案。
- 动画节奏：入场在前 1 秒内走完，之后是 `KitDrift` 的持续微动；本幕一般 2.5–7.5 秒，最短 0.5 秒时也要好看（第 0 帧就该有完整可读的主体）。

## 5. 清单（`templates.json` 的一条，或 `POST /api/anim/templates` 的 body）

```json
{
  "id": "stat-card",
  "name": "数据卡",
  "desc": "一个关键数字滚动放大，配一句结论和进度条。适合「一个数字说明一件事」的分幕。",
  "sample": { "kicker": "关键数据", "value": 73, "unit": "%", "label": "在这里写一句结论" },
  "props": [
    { "key": "kicker", "label": "引导词", "type": "text", "placeholder": "数字前面的一句短语（可空）", "maxLen": 18 },
    { "key": "value", "label": "数字", "type": "number", "either": "main" },
    { "key": "label", "label": "结论", "type": "textarea", "maxLen": 40, "required": true },
    { "key": "accent", "label": "数字颜色", "type": "select", "options": [["pine", "墨绿"], ["crimson", "朱红"]], "default": "pine" }
  ]
}
```

- `type`：`text` 单行 / `textarea` 多行 / `number` / `select`。
- `sample`：示例参数，给「填入示例」和模板缩略图用，要是一套**完整好看**的值。
- `default`：语义默认值（小数位 0、颜色 pine 这种）。没给 `default` 的字段产品会传 `""` / `null`，不会退回 `sample`。
- `required: true`：必填。`either: "组名"`：同组至少填一个。两者在服务端和界面都会校验。
- `maxLen` / `min` / `max`：界面输入框的限制。
- `id`：内置模板用短横线小写；自定义模板由服务端分配 `c-xxxxxxxx`。

## 6. 自检

```bash
# 渲一段 5 秒的片子，打印质检结论和耗时（输出在 %TEMP%/raibbit-anim-try）
node tools/anim-try.mjs path/to/template.tsx '{"title":"标题","items":["一","二"],"note":""}' 5

# 抽几帧看画面
raea render edit.tsx --props props.json --at 0,12,30 -o stills     # → stills/frame-0000N.png
```

内置四个模板（`server/anim/compositions/`）都按这份规则写，改之前先跑 `node tools/anim-try.mjs builtin` 确认基线全过。
