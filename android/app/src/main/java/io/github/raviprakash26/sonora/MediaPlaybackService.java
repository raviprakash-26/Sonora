package io.github.raviprakash26.sonora;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.media.AudioAttributes;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.view.KeyEvent;
import android.util.Log;

import org.mozilla.geckoview.MediaSession.Metadata;
import org.mozilla.geckoview.MediaSession.PositionState;

/**
 * Bridges GeckoView media events to Android system controls and a media notification.
 * GeckoView remains the audio engine; this service keeps its playback session visible to Android.
 */
public final class MediaPlaybackService extends Service {
    private static final String CHANNEL_ID = "sonora_media_playback";
    private static final int NOTIFICATION_ID = 7301;

    private static volatile MediaPlaybackService instance;
    private static volatile org.mozilla.geckoview.MediaSession browserSession;
    private static volatile Metadata metadata;
    private static volatile PositionState position;
    private static volatile Bitmap artwork;
    private static volatile boolean playing;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private MediaSession platformSession;
    private NotificationManager notificationManager;
    private boolean foreground;
    private Runnable pendingStop;

    public static void updatePlayback(Context context,
                                      org.mozilla.geckoview.MediaSession session,
                                      Metadata newMetadata,
                                      PositionState newPosition,
                                      Bitmap newArtwork,
                                      boolean isPlaying) {
        browserSession = session;
        metadata = newMetadata;
        position = newPosition;
        artwork = newArtwork;
        playing = isPlaying;

        MediaPlaybackService service = instance;
        if (service != null) {
            service.mainHandler.post(() -> {
                if (isPlaying) service.cancelPendingStop();
                service.refreshNotification();
            });
            return;
        }
        if (!isPlaying || session == null) return;

        Intent intent = new Intent(context, MediaPlaybackService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent);
        } else {
            context.startService(intent);
        }
    }

    public static void stopPlayback(Context context) {
        browserSession = null;
        metadata = null;
        position = null;
        artwork = null;
        playing = false;
        MediaPlaybackService service = instance;
        if (service != null) {
            service.mainHandler.post(service::stopAndRemove);
        }
    }

    /** Keep the foreground service alive briefly while GeckoView switches tracks. */
    public static void scheduleStopPlayback(Context context) {
        browserSession = null;
        metadata = null;
        position = null;
        artwork = null;
        playing = false;
        MediaPlaybackService service = instance;
        if (service != null) {
            service.mainHandler.post(service::scheduleStopAndRemove);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        createNotificationChannel();

        platformSession = new MediaSession(this, "Sonora");
        platformSession.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS
                | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        platformSession.setCallback(new MediaSession.Callback() {
            /**
             * Bluetooth earbuds report their right/left double-tap gestures as
             * KEYCODE_MEDIA_NEXT / KEYCODE_MEDIA_PREVIOUS on standard Android devices.
             */
            @Override public boolean onMediaButtonEvent(Intent mediaButtonIntent) {
                if (mediaButtonIntent == null) return false;

                final KeyEvent event;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    event = mediaButtonIntent.getParcelableExtra(Intent.EXTRA_KEY_EVENT, KeyEvent.class);
                } else {
                    event = mediaButtonIntent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
                }
                if (event == null) return super.onMediaButtonEvent(mediaButtonIntent);
                if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                    Log.i("SONORA", "SONORA_MEDIA_BUTTON_RECEIVED: "
                            + KeyEvent.keyCodeToString(event.getKeyCode()));
                }

                MediaButtonCommand command = MediaButtonCommand.fromKeyCode(event.getKeyCode());
                if (command == MediaButtonCommand.NONE) {
                    return super.onMediaButtonEvent(mediaButtonIntent);
                }

                // Handle only the first key-down; consume key-up and repeats.
                if (event.getAction() != KeyEvent.ACTION_DOWN || event.getRepeatCount() > 0) {
                    return true;
                }

                if (command == MediaButtonCommand.NEXT) {
                    skipToNext();
                } else {
                    skipToPrevious();
                }
                return true;
            }

            @Override public void onPlay() {
                org.mozilla.geckoview.MediaSession current = browserSession;
                if (current != null) current.play();
            }

            @Override public void onPause() {
                org.mozilla.geckoview.MediaSession current = browserSession;
                if (current != null) current.pause();
            }

            @Override public void onStop() {
                org.mozilla.geckoview.MediaSession current = browserSession;
                if (current != null) current.stop();
                stopPlayback(MediaPlaybackService.this);
            }

            @Override public void onSkipToNext() {
                skipToNext();
            }

            @Override public void onSkipToPrevious() {
                skipToPrevious();
            }

            @Override public void onSeekTo(long positionMs) {
                org.mozilla.geckoview.MediaSession current = browserSession;
                if (current != null) current.seekTo(positionMs / 1000.0, false);
            }

            @Override public void onFastForward() {
                org.mozilla.geckoview.MediaSession current = browserSession;
                if (current != null) current.seekForward();
            }

            @Override public void onRewind() {
                org.mozilla.geckoview.MediaSession current = browserSession;
                if (current != null) current.seekBackward();
            }
        });
        platformSession.setPlaybackToLocal(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build());
        platformSession.setActive(true);
    }

    private void skipToNext() {
        if (MainActivity.dispatchMediaCommand("next")) {
            Log.i("SONORA", "SONORA_EARBUD_COMMAND: next");
            return;
        }
        org.mozilla.geckoview.MediaSession current = browserSession;
        if (current != null) {
            Log.w("SONORA", "SONORA_EARBUD_COMMAND_FALLBACK: next");
            current.nextTrack();
        }
    }

    private void skipToPrevious() {
        if (MainActivity.dispatchMediaCommand("previous")) {
            Log.i("SONORA", "SONORA_EARBUD_COMMAND: previous");
            return;
        }
        org.mozilla.geckoview.MediaSession current = browserSession;
        if (current != null) {
            Log.w("SONORA", "SONORA_EARBUD_COMMAND_FALLBACK: previous");
            current.previousTrack();
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        refreshNotification();
        return START_NOT_STICKY;
    }

    private void refreshNotification() {
        if (platformSession == null || notificationManager == null) return;
        // Keep the existing foreground notification during a short YouTube track handoff.
        if (pendingStop != null && !playing) return;

        String title = metadata == null || metadata.title == null || metadata.title.isEmpty()
                ? "Sonora" : metadata.title;
        String artist = metadata == null || metadata.artist == null ? "Local music" : metadata.artist;
        String album = metadata == null || metadata.album == null ? "" : metadata.album;

        android.media.MediaMetadata.Builder metaBuilder = new android.media.MediaMetadata.Builder()
                .putString(android.media.MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(android.media.MediaMetadata.METADATA_KEY_ARTIST, artist)
                .putString(android.media.MediaMetadata.METADATA_KEY_ALBUM, album);
        long durationMs = position == null ? 0L : Math.max(0L, (long) (position.duration * 1000.0));
        long positionMs = position == null ? 0L : Math.max(0L, (long) (position.position * 1000.0));
        if (durationMs > 0L) {
            metaBuilder.putLong(android.media.MediaMetadata.METADATA_KEY_DURATION, durationMs);
        }
        if (artwork != null) {
            metaBuilder.putBitmap(android.media.MediaMetadata.METADATA_KEY_ART, artwork);
            metaBuilder.putBitmap(android.media.MediaMetadata.METADATA_KEY_ALBUM_ART, artwork);
        }
        platformSession.setMetadata(metaBuilder.build());

        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_FAST_FORWARD
                | PlaybackState.ACTION_REWIND;
        platformSession.setPlaybackState(new PlaybackState.Builder()
                .setActions(actions)
                .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        positionMs, playing ? 1.0f : 0.0f)
                .build());

        Notification notification = buildNotification(title, artist);
        if (playing) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification,
                        android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            foreground = true;
        } else {
            if (foreground) {
                stopForeground(STOP_FOREGROUND_DETACH);
                foreground = false;
            }
            notificationManager.notify(NOTIFICATION_ID, notification);
        }
    }

    private Notification buildNotification(String title, String artist) {
        Intent openIntent = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        boolean isPlaying = playing;
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        builder.setSmallIcon(R.drawable.ic_stat_music)
                .setContentTitle(title)
                .setContentText(artist)
                .setContentIntent(contentIntent)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(true)
                .setOngoing(isPlaying)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .setStyle(new Notification.MediaStyle()
                        .setMediaSession(platformSession.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));
        if (artwork != null) builder.setLargeIcon(artwork);

        builder.addAction(new Notification.Action.Builder(
                android.R.drawable.ic_media_previous, "Previous", actionIntent("PREVIOUS")).build());
        builder.addAction(new Notification.Action.Builder(
                isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                isPlaying ? "Pause" : "Play",
                actionIntent(isPlaying ? "PAUSE" : "PLAY")).build());
        builder.addAction(new Notification.Action.Builder(
                android.R.drawable.ic_media_next, "Next", actionIntent("NEXT")).build());
        return builder.build();
    }

    private PendingIntent actionIntent(String action) {
        Intent intent = new Intent(this, MediaPlaybackService.class).setAction(action);
        return PendingIntent.getService(this, action.hashCode(), intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID,
                "Sonora playback", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Playback controls for music in Sonora");
        channel.setShowBadge(false);
        notificationManager.createNotificationChannel(channel);
    }

    private void scheduleStopAndRemove() {
        cancelPendingStop();
        pendingStop = () -> {
            pendingStop = null;
            stopAndRemove();
        };
        mainHandler.postDelayed(pendingStop, 15_000L);
        Log.i("SONORA", "SONORA_MEDIA_SERVICE_TRANSITION_GRACE: 15000ms");
    }

    private void cancelPendingStop() {
        if (pendingStop != null) {
            mainHandler.removeCallbacks(pendingStop);
            pendingStop = null;
        }
    }

    private void stopAndRemove() {
        cancelPendingStop();
        playing = false;
        browserSession = null;
        metadata = null;
        position = null;
        artwork = null;
        if (platformSession != null) {
            platformSession.setActive(false);
            platformSession.setPlaybackState(new PlaybackState.Builder()
                    .setState(PlaybackState.STATE_STOPPED, 0L, 0.0f)
                    .build());
        }
        if (foreground) {
            stopForeground(STOP_FOREGROUND_REMOVE);
            foreground = false;
        } else {
            notificationManager.cancel(NOTIFICATION_ID);
        }
        stopSelf();
    }

    @Override
    public void onDestroy() {
        cancelPendingStop();
        if (foreground) {
            stopForeground(STOP_FOREGROUND_REMOVE);
            foreground = false;
        }
        if (platformSession != null) {
            platformSession.setActive(false);
            platformSession.release();
            platformSession = null;
        }
        notificationManager.cancel(NOTIFICATION_ID);
        if (instance == this) instance = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
