plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "dev.rishi.ledger.feature.settings"
    compileSdk = 36
    defaultConfig { minSdk = 26 }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
    kotlinOptions { jvmTarget = "21" }
    buildFeatures { compose = true }
}

dependencies {
    api(project(":core:model"))
    api(project(":core:designsystem"))
    api(project(":core:database"))
    api(project(":core:crypto-sync"))
    api(project(":core:parser"))
    api(project(":core:native-sys"))
    api(libs.androidx.activity.compose)
    testImplementation(libs.junit4)
}
