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
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Log;
import android.view.Window;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoRuntime;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoSessionSettings;
import org.mozilla.geckoview.GeckoView;
import org.mozilla.geckoview.MediaSession;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.UUID;

/**
 * Native SONORA shell. It hosts the existing web player in GeckoView and
 * installs the pinned AdGuard Firefox Mobile WebExtension from APK assets.
 */
public final class MainActivity extends Activity {
    private static final String TAG = "SONORA";
    private static final String ADGUARD_ASSET_URI = "resource://android/assets/adguard/";
    private static final int FILE_PICKER_REQUEST = 4107;
    private static final int NOTIFICATION_PERMISSION_REQUEST = 4108;

    private static GeckoRuntime runtime;
    private static GeckoSession sharedSession;
    private static volatile MediaSession activeMediaSession;
    private static volatile MediaSession.Metadata currentMetadata;
    private static volatile MediaSession.PositionState currentPosition;
    private static volatile Bitmap currentArtwork;
    private static volatile boolean currentPlaying;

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

        geckoView = new GeckoView(this);
        geckoView.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(geckoView);

        requestNotificationPermission();
        initializeGecko();
    }

    private synchronized void initializeGecko() {
        if (runtime == null) {
            runtime = GeckoRuntime.create(getApplicationContext());
        }

        if (sharedSession == null) {
            GeckoSessionSettings settings = new GeckoSessionSettings.Builder()
                    .suspendMediaWhenInactive(false)
                    .build();
            sharedSession = new GeckoSession(settings);
            sharedSession.open(runtime);
        }

        sharedSession.setContentDelegate(new GeckoSession.ContentDelegate() {});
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
                    MediaPlaybackService.stopPlayback(MainActivity.this);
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
                    MediaPlaybackService.stopPlayback(MainActivity.this);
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

        // Install before opening the SONORA page so filtering is active on first load.
        runtime.getWebExtensionController()
                .ensureBuiltIn(ADGUARD_ASSET_URI, getString(R.string.adguard_extension_id))
                .accept(extension -> runOnUiThread(() -> {
                    Log.i(TAG, "SONORA_ADGUARD_READY: " + extension.id);
                    loadSonora();
                }), error -> runOnUiThread(() -> {
                    Log.e(TAG, "SONORA_ADGUARD_FAILED", error);
                    Toast.makeText(this,
                            "AdGuard could not initialize. SONORA will open without filtering.",
                            Toast.LENGTH_LONG).show();
                    loadSonora();
                }));
    }

    private void loadSonora() {
        if (sharedSession != null) {
            sharedSession.loadUri(getString(R.string.start_url));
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
