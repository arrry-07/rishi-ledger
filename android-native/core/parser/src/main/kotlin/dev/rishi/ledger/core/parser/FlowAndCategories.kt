package dev.rishi.ledger.core.parser

import dev.rishi.ledger.core.model.CategoryFlow

data class AccountMention(val name: String, val word: String, val index: Int)

object AccountParser {
    val DEFAULT_ACCOUNTS = listOf("微信", "支付宝", "银行卡", "现金")
    private val ALIASES = mapOf(
        "花呗" to "支付宝",
        "余额宝" to "支付宝",
        "零钱通" to "微信",
        "零钱" to "微信",
        "信用卡" to "银行卡",
        "储蓄卡" to "银行卡",
        "刷卡" to "银行卡",
    )
    private const val NOT_ACCOUNT = "(?!读书|群|公众号|小程序|好友|聊)"

    fun accountPattern(accounts: List<String>? = null): String {
        val accs = accounts ?: DEFAULT_ACCOUNTS
        val words = (accs + ALIASES.filter { it.value in accs }.keys).distinct().sortedByDescending { it.length }
        val inner = if (words.isEmpty()) "(?!)" else words.joinToString("|") { Regex.escape(it) }
        return "(?:$inner)$NOT_ACCOUNT"
    }

    fun findAccounts(text: String, accounts: List<String>? = null): List<AccountMention> {
        val accs = accounts ?: DEFAULT_ACCOUNTS
        val re = Regex(accountPattern(accs))
        return re.findAll(text).map { m ->
            val word = m.value
            val resolved = if (word in accs) word else ALIASES[word] ?: word
            AccountMention(resolved, word, m.range.first)
        }.toList()
    }

    fun defaultAccount(accounts: List<String>? = null): String {
        val accs = accounts ?: DEFAULT_ACCOUNTS
        return DEFAULT_ACCOUNTS.firstOrNull { it in accs } ?: accs.firstOrNull() ?: "现金"
    }
}

object MoodParser {
    private val NEGATED = Regex("(?:不|没有?|并不|算不上|谈不上)(?:太|很|怎么|那么|是很|算|是特别)?(?:开心|高兴|快乐|满足|舒服|顺利|值得|感动|难忘)")

    fun withoutNegated(text: String): String = NEGATED.replace(text, "")

    fun isHighlight(text: String): Boolean = Regex("值得|高光|难忘|感动|开心").containsMatchIn(withoutNegated(text))

    fun readMood(text: String): String? {
        val plain = withoutNegated(text)
        if (Regex("崩溃|糟糕|糟透|绝望").containsMatchIn(plain)) return "很糟"
        if (Regex("(?:不|没有?).{0,2}(?:值得|难忘|感动)").replace(text, "") != plain ||
            Regex("难过|伤心|郁闷|沮丧|委屈|失落|低落|想哭").containsMatchIn(plain)
        ) return "低落"
        if (Regex("开心|高兴|快乐|幸福|激动|兴奋").containsMatchIn(plain)) return "开心"
        Regex("充实|感动|满足|轻松|期待|温暖").find(plain)?.let { return it.value }
        if (Regex("焦虑|烦(?!请)|生气|压力").containsMatchIn(plain)) return "焦虑"
        if (Regex("累|疲惫|困死|好困").containsMatchIn(plain.replace(Regex("积累|累计|累积"), ""))) return "累"
        return if (Regex("平静|安静").containsMatchIn(plain)) "平静" else null
    }
}

data class TransferMatch(val from: String, val to: String, val sure: Boolean)

object FlowParser {
    private val CLEARLY_OUT = Regex("垫付|年费|封皮|手续费|退货.{0,4}(?:运费|快递费?|邮费)|发.{0,3}红包|给(?!我|了我).{1,8}(?:红包|转|发)|借给(?!了?我)|还给(?!了?我)|转(?:账|钱)?给(?!了?我)")
    private val CLEARLY_IN = Regex("给了?我(?!买|带|点|做|送|们)|(?:转|还|发)(?:账|钱)?(?:给|到)?了?我|到账|进账|退(?:款|了|回|还|我|给我|掉|押金|钱|费)|退货(?:成功|到账|退回|入账)|中了\\s*\\d|卖了|卖掉|卖出|赚|打(?:钱|款)?(?:过)?来(?!了?(?:电话|视频|语音))")
    private val SOLD = Regex("(?<!外)卖(?!家|方|场|[^，。]{0,6}的(?:人|阿姨|大妈|大爷|大叔|老板|收了))[^，。]{0,12}收了(?!我)")
    private val SPENDING = Regex("花了|花费|付了|支付(?!宝)|买|交了|交(?:学费|房租)|支出|消费|充值|请客")
    private val USUALLY_IN = Regex("收入|收到|工资|奖学金|奖金|报销|红包|稿费|兼职|家教|生活费|收益|利息|压岁钱|补贴|中奖")

    fun inferFlow(text: String): CategoryFlow? {
        if (CLEARLY_OUT.containsMatchIn(text)) return CategoryFlow.EXPENSE
        if (Regex("花了|付了").containsMatchIn(text)) return CategoryFlow.EXPENSE
        if (CLEARLY_IN.containsMatchIn(text) || SOLD.containsMatchIn(text)) return CategoryFlow.INCOME
        if (SPENDING.containsMatchIn(text)) return CategoryFlow.EXPENSE
        if (USUALLY_IN.containsMatchIn(text)) return CategoryFlow.INCOME
        if (Regex("付款|花掉|开销|开支|用了|用掉|[花付]\\s*[¥\\d零一二两三四五六七八九十百千万]").containsMatchIn(text)) {
            return CategoryFlow.EXPENSE
        }
        return null
    }

    private val MOVE = Regex("转|提现|存|取|充|划|还")
    private val REPAY = Regex("(?:信用卡|花呗).*还|还.*(?:信用卡|花呗)")
    private val PERSON = Regex("[妈爸爷奶姐哥弟妹]|同学|朋友|室友|同事|老师|公司|老板|[他她]")

    fun readTransfer(text: String, accounts: List<String>? = null): TransferMatch? {
        val accs = accounts ?: AccountParser.DEFAULT_ACCOUNTS
        if (Regex("给了?我|转(?:账|钱)?了?我").containsMatchIn(text) || (PERSON.containsMatchIn(text) && Regex("到我").containsMatchIn(text))) {
            return null
        }
        val mentioned = AccountParser.findAccounts(text, accs)
        val names = mentioned.map { it.name }.distinct()
        fun other(name: String): String? =
            listOf("银行卡", "微信", "支付宝", "现金").firstOrNull { it != name && it in accs } ?: accs.firstOrNull { it != name }
        fun build(from: String?, to: String?, sure: Boolean): TransferMatch? =
            if (from != null && to != null && from != to) TransferMatch(from, to, sure) else null

        if (REPAY.containsMatchIn(text)) {
            val credit = mentioned.firstOrNull { Regex("信用卡|花呗").containsMatchIn(it.word) }?.name ?: return null
            val from = names.firstOrNull { it != credit }
            return build(from ?: other(credit), credit, from != null)
        }
        if (names.size >= 2 && MOVE.containsMatchIn(text)) {
            val target = mentioned.firstOrNull { Regex("(?:到|进|入|给|往|至)\\s*(?:我的?)?$").containsMatchIn(text.substring(0, it.index)) }
            val source = mentioned.firstOrNull { it.name != target?.name && Regex("(?:从|把|由|用)\\s*(?:我的?)?$").containsMatchIn(text.substring(0, it.index)) }
            val from = source?.name ?: names.firstOrNull { it != target?.name }
            return build(from, target?.name ?: names.firstOrNull { it != from }, true)
        }
        if (Regex("提现").containsMatchIn(text)) {
            val target = mentioned.firstOrNull { Regex("(?:到|进|入)\\s*(?:我的?)?$").containsMatchIn(text.substring(0, it.index)) }?.name
            val from = names.firstOrNull { it != target } ?: listOf("微信", "支付宝").firstOrNull { it in accs && it != target }
            return build(from, target ?: "银行卡", names.isNotEmpty())
        }
        if (Regex("取现|取.{0,4}现金|取钱").containsMatchIn(text) && "现金" in accs) {
            return build(names.firstOrNull { it != "现金" } ?: other("现金"), "现金", true)
        }
        if (names.size == 1 && Regex("[转存](?:到|入|进)").containsMatchIn(text) && !USUALLY_IN.containsMatchIn(text)) {
            return build(other(names[0]), names[0], false)
        }
        return null
    }
}

object CategoryParser {
    const val CHECK_INCOME = "按分类推测为收入，请核对收支方向"

    private val BUILTIN_IDS = setOf(
        "cat-food", "cat-social", "cat-digital", "cat-learning", "cat-transport",
        "cat-housing", "cat-fun", "cat-other", "cat-living", "cat-income",
        "cat-other-income", "cat-transfer", "cat-refund", "cat-red-packet",
    )

    private val EXPENSE: List<Pair<String, Regex>> = listOf(
        "其他" to Regex("药|医院|看病|挂号|体检|理发|剪头|年费|手续费"),
        "居住" to Regex("房租|水电|电费|水费|燃气|话费|流量|校园网|宽带|网费|宿舍费|物业"),
        "社交聚餐" to Regex("聚餐|聚会|团建|生日|礼物|送了?(?:他|她)|份子|随礼|红包|请.{0,6}(?:吃|喝|饭|奶茶|咖啡)|(?:朋友(?!圈)|同学|室友|社团|同事|家人).*(?:吃|喝|饭|火锅|烧烤|烤肉|砂锅|奶茶|咖啡)"),
        "交通出行" to Regex("打车|拼车|滴滴|出租车|网约车|顺风车|地铁|公交|火车|高铁|动车|机票|飞机|单车|车票|船票|车费|路费|停车|加油站|油费|交通"),
        "娱乐" to Regex("电影|游戏|演唱会|音乐节|ktv|唱歌|唱k|门票|会员|桌游|剧本杀|健身|游泳|景区|旅游|娱乐", RegexOption.IGNORE_CASE),
        "日用数码" to Regex("书包|书架|书桌|台灯|手机|耳机|电脑|键盘|鼠标|充电|数据线|平板|iphone|ipad|数码|洗衣|洗发|沐浴|牙膏|牙刷|纸巾|卫生纸|毛巾|日用|衣服|裤子|鞋|袜|外套|雨伞|护肤|口红", RegexOption.IGNORE_CASE),
        "餐饮" to Regex("餐|饭|下午茶|吃|喝|菜|面包|面条|拉面|泡面|炒面|米线|粉丝|螺蛳粉|水果|苹果|香蕉|西瓜|草莓|葡萄|橘子|橙子|樱桃|芒果|蓝莓|牛奶|酸奶|豆浆|包子|饺子|零食|奶茶|咖啡|火锅|烧烤|烤肉|砂锅|外卖|蛋糕|饼|饮料|矿泉水|食堂|夜宵|宵夜|早点(?!睡|起|回|休)|炸鸡|汉堡|麦当劳|肯德基|kfc|瑞幸|星巴克|蜜雪|粥|寿司|小吃|零嘴|伙食", RegexOption.IGNORE_CASE),
        "学习成长" to Regex("书|课|学费|文具|铅笔|中性笔|钢笔|笔芯|笔记|本子|打印|复印|考试|报名费|教材|资料|四六级|培训|学习|论文"),
        "日用数码" to Regex("超市|淘宝|京东|拼多多|快递|购物"),
    )

    private val INCOME: List<Pair<String, Regex>> = listOf(
        "生活费" to Regex("生活费"),
        "奖学金" to Regex("奖学金"),
        "报销" to Regex("报销"),
        "退款" to Regex("退款|退了|退回|退还|退我|退给我|退掉|退货|退押金|退钱|退费"),
        "红包" to Regex("红包|压岁钱"),
        "工资" to Regex("工资|薪|兼职|家教|实习"),
    )

    private val INCOME_NAMES = (INCOME.map { it.first } + "其他收入").toSet()
    val CATEGORY_NAMES = (EXPENSE.map { it.first } + INCOME_NAMES).distinct()
    private val ACTION_CHARS = "花买卖付收用赚交充还存取转借".toSet()

    private fun mentions(text: String, name: String): Boolean {
        if (name.length != 1) return name.isNotEmpty() && text.contains(name)
        if (name[0] in ACTION_CHARS) return false
        val words = text.replace(
            Regex("花了|花费|花掉|付了|用了|一共|总共|合计|总计|多少|有?几笔|支出|收入|的|[零一二两三四五六七八九十百千万]+(?=[元块毛角])"),
            " ",
        )
        return words.split(Regex("[\\s\\p{P}\\d¥￥元块毛角]+")).any { it == name }
    }

    fun customCategory(
        text: String,
        flow: CategoryFlow?,
        context: NLPContext,
        history: Boolean = false,
    ): Pair<CategoryFlow, String>? {
        val rows = context.categoryRows ?: return null
        val custom = rows.filter { row ->
            (history || !row.isDeleted) && (flow == null || row.flow == flow) && row.id !in BUILTIN_IDS && mentions(text, row.name.trim())
        }.maxByOrNull { it.name.trim().length } ?: return null
        val name = custom.name.trim()
        val builtins = rows.filter { (history || !it.isDeleted) && it.flow == custom.flow && it.id in BUILTIN_IDS }
        if (builtins.any { row ->
                val full = row.name.trim()
                full !in setOf("其他", "其他收入", "内部转账") && full.length > name.length && text.contains(full)
            }
        ) return null
        val rules = if (custom.flow == CategoryFlow.INCOME) INCOME else EXPENSE
        for ((cat, pattern) in rules) {
            if (builtins.none { it.name.trim() == cat }) continue
            for (m in pattern.findAll(text)) {
                if (m.value.length > name.length) return null
            }
        }
        return custom.flow to name
    }

    fun matchCategory(
        text: String,
        type: CategoryFlow,
        context: NLPContext,
        history: Boolean = false,
    ): String? {
        val known = context.categoryRows
            ?.filter { (history || !it.isDeleted) && it.flow == type && it.id in BUILTIN_IDS }
            ?.map { it.name.trim() }
            ?: context.categories
            ?: CATEGORY_NAMES
        val own = known.firstOrNull { name ->
            name !in setOf("其他", "其他收入", "内部转账") && (name in INCOME_NAMES) == (type == CategoryFlow.INCOME) && text.contains(name)
        }
        if (own != null) return own
        val rules = if (type == CategoryFlow.INCOME) INCOME else EXPENSE
        val found = rules.firstOrNull { (_, words) -> words.containsMatchIn(text) }?.first
        return if (found != null && found in known) found else null
    }
}
