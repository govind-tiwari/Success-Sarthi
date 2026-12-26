# Preserve kotlinx.serialization metadata & generated serializers
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.successsarthi.app.**$$serializer { *; }
-keepclassmembers class com.successsarthi.app.** {
    *** Companion;
}
-keepclasseswithmembers class com.successsarthi.app.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# OkHttp warnings
-dontwarn okhttp3.**
-dontwarn okio.**
