# -*- coding: utf-8 -*-
"""生成《操作录屏脚本》Word 文档（纯文字，无装饰）"""
from pathlib import Path
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

OUT = Path(r"D:\高日\gaori-agent\docs\操作录屏脚本.docx")
SONG = "宋体"
HEI = "黑体"


def set_font(run, name=SONG, size=10.5, bold=False, color=None):
    run.font.name = name
    run.font.size = Pt(size)
    run.bold = bold
    if color is not None:
        run.font.color.rgb = color
    run._element.rPr.rFonts.set(qn("w:eastAsia"), name)


def shade(paragraph, hexcolor="F2F2F2"):
    pPr = paragraph._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hexcolor)
    pPr.append(shd)


def title(doc, text):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run(text)
    set_font(r, HEI, 18, True)
    p.paragraph_format.space_after = Pt(6)


def meta(doc, text):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run(text)
    set_font(r, SONG, 9.5, False, RGBColor(0x55, 0x55, 0x55))
    p.paragraph_format.space_after = Pt(14)


def h(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.space_after = Pt(4)
    r = p.add_run(text)
    set_font(r, HEI, 12.5, True)


def label(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(2)
    r = p.add_run(text)
    set_font(r, HEI, 10.5, True)


def body(doc, text, indent=0.0):
    p = doc.add_paragraph()
    p.paragraph_format.line_spacing = 1.45
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.left_indent = Cm(indent)
    r = p.add_run(text)
    set_font(r, SONG, 10.5)


def lines(doc, items, indent=0.6):
    for t in items:
        p = doc.add_paragraph()
        p.paragraph_format.line_spacing = 1.45
        p.paragraph_format.space_after = Pt(1)
        p.paragraph_format.left_indent = Cm(indent)
        r = p.add_run(t)
        set_font(r, SONG, 10.5)


def block(doc, text):
    """要粘贴的内容 / 要说的日语：灰底，便于照着念"""
    for line in text.strip().split("\n"):
        p = doc.add_paragraph()
        p.paragraph_format.left_indent = Cm(0.8)
        p.paragraph_format.space_before = Pt(2)
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.line_spacing = 1.4
        shade(p)
        r = p.add_run(line)
        set_font(r, SONG, 10.5)


def quote(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.left_indent = Cm(0.8)
    p.paragraph_format.line_spacing = 1.45
    p.paragraph_format.space_after = Pt(2)
    r = p.add_run("旁白：" + text)
    set_font(r, SONG, 10.5)


doc = Document()
sec = doc.sections[0]
sec.top_margin = Cm(2.0)
sec.bottom_margin = Cm(2.0)
sec.left_margin = Cm(2.2)
sec.right_margin = Cm(2.0)

title(doc, "操作录屏脚本")
meta(doc, "成片 4 分 55 秒 ｜ 1080p / 30fps / 带系统声音 ｜ 浏览器缩放 100% ｜ 提前登录后台")

body(doc, "录制顺序：口语陪练 → 虚拟仿真 → 长难句 → 出题组卷 → 写作训练 → 学习画像 → 教师后台。")
body(doc, "每条之间留 1 秒静止，方便剪辑切点。页面加载慢的地方后期可加速，但口语回复与 AI 生成方向不要加速。")

# 1
h(doc, "00:00–00:10　片头")
label(doc, "操作")
lines(doc, [
    "1. 打开 https://gaoriznt.cn/",
    "2. 鼠标从六张卡片上缓慢划过，不点击",
    "3. 停住 2 秒",
])
quote(doc, "这是《高级日语》课程的智能体矩阵，六个入口，按学生要干什么分工。")
label(doc, "画面")
body(doc, "六张卡片全部可见。")

# 2
h(doc, "00:10–00:55　口语陪练")
label(doc, "操作")
lines(doc, [
    "1. 点第 1 张「高级日语 口语陪练」",
    "2. 等页面加载完，点「面试」",
    "3. 按住麦克风按钮，说下面这句日语，语速正常",
    "4. 松手，等识别文字出现",
    "5. 等 AI 回复，语音播完一整句再动鼠标",
    "6. 鼠标移到评分条，停 2 秒",
])
label(doc, "要说的日语")
block(doc, "はじめまして、田中と申します。本日はよろしくお願いいたします。")
quote(doc, "按住说话，松手发送。它用日语回我，下面同时给中文纠错和发音评分。")
label(doc, "画面要点")
body(doc, "识别文字、日语气泡、播放按钮、评分条（总分 95）。")
label(doc, "注意")
lines(doc, [
    "必须录到系统声音，否则这一段没有说服力。",
    "确认没有静音、没有插着只输出不回放的耳机。",
    "松手后不要立刻切页面，等音频出来。",
])

# 3
h(doc, "00:55–01:40　虚拟仿真项目库")
label(doc, "操作")
lines(doc, [
    "1. 点左上「← 返回」回首页",
    "2. 点「高级日语 虚拟仿真项目库」",
    "3. 停 2 秒展示四个场景卡（深色界面）",
    "4. 点「跨境谈判」",
    "5. 停 3 秒展示任务简报（角色／目标／阶段／评分维度）",
    "6. 点「开始任务」",
    "7. 等 AI 开场，说下面这句日语",
    "8. 松手后等回复，鼠标指一下顶部进度点（1/6 → 2/6）",
])
label(doc, "要说的日语")
block(doc, "本日はお時間をいただき、ありがとうございます。早速ですが、納期についてご相談がございます。")
quote(doc, "这是口语的深化版。四个真实商务场景，每个有角色、有目标、六个阶段，结束还给复盘。")
label(doc, "画面要点")
body(doc, "四张场景卡 → 任务简报 → 阶段进度点变化。")
label(doc, "注意")
body(doc, "一个来回就够，不要在这里说太久。")

# 4
h(doc, "01:40–02:20　长难句拆解")
label(doc, "操作")
lines(doc, [
    "1. 返回首页",
    "2. 点「高级日语 长难句拆解与课文内容精读」",
    "3. 在输入框粘贴下面这句，发送",
    "4. 结果出来后从上往下滚一遍，滚到「难点」停 2 秒，再滚到「仿写」",
])
label(doc, "粘贴内容")
block(doc, "帮我拆一下这句：ボランティアは、この広い意味での「報酬」を与えられることを期待して行動するのだと言える。")
quote(doc, "贴一句课文长句，先给译文，再拆主干和修饰层次，指出难点，最后给同结构仿写。这里标了「见第 3 课课件」，回答要能追溯到教材。")
label(doc, "画面要点")
body(doc, "译文／主干／层次／难点／仿写五段，以及出处标签。")

# 5
h(doc, "02:20–02:55　出题与智适应组卷")
label(doc, "操作")
lines(doc, [
    "1. 返回首页",
    "2. 点「高级日语 知识点出题、错题归类」",
    "3. 粘贴下面这句，发送，等三道题出现",
    "4. 返回首页，点「高级日语 N1/N2组卷与智适应出题」",
    "5. 停 2 秒展示顶部学情条（薄弱维度与错题数）",
    "6. 粘贴「按我的学习情况智适应出 3 道题」，发送",
    "7. 结果出来后指着每道题前的【针对：…】行，说一句“按薄弱项出的”",
])
label(doc, "粘贴内容（第一步）")
block(doc, "出 3 道「～ざるをえない」的语法选择题，N2 难度")
label(doc, "粘贴内容（第二步）")
block(doc, "按我的学习情况智适应出 3 道题")
quote(doc, "旧版组卷拆成了独立智能体：出题和错题归类归一个，N1/N2 组卷与智适应出题归另一个；它会读学生的画像与历史错题，并记住出过的题。")
label(doc, "画面要点")
body(doc, "三道题、答案解析区、学情条、「针对：…」标签。")
label(doc, "注意")
body(doc, "智适应那段可加速，但保留学情条出现与结果生成的过程，不要剪成一张静态截图。")

h(doc, "02:55–03:35　写作训练")
label(doc, "操作")
lines(doc, [
    "1. 返回首页",
    "2. 点「高级日语 写作训练」",
    "3. 粘贴下面这段，发送",
    "4. 结果出来后滚到「总分」停 1 秒，滚到「分项」停 2 秒，再滚到「逐句批改」",
])
label(doc, "粘贴内容")
block(doc, "第3课读完我写了这段，帮我打分和批改：ボランティアは他人のためだけではなく、自分自身のためでもあると思います。高校時代に地域の清掃活動に参加して、最初は嫌々でしたが、終わったあと不思議と満足感がありました。")
quote(doc, "写完作文当天就能拿到反馈：总分、五项分项、逐句批改，还有一段示范改写。以前要等一周。")
label(doc, "画面要点")
body(doc, "总分、五项分项、逐句批改、示范改写。")

# 7
h(doc, "03:35–04:15　学习画像")
label(doc, "操作")
lines(doc, [
    "1. 返回首页",
    "2. 点「高级日语 学习画像与就业方向」",
    "3. 点「示例学生 A（高投入·翻译型）」",
    "4. 停 3 秒展示雷达图，注意右上角「模拟数据」角标不要遮住",
    "5. 滚到「固定方向匹配」，停 2 秒",
    "6. 滚到底部，点「重新生成」",
    "7. 保留 5–8 秒等待，不要剪，等 AI 方向出现",
    "8. 滚一遍生成的三张卡",
])
quote(doc, "画像不靠模型打分，六个维度是用真实行为算的。再往下，可以让模型给出不在固定框架里的岗位，这是现场生成的。")
label(doc, "画面要点")
body(doc, "雷达图 → 模拟数据角标 → 方向卡 → 生成中的等待 → 结果。")
label(doc, "注意")
body(doc, "这 8 秒等待是关键证据，剪掉反而像截图。")

# 8
h(doc, "04:15–04:45　教师后台")
label(doc, "操作")
lines(doc, [
    "1. 新标签打开 https://gaoriznt.cn/admin/",
    "2. 输入账号密码登录（密码可快速带过或打码）",
    "3. 停 3 秒展示四个数字块",
    "4. 滚到「各智能体使用量」，停 2 秒",
    "5. 滚到「学生使用情况」，停 2 秒",
    "6. 点一下「导出 CSV」，弹出下载即可，不用打开",
])
quote(doc, "教师端能看到谁在用、用在哪、响应多快，数据能导出。智能体不是黑盒，教学过程要留痕。")
label(doc, "画面要点")
body(doc, "总问答／参与学生／平均响应／今日量、智能体用量、学生表。")

# 9
h(doc, "04:45–04:55　收尾")
label(doc, "操作")
lines(doc, [
    "1. 切回首页标签",
    "2. 鼠标停在六张卡片上，静帧 3 秒",
    "3. 停止录制",
])
quote(doc, "一套课程语料，六个智能体，一个数据闭环。这就是我们的作品，《石榴花开·语连东北亚》。")

# 检查
h(doc, "录制检查清单")
lines(doc, [
    "1. 每条之间留 1 秒静止，方便剪辑切点。",
    "2. 加载等待超过 2 秒的地方可加速，但口语回复与 AI 生成方向不要加速。",
    "3. 语音那条如果没声音，重录，不要用后期配音糊过去。",
    "4. 全程不要出现浏览器书签栏、其他标签页标题、微信或 QQ 通知。",
    "5. 录完先自己看一遍：能否在 5 分钟内看完，中间有没有超过 3 秒的空白。",
])

h(doc, "常见翻车点")
lines(doc, [
    "1. 口语页用的是 http 地址，麦克风点不动。必须用 https://gaoriznt.cn/speak/。",
    "2. 后台密码如果改过，提前确认，别在录制时试错。",
    "3. 写作和长难句结果较长，滚动要慢，一屏一屏滚，不要甩。",
    "4. 「重新生成」若报错（模型超时），重录这一小段，不要留着。",
])

doc.save(OUT)
print("saved:", OUT)
