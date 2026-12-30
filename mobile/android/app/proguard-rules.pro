# The web app calls these methods by name (LessonBoxPlugin.WebApi).
-keepclassmembers class com.lessonbox.app.** {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes SourceFile,LineNumberTable
