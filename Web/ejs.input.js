(function () {
    // ==========================================
    // - EMULATORJS GAMEPAD BUG DEFENSIVE SHIELD -
    // Protects against: TypeError: Cannot read properties of undefined (reading 'id') at connected
    // Occurs when GamepadHandler dispatches connected with gamepadIndex (hardware device index)
    // while emulator.min.js erroneously indexes the dense gamepads array directly.
    // ==========================================
    function _jeWrapGamepadHandler(gpHandler) {
        if (!gpHandler || gpHandler.__jePatched) return;
        gpHandler.__jePatched = true;

        if (Array.isArray(gpHandler.gamepads) && !gpHandler.gamepads.__jePatched) {
            var rawArr = gpHandler.gamepads;
            try {
                gpHandler.gamepads = new Proxy(rawArr, {
                    get: function (target, prop, receiver) {
                        if (typeof prop === 'string' && /^\d+$/.test(prop)) {
                            var idx = parseInt(prop, 10);
                            if (idx in target && target[idx] !== undefined) {
                                return target[idx];
                            }
                            var found = target.find(function (g) {
                                return g && (g.index === idx || g.gamepadIndex === idx);
                            });
                            if (found) return found;
                            if (target.length > 0 && target[0]) return target[0];
                            return { id: 'Gamepad', index: idx, axes: [], buttons: {} };
                        }
                        if (prop === '__jePatched') return true;
                        return Reflect.get(target, prop, receiver);
                    }
                });
            } catch (_) { }
        }

        if (typeof gpHandler.dispatchEvent === 'function' && !gpHandler.dispatchEvent.__jeGuarded) {
            var origDispatch = gpHandler.dispatchEvent.bind(gpHandler);
            var guardedDispatch = function (name, arg) {
                try {
                    return origDispatch(name, arg);
                } catch (err) {
                    console.warn('[JellyEmu] Guarded GamepadHandler dispatchEvent error on ' + name + ':', err);
                }
            };
            guardedDispatch.__jeGuarded = true;
            gpHandler.dispatchEvent = guardedDispatch;
        }
    }
    window._jeWrapGamepadHandler = _jeWrapGamepadHandler;

    try {
        var _realEmulatorJS = window.EmulatorJS;
        Object.defineProperty(window, 'EmulatorJS', {
            configurable: true,
            enumerable: true,
            get: function () {
                return _realEmulatorJS;
            },
            set: function (Original) {
                if (typeof Original === 'function') {
                    _realEmulatorJS = function PatchedEmulatorJS() {
                        var inst = Reflect.construct(Original, arguments, PatchedEmulatorJS);
                        if (inst && inst.gamepad) {
                            _jeWrapGamepadHandler(inst.gamepad);
                        }
                        return inst;
                    };
                    _realEmulatorJS.prototype = Original.prototype;
                    try { Object.setPrototypeOf(_realEmulatorJS, Original); } catch (_) { }
                } else {
                    _realEmulatorJS = Original;
                }
            }
        });
    } catch (_) { }

    var _jeGpWatchTimer = setInterval(function () {
        if (window.EJS_emulator && window.EJS_emulator.gamepad) {
            _jeWrapGamepadHandler(window.EJS_emulator.gamepad);
        }
    }, 100);
    setTimeout(function () { clearInterval(_jeGpWatchTimer); }, 30000);

    var cfg = window.JellyEmuConfig || {};
    var itemId      = cfg.itemId      || '';
    var userId      = cfg.userId      || '';
    var savePostUrl = cfg.savePostUrl || '';
    var activeSlot  = cfg.activeSlot  || 1;
    var token       = cfg.token       || '';

    // - Helpers -
    function emu() { return window.EJS_emulator; }
    function gm()  { var e = emu(); return e ? e.gameManager : null; }
    function _jeEnsureBinary(data) { return window._jeEnsureBinary ? window._jeEnsureBinary(data) : data; }
    function openPopup(id)  { window._jeOpenPopup  && window._jeOpenPopup(id);  }
    function closePopup(id) { window._jeClosePopup && window._jeClosePopup(id); }
    function _isInputWindowOpen() {
        var el = document.getElementById('je-pop-inputmap') || document.getElementById('je-popup-input');
        return !!(el && (el.classList.contains('je-open') || el.classList.contains('open') || el.style.display === 'flex' || el.style.display === 'block'));
    }
    function jeFetch(url, options) {
        options = options || {};
        if (token) {
            options.headers = options.headers || {};
            options.headers['Authorization'] = 'MediaBrowser Token="' + token + '"';
        }
        if (window.JellyEmu && typeof window.JellyEmu.getUrl === 'function') {
            return fetch(window.JellyEmu.getUrl(url), options);
        }
        return fetch(url, options);
    }

    // ==========================================
    // - EMULATORJS SYSTEM INPUT SCHEMES -
    // Ref: https://github.com/EmulatorJS/EmulatorJS/blob/0b1c5e94d8df0db7509b211fb9ffc72d2805948a/data/src/emulator.js#L2817
    // ==========================================
    var HOTKEYS = [
        { id: 24, label: 'QUICK SAVE', description: 'Save state immediately' },
        { id: 25, label: 'QUICK LOAD', description: 'Load state immediately' },
        { id: 26, label: 'CHANGE SLOT', description: 'Cycle active save state slot' },
        { id: 27, label: 'FAST FORWARD', description: 'Toggle fast forward emulation' },
        { id: 28, label: 'REWIND', description: 'Rewind gameplay in real time' },
        { id: 29, label: 'SLOW MOTION', description: 'Toggle slow motion gameplay' },
        { id: 30, label: 'EXIT GAME', description: 'Exit emulation and return to Jellyfin' },
        { id: 31, label: 'PAUSE / RESUME', description: 'Pause or resume emulation' },
        { id: 32, label: 'RESTART GAME', description: 'Restart / reset current game' },
        { id: 33, label: 'MUTE AUDIO', description: 'Toggle audio mute on/off' },
        { id: 34, label: 'SCREENSHOT', description: 'Capture in-game screenshot' },
        { id: 35, label: 'FULLSCREEN', description: 'Toggle fullscreen display' }
    ];

    // ==========================================
    // - BACKEND SINGLE SOURCE OF TRUTH SCHEME -
    // Initialized from window.JellyEmuConfig.inputScheme and synchronized via /jellyemu/input/schemes
    // ==========================================
    var _activeBackendScheme = (window.JellyEmuConfig && window.JellyEmuConfig.inputScheme) || null;
    var SYSTEM_SCHEMES = {};
    if (_activeBackendScheme && _activeBackendScheme.id) {
        SYSTEM_SCHEMES[_activeBackendScheme.id] = _activeBackendScheme;
    }

    // Generic fallback for offline or uninitialized state
    SYSTEM_SCHEMES['default'] = {
        name: 'Standard Controller',
        buttons: [
            { id: 8, label: 'A' }, { id: 0, label: 'B' }, { id: 9, label: 'X' }, { id: 1, label: 'Y' },
            { id: 2, label: 'SELECT' }, { id: 3, label: 'START' },
            { id: 4, label: 'UP' }, { id: 5, label: 'DOWN' }, { id: 6, label: 'LEFT' }, { id: 7, label: 'RIGHT' },
            { id: 10, label: 'L1' }, { id: 11, label: 'R1' }
        ],
        analogAxes: []
    };

    var _jeCoreOrTagToScheme = {
        'melonds': 'nds', 'desmume': 'nds', 'desmume2015': 'nds', 'nds': 'nds', 'nintendo ds': 'nds', 'ds': 'nds',
        'mgba': 'gba', 'vba_next': 'gba', 'gba': 'gba', 'game boy advance': 'gba',
        'gambatte': 'gb', 'sameboy': 'gb', 'gb': 'gb', 'gbc': 'gb', 'game boy': 'gb', 'game boy color': 'gb',
        'nestopia': 'nes', 'fceumm': 'nes', 'nes': 'nes', 'famicom': 'nes',
        'snes9x': 'snes', 'bsnes': 'snes', 'snes9x2010': 'snes', 'snes9x2005': 'snes', 'snes': 'snes', 'super nintendo': 'snes',
        'mupen64plus_next': 'n64', 'parallel_n64': 'n64', 'n64': 'n64', 'nintendo 64': 'n64',
        'beetle_vb': 'vb', 'vb': 'vb', 'virtual boy': 'vb',
        'genesis_plus_gx': 'segaMD', 'genesis_plus_gx_wide': 'segaMD', 'picodrive': 'segaMD', 'segamd': 'segaMD', 'genesis': 'segaMD', 'sega genesis': 'segaMD', 'mega drive': 'segaMD',
        'smsplus': 'segaMS', 'segams': 'segaMS', 'master system': 'segaMS',
        'segagg': 'segaGG', 'game gear': 'segaGG',
        'yabause': 'segaSaturn', 'saturn': 'segaSaturn', 'sega saturn': 'segaSaturn',
        'pcsx_rearmed': 'psx', 'mednafen_psx_hw': 'psx', 'psx': 'psx', 'playstation': 'psx', 'ps1': 'psx',
        'ppsspp': 'psp', 'psp': 'psp', 'playstation portable': 'psp'
    };

    function _jeResolveSchemeKey(input) {
        if (!input) return '';
        var s = String(input).toLowerCase().trim();
        if (_jeCoreOrTagToScheme[s]) return _jeCoreOrTagToScheme[s];
        var clean = s.replace(/_/g, ' ');
        if (_jeCoreOrTagToScheme[clean]) return _jeCoreOrTagToScheme[clean];
        return s;
    }

    function getActiveControlScheme() {
        if (_activeBackendScheme && _activeBackendScheme.id) {
            return _activeBackendScheme.id;
        }
        var e = emu();
        if (e && typeof e.getControlScheme === 'function') {
            try {
                var cs = e.getControlScheme();
                if (cs && SYSTEM_SCHEMES[cs]) return cs;
                var mappedCs = _jeResolveSchemeKey(cs);
                if (mappedCs && SYSTEM_SCHEMES[mappedCs]) return mappedCs;
            } catch (err) {}
        }
        var core = (window.EJS_core || '').toLowerCase();
        var mappedCore = _jeResolveSchemeKey(core);
        if (mappedCore && SYSTEM_SCHEMES[mappedCore]) return mappedCore;

        var tag = (window.EJS_platformTag || '').toLowerCase().trim();
        var mappedTag = _jeResolveSchemeKey(tag);
        if (mappedTag && SYSTEM_SCHEMES[mappedTag]) return mappedTag;

        if (mappedCore) return mappedCore;
        if (mappedTag) return mappedTag;
        return 'default';
    }

    function getActiveSchemeDefinition() {
        var key = getActiveControlScheme();
        return SYSTEM_SCHEMES[key] || SYSTEM_SCHEMES['default'];
    }

    function getActiveInputButtons() {
        var scheme = getActiveSchemeDefinition();
        var buttons = (scheme && scheme.buttons) ? scheme.buttons.slice() : [];
        var hasHotkeys = buttons.some(function (b) { return b.id >= 24; });
        if (!hasHotkeys) {
            buttons = buttons.concat(HOTKEYS);
        }
        return buttons;
    }

    function getActiveInputMap() {
        var buttons = getActiveInputButtons();
        var map = {};
        for (var i = 0; i < buttons.length; i++) {
            map[buttons[i].id] = buttons[i].label;
        }
        return map;
    }

    function _jeIsN64() {
        return getActiveControlScheme() === 'n64';
    }

    // - Hotkey handlers -
    var _jeActiveSlot = activeSlot;

    function _jeNotify(payload) {
        if (!payload) return;
        try {
            window.dispatchEvent(new CustomEvent('jellyemu:notify', { detail: payload }));
        } catch (_) {}
    }

    function _jeHotkeyAction(idx) {
        switch (idx) {
            case 24: // Quick Save
                var g = gm(); if (!g) return;
                var saveSlot = _jeActiveSlot;
                _jeNotify({ message: 'Saving State...', subtext: 'Slot ' + saveSlot, icon: 'save', variant: 'info' });
                Promise.resolve(g.getState()).then(function (rawState) {
                    var state = _jeEnsureBinary(rawState);
                    if (!state) {
                        _jeNotify({ message: 'Save Failed', subtext: 'Empty state data', icon: 'save', variant: 'danger' });
                        return;
                    }
                    var saveHeaders = { 'Content-Type': 'application/octet-stream' };
                    jeFetch('/jellyemu/save/' + itemId + '/' + userId + '?slot=' + saveSlot, {
                        method: 'POST', headers: saveHeaders, body: state
                    }).then(function (r) {
                        if (!r.ok) throw new Error('Save rejected');
                        _jeNotify({ message: 'State Saved', subtext: 'Saved to Slot ' + saveSlot, icon: 'save', variant: 'success' });
                        var canvas = document.querySelector('canvas.ejs_canvas') || document.querySelector('canvas');
                        if (canvas) {
                            try {
                                var ssHeaders = { 'Content-Type': 'application/json' };
                                jeFetch('/jellyemu/save-screenshot/' + itemId + '/' + userId + '/' + saveSlot, {
                                    method: 'POST', headers: ssHeaders,
                                    body: JSON.stringify({ dataUrl: canvas.toDataURL('image/png') })
                                }).catch(function () {});
                            } catch (e) {}
                        }
                    }).catch(function (err) {
                        console.error('[JellyEmu] Quick save failed:', err);
                        _jeNotify({ message: 'Save Failed', subtext: 'Slot ' + saveSlot, icon: 'save', variant: 'danger' });
                    });
                });
                break;
            case 25: // Quick Load
                var loadSlot = _jeActiveSlot;
                _jeNotify({ message: 'Loading State...', subtext: 'Slot ' + loadSlot, icon: 'load', variant: 'info' });
                jeFetch('/jellyemu/save/' + itemId + '/' + userId + '?slot=' + loadSlot)
                    .then(function (r) { if (!r.ok) throw new Error('No save'); return r.arrayBuffer(); })
                    .then(function (buf) {
                        var g = gm();
                        if (g) {
                            g.loadState(new Uint8Array(buf));
                            _jeNotify({ message: 'State Loaded', subtext: 'Loaded Slot ' + loadSlot, icon: 'load', variant: 'success' });
                        }
                    })
                    .catch(function (err) {
                        console.warn('[JellyEmu] Quick load failed:', err);
                        _jeNotify({ message: 'No Save Found', subtext: 'Slot ' + loadSlot + ' is empty', icon: 'load', variant: 'warning' });
                    });
                break;
            case 26: // Change Slot
                _jeActiveSlot = (_jeActiveSlot % 5) + 1;
                console.log('[JellyEmu] Active save slot ->', _jeActiveSlot);
                _jeNotify({ message: 'Active Save Slot', subtext: 'Switched to Slot ' + _jeActiveSlot, icon: 'slot', variant: 'accent' });
                break;
            case 27: // Fast Forward
                window._jeFFActive = !window._jeFFActive;
                if (window._jeFFActive) {
                    window._jeSlowActive = false;
                    var gsOff = gm(); if (gsOff && gsOff.toggleSlowMotion) gsOff.toggleSlowMotion(0);
                    var slowBtnOff = document.getElementById('je-btn-slow');
                    if (slowBtnOff) slowBtnOff.classList.remove('je-active');
                    _jeNotify({ message: 'Fast Forward: ON', subtext: 'Speed boosted', icon: 'fastforward', variant: 'warning' });
                } else {
                    _jeNotify({ message: 'Fast Forward: OFF', subtext: 'Normal speed restored', icon: 'fastforward', variant: 'default' });
                }
                var gff = gm(); if (gff && gff.toggleFastForward) gff.toggleFastForward(window._jeFFActive ? 1 : 0);
                var ffBtn = document.getElementById('je-btn-ff');
                if (ffBtn) ffBtn.classList.toggle('je-active', window._jeFFActive);
                try {
                    window.dispatchEvent(new CustomEvent('jellyemu:speed-changed', {
                        detail: { ff: !!window._jeFFActive, slow: !!window._jeSlowActive }
                    }));
                } catch (_) {}
                break;
            case 28: // Rewind
                var gr = gm(); if (gr && gr.toggleRewind) gr.toggleRewind(1);
                _jeNotify({ message: 'Rewinding...', subtext: 'Rewinding gameplay', icon: 'rewind', variant: 'info' });
                break;
            case 29: // Slow Motion
                window._jeSlowActive = !window._jeSlowActive;
                if (window._jeSlowActive) {
                    window._jeFFActive = false;
                    var gffOff = gm(); if (gffOff && gffOff.toggleFastForward) gffOff.toggleFastForward(0);
                    var ffBtnOff = document.getElementById('je-btn-ff');
                    if (ffBtnOff) ffBtnOff.classList.remove('je-active');
                    _jeNotify({ message: 'Slow Motion: ON', subtext: 'Speed reduced', icon: 'slowmotion', variant: 'accent' });
                } else {
                    _jeNotify({ message: 'Slow Motion: OFF', subtext: 'Normal speed restored', icon: 'slowmotion', variant: 'default' });
                }
                var gs = gm(); if (gs && gs.toggleSlowMotion) gs.toggleSlowMotion(window._jeSlowActive ? 1 : 0);
                var slowBtn = document.getElementById('je-btn-slow');
                if (slowBtn) slowBtn.classList.toggle('je-active', window._jeSlowActive);
                try {
                    window.dispatchEvent(new CustomEvent('jellyemu:speed-changed', {
                        detail: { ff: !!window._jeFFActive, slow: !!window._jeSlowActive }
                    }));
                } catch (_) {}
                break;
            case 30: // Exit Game
                console.log('[JellyEmu Input] Exit Game triggered via hotkey/combo');
                _jeNotify({ message: 'Exiting Game...', subtext: 'Closing session', icon: 'exit', variant: 'default' });
                if (window.EJS_onExit) {
                    window.EJS_onExit();
                } else if (typeof window.jeExit === 'function') {
                    window.jeExit();
                }
                break;
            case 31: // Pause / Resume
                if (typeof window.togglePause === 'function') {
                    window.togglePause();
                } else {
                    var gp = gm();
                    if (gp) {
                        if (gp.paused) {
                            if (typeof gp.play === 'function') gp.play();
                            else if (typeof gp.resume === 'function') gp.resume();
                            _jeNotify({ message: 'Emulation Resumed', subtext: 'Gameplay active', icon: 'play', variant: 'success' });
                        } else {
                            if (typeof gp.pause === 'function') gp.pause();
                            _jeNotify({ message: 'Emulation Paused', subtext: 'Gameplay paused', icon: 'pause', variant: 'warning' });
                        }
                    }
                }
                break;
            case 32: // Restart Game
                _jeNotify({ message: 'Restarting Game...', subtext: 'Resetting emulator core', icon: 'restart', variant: 'warning' });
                if (typeof window.jeRestart === 'function') {
                    window.jeRestart();
                } else {
                    var grs = gm();
                    if (grs && typeof grs.restart === 'function') grs.restart();
                    else window.location.reload();
                }
                break;
            case 33: // Mute Audio
                if (typeof window.toggleMute === 'function') {
                    window.toggleMute();
                } else {
                    var ge = gm();
                    if (ge) {
                        ge.volume = (ge.volume > 0 ? 0 : 1);
                        _jeNotify({
                            message: ge.volume === 0 ? 'Audio Muted' : 'Audio Unmuted',
                            icon: ge.volume === 0 ? 'mute' : 'unmute',
                            variant: ge.volume === 0 ? 'default' : 'info'
                        });
                    }
                }
                break;
            case 34: // Screenshot
                if (typeof window.jeTakeScreenshot === 'function') {
                    window.jeTakeScreenshot();
                } else {
                    _jeNotify({ message: 'Screenshot Captured', icon: 'screenshot', variant: 'success' });
                }
                break;
            case 35: // Fullscreen
                if (!document.fullscreenElement) {
                    (document.body || document.documentElement).requestFullscreen().then(function () {
                        _jeNotify({ message: 'Fullscreen Enabled', icon: 'fullscreen', variant: 'info' });
                    }).catch(function () {});
                } else {
                    if (document.exitFullscreen) {
                        document.exitFullscreen().then(function () {
                            _jeNotify({ message: 'Fullscreen Exited', icon: 'exitfullscreen', variant: 'default' });
                        }).catch(function () {});
                    }
                }
                break;
        }
    }

    // - Key code → display name -
    var keyCodeMap = {
        8:'Backspace',9:'Tab',13:'Enter',16:'Shift',17:'Ctrl',18:'Alt',
        19:'Pause',20:'Caps Lock',27:'Escape',32:'Space',33:'Page Up',
        34:'Page Down',35:'End',36:'Home',37:'← Left',38:'↑ Up',
        39:'→ Right',40:'↓ Down',45:'Insert',46:'Delete',
        48:'0',49:'1',50:'2',51:'3',52:'4',53:'5',54:'6',55:'7',56:'8',57:'9',
        65:'A',66:'B',67:'C',68:'D',69:'E',70:'F',71:'G',72:'H',73:'I',74:'J',
        75:'K',76:'L',77:'M',78:'N',79:'O',80:'P',81:'Q',82:'R',83:'S',84:'T',
        85:'U',86:'V',87:'W',88:'X',89:'Y',90:'Z',
        96:'Num 0',97:'Num 1',98:'Num 2',99:'Num 3',100:'Num 4',
        101:'Num 5',102:'Num 6',103:'Num 7',104:'Num 8',105:'Num 9',
        106:'Num *',107:'Num +',109:'Num -',110:'Num .',111:'Num /',
        112:'F1',113:'F2',114:'F3',115:'F4',116:'F5',117:'F6',
        118:'F7',119:'F8',120:'F9',121:'F10',122:'F11',123:'F12',
        144:'Num Lock',145:'Scroll Lock',
        186:';',187:'=',188:',',189:'-',190:'.',191:'/',
        192:'`',219:'[',220:'\\',221:']',222:"'"
    };

    var _jeGpLabels = {
        'BUTTON_1':'A / Cross','BUTTON_2':'B / Circle',
        'BUTTON_3':'X / Square','BUTTON_4':'Y / Triangle',
        'LEFT_TOP_SHOULDER':'LB / L1','RIGHT_TOP_SHOULDER':'RB / R1',
        'LEFT_BOTTOM_SHOULDER':'LT / L2','RIGHT_BOTTOM_SHOULDER':'RT / R2',
        'SELECT':'Select / Back','START':'Start',
        'LEFT_STICK':'L3','RIGHT_STICK':'R3',
        'DPAD_UP':'D-Up','DPAD_DOWN':'D-Down','DPAD_LEFT':'D-Left','DPAD_RIGHT':'D-Right',
        'LEFT_STICK_X:+1':'L-Stick →','LEFT_STICK_X:-1':'L-Stick ←',
        'LEFT_STICK_Y:+1':'L-Stick ↓','LEFT_STICK_Y:-1':'L-Stick ↑',
        'RIGHT_STICK_X:+1':'R-Stick →','RIGHT_STICK_X:-1':'R-Stick ←',
        'RIGHT_STICK_Y:+1':'R-Stick ↓','RIGHT_STICK_Y:-1':'R-Stick ↑'
    };
    function _jeSplitCombo(str) {
        if (!str) return [];
        var parts = [];
        var current = '';
        for (var i = 0; i < str.length; i++) {
            if (str[i] === '+' && (i === 0 || str[i - 1] !== ':')) {
                if (current) parts.push(current);
                current = '';
            } else {
                current += str[i];
            }
        }
        if (current) parts.push(current);
        return parts;
    }

    function _jeGpName(s) {
        if (!s) return '—';
        if (_jeGpLabels[s]) return _jeGpLabels[s];
        var parts = _jeSplitCombo(s);
        if (parts.length > 1) {
            return parts.map(function (p) { return _jeGpLabels[p] || p; }).join(' + ');
        }
        return _jeGpLabels[s] || s;
    }
    function _jeKeyName(code){ if (!code) return '—'; return keyCodeMap[code] || ('Key ' + code); }

    // - Button index → EJS label
    var _jeButtonIndexToLabel = [
        'BUTTON_1','BUTTON_2','BUTTON_3','BUTTON_4',
        'LEFT_TOP_SHOULDER','RIGHT_TOP_SHOULDER',
        'LEFT_BOTTOM_SHOULDER','RIGHT_BOTTOM_SHOULDER',
        'SELECT','START','LEFT_STICK','RIGHT_STICK',
        'DPAD_UP','DPAD_DOWN','DPAD_LEFT','DPAD_RIGHT'
    ];
    function _jeButtonLabel(bi) {
        return bi < _jeButtonIndexToLabel.length ? _jeButtonIndexToLabel[bi] : ('GAMEPAD_' + bi);
    }

    // - Axis index → EJS axis name
    var _jeAxisNames = ['LEFT_STICK_X','LEFT_STICK_Y','RIGHT_STICK_X','RIGHT_STICK_Y'];
    function _jeAxisLabel(ai, val) {
        var name = ai < _jeAxisNames.length ? _jeAxisNames[ai] : ('EXTRA_STICK_' + ai);
        return name + (val > 0 ? ':+1' : ':-1');
    }

    var _jeDefaultHotkeyBinds = {
        24: { kb1: 49,  kb2: 0, gp1: '', gp2: '', activation: 'press', holdDuration: 5 },
        25: { kb1: 50,  kb2: 0, gp1: '', gp2: '', activation: 'press', holdDuration: 5 },
        26: { kb1: 51,  kb2: 0, gp1: '', gp2: '', activation: 'press', holdDuration: 5 },
        27: { kb1: 107, kb2: 9, gp1: '', gp2: '', activation: 'press', holdDuration: 5 },
        28: { kb1: 8,   kb2: 0, gp1: '', gp2: '', activation: 'press', holdDuration: 5 },
        29: { kb1: 109, kb2: 0, gp1: '', gp2: '', activation: 'press', holdDuration: 5 },
        30: { kb1: 27,  kb2: 0, gp1: '', gp2: '', activation: 'press', holdDuration: 5 },
        31: { kb1: 32,  kb2: 80, gp1: '', gp2: '', activation: 'press', holdDuration: 5 },
        32: { kb1: 115, kb2: 0, gp1: '', gp2: '', activation: 'press', holdDuration: 5 },
        33: { kb1: 77,  kb2: 0, gp1: '', gp2: '', activation: 'press', holdDuration: 5 },
        34: { kb1: 123, kb2: 0, gp1: '', gp2: '', activation: 'press', holdDuration: 5 },
        35: { kb1: 70,  kb2: 122, gp1: '', gp2: '', activation: 'press', holdDuration: 5 }
    };

    function _jeGetDefaultBindingsForPlayer(playerIdx) {
        playerIdx = (typeof playerIdx === 'number') ? playerIdx : 0;
        var schemeDef = getActiveSchemeDefinition();
        var result = {};
        if (schemeDef && schemeDef.playerDefaultBindings && schemeDef.playerDefaultBindings[playerIdx]) {
            result = JSON.parse(JSON.stringify(schemeDef.playerDefaultBindings[playerIdx]));
        } else if (playerIdx === 0 && schemeDef && schemeDef.defaultBindings && Object.keys(schemeDef.defaultBindings).length > 0) {
            result = JSON.parse(JSON.stringify(schemeDef.defaultBindings));
        } else if (playerIdx > 0 && schemeDef && schemeDef.defaultBindings && Object.keys(schemeDef.defaultBindings).length > 0) {
            // For Player 2+, default gamepad buttons mirror scheme defaults so Controller 2 works out of the box,
            // while keyboard bindings default to 0 to prevent Player 1 keyboard inputs from clashing with Player 2.
            var baseDefs = schemeDef.defaultBindings;
            for (var bKey in baseDefs) {
                if (baseDefs.hasOwnProperty(bKey)) {
                    var bVal = baseDefs[bKey];
                    result[bKey] = {
                        kb1: 0,
                        kb2: 0,
                        gp1: bVal.gp1 || '',
                        gp2: bVal.gp2 || '',
                        activation: bVal.activation || 'press',
                        holdDuration: bVal.holdDuration || 5
                    };
                }
            }
        }
        var buttons = getActiveInputButtons();
        for (var i = 0; i < buttons.length; i++) {
            var id = buttons[i].id;
            if (!result[id]) {
                result[id] = _jeDefaultHotkeyBinds[id]
                    ? JSON.parse(JSON.stringify(_jeDefaultHotkeyBinds[id]))
                    : { kb1: 0, kb2: 0, gp1: '', gp2: '', activation: 'press', holdDuration: 5 };
            }
        }
        return result;
    }

    function _jeGetDefaultBindings() {
        return _jeGetDefaultBindingsForPlayer(0);
    }

    // - Live multi-player binding maps (limited to 2 players) -
    var _jePlayerBindings = { 0: {}, 1: {} };
    var _jeBindings = {};

    function _jeEnsureBinding(idx, playerIdx) {
        playerIdx = (typeof playerIdx === 'number') ? playerIdx : 0;
        if (!_jePlayerBindings[playerIdx]) {
            _jePlayerBindings[playerIdx] = _jeGetDefaultBindingsForPlayer(playerIdx);
        }
        if (!_jePlayerBindings[playerIdx][idx] || typeof _jePlayerBindings[playerIdx][idx] !== 'object') {
            var defaults = _jeGetDefaultBindingsForPlayer(playerIdx);
            _jePlayerBindings[playerIdx][idx] = (defaults && defaults[idx])
                ? JSON.parse(JSON.stringify(defaults[idx]))
                : (_jeDefaultHotkeyBinds[idx]
                    ? JSON.parse(JSON.stringify(_jeDefaultHotkeyBinds[idx]))
                    : { kb1: 0, kb2: 0, gp1: '', gp2: '', activation: 'press', holdDuration: 5 });
        }
        var b = _jePlayerBindings[playerIdx][idx];
        if (b.kb1 === undefined) b.kb1 = 0;
        if (b.kb2 === undefined) b.kb2 = 0;
        if (b.gp1 === undefined) b.gp1 = '';
        if (b.gp2 === undefined) b.gp2 = '';
        if (!b.activation) b.activation = 'press';
        if (!b.holdDuration) b.holdDuration = 5;
        if (playerIdx === 0) {
            _jeBindings[idx] = b;
        }
        return b;
    }

    function _jeLoadBindings(serverPrefs) {
        var def0 = _jeGetDefaultBindingsForPlayer(0);
        var def1 = _jeGetDefaultBindingsForPlayer(1);

        _jePlayerBindings = {
            0: JSON.parse(JSON.stringify(def0)),
            1: JSON.parse(JSON.stringify(def1))
        };

        try {
            var raw = (serverPrefs && (serverPrefs.controls || serverPrefs.jeBindings))
                ? (serverPrefs.controls || serverPrefs.jeBindings)
                : (cfg.customBindings || (window.JellyEmuConfig && window.JellyEmuConfig.customBindings) || null);
            var saved = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
            if (saved && typeof saved === 'object') {
                var isMulti = saved['0'] && typeof saved['0'] === 'object' && saved['0'].kb1 === undefined && saved['0'].gp1 === undefined;
                if (isMulti) {
                    Object.keys(saved).forEach(function (pKey) {
                        var pNum = parseInt(pKey, 10);
                        if (!isNaN(pNum) && _jePlayerBindings[pNum]) {
                            var pData = saved[pKey];
                            Object.keys(pData).forEach(function (bKey) {
                                var bId = parseInt(bKey, 10);
                                if (!isNaN(bId)) {
                                    _jePlayerBindings[pNum][bId] = {
                                        kb1: pData[bKey].kb1 !== undefined ? pData[bKey].kb1 : (_jePlayerBindings[pNum][bId]?.kb1 || 0),
                                        kb2: pData[bKey].kb2 !== undefined ? pData[bKey].kb2 : (_jePlayerBindings[pNum][bId]?.kb2 || 0),
                                        gp1: pData[bKey].gp1 !== undefined ? pData[bKey].gp1 : (_jePlayerBindings[pNum][bId]?.gp1 || ''),
                                        gp2: pData[bKey].gp2 !== undefined ? pData[bKey].gp2 : (_jePlayerBindings[pNum][bId]?.gp2 || ''),
                                        activation: pData[bKey].activation || (_jePlayerBindings[pNum][bId]?.activation || 'press'),
                                        holdDuration: pData[bKey].holdDuration || (_jePlayerBindings[pNum][bId]?.holdDuration || 5)
                                    };
                                }
                            });
                        }
                    });
                } else {
                    Object.keys(saved).forEach(function (k) {
                        var numKey = parseInt(k, 10);
                        if (!isNaN(numKey)) {
                            _jePlayerBindings[0][numKey] = {
                                kb1: saved[k].kb1 !== undefined ? saved[k].kb1 : (_jePlayerBindings[0][numKey]?.kb1 || 0),
                                kb2: saved[k].kb2 !== undefined ? saved[k].kb2 : (_jePlayerBindings[0][numKey]?.kb2 || 0),
                                gp1: saved[k].gp1 !== undefined ? saved[k].gp1 : (_jePlayerBindings[0][numKey]?.gp1 || ''),
                                gp2: saved[k].gp2 !== undefined ? saved[k].gp2 : (_jePlayerBindings[0][numKey]?.gp2 || ''),
                                activation: saved[k].activation || (_jePlayerBindings[0][numKey]?.activation || 'press'),
                                holdDuration: saved[k].holdDuration || (_jePlayerBindings[0][numKey]?.holdDuration || 5)
                            };
                        }
                    });
                }
            }
        } catch (e) {
            console.warn('[JellyEmu] Error parsing saved bindings:', e);
        }

        _jeBindings = _jePlayerBindings[0];
        window._jeBindings = _jeBindings;
        window._jePlayerBindings = _jePlayerBindings;

        var buttons = getActiveInputButtons();
        for (var p = 0; p < 2; p++) {
            for (var i = 0; i < buttons.length; i++) {
                _jeEnsureBinding(buttons[i].id, p);
            }
        }

        if (_jeIsN64()) {
            [4, 5, 6, 7].forEach(function (i) {
                for (var p = 0; p < 2; p++) {
                    if (_jePlayerBindings[p] && _jePlayerBindings[p][i] && _jePlayerBindings[p][i].gp2 && _jePlayerBindings[p][i].gp2.indexOf('LEFT_STICK') !== -1) {
                        _jePlayerBindings[p][i].gp2 = '';
                    }
                }
            });
        }
    }
    _jeLoadBindings(null);

    function _jeDisableEjsControls() {
        var e = window.EJS_emulator;
        if (!e) return;
        if (e.controls) {
            for (var p = 0; p < 4; p++) {
                var ejsControls = e.controls[p];
                if (ejsControls) {
                    Object.keys(ejsControls).forEach(function (k) {
                        if (ejsControls[k] && typeof ejsControls[k] === 'object') {
                            ejsControls[k].value = 0;
                            ejsControls[k].value2 = '';
                            if (ejsControls[k].default_value !== undefined) ejsControls[k].default_value = 0;
                            if (ejsControls[k].default_value2 !== undefined) ejsControls[k].default_value2 = '';
                        }
                    });
                }
            }
        }
        if (typeof e.keyChange === 'function' && !e.keyChange.__jePatched) {
            e.keyChange = function () {};
            e.keyChange.__jePatched = true;
        }
    }

    // Apply live dynamic bindings into running engine without page reload
    function _jeApplyNewBindings(newPlayerMap) {
        if (!newPlayerMap || typeof newPlayerMap !== 'object') return;
        try {
            var isMulti = newPlayerMap['0'] && typeof newPlayerMap['0'] === 'object' && newPlayerMap['0'].kb1 === undefined && newPlayerMap['0'].gp1 === undefined;
            if (isMulti) {
                _jePlayerBindings = JSON.parse(JSON.stringify(newPlayerMap));
            } else {
                _jePlayerBindings = {
                    0: JSON.parse(JSON.stringify(newPlayerMap)),
                    1: _jeGetDefaultBindingsForPlayer(1)
                };
            }
            _jeBindings = _jePlayerBindings[0] || {};
            window._jePlayerBindings = _jePlayerBindings;
            window._jeBindings = _jeBindings;

            var buttons = getActiveInputButtons();
            for (var p = 0; p < 2; p++) {
                for (var i = 0; i < buttons.length; i++) {
                    _jeEnsureBinding(buttons[i].id, p);
                }
            }

            // Clear EJS internal controls so they never execute cleared or default inputs
            _jeDisableEjsControls();

            // Release any held simulation inputs in the gameManager
            var g = gm();
            if (g && typeof g.simulateInput === 'function') {
                for (var pl = 0; pl < 4; pl++) {
                    for (var bi = 0; bi < buttons.length; bi++) {
                        try { g.simulateInput(pl, buttons[bi].id, 0); } catch (_) {}
                    }
                }
            }

            // Clear debounce simulation states and keyboard down states on rebind
            _jeGpActiveState = {};
            _jeSimulatedState = {};
            _jeComboTriggered = {};
            _jeKbDown = {};
            console.log('[JellyEmu Input] Live bindings updated in running engine:', _jePlayerBindings);
        } catch (e) {
            console.error('[JellyEmu Input] Error applying live bindings:', e);
        }
    }
    window._jeApplyNewBindings = _jeApplyNewBindings;

    window.addEventListener('jellyemu:bindings-changed', function (ev) {
        if (ev && ev.detail) {
            _jeApplyNewBindings(ev.detail);
        } else if (window._jePlayerBindings) {
            _jeApplyNewBindings(window._jePlayerBindings);
        }
    });

    if (userId) {
        var prefHeaders = {};
        if (token) prefHeaders['Authorization'] = 'MediaBrowser Token="' + token + '"';
        var cItemId = (window.JellyEmuConfig && window.JellyEmuConfig.itemId) ? encodeURIComponent(window.JellyEmuConfig.itemId) : '';
        var cPlatform = (window.JellyEmuConfig && window.JellyEmuConfig.platformTag) || window.EJS_platformTag || '';
        var consoleKey = getActiveControlScheme();
        var platformQuery = consoleKey || cPlatform;
        jeFetch('/jellyemu/prefs/' + userId + '/effective?itemId=' + cItemId + '&platform=' + encodeURIComponent(platformQuery))
            .then(function (r) { if (r.ok) return r.json(); })
            .then(function (data) {
                if (data && (data.jeBindings || data.controls || data.playerBindings)) {
                    _jeLoadBindings(data);
                    if (document.getElementById('je-tab-kb')) {
                        buildKeyboardBinds();
                        buildGamepadBinds();
                    }
                }
            })
            .catch(function (err) { console.warn('[JellyEmu] Failed to load bindings:', err); });
    }

    // - Synchronize controller schemes from backend (single source of truth) -
    function _jeSyncSchemesFromBackend() {
        var platformOrCore = (window.JellyEmuConfig && window.JellyEmuConfig.platformTag) || window.EJS_platformTag || window.EJS_core || '';
        var endpoint = platformOrCore ? ('/jellyemu/input/schemes/' + encodeURIComponent(platformOrCore)) : '/jellyemu/input/schemes';

        jeFetch(endpoint)
            .then(function (r) { if (r.ok) return r.json(); })
            .then(function (data) {
                if (!data) return;
                if (data.hotkeys && Array.isArray(data.hotkeys)) {
                    HOTKEYS = data.hotkeys;
                }
                if (data.scheme) {
                    _activeBackendScheme = data.scheme;
                    SYSTEM_SCHEMES[data.scheme.id] = data.scheme;
                } else if (data.schemes) {
                    Object.keys(data.schemes).forEach(function (k) {
                        SYSTEM_SCHEMES[k] = data.schemes[k];
                    });
                    var activeKey = getActiveControlScheme();
                    if (data.schemes[activeKey]) {
                        _activeBackendScheme = data.schemes[activeKey];
                    }
                }
                _jeLoadBindings(null);
                if (document.getElementById('je-tab-kb') && _popupOpen()) {
                    buildKeyboardBinds();
                    buildGamepadBinds(true);
                }
                console.log('[JellyEmu] Controller schemes synchronized from backend');
            })
            .catch(function (err) {
                console.warn('[JellyEmu] Backend controller schemes sync skipped:', err);
            });
    }
    _jeSyncSchemesFromBackend();

    var _jeSimulatedState = {};
    var _jeHoldTimers = {};
    var _jeHoldActive = {};

    function _jeExecuteInput(idx, pressed, playerIdx) {
        if (idx >= 24) {
            if (pressed) _jeHotkeyAction(idx);
            return;
        }
        var g = gm();
        if (!g) { return; }
        if (typeof g.simulateInput !== 'function') { return; }

        var boolPressed = !!pressed;
        var simKey = playerIdx + ':' + idx;
        if (_jeSimulatedState[simKey] === boolPressed) {
            return;
        }
        _jeSimulatedState[simKey] = boolPressed;

        if (_isInputWindowOpen()) {
            var mapName = getActiveInputMap()[idx] || ('ID ' + idx);
            console.log('[JellyEmu Input] _jeExecuteInput | P' + (playerIdx + 1) + ' Index:', idx, '(' + mapName + ') | Pressed:', boolPressed);
        }

        var isAnalog = (idx >= 16 && idx <= 23);
        var simVal = boolPressed ? (isAnalog ? 32767 : 1) : 0;

        if (typeof window._jeSendNetplayInput === 'function' && window._jeSendNetplayInput(idx, simVal, playerIdx)) {
            return;
        }

        try {
            g.simulateInput(playerIdx, idx, simVal);
        } catch (e) {
            console.warn('[JellyEmu Input] simulateInput error:', e);
        }
    }

    // - simulateInput bridge with Multi-Player, Hold (duration), and Combo support -
    function _jeSimulate(idx, pressed, playerIdx) {
        playerIdx = (typeof playerIdx === 'number') ? playerIdx : 0;
        var allBinds = window._jePlayerBindings || _jePlayerBindings;
        var pBinds = (allBinds && allBinds[playerIdx]) ? allBinds[playerIdx] : (window._jeBindings || _jeBindings);
        var bind = pBinds ? pBinds[idx] : null;
        var actType = (bind && bind.activation) ? bind.activation : 'press';
        var holdSec = (bind && bind.holdDuration) ? bind.holdDuration : 5;
        var timerKey = playerIdx + ':' + idx;

        if (actType === 'hold') {
            if (pressed) {
                if (_jeHoldTimers[timerKey] || _jeHoldActive[timerKey]) return;
                var holdMs = Math.max(500, holdSec * 1000);
                if (_isInputWindowOpen() || idx >= 24) {
                    console.log('[JellyEmu Input] Hold initiated for P' + (playerIdx + 1) + ' ID ' + idx + ' (' + holdSec + 's)...');
                }
                _jeHoldTimers[timerKey] = setTimeout(function () {
                    delete _jeHoldTimers[timerKey];
                    _jeHoldActive[timerKey] = true;
                    if (_isInputWindowOpen() || idx >= 24) {
                        console.log('[JellyEmu Input] Hold triggered for P' + (playerIdx + 1) + ' ID ' + idx + ' (' + holdSec + 's)');
                    }
                    _jeExecuteInput(idx, true, playerIdx);
                    // For hotkeys, auto-release after trigger
                    if (idx >= 24) {
                        setTimeout(function () {
                            delete _jeHoldActive[timerKey];
                            _jeExecuteInput(idx, false, playerIdx);
                        }, 120);
                    }
                }, holdMs);
            } else {
                if (_jeHoldTimers[timerKey]) {
                    clearTimeout(_jeHoldTimers[timerKey]);
                    delete _jeHoldTimers[timerKey];
                    if (_isInputWindowOpen() || idx >= 24) {
                        console.log('[JellyEmu Input] Hold cancelled for P' + (playerIdx + 1) + ' ID ' + idx + ' (released before ' + holdSec + 's)');
                    }
                }
                if (_jeHoldActive[timerKey]) {
                    delete _jeHoldActive[timerKey];
                    _jeExecuteInput(idx, false, playerIdx);
                }
            }
            return;
        }

        _jeExecuteInput(idx, pressed, playerIdx);
    }

    function _jeFindBindingsForGp(gpStr, playerIdx) {
        playerIdx = (typeof playerIdx === 'number') ? playerIdx : 0;
        var results = [];
        if (gpStr === undefined || gpStr === null || gpStr === '') return results;
        var str = String(gpStr).toUpperCase();
        var allBinds = window._jePlayerBindings || _jePlayerBindings;
        var pBinds = (allBinds && allBinds[playerIdx]) ? allBinds[playerIdx] : (window._jeBindings || _jeBindings);

        for (var idx in pBinds) {
            var b = pBinds[idx];
            if (!b) continue;
            var numIdx = parseInt(idx, 10);
            var g1 = b.gp1 ? String(b.gp1).toUpperCase() : '';
            var g2 = b.gp2 ? String(b.gp2).toUpperCase() : '';
            if (g1 === str || g2 === str) {
                results.push(numIdx);
            } else if (typeof gpStr === 'number') {
                var btnLbl = _jeButtonLabel(gpStr).toUpperCase();
                if (g1 === btnLbl || g2 === btnLbl) {
                    results.push(numIdx);
                }
            }
        }
        return results;
    }

    var _jeKbDown = {};
    var _popupOpen = function () { return !!window._jePopupOpen; };

    document.addEventListener('keydown', function (ev) {
        if (ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA' || ev.target.tagName === 'SELECT')) return;
        if (_popupOpen()) return;
        var kc = ev.keyCode;
        if (_jeKbDown[kc]) return;
        _jeKbDown[kc] = true;

        var allBinds = window._jePlayerBindings || _jePlayerBindings;
        for (var pIdx in allBinds) {
            var numP = parseInt(pIdx, 10);
            var pBinds = allBinds[numP];
            if (!pBinds) continue;
            for (var idx in pBinds) {
                var b = pBinds[idx];
                if (!b) continue;
                if (b.kb1 === kc || b.kb2 === kc) {
                    if (b.activation === 'combo' && b.kb1 && b.kb2) {
                        if (!_jeKbDown[b.kb1] || !_jeKbDown[b.kb2]) continue;
                    }
                    ev.preventDefault();
                    ev.stopPropagation();
                    _jeSimulate(parseInt(idx, 10), true, numP);
                }
            }
        }
    }, true);

    document.addEventListener('keyup', function (ev) {
        var kc = ev.keyCode;
        _jeKbDown[kc] = false;

        var allBinds = window._jePlayerBindings || _jePlayerBindings;
        for (var pIdx in allBinds) {
            var numP = parseInt(pIdx, 10);
            var pBinds = allBinds[numP];
            if (!pBinds) continue;
            for (var idx in pBinds) {
                var b = pBinds[idx];
                if (!b) continue;
                if (b.kb1 === kc || b.kb2 === kc) {
                    ev.preventDefault();
                    ev.stopPropagation();
                    _jeSimulate(parseInt(idx, 10), false, numP);
                }
            }
        }
    }, true);

    // - DIRECT RAW GAMEPAD ENGINE -
    // Polls navigator.getGamepads() every animation frame.
    // Handles button mapping and emulation input directly with full logging.
    var _jeActiveGpListen = null; // { idx, field, bk, timeoutId, initialAxes }
    var _jeRawGpPrevButtons = {}; // padIndex -> { bi: bool }
    var _jeRawGpPrevAxes = {};    // padIndex -> { ai: val }
    var _jeGpActiveState = {};    // label -> bool (for simulation debounce)
    var _jeComboTriggered = {};   // numIdx -> bool (for hotkey combo debounce)

    function _jeLabelToButtonIndex(label) {
        if (!label) return -1;
        var idx = _jeButtonIndexToLabel.indexOf(label);
        if (idx !== -1) return idx;
        if (label === 'HOME' || label === 'GUIDE') return 16;
        return -1;
    }

    function _jeCheckGamepadComboPressed(gp, comboStr) {
        if (!comboStr) return false;
        var parts = _jeSplitCombo(comboStr);
        for (var i = 0; i < parts.length; i++) {
            var p = parts[i].trim();
            if (!p) continue;
            var btnIdx = _jeLabelToButtonIndex(p);
            if (btnIdx !== -1) {
                var btn = gp.buttons && gp.buttons[btnIdx];
                var pressed = false;
                if (typeof btn === 'object' && btn !== null) {
                    pressed = !!btn.pressed || (btn.value > 0.4);
                } else if (typeof btn === 'number') {
                    pressed = btn > 0.4;
                }
                if (!pressed) return false;
            } else {
                if (!_jeGpActiveState[p]) return false;
            }
        }
        return parts.length > 0;
    }

    function _jeHandleAxisSimulation(label, isPressed, padPlayerIdx) {
        padPlayerIdx = (typeof padPlayerIdx === 'number') ? padPlayerIdx : 0;
        var stateKey = padPlayerIdx + ':' + label;
        if (isPressed) {
            if (!_jeGpActiveState[stateKey]) {
                _jeGpActiveState[stateKey] = true;
                var binds = _jeFindBindingsForGp(label, padPlayerIdx);
                binds.forEach(function (idx) { _jeSimulate(idx, true, padPlayerIdx); });
            }
        } else {
            if (_jeGpActiveState[stateKey]) {
                _jeGpActiveState[stateKey] = false;
                var binds = _jeFindBindingsForGp(label, padPlayerIdx);
                binds.forEach(function (idx) { _jeSimulate(idx, false, padPlayerIdx); });
            }
        }
    }

    function _jeCommitGpListen() {
        if (!_jeActiveGpListen) return;
        var listen = _jeActiveGpListen;
        _jeActiveGpListen = null;

        if (listen.commitTimer) {
            clearTimeout(listen.commitTimer);
            listen.commitTimer = null;
        }
        clearTimeout(listen.timeoutId);
        listen.bk.classList.remove('je-listening');

        var finalComboStr = (listen.maxCombo && listen.maxCombo.length > 0) ? listen.maxCombo.join('+') : '';
        var playerIdx = (typeof listen.playerIdx === 'number') ? listen.playerIdx : 0;
        if (finalComboStr) {
            var bind = _jeEnsureBinding(listen.idx, playerIdx);
            bind[listen.field] = finalComboStr;
            listen.bk.textContent = _jeGpName(finalComboStr);
            _jeSyncBindingsToServer();
        } else {
            var currBind = _jeEnsureBinding(listen.idx, playerIdx);
            listen.bk.textContent = _jeGpName(currBind[listen.field]);
        }
    }

    function _jePollRawGamepads() {
        var rawPads = [];
        if (navigator.getGamepads) {
            try { rawPads = navigator.getGamepads() || []; } catch (e) {}
        } else if (navigator.webkitGetGamepads) {
            try { rawPads = navigator.webkitGetGamepads() || []; } catch (e) {}
        }

        var activePads = [];
        for (var pi = 0; pi < rawPads.length; pi++) {
            if (rawPads[pi] && rawPads[pi].connected) {
                activePads.push(rawPads[pi]);
            }
        }

        // Active Gamepad Remap Listener (Supports single button, stick axis, & multi-button combos)
        if (_jeActiveGpListen) {
            var listen = _jeActiveGpListen;
            var targetPad = activePads[listen.playerIdx];
            if (targetPad) {
                var currentlyHeld = [];
                var bCount = targetPad.buttons ? targetPad.buttons.length : 0;
                for (var bIdx = 0; bIdx < bCount; bIdx++) {
                    var bObj = targetPad.buttons[bIdx];
                    var isP = (typeof bObj === 'object' && bObj !== null) ? (!!bObj.pressed || bObj.value > 0.4) : (bObj > 0.4);
                    if (isP) {
                        var bLabel = _jeButtonLabel(bIdx);
                        if (currentlyHeld.indexOf(bLabel) === -1) {
                            currentlyHeld.push(bLabel);
                        }
                    }
                }

                var aCount = targetPad.axes ? targetPad.axes.length : 0;
                var initAArr = listen.initialAxes && listen.initialAxes[targetPad.index];
                for (var aIdx = 0; aIdx < aCount; aIdx++) {
                    var aVal = targetPad.axes[aIdx];
                    var baseA = (initAArr && initAArr[aIdx] !== undefined) ? initAArr[aIdx] : 0;
                    if (Math.abs(aVal - baseA) > 0.45) {
                        var aName = _jeAxisLabel(aIdx, aVal - baseA);
                        if (currentlyHeld.indexOf(aName) === -1) {
                            currentlyHeld.push(aName);
                        }
                    }
                }

                if (currentlyHeld.length > 0) {
                    if (currentlyHeld.length > (listen.maxCombo ? listen.maxCombo.length : 0)) {
                        listen.maxCombo = currentlyHeld.slice();
                        listen.bk.textContent = _jeGpName(listen.maxCombo.join('+'));
                    }
                    if (listen.commitTimer) {
                        clearTimeout(listen.commitTimer);
                        listen.commitTimer = null;
                    }
                } else if (listen.maxCombo && listen.maxCombo.length > 0 && !listen.commitTimer) {
                    listen.commitTimer = setTimeout(function () {
                        _jeCommitGpListen();
                    }, 150);
                }
            }
        }

        for (var gi = 0; gi < activePads.length; gi++) {
            var gp = activePads[gi];
            if (!gp || !gp.connected) continue;

            if (!_jeRawGpPrevButtons[gp.index]) _jeRawGpPrevButtons[gp.index] = {};
            if (!_jeRawGpPrevAxes[gp.index]) _jeRawGpPrevAxes[gp.index] = {};

            // Strict 1-to-1 physical controller assignment for local multiplayer
            // activePads[0] is Player 1 (padPlayerIdx = 0), activePads[1] is Player 2 (padPlayerIdx = 1)
            var padPlayerIdx = gi;
            if (padPlayerIdx >= 2) {
                // JellyEmu currently supports 2 local players
                continue;
            }

            // Process buttons
            var buttonsCount = gp.buttons ? gp.buttons.length : 0;
            for (var bi = 0; bi < buttonsCount; bi++) {
                var btn = gp.buttons[bi];
                var val = 0;
                var pressed = false;
                if (typeof btn === 'object' && btn !== null) {
                    val = typeof btn.value === 'number' ? btn.value : (btn.pressed ? 1 : 0);
                    pressed = !!btn.pressed || val > 0.4;
                } else if (typeof btn === 'number') {
                    val = btn;
                    pressed = btn > 0.4;
                }

                var wasPressed = !!_jeRawGpPrevButtons[gp.index][bi];

                if (pressed !== wasPressed) {
                    _jeRawGpPrevButtons[gp.index][bi] = pressed;
                    var label = _jeButtonLabel(bi);
                    if (_isInputWindowOpen()) {
                        console.log('[JellyEmu Gamepad RAW] Pad #' + gp.index + ' (' + gp.id + ') P' + (padPlayerIdx + 1) + ' Button ' + bi + ' [' + label + '] ' + (pressed ? 'PRESSED' : 'RELEASED') + ' (val: ' + val.toFixed(2) + ')');
                    }

                    // If not mapping, dispatch to gameplay simulation
                    if (!_jeActiveGpListen) {
                        var matched = _jeFindBindingsForGp(label, padPlayerIdx);
                        if (matched.length === 0) {
                            matched = _jeFindBindingsForGp(bi, padPlayerIdx);
                        }
                        if (matched.length > 0) {
                            var stateKey = padPlayerIdx + ':' + label;
                            if (pressed) {
                                if (!_jeGpActiveState[stateKey]) {
                                    _jeGpActiveState[stateKey] = true;
                                    matched.forEach(function (idx) { _jeSimulate(idx, true, padPlayerIdx); });
                                }
                            } else {
                                if (_jeGpActiveState[stateKey]) {
                                    _jeGpActiveState[stateKey] = false;
                                    matched.forEach(function (idx) { _jeSimulate(idx, false, padPlayerIdx); });
                                }
                            }
                        }
                    }
                }
            }

            // Process axes
            var axesCount = gp.axes ? gp.axes.length : 0;
            for (var ai = 0; ai < axesCount; ai++) {
                var aVal = gp.axes[ai];
                var prevVal = _jeRawGpPrevAxes[gp.index][ai] !== undefined ? _jeRawGpPrevAxes[gp.index][ai] : 0;
                var axisName = ai < _jeAxisNames.length ? _jeAxisNames[ai] : ('EXTRA_STICK_' + ai);

                var isMovedPos = aVal > 0.5;
                var isMovedNeg = aVal < -0.5;
                var wasMovedPos = prevVal > 0.5;
                var wasMovedNeg = prevVal < -0.5;

                _jeRawGpPrevAxes[gp.index][ai] = aVal;

                var posLabel = axisName + ':+1';
                var negLabel = axisName + ':-1';

                // Positive axis direction
                if (isMovedPos !== wasMovedPos) {
                    if (_isInputWindowOpen()) {
                        console.log('[JellyEmu Gamepad RAW] Pad #' + gp.index + ' Axis ' + ai + ' [' + posLabel + '] ' + (isMovedPos ? 'MOVED' : 'RELEASED') + ' (val: ' + aVal.toFixed(2) + ')');
                    }
                    if (!_jeActiveGpListen) {
                        _jeHandleAxisSimulation(posLabel, isMovedPos, padPlayerIdx);
                    }
                }

                // Negative axis direction
                if (isMovedNeg !== wasMovedNeg) {
                    if (_isInputWindowOpen()) {
                        console.log('[JellyEmu Gamepad RAW] Pad #' + gp.index + ' Axis ' + ai + ' [' + negLabel + '] ' + (isMovedNeg ? 'MOVED' : 'RELEASED') + ' (val: ' + aVal.toFixed(2) + ')');
                    }
                    if (!_jeActiveGpListen) {
                        _jeHandleAxisSimulation(negLabel, isMovedNeg, padPlayerIdx);
                    }
                }
            }
            // Check Hotkey combos (e.g. EXIT GAME combos like SELECT+START or single hotkey button) on primary controller
            if (!_jeActiveGpListen && padPlayerIdx === 0) {
                var hotkeyBinds = window._jeBindings || _jeBindings;
                for (var hIdx in hotkeyBinds) {
                    var numIdx = parseInt(hIdx, 10);
                    if (numIdx < 24) continue;
                    var hBind = hotkeyBinds[numIdx];
                    if (!hBind) continue;

                    ['gp1', 'gp2'].forEach(function (gField) {
                        var combo = hBind[gField];
                        if (combo) {
                            if (_jeCheckGamepadComboPressed(gp, combo)) {
                                if (!_jeComboTriggered[numIdx]) {
                                    _jeComboTriggered[numIdx] = true;
                                    console.log('[JellyEmu Input] Combo triggered for Hotkey ID ' + numIdx + ' (' + combo + ')');
                                    _jeHotkeyAction(numIdx);
                                }
                            } else {
                                _jeComboTriggered[numIdx] = false;
                            }
                        }
                    });
                }
            }
        }

        requestAnimationFrame(_jePollRawGamepads);
    }
    requestAnimationFrame(_jePollRawGamepads);

    // Disable EJS internal controls so they do not conflict with JellyEmu raw controller simulation
    window.addEventListener('jellyemu:gamestart', function () {
        console.log('[JellyEmu] jellyemu:gamestart event received, clearing EJS controls for direct JellyEmu gamepad simulation');

        window.EJS_defaultControls = {
            0: {}, 1: {}, 2: {}, 3: {}
        };

        _jeDisableEjsControls();
        setTimeout(_jeDisableEjsControls, 500);
        setTimeout(_jeDisableEjsControls, 1500);
        setTimeout(_jeDisableEjsControls, 3000);

        function _jeApplyVirtualControls(attemptsLeft) {
            var e = emu();
            if (e && e.started && e.toggleVirtualGamepad && e.toggleVirtualGamepadLeftHanded) {
                var jeCfg = window.JellyEmuConfig || {};
                var showVg = jeCfg.virtualGamepad === 'true';
                var leftyVg = jeCfg.virtualGamepadLefty === 'true';
                
                console.log('[JellyEmu] Applying virtual controls preference:', showVg, 'lefty:', leftyVg);
                e.toggleVirtualGamepad(showVg);
                e.toggleVirtualGamepadLeftHanded(leftyVg);
                
                setTimeout(function () {
                    if (e.toggleVirtualGamepad) e.toggleVirtualGamepad(showVg);
                    if (e.toggleVirtualGamepadLeftHanded) e.toggleVirtualGamepadLeftHanded(leftyVg);
                }, 300);
                return;
            }
            if (attemptsLeft > 0) {
                setTimeout(function () { _jeApplyVirtualControls(attemptsLeft - 1); }, 100);
            }
        }
        _jeApplyVirtualControls(100);
    });

    var _syncTimer = null;
    function _jeSyncBindingsToServer() {
        clearTimeout(_syncTimer);
        _syncTimer = setTimeout(function () {
            var headers = { 'Content-Type': 'application/json' };
            if (token) headers['Authorization'] = 'MediaBrowser Token="' + token + '"';
            var consoleKey = getActiveControlScheme();
            var cPlatform = (window.JellyEmuConfig && window.JellyEmuConfig.platformTag) || (window.EJS_platformTag || '');
            var targetConsole = consoleKey || cPlatform;
            var url = '/jellyemu/prefs/' + userId + (targetConsole ? ('?scope=system&targetId=' + encodeURIComponent(targetConsole)) : '');
            var payload = {
                scope: 'system',
                targetId: targetConsole,
                preferences: {
                    controls: JSON.stringify(_jePlayerBindings),
                    jeBindings: JSON.stringify(_jePlayerBindings)
                },
                controls: JSON.stringify(_jePlayerBindings),
                jeBindings: JSON.stringify(_jePlayerBindings)
            };
            jeFetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            }).then(function (r) {
                if (r.ok) console.log('[JellyEmu] Custom controller bindings saved to SQLite for console ' + targetConsole);
            }).catch(function (err) { console.warn('[JellyEmu] Bindings sync failed:', err); });
        }, 800);
    }

    (function () {
        var s = document.createElement('style');
        s.textContent =
            '#je-tab-kb, #je-tab-gp, #je-tab-vg { flex-direction: column !important; width: 100% !important; }' +
            '#je-tab-kb.je-tab-active, #je-tab-gp.je-tab-active, #je-tab-vg.je-tab-active { display: flex !important; }' +
            '#je-gp-status { width: 100% !important; margin-bottom: 12px; }' +
            '#je-gp-binds { width: 100% !important; display: flex !important; flex-direction: column !important; }' +
            '#je-tab-vg .je-setting { width: 100% !important; display: flex !important; align-items: center !important; justify-content: space-between !important; }' +
            '#je-tab-kb .je-bind-headers,' +
            '#je-tab-kb .je-bind-row { grid-template-columns: 1fr 100px 100px !important; }' +
            '#je-tab-gp .je-bind-headers,' +
            '#je-tab-gp .je-bind-row { grid-template-columns: 1fr 120px 120px !important; }';
        document.head.appendChild(s);
    })();

    function _jeMakeBindKey(label, onClickFn) {
        var span = document.createElement('span');
        span.className = 'je-bind-key';
        span.textContent = label || '—';
        span.addEventListener('click', onClickFn);
        return span;
    }

    function buildKeyboardBinds() {
        var panel = document.getElementById('je-tab-kb');
        if (!panel) return;
        var schemeDef = getActiveSchemeDefinition();
        var buttons = getActiveInputButtons();

        panel.innerHTML =
            '<div class="je-platform-bind-header">' +
                '<span>Platform Layout: <strong>' + _jeEscapeHtml(schemeDef.name) + '</strong></span>' +
                '<span style="font-size:10.5px; opacity:0.8;">' + buttons.length + ' Inputs</span>' +
            '</div>' +
            '<div class="je-bind-headers">' +
                '<span>Action (ID)</span>' +
                '<span>KB 1</span>' +
                '<span>KB 2</span>' +
            '</div>';

        buttons.forEach(function (btn) {
            var idx = btn.id;
            var b   = _jeEnsureBinding(idx);
            var row = document.createElement('div');
            row.className = 'je-bind-row';

            var label = document.createElement('span');
            label.className = 'je-bind-label';

            var nameSpan = document.createElement('span');
            nameSpan.className = 'je-bind-name';
            nameSpan.textContent = btn.label;

            var idBadge = document.createElement('span');
            idBadge.className = 'je-bind-id-badge' + (idx >= 24 ? ' je-hotkey-badge' : '');
            idBadge.textContent = 'ID ' + idx;

            label.appendChild(nameSpan);
            label.appendChild(idBadge);
            row.appendChild(label);

            ['kb1', 'kb2'].forEach(function (field) {
                row.appendChild(_jeMakeBindKey(_jeKeyName(b[field]), function () {
                    _jeListenKeyboard(idx, field, row);
                }));
            });

            panel.appendChild(row);
        });
    }

    function _jeEscapeHtml(str) {
        if (!str) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function parseGamepadDetails(rawGp) {
        if (!rawGp) return null;
        var rawId = rawGp.id || 'Standard Gamepad';
        var vendorId = '';
        var productId = '';

        var vidMatch = rawId.match(/(?:Vendor|VID)[_:\s]+([0-9a-fA-F]{4})/i) || rawId.match(/\b([0-9a-fA-F]{4})[:\-\/]([0-9a-fA-F]{4})\b/);
        var pidMatch = rawId.match(/(?:Product|PID)[_:\s]+([0-9a-fA-F]{4})/i);

        if (vidMatch) {
            vendorId = vidMatch[1];
            if (!pidMatch && vidMatch[2]) {
                productId = vidMatch[2];
            }
        }
        if (pidMatch && !productId) {
            productId = pidMatch[1];
        }

        var cleanName = rawId
            .replace(/\(STANDARD GAMEPAD.*?\)/gi, '')
            .replace(/\(Vendor:.*?\)/gi, '')
            .replace(/Vendor:.*$/gi, '')
            .replace(/VID_.*?PID_.*?/gi, '')
            .replace(/[\(\)]/g, '')
            .trim();

        var bCount = 0;
        if (typeof rawGp.buttons === 'number') {
            bCount = rawGp.buttons;
        } else if (rawGp.buttons && typeof rawGp.buttons.length === 'number') {
            bCount = rawGp.buttons.length;
        } else if (typeof rawGp.numButtons === 'number') {
            bCount = rawGp.numButtons;
        }

        var aCount = 0;
        if (typeof rawGp.axes === 'number') {
            aCount = rawGp.axes;
        } else if (rawGp.axes && typeof rawGp.axes.length === 'number') {
            aCount = rawGp.axes.length;
        } else if (typeof rawGp.numAxes === 'number') {
            aCount = rawGp.numAxes;
        }

        return {
            rawId: rawId,
            deviceName: cleanName,
            vendorId: vendorId ? ('0x' + vendorId.toUpperCase()) : 'N/A',
            productId: productId ? ('0x' + productId.toUpperCase()) : 'N/A',
            mapping: rawGp.mapping || 'standard',
            index: rawGp.index !== undefined ? rawGp.index : 0,
            buttonsCount: bCount,
            axesCount: aCount
        };
    }

    function updateGamepadStatus() {
        var gp = null;

        if (navigator.getGamepads) {
            try {
                var pads = navigator.getGamepads();
                if (pads) {
                    for (var i = 0; i < pads.length; i++) {
                        if (pads[i] && pads[i].connected !== false) {
                            gp = pads[i];
                            break;
                        }
                    }
                }
            } catch (err) {}
        }

        if (!gp) {
            var e  = window.EJS_emulator;
            var gh = e && e.gamepad;
            gp = gh && gh.gamepads && gh.gamepads[0];
        }

        var statusEl = document.getElementById('je-gp-status');
        var gpIconBlue = '<svg width="20" height="20" viewBox="0 0 24 24" fill="#00E5FF" style="vertical-align:middle;flex-shrink:0;filter:drop-shadow(0 0 4px rgba(0,229,255,0.4));"><path d="M21 6H3c-1.1 0-2 .9-2 2v8c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-10 7H9v2H8v-2H6v-1h2V10h1v2h2v1zm4.5 1c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm3-3c-.83 0-1.5-.67-1.5-1.5S17.67 9 18.5 9s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z"/></svg>';
        var gpIconGrey = '<svg width="20" height="20" viewBox="0 0 24 24" fill="#CBD5E1" style="vertical-align:middle;flex-shrink:0;"><path d="M21 6H3c-1.1 0-2 .9-2 2v8c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-10 7H9v2H8v-2H6v-1h2V10h1v2h2v1zm4.5 1c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm3-3c-.83 0-1.5-.67-1.5-1.5S17.67 9 18.5 9s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z"/></svg>';

        if (statusEl) {
            statusEl.style.opacity = '1';
            if (gp) {
                var info = parseGamepadDetails(gp);
                statusEl.innerHTML =
                    '<div style="background: linear-gradient(135deg, rgba(0, 164, 220, 0.22) 0%, rgba(0, 119, 182, 0.15) 100%); border: 1px solid rgba(0, 229, 255, 0.45); border-radius: 8px; padding: 12px 14px; margin-bottom: 14px; box-shadow: 0 4px 16px rgba(0, 164, 220, 0.15);">' +
                        '<div style="font-weight: 700; color: #ffffff; font-size: 13.5px; margin-bottom: 6px; display: flex; align-items: center; gap: 8px;">' +
                            gpIconBlue +
                            '<span>' + _jeEscapeHtml(info.deviceName) + '</span>' +
                            '<span style="font-size: 10px; background: #10B981; color: #ffffff; padding: 2px 8px; border-radius: 4px; font-weight: 700; letter-spacing: 0.04em; margin-left: auto; box-shadow: 0 0 8px rgba(16, 185, 129, 0.4);">CONNECTED</span>' +
                        '</div>' +
                        '<div style="font-size: 11.5px; color: #E2E8F0; word-break: break-all; margin-top: 4px;">' +
                            '<strong style="color: #94A3B8;">Device ID:</strong> ' + _jeEscapeHtml(info.rawId) +
                        '</div>' +
                        '<div style="display: flex; flex-wrap: wrap; gap: 12px; font-size: 11.5px; color: #E2E8F0; margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.12);">' +
                            '<span><strong style="color: #94A3B8;">Vendor (VID):</strong> <code style="background: rgba(0, 229, 255, 0.15); color: #00E5FF; padding: 1px 6px; border-radius: 4px; font-weight: 600; border: 1px solid rgba(0, 229, 255, 0.3);">' + info.vendorId + '</code></span>' +
                            '<span><strong style="color: #94A3B8;">Product (PID):</strong> <code style="background: rgba(0, 229, 255, 0.15); color: #00E5FF; padding: 1px 6px; border-radius: 4px; font-weight: 600; border: 1px solid rgba(0, 229, 255, 0.3);">' + info.productId + '</code></span>' +
                            '<span><strong style="color: #94A3B8;">Mapping:</strong> <span style="color: #FFFFFF; font-weight: 600;">' + _jeEscapeHtml(info.mapping) + '</span></span>' +
                            '<span><strong style="color: #94A3B8;">Index:</strong> <span style="color: #FFFFFF; font-weight: 600;">#' + info.index + '</span></span>' +
                            '<span><strong style="color: #94A3B8;">Inputs:</strong> <span style="color: #FFFFFF; font-weight: 600;">' + info.buttonsCount + ' buttons, ' + info.axesCount + ' axes</span></span>' +
                        '</div>' +
                    '</div>';
            } else {
                statusEl.innerHTML =
                    '<div style="background: rgba(30, 41, 59, 0.6); border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 8px; padding: 14px; margin-bottom: 14px; color: #F1F5F9; text-align: center; font-size: 12.5px; font-weight: 500; display: flex; align-items: center; justify-content: center; gap: 10px;">' +
                        gpIconGrey +
                        '<span>No controller detected. Plug in a gamepad or press any button to connect.</span>' +
                    '</div>';
            }
        }
        return gp;
    }

    function buildGamepadBinds(forceRebuild) {
        updateGamepadStatus();

        var bindsPanel = document.getElementById('je-gp-binds');
        if (!bindsPanel) return;
        if (!forceRebuild && bindsPanel.children.length > 0) return;

        var schemeDef = getActiveSchemeDefinition();
        var buttons = getActiveInputButtons();

        bindsPanel.innerHTML =
            '<div class="je-platform-bind-header">' +
                '<span>Platform Layout: <strong>' + _jeEscapeHtml(schemeDef.name) + '</strong></span>' +
                '<span style="font-size:10.5px; opacity:0.8;">' + buttons.length + ' Inputs</span>' +
            '</div>' +
            '<div class="je-bind-headers">' +
                '<span>Action (ID)</span>' +
                '<span>GP 1</span>' +
                '<span>GP 2</span>' +
            '</div>';

        buttons.forEach(function (btn) {
            var idx = btn.id;
            var b   = _jeEnsureBinding(idx);
            var row = document.createElement('div');
            row.className = 'je-bind-row';

            var label = document.createElement('span');
            label.className = 'je-bind-label';

            var nameSpan = document.createElement('span');
            nameSpan.className = 'je-bind-name';
            nameSpan.textContent = btn.label;

            var idBadge = document.createElement('span');
            idBadge.className = 'je-bind-id-badge' + (idx >= 24 ? ' je-hotkey-badge' : '');
            idBadge.textContent = 'ID ' + idx;

            label.appendChild(nameSpan);
            label.appendChild(idBadge);
            row.appendChild(label);

            ['gp1', 'gp2'].forEach(function (field) {
                row.appendChild(_jeMakeBindKey(_jeGpName(b[field]), function () {
                    _jeListenGamepad(idx, field, row);
                }));
            });

            bindsPanel.appendChild(row);
        });
    }

    // - Keyboard listen -
    function _jeListenKeyboard(idx, field, row, playerIdx) {
        playerIdx = (typeof playerIdx === 'number') ? playerIdx : 0;
        var col = field === 'kb1' ? 1 : 2;
        var bk  = row.children[col];
        if (!bk || bk.classList.contains('je-listening')) return;
        bk.classList.add('je-listening');
        bk.textContent = 'Press key…';
        function onKey(ev) {
            ev.preventDefault(); ev.stopPropagation();
            document.removeEventListener('keydown', onKey, true);
            bk.classList.remove('je-listening');
            var bind = _jeEnsureBinding(idx, playerIdx);
            if (ev.keyCode === 27) { bk.textContent = _jeKeyName(bind[field]); return; }
            bind[field] = ev.keyCode;
            bk.textContent = _jeKeyName(ev.keyCode);
            _jeSyncBindingsToServer();
        }
        document.addEventListener('keydown', onKey, true);
    }

    // - Gamepad listen (Uses direct raw Gamepad poller) -
    function _jeListenGamepad(idx, field, row, playerIdx) {
        playerIdx = (typeof playerIdx === 'number') ? playerIdx : 0;
        var col = field === 'gp1' ? 1 : 2;
        var bk  = row.children[col];
        if (!bk || bk.classList.contains('je-listening')) return;

        // Cancel previous listener if any
        if (_jeActiveGpListen) {
            if (_jeActiveGpListen.commitTimer) clearTimeout(_jeActiveGpListen.commitTimer);
            clearTimeout(_jeActiveGpListen.timeoutId);
            _jeActiveGpListen.bk.classList.remove('je-listening');
            var prevBind = _jeEnsureBinding(_jeActiveGpListen.idx, _jeActiveGpListen.playerIdx);
            _jeActiveGpListen.bk.textContent = _jeGpName(prevBind[_jeActiveGpListen.field]);
            _jeActiveGpListen = null;
        }

        bk.classList.add('je-listening');
        bk.textContent = 'Hold button(s)…';

        // Snapshot initial axes to avoid drifting stick false-triggers
        var initAxes = {};
        var pads = navigator.getGamepads ? navigator.getGamepads() : [];
        for (var gi = 0; gi < pads.length; gi++) {
            if (pads[gi] && pads[gi].axes) {
                initAxes[pads[gi].index] = pads[gi].axes.slice();
            }
        }

        var timeoutId = setTimeout(function () {
            if (_jeActiveGpListen && _jeActiveGpListen.bk === bk) {
                _jeCommitGpListen();
            }
        }, 10000);

        _jeActiveGpListen = {
            idx: idx,
            playerIdx: playerIdx,
            field: field,
            row: row,
            bk: bk,
            timeoutId: timeoutId,
            initialAxes: initAxes,
            maxCombo: [],
            commitTimer: null
        };
        console.log('[JellyEmu Gamepad] Listening for raw input / combinations on Action ID ' + idx + ' (' + field + ') for Player ' + (playerIdx + 1) + '...');
    }

    // - Virtual gamepad toggles -
    function syncVGTogglesLocal() {
        var jeCfg = window.JellyEmuConfig || {};
        var vgOn = document.getElementById('je-vg-toggle');
        if (vgOn) vgOn.checked = jeCfg.virtualGamepad === 'true';
        var vgLefty = document.getElementById('je-vg-lefty');
        if (vgLefty) vgLefty.checked = jeCfg.virtualGamepadLefty === 'true';
    }
    window._jeSyncVGToggles = syncVGTogglesLocal;

    function _jeSyncVGPrefs() {
        if (!userId) return;
        var vgOn = document.getElementById('je-vg-toggle');
        var vgLefty = document.getElementById('je-vg-lefty');
        var payload = {
            virtualGamepad: vgOn ? String(vgOn.checked) : 'false',
            virtualGamepadLefty: vgLefty ? String(vgLefty.checked) : 'false'
        };
        if (window.JellyEmuConfig) {
            window.JellyEmuConfig.virtualGamepad = payload.virtualGamepad;
            window.JellyEmuConfig.virtualGamepadLefty = payload.virtualGamepadLefty;
        }
        jeFetch('/jellyemu/prefs/' + userId, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }).catch(function (err) { console.warn('[JellyEmu] VG prefs sync failed:', err); });
    }

    var vgToggle = document.getElementById('je-vg-toggle');
    if (vgToggle) {
        vgToggle.addEventListener('change', function () {
            var e = emu();
            if (e && e.toggleVirtualGamepad) {
                e.toggleVirtualGamepad(this.checked);
            }
            _jeSyncVGPrefs();
        });
    }

    var vgLefty = document.getElementById('je-vg-lefty');
    if (vgLefty) {
        vgLefty.addEventListener('change', function () {
            var e = emu();
            if (e && e.toggleVirtualGamepadLeftHanded) {
                e.toggleVirtualGamepadLeftHanded(this.checked);
            }
            _jeSyncVGPrefs();
        });
    }

    window.addEventListener('jeLoaded', function () {
        syncVGTogglesLocal();
    });

    // - Reset to defaults -
    var resetBtn = document.getElementById('je-input-reset');
    if (resetBtn) {
        resetBtn.addEventListener('click', function () {
            _jeBindings = JSON.parse(JSON.stringify(_jeGetDefaultBindings()));
            buildKeyboardBinds();
            buildGamepadBinds(true);
            _jeSyncBindingsToServer();

            var vgOn = document.getElementById('je-vg-toggle');
            if (vgOn) {
                vgOn.checked = false;
                var e = emu();
                if (e && e.toggleVirtualGamepad) e.toggleVirtualGamepad(false);
            }
            var vgL = document.getElementById('je-vg-lefty');
            if (vgL) {
                vgL.checked = false;
                var e = emu();
                if (e && e.toggleVirtualGamepadLeftHanded) e.toggleVirtualGamepadLeftHanded(false);
            }
            if (typeof syncVGToggles === 'function') syncVGToggles();
        });
    }

    // - Wire up the dock button -
    function _jeOpenInputModal() {
        try { buildKeyboardBinds(); } catch (e) {}
        try { buildGamepadBinds(true); } catch (e) {}
        try { if (typeof syncVGToggles === 'function') syncVGToggles(); } catch (e) {}
        openPopup('je-pop-inputmap');
    }

    var mapBtn = document.getElementById('je-btn-inputmap');
    if (mapBtn) {
        mapBtn.addEventListener('click', _jeOpenInputModal);
    }

    document.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest && ev.target.closest('#je-btn-inputmap');
        if (!btn) return;
        _jeOpenInputModal();
    });

    function _popupOpen() {
        return _isInputWindowOpen();
    }

    var _gpPollInterval = null;
    function startGpStatusPolling() {
        stopGpStatusPolling();
        _gpPollInterval = setInterval(function() {
            if (_popupOpen()) {
                updateGamepadStatus();
            } else {
                stopGpStatusPolling();
            }
        }, 500);
    }

    function stopGpStatusPolling() {
        if (_gpPollInterval) {
            clearInterval(_gpPollInterval);
            _gpPollInterval = null;
        }
    }

    // - Gamepad Hotplug events -
    window.addEventListener("gamepadconnected", function () {
        buildGamepadBinds(true);
    });
    window.addEventListener("gamepaddisconnected", function () {
        buildGamepadBinds(true);
    });

    // - Input Popup Event Handlers -
    window.addEventListener('jePopupOpened', function (e) {
        if (e.detail && e.detail.id === 'je-pop-inputmap') {
            startGpStatusPolling();
            var openEvent = (typeof CustomEvent === 'function') ?
                new CustomEvent('jeInputOpened') :
                document.createEvent('CustomEvent');
            if (typeof CustomEvent !== 'function') {
                openEvent.initCustomEvent('jeInputOpened', true, true, {});
            }
            window.dispatchEvent(openEvent);
            if (typeof window.onJeInputOpened === 'function') {
                window.onJeInputOpened();
            }
        }
    });

    window.addEventListener('jePopupClosed', function (e) {
        if (e.detail && e.detail.id === 'je-pop-inputmap') {
            var closeEvent = (typeof CustomEvent === 'function') ?
                new CustomEvent('jeInputClosed') :
                document.createEvent('CustomEvent');
            if (typeof CustomEvent !== 'function') {
                closeEvent.initCustomEvent('jeInputClosed', true, true, {});
            }
            window.dispatchEvent(closeEvent);
            if (typeof window.onJeInputClosed === 'function') {
                window.onJeInputClosed();
            }
        }
    });

    // - Expose functions for external callers if needed -
    window._jeBuildKeyboardBinds       = buildKeyboardBinds;
    window._jeBuildGamepadBinds        = buildGamepadBinds;
    window._jeGetActiveControlScheme   = getActiveControlScheme;
    window._jeGetActiveSchemeDefinition = getActiveSchemeDefinition;
    window._jeGetActiveInputButtons    = getActiveInputButtons;

})();