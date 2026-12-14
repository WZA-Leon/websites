/*
 * Reori 分享数据库客户端（WZA Leon 站点）
 * ------------------------------------------------------------------
 * 说明：
 *  - 分享码按需求写死在 SHARE 里，页面部署到任何静态托管（含 Cloudflare Pages）
 *    都能直接跨域访问同一份数据。
 *  - 数据库接口统一走 https://reori.cn/f/WZA-Leon/.db/，服务端已开启
 *    Access-Control-Allow-Origin: *，所以不需要任何反向代理。
 *  - 令牌只保存在本机 localStorage，2 小时后过期，过期后调用会抛 401 错误。
 */
(function () {
    'use strict';

    var SHARE = 'WZA-Leon';
    var SHARE_PREFIX = '/f/' + SHARE + '/';
    // 本站静态页面不部署在 /f/WZA-Leon/ 下，因此始终用写死的分享地址跨域访问；
    // reori.cn 的服务端返回 Access-Control-Allow-Origin: *，静态托管无需代理。
    var API = 'https://reori.cn/f/' + SHARE + '/.db/';
    // 本站的 key 只用于云存档面板；避免和分享页（reori.cn/f/...）里的 'wza.reori.*' 撞车
    var TOKEN_KEY = 'wza.wza-leon.cloud.token.v1';
    var USER_KEY = 'wza.wza-leon.cloud.user.v1';

    // reori 的分享页面统一带 CSP sandbox（无 allow-same-origin），document 的原点是
    // 不透明的，localStorage / sessionStorage / cookie 全部不可用。这里用内存兜底，
    // 保证「当前页面生命周期内」登录后可以正常读写；刷新后需要重新登录。
    var memoryStore = {};
    var storageBlocked = false;
    var persistent = (function () {
        try {
            var probe = '__wza_probe__';
            window.localStorage.setItem(probe, '1');
            window.localStorage.removeItem(probe);
            return true;
        } catch (error) {
            storageBlocked = true;
            return false;
        }
    })();

    function ReoriError(message, code, status) {
        var error = new Error(message || '数据库请求失败');
        error.name = 'ReoriError';
        error.code = code || 'request_failed';
        error.status = status || 0;
        return error;
    }

    // 公开读取类接口：旧令牌失效时允许清除令牌后按访客身份重试
    var PUBLIC_READ_ACTIONS = /^(read|list|stat|meta)(\?|$)/;

    function readStorage(key) {
        try {
            var value = window.localStorage.getItem(key);
            if (value) return value;
        } catch (error) {
            storageBlocked = true;
        }
        return memoryStore[key] || '';
    }

    function writeStorage(key, value) {
        if (value) memoryStore[key] = value;
        else delete memoryStore[key];
        try {
            if (value) window.localStorage.setItem(key, value);
            else window.localStorage.removeItem(key);
        } catch (error) {
            storageBlocked = true; /* sandbox / 隐私模式下只保留内存会话 */
        }
    }

    function parseJSON(text) {
        try { return JSON.parse(text); } catch (error) { return null; }
    }

    /**
     * 统一请求封装。
     * @param {string} action 例如 read / write / auth/login
     * @param {{method?:string, query?:object, body?:any, token?:string, timeout?:number}} options
     */
    function request(action, options) {
        options = options || {};
        var url = new URL(action, API);
        if (options.query) {
            Object.keys(options.query).forEach(function (key) {
                var value = options.query[key];
                if (value === undefined || value === null || value === '') return;
                url.searchParams.set(key, String(value));
            });
        }

        var headers = { accept: 'application/json' };
        var init = { method: options.method || 'GET', headers: headers, cache: 'no-store' };
        if (options.body !== undefined) {
            headers['content-type'] = 'application/json';
            init.body = JSON.stringify(options.body);
        }
        var implicitToken = options.token === undefined;
        var token = implicitToken ? getToken() : options.token;
        if (token) headers.authorization = 'Bearer ' + token;

        var controller = null;
        if (window.AbortController) {
            controller = new AbortController();
            init.signal = controller.signal;
            setTimeout(function () { controller.abort(); }, options.timeout || 20000);
        }

        return fetch(url.toString(), init).then(function (response) {
            return response.text().then(function (text) {
                var data = parseJSON(text);
                if (data === null) {
                    if (!response.ok) throw ReoriError('服务器返回了无法解析的响应（HTTP ' + response.status + '）', 'bad_response', response.status);
                    data = { ok: true };
                }
                if (!response.ok || data.ok === false) {
                    var message = data.message || data.error || ('HTTP ' + response.status);
                    var error = ReoriError(message, data.error || 'request_failed', response.status);
                    // 本机残留的旧令牌会让公开读取返回 401；清掉令牌后按访客身份重试一次
                    if (error.status === 401 && implicitToken && !options.retried && PUBLIC_READ_ACTIONS.test(action)) {
                        clearSession();
                        var retry = {};
                        Object.keys(options).forEach(function (key) { retry[key] = options[key]; });
                        retry.token = '';
                        retry.retried = true;
                        return request(action, retry);
                    }
                    throw error;
                }
                return data;
            });
        }, function (error) {
            if (error && error.name === 'AbortError') throw ReoriError('请求超时，请检查网络后重试', 'timeout', 0);
            throw ReoriError('无法连接分享数据库（' + (error && error.message ? error.message : '网络错误') + '）', 'network_error', 0);
        }).catch(function (error) {
            if (error && error.name === 'ReoriError') throw error;
            throw ReoriError(error && error.message ? error.message : '网络错误', 'network_error', 0);
        });
    }

    /* ---------------- 令牌 / 身份 ---------------- */

    function getToken() {
        return readStorage(TOKEN_KEY);
    }

    function getUser() {
        return parseJSON(readStorage(USER_KEY)) || null;
    }

    function setSession(token, user) {
        writeStorage(TOKEN_KEY, token || '');
        writeStorage(USER_KEY, user ? JSON.stringify(user) : '');
        return user || null;
    }

    function clearSession() {
        writeStorage(TOKEN_KEY, '');
        writeStorage(USER_KEY, '');
    }

    function login(username, password) {
        return request('auth/login', {
            method: 'POST',
            body: { username: username, password: password },
            token: ''
        }).then(function (data) {
            setSession(data.token, data.user);
            return data.user;
        });
    }

    function register(username, password, invite) {
        var body = { username: username, password: password };
        if (invite) body.invite = invite;
        return request('auth/register', { method: 'POST', body: body, token: '' }).then(function (data) {
            if (data.token) setSession(data.token, data.user);
            return data;
        });
    }

    function me() {
        if (!getToken()) return Promise.reject(ReoriError('尚未登录', 'auth_required', 401));
        return request('auth/me').then(function (data) {
            setSession(getToken(), data.user);
            return data.user;
        }, function (error) {
            if (error.status === 401) clearSession();
            throw error;
        });
    }

    function logout() {
        var token = getToken();
        clearSession();
        if (!token) return Promise.resolve();
        return request('auth/logout', { method: 'POST', token: token }).catch(function () { }).then(function () { });
    }

    /* ---------------- 读写 ---------------- */

    function readText(path, options) {
        options = options || {};
        return request('read', { query: { path: path, max: options.max || 1048576 } }).then(function (data) {
            return data.content == null ? '' : String(data.content);
        });
    }

    function readJSON(path, fallback) {
        return readText(path).then(function (text) {
            if (!text.trim()) return fallback === undefined ? null : fallback;
            var data = parseJSON(text);
            if (data === null) throw ReoriError('文件 ' + path + ' 不是合法 JSON', 'bad_json', 0);
            return data;
        }, function (error) {
            if (error.status === 404 || error.code === 'not_found') return fallback === undefined ? null : fallback;
            throw error;
        });
    }

    function writeJSON(path, value, options) {
        options = options || {};
        var body = { path: path, json: value };
        if (typeof options.ifMtime === 'number') body.if_mtime = options.ifMtime;
        return request('write', { method: 'POST', body: body }).then(function (data) {
            return { mtime: data.mtime, size: data.size, path: data.path };
        });
    }

    function writeText(path, text, options) {
        options = options || {};
        var body = { path: path, content: String(text == null ? '' : text) };
        if (typeof options.ifMtime === 'number') body.if_mtime = options.ifMtime;
        return request('write', { method: 'POST', body: body });
    }

    function appendJSONL(path, value) {
        return request('append', { method: 'POST', body: { path: path, json: value } }).then(function (data) {
            return { size: data.size, mtime: data.mtime };
        });
    }

    function list(path) {
        return request('list', { query: { path: path || '', limit: 500 } });
    }

    function stat(path) {
        return request('stat', { query: { path: path } });
    }

    function remove(path) {
        return request('delete', { method: 'POST', body: { path: path } });
    }

    function mkdir(path) {
        /* 只在「目录级」建目录：用户写范围是 /saves/{userid}(/.*)?，
           传目录本身会命中，末尾带斜杠更稳妥 */
        var target = String(path || '').replace(/\/+$/, '');
        return request('mkdir', { method: 'POST', body: { path: target } }).catch(function (error) {
            if (error.code === 'exists' || error.code === 'conflict' || error.status === 409) return { ok: true };
            throw error;
        });
    }

    window.ReoriDB = {
        SHARE: SHARE,
        API: API,
        storageBlocked: function () { return storageBlocked; },
        persistent: function () { return persistent; },
        getToken: getToken,
        getUser: getUser,
        setSession: setSession,
        clearSession: clearSession,
        login: login,
        register: register,
        me: me,
        logout: logout,
        readText: readText,
        readJSON: readJSON,
        writeJSON: writeJSON,
        writeText: writeText,
        appendJSONL: appendJSONL,
        list: list,
        stat: stat,
        remove: remove,
        mkdir: mkdir,
        request: request,
        error: ReoriError
    };
})();
