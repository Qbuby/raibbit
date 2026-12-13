#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
抖音文案合规辅助扫描器（douyin-viral-news skill）

用途：对文案/脚本/发布文案做高风险词与模式的辅助扫描，覆盖广告法绝对化用语、
医疗疗效承诺、导流引流、虚假收益承诺等。扫描结果仅为辅助提示，不能替代人工判断
与抖音平台最新规则；题材词（如“疫苗/脑机接口”）只提示人工确认语境，不代表违规。

用法：
    python compliance_scan.py <文案文件.txt>
    type 文案.txt | python compliance_scan.py
    python compliance_scan.py <文件> --json
    python compliance_scan.py <文件> --no-fail   # 有高危命中也返回 0

退出码：发现 high 级命中默认返回 1（便于流水线拦截），否则 0；--no-fail 时恒为 0。
"""

import sys
import re
import json
import argparse

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

# level: high = 高风险承诺/违规，建议必改；review = 题材/语境提示，需人工确认
# 每条: (正则模式, 类别, 级别, 修改建议)
RULES = [
    # —— 广告法绝对化 / 虚假宣传 ——
    (r"全网第一|全国第一|全球第一|行业第一|排名第一|第一名", "广告法·绝对化", "high",
     "“第一”属绝对化用语，需有权威可证依据，否则删除或改为“领先/较早”。"),
    (r"国家级|最高级|最佳|最好|最优|最强|最先进|顶级|顶尖|王牌|绝版|独一无二|史无前例", "广告法·绝对化", "high",
     "绝对化/最高级用语风险高，改为可证实的客观描述。"),
    (r"100%\s*(有效|成功|治愈|见效|满意)|百分百(有效|成功|治愈|见效)", "广告法·绝对化/疗效", "high",
     "不得作 100% 效果保证；删除或改为“在部分案例中/据研究”。"),
    (r"根治|治愈|痊愈|包治|药到病除|永不复发|彻底治好|一针见效|立竿见影", "医疗·疗效承诺", "high",
     "无医疗资质不得承诺治愈/根治；改为科研进展或“个体差异，需遵医嘱”。"),
    (r"治愈率|有效率|显效率|成功率达\s*\d|无副作用|无毒副作用|替代药物|不用吃药|不用手术|免手术", "医疗·疗效/安全断言", "high",
     "疗效与安全性断言、替代治疗表述高危，删除或加“研究阶段/需医生评估”。"),
    (r"特效药|神药|包治百病|抗癌神药|防癌|抗癌(?!研究|科研|实验|进展|药物研发)", "医疗·药品/抗癌承诺", "high",
     "不得推荐药品或宣称抗癌功效；无资质账号尤其高危。"),
    (r"无效退款|包赔|不满意全额退|稳赚不赔|保本保息|躺赚|暴富|日赚\s*\d|月入过万|零风险", "虚假承诺/收益", "high",
     "虚假承诺、保本保收益、诱导性表述违规，删除。"),

    # —— 导流 / 私下交易 ——
    (r"加微信|加我微信|微信号|vx|v信|威信|扣扣|QQ群?|扫码(加|联系|咨询)|私信我|私我|点击下方链接|下单链接|代购", "导流/私下交易", "high",
     "处罚期与无资质账号避免站外导流、私信交易与购买引导。"),
    (r"1[3-9]\d{9}", "导流·手机号", "high",
     "疑似手机号，避免在公开文案中泄露或用于导流。"),
    (r"[A-Za-z0-9_\-]{6,}@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", "导流·邮箱", "review",
     "出现邮箱，确认是否为必要的公开联系方式。"),

    # —— 题材词：仅提示人工确认是否落入 L3 医疗诊疗/器械 ——
    (r"疫苗|mRNA|细胞疗法|基因治疗|脑机接口|植入|手术|化疗|放疗|靶向药|处方|剂量|用药|诊断|治疗方案|医疗器械|保健品|特医食品", "医疗题材·需人工确认", "review",
     "出现医疗/器械/药品题材词：确认是否为中立科技资讯（L1），若含诊疗建议、疗效或购买引导则需去医疗化或资质。"),
    (r"意识|自我意识|觉醒|读心|替代大脑|活脑细胞当\s*CPU|自主学习", "夸张/辟谣敏感表述", "review",
     "“意识觉醒/替代大脑/活脑细胞当 CPU”等多为夸张或被辟谣表述，需还原技术本质并加阶段限定。"),
    (r"最(近|新|快|多|少|大|小|高|低|早|晚|热门|受关注)", "绝对化·需人工判断", "review",
     "“最+形容词”可能是正常语境（最近/最新），人工确认是否构成绝对化宣传。"),
]


def scan_text(text):
    findings = []
    lines = text.splitlines()
    for lineno, line in enumerate(lines, start=1):
        for pattern, category, level, advice in RULES:
            for m in re.finditer(pattern, line, flags=re.IGNORECASE):
                snippet = m.group(0)
                findings.append({
                    "line": lineno,
                    "category": category,
                    "level": level,
                    "match": snippet,
                    "advice": advice,
                    "context": line.strip()[:120],
                })
    return findings


def main():
    parser = argparse.ArgumentParser(description="抖音文案合规辅助扫描器")
    parser.add_argument("file", nargs="?", help="待扫描文本文件路径；省略则读取标准输入")
    parser.add_argument("--json", action="store_true", help="以 JSON 输出")
    parser.add_argument("--no-fail", action="store_true", help="有 high 命中也返回退出码 0")
    args = parser.parse_args()

    if args.file:
        try:
            with open(args.file, "r", encoding="utf-8") as f:
                text = f.read()
        except UnicodeDecodeError:
            with open(args.file, "r", encoding="gbk", errors="replace") as f:
                text = f.read()
    else:
        text = sys.stdin.read()

    findings = scan_text(text)
    high = [x for x in findings if x["level"] == "high"]
    review = [x for x in findings if x["level"] == "review"]

    if args.json:
        print(json.dumps({
            "total": len(findings),
            "high": len(high),
            "review": len(review),
            "findings": findings,
        }, ensure_ascii=False, indent=2))
    else:
        print("=" * 64)
        print(f"合规扫描完成：高危 {len(high)} 项，待人工确认 {len(review)} 项")
        print("=" * 64)
        for x in findings:
            tag = "【高危】" if x["level"] == "high" else "【待确认】"
            print(f"{tag} 第{x['line']}行 [{x['category']}] 命中“{x['match']}”")
            print(f"        建议：{x['advice']}")
            print(f"        原文：{x['context']}")
        if not findings:
            print("未命中内置高风险词表。注意：词表仅辅助，仍需对照 compliance.md 人工复核。")
        print("-" * 64)
        print("提示：扫描不替代平台最新规则与人工判断；医疗/法律重大问题请咨询官方或专业人士。")

    if high and not args.no_fail:
        sys.exit(1)
    sys.exit(0)


if __name__ == "__main__":
    main()
