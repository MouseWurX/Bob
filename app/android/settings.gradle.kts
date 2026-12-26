// Bob for Android. The phone brain is llama.cpp (built from source by app/src/main/cpp/CMakeLists.txt),
// Lamplight's llama.cpp, fetched at the exact commit in lamplight.pin by tools/fetch-engine.sh (GitHub does this on every build).
pluginManagement {
    repositories {
        google()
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

rootProject.name = "Bob"
include(":app")

if (!file("third_party/lamplight/llama.cpp/CMakeLists.txt").isFile) {
    throw GradleException("The phone brain's engine (Lamplight) isn't here yet. Run tools/fetch-engine.sh (or tools/fetch-engine.ps1 on Windows) once, then build again.")
}
