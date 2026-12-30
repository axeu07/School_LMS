package com.lessonbox.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.location.Location;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Map;

/**
 * What a WebView lacks compared with a browser: saving downloads, printing,
 * telling a fake-location app from real GPS (staff check-in), and opening
 * /demo/teacher as the exported file /demo/teacher.html.
 * The web side is apps/web/src/services/android-app.ts.
 */
@CapacitorPlugin(name = "LessonBox")
public class LessonBoxPlugin extends Plugin {

    /** Runs before the first page loads, so the page finds LessonBoxAndroid. */
    @Override
    public void load() {
        getBridge().getWebView().addJavascriptInterface(new WebApi(), "LessonBoxAndroid");
        getBridge().setWebViewClient(new PageClient(getBridge()));
        getBridge().getWebView().setWebChromeClient(new PageChromeClient(getBridge()));
    }

    private void toast(String message) {
        getActivity().runOnUiThread(() -> Toast.makeText(getContext(), message, Toast.LENGTH_LONG).show());
    }

    /** Only the app's own pages load in this WebView; other links open outside. */
    private class WebApi {

        @JavascriptInterface
        public void saveFile(String name, String type, String base64) {
            String safeName = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "-");
            // "text/csv;charset=utf-8" is not a type Android knows.
            String mime = type.split(";")[0].trim();
            if (mime.isEmpty()) mime = "application/octet-stream";
            try {
                byte[] data = Base64.decode(base64, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    saveToDownloads(safeName, mime, data);
                    toast("Saved to Downloads: " + safeName);
                } else {
                    // Android 8 and 9 need a storage permission for Downloads:
                    // let the person choose where the file goes instead.
                    share(safeName, mime, data);
                }
            } catch (IOException | RuntimeException error) {
                Logger.error("Unable to save " + safeName, error);
                toast("Couldn't save the file.");
            }
        }

        /**
         * Whether the newest location any provider gave came from a
         * fake-location app. The page asks right after it gets a location, so
         * the permission is already granted; without it, nothing is known.
         */
        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public boolean fakeLocation() {
            LocationManager locations = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
            if (locations == null) return false;
            Location newest = null;
            try {
                for (String provider : locations.getProviders(true)) {
                    Location last = locations.getLastKnownLocation(provider);
                    if (last == null) continue;
                    if (newest == null || last.getElapsedRealtimeNanos() > newest.getElapsedRealtimeNanos()) newest = last;
                }
            } catch (SecurityException error) {
                return false;
            }
            if (newest == null) return false;
            return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? newest.isMock() : newest.isFromMockProvider();
        }

        @JavascriptInterface
        public void print(String title) {
            getActivity().runOnUiThread(() -> {
                PrintManager printer = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                if (printer == null) {
                    toast("Printing isn't available on this phone.");
                    return;
                }
                printer.print(
                    title,
                    getBridge().getWebView().createPrintDocumentAdapter(title),
                    new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build()
                );
            });
        }
    }

    @androidx.annotation.RequiresApi(Build.VERSION_CODES.Q)
    private void saveToDownloads(String name, String mime, byte[] data) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("Downloads refused the file");
        try (OutputStream out = resolver.openOutputStream(uri)) {
            if (out == null) throw new IOException("No output stream");
            out.write(data);
        } catch (IOException error) {
            resolver.delete(uri, null, null);
            throw error;
        }
    }

    private void share(String name, String mime, byte[] data) throws IOException {
        File file = new File(getContext().getCacheDir(), name);
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(data);
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
        Intent send = new Intent(Intent.ACTION_SEND)
            .setType(mime)
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getActivity().startActivity(Intent.createChooser(send, name));
    }

    /**
     * Capacitor answers every path without an extension with index.html. The
     * export has one file per page, so ask for that file instead.
     */
    private static class PageClient extends BridgeWebViewClient {

        private final String host;

        PageClient(Bridge bridge) {
            super(bridge);
            host = bridge.getHost();
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String path = url.getPath();
            String last = url.getLastPathSegment();
            boolean page = request.isForMainFrame() && host.equals(url.getHost()) && last != null && !last.contains(".");
            if (!page) return super.shouldInterceptRequest(view, request);
            String file = path.replaceAll("/+$", "") + ".html";
            return super.shouldInterceptRequest(view, new PageRequest(request, url.buildUpon().path(file).build()));
        }
    }

    private static class PageRequest implements WebResourceRequest {

        private final WebResourceRequest request;
        private final Uri url;

        PageRequest(WebResourceRequest request, Uri url) {
            this.request = request;
            this.url = url;
        }

        @Override
        public Uri getUrl() {
            return url;
        }

        @Override
        public boolean isForMainFrame() {
            return request.isForMainFrame();
        }

        @Override
        public boolean isRedirect() {
            return request.isRedirect();
        }

        @Override
        public boolean hasGesture() {
            return request.hasGesture();
        }

        @Override
        public String getMethod() {
            return request.getMethod();
        }

        @Override
        public Map<String, String> getRequestHeaders() {
            return request.getRequestHeaders();
        }
    }
}
