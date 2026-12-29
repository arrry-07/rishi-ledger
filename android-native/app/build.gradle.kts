import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

val versionPropsFile = rootProject.file("version.properties")
val versionProps = Properties().apply {
    if (versionPropsFile.exists()) {
        versionPropsFile.inputStream().use { load(it) }
    }
}

val vMajor = versionProps.getProperty("versionMajor", "1").toInt()
val vMinor = versionProps.getProperty("versionMinor", "0").toInt()
val vPatch = versionProps.getProperty("versionPatch", "0").toInt()
val vPreTag = versionProps.getProperty("prereleaseTag", "").trim()
val vPreSeq = versionProps.getProperty("prereleaseSeq", "99").toInt()

val computedVersionName = System.getenv("RISHI_VERSION_NAME")?.takeIf { it.isNotBlank() }
    ?: if (vPreTag.isNotEmpty()) "$vMajor.$vMinor.$vPatch-$vPreTag" else "$vMajor.$vMinor.$vPatch"
val computedVersionCode = System.getenv("RISHI_VERSION_CODE")?.toIntOrNull()
    ?: (vMajor * 1_000_000 + vMinor * 10_000 + vPatch * 100 + vPreSeq)

val defaultApiOrigin = (System.getenv("RISHI_API_ORIGIN") ?: "https://rishi-ledger.hjbc59897.workers.dev").trim()

val keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")?.takeIf { it.isNotBlank() }
val keystorePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
val keystoreAlias = System.getenv("ANDROID_KEY_ALIAS")
val keystoreKeyPassword = System.getenv("ANDROID_KEY_PASSWORD")
val hasReleaseSigning = keystorePath != null && file(keystorePath).exists() &&
    !keystorePassword.isNullOrEmpty() && !keystoreAlias.isNullOrEmpty() && !keystoreKeyPassword.isNullOrEmpty()
val requireReleaseSigning = System.getenv("RISHI_REQUIRE_RELEASE_SIGNING") == "true"

if (requireReleaseSigning && !hasReleaseSigning) {
    throw GradleException("RISHI_REQUIRE_RELEASE_SIGNING=true 但缺少有效的 ANDROID_KEYSTORE_* 签名配置")
}

android {
    namespace = "dev.rishi.ledger.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "dev.rishi.ledger"
        minSdk = 26
        targetSdk = 36
        versionCode = computedVersionCode
        versionName = computedVersionName

        buildConfigField("String", "DEFAULT_API_ORIGIN", "\"$defaultApiOrigin\"")
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    flavorDimensions += "channel"
    productFlavors {
        create("next") {
            dimension = "channel"
            applicationIdSuffix = ".next"
            buildConfigField("String", "CHANNEL_LABEL", "\"日拾 Next\"")
        }
        create("prod") {
            dimension = "channel"
            buildConfigField("String", "CHANNEL_LABEL", "\"日拾 正式版\"")
        }
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(keystorePath!!)
                storePassword = keystorePassword
                keyAlias = keystoreAlias
                keyPassword = keystoreKeyPassword
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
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
        buildConfig = true
    }
    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
    lint {
        abortOnError = true
        warningsAsErrors = false
        disable += listOf("GradleDependency", "AndroidGradlePluginVersion")
    }
}

dependencies {
    implementation(project(":core:model"))
    implementation(project(":core:designsystem"))
    implementation(project(":core:database"))
    implementation(project(":core:crypto-sync"))
    implementation(project(":core:parser"))
    implementation(project(":core:native-sys"))
    implementation(project(":feature:today"))
    implementation(project(":feature:quickadd"))
    implementation(project(":feature:ledger"))
    implementation(project(":feature:insights"))
    implementation(project(":feature:review"))
    implementation(project(":feature:settings"))
    implementation(project(":widget"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.core.splashscreen)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.profileinstaller)
    implementation(libs.google.material)

    testImplementation(libs.junit4)
}
