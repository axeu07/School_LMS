package com.lessonbox.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * The page's camera and location questions. Capacitor keeps only the newest
 * one, so a first check-in, which asks both at once, answered the same request
 * twice and crashed the app. Here they wait in a queue.
 */
class PageChromeClient extends BridgeWebChromeClient {

    private final Bridge bridge;
    private final PermissionQueue questions;
    /** Requests the page has withdrawn: answering those is an error too. */
    private final Set<PermissionRequest> open = new HashSet<>();

    PageChromeClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
        PermissionQueue[] queue = new PermissionQueue[1];
        ActivityResultLauncher<String[]> launcher = bridge
            .getActivity()
            .registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(), (granted) -> queue[0].answered(granted));
        queue[0] = new PermissionQueue(launcher::launch);
        questions = queue[0];
    }

    private boolean has(String permission) {
        return ContextCompat.checkSelfPermission(bridge.getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onPermissionRequest(PermissionRequest request) {
        String[] camera = { PermissionRequest.RESOURCE_VIDEO_CAPTURE };
        // The app uses only the camera; Capacitor handles anything else.
        if (!Arrays.equals(request.getResources(), camera)) {
            super.onPermissionRequest(request);
            return;
        }
        // Only the app's own pages, as in Capacitor.
        if (!bridge.getHost().equals(request.getOrigin().getHost())) {
            request.deny();
            return;
        }
        if (has(Manifest.permission.CAMERA)) {
            request.grant(camera);
            return;
        }
        open.add(request);
        questions.ask(
            new String[] { Manifest.permission.CAMERA },
            (granted) -> {
                if (!open.remove(request)) return;
                if (has(Manifest.permission.CAMERA)) request.grant(camera);
                else request.deny();
            }
        );
    }

    @Override
    public void onPermissionRequestCanceled(PermissionRequest request) {
        open.remove(request);
    }

    @Override
    public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
        // Android lets people share only an approximate location: that counts,
        // and the check-in shows it as weak GPS.
        if (has(Manifest.permission.ACCESS_FINE_LOCATION)) {
            callback.invoke(origin, true, false);
            return;
        }
        questions.ask(
            new String[] { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION },
            (granted) -> callback.invoke(origin, has(Manifest.permission.ACCESS_COARSE_LOCATION), false)
        );
    }
}
