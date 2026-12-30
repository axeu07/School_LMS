package com.lessonbox.app;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /**
     * Closes what is open on top of the page (a dialog, then a header menu).
     * Dialogs get the same "cancel" event as the Escape key first.
     */
    private static final String CLOSE_TOP =
        "(function () {" +
        "  var dialogs = document.querySelectorAll('dialog[open]');" +
        "  if (dialogs.length) {" +
        "    var top = dialogs[dialogs.length - 1];" +
        "    if (top.dispatchEvent(new Event('cancel', { cancelable: true }))) top.close();" +
        "    return true;" +
        "  }" +
        "  var menu = document.querySelector('details.popover[open]');" +
        "  if (menu) { menu.removeAttribute('open'); return true; }" +
        "  return false;" +
        "})()";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(LessonBoxPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    goBack();
                }
            }
        );
    }

    /** Back: close a dialog or menu, else the previous page, else leave the app. */
    private void goBack() {
        WebView view = getBridge().getWebView();
        view.evaluateJavascript(CLOSE_TOP, (closed) -> {
            if ("true".equals(closed)) return;
            if (view.canGoBack()) view.goBack();
            else moveTaskToBack(true);
        });
    }
}
