# Keep Tauri / Wry JNI & Plugin classes
-keep class app.tauri.** { *; }
-keep class com.pelops.ivorypersonal.** { *; }
-keepattributes JavascriptInterface,Signature,InnerClasses,EnclosingMethod
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
