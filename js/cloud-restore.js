/*
 * 云存档恢复前置脚本
 * ------------------------------------------------------------------
 * 必须在游戏脚本之前同步执行：云存档「下载」会把待恢复数据写进
 * localStorage 的独立键 wza.cs.restore（不碰游戏自己的存档键），
 * 刷新后由本脚本先把它写回游戏存档键，再让游戏正常读取。
 *
 * 这样即使游戏在 beforeunload / pagehide 里保存旧进度，也不会
 * 覆盖刚刚恢复的云端数据。
 */
(function () {
    'use strict';
    var MARKER = 'wza.cs.restore';
    var raw = null;
    try {
        raw = window.localStorage.getItem(MARKER);
    } catch (error) {
        raw = null;
    }
    if (!raw) return;

    var payload = null;
    try { payload = JSON.parse(raw); } catch (error) { payload = null; }
    if (!payload || !payload.keys || typeof payload.keys !== 'object') {
        try { window.localStorage.removeItem(MARKER); } catch (error) { /* ignore */ }
        return;
    }

    var store = null;
    try {
        window.localStorage.setItem('__wza_restore_probe__', '1');
        window.localStorage.removeItem('__wza_restore_probe__');
        store = window.localStorage;
    } catch (error) {
        try { store = window.sessionStorage; } catch (ignored) { store = null; }
    }
    if (!store) return;

    Object.keys(payload.keys).forEach(function (key) {
        try { store.setItem(key, String(payload.keys[key] == null ? '' : payload.keys[key])); } catch (error) { /* ignore */ }
    });
    try { window.localStorage.removeItem(MARKER); } catch (error) { /* ignore */ }
    window.__wzaRestoredFromCloud = true;
    window.__wzaRestoredAt = payload.at || 0;
})();
