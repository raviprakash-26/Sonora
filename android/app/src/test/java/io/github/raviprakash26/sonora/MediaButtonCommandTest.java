package io.github.raviprakash26.sonora;

import android.view.KeyEvent;

import org.junit.Test;

import static org.junit.Assert.assertEquals;

public final class MediaButtonCommandTest {
    @Test
    public void rightAndLeftSkipKeysMapToNextAndPrevious() {
        assertEquals(MediaButtonCommand.NEXT,
                MediaButtonCommand.fromKeyCode(KeyEvent.KEYCODE_MEDIA_NEXT));
        assertEquals(MediaButtonCommand.PREVIOUS,
                MediaButtonCommand.fromKeyCode(KeyEvent.KEYCODE_MEDIA_PREVIOUS));
    }

    @Test
    public void playPauseAndOtherKeysAreNotReinterpretedAsTrackSkips() {
        assertEquals(MediaButtonCommand.NONE,
                MediaButtonCommand.fromKeyCode(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE));
        assertEquals(MediaButtonCommand.NONE,
                MediaButtonCommand.fromKeyCode(KeyEvent.KEYCODE_MEDIA_PLAY));
        assertEquals(MediaButtonCommand.NONE,
                MediaButtonCommand.fromKeyCode(KeyEvent.KEYCODE_MEDIA_PAUSE));
        assertEquals(MediaButtonCommand.NONE,
                MediaButtonCommand.fromKeyCode(KeyEvent.KEYCODE_UNKNOWN));
    }
}
