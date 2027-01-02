package dev.rishi.ledger.feature.settings

import dev.rishi.ledger.core.model.Category
import dev.rishi.ledger.core.model.CategoryFlow
import dev.rishi.ledger.core.model.Money
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SettingsBudgetLogicTest {

    @Test
    fun filterBudgetExpenseCategories_excludesOnlyCatTransferAndKeepsCustomTransferId() {
        val categories = listOf(
            Category(id = "cat-food", name = "餐饮", flow = CategoryFlow.EXPENSE, icon = "food", colorToken = "food", sortOrder = 0, updatedAt = 1L),
            Category(id = "cat-transfer", name = "内部转账", flow = CategoryFlow.EXPENSE, icon = "transfer", colorToken = "other", sortOrder = 1, updatedAt = 1L),
            Category(id = "transfer", name = "交通换乘", flow = CategoryFlow.EXPENSE, icon = "move", colorToken = "move", sortOrder = 2, updatedAt = 1L),
            Category(id = "cat-income", name = "工资", flow = CategoryFlow.INCOME, icon = "income", colorToken = "learn", sortOrder = 3, updatedAt = 1L),
            Category(id = "cat-deleted", name = "已删", flow = CategoryFlow.EXPENSE, icon = "other", colorToken = "other", sortOrder = 4, updatedAt = 1L, deletedAt = 10L),
        )
        val filteredIds = filterBudgetExpenseCategories(categories).map { it.id }

        assertEquals(listOf("cat-food", "transfer"), filteredIds)
        assertFalse(filteredIds.contains("cat-transfer"))
    }

    @Test
    fun resolveCategoryBudgetSave_normalizesEquivalentInputsToClearDirtyState() {
        // 反例 1：已存 100 元（savedText = "100"）时输入 "100.00" 并保存，归一后与 savedText 一致
        val saved100 = Money.formatEditableYuan(10_000L)
        val plan100 = resolveCategoryBudgetSave(" 100.00 ") as CategoryBudgetSavePlan.Valid
        assertEquals(10_000L, plan100.cents)
        assertEquals(saved100, plan100.normalizedInput)
        assertFalse(plan100.normalizedInput.trim() != saved100.trim())

        // 反例 2：原本无限额（savedText = ""）时输入 "0" 或 "0.00" 并保存，归一为空串
        val planZero = resolveCategoryBudgetSave("0") as CategoryBudgetSavePlan.Valid
        assertNull(planZero.cents)
        assertEquals("", planZero.normalizedInput)

        val planZeroDec = resolveCategoryBudgetSave("0.00") as CategoryBudgetSavePlan.Valid
        assertNull(planZeroDec.cents)
        assertEquals("", planZeroDec.normalizedInput)

        // 空串同样清为无限额
        val planEmpty = resolveCategoryBudgetSave("   ") as CategoryBudgetSavePlan.Valid
        assertNull(planEmpty.cents)
        assertEquals("", planEmpty.normalizedInput)

        // 非法输入返回 Invalid，不改动原值
        assertTrue(resolveCategoryBudgetSave("abc") is CategoryBudgetSavePlan.Invalid)
        assertTrue(resolveCategoryBudgetSave("-10") is CategoryBudgetSavePlan.Invalid)
    }

    @Test
    fun sanitizeLicenseText_stripsNullBytesAndOuterWhitespace() {
        val cleaned = sanitizeLicenseText("  HarmonyOS License\r\n\u0000\u0000\u0000  ")
        assertEquals("HarmonyOS License", cleaned)
        assertFalse(cleaned.contains('\u0000'))
    }
}
