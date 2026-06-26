/* -*- mode: js2; js2-basic-offset: 4 -*- */
/**
 * LXMusic Topbar Controller
 *
 * A GNOME Shell extension that integrates LXMusic playback controls
 * into the top panel with real-time lyrics display.
 *
 * LXMusic Open API must be enabled in LXMusic settings (v2.7.0+).
 * API base URL: http://127.0.0.1:23330
 */

import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Soup from 'gi://Soup';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

// =============================================================================
// Constants
// =============================================================================

const API_BASE_URL = 'http://127.0.0.1:23330';
const POLL_INTERVAL_SECONDS = 1;
const PANEL_LABEL_MAX_LENGTH = 28;

// Unicode symbols so we don't depend on an icon theme
const ICONS = {
    MUSIC:       '\u{1F3B5}',  // 🎵
    PREV:        '\u{23EE}',   // ⏮
    NEXT:        '\u{23ED}',   // ⏭
    PLAY:        '\u{25B6}',   // ▶
    PAUSE:       '\u{23F8}',   // ⏸
    DISCONNECTED:'\u{1F6AB}',  // 🚫
};

// =============================================================================
// LXMusicClient — async HTTP client for the LXMusic Open API
// =============================================================================

class LXMusicClient {

    constructor(baseUrl = API_BASE_URL) {
        this._baseUrl = baseUrl;
        this._session = new Soup.Session();
        this._session.timeout = 5;
        this._pollSourceId = null;
        this._connected = false;
    }

    get connected() {
        return this._connected;
    }

    // -- low-level GET -------------------------------------------------------

    /**
     * @param {string}   path     - e.g. '/status' or '/play'
     * @param {Object}   params   - URL query parameters
     * @param {Function} callback - (error, data)  data is parsed JSON, or
     *                              raw string for non-JSON endpoints like /lyric
     */
    _get(path, params = {}, callback) {
        let url = this._baseUrl + path;
        let qs = Object.entries(params)
            .filter(([, v]) => v !== null && v !== undefined)
            .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
            .join('&');
        if (qs) url += '?' + qs;

        let msg = Soup.Message.new('GET', url);
        if (!msg) {
            callback(new Error('Failed to create HTTP message'), null);
            return;
        }

        this._session.send_and_read_async(
            msg,
            GLib.PRIORITY_DEFAULT_IDLE,
            null,
            (session, result) => {
                try {
                    let bytes = session.send_and_read_finish(result);
                    if (!bytes) {
                        this._connected = false;
                        callback(new Error('Empty response'), null);
                        return;
                    }

                    let text = new TextDecoder().decode(bytes.get_data());
                    if (msg.get_status() !== Soup.Status.OK) {
                        this._connected = false;
                        callback(new Error(`HTTP ${msg.get_status()}: ${text}`), null);
                        return;
                    }

                    this._connected = true;
                    let data;
                    try {
                        data = JSON.parse(text);
                    } catch (_) {
                        data = text; // plain-text endpoints like /lyric
                    }
                    callback(null, data);
                } catch (e) {
                    this._connected = false;
                    callback(e, null);
                }
            }
        );
    }

    // -- public API ----------------------------------------------------------

    getStatus(callback) {
        this._get('/status', null, callback);
    }

    getLyric(callback) {
        this._get('/lyric', null, callback);
    }

    /**
     * @param {string}   endpoint - '/play' | '/pause' | '/skip-next' | '/skip-prev'
     * @param {Function} [callback]
     */
    sendCommand(endpoint, callback = null) {
        this._get(endpoint, null, (err) => {
            if (err)
                log(`[lxmusic-topbar] ${endpoint} failed: ${err.message}`);
            if (callback)
                callback(err);
        });
    }

    // -- polling -------------------------------------------------------------

    /**
     * Poll /status every `intervalSeconds`.  Fires once immediately.
     *
     * @param {number}   intervalSeconds
     * @param {Function} onStatus - receives the parsed status object, or
     *                              {status:'disconnected', _error:msg} on failure
     */
    startPolling(intervalSeconds, onStatus) {
        this.stopPolling();

        const poll = () => {
            this.getStatus((err, data) => {
                if (err) {
                    onStatus({status: 'disconnected', _error: err.message});
                } else if (data) {
                    onStatus(data);
                }
            });
            return GLib.SOURCE_CONTINUE;
        };

        poll(); // immediate first fetch
        this._pollSourceId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            intervalSeconds,
            poll
        );
    }

    stopPolling() {
        if (this._pollSourceId) {
            GLib.source_remove(this._pollSourceId);
            this._pollSourceId = null;
        }
    }

    destroy() {
        this.stopPolling();
        this._session.abort();
        this._session = null;
    }
}

// =============================================================================
// LXMusicPanelWidget — the panel button + popup
// =============================================================================

class LXMusicPanelWidget extends PanelMenu.Button {

    static {
        GObject.registerClass(this);
    }

    /**
     * @param {LXMusicClient} client
     */
    constructor(client) {
        super(0.0, 'LXMusic', false);

        this._client = client;
        this._status = {status: 'stoped'};

        this._buildPanelUI();
        this._buildPopupUI();

        this._client.startPolling(POLL_INTERVAL_SECONDS, s => this._onStatusUpdate(s));
    }

    // -----------------------------------------------------------------------
    // Panel (top bar)
    // -----------------------------------------------------------------------

    _buildPanelUI() {
        let box = new St.BoxLayout({
            style_class: 'lxmusic-panel-button',
            x_expand: false,
            y_expand: true,
        });

        this._iconLabel = new St.Label({
            text: ICONS.MUSIC,
            style_class: 'lxmusic-icon disconnected',
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._panelLabel = new St.Label({
            text: 'LXMusic',
            style_class: 'lxmusic-panel-label',
            y_align: Clutter.ActorAlign.CENTER,
        });

        box.add_child(this._iconLabel);
        box.add_child(this._panelLabel);
        this.add_child(box);
    }

    // -----------------------------------------------------------------------
    // Popup
    // -----------------------------------------------------------------------

    _buildPopupUI() {
        this._popupBox = new St.BoxLayout({
            style_class: 'lxmusic-popup',
            vertical: true,
        });

        this._buildPopupTrackInfo();
        this._buildPopupProgress();
        this._buildPopupLyric();
        this._buildPopupControls();

        // Disconnected placeholder (hidden while LXMusic is available)
        this._disconnectedLabel = new St.Label({
            style_class: 'lxmusic-disconnected',
            text: '⚠ LXMusic not running\nStart LXMusic and enable Open API in settings',
            x_expand: true,
            visible: false,
        });
        this._popupBox.add_child(this._disconnectedLabel);

        // Wrap in a scrollable container and attach to the menu
        let scroll = new St.ScrollView({
            style_class: 'popup-menu-content',
            x_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.NEVER,
        });
        scroll.add_child(this._popupBox);

        this.menu.addMenuItem(new PopupMenu.PopupBaseMenuItem({reactive: false}));
        this.menu.box.add_child(scroll);
    }

    _buildPopupTrackInfo() {
        let row = new St.BoxLayout({
            style_class: 'lxmusic-track-info',
            x_expand: true,
        });

        this._coverImage = new St.Bin({
            style_class: 'lxmusic-cover',
            width: 64,
            height: 64,
            child: new St.Label({
                text: ICONS.MUSIC,
                y_align: Clutter.ActorAlign.CENTER,
                x_align: Clutter.ActorAlign.CENTER,
            }),
        });

        let meta = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            style: 'margin-left: 10px;',
        });
        this._trackNameLabel = new St.Label({style_class: 'lxmusic-track-name', text: 'No track'});
        this._artistLabel    = new St.Label({style_class: 'lxmusic-track-artist', text: ''});
        this._albumLabel     = new St.Label({style_class: 'lxmusic-track-album', text: ''});
        meta.add_child(this._trackNameLabel);
        meta.add_child(this._artistLabel);
        meta.add_child(this._albumLabel);

        row.add_child(this._coverImage);
        row.add_child(meta);
        this._popupBox.add_child(row);
    }

    _buildPopupProgress() {
        let section = new St.BoxLayout({
            vertical: true,
            style_class: 'lxmusic-progress',
            x_expand: true,
        });

        this._progressBar = new St.Widget({
            style_class: 'lxmusic-progress-bar',
            x_expand: true,
            height: 4,
        });
        this._progressFill = new St.Widget({
            style_class: 'lxmusic-progress-fill',
            height: 4,
        });
        this._progressBar.add_child(this._progressFill);

        let times = new St.BoxLayout({
            style_class: 'lxmusic-time-labels',
            x_expand: true,
        });
        this._timeCurrentLabel = new St.Label({text: '0:00'});
        this._timeTotalLabel   = new St.Label({text: '0:00'});
        times.add_child(this._timeCurrentLabel);
        times.add_child(new St.Label({text: '', x_expand: true})); // spacer
        times.add_child(this._timeTotalLabel);

        section.add_child(this._progressBar);
        section.add_child(times);
        this._popupBox.add_child(section);
    }

    _buildPopupLyric() {
        let section = new St.BoxLayout({
            vertical: true,
            style_class: 'lxmusic-lyric-section',
            x_expand: true,
        });
        this._lyricCurrentLabel = new St.Label({
            style_class: 'lxmusic-lyric-current',
            text: '',
            x_expand: true,
        });
        section.add_child(this._lyricCurrentLabel);
        this._popupBox.add_child(section);
    }

    _buildPopupControls() {
        let row = new St.BoxLayout({
            style_class: 'lxmusic-controls',
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
        });

        this._btnPrev = this._ctrlBtn(ICONS.PREV, 'lxmusic-ctrl-btn', () => {
            this._client.sendCommand('/skip-prev');
        });

        this._btnPlayPause = this._ctrlBtn(ICONS.PLAY, 'lxmusic-ctrl-btn play-btn', () => {
            this._client.sendCommand(
                this._status.status === 'playing' ? '/pause' : '/play'
            );
        });

        this._btnNext = this._ctrlBtn(ICONS.NEXT, 'lxmusic-ctrl-btn', () => {
            this._client.sendCommand('/skip-next');
        });

        row.add_child(this._btnPrev);
        row.add_child(this._btnPlayPause);
        row.add_child(this._btnNext);
        this._popupBox.add_child(row);
    }

    _ctrlBtn(label, styleClass, onClick) {
        let btn = new St.Button({
            label,
            style_class: styleClass,
            can_focus: true,
            track_hover: true,
        });
        btn.connect('clicked', onClick);
        return btn;
    }

    // -----------------------------------------------------------------------
    // Status update
    // -----------------------------------------------------------------------

    _onStatusUpdate(status) {
        this._status = status;

        if (status.status === 'disconnected' || status._error) {
            this._updateDisconnected();
            return;
        }

        const isPlaying = status.status === 'playing';
        const isPaused  = status.status === 'paused';
        const hasTrack  = !!(status.name);

        // Panel icon state
        this._iconLabel.style_class =
            `lxmusic-icon ${isPlaying ? 'playing' : isPaused ? 'paused' : 'disconnected'}`;

        // Panel text — prefer current lyric line when playing, else artist - title
        let text = 'LXMusic';
        if (hasTrack && isPlaying && status.lyricLineText)
            text = status.lyricLineText;
        else if (hasTrack)
            text = `${status.singer || ''} - ${status.name}`;
        this._panelLabel.text = this._truncate(text, PANEL_LABEL_MAX_LENGTH);

        // Popup metadata
        this._trackNameLabel.text = status.name || 'No track';
        this._artistLabel.text    = status.singer || '';
        this._albumLabel.text     = status.albumName || '';
        this._lyricCurrentLabel.text = status.lyricLineText || '';

        // Progress
        const dur = status.duration || 0;
        const pos = status.progress || 0;
        this._timeCurrentLabel.text = this._fmtTime(pos);
        this._timeTotalLabel.text   = this._fmtTime(dur);
        this._progressFill.style    = dur > 0
            ? `width: ${Math.round(Math.min(pos / dur, 1) * 100)}%;`
            : 'width: 0%;';

        // Play / Pause button
        this._btnPlayPause.label = isPlaying ? ICONS.PAUSE : ICONS.PLAY;

        this._popupBox.show();
        this._disconnectedLabel.hide();
    }

    _updateDisconnected() {
        this._iconLabel.style_class = 'lxmusic-icon disconnected';
        this._panelLabel.text = 'LXMusic';
        this._btnPlayPause.label = ICONS.PLAY;
        this._popupBox.hide();
        this._disconnectedLabel.show();
    }

    // -----------------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------------

    _truncate(text, max) {
        return text.length <= max ? text : text.slice(0, max - 1) + '…';
    }

    _fmtTime(seconds) {
        if (!seconds || seconds < 0) return '0:00';
        const m = Math.floor(seconds / 60);
        const s = Math.floor(seconds % 60);
        return `${m}:${String(s).padStart(2, '0')}`;
    }

    // -----------------------------------------------------------------------
    // Cleanup
    // -----------------------------------------------------------------------

    destroy() {
        this._client.stopPolling();
        super.destroy();
    }
}

// =============================================================================
// Extension entry point (GNOME Shell 45+ class-based API)
// =============================================================================

export default class LXMusicExtension extends Extension {

    enable() {
        log('[lxmusic-topbar] enabling');

        this._client = new LXMusicClient(API_BASE_URL);
        this._panelWidget = new LXMusicPanelWidget(this._client);

        Main.panel.addToStatusArea(
            'lxmusic-topbar',
            this._panelWidget,
            0,       // position index
            'left'   // left box (before app menu / clock)
        );

        // Load extension stylesheet from the extension directory
        this._loadStylesheet();
    }

    disable() {
        log('[lxmusic-topbar] disabling');

        this._unloadStylesheet();

        if (this._panelWidget) {
            this._panelWidget.destroy();
            this._panelWidget = null;
        }
        if (this._client) {
            this._client.destroy();
            this._client = null;
        }
    }

    // -------------------------------------------------------------------
    // Stylesheet helpers — `this.path` comes from the Extension base class
    // and points to the extension's install directory.
    // -------------------------------------------------------------------

    _loadStylesheet() {
        try {
            let theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
            let cssPath = GLib.build_filenamev([this.path, 'stylesheet.css']);
            theme.load_stylesheet(cssPath);
            log(`[lxmusic-topbar] loaded stylesheet: ${cssPath}`);
        } catch (e) {
            log(`[lxmusic-topbar] stylesheet load failed: ${e.message}`);
        }
    }

    _unloadStylesheet() {
        try {
            let theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
            let cssPath = GLib.build_filenamev([this.path, 'stylesheet.css']);
            theme.unload_stylesheet(cssPath);
        } catch (e) {
            log(`[lxmusic-topbar] stylesheet unload failed: ${e.message}`);
        }
    }
}
