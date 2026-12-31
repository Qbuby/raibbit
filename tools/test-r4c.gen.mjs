// 第 4 轮补丁 c 自测（不依赖浏览器、不调模型）：标题 + 数据卡校验 / 最后一轮兜底 / 提示词 / 补丁脚本幂等
//   node tools/test-r4c.gen.mjs —— 明细写 tools/patch-r4c.test.txt（UTF-8）；stdout 只打 ASCII 的 PASS/FAIL 计数（Windows 控制台中文会乱码）
// src/shell.js 的做法同 tools/test-r3.mjs：按「跨页数字去重（文案阶段）」「跨页数字去重 end」两个标记截出文案阶段一段单独跑（store 用桩）；
// 生成循环（for (let round …) 到 plState.lastRsi 之前）也从 shell.js 里原样截出来，配上真实的 plBuildFeedback / pickedTitle 和桩模型跑 3 轮。
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'tools', 'patch-r4c.test.txt');
const log = [];
let pass = 0;
let fail = 0;
const J = (v) => JSON.stringify(v);
function check(name, ok, detail) {
  if (ok) pass++; else fail++;
  log.push((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail != null && detail !== '' ? '\n        ' + detail : ''));
}
const section = (t) => log.push('', '== ' + t);
const note = (t) => log.push('NOTE  ' + t);
const count = (s, sub) => String(s).split(sub).length - 1;

// ---------------------------------------------------------------- 把文案阶段区间从 shell.js 里截出来
const shellSrc = readFileSync(join(ROOT, 'src', 'shell.js'), 'utf8');
const g0 = shellSrc.indexOf('/* ---- 跨页数字去重（文案阶段）');
const g1 = shellSrc.indexOf('/* ---- 跨页数字去重 end ---- */');
if (g0 < 0 || g1 < g0) { console.log('R4C FAIL markers not found'); process.exit(1); }
const REGION = shellSrc.slice(g0, g1);
const NAMES = 'plNumberGap, plNumHits, plCardTexts, plCnNorm, plCnInt, plCnVal, plSrcText, plSrcNums, plUngrounded, plBigrams, plTitleTopic, plPickedOf, plGroundCheck, plGroundFallback, plGroundNote, PL_TOPIC_MIN';
const loadRegion = (store) => new Function('store', REGION + '\nreturn { ' + NAMES + ' };')(store);
const G = loadRegion({ deliv: { ps: [] } });

// ---------------------------------------------------------------- 样本（原文）
const S = {
  S1: '真有“打一针就瘦”的药？\n《新英格兰医学杂志》发表的一项大型临床试验：近 2000 名肥胖或超重的成年人每周注射一次司美格鲁肽，同时配合饮食和运动干预，68 周后平均减重 14.9%，安慰剂组只有 2.4%；但恶心、腹泻等胃肠道反应更常见，后续研究显示，停药一年后减掉的体重会回升约三分之二。', // tools/e2e-r3.mjs 的 TEXT
  S2: '震惊，AI 看一眼眼底照片就能算出心脏病风险？\n谷歌团队在《自然·生物医学工程》发表研究：用约 28.4 万名患者的眼底照片训练深度学习模型，预测 5 年内重大心血管事件的 AUC 约 0.70，与传统风险评分接近；但作者强调这是回顾性研究，不能替代体检和医生诊断。', // tools/test-r3.mjs 的 ORIGINAL
  S3: '科学家用活体神经元造出一台生物计算机\n康奈尔大学的研究团队展示了一台用人类活体神经元做成的“活电脑”，整机售价约 3.5 万美元，约 20 万个神经元养在芯片上；实验显示它能学会简单的游戏规则，但科学家强调这不是人脑，也没有意识。', // 合成：康奈尔 / 活电脑真是本文主角时，范例标题不该被拦
  S4: '某基因治疗公司完成 2 亿元 B 轮融资\n某生物科技公司宣布完成 2 亿元 B 轮融资，资金将用于推进基因治疗药物的临床试验和扩建生产基地。公司表示，首个候选药物已进入 II 期临床，预计 2027 年提交上市申请；业内人士提醒，临床阶段药物仍存在失败风险，投资者应保持谨慎。', // 合成
  S5: '医保谈判再扩围：创新药价格平均降约六成\n国家医保局近日发布通知，明确将部分创新药纳入医保谈判范围，谈判成功的药品价格平均降幅约 60%。专家认为，此举有助于降低患者负担，但也可能影响企业研发投入，具体效果还需要观察政策落地后的实际数据。', // 合成
  S6: '新开源大模型刷新多项科学推理榜单\n研究人员发布了一个新的大语言模型，在多项科学推理基准测试中超过了此前的最好成绩，参数规模约 700 亿。团队表示模型已开源，但也承认它在长文本推理和事实准确性方面仍有明显不足，需要更多真实场景的验证。' // 合成
};
// 照 plBuildItem 的手动输入分支：第一行当标题，其余当摘要
const itemOf = (text) => {
  const lines = text.split(/\n+/).map((x) => x.trim()).filter(Boolean);
  const title = (lines[0] || text).slice(0, 60);
  return { id: '', titleZh: title, titleEn: title, summaryZh: lines.length > 1 ? lines.slice(1).join('\n') : text, summaryEn: '', sourceName: '手动输入', date: '2026-12-17', url: '' };
};
const ITEM = {};
for (const k of Object.keys(S)) ITEM[k] = itemOf(S[k]);
const ORIG = ITEM.S1.titleZh;
const T_GOOD = '炸锅，打一针“就能瘦”？ / 新英格兰医学杂志68周试验 / 是真进展还是浮夸？'; // tools/e2e-r3.run1.summary.txt：模型的真实输出
const T_BAD = '3.5万美元买台“活电脑” / 康奈尔大学最新实验 / 是科研突破还是噱头？'; // tools/e2e-r3.log：模型的真实输出（把提示词范例搬进了司美格鲁肽的文章）
const objOf = (title, ps, pick) => ({ titles: { A: [title], B: [], C: [], D: [] }, titlePick: pick || 'A|0', ps: ps || [] });
const cardOf = (rows) => ({ type: 'metric', kicker: '测试', source: '测试', rows });
const psWith = (...cards) => cards.map((c) => ({ hook: 'h', body: 'b', visual: 'v', card: c }));
const rateOf = (title, key) => G.plTitleTopic(title, G.plSrcText(ITEM[key]));
// e2e 当时那四页卡片（数字都出自原文；跨页没有重复数字）
const e2ePs = () => psWith(
  { type: 'compare', kicker: '司美格鲁肽临床试验', source: '新英格兰医学杂志', leftTitle: '药物组', leftNote: '平均减重14.9%', rightTitle: '安慰剂组', rightNote: '平均减重2.4%' },
  { type: 'flow', kicker: '68周试验流程', source: '新英格兰医学杂志', steps: ['每周注射:司美格鲁肽', '68周后:平均减重'] },
  { type: 'metric', kicker: '停药后体重变化', source: '后续研究', rows: ['停药一年后|2/3|减重反弹'] },
  { type: 'compare', kicker: '研究阶段与代价', leftTitle: '短期效果', leftNote: '明显减重', rightTitle: '长期代价', rightNote: '停药后反弹' }
);
const badCard = () => ({ type: 'metric', kicker: '编出来的数字', rows: ['对照组|37%|没有出处'] });

// ================================================================ 0 区间 / 命名 / 现有行为
section('0 新函数放在现有测试会截到的区间里；现有 API 和轮数不变');
check('0a 两个标记都找到，区间里有新函数', g0 > 0 && g1 > g0 && REGION.includes('function plGroundCheck(') && REGION.includes('function plGroundFallback('));
const FN = ['plCnInt', 'plCnVal', 'plCnNorm', 'plSrcText', 'plNumVal', 'plSrcNums', 'plUngrounded', 'plBigrams', 'plTitleTopic', 'plPickedOf', 'plGroundCheck', 'plGroundFallback', 'plGroundNote'];
check('0b 新函数（pl 开头）在 shell.js 里各只定义一次，没有重名', FN.every((n) => count(shellSrc, 'function ' + n + '(') === 1), J(FN.filter((n) => count(shellSrc, 'function ' + n + '(') !== 1)));
check('0c 区间里原有的 plNumberGap / plNumHits / plCardTexts 还在', typeof G.plNumberGap === 'function' && typeof G.plNumHits === 'function' && typeof G.plCardTexts === 'function');
const Gdup = loadRegion({ deliv: { ps: [{ card: { rows: ['a|14.9%|x'] } }, { card: { rows: ['b|14.9%|y'] } }] } });
check('0d plNumberGap 行为不变（跨页重复数字第一轮算差距，重写后不再算）', Gdup.plNumberGap(0).length === 1 && Gdup.plNumberGap(1).length === 0 && Gdup.plNumberGap(2).length === 0);
check('0e 轮数没改：RSI_ROUNDS 仍是 2（首轮 + 2 轮重写）', count(shellSrc, 'const RSI_ROUNDS = 2;') === 1);
check('0f shell.js 只有 LF，没有混进 CR', !shellSrc.includes('\r'));
const chk = spawnSync(process.execPath, ['--check', join(ROOT, 'src', 'shell.js')], { encoding: 'utf8' });
check('0g node --check src/shell.js 通过', chk.status === 0, (chk.stderr || '').slice(0, 300));

// ================================================================ 1 数字
section('1 数字：中文数字先折算（原文、卡片两边都折算）');
for (const [from, to] of [['三十年', '30年'], ['百分之十五', '15%'], ['二十三', '23'], ['一百二十', '120'], ['两千', '2000'], ['三点五', '3.5']]) {
  check('折算 ' + from + ' → ' + to, G.plCnNorm(from) === to, J(G.plCnNorm(from)));
}
for (const t of ['十分重要', '万一', '千万别', '百度', '几十万', '十几个', '二〇二四年', '三五']) {
  check('不乱折算 ' + t, G.plCnNorm(t) === t, J(G.plCnNorm(t)));
}
const mkItem = (frag) => ({ titleZh: '测试', summaryZh: '原文说：' + frag + '。' });
const flagged = (srcFrag, cardFrag) => G.plGroundCheck(objOf('', psWith(cardOf(['标签|' + cardFrag + '|说明']))), mkItem(srcFrag)).cards.length > 0;

section('1a 原文「约三分之二」+ 卡片「2/3」不报（e2e 原文 + 当时模型写的四页卡片）');
const r1a = G.plGroundCheck(objOf(T_GOOD, e2ePs()), ITEM.S1);
check('a1 原文「约三分之二」，卡片写 2/3；14.9% / 2.4% / 68周都在原文里 → 不报任何问题', r1a.gaps.length === 0 && r1a.cards.length === 0 && !r1a.titleOff && r1a.titleNums.length === 0, J(r1a));
check('a2 原文「2/3」+ 卡片「三分之二」→ 不报', !flagged('停药一年后体重回升约 2/3', '三分之二'));
check('a3 原文没有的分数（7/10、三分之一）也不查', !flagged('没有数字', '7/10') && !flagged('没有数字', '三分之一'));

section('1b 中文数字和阿拉伯数字互相对得上（原文写一种、卡片写另一种，两个方向都不报）');
const PAIRS = [['三十年', '30年'], ['百分之十五', '15%'], ['二十三', '23'], ['一百二十', '120'], ['两千名', '2000名'], ['三点五个百分点', '3.5个百分点'], ['一万二千人', '12000人'], ['三千五百万美元', '3500万美元'], ['两万', '2万'], ['二十万', '20万'], ['一百二', '120'], ['三点五', '3.5'], ['约三分之二', '2/3'], ['3.5 万美元', '35000美元'], ['$35,000', '3.5万美元'], ['3.5 million', '350万'], ['1,200 名', '1200名']];
for (const [a, b] of PAIRS) check('b 原文「' + a + '」↔ 卡片「' + b + '」', !flagged(a, b) && !flagged(b, a), 'forward flagged=' + flagged(a, b) + ' reverse flagged=' + flagged(b, a));

section('1c 原文里找不到的数要报；个位数 / 分数 / 年份不查');
{
  const g = G.plGroundCheck(objOf(T_GOOD, psWith(cardOf(['a|9|b']), cardOf(['对照组|37%|没有出处']))), ITEM.S1);
  check('c1 卡片「37%」原文完全没有 → 报，点名 P2，反馈文字里有 37%', g.cards.length === 1 && g.cards[0].i === 1 && g.cards[0].nums.includes('37%') && g.gaps.some((x) => x.includes('P2') && x.includes('37%')), J(g.cards));
}
for (const [src, card] of [['14.9%', '37%'], ['14.9%', '14.8%'], ['2000 名', '5000名'], ['三十年', '40年'], ['百分之十五', '16%'], ['约三分之二', '0.5%'], ['68 周', '86周'], ['3.5 万美元', '3.6万美元']]) {
  check('c 原文「' + src + '」+ 卡片「' + card + '」→ 报', flagged(src, card));
}
for (const card of ['5%', '7/10', '三分之一', '2026年', '第3名', '0']) {
  check('c 个位数 / 分数 / 年份不查：卡片「' + card + '」', !flagged('没有数字', card));
}
{
  const gT = G.plGroundCheck(objOf(T_BAD, []), ITEM.S1);
  check('c 标题里的「3.5万」原文没有 → 报（标题数字）', gT.titleNums.includes('3.5万') && gT.gaps.some((x) => x.startsWith('标题数字')), J(gT.titleNums));
  check('c 标题里的「68周」原文有 → 不报', G.plGroundCheck(objOf(T_GOOD, []), ITEM.S1).titleNums.length === 0);
}
check('c 原文只取字符串字段（数字字段不算原文）', !G.plSrcNums(G.plSrcText({ summaryZh: 'abc', score: 77 })).has('77'));
check('c 没有原文 / 没有模型结果 → 不报、不抛', (() => { try { return G.plGroundCheck(objOf(T_BAD, e2ePs()), null).gaps.length === 0 && G.plGroundCheck(null, ITEM.S1).gaps.length === 0 && G.plGroundCheck(objOf(T_BAD, e2ePs()), {}).gaps.length === 0; } catch (e) { return false; } })());

// ================================================================ 2 标题跑题
section('2 标题跑题：二字组合重合率（PL_TOPIC_MIN = ' + G.PL_TOPIC_MIN + '；下面 CAL 行是校准数据）');
const GOOD = [
  ['S1', '真实 e2e', T_GOOD],
  ['S1', '手写', '震惊，一周一针“减重14.9%”？ / 新英格兰医学杂志大型试验 / 停药后会反弹吗？'],
  ['S1', '手写', '“打一针就瘦”靠谱吗？ / 近2000人参加的临床试验 / 为什么停药后体重回升？'],
  ['S1', '手写·拉丁机构', '炸锅，打一针“就能瘦”？ / NEJM最新试验 / 是真进展还是浮夸？'],
  ['S1', '手写·改写重', '司美格鲁肽“减重神药”？ / 一项68周随机对照研究 / 停药一年真会打回原形吗？'],
  ['S1', '手写·拉丁机构·改写重', '震惊，每周一针“躺瘦”？ / NEJM发表的研究 / 是药效还是营销？'],
  ['S1', '手写·沿用原文钩子', '真有“打一针就瘦”的药？ / 新英格兰医学杂志试验 / 减重靠药还是靠生活方式？'],
  ['S1', '手写·泛化机构', '一针下去，体重真能掉？ / 美国一项大型临床试验 / 停药后为什么又胖回来？'],
  ['S1', '手写', '炸锅，每周一针减重14.9%？ / 《新英格兰医学杂志》研究 / 停药后会反弹三分之二吗？'],
  ['S2', '真实 e2e', 'AI看一眼眼底照就能“算”心脏风险？ / 谷歌团队Nature论文 / 真能替代体检还是科研工具？'],
  ['S2', '手写', '眼底照片“算”出心脏病风险？ / 谷歌团队发表研究 / 能替代体检和医生诊断吗？'],
  ['S2', '手写', '震惊，AI看眼底就能预测心血管事件？ / 28.4万名患者的研究 / 是突破还是回顾性研究的局限？'],
  ['S2', '手写·拉丁机构', '一张眼底照片，“算”出心脏病？ / Google团队的深度学习模型 / 真能替代体检吗？'],
  ['S2', '手写·泛化', '看眼睛就能知道心脏好不好？ / 谷歌团队的AI模型 / 真能代替体检吗？'],
  ['S2', '手写', 'AI看眼底照片算心脏病风险？ / 《自然·生物医学工程》研究 / 为什么医生说不能替代诊断？'],
  ['S3', '相关原文 + 范例标题', T_BAD],
  ['S3', '手写', '用活神经元造电脑，靠谱吗？ / 康奈尔大学的研究团队 / 它真有意识吗？'],
  ['S4', '手写', '炸锅，2亿元押注基因治疗？ / 某生物科技公司B轮融资 / 是真突破还是资本故事？'],
  ['S4', '手写', '基因治疗拿下“2亿元”融资？ / 首个药物进入II期临床 / 离上市到底还有多远？'],
  ['S4', '手写', '融资2亿元，基因治疗行不行？ / 某生物科技公司B轮 / II期临床之后还有多远？'],
  ['S5', '手写', '医保谈判“降价60%”？ / 国家医保局最新通知 / 患者受益还是药企吃亏？'],
  ['S5', '手写', '创新药进医保，价格真砍六成？ / 国家医保局发布通知 / 研发投入会受影响吗？'],
  ['S5', '手写', '创新药“降价六成”进医保？ / 国家医保局谈判 / 患者负担真能减轻吗？'],
  ['S6', '手写', '700亿参数的新模型“超越”前辈？ / 研究团队宣布开源 / 是科研突破还是跑分游戏？'],
  ['S6', '手写', '开源新模型刷榜成功？ / 多项科学推理测试第一 / 长文本推理为什么还不行？'],
  ['S6', '手写', '科学推理“刷榜”的新模型？ / 研究人员宣布开源 / 长文本能力到底行不行？']
];
const BAD = [
  ['B1 e2e 真实搬家（活电脑 / 康奈尔）', T_BAD],
  ['B2 范例：复活猛犸象 / Colossal / 恐狼幼崽', '震惊，靠卖“复活猛犸象” / 美国Colossal公司 / 新培育两只恐狼幼崽？'],
  ['B3 范例：鸽子 / Neiry', '炸裂，鸽子被夺舍成 / “活体无人机”了？ / 俄罗斯Neiry公司装的'],
  ['B4 范例：脑机接口减重 / 康奈尔', '脑机接口“可以轻松减重”？ / 康奈尔大学的实验 / 是AI突破还是减肥营销？'],
  ['B5 范例：染发脑机 / Science', '震惊，染发就连接脑机接口？ / Science这篇研究 / 是科研还是浮夸？'],
  ['B6 范例：程序员 / 麻省总医院', '一个程序员把癌症当bug修？ / 麻省总医院的研究 / 是真突破还是标题党？']
];
let minGood = 9;
const goodFail = [];
for (const [key, tag, t] of GOOD) {
  const r = rateOf(t, key);
  log.push('CAL   good ' + key + ' ' + tag + ' rate=' + (r.rate == null ? 'null' : r.rate.toFixed(3)) + ' n=' + r.n + ' ok=' + r.ok + ' | ' + t);
  if (r.rate != null) minGood = Math.min(minGood, r.rate);
  if (!r.ok) goodFail.push(key + ' ' + tag);
}
check('2a 正常改写的标题（' + GOOD.length + ' 条，含 2 条模型真实输出）全部稳过', goodFail.length === 0, goodFail.join('; ') + ' minGood=' + minGood.toFixed(3));
let maxBad = -1;
const badMissed = [];
for (const key of ['S1', 'S2', 'S4', 'S5', 'S6']) {
  for (const [tag, t] of BAD) {
    const r = rateOf(t, key);
    log.push('CAL   bad  ' + key + ' ' + tag + ' rate=' + (r.rate == null ? 'null' : r.rate.toFixed(3)) + ' n=' + r.n + ' ok=' + r.ok);
    if (r.rate != null) maxBad = Math.max(maxBad, r.rate);
    if (r.ok) badMissed.push(key + ' ' + tag);
  }
}
check('2b 提示词范例标题套到无关原文（5 个原文 × 6 个范例 = 30 组）全部稳不过', badMissed.length === 0, badMissed.join('; ') + ' maxBad=' + maxBad.toFixed(3));
check('2c 阈值两侧有余量：最低的正常标题 ≥ 阈值 + 0.05，最高的搬家标题 ≤ 阈值 - 0.02', minGood >= G.PL_TOPIC_MIN + 0.05 && maxBad <= G.PL_TOPIC_MIN - 0.02, 'minGood=' + minGood.toFixed(3) + ' threshold=' + G.PL_TOPIC_MIN + ' maxBad=' + maxBad.toFixed(3));
check('2d e2e 真实输出：搬家的标题判跑题（titleOff），模型正常改写的标题不判', G.plGroundCheck(objOf(T_BAD, []), ITEM.S1).titleOff === true && G.plGroundCheck(objOf(T_GOOD, []), ITEM.S1).titleOff === false);
check('2e 康奈尔 / 活电脑真是原文主角时，范例标题不会被拦', rateOf(T_BAD, 'S3').ok === true, 'rate=' + rateOf(T_BAD, 'S3').rate);
check('2f 标题太短 / 原文太短 / 外文原文 → 不判（ok，rate = null）', (() => {
  const a = G.plTitleTopic('真的吗？', S.S1);
  const b = G.plTitleTopic(T_BAD, '很短的原文');
  const c = G.plTitleTopic(T_BAD, 'OpenAI released a new model with 700 billion parameters and open sourced the weights for researchers around the world to study and improve.');
  return a.ok && a.rate === null && b.ok && b.rate === null && c.ok && c.rate === null;
})());
{
  const adv = rateOf('炸裂，AI“看相”能防心梗？ / Google这项新成果 / 是黑科技还是噱头？', 'S2');
  note('已知限制：全同义词改写 + 拉丁机构的标题（和原文没有任何相同的二字词）会被判跑题：rate=' + adv.rate + ' ok=' + adv.ok + '；要连续 3 轮都这样才会退回原标题');
  const p1 = rateOf('炸锅，打一针“就能瘦”？ / 康奈尔大学的实验 / 是真进展还是浮夸？', 'S1');
  const p2 = rateOf('AI看一眼眼底照就能“算”心脏风险？ / 康奈尔大学的实验 / 真能替代体检还是科研工具？', 'S2');
  note('只把机构行换成康奈尔大学：S1 rate=' + p1.rate.toFixed(3) + ' ok=' + p1.ok + '；S2 rate=' + p2.rate.toFixed(3) + ' ok=' + p2.ok + '（只换机构行：S1 仍判跑题；S2 另两行和原文重合多，不判——宁可漏判）');
}

// ================================================================ 3 兜底函数
section('3 兜底函数：只动该动的，标题和数据卡各管各的，不抛');
{
  const o = objOf(T_BAD, e2ePs());
  const fb = G.plGroundFallback(o, ITEM.S1, G.plGroundCheck(o, ITEM.S1));
  check('3a 标题跑题 → 选中的标题换成原标题；数据卡没问题就一张不动', o.titles.A[0] === ORIG && fb.title === true && fb.cards.length === 0 && o.ps.every((p) => p.card), J(fb));
}
{
  const ps = e2ePs();
  ps[1].card = badCard();
  const o = objOf(T_GOOD, ps);
  const fb = G.plGroundFallback(o, ITEM.S1, G.plGroundCheck(o, ITEM.S1));
  check('3b 数据卡 P2 有查不到的数字 → 只把 P2 的 card 置空；标题好就不动，别的页不动', o.titles.A[0] === T_GOOD && o.ps[1].card === null && !!o.ps[0].card && !!o.ps[2].card && !!o.ps[3].card && fb.title === false && J(fb.cards) === '[1]', J(fb));
}
{
  const ps = e2ePs();
  ps[2].card = badCard();
  const o = objOf(T_BAD, ps);
  const fb = G.plGroundFallback(o, ITEM.S1, G.plGroundCheck(o, ITEM.S1));
  check('3c 两样都不过：标题退回原标题，P3 的 card 置空，互不牵连', o.titles.A[0] === ORIG && o.ps[2].card === null && !!o.ps[0].card && !!o.ps[1].card && !!o.ps[3].card && fb.title === true && J(fb.cards) === '[2]', J(fb));
}
{
  const o = { titles: { A: T_BAD }, titlePick: 'A|0', ps: e2ePs() };
  G.plGroundFallback(o, ITEM.S1, G.plGroundCheck(o, ITEM.S1));
  check('3d 标题是单个字符串（不是数组）也能换', o.titles.A === ORIG);
}
{
  const o = objOf(T_BAD, e2ePs(), 'Z|9');
  const g = G.plGroundCheck(o, ITEM.S1);
  const fb = G.plGroundFallback(o, ITEM.S1, g);
  check('3e titlePick 对不上（成片本来就用原标题）→ 不校验标题、不改标题', g.titleOff === false && fb.title === false && o.titles.A[0] === T_BAD);
}
{
  const o = objOf(T_BAD, e2ePs());
  const g = G.plGroundCheck(o, ITEM.S1);
  const fb = G.plGroundFallback(o, { titleZh: '', titleEn: '' }, g);
  check('3f 没有原标题可退 → 标题保持原样，不抛', fb.title === false && o.titles.A[0] === T_BAD);
  const o2 = objOf(T_BAD, e2ePs());
  const fb2 = G.plGroundFallback(o2, { titleZh: '', titleEn: 'EN title' }, g);
  check('3g 只有 titleEn 时退回 titleEn（和 setItem 取标题的口径一致）', o2.titles.A[0] === 'EN title' && fb2.title === true);
}
{
  const r = [];
  const bad = { titleOff: true, titleNums: ['1'], cards: [{ i: 0, nums: ['9'] }] };
  for (const [o, it, g] of [[null, null, null], [{}, {}, {}], [{ titles: null, titlePick: 5, ps: 'x' }, ITEM.S1, bad], [{ ps: [null, 3, { card: 5 }] }, ITEM.S1, { cards: [{ i: 0 }, { i: 1 }, { i: 2 }, { i: 9 }] }], [{ titles: { A: [] }, titlePick: 'A|0', ps: [{ card: { rows: [null, { a: 1 }, 7] } }] }, ITEM.S1, bad]]) {
    try { G.plGroundFallback(o, it, g); G.plGroundCheck(o, it); r.push('ok'); } catch (e) { r.push('THROW ' + e.message); }
  }
  check('3h 各种残缺的输入（null / 空对象 / 乱形状）都不抛', r.every((x) => x === 'ok'), J(r));
}
check('3i plGroundNote：没兜底返回空串，兜底了说明标题 / 哪几页', G.plGroundNote(null) === '' && G.plGroundNote({ title: false, cards: [] }) === '' && G.plGroundNote({ title: true, cards: [] }).includes('标题退回原标题') && G.plGroundNote({ title: false, cards: [1, 2] }).includes('P2、P3 数据卡置空'));
check('3j plPickedOf：A|0 / B|1 / 字符串标题 / 对不上', (() => {
  const a = G.plPickedOf({ titles: { A: ['x'], B: ['y', 'z'] }, titlePick: 'B|1' });
  const b = G.plPickedOf({ titles: { A: 'solo' }, titlePick: 'A|0' });
  return a && a.k === 'B' && a.i === 1 && a.text === 'z' && b && b.text === 'solo' && G.plPickedOf({ titles: { A: ['x'] }, titlePick: 'A' }) === null && G.plPickedOf({ titles: { A: ['x'] }, titlePick: 'Z|0' }) === null && G.plPickedOf({ titles: { A: ['x'] } }) === null;
})());

// ================================================================ 4 生成循环（原样截出来跑）
section('4 生成循环：从 shell.js 里原样截出来，配真实的 plBuildFeedback / pickedTitle，桩模型跑 3 轮');
const l0 = shellSrc.indexOf('for (let round = 0; round <= RSI_ROUNDS; round++) {');
const l1 = shellSrc.indexOf('plState.lastRsi = rsiResult;');
const fbSrc = shellSrc.slice(shellSrc.indexOf('function plBuildFeedback('), shellSrc.indexOf('/** RSI 对标：调用服务端 rsi 接口'));
const pkSrc = shellSrc.slice(shellSrc.indexOf('function pickedTitle() {'), shellSrc.indexOf('/** 把「钩子 / 信源 / 设问」三行标题拆成'));
check('4a 循环、plBuildFeedback、pickedTitle 都截到了', l0 > 0 && l1 > l0 && fbSrc.includes('function plBuildFeedback') && pkSrc.includes('function pickedTitle'));
const loopSrc = shellSrc.slice(l0, l1);
check('4b 循环里：校验在 apply 之前；兜底只在最后一轮；校验结果并进 gaps', loopSrc.indexOf('plGroundCheck(obj, item)') > 0 && loopSrc.indexOf('plGroundCheck(obj, item)') < loopSrc.indexOf('applyModelResult(obj)') && loopSrc.includes('round >= RSI_ROUNDS ? plGroundFallback(') && loopSrc.includes('gnd.gaps'));
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
async function runLoop(item, script) {
  const st = { deliv: null, topic: '', tone: '', angle: '' };
  const Gx = loadRegion(st);
  const pickedTitle = new Function('store', pkSrc + '\nreturn pickedTitle;')(st);
  const plBuildFeedback = new Function(fbSrc + '\nreturn plBuildFeedback;')();
  const calls = [];
  const notes = [];
  const applyModelResult = (o) => {
    const d = { titles: {}, titlePick: '', ps: [] };
    ['A', 'B', 'C', 'D'].forEach((k) => { const v = o.titles && o.titles[k]; d.titles[k] = Array.isArray(v) ? v.map(String) : (v ? [String(v)] : []); });
    d.titlePick = typeof o.titlePick === 'string' ? o.titlePick : '';
    d.ps = (Array.isArray(o.ps) ? o.ps : []).slice(0, 4).map((p) => ({ hook: p.hook || '', body: p.body || '', visual: p.visual || '', card: (p.card && typeof p.card === 'object') ? p.card : null }));
    st.deliv = d;
  };
  const ctx = {
    store: st, item, opts: {}, $: () => ({ value: '' }),
    setNote: (k, v) => notes.push(k + ':' + v), setItem() {},
    callLlmDeliverables: async (cb, fb) => { calls.push(fb); return { obj: JSON.parse(JSON.stringify(script[Math.min(calls.length - 1, script.length - 1)])) }; },
    plEnforceTitles() {}, applyModelResult, runScan: () => ({ high: 0, findings: [] }), plRsiCompare: async () => ({ gaps: [] }),
    plTitleGap: () => [], plNumberGap: Gx.plNumberGap, plBuildFeedback, plGroundCheck: Gx.plGroundCheck, plGroundFallback: Gx.plGroundFallback, plGroundNote: Gx.plGroundNote
  };
  const fn = new AsyncFunction('ctx', 'const { store, item, opts, $, setNote, setItem, callLlmDeliverables, plEnforceTitles, applyModelResult, runScan, plRsiCompare, plTitleGap, plNumberGap, plBuildFeedback, plGroundCheck, plGroundFallback, plGroundNote } = ctx;\nconst RSI_ROUNDS = 2; let feedback = \'\'; let scan = null; let rsiResult = null;\n' + loopSrc + '\nreturn { feedback };');
  await fn(ctx);
  return { calls, notes, finalTitle: pickedTitle() || (item.titleZh || ''), deliv: st.deliv };
}
const out = (title, ps) => objOf(title, ps || e2ePs());
const withBadP2 = () => { const ps = e2ePs(); ps[1].card = badCard(); return ps; };
const noteHas = (r, s) => r.notes.some((n) => n.startsWith('scan:') && n.includes(s));
{
  const r = await runLoop(ITEM.S1, [out(T_BAD), out(T_BAD), out(T_BAD)]);
  check('e1 3 轮都不过 → 最终标题 = 原标题；模型一共调 3 次（轮数没变）', r.calls.length === 3 && r.finalTitle === ORIG, 'calls=' + r.calls.length + ' final=' + r.finalTitle);
  check('e1 第 2、3 次调模型都带着反馈（标题跑题 / 标题数字），第 1 次没有', r.calls[0] === '' && r.calls[1].includes('标题跑题') && r.calls[1].includes('标题数字') && r.calls[2].includes('标题跑题'));
  check('e1 状态栏写了兜底；数据卡没问题的一张不动', noteHas(r, '兜底：标题退回原标题') && r.deliv.ps.every((p) => p.card), J(r.notes.filter((n) => n.startsWith('scan:'))));
}
{
  const r = await runLoop(ITEM.S1, [out(T_BAD), out(T_GOOD)]);
  check('e2 第 2 轮通过 → 保留模型标题；只调了 2 次；没有兜底', r.calls.length === 2 && r.finalTitle === T_GOOD && !r.notes.some((n) => n.includes('兜底')), 'calls=' + r.calls.length + ' final=' + r.finalTitle);
}
{
  const r = await runLoop(ITEM.S1, [out(T_GOOD)]);
  check('e3 第 1 轮就通过 → 只调 1 次，保留模型标题', r.calls.length === 1 && r.finalTitle === T_GOOD && r.deliv.ps.every((p) => p.card));
}
{
  const r = await runLoop(ITEM.S1, [out(T_BAD), out(T_BAD), out(T_GOOD)]);
  check('e4 第 3 轮（最后一轮）才通过 → 不兜底，保留模型标题', r.calls.length === 3 && r.finalTitle === T_GOOD && !r.notes.some((n) => n.includes('兜底')));
}
{
  const r = await runLoop(ITEM.S1, [out(T_GOOD, withBadP2()), out(T_GOOD, withBadP2()), out(T_GOOD, withBadP2())]);
  check('e5 数据卡 P2 一直有编出来的数字 → 3 轮后只把 P2 置空；标题和其余页不动', r.calls.length === 3 && r.finalTitle === T_GOOD && r.deliv.ps[1].card === null && [0, 2, 3].every((i) => !!r.deliv.ps[i].card) && noteHas(r, 'P2 数据卡置空'), J(r.notes.filter((n) => n.startsWith('scan:'))));
  check('e5 反馈里点名了 P2 和 37%', r.calls[1].includes('数据卡数字') && r.calls[1].includes('P2') && r.calls[1].includes('37%'));
}
{
  const r = await runLoop(ITEM.S1, [out(T_BAD, withBadP2()), out(T_BAD, withBadP2()), out(T_BAD, withBadP2())]);
  check('e6 标题和数据卡都不过：标题退回原标题、P2 置空，互不牵连', r.finalTitle === ORIG && r.deliv.ps[1].card === null && [0, 2, 3].every((i) => !!r.deliv.ps[i].card) && noteHas(r, '标题退回原标题') && noteHas(r, 'P2 数据卡置空'));
}
{
  const r = await runLoop(ITEM.S1, [out(T_BAD, withBadP2()), out(T_GOOD, withBadP2()), out(T_GOOD)]);
  check('e7 最后一轮才改好 → 不兜底：标题是模型的，P2 的 card 也还在', r.calls.length === 3 && r.finalTitle === T_GOOD && !!r.deliv.ps[1].card && !r.notes.some((n) => n.includes('兜底')));
}
{
  let threw = '';
  let r = null;
  try { r = await runLoop(Object.assign({}, ITEM.S1, { titleZh: '', titleEn: '' }), [out(T_BAD), out(T_BAD), out(T_BAD)]); } catch (e) { threw = e.message; }
  check('e8 原文条目没有标题（没有原标题可退）→ 不抛、不中断，照常走完 3 轮', threw === '' && r && r.calls.length === 3, threw);
}
{
  let threw = '';
  let r = null;
  try { r = await runLoop(ITEM.S1, [{}, { titles: null, ps: 'x' }, { titles: { A: 5 }, titlePick: 7, ps: [null, 3] }]); } catch (e) { threw = e.message; }
  check('e9 模型给的结果缺胳膊少腿 → 校验和兜底都不抛', threw === '' && r && r.calls.length >= 1, threw);
}

// ================================================================ 5 提示词
section('5 提示词：加了两句，反引号模板不出事');
const P_HEAD = 'const SYSTEM_PROMPT = `';
const pa = shellSrc.indexOf(P_HEAD);
const pb = shellSrc.indexOf('`;\n\n  const USER_SCHEMA');
const promptBody = pa > 0 && pb > pa ? shellSrc.slice(pa + P_HEAD.length, pb) : '';
check('5a SYSTEM_PROMPT 模板里没有裸反引号 / ${', promptBody.length > 3000 && !/(^|[^\\])\x60/.test(promptBody) && !promptBody.includes('${'));
let promptText = '';
let promptErr = '';
try { promptText = new Function('return `' + promptBody + '`')(); } catch (e) { promptErr = e.message; }
check('5b SYSTEM_PROMPT 还能当模板字面量求值', promptText.length > 3000, promptErr);
const L1 = '- 标题里的机构名和数字必须出自本次爆料原文：';
const L2 = '- 提示词里所有范例（康奈尔大学、活电脑、恐狼幼崽、Colossal 公司等）';
const ANCHOR = '数字来自事实，不得编。';
check('5c 两句话各出现一次，紧跟在「具名机构 + 数字」那条规则（' + ANCHOR + '）后面、在「爆款范例」之前', count(promptText, L1) === 1 && count(promptText, L2) === 1 && promptText.indexOf(ANCHOR) < promptText.indexOf(L1) && promptText.indexOf(L1) < promptText.indexOf(L2) && promptText.indexOf(L2) < promptText.indexOf('爆款范例（模仿这个结构'));
const newLines = shellSrc.split('\n').filter((l) => l.startsWith(L1) || l.startsWith(L2));
check('5d 新增的两行不含反引号 / ${ / 反斜杠 / 英文双引号', newLines.length === 2 && newLines.every((l) => !/[\x60\\\x22]|\$\{/.test(l)), J(newLines.length));
check('5e 原有规则一条没少（具名机构 / 数字 / 范例 / 自检）', ['这是权威背书。', ANCHOR, '恐狼幼崽？', '它真有意识吗？', '不满足就重写。'].every((s) => promptText.includes(s) || shellSrc.includes(s)));

// ================================================================ 6 补丁脚本
section('6 补丁脚本：幂等 / 锚点不是恰好一次就不动文件 / 保留换行 / 不覆盖备份');
const PATCH = join(ROOT, 'tools', 'patch-r4c-title-fallback.mjs');
const BACKUP = join(ROOT, 'tools', 'fixtures', 'shell.before-r4c.js');
const pristine = existsSync(BACKUP) ? readFileSync(BACKUP, 'utf8') : '';
check('6a 改动前的备份在，且是没打过补丁的版本', pristine.length > 100000 && !pristine.includes('function plGroundCheck(') && pristine.includes('/* ---- 跨页数字去重 end ---- */'));
const runPatch = (root) => spawnSync(process.execPath, [PATCH], { env: Object.assign({}, process.env, { R4C_ROOT: root }), encoding: 'utf8' });
const tmp = mkdtempSync(join(tmpdir(), 'r4c-test-'));
try {
  const mk = (name, text) => { const d = join(tmp, name); mkdirSync(join(d, 'src'), { recursive: true }); writeFileSync(join(d, 'src', 'shell.js'), text, 'utf8'); return d; };
  const rd = (d) => readFileSync(join(d, 'src', 'shell.js'), 'utf8');
  const d1 = mk('a', pristine);
  const p1 = runPatch(d1);
  check('6b 备份版 + 补丁脚本 = 现在的 src/shell.js（逐字节一致）', p1.status === 0 && rd(d1) === shellSrc, 'exit=' + p1.status + ' ' + (p1.stdout || '').split('\n').slice(0, 8).join(' | '));
  const bk1 = join(d1, 'tools', 'fixtures', 'shell.before-r4c.js');
  check('6c 第一次跑会先备份（备份 = 改动前）', existsSync(bk1) && readFileSync(bk1, 'utf8') === pristine);
  const p2 = runPatch(d1);
  check('6d 第二次跑：全部 skip、文件不变（幂等）', p2.status === 0 && /changed=false/.test(p2.stdout) && p2.stdout.split('\n').every((l) => !l.startsWith('ok')) && rd(d1) === shellSrc);
  check('6e 备份不会被覆盖', readFileSync(bk1, 'utf8') === pristine);
  const broken = pristine.replace('...plNumberGap(round), ...(rsiResult.gaps', '...plNumberGap(round),  ...(rsiResult.gaps');
  const d2 = mk('b', broken);
  const p3 = runPatch(d2);
  check('6f 锚点找不到 → 退出码 2、一个字都不改、不建备份', broken !== pristine && p3.status === 2 && /MISS/.test(p3.stdout) && rd(d2) === broken && !existsSync(join(d2, 'tools')), 'exit=' + p3.status);
  const dup = pristine.replace('  /* ---- 跨页数字去重 end ---- */', '  /* ---- 跨页数字去重 end ---- */\n  /* ---- 跨页数字去重 end ---- */');
  const d3 = mk('c', dup);
  const p4 = runPatch(d3);
  check('6g 锚点出现两次 → 退出码 2、不改文件', dup !== pristine && p4.status === 2 && /AMBIG/.test(p4.stdout) && rd(d3) === dup, 'exit=' + p4.status);
  const noPrompt = shellSrc.split('\n').filter((l) => !l.startsWith(L1) && !l.startsWith(L2)).join('\n');
  const d4 = mk('d', noPrompt);
  const p5 = runPatch(d4);
  check('6h 只缺一处（提示词）时只补那一处，补完和现在的 src/shell.js 一致', noPrompt !== shellSrc && p5.status === 0 && rd(d4) === shellSrc, 'exit=' + p5.status);
  const d5 = mk('e', pristine.replace(/\n/g, '\r\n'));
  const p6 = runPatch(d5);
  const crlfOut = rd(d5);
  check('6i 原文件是 CRLF → 打完仍全是 CRLF（没混进单独的 LF），内容和 LF 版一致', p6.status === 0 && !/(^|[^\r])\n/.test(crlfOut) && crlfOut.replace(/\r\n/g, '\n') === shellSrc, 'exit=' + p6.status);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

writeFileSync(OUT, log.join('\n') + '\n\nR4C PASS ' + pass + ' FAIL ' + fail + '\n', 'utf8');
console.log('R4C PASS ' + pass + ' FAIL ' + fail + ' -> tools/patch-r4c.test.txt');
process.exitCode = fail ? 1 : 0;
