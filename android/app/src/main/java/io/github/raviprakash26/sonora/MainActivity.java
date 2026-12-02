package io.github.raviprakash26.sonora;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.net.Uri;
import org.json.JSONObject;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.util.Log;
import android.view.Window;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoRuntime;
import org.mozilla.geckoview.GeckoRuntimeSettings;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoSessionSettings;
import org.mozilla.geckoview.GeckoView;
import org.mozilla.geckoview.MediaSession;
import org.mozilla.geckoview.WebExtension;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.UUID;
import java.nio.charset.StandardCharsets;

/**
 * Native SONORA shell. It hosts the existing web player in GeckoView and
 * installs the pinned AdGuard Firefox Mobile WebExtension from APK assets.
 */
public final class MainActivity extends Activity {
    private static final String TAG = "SONORA";
    private static final String ADGUARD_ASSET_URI = "resource://android/assets/adguard/";
    private static final String BACKGROUND_PLAYBACK_ASSET_URI = "resource://android/assets/background-playback/";
    private static final String MEDIA_CONTROLS_ASSET_URI = "resource://android/assets/media-controls/";
    private static final int FILE_PICKER_REQUEST = 4107;
    private static final int NOTIFICATION_PERMISSION_REQUEST = 4108;

    private static GeckoRuntime runtime;
    private static GeckoSession sharedSession;
    private static volatile WebExtension.Port mediaControlsPort;
    private static volatile MediaSession activeMediaSession;
    private static volatile MediaSession.Metadata currentMetadata;
    private static volatile MediaSession.PositionState currentPosition;
    private static volatile Bitmap currentArtwork;
    private static volatile boolean currentPlaying;
    private static final long ADGUARD_FILTERING_STARTUP_TIMEOUT_MS = 660_000L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private boolean sonoraPageLoaded;
    private boolean adGuardStartupComplete;
    private boolean backgroundPlaybackStartupComplete;
    private boolean mediaControlsStartupComplete;
    private GeckoView geckoView;
    private GeckoSession.PromptDelegate.FilePrompt pendingFilePrompt;
    private GeckoResult<GeckoSession.PromptDelegate.PromptResponse> pendingFileResult;
    private boolean canGoBack;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.setStatusBarColor(0xFF0E1B2C);
        window.setNavigationBarColor(0xFF0E1B2C);

        // Android 15+ enforces edge-to-edge for apps targeting API 35+.
        // Keep the native player viewport inside the system-bar safe area so
        // the status icons never overlap SONORA's search/header controls.
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF0E1B2C);

        geckoView = new GeckoView(this);
        FrameLayout.LayoutParams webParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT);
        root.addView(geckoView, webParams);

        root.setOnApplyWindowInsetsListener((view, insets) -> {
            final int topInset;
            final int bottomInset;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                topInset = insets.getInsets(
                        WindowInsets.Type.statusBars() | WindowInsets.Type.displayCutout()).top;
                bottomInset = insets.getInsets(WindowInsets.Type.navigationBars()).bottom;
            } else {
                topInset = insets.getSystemWindowInsetTop();
                bottomInset = insets.getSystemWindowInsetBottom();
            }

            FrameLayout.LayoutParams params =
                    (FrameLayout.LayoutParams) geckoView.getLayoutParams();
            if (params.topMargin != topInset || params.bottomMargin != bottomInset) {
                params.topMargin = topInset;
                params.bottomMargin = bottomInset;
                geckoView.setLayoutParams(params);
            }
            return insets;
        });

        setContentView(root);
        root.requestApplyInsets();

        requestNotificationPermission();
        initializeGecko();
    }

    private synchronized void initializeGecko() {
        if (runtime == null) {
            // GeckoView's recent AAudio low-latency path can underrun on some
            // Android devices and produce crackling, especially for Web Audio EQ.
            // Force the bundled OpenSL ES backend for this music-player runtime.
            File geckoConfig = new File(getFilesDir(), "geckoview-config.yaml");
            try (FileOutputStream output = new FileOutputStream(geckoConfig, false)) {
                String yaml = "prefs:" + System.lineSeparator()
                        + "  media.cubeb.backend: \"opensl\"" + System.lineSeparator()
                        + "  media.cubeb_latency_playback_ms: 50" + System.lineSeparator();
                output.write(yaml.getBytes(StandardCharsets.UTF_8));
                Log.i(TAG, "SONORA_AUDIO_BACKEND_CONFIGURED: opensl");
            } catch (Exception error) {
                Log.e(TAG, "Could not write GeckoView audio configuration; using default backend", error);
            }

            GeckoRuntimeSettings.Builder runtimeSettings = new GeckoRuntimeSettings.Builder();
            if (geckoConfig.isFile() && geckoConfig.length() > 0) {
                runtimeSettings.configFilePath(geckoConfig.getAbsolutePath());
            } else {
                // Do not read an unrelated /data/local/tmp debug configuration.
                runtimeSettings.configFilePath("");
            }
            runtime = GeckoRuntime.create(getApplicationContext(), runtimeSettings.build());
        }

        if (sharedSession == null) {
            GeckoSessionSettings settings = new GeckoSessionSettings.Builder()
                    .suspendMediaWhenInactive(false)
                    .build();
            sharedSession = new GeckoSession(settings);
            sharedSession.open(runtime);
        }

        sharedSession.setContentDelegate(new GeckoSession.ContentDelegate() {});
        sharedSession.setPermissionDelegate(new GeckoSession.PermissionDelegate() {
            @Override
            public GeckoResult<Integer> onContentPermissionRequest(
                    GeckoSession session,
                    GeckoSession.PermissionDelegate.ContentPermission permission) {
                if (permission.permission == GeckoSession.PermissionDelegate.PERMISSION_AUTOPLAY_AUDIBLE
                        || permission.permission == GeckoSession.PermissionDelegate.PERMISSION_AUTOPLAY_INAUDIBLE) {
                    String host = Uri.parse(permission.uri).getHost();
                    boolean youtubePlayer = host != null
                            && (host.equals("youtube.com") || host.endsWith(".youtube.com")
                            || host.equals("youtube-nocookie.com") || host.endsWith(".youtube-nocookie.com"));
                    if (youtubePlayer) {
                        Log.i(TAG, "SONORA_YOUTUBE_AUTOPLAY_ALLOWED: " + host);
                        return GeckoResult.fromValue(
                                GeckoSession.PermissionDelegate.ContentPermission.VALUE_ALLOW);
                    }
                    Log.w(TAG, "SONORA_AUTOPLAY_BLOCKED_FOR_ORIGIN: " + host);
                    return GeckoResult.fromValue(
                            GeckoSession.PermissionDelegate.ContentPermission.VALUE_DENY);
                }
                // Leave unrelated site permissions to GeckoView's default handling.
                return null;
            }
        });
        sharedSession.setPromptDelegate(new FilePickerDelegate());
        sharedSession.setNavigationDelegate(new GeckoSession.NavigationDelegate() {
            @Override
            public void onCanGoBack(GeckoSession session, boolean value) {
                canGoBack = value;
            }
        });
        sharedSession.setMediaSessionDelegate(new MediaSession.Delegate() {
            @Override
            public void onActivated(GeckoSession session, MediaSession mediaSession) {
                activeMediaSession = mediaSession;
                publishMediaState();
            }

            @Override
            public void onDeactivated(GeckoSession session, MediaSession mediaSession) {
                if (activeMediaSession == mediaSession) {
                    activeMediaSession = null;
                    currentMetadata = null;
                    currentPosition = null;
                    currentArtwork = null;
                    currentPlaying = false;
                    MediaPlaybackService.scheduleStopPlayback(MainActivity.this);
                }
            }

            @Override
            public void onMetadata(GeckoSession session, MediaSession mediaSession,
                                   MediaSession.Metadata metadata) {
                if (activeMediaSession != mediaSession) return;
                currentMetadata = metadata;
                currentArtwork = null;
                if (metadata.artwork != null) {
                    metadata.artwork.getBitmap(512).accept(bitmap -> {
                        if (activeMediaSession == mediaSession) {
                            currentArtwork = bitmap;
                            publishMediaState();
                        }
                    }, error -> Log.w(TAG, "Could not decode media artwork", error));
                }
                publishMediaState();
            }

            @Override
            public void onPlay(GeckoSession session, MediaSession mediaSession) {
                if (activeMediaSession == mediaSession) {
                    currentPlaying = true;
                    publishMediaState();
                }
            }

            @Override
            public void onPause(GeckoSession session, MediaSession mediaSession) {
                if (activeMediaSession == mediaSession) {
                    currentPlaying = false;
                    publishMediaState();
                }
            }

            @Override
            public void onStop(GeckoSession session, MediaSession mediaSession) {
                if (activeMediaSession == mediaSession) {
                    currentPlaying = false;
                    // A YouTube ENDED transition can briefly report STOP before its next item activates.
                    MediaPlaybackService.scheduleStopPlayback(MainActivity.this);
                }
            }

            @Override
            public void onPositionState(GeckoSession session, MediaSession mediaSession,
                                        MediaSession.PositionState state) {
                if (activeMediaSession == mediaSession) {
                    currentPosition = state;
                    publishMediaState();
                }
            }
        });

        geckoView.setSession(sharedSession);

        // Install AdGuard, then wait for its background engine to report that
        // default filters have been loaded before opening the SONORA site.
        runtime.getWebExtensionController()
                .ensureBuiltIn(ADGUARD_ASSET_URI, getString(R.string.adguard_extension_id))
                .accept(extension -> runOnUiThread(() -> {
                    if (extension == null) {
                        reportAdGuardStartupFailure("GeckoView returned no AdGuard extension");
                        return;
                    }

                    extension.setMessageDelegate(new WebExtension.MessageDelegate() {
                        @Override
                        public GeckoResult<Object> onMessage(
                                String nativeApp, Object message, WebExtension.MessageSender sender) {
                            if (!"sonora".equals(nativeApp) || !(message instanceof JSONObject)) {
                                return GeckoResult.fromValue(null);
                            }

                            JSONObject payload = (JSONObject) message;
                            String type = payload.optString("type", "");
                            if ("STARTUP_PROGRESS".equals(type)) {
                                Log.i(TAG, "SONORA_ADGUARD_PROGRESS: " + payload.optString("stage", "unknown"));
                            } else if ("FILTERING_READY".equals(type)) {
                                int rulesCount = payload.optInt("rulesCount", 0);
                                boolean filteringEnabled = payload.optBoolean("filteringEnabled", false);
                                runOnUiThread(() -> {
                                    if (rulesCount > 0 && filteringEnabled) {
                                        Log.i(TAG, "SONORA_ADGUARD_FILTERING_READY: rules=" + rulesCount);
                                    } else {
                                        Log.e(TAG, "SONORA_ADGUARD_FILTERING_INACTIVE: rules="
                                                + rulesCount + " filteringEnabled=" + filteringEnabled);
                                        Toast.makeText(MainActivity.this,
                                                "AdGuard started, but no active filtering rules were loaded.",
                                                Toast.LENGTH_LONG).show();
                                    }
                                    adGuardStartupComplete = true;
                                    loadSonoraOnce();
                                });
                            } else if ("FILTERING_FAILED".equals(type)) {
                                String error = payload.optString("error", "unknown initialization error");
                                runOnUiThread(() -> reportAdGuardStartupFailure(error));
                            }
                            return GeckoResult.fromValue(null);
                        }
                    }, "sonora");

                    Log.i(TAG, "SONORA_ADGUARD_INSTALLED: " + extension.id);
                    mainHandler.postDelayed(() -> {
                        if (!adGuardStartupComplete) {
                            adGuardStartupComplete = true;
                            Log.e(TAG, "SONORA_ADGUARD_FILTERING_TIMEOUT: engine did not report active rules");
                            Toast.makeText(this,
                                    "AdGuard is taking too long to initialize. SONORA will open without confirmed filtering.",
                                    Toast.LENGTH_LONG).show();
                            loadSonoraOnce();
                        }
                    }, ADGUARD_FILTERING_STARTUP_TIMEOUT_MS);
                }), error -> runOnUiThread(() -> reportAdGuardStartupFailure(
                        error == null ? "unknown installation error" : error.getMessage())));
        runtime.getWebExtensionController()
                .ensureBuiltIn(BACKGROUND_PLAYBACK_ASSET_URI,
                        getString(R.string.background_playback_extension_id))
                .accept(extension -> runOnUiThread(() -> {
                    if (extension == null) {
                        reportBackgroundPlaybackStartupFailure("GeckoView returned no background playback extension");
                        return;
                    }
                    backgroundPlaybackStartupComplete = true;
                    Log.i(TAG, "SONORA_BACKGROUND_PLAYBACK_READY: " + extension.id);
                    loadSonoraOnce();
                }), error -> runOnUiThread(() -> reportBackgroundPlaybackStartupFailure(
                        error == null ? "unknown installation error" : error.getMessage())));
        runtime.getWebExtensionController()
                .ensureBuiltIn(MEDIA_CONTROLS_ASSET_URI,
                        getString(R.string.media_controls_extension_id))
                .accept(extension -> runOnUiThread(() -> {
                    if (extension == null) {
                        reportMediaControlsStartupFailure("GeckoView returned no media controls extension");
                        return;
                    }
                    WebExtension.MessageDelegate mediaControlsDelegate = new WebExtension.MessageDelegate() {
                        @Override
                        public void onConnect(WebExtension.Port port) {
                            mediaControlsPort = port;
                            port.setDelegate(new WebExtension.PortDelegate() {
                                @Override
                                public void onPortMessage(Object message, WebExtension.Port fromPort) {
                                    if (message instanceof JSONObject
                                            && "MEDIA_CONTROLS_READY".equals(
                                                    ((JSONObject) message).optString("type", ""))) {
                                        Log.i(TAG, "SONORA_MEDIA_CONTROLS_READY");
                                    }
                                }

                                @Override
                                public void onDisconnect(WebExtension.Port disconnectedPort) {
                                    if (mediaControlsPort == disconnectedPort) {
                                        mediaControlsPort = null;
                                    }
                                    Log.w(TAG, "SONORA_MEDIA_CONTROLS_DISCONNECTED");
                                }
                            });
                            Log.i(TAG, "SONORA_MEDIA_CONTROLS_CONNECTED");
                        }
                    };
                    sharedSession.getWebExtensionController()
                            .setMessageDelegate(extension, mediaControlsDelegate, "sonora");
                    mediaControlsStartupComplete = true;
                    Log.i(TAG, "SONORA_MEDIA_CONTROLS_INSTALLED: " + extension.id);
                    loadSonoraOnce();
                }), error -> runOnUiThread(() -> reportMediaControlsStartupFailure(
                        error == null ? "unknown installation error" : error.getMessage())));
    }

    private void reportMediaControlsStartupFailure(String reason) {
        mediaControlsStartupComplete = true;
        Log.e(TAG, "SONORA_MEDIA_CONTROLS_FAILED: " + reason);
        Toast.makeText(this,
                "Earbud controls could not connect. Playback will continue.",
                Toast.LENGTH_LONG).show();
        loadSonoraOnce();
    }

    private void reportBackgroundPlaybackStartupFailure(String reason) {
        backgroundPlaybackStartupComplete = true;
        Log.e(TAG, "SONORA_BACKGROUND_PLAYBACK_FAILED: " + reason);
        Toast.makeText(this,
                "Background playback helper could not be installed. SONORA will continue without it.",
                Toast.LENGTH_LONG).show();
        loadSonoraOnce();
    }

    private void reportAdGuardStartupFailure(String reason) {
        adGuardStartupComplete = true;
        Log.e(TAG, "SONORA_ADGUARD_FAILED: " + reason);
        Toast.makeText(this,
                "AdGuard could not start its filtering engine: " + reason,
                Toast.LENGTH_LONG).show();
        loadSonoraOnce();
    }

    private void loadSonoraOnce() {
        if (sonoraPageLoaded || sharedSession == null
                || !adGuardStartupComplete || !backgroundPlaybackStartupComplete
                || !mediaControlsStartupComplete) return;
        sonoraPageLoaded = true;
        loadSonora();
    }

    private void loadSonora() {
        if (sharedSession != null) {
            sharedSession.loadUri(getString(R.string.start_url));
        }
    }

    public static boolean dispatchMediaCommand(String command) {
        WebExtension.Port port = mediaControlsPort;
        if (port == null || command == null) return false;
        try {
            JSONObject message = new JSONObject();
            message.put("type", "MEDIA_COMMAND");
            message.put("command", command);
            port.postMessage(message);
            Log.i(TAG, "SONORA_MEDIA_COMMAND_SENT: " + command);
            return true;
        } catch (Exception error) {
            Log.w(TAG, "SONORA_MEDIA_COMMAND_SEND_FAILED: " + command, error);
            if (mediaControlsPort == port) mediaControlsPort = null;
            return false;
        }
    }

    private void publishMediaState() {
        MediaPlaybackService.updatePlayback(
                getApplicationContext(),
                activeMediaSession,
                currentMetadata,
                currentPosition,
                currentArtwork,
                currentPlaying);
    }

    private void requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},
                    NOTIFICATION_PERMISSION_REQUEST);
        }
    }

    @Override
    public void onBackPressed() {
        if (canGoBack && sharedSession != null) {
            sharedSession.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_PICKER_REQUEST || pendingFilePrompt == null
                || pendingFileResult == null) {
            return;
        }

        GeckoSession.PromptDelegate.FilePrompt prompt = pendingFilePrompt;
        GeckoResult<GeckoSession.PromptDelegate.PromptResponse> result = pendingFileResult;
        pendingFilePrompt = null;
        pendingFileResult = null;

        if (resultCode != Activity.RESULT_OK || data == null) {
            result.complete(prompt.dismiss());
            return;
        }

        Uri selected = data.getData();
        if (selected == null) {
            result.complete(prompt.dismiss());
            return;
        }

        try {
            if (prompt.type == GeckoSession.PromptDelegate.FilePrompt.Type.FOLDER) {
                result.complete(prompt.confirm(this, selected));
                return;
            }

            ClipData clip = data.getClipData();
            if (prompt.type == GeckoSession.PromptDelegate.FilePrompt.Type.MULTIPLE
                    && clip != null && clip.getItemCount() > 0) {
                ArrayList<Uri> files = new ArrayList<>();
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri fileUri = copyToCacheIfNeeded(clip.getItemAt(i).getUri());
                    if (fileUri != null) files.add(fileUri);
                }
                if (files.isEmpty()) {
                    result.complete(prompt.dismiss());
                } else {
                    result.complete(prompt.confirm(this, files.toArray(new Uri[0])));
                }
            } else {
                Uri fileUri = copyToCacheIfNeeded(selected);
                result.complete(fileUri == null ? prompt.dismiss() : prompt.confirm(this, fileUri));
            }
        } catch (Exception e) {
            Log.e(TAG, "Could not open selected audio file", e);
            result.complete(prompt.dismiss());
        }
    }

    private Uri copyToCacheIfNeeded(Uri uri) throws Exception {
        if ("file".equalsIgnoreCase(uri.getScheme())) return uri;

        ContentResolver resolver = getContentResolver();
        String displayName = "sonora-audio-" + UUID.randomUUID();
        try (Cursor cursor = resolver.query(uri,
                new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (column >= 0) displayName = cursor.getString(column);
            }
        } catch (Exception ignored) {
            // Use the generated cache filename when the provider hides display names.
        }

        String safeName = displayName.replaceAll("[^a-zA-Z0-9._-]", "_");
        File directory = new File(getCacheDir(), "gecko-upload");
        if (!directory.exists() && !directory.mkdirs()) {
            throw new IllegalStateException("Could not create upload cache");
        }
        File target = new File(directory, UUID.randomUUID() + "-" + safeName);
        try (InputStream input = resolver.openInputStream(uri);
             FileOutputStream output = new FileOutputStream(target)) {
            if (input == null) throw new IllegalStateException("Could not read selected audio file");
            byte[] buffer = new byte[64 * 1024];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
        }
        return Uri.fromFile(target);
    }

    private final class FilePickerDelegate implements GeckoSession.PromptDelegate {
        @Override
        public GeckoResult<PromptResponse> onFilePrompt(GeckoSession session, FilePrompt prompt) {
            if (pendingFileResult != null && pendingFilePrompt != null) {
                pendingFileResult.complete(pendingFilePrompt.dismiss());
                pendingFileResult = null;
                pendingFilePrompt = null;
            }

            Intent picker;
            if (prompt.type == FilePrompt.Type.FOLDER) {
                picker = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
            } else {
                picker = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                picker.addCategory(Intent.CATEGORY_OPENABLE);
                String[] types = prompt.mimeTypes;
                String mime = (types != null && types.length == 1) ? types[0] : "*/*";
                picker.setType(mime);
                if (types != null && types.length > 1) {
                    picker.putExtra(Intent.EXTRA_MIME_TYPES, types);
                }
                if (prompt.type == FilePrompt.Type.MULTIPLE) {
                    picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
            }

            GeckoResult<PromptResponse> result = new GeckoResult<>();
            try {
                pendingFilePrompt = prompt;
                pendingFileResult = result;
                startActivityForResult(picker, FILE_PICKER_REQUEST);
            } catch (ActivityNotFoundException e) {
                pendingFilePrompt = null;
                pendingFileResult = null;
                return GeckoResult.fromValue(prompt.dismiss());
            }
            return result;
        }
    }
}
