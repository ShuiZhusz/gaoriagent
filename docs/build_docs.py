# -*- coding: utf-8 -*-
"""生成三份参赛材料：作品说明文档 / 智能体场景设计书 / 操作录屏脚本"""
import re
from pathlib import Path
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

ROOT = Path(r"D:\高日\gaori-agent\docs")
SHOTS = ROOT / "shots"
OUT = ROOT

SONG = "宋体"
HEI = "黑体"
BLUE = RGBColor(0x1F, 0x3A, 0x8A)
GREY = RGBColor(0x60, 0x66, 0x77)


def set_cn_font(run, name=SONG, size=10.5, bold=False, color=None):
    run.font.name = name
    run.font.size = Pt(size)
    run.bold = bold
    if color is not None:
        run.font.color.rgb = color
    run._element.rPr.rFonts.set(qn("w:eastAsia"), name)


def body(doc, text, size=10.5, first_indent=True, spacing=1.5, space_after=4):
    p = doc.add_paragraph()
    p.paragraph_format.line_spacing = spacing
    p.paragraph_format.space_after = Pt(space_after)
    if first_indent:
        p.paragraph_format.first_line_indent = Pt(size * 2)
    r = p.add_run(text)
    set_cn_font(r, SONG, size)
    return p


def h1(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.space_after = Pt(6)
    r = p.add_run(text)
    set_cn_font(r, HEI, 14, True, BLUE)
    return p


def h2(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(8)
    p.paragraph_format.space_after = Pt(3)
    r = p.add_run(text)
    set_cn_font(r, HEI, 11.5, True)
    return p


def figure(doc, path, caption, width_cm=15.2):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(2)
    p.add_run().add_picture(str(path), width=Cm(width_cm))
    c = doc.add_paragraph()
    c.alignment = WD_ALIGN_PARAGRAPH.CENTER
    c.paragraph_format.space_after = Pt(10)
    r = c.add_run(caption)
    set_cn_font(r, SONG, 9, False, GREY)


def page_setup(doc, margin=2.4):
    s = doc.sections[0]
    s.top_margin = Cm(margin)
    s.bottom_margin = Cm(margin)
    s.left_margin = Cm(margin + 0.4)
    s.right_margin = Cm(margin + 0.4)


def cover(doc, title, subtitle):
    for _ in range(4):
        doc.add_paragraph()
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run(title)
    set_cn_font(r, HEI, 26, True, BLUE)

    p2 = doc.add_paragraph()
    p2.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p2.paragraph_format.space_before = Pt(10)
    r2 = p2.add_run(subtitle)
    set_cn_font(r2, SONG, 13, False, GREY)

    for _ in range(6):
        doc.add_paragraph()
    for line in ["课程名称：高级日语（新经典日本语高级教程 第一册）", "参赛形式：个人 / 团队", "作者：＿＿＿＿＿＿", "指导教师：＿＿＿＿＿＿", "日期：2026 年 12 月"]:
        p3 = doc.add_paragraph()
        p3.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r3 = p3.add_run(line)
        set_cn_font(r3, SONG, 12)
    doc.add_page_break()


def add_page_number_footer(doc, text):
    footer = doc.sections[0].footer
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run(text)
    set_cn_font(r, SONG, 8.5, False, GREY)


def fixed_layout(table, widths):
    """强制固定列宽，避免 LibreOffice/Word 自动拉伸"""
    tbl = table._tbl
    tblPr = tbl.tblPr
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    tblPr.append(layout)
    table.autofit = False
    for row in table.rows:
        for i, w in enumerate(widths):
            row.cells[i].width = w
def count_cn(doc):
    total = 0
    for p in doc.paragraphs:
        total += len(re.findall(r"[\u4e00-\u9fff]", p.text))
    for t in doc.tables:
        for row in t.rows:
            for cell in row.cells:
                total += len(re.findall(r"[\u4e00-\u9fff]", cell.text))
    return total


# ---------------------------------------------------------------- 作品说明
def build_statement():
    doc = Document()
    page_setup(doc)
    add_page_number_footer(doc, "《石榴花开·语连东北亚》 · 作品说明文档")
    cover(doc, "《石榴花开·语连东北亚》", "——基于《高级日语》课程的中华民族共同体跨文化传播与数智商贸智能体\n首届 AI 智能体创新应用大赛 · 作品说明文档（创意应用类）")

    h1(doc, "一、真实问题：需求来自 46 份问卷")
    body(doc, "《高级日语》的困境集中在四个动作：读懂长句、写对文章、练够题目、说得出话。班级大、课时紧，答疑只覆盖少数人，作文批改要到下周，口语几乎没有开口机会。")
    body(doc, "2026 年 11 月对授课班级 46 名学生问卷（有效 46 份）显示：长难句拆解 76.1%、预习疏通 71.7%、中译日 69.6%、高级句型 63.0%、N1/N2 组卷 54.3%、口语陪练 43.5%、敬语 43.5%、课文精读 41.3%；单选题中预习与口语居前。")
    body(doc, "学生要的是能在预习、作业、刷题、开口时立刻接住的工具。")

    h1(doc, "二、创意思路：按动作分工的智能体矩阵")
    body(doc, "项目围绕两条主线：中华民族共同体意识的跨文化传播、数智商贸场景的语言服务。放弃“一个对话框解决所有问题”，按学生动作拆成七个智能体：口语陪练、虚拟仿真项目库、长难句拆解与精读、出题与错题归类、N1/N2组卷与智适应出题、写作训练、学习画像。每个只做一件事：独立提示词、模板与记录，互不串味。")
    body(doc, "语料来自真实课程：第 1–10 课课件、第 1–9 课教案与教学大纲，315 个片段、约 20 万字。回答优先引用本课并标注“见第 X 课课件”，检索不到就明说“不在本课讲义范围”。")
    body(doc, "语音用级联方案：讯飞日语听写 → 大模型 → 讯飞日语合成，另接发音评测。模型被约束为“日语台词 + 中文纠错”，只有日语进入合成。")
    body(doc, "画像不靠模型打分：六维由规则从真实行为算出（写作五项分、练习正确率、精读轮次、活跃天数），模型只负责解释与生成框架外岗位。")
    figure(doc, SHOTS / "07-flow.png", "图 1　系统总体架构：入口层 → 智能体矩阵 → 能力层 → 数据闭环")

    h1(doc, "三、操作流程：点开就用，教师看得见数据")
    body(doc, "教师在雨课堂课程页建 6 张“站外智能体”卡片，外链携带加密参数 s（AES-ECB + HMAC + 时效校验），点开即识别身份，无需注册。")
    body(doc, "学生：贴一句长句，得到译文、主干、层次、难点与仿写；交一段作文，得到总分、五项分项与逐句批改；按住说话，得到日语语音回复与发音评分；进仿真库按“角色—目标—阶段”完成任务并复盘。")
    body(doc, "教师：后台记录读、写、练的每次问答（时间、学生、模式、问题、命中资料、耗时），可看使用量与学生分布并导出 CSV；画像页可看六维雷达与方向匹配。")
    figure(doc, SHOTS / "02-read.png", "图 2　长难句拆解：译文、主干、层次、难点、仿写五段式输出，并标注出处")

    h1(doc, "四、应用效果：已上线、可复现、有数据")
    body(doc, "系统已部署在公网云服务器（2 核 4G），七个入口全部在线。实测：长难句拆解 1.9 秒、句型辨析 1.4 秒、作文评分 2.3 秒；语音端到端约 9.7 秒（含 5.8 秒录音），合成语音回读识别命中 96%、发音评分 95 分。")
    body(doc, "数据沉淀：读、写、练逐条落盘；画像生成六维雷达与四个固定方向匹配，并可调用模型生成框架之外的岗位。")

    figure(doc, SHOTS / "05-profile.png", "图 3　学习画像：六维雷达、优势短板、方向匹配与行动清单（示例数据已标注）")

    body(doc, "边界：口语内容不入库，画像不含口语；评测只返回总分与准确度。")
    body(doc, "推广：换课只需替换语料与提示词，单机可承载一个教学班；外链不改变学生习惯。")
    path = OUT / "作品说明文档.docx"
    doc.save(path)
    return path, count_cn(doc)


# ---------------------------------------------------------------- 场景设计书
def build_design():
    doc = Document()
    page_setup(doc)
    add_page_number_footer(doc, "《石榴花开·语连东北亚》 · 智能体场景设计书")
    cover(doc, "《石榴花开·语连东北亚》", "——基于《高级日语》课程的中华民族共同体跨文化传播与数智商贸智能体\n首届 AI 智能体创新应用大赛 · 智能体场景设计书")

    h1(doc, "一、场景名称与适用对象")
    body(doc, "场景名称：《石榴花开·语连东北亚》——基于《高级日语》课程的中华民族共同体跨文化传播与数智商贸智能体（课堂内外的“读懂—写对—练够—说得出”闭环）。")
    body(doc, "适用对象：日语专业本科三年级《高级日语》课程学生（约 40 人/班），兼顾 N1/N2 备考；教师侧供任课教师查看使用数据与学情。")
    body(doc, "使用边界：课前预习、课中跟不上的即时补位、课后作业与写作批改、考前组卷与错题归类、口语与仿真任务训练。")

    h1(doc, "二、真实需求与现存痛点")
    body(doc, "需求侧有数据：46 份有效问卷中，长难句拆解 76.1%、预习疏通 71.7%、中译日 69.6%、高级句型 63.0%、组卷 54.3%、口语陪练 43.5%、敬语 43.5%、课文精读 41.3%。单选题中预习类与口语类居前。")
    body(doc, "痛点有四个具体表现：其一，长句拆解依赖教师逐句讲，课后学生无处可问；其二，写作批改周期长，学生拿到反馈时已进入下一课；其三，题目来源单一，错题缺少同类推送；其四，口语除课堂点名外几乎没有开口机会，敬语错误无人纠正。")
    body(doc, "现有工具的问题：通用聊天机器人不懂本课语料，容易编造例句与出处；单一智能体承担所有任务时，输出模板互相干扰，格式与长度不可控。")

    h1(doc, "三、拟实现的功能能力")
    body(doc, "七个智能体按学生动作分工，各自有明确的输入、输出模板与边界：")
    body(doc, "① 口语陪练：场景角色扮演（面试、商务电话、研究室、便利店、自定义），按住说话，AI 用日语回应，逐轮给中文纠错与发音评分。")
    body(doc, "② 虚拟仿真项目库：跨境谈判、会展接待、对外传播、客户投诉应对四个任务，每个任务有角色、目标、六个阶段、四项评分，完成后输出复盘。")
    body(doc, "③ 长难句拆解与课文精读：五段式输出（译文、主干、层次、难点、仿写）；整段课文可逐句精读并标注语体。")
    body(doc, "④ 知识点出题与错题归类：按语法点出题、错题归类并推同类题，答案与解析单独放置。")
    body(doc, "⑤ N1/N2组卷与智适应出题：按学情（六维画像、历史错题、已出过的题）优先出薄弱项；也可按 N1/N2 题型组卷。")
    body(doc, "⑥ 写作训练：小作文评价与修改（总分 + 内容/结构/语法/词汇/语体五项 + 逐句批改 + 示范改写）、思辨训练（评估论证并追问）。")
    body(doc, "⑦ 学习画像与就业方向：六维雷达（语法、词汇、语体、阅读、输出、投入），四个固定方向匹配，另可生成框架外复合岗位建议。")
    body(doc, "支撑能力：课程语料检索（315 片段，回答标出处）、模型服务、语音三件套（听写/合成/评测）、规则化画像引擎与教师后台。")

    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(8)
    r = p.add_run("表 1　虚拟仿真项目库的四个任务")
    set_cn_font(r, HEI, 9.5, True, BLUE)

    rows = [
        ("跨境谈判", "中方采购负责人", "日本供应商营业部长", "8 轮内谈成交期提前两周、单价降 3%、保留独家代理", "完成度/敬语/自然度/应变"),
        ("会展接待", "展台接待负责人", "日本商社采购", "6 轮内讲清两个卖点、问到采购需求、拿到名片并约访", "完成度/敬语/信息组织/临场"),
        ("对外传播", "企业公关负责人", "日本经济媒体记者", "7 轮内说明三项环保举措、回应一次质疑、给一个可引用数字", "完成度/敬语/逻辑/危机应对"),
        ("客户投诉应对", "供应商客服主管", "日本客户采购课长", "6 轮内致歉、查明问题、给出补救方案、争取不退货", "完成度/敬语/共情/问题解决"),
    ]
    t = doc.add_table(rows=1, cols=5)
    t.style = "Table Grid"
    for i, h in enumerate(["场景", "学生扮演", "AI 扮演", "任务目标", "评分维度"]):
        cell = t.rows[0].cells[i]
        cell.text = ""
        run = cell.paragraphs[0].add_run(h)
        set_cn_font(run, HEI, 8.5, True)
    for row in rows:
        cells = t.add_row().cells
        for i, text in enumerate(row):
            cells[i].text = ""
            run = cells[i].paragraphs[0].add_run(text)
            set_cn_font(run, SONG, 8.5)
    fixed_layout(t, [Cm(2.2), Cm(2.8), Cm(3.0), Cm(6.2), Cm(3.2)])
    figure(doc, SHOTS / "07-flow.png", "图 1　场景总体结构：入口、智能体矩阵、能力层与数据闭环")

    h1(doc, "四、使用流程示意")
    body(doc, "教师侧（一次性配置）：在雨课堂课程页新建 6 张“站外智能体”卡片，填写标题、说明、外链，开启“携带参数”和“用户告知”，分组为“高级日语”。学生点开卡片时，平台以加密参数传递身份，系统完成验签后识别学生。")
    body(doc, "学生侧（单次使用）：点开卡片 → 选择场景或直接粘贴句子 → 对话（文字或语音）→ 获得结构化结果 → 可回听语音、可重做任务。全程不需要注册与登录。")
    body(doc, "教师侧（持续使用）：打开数据后台，查看总问答量、参与学生数、平均响应、各智能体使用量、近 14 天曲线、按学生分列的使用情况，导出 CSV 用于学情分析与教学改进。")

    figure(doc, SHOTS / "04-sim.png", "图 2　虚拟仿真项目库：任务卡片（封面为矢量插画，标注难度与任务目标）")

    figure(doc, SHOTS / "03-write.png", "图 3　写作训练：总分、五项分项、逐句批改与示范改写")

    h1(doc, "五、预期应用效果")
    body(doc, "对学生：把“等老师”变成“随时问”。预习时能自己疏通长句，写作当天就能拿到分项反馈，考前有组卷与错题归类，口语有可反复练习的仿真任务。")
    body(doc, "对教师：把重复答疑交给系统，把时间留给课堂讨论与个别指导；后台数据能回答“谁在用、用在哪、有没有效果”，为形成性评价提供依据。")
    body(doc, "对课程：语料与提示词可复用，换一门课只需替换课件与教案，形成可迁移的课程智能体建设范式。")
    body(doc, "可量化指标：单次响应 1.4–2.3 秒（文字）、约 10 秒（语音端到端）；语音回读识别命中 96%、发音评分 95 分（实测样本）；一个教学班一学期的模型与语音成本预计在百元量级。")

    figure(doc, SHOTS / "05-profile.png", "图 4　学习画像与就业方向：六维雷达、方向契合度与行动清单")

    h1(doc, "六、风险、边界与推广")
    body(doc, "数据与隐私：仅记录读、写、练的问答文本与统计；口语对话内容不入库，仅保留评分；页面固定告知“仅用于课程学习，请勿输入个人隐私”。")
    body(doc, "质量控制：回答必须标注出处；检索不到时明说“不在本课讲义范围”；写作评分给出依据而非只给数字；画像明确“仅供参考，不构成就业承诺”。")
    body(doc, "技术风险：语音依赖外部 API，已做超时与降级；HTTPS 目前为自签证书，正式使用需域名备案；单机部署，后续可横向扩展。")
    body(doc, "推广路径：先在《高级日语》一个班试点，形成使用数据与教学案例；再复制到日语专业其他课程；最终沉淀为“课程语料 + 智能体模板 + 数据看板”的通用方案。")

    path = OUT / "智能体场景设计书.docx"
    doc.save(path)
    return path, count_cn(doc)


# ---------------------------------------------------------------- 录屏脚本
def build_script():
    doc = Document()
    page_setup(doc, margin=2.0)
    add_page_number_footer(doc, "操作录屏脚本 · 总时长 4'50\"（上限 5 分钟）")

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("《石榴花开·语连东北亚》操作录屏脚本（5 分钟内）")
    set_cn_font(r, HEI, 18, True, BLUE)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("录制前：关闭微信/QQ 弹窗；浏览器缩放 100%；提前登录好后台；旁白可后期配音，不必现场讲。")
    set_cn_font(r, SONG, 9.5, False, GREY)

    rows = [
        ("0:00–0:15", "首页七张卡片", "打开 https://gaoriznt.cn/ ，鼠标从七张卡片上缓慢划过", "“高级日语课程智能体矩阵，七个入口，按学生要干什么分工。”"),
        ("0:15–1:00", "长难句拆解", "进 /read/，粘贴课后长句，发送，等结果；滚动展示译文/主干/层次/难点", "“贴一句课文长句，先给译文，再拆主干和修饰层次，最后给仿写。”"),
        ("1:00–1:35", "写作训练", "进 /write/，贴一段学生作文，发送，展示总分与五项分项", "“作文不再是下周才知道分数，当天拿到五项分和逐句批改。”"),
        ("1:35–2:20", "口语陪练", "进 https://…/speak/（接受证书），选“面试”，按住说一句日语，松手，播放回复，展示评分条", "“按住说话，AI 用日语回你，同时给中文纠错和发音评分。”"),
        ("2:20–3:05", "虚拟仿真", "进 /sim/，点“跨境谈判”，看任务简报，开始，说一句，展示阶段进度点", "“这是口语的深化版：有角色、有目标、有阶段，最后给复盘。”"),
        ("3:05–3:45", "学习画像", "进 /profile/，点示例学生 A，展示雷达；点“重新生成”，等 AI 方向出现", "“六维画像由规则算，方向建议由模型生成，可以给出框架之外的岗位。”"),
        ("3:45–4:20", "教师后台", "进 /admin/，登录，展示总问答、学生分布、导出 CSV", "“教师能看到谁在用、用在哪，数据可导出。”"),
        ("4:20–4:50", "收尾", "回到首页，鼠标停在七张卡片", "“一套语料、七个智能体、一个数据闭环——这就是我们的作品。”"),
    ]

    table = doc.add_table(rows=1, cols=4)
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    hdr = ["时间码", "画面/页面", "操作", "旁白（照读）"]
    for i, text in enumerate(hdr):
        cell = table.rows[0].cells[i]
        cell.text = ""
        run = cell.paragraphs[0].add_run(text)
        set_cn_font(run, HEI, 9.5, True)

    widths = [Cm(2.4), Cm(3.4), Cm(6.0), Cm(5.6)]
    for row in rows:
        cells = table.add_row().cells
        for i, text in enumerate(row):
            cells[i].text = ""
            run = cells[i].paragraphs[0].add_run(text)
            set_cn_font(run, SONG, 9)
    fixed_layout(table, [Cm(2.4), Cm(3.2), Cm(6.2), Cm(5.4)])

    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    r = p.add_run("录制要点")
    set_cn_font(r, HEI, 12, True, BLUE)

    tips = [
        "全程真机真数据，不要剪接拼接；评委看的是“能不能复现”。",
        "每个智能体只演示一个最典型的问题，不要在一个页面停留超过 45 秒。",
        "语音那段一定要有声音：先录到 AI 的日语回复播放出来，再切走。",
        "证书警告页可以停留 2 秒，但不要解释太久，一句话带过即可。",
        "结尾留 3 秒静帧，方便后期加标题与队名。",
    ]
    for t in tips:
        p = doc.add_paragraph(style="List Bullet")
        r = p.add_run(t)
        set_cn_font(r, SONG, 9.5)

    path = OUT / "操作录屏脚本.docx"
    doc.save(path)
    return path, count_cn(doc)


if __name__ == "__main__":
    p1, c1 = build_statement()
    p2, c2 = build_design()
    p3, c3 = build_script()
    print(f"{p1.name}: 汉字 {c1}")
    print(f"{p2.name}: 汉字 {c2}")
    print(f"{p3.name}: 汉字 {c3}")
