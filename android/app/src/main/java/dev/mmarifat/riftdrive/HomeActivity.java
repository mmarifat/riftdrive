package dev.mmarifat.riftdrive;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;

/** The app as Android's home screen. Switched off in the manifest until the owner asks for it under Setup. */
public class HomeActivity extends MainActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (bridge == null) {
            // The web part cannot start on this device now. A home screen that stays empty would lock the owner out.
            HomeScreenPlugin.stepDown(this);
            return;
        }
        // There is nothing behind a home screen, so Back must not close it.
        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    HomeScreenPlugin plugin = homeScreenPlugin();
                    if (plugin != null && plugin.isHeard("back")) plugin.announce("back");
                    else HomeScreenPlugin.openHomeSettings(HomeActivity.this); // The page is dead, so offer the way out.
                }
            }
        );
    }

    @Override
    protected boolean isHomeScreen() {
        return true;
    }
}
