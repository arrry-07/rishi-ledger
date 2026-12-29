plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.android)
}

android {
    namespace = "dev.rishi.ledger.core.nativesys"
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
}

dependencies {
    api(project(":core:model"))
    api(project(":core:parser"))
    api(libs.androidx.core.ktx)
    api(libs.androidx.biometric)
    api(libs.okhttp)
    api(libs.kotlinx.coroutines.android)
    testImplementation(libs.junit4)
}
