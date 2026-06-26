/* -*- mode: js2; js2-basic-offset: 4 -*- */
/**
 * LXMusic Topbar — Preferences
 *
 * GTK-based settings dialog reachable from GNOME Extensions app
 * or via `gnome-extensions prefs lxmusic-topbar@toside.cn`.
 */

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const SCHEMA_ID = 'org.gnome.shell.extensions.lxmusic-topbar';

export default class LXMusicPreferences extends ExtensionPreferences {

    /**
     * Called when the preferences window is opened.
     * @param {Adw.PreferencesWindow} window
     */
    fillPreferencesWindow(window) {
        // Settings — wraps the GSettings schema
        const settings = this.getSettings(SCHEMA_ID);

        // ---- Page ----
        const page = new Adw.PreferencesPage({
            title: 'LXMusic Topbar',
            icon_name: 'audio-x-generic',
        });

        // ---- Group: Connection ----
        const connGroup = new Adw.PreferencesGroup({
            title: 'Connection',
            description: 'Configure how the extension connects to LXMusic',
        });

        // API Port
        const portRow = new Adw.SpinRow({
            title: 'API Port',
            subtitle: 'LXMusic Open API server port (requires LXMusic restart)',
            adjustment: new Gtk.Adjustment({
                lower: 1024,
                upper: 65535,
                step_increment: 1,
            }),
            value: settings.get_int('api-port'),
        });
        portRow.connect('changed', () => {
            settings.set_int('api-port', portRow.value);
        });
        connGroup.add(portRow);

        // Poll Interval
        const pollRow = new Adw.SpinRow({
            title: 'Poll Interval',
            subtitle: 'Status refresh interval in seconds (lower = more responsive, higher = less CPU)',
            adjustment: new Gtk.Adjustment({
                lower: 1,
                upper: 10,
                step_increment: 1,
            }),
            value: settings.get_int('poll-interval'),
        });
        pollRow.connect('changed', () => {
            settings.set_int('poll-interval', pollRow.value);
        });
        connGroup.add(pollRow);

        page.add(connGroup);

        // ---- Group: About ----
        const aboutGroup = new Adw.PreferencesGroup({
            title: 'About',
            description: 'LXMusic Topbar Controller — control LXMusic from the GNOME top panel.\nLXMusic Open API docs: https://lxmusic.toside.cn/desktop/open-api',
        });
        page.add(aboutGroup);

        window.add(page);
    }
}
