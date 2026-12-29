plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.android.library) apply false
    alias(libs.plugins.kotlin.android) apply false
    alias(libs.plugins.kotlin.jvm) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
    alias(libs.plugins.ksp) apply false
}

// Windows 中文目录（如 D:\codex\每日记录网站）会导致 Gradle Test Worker 反射加载 classpath 失败；
// 当仓库路径含非 ASCII 字符且处于 Windows 环境时，将测试与构建中间产物重定向至 ASCII 临时根目录（Linux CI 不受影响）。
val isWindowsNonAscii = System.getProperty("os.name").startsWith("Windows", ignoreCase = true) &&
    rootDir.absolutePath.any { it.code > 127 }
if (isWindowsNonAscii) {
    val driveRoot = rootDir.toPath().root?.toFile() ?: java.io.File(System.getProperty("user.home"))
    val asciiBuildRoot = java.io.File(driveRoot, "rishi-android-build")
    allprojects {
        layout.buildDirectory.set(java.io.File(asciiBuildRoot, path.replace(":", "_").ifEmpty { "root" }))
    }
}

subprojects {
    tasks.withType<Test>().configureEach {
        systemProperty("rishi.repo.root", rootDir.parentFile.absolutePath)
    }
}
