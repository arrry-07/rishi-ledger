package dev.rishi.ledger.core.parser

import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.CategoryFlow
import dev.rishi.ledger.core.model.DateUtils
import dev.rishi.ledger.core.model.FlowType
import dev.rishi.ledger.core.model.ProtocolConstants
import java.text.Normalizer
import java.time.ZoneId
import java.util.Locale

data class PaymentPlatform(val id: String, val name: String)

data class PaymentNotificationInput(
    val key: String,
    val packageName: String,
    val title: String,
    val text: String,
    val postedAt: Long,
)

data class ParsedPaymentNotification(
    val type: FlowType,
    val amountCents: Long,
    val platform: String,
    val accountName: String,
    val merchant: String,
    val categoryName: String,
    val date: String,
    val time: String,
    val fingerprint: String,
    val rawSummary: String,
    val confidence: String,
)

/**
 * 与 src/domain/autoBookkeeping/notificationParser.ts 字节级一致的 11 应用消费通知解析与 FNV-1a 指纹。
 */
object PaymentNotificationParser {
    val PAYMENT_PLATFORMS: Map<String, PaymentPlatform> = linkedMapOf(
        "com.tencent.mm" to PaymentPlatform("wechat", "微信"),
        "com.eg.android.AlipayGphone" to PaymentPlatform("alipay", "支付宝"),
        "com.unionpay" to PaymentPlatform("unionpay", "云闪付"),
        "cmb.pb" to PaymentPlatform("cmb", "招商银行"),
        "com.icbc" to PaymentPlatform("icbc", "工商银行"),
        "com.chinamworld.bocmbci" to PaymentPlatform("boc", "中国银行"),
        "com.chinamworld.main" to PaymentPlatform("ccb", "建设银行"),
        "com.android.bankabc" to PaymentPlatform("abc", "农业银行"),
        "com.bankcomm.Bankcomm" to PaymentPlatform("bocom", "交通银行"),
        "com.pingan.paces.ccms" to PaymentPlatform("pingan", "平安银行"),
        "com.ecitic.bank.mobile" to PaymentPlatform("citic", "中信银行"),
    )

    private val WECHAT_TITLE = Regex("^(?:微信支付|微信收款助手|微信收款商业版|微信转账|微信红包|微信支付收款助手)(?:\\s*[：:·-]?\\s*(?:支付成功|支付通知|交易提醒|收款通知|收款到账|退款通知|退款到账|到账通知|扣费成功|零钱明细|红包到账))?$")
    private val ALIPAY_TITLE = Regex("^(?:支付宝|支付宝收款|花呗|余额宝|支付宝收款助手)(?:\\s*[：:·-]?\\s*(?:交易提醒|支付成功|支付通知|收款通知|收款到账|到账通知|退款通知|退款到账|付款成功|扣款通知|扣款成功))?$|^(?:收钱到账通知|支付宝自动扣款)$")
    private val IRRELEVANT = Regex(
        "验证码|校验码|动态口令|优惠券|满\\d+减|限时抢|领红包|物流|正在派送|已签收|余额不足|(?:支付|付款|收款|交易|扣款|退款|转账|消费|入账|授权)(?:已)?(?:失败|取消|未成功)|未(?:支付|付款|到账)|待(?:支付|付款|领取|确认|到账)|请(?:支付|付款|领取|确认收款)|退款(?:申请|处理中|待入账)|(?:账单|还款)(?:提醒|已出)|美元|港币|欧元|日元|HKD|USD|EUR|JPY",
        RegexOption.IGNORE_CASE,
    )
    private val REFUND = Regex("退款(?:到账|成功|金额|入账|(?=\\s*[:：¥\\d]))|已退款|退回|退还|冲正")
    private val INCOME = Regex("(?:收款|收钱)(?:成功|到账|金额|(?=\\s*[:：¥\\d]))|已收款|到账金额|收入(?:金额)?|转入|入账|贷记|红包到账|收到(?:(?:一笔|一份)?(?:转账|红包|款项)|[^\\n，。；]{1,20}的(?:转账|红包|付款)|(?=\\s*[¥\\d]))")
    private val EXPENSE = Regex("(?:自动|免密|代)?扣(?:款|费)(?:成功|金额)?|(?:支出|消费|付款|支付)(?:成功|金额)?(?!方式|提醒|账户|账号|方|人(?!民币)|码)|转出|借记|实付|已向.{1,40}付款")
    private val WALLET_NAME = Regex("^(?:微信支付收款助手|微信收款商业版|微信收款助手|微信支付|微信转账|微信红包|支付宝收款助手|支付宝)")
    private val NON_LOCAL_ACTION = Regex("无理由(?:退回|退款|退还)|(?:商家|商户|对方|收款[方人])\\s*(?:账户)?\\s*(?:已(?:经)?)?\\s*(?:收款|收到款项|入账|到账)(?:成功|金额)?")
    private val MONEY = Regex("(?<![\\d.])(?:(?:([+−-])\\s*)?(?:¥|RMB|CNY|人民币)\\s*([+−-]?\\s*\\d+(?:\\.\\d{1,2})?)(?![\\d.]|[,，]\\d)(?:\\s*元)?|([+−-]?\\s*\\d+(?:\\.\\d{1,2})?)\\s*元)", RegexOption.IGNORE_CASE)
    private val BALANCE = Regex("(?:可用(?:余额|额度)|余额|原(?:订单|交易|支付|付款|消费)金额|订单原价|优惠金额)\\s*(?:为|是)?\\s*[:：]?\\s*$")
    private val AMOUNT_LABEL = Regex("(?:(?:退款|收款|实收|收钱|实付|支付|付款|消费|扣款|到账|入账|收入|支出|转入|转出|交易)金额|实收|实付)\\s*[:：为]?\\s*$")
    private val MERCHANT_DATE_TIME = Regex("(?:\\d{4}\\s*[-/.]\\s*\\d{1,2}\\s*[-/.]\\s*\\d{1,2}|\\d{1,2}\\s*[-/]\\s*\\d{1,2}|(?:\\d{4}\\s*年\\s*)?\\d{1,2}\\s*月\\s*\\d{1,2}\\s*[日号])(?:\\s*T(?=\\d))?|\\d{1,2}:\\d{2}(?::\\d{2}(?:\\.\\d+)?)?(?:Z|[+-]\\d{2}:?\\d{2})?|\\d{1,2}\\s*(?:点|时)\\s*(?:\\d{1,2}\\s*分)?(?:\\s*\\d{1,2}\\s*秒)?", RegexOption.IGNORE_CASE)
    private const val HAN_NUMBER = "[零〇一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]+"
    private val MERCHANT_HAN_VALUES = Regex(
        "(?:${HAN_NUMBER}年)?${HAN_NUMBER}月${HAN_NUMBER}[日号]|${HAN_NUMBER}[点时](?:半|${HAN_NUMBER}分)?(?:${HAN_NUMBER}秒)?|${HAN_NUMBER}[元圆块](?:${HAN_NUMBER}[角毛])?(?:${HAN_NUMBER}分)?"
    )

    private fun merchantFrom(text: String): String {
        val label = Regex("(?:交易对方|收款方|付款方|商户(?:名称)?|商家|店铺|商品(?:名称|说明)?|收款人|付款人)\\s*[:：]\\s*([^\\n，,。；;]{1,70})").find(text)
        val phrase = Regex("向\\s*([^\\n，,。；;]{1,40}?)\\s*(?:付款|支付)|在\\s*([^\\n，,。；;向]{1,40}?)\\s*(?:付款|支付|消费)|收到\\s*([^\\n，,。；;]{1,40}?)(?:的)?(?:转账|红包|付款)").find(text)
        val raw = label?.groupValues?.get(1)
            ?: phrase?.groupValues?.get(1)?.takeIf { it.isNotEmpty() }
            ?: phrase?.groupValues?.get(2)?.takeIf { it.isNotEmpty() }
            ?: phrase?.groupValues?.get(3)?.takeIf { it.isNotEmpty() }
            ?: ""
        return raw
            .replace(MERCHANT_DATE_TIME, "")
            .replace(MERCHANT_HAN_VALUES, "")
            .replace(MONEY, "")
            .replace(Regex("(?:[\\p{L}\\d._%+-]+@[\\p{L}\\d.-]+\\.[A-Za-z]{2,}|\\d[\\d -]{4,}\\d|\\*{2,}\\d*)"), "")
            .replace(Regex("\\s*(?:订单号|交易单号|流水号|卡号|尾号|交易时间|付款方式|金额|实付|共计|[¥])[^\\n]*$"), "")
            .trim()
            .take(48)
    }

    private data class AmountResolution(val kind: String, val distance: Int, val cents: Long, val explicit: Boolean)

    private fun paymentAmount(text: String): AmountResolution? {
        val amounts = MONEY.findAll(text).toList()
        val minus = Regex("^[−-]")
        if (amounts.any { m ->
                val curSign = m.groupValues[1]
                val rawAmt = (m.groupValues[2].ifEmpty { m.groupValues[3] }).trim()
                minus.containsMatchIn(curSign) || minus.containsMatchIn(rawAmt)
            }
        ) return null

        data class Act(val kind: String, val start: Int, val end: Int)
        val actions = listOf("refund" to REFUND, "income" to INCOME, "expense" to EXPENSE).flatMap { (kind, re) ->
            re.findAll(text).map { Act(kind, it.range.first, it.range.last + 1) }.toList()
        }

        val payments = amounts.mapNotNull { m ->
            val idx = m.range.first
            val prefix = text.substring(maxOf(0, idx - 22), idx)
            if (BALANCE.containsMatchIn(prefix)) return@mapNotNull null
            val numStr = (m.groupValues[2].ifEmpty { m.groupValues[3] }).trim().replace(Regex("^\\+\\s*"), "")
            val parts = numStr.split(".")
            val yuan = parts[0].toLongOrNull() ?: return@mapNotNull null
            val frac = parts.getOrElse(1) { "" }.padEnd(2, '0').take(2).toLongOrNull() ?: return@mapNotNull null
            val cents = yuan * 100L + frac
            if (!ProtocolConstants.isSafeJsInt(cents) || cents <= 0L) return@mapNotNull null
            val amountEnd = m.range.last + 1
            val nearby = actions.mapNotNull { act ->
                val after = act.start >= amountEnd
                val gap = if (after) text.substring(amountEnd, act.start) else text.substring(act.end, idx)
                if (gap.length > 30 || Regex("[。；;!?]").containsMatchIn(gap)) return@mapNotNull null
                val dist = gap.trim().length + (if (after) 4 else 0) + (if (Regex("[,，\\n]").containsMatchIn(gap)) 16 else 0)
                act.kind to dist
            }.sortedBy { it.second }
            val chosen = nearby.firstOrNull() ?: return@mapNotNull null
            AmountResolution(chosen.first, chosen.second, cents, AMOUNT_LABEL.containsMatchIn(prefix))
        }

        return payments.firstOrNull { it.kind == "refund" && it.distance < 16 }
            ?: payments.sortedWith(compareByDescending<AmountResolution> { it.explicit }.thenBy { it.distance }).firstOrNull()
    }

    /** 32-bit FNV-1a over NFKC lowercase letters+digits, matching notificationParser.ts:78-85 byte-for-byte. */
    fun merchantHash(merchant: String): String {
        val normalized = Normalizer.normalize(merchant, Normalizer.Form.NFKC)
            .lowercase(Locale.ROOT)
            .replace(Regex("[^\\p{L}\\p{N}]"), "")
        var hash = 2166136261u.toInt()
        for (ch in normalized) {
            hash = (hash xor ch.code) * 16777619
        }
        return hash.toUInt().toString(16).padStart(8, '0')
    }

    fun parse(
        item: PaymentNotificationInput,
        categoryRows: List<Category>,
        ignoreKeywords: List<String> = emptyList(),
        zoneId: ZoneId = ZoneId.systemDefault(),
    ): ParsedPaymentNotification? {
        val platform = PAYMENT_PLATFORMS[item.packageName] ?: return null
        if (item.postedAt <= 0L) return null
        val title = AmountParser.normalizeText(Normalizer.normalize(item.title, Normalizer.Form.NFKC))
        val body = AmountParser.normalizeText(Normalizer.normalize(item.text, Normalizer.Form.NFKC))
        val text = "$title\n$body"
        if (body.isEmpty() || IRRELEVANT.containsMatchIn(text)) return null
        if (ignoreKeywords.any { word ->
                val kw = AmountParser.normalizeText(Normalizer.normalize(word, Normalizer.Form.NFKC))
                kw.isNotEmpty() && text.contains(kw)
            }
        ) return null
        if ((platform.id == "wechat" && !WECHAT_TITLE.matches(title)) || (platform.id == "alipay" && !ALIPAY_TITLE.matches(title))) {
            return null
        }

        val transactionText = ("${title.replace(WALLET_NAME, "")}\n$body").replace(NON_LOCAL_ACTION) { " ".repeat(it.value.length) }
        val amount = paymentAmount(transactionText) ?: return null
        val refund = amount.kind == "refund"
        val flow = if (amount.kind == "expense") FlowType.EXPENSE else FlowType.INCOME
        val catFlow = if (flow == FlowType.INCOME) CategoryFlow.INCOME else CategoryFlow.EXPENSE
        val merchant = merchantFrom(body)
        val accountName = when (platform.id) {
            "wechat" -> Regex("零钱通|零钱").find(body)?.value ?: platform.name
            "alipay" -> Regex("花呗|余额宝").find(body)?.value ?: platform.name
            else -> platform.name
        }
        val catText = listOf(
            merchant,
            if (refund) "退款" else if (Regex("红包").containsMatchIn(text)) "红包" else "",
            Regex("工资|奖学金|生活费|报销").find(body)?.value ?: "",
        ).joinToString(" ")
        val activeCats = categoryRows.filter { !it.isDeleted && it.flow == catFlow }
        val fallback = if (flow == FlowType.INCOME) "其他收入" else "其他"
        val catName = CategoryParser.customCategory(catText, catFlow, NLPContext(categoryRows = activeCats))?.second
            ?: CategoryParser.matchCategory(catText, catFlow, NLPContext(categories = activeCats.map { it.name.trim() }))
            ?: if (activeCats.any { it.name.trim() == fallback }) fallback else ""

        val date = DateUtils.epochMsToLocalDate(item.postedAt, zoneId)
        val time = DateUtils.epochMsToLocalTimeHm(item.postedAt, zoneId)
        val fingerprint = listOf("auto_notify", platform.id, flow.wireName(), amount.cents.toString(), date, time, merchantHash(merchant)).joinToString("|")
        val rawSummary = listOf(
            platform.name,
            if (refund) "退款" else if (flow == FlowType.INCOME) "收款" else "付款",
            merchant,
        ).filter { it.isNotEmpty() }.joinToString(" · ")

        return ParsedPaymentNotification(
            type = flow,
            amountCents = amount.cents,
            platform = platform.id,
            accountName = accountName,
            merchant = merchant,
            categoryName = catName,
            date = date,
            time = time,
            fingerprint = fingerprint,
            rawSummary = rawSummary,
            confidence = if (amount.explicit || merchant.isNotEmpty()) "high" else "medium",
        )
    }
}
