plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

abstract class CopyFontLicensesTask : org.gradle.api.DefaultTask() {
    @get:org.gradle.api.tasks.InputFile
    @get:org.gradle.api.tasks.PathSensitive(org.gradle.api.tasks.PathSensitivity.NAME_ONLY)
    abstract val harmonyLicenseFile: org.gradle.api.file.RegularFileProperty

    @get:org.gradle.api.tasks.InputFile
    @get:org.gradle.api.tasks.PathSensitive(org.gradle.api.tasks.PathSensitivity.NAME_ONLY)
    abstract val interLicenseFile: org.gradle.api.file.RegularFileProperty

    @get:org.gradle.api.tasks.OutputDirectory
    abstract val outputDir: org.gradle.api.file.DirectoryProperty

    @org.gradle.api.tasks.TaskAction
    fun copyLicenses() {
        val targetDir = outputDir.get().dir("licenses").asFile
        targetDir.mkdirs()
        listOf(harmonyLicenseFile.get().asFile, interLicenseFile.get().asFile).forEach { src ->
            if (!src.isFile) {
                throw org.gradle.api.GradleException("缺少字体许可文件: ${src.absolutePath}")
            }
            if (src.readBytes().contains(0.toByte())) {
                throw org.gradle.api.GradleException("字体许可文件包含非法 NUL 字节: ${src.name}")
            }
            src.copyTo(targetDir.resolve(src.name), overwrite = true)
        }
    }
}

android {
    namespace = "dev.rishi.ledger.core.designsystem"
    compileSdk = 36

    defaultConfig {
        minSdk = 26
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
    kotlinOptions {
        jvmTarget = "21"
    }
    buildFeatures {
        compose = true
    }
}

androidComponents {
    onVariants { variant ->
        val taskName = "copyFontLicensesFor${variant.name.replaceFirstChar { it.uppercaseChar() }}"
        val copyTask = tasks.register<CopyFontLicensesTask>(taskName) {
            harmonyLicenseFile.set(layout.projectDirectory.file("LICENSE-HarmonyOS-Sans.txt"))
            interLicenseFile.set(layout.projectDirectory.file("LICENSE-Inter-OFL.txt"))
        }
        variant.sources.assets?.addGeneratedSourceDirectory(copyTask, CopyFontLicensesTask::outputDir)
    }
}

dependencies {
    api(project(":core:model"))
    api(libs.androidx.core.ktx)
    api(platform(libs.androidx.compose.bom))
    api(libs.androidx.compose.ui)
    api(libs.androidx.compose.ui.graphics)
    api(libs.androidx.compose.foundation)
    api(libs.androidx.compose.material3)
    api(libs.androidx.compose.animation)
    api(libs.androidx.compose.ui.tooling.preview)
    debugImplementation(libs.androidx.compose.ui.tooling)
    testImplementation(libs.junit4)
}
