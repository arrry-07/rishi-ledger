# Kotlinx Serialization
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class dev.rishi.ledger.**$$serializer { *; }
-keepclassmembers class dev.rishi.ledger.** {
    *** Companion;
}
-keepclasseswithmembers class dev.rishi.ledger.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# Room & Glance
-keep class * extends androidx.room.RoomDatabase
-keep class dev.rishi.ledger.widget.** { *; }
-dontwarn okio.**
-dontwarn okhttp3.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
-dontwarn org.bouncycastle.**
