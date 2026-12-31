// 把 3 个彩色插画模板注册进 templates.json（幂等）。
import { readFileSync, writeFileSync } from "node:fs";
const P = "D:/program/raibbit/server/anim/templates.json";
const list = JSON.parse(readFileSync(P, "utf8"));
const add = [
  {
    id: "illu-experiment", name: "彩插·实验双面板",
    desc: "薄荷绿/淡粉双面板 + 烧瓶/人物/对话气泡，扁平插画。对齐参考片「实验对照/两组人」场景。",
    sample: { title: "实验两组对照", leftTitle: "对照组", leftNote: "正常吃，吃得快", rightTitle: "实验组", rightNote: "信号连大脑", note: "本文为科技前沿资讯科普，不构成医疗建议" },
    props: [
      { key: "title", label: "卡组标题", type: "text", maxLen: 16 },
      { key: "leftTitle", label: "左·名称", type: "text", maxLen: 12, either: "left" },
      { key: "leftNote", label: "左·气泡文字", type: "text", maxLen: 14 },
      { key: "rightTitle", label: "右·名称", type: "text", maxLen: 12, either: "right" },
      { key: "rightNote", label: "右·气泡文字", type: "text", maxLen: 14 },
      { key: "note", label: "声明条", type: "text", placeholder: "本文为科技前沿资讯科普，不构成医疗建议", maxLen: 60 }
    ]
  },
  {
    id: "illu-data", name: "彩插·数据对照卡",
    desc: "把正文里的关键数字翻译成 2-3 张彩色对照卡（标签|数值|说明），逐张点亮。图文一一映射的核心模板。",
    sample: { title: "少吃多少才有效", cards: "电流组|9.6%|这顿进食量·非体重\n慢食组|23.6%|吃得慢·量更少\n饱感|一样|没觉得更饿", note: "本文为科技前沿资讯科普，不构成医疗建议" },
    props: [
      { key: "title", label: "卡组标题", type: "text", maxLen: 16 },
      { key: "cards", label: "数据卡（每行：标签|数值|说明，2-3行，数值必须来自正文）", type: "textarea", placeholder: "电流组|9.6%|这顿进食量\n饱感|一样|没觉得更饿", maxLen: 160, required: true },
      { key: "note", label: "声明条", type: "text", placeholder: "本文为科技前沿资讯科普，不构成医疗建议", maxLen: 60 }
    ]
  },
  {
    id: "illu-flow", name: "彩插·流程时间线",
    desc: "编号节点①②③ + 阶段标签，彩色时间线。对齐参考片「STEP 01/02/03 逐条落下」。",
    sample: { title: "研究走到哪一步", steps: "细胞实验|培养皿中观察到反应\n动物验证|小鼠中重复并采集数据\n人体临床|尚未开始·需同行评审", note: "本文为科技前沿资讯科普，不构成医疗建议" },
    props: [
      { key: "title", label: "标题", type: "text", maxLen: 16 },
      { key: "steps", label: "步骤（每行：名称|说明，2-4步）", type: "textarea", placeholder: "细胞实验|培养皿中观察到反应\n动物验证|小鼠中重复", maxLen: 200, required: true },
      { key: "note", label: "声明条", type: "text", placeholder: "本文为科技前沿资讯科普，不构成医疗建议", maxLen: 60 }
    ]
  }
];
let n = 0;
for (const t of add) {
  if (list.some((x) => x.id === t.id)) { console.log("exists", t.id); continue; }
  list.push(t); n++;
}
writeFileSync(P, JSON.stringify(list, null, 2), "utf8");
console.log(`registered ${n} templates, total ${list.length}`);
