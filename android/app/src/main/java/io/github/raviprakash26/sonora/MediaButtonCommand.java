package io.github.raviprakash26.sonora;

import android.view.KeyEvent;

/** Maps the standard Android Bluetooth media keys to SONORA queue commands. */
enum MediaButtonCommand {
    NONE,
    NEXT,
    PREVIOUS;

    static MediaButtonCommand fromKeyCode(int keyCode) {
        if (keyCode == KeyEvent.KEYCODE_MEDIA_NEXT) return NEXT;
        if (keyCode == KeyEvent.KEYCODE_MEDIA_PREVIOUS) return PREVIOUS;
        return NONE;
    }
}
