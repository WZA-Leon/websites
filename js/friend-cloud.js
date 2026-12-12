// Reori 分享数据库（Origin Base）客户端
// 文档：https://reori.cn/docs#db
(function () {
    'use strict';

    const SHARE_KEY = 'wza.friendcloud.share.v1';
    const TOKEN_KEY = 'wza.friendcloud.token.v1';
    const API_HOST = 'https://reori.cn';
    const PROFILE_DIR = 'profiles';

    function normalizeShare(value) {
        const raw = String(value == null ? '' : value).trim();
        if (!raw) return '';
        let candidate = raw;
        const match = raw.match(/\/f\/([^/?#]+)/i);
        if (match) candidate = match[1];
        else if (/^https?:\/\//i.test(raw)) {
            try {
                const url = new URL(raw);
                const segments = url.pathname.split('/').filter(Boolean);
                const fIndex = segments.indexOf('f');
                if (fIndex >= 0 && segments[fIndex + 1]) candidate = segments[fIndex + 1];
            } catch (error) {}
        }
        return candidate.replace(/^\/+|\/+$/g, '').replace(/[^A-Za-z0-9_-]/g, '');
    }

    function getShare() {
        try { return normalizeShare(localStorage.getItem(SHARE_KEY) || ''); } catch (error) { return ''; }
    }

    function setShare(value) {
        const code = normalizeShare(value);
        try {
            if (code) localStorage.setItem(SHARE_KEY, code);
            else localStorage.removeItem(SHARE_KEY);
        } catch (error) {}
        return code;
    }

    function getToken() {
        try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (error) { return ''; }
    }

    function setToken(value) {
        const token = String(value == null ? '' : value).trim();
        try {
            if (token) sessionStorage.setItem(TOKEN_KEY, token);
            else sessionStorage.removeItem(TOKEN_KEY);
        } catch (error) {}
        return token;
    }

    function endpoint(code, action) {
        const share = normalizeShare(code);
        if (!share) throw new Error('请先填写 Reori 分享码');
        return `${API_HOST}/f/${encodeURIComponent(share)}/.db/${action}`;
    }

    async function request(code, action, options) {
        const settings = options || {};
        const headers = Object.assign({}, settings.headers || {});
        const token = settings.token !== undefined ? String(settings.token || '').trim() : getToken();
        if (token) headers.Authorization = `Bearer ${token}`;

        let response;
        try {
            response = await fetch(endpoint(code, action), Object.assign({}, settings, { headers }));
        } catch (error) {
            throw new Error('无法连接到 Reori 云存档，请确认网络与分享码');
        }

        let data = null;
        try { data = await response.json(); } catch (error) {}
        if (!response.ok || (data && data.ok === false)) {
            const message = data && (data.error || data.message || data.detail);
            const status = response.status;
            const error = new Error(message || `云存档请求失败（HTTP ${status}）`);
            error.status = status;
            error.data = data;
            throw error;
        }
        return data || {};
    }

    function list(code, path, token) {
        const target = String(path || '').replace(/^\/+|\/+$/g, '');
        const query = `?path=${encodeURIComponent(target)}&limit=1000`;
        return request(code, `list${query}`, { token });
    }

    function readText(code, path, token) {
        const target = String(path || '').replace(/^\/+|\/+$/g, '');
        return request(code, `read?path=${encodeURIComponent(target)}&max=4194304`, { token });
    }

    async function readJSON(code, path, token) {
        const data = await readText(code, path, token);
        try { return JSON.parse(data.content || 'null'); } catch (error) {
            throw new Error(`无法解析 ${path} 的 JSON`);
        }
    }

    function writeJSON(code, path, json, token) {
        return request(code, 'write', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            token,
            body: JSON.stringify({ path, json, create_dirs: true })
        });
    }

    function appendJSON(code, path, json, token) {
        return request(code, 'append', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            token,
            body: JSON.stringify({ path, json })
        });
    }

    function slugify(value) {
        const text = String(value == null ? '' : value).trim() || 'profile';
        const slug = text
            .toLowerCase()
            .replace(/[^\w\u4e00-\u9fff-]+/g, '-')
            .replace(/-{2,}/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 56);
        return slug || 'profile';
    }

    function profileFromPayload(payload) {
        if (!payload || typeof payload !== 'object') return null;
        const profile = payload.profile && typeof payload.profile === 'object'
            ? payload.profile
            : payload;
        if (!profile.name) return null;
        return {
            payload,
            profile,
            exportedAt: payload.exportedAt || '',
            schema: payload.schema || '',
            version: payload.version || ''
        };
    }

    function fileName(payload) {
        const profile = profileFromPayload(payload);
        const name = profile ? (profile.profile.alias || profile.profile.name) : 'profile';
        const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
        return `${PROFILE_DIR}/${slugify(name)}-${stamp}.json`;
    }

    window.FriendCloud = {
        API_HOST,
        PROFILE_DIR,
        normalizeShare,
        getShare,
        setShare,
        getToken,
        setToken,
        endpoint,
        list,
        readText,
        readJSON,
        writeJSON,
        appendJSON,
        slugify,
        profileFromPayload,
        fileName
    };
})();