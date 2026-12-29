pluginManagement {
    repositories {
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "rishi-ledger-android"

include(
    ":app",
    ":core:model",
    ":core:designsystem",
    ":core:database",
    ":core:crypto-sync",
    ":core:parser",
    ":core:native-sys",
    ":feature:today",
    ":feature:quickadd",
    ":feature:ledger",
    ":feature:insights",
    ":feature:review",
    ":feature:settings",
    ":widget",
)
